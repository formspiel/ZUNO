import "./neural-evaluator.js";
import {
  AutoModelForCausalLM,
  AutoTokenizer,
  env
} from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.0";

const MODEL_ID = "onnx-community/Qwen3-0.6B-ONNX";
const MODEL_REVISION = "79346d370dfae34801d26993fda9ae2372900fd0";
const MODEL_LIMITS = Object.freeze({
  maxAnswerChars: 200,
  maxQuestionChars: 200,
  maxGenerationTokens: 96,
  defaultGenerationTokens: 64
});
const evaluator = self.ZUNONeuralEvaluator;

let tokenizer;
let model;
let backend;
let loadPromise;
let inferenceBusy = false;

env.allowRemoteModels = true;
env.useBrowserCache = typeof caches !== "undefined";
env.useWasmCache = typeof caches !== "undefined";

function progress(id, message, details) {
  self.postMessage(Object.assign({
    id,
    type: "progress",
    message
  }, details || {}));
}

function modelProgress(id, event) {
  if (!event || !event.status) return;
  const percent = Number.isFinite(event.progress)
    ? Math.max(0, Math.min(100, Math.round(event.progress)))
    : null;
  progress(id, event.status === "done"
    ? "Modelldatei geladen."
    : "Lade Modellbestandteile …", {
    file: event.file || "",
    percent
  });
}

function supportsWebGPU() {
  return Boolean(
    self.navigator &&
    self.navigator.gpu &&
    typeof self.navigator.gpu.requestAdapter === "function"
  );
}

async function loadModel(id, preference) {
  if (model) return { device: backend };
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    progress(id, "Tokenizer wird geladen …");
    tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, {
      revision: MODEL_REVISION,
      progress_callback: event => modelProgress(id, event)
    });

    progress(id, "Prüfe WebGPU-Unterstützung …");
    const loaded = await evaluator.loadWithBackendFallback({
      async supportsWebGPU() {
        if (preference === "wasm") return false;
        if (!supportsWebGPU()) return false;
        try {
          return Boolean(await self.navigator.gpu.requestAdapter());
        } catch (error) {
          return false;
        }
      },
      loadForBackend: async (device, dtype) => {
        progress(id, device === "webgpu"
          ? "Lade Qwen3 für WebGPU …"
          : "WebGPU nicht verfügbar; lade die WASM/CPU-Variante …");
        const candidate = await AutoModelForCausalLM.from_pretrained(MODEL_ID, {
          revision: MODEL_REVISION,
          dtype,
          device,
          progress_callback: event => modelProgress(id, event)
        });
        return candidate;
      },
      onFallback(error) {
        progress(id, "WebGPU konnte nicht initialisiert werden; wechsle zu WASM/CPU.", {
          detail: error && error.message ? error.message : ""
        });
      }
    });
    model = loaded.value;
    backend = loaded.device;

    progress(id, "Modell geladen; bereite lokale Inferenz vor …");
    return { device: backend };
  })();

  try {
    return await loadPromise;
  } catch (error) {
    await disposeModel().catch(() => {});
    throw error;
  } finally {
    loadPromise = undefined;
  }
}

async function disposeResource(resource) {
  if (!resource) return;
  if (typeof resource.dispose === "function") {
    await resource.dispose();
  } else if (typeof resource.destroy === "function") {
    await resource.destroy();
  }
}

async function disposeModel() {
  const previousModel = model;
  const previousTokenizer = tokenizer;
  model = undefined;
  tokenizer = undefined;
  backend = undefined;
  await Promise.all([
    disposeResource(previousModel),
    disposeResource(previousTokenizer)
  ]);
}

