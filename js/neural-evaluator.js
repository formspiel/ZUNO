/* ZUNO Neural: validated semantic results and lazy local-worker client. */
(() => {
  "use strict";

  const STATUSES = new Set(["correct", "partially_correct", "incorrect"]);
  const GERMAN_MARKERS =
    /\b(antwort|bedeutung|bedeutet|gemeint|passt|teilweise|richtig|falsch|vollständig|genau|fehlt|anders|übersetzung|sinngemäß|ja|nein|nicht)\b/i;
  const MAX_EXPLANATION_LENGTH = 240;
  const MAX_ANSWER_LENGTH = 200;
  const MAX_GENERATION_TOKENS = 96;
  const MAX_DIAGNOSTIC_LENGTH = 1000;

  function validateDiagnostic(value, fallback) {
    const source = value && typeof value === "object" ? value : {};
    const safeText = (text, maxLength) => String(text || "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .slice(0, maxLength);
    return {
      name: safeText(source.name || fallback && fallback.name || "Error", 100),
      message: safeText(
        source.message || fallback && fallback.message || "No error message provided.",
        MAX_DIAGNOSTIC_LENGTH
      ),
      stage: safeText(source.stage || fallback && fallback.stage || "unknown", 40),
      backend: safeText(source.backend || fallback && fallback.backend || "", 20)
    };
  }

  function normalizeAnswer(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim()
      .replace(/[.,!?;:]+$/g, "")
      .replace(/\s+/g, " ");
  }

  function isExactMatch(answer, expected) {
    return Boolean(normalizeAnswer(answer)) &&
      normalizeAnswer(answer) === normalizeAnswer(expected);
  }

  function validateResult(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Die Modellantwort ist kein Ergebnisobjekt.");
    }

    const keys = Object.keys(value).sort();
    if (keys.length !== 2 || keys[0] !== "explanation" || keys[1] !== "status") {
      throw new Error("Die Modellantwort hat nicht das erwartete Format.");
    }
    if (!STATUSES.has(value.status)) {
      throw new Error("Die Modellantwort enthält eine unbekannte Bewertung.");
    }
    if (typeof value.explanation !== "string") {
      throw new Error("Die Modellantwort enthält keine Erklärung.");
    }

    const explanation = value.explanation.trim();
    if (explanation.length < 8 ||
        explanation.length > MAX_EXPLANATION_LENGTH ||
        /[<>{}\u0000-\u001f]/.test(explanation) ||
        !GERMAN_MARKERS.test(explanation)) {
      throw new Error("Die Erklärung ist leer, zu lang oder nicht als Deutsch erkennbar.");
    }

    return { status: value.status, explanation };
  }

  function parseModelOutput(output) {
    if (typeof output !== "string") {
      throw new Error("Das Modell hat keinen Text zurückgegeben.");
    }

    const text = output.trim();
    const candidates = [text.replace(/^```(?:json)?\s*|\s*```$/gi, "")];
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      candidates.push(text.slice(firstBrace, lastBrace + 1));
    }

    for (const candidate of candidates) {
      try {
        return validateResult(JSON.parse(candidate));
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }
    throw new Error("Das Modell hat kein gültiges JSON-Ergebnis zurückgegeben.");
  }

  async function selectInitialBackend(options) {
    const settings = options || {};
    if (settings.devicePreference === "wasm" || settings.preferWasm === true) {
      return { device: "wasm", dtype: "q4" };
    }

    let supportsWebGPU = false;
    try {
      supportsWebGPU = Boolean(await settings.supportsWebGPU());
    } catch (error) {
      supportsWebGPU = false;
    }

    return supportsWebGPU
      ? { device: "webgpu", dtype: "q4f16" }
      : { device: "wasm", dtype: "q4" };
  }

  function isAppleTouchDevice(navigatorLike) {
    const nav = navigatorLike || {};
    return /iPad|iPhone|iPod/i.test(String(nav.userAgent || "")) ||
      (nav.platform === "MacIntel" && Number(nav.maxTouchPoints) > 1);
  }

  async function loadSelectedBackend(options) {
    const settings = options || {};
    const selected = await selectInitialBackend(settings);
    const value = await settings.loadForBackend(selected.device, selected.dtype);
    return Object.assign({ value }, selected);
  }

  function exactResult(answer, expected) {
    return {
      status: isExactMatch(answer, expected) ? "correct" : "incorrect",
      explanation: isExactMatch(answer, expected)
        ? "Die Antwort trifft die gesuchte Bedeutung genau."
        : "Die Antwort stimmt nicht genau mit der gesuchten Lösung überein."
    };
  }

  function normalizeLoadOptions(options) {
    const settings = options || {};
    const devicePreference = settings.devicePreference === "wasm" ? "wasm" : "auto";
    return {
      devicePreference,
      preferWasm: settings.preferWasm === true ||
        (devicePreference === "auto" && isAppleTouchDevice(globalThis.navigator)),
      maxNewTokens: [32, 64, 96].includes(Number(settings.maxNewTokens))
        ? Number(settings.maxNewTokens)
        : 64
    };
  }

  function createWorkerClient(workerUrl, WorkerConstructor) {
    const WorkerType = WorkerConstructor ||
      (typeof Worker === "function" ? Worker : null);
    let worker = null;
    let nextId = 0;
    const pending = new Map();
    let activeLoad = null;
    let lastProgress = { stage: "unknown", backend: "" };

    function rejectPending(error) {
      pending.forEach(item => item.reject(error));
      pending.clear();
    }

    function stopWorker(error) {
      const previousWorker = worker;
      worker = null;
      if (previousWorker) {
        previousWorker.onmessage = null;
        previousWorker.onerror = null;
        previousWorker.terminate();
      }
      if (error) rejectPending(error);
      activeLoad = null;
    }

    function getWorker() {
      if (worker) return worker;
      if (!WorkerType) throw new Error("Dieser Browser unterstützt keine Web Worker.");

      lastProgress = { stage: "unknown", backend: "" };
      worker = new WorkerType(workerUrl || "js/neural-model-worker.js", {
        type: "module"
      });
      worker.onmessage = event => {
        const message = event.data || {};
        const request = pending.get(message.id);
        if (!request) return;

        if (message.type === "progress") {
          lastProgress = {
            stage: message.stage || lastProgress.stage,
            backend: message.backend || lastProgress.backend
          };
          if (request.onProgress) request.onProgress(message);
          return;
        }
        pending.delete(message.id);
        if (message.type === "error") {
          const error = new Error(
            message.message || "Das lokale Modell ist nicht verfügbar."
          );
          error.code = message.code || "runtime";
          error.diagnostic = validateDiagnostic(message.diagnostic, {
            name: error.name,
            message: error.message,
            stage: message.stage,
            backend: message.backend
          });
          error.stage = error.diagnostic.stage;
          error.backend = error.diagnostic.backend;
          request.reject(error);
          if (request.type === "load" || request.type === "evaluate") {
            stopWorker(error);
          }
        } else if (message.type === "ready") {
          request.resolve({ device: message.device });
        } else if (message.type === "result") {
          try {
            request.resolve(validateResult(message.result));
          } catch (error) {
            request.reject(error);
          }
        } else {
          request.reject(new Error("Unbekannte Antwort vom lokalen Modell."));
        }
      };
      worker.onerror = event => {
        const error = new Error(
          event.message || "Der lokale Modell-Worker konnte nicht gestartet werden."
        );
        error.diagnostic = validateDiagnostic(null, {
          name: error.name,
          message: error.message,
          stage: lastProgress.stage,
          backend: lastProgress.backend
        });
        error.stage = error.diagnostic.stage;
        error.backend = error.diagnostic.backend;
        stopWorker(error);
      };
      return worker;
    }

    function request(type, payload, onProgress) {
      return new Promise((resolve, reject) => {
        let currentWorker;
        try {
          currentWorker = getWorker();
        } catch (error) {
          reject(error);
          return;
        }

        const id = ++nextId;
        pending.set(id, { resolve, reject, onProgress, type });
        try {
          currentWorker.postMessage(Object.assign({ id, type }, payload || {}));
        } catch (error) {
          pending.delete(id);
          reject(error);
          if (type === "load" || type === "evaluate") stopWorker(error);
        }
      });
    }

    return Object.freeze({
      load(options, onProgress) {
        const settings = normalizeLoadOptions(options);
        if (activeLoad) {
          if (onProgress) activeLoad.listeners.add(onProgress);
          return activeLoad.promise;
        }
        const listeners = new Set(onProgress ? [onProgress] : []);
        const progressCallback = message => {
          listeners.forEach(listener => listener(message));
        };
        const promise = request("load", settings, progressCallback)
          .finally(() => {
            if (activeLoad && activeLoad.promise === promise) activeLoad = null;
          });
        activeLoad = { promise, listeners };
        return promise;
      },
      evaluate(answer, expected, question, options, onProgress) {
        const settings = normalizeLoadOptions(options);
        return request("evaluate", {
          answer: String(answer || "").slice(0, MAX_ANSWER_LENGTH),
          expected: String(expected || "").slice(0, MAX_ANSWER_LENGTH),
          question: String(question || "").slice(0, MAX_ANSWER_LENGTH),
          maxNewTokens: Math.min(settings.maxNewTokens, MAX_GENERATION_TOKENS)
        }, onProgress);
      },
      cancel() {
        stopWorker(new Error("Der Modell-Ladevorgang wurde abgebrochen."));
      },
      terminate() {
        stopWorker(new Error("Die lokale Modellprüfung wurde beendet."));
      }
    });
  }

  async function evaluateWithFallback(client, answer, expected, question, options, onProgress) {
    if (isExactMatch(answer, expected)) {
      return Object.assign(exactResult(answer, expected), { source: "exact" });
    }

    try {
      if (!client || typeof client.evaluate !== "function") {
        throw new Error("Das lokale Modell ist nicht geladen.");
      }
      return Object.assign(
        validateResult(await client.evaluate(
          answer,
          expected,
          question,
          options,
          onProgress
        )),
        { source: "model" }
      );
    } catch (error) {
      return {
        status: "incorrect",
        explanation:
          "Die lokale Modellprüfung war nicht verfügbar; deshalb wurde nur exakt verglichen.",
        source: "fallback",
        error: error && error.message ? error.message : "Modellfehler",
        stage: error && error.stage ? error.stage : "unknown",
        backend: error && error.backend ? error.backend : ""
      };
    }
  }

  const api = Object.freeze({
    normalizeAnswer,
    isExactMatch,
    validateResult,
    parseModelOutput,
    selectInitialBackend,
    isAppleTouchDevice,
    loadSelectedBackend,
    normalizeLoadOptions,
    exactResult,
    createWorkerClient,
    evaluateWithFallback
  });

  const root = globalThis;
  root.ZUNONeuralEvaluator = api;
})();
