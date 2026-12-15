import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const calls = {
  clients: 0,
  loads: 0,
  evaluations: 0,
  cancellations: 0
};

const fakeClient = {
  async load(_options, onProgress) {
    calls.loads += 1;
    onProgress?.({ message: "Modell bereit.", stage: "ready" });
    return { device: "wasm" };
  },
  async evaluate(answer, expected, question) {
    calls.evaluations += 1;
    assert.equal(answer, "rennen");
    assert.equal(expected, "laufen");
    assert.equal(question, "to run");
    return {
      status: "correct",
      explanation: "Die Antwort trifft die gesuchte Bedeutung."
    };
  },
  cancel() {
    calls.cancellations += 1;
  }
};

const window = {
  ZUNO_DATA: {
    en: {
      synonyms: {},
      translations: {},
      units: {},
      general: "",
      answerAlternatives: {}
    },
    fr: {
      synonyms: {},
      translations: {},
      units: {},
      general: ""
    }
  },
  ZUNONeuralEvaluator: {
    createWorkerClient(workerUrl) {
      calls.clients += 1;
      assert.equal(workerUrl, "js/neural-model-worker.js");
      return fakeClient;
    }
  }
};

const context = vm.createContext({
  window,
  console: { log() {}, warn() {}, error() {} }
});
const source = await readFile(new URL("../js/zuno-ai.js", import.meta.url), "utf8");
vm.runInContext(source, context, { filename: "js/zuno-ai.js" });

const ai = window.ZUNOAI;
const word = { word: "to run", translation: "laufen", language: "en" };

assert.equal(calls.clients, 0, "Loading ZUNO AI must not create a model worker");
assert.equal(ai.matches("laufen", word, "input"), true);
assert.equal(ai.canUseSemanticReview("laufen", word, "input"), false);
assert.equal(calls.clients, 0, "Accepted answers must not initialize the model");
assert.equal(ai.canUseSemanticReview("rennen", word, "input"), true);
assert.equal(ai.canUseSemanticReview("rennen", { ...word, language: "fr" }, "input"), false);
assert.equal(ai.canUseSemanticReview("rennen", word, "choice"), false);
assert.equal(calls.clients, 0, "Eligibility checks must not initialize the model");

const progress = [];
const result = await ai.reviewWithLocalModel(
  "rennen",
  word,
  "input",
  item => progress.push(item)
);
assert.equal(result.status, "correct");
assert.equal(ai.isSemanticModelReady(), true);
assert.equal(calls.clients, 1);
assert.equal(calls.loads, 1);
assert.equal(calls.evaluations, 1);
assert.equal(progress[0].stage, "ready");

ai.cancelSemanticReview();
assert.equal(calls.cancellations, 1);
assert.equal(ai.isSemanticModelReady(), false);
assert.equal(calls.loads, 1, "Cancellation must not trigger an automatic retry");

console.log("ZUNO AI local semantic integration tests passed (stubbed worker; no model download or inference).");