function classifyError(error) {
  const message = error && error.message ? error.message : String(error || "");
  if (/quota|storage.*(full|exceed)|exceeded.*storage/i.test(message)) {
    return {
      code: "storage",
      message: "Der Browser hat nicht genug Speicherplatz für den Modell-Cache. Gib Speicher frei oder nutze die normale Prüfung."
    };
  }
  if (/memory|out of memory|oom|allocation|gpu.*limit/i.test(message)) {
    return {
      code: "memory",
      message: "Nicht genug Arbeitsspeicher für das Modell. Schließe andere Tabs oder verwende die normale Prüfung."
    };
  }
  if (/fetch|network|offline|failed to load|load failed|404|not found/i.test(message)) {
    return {
      code: "network",
      message: "Modell-Download fehlgeschlagen. Prüfe die Verbindung und versuche es erneut."
    };
  }
  return {
    code: "runtime",
    message: "Das lokale Modell konnte nicht gestartet werden. Die normale Prüfung bleibt verfügbar."
  };
}

function extractText(output, inputLength) {
  const generated = output.slice(null, [inputLength, null]);
  return tokenizer.batch_decode(generated, { skip_special_tokens: true })[0];
}

async function evaluate(id, request) {
  if (!model || !tokenizer) {
    throw new Error("Das lokale Modell wurde noch nicht geladen.");
  }
  if (inferenceBusy) {
    throw new Error("Es läuft bereits eine lokale Prüfung. Bitte warte auf das Ergebnis.");
  }
  inferenceBusy = true;
  try {
    return await evaluateOnce(id, request);
  } finally {
    inferenceBusy = false;
  }
}

async function evaluateOnce(id, request) {
  const answer = String(request.answer || "").slice(0, MODEL_LIMITS.maxAnswerChars);
  const expected = String(request.expected || "").slice(0, MODEL_LIMITS.maxAnswerChars);
  const question = String(request.question || "").slice(0, MODEL_LIMITS.maxQuestionChars);
  if (!answer.trim() || !expected.trim()) {
    throw new Error("Antwort oder Musterlösung fehlt.");
  }

  const messages = [
    {
      role: "system",
      content: [
        "Du bewertest eine Antwort zu einer englischen Vokabelaufgabe.",
        "Vergleiche die Bedeutung, nicht nur den Wortlaut.",
        "Bewerte ausschließlich mit correct, partially_correct oder incorrect.",
        "correct bedeutet sinngemäß gleich; partially_correct bedeutet teilweise passende Bedeutung; incorrect bedeutet andere oder fehlende Bedeutung.",
        "Gib eine kurze, sachliche Erklärung auf Deutsch.",
        "Antworte ausschließlich als JSON mit genau den Feldern status und explanation. Kein Markdown und keine zusätzlichen Felder."
      ].join(" ")
    },
    {
      role: "user",
      content: JSON.stringify({ question, learner_answer: answer, expected_answer: expected })
    }
  ];
  const inputs = tokenizer.apply_chat_template(messages, {
    add_generation_prompt: true,
    enable_thinking: false,
    return_dict: true
  });
  const output = await model.generate({
    ...inputs,
    do_sample: false,
    max_new_tokens: Math.max(
      1,
      Math.min(
        Number(request.maxNewTokens) || MODEL_LIMITS.defaultGenerationTokens,
        MODEL_LIMITS.maxGenerationTokens
      )
    )
  });
  return evaluator.parseModelOutput(
    extractText(output, inputs.input_ids.dims[1])
  );
}

self.addEventListener("message", async event => {
  const request = event.data || {};
  const id = request.id;

  try {
    if (request.type === "load") {
      const preference = request.devicePreference === "wasm"
        ? "wasm"
        : "auto";
      const result = await loadModel(id, preference);
      self.postMessage({ id, type: "ready", device: result.device });
    } else if (request.type === "evaluate") {
      const result = await evaluate(id, request);
      self.postMessage({ id, type: "result", result });
    } else if (request.type === "dispose") {
      await disposeModel();
      self.postMessage({ id, type: "disposed" });
    } else {
      throw new Error("Unbekannter Modellauftrag.");
    }
  } catch (error) {
    const classified = classifyError(error);
    self.postMessage({
      id,
      type: "error",
      code: classified.code,
      message: classified.message
    });
  }
});
