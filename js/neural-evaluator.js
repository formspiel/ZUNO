/* ZUNO Neural: validated semantic results and lazy local-worker client. */
(() => {
  "use strict";

  const STATUSES = new Set(["correct", "partially_correct", "incorrect"]);
  const GERMAN_MARKERS =
    /\b(antwort|bedeutung|bedeutet|gemeint|passt|teilweise|richtig|falsch|vollständig|genau|fehlt|anders|übersetzung|sinngemäß|ja|nein|nicht)\b/i;
  const MAX_EXPLANATION_LENGTH = 240;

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

  async function loadWithBackendFallback(options) {
    const settings = options || {};
    let supportsWebGPU = false;
    try {
      supportsWebGPU = await settings.supportsWebGPU();
    } catch (error) {
      supportsWebGPU = false;
    }

    if (supportsWebGPU) {
      try {
        return {
          value: await settings.loadForBackend("webgpu", "q4f16"),
          device: "webgpu",
          dtype: "q4f16"
        };
      } catch (error) {
        if (settings.onFallback) settings.onFallback(error);
      }
    }

    return {
      value: await settings.loadForBackend("wasm", "q4"),
      device: "wasm",
      dtype: "q4"
    };
  }

  function exactResult(answer, expected) {
    return {
      status: isExactMatch(answer, expected) ? "correct" : "incorrect",
      explanation: isExactMatch(answer, expected)
        ? "Die Antwort trifft die gesuchte Bedeutung genau."
        : "Die Antwort stimmt nicht genau mit der gesuchten Lösung überein."
    };
  }

  function createWorkerClient(workerUrl, WorkerConstructor) {
    const WorkerType = WorkerConstructor ||
      (typeof Worker === "function" ? Worker : null);
    let worker = null;
    let nextId = 0;
    const pending = new Map();

    function rejectPending(error) {
      pending.forEach(item => item.reject(error));
      pending.clear();
    }

    function stopWorker(error) {
      if (worker) worker.terminate();
      worker = null;
      if (error) rejectPending(error);
    }

    function getWorker() {
      if (worker) return worker;
      if (!WorkerType) throw new Error("Dieser Browser unterstützt keine Web Worker.");

      worker = new WorkerType(workerUrl || "js/neural-model-worker.js", {
        type: "module"
      });
      worker.onmessage = event => {
        const message = event.data || {};
        const request = pending.get(message.id);
        if (!request) return;

        if (message.type === "progress") {
          if (request.onProgress) request.onProgress(message);
          return;
        }
        pending.delete(message.id);
        if (message.type === "error") {
          request.reject(new Error(message.message || "Das lokale Modell ist nicht verfügbar."));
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
        pending.set(id, { resolve, reject, onProgress });
        currentWorker.postMessage(Object.assign({ id, type }, payload || {}));
      });
    }

    return Object.freeze({
      load(onProgress) {
        return request("load", null, onProgress);
      },
      evaluate(answer, expected, question) {
        return request("evaluate", {
          answer: String(answer || "").slice(0, 200),
          expected: String(expected || "").slice(0, 200),
          question: String(question || "").slice(0, 200)
        });
      },
      terminate() {
        stopWorker(new Error("Die lokale Modellprüfung wurde beendet."));
      }
    });
  }

  async function evaluateWithFallback(client, answer, expected, question) {
    if (isExactMatch(answer, expected)) {
      return Object.assign(exactResult(answer, expected), { source: "exact" });
    }

    try {
      if (!client || typeof client.evaluate !== "function") {
        throw new Error("Das lokale Modell ist nicht geladen.");
      }
      return Object.assign(
        validateResult(await client.evaluate(answer, expected, question)),
        { source: "model" }
      );
    } catch (error) {
      return {
        status: "incorrect",
        explanation:
          "Die lokale Modellprüfung war nicht verfügbar; deshalb wurde nur exakt verglichen.",
        source: "fallback",
        error: error && error.message ? error.message : "Modellfehler"
      };
    }
  }

  const api = Object.freeze({
    normalizeAnswer,
    isExactMatch,
    validateResult,
    parseModelOutput,
    loadWithBackendFallback,
    exactResult,
    createWorkerClient,
    evaluateWithFallback
  });

  const root = globalThis;
  root.ZUNONeuralEvaluator = api;
})();
