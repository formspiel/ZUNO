import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createContext, ROOT } from "../baseline/inventory.mjs";

const { context } = createContext();
const vmContext = vm.createContext(context);
const feedback = context.document.getElementById("feedbackArea");
const feedbackChildren = [];
Object.defineProperty(feedback, "innerHTML", {
  get() {
    return "";
  },
  set() {
    feedbackChildren.length = 0;
  }
});
feedback.appendChild = child => feedbackChildren.push(child);
context.document.createElement = tag => ({
  tagName: tag,
  children: [],
  handlers: {},
  classList: { add() {}, remove() {}, toggle() {} },
  appendChild(child) { this.children.push(child); },
  append(...children) { this.children.push(...children); },
  addEventListener(type, handler) { this.handlers[type] = handler; },
  setAttribute() {},
  focus() {}
});
context.document.querySelectorAll = () => [];
let workerCreates = 0;
let modelLoads = 0;
let inferences = 0;
let progressAnswers = [];
let failNextInference = false;
const requestedBackends = [];
context.ZUNONeuralEvaluator = {
  createWorkerClient() {
    workerCreates += 1;
    return {
      async load(options) {
        modelLoads += 1;
        requestedBackends.push(options.devicePreference);
        return { device: "wasm" };
      },
      async evaluate() {
        inferences += 1;
        if (failNextInference) {
          failNextInference = false;
          const error = new Error("WebGPU session failed.");
          error.backend = "webgpu";
          error.stage = "first-inference";
          error.diagnostic = {
            name: "Error",
            message: "WebGPU session failed.",
            stage: "first-inference",
            backend: "webgpu"
          };
          throw error;
        }
        return {
          status: "correct",
          explanation: "Die Antwort trifft die gesuchte Bedeutung."
        };
      },
      cancel() {}
    };
  }
};

for (const file of ["data/en.js", "data/fr.js", "data/fr-units.js", "data/de.js"]) {
  vm.runInContext(await readFile(`${ROOT}/${file}`, "utf8"), vmContext, { filename: file });
}
vm.runInContext(await readFile(`${ROOT}/js/core.js`, "utf8"), vmContext, {
  filename: "js/core.js"
});
vm.runInContext(await readFile(`${ROOT}/js/zuno-ai.js`, "utf8"), vmContext, {
  filename: "js/zuno-ai.js"
});
context.updateDashboard = () => {};
context.saveState = () => {};
context.ZUNOProgress = {
  onDashboardUpdate() {},
  onAnswer(correct) {
    progressAnswers.push(correct);
  }
};

const word = { id: "general-en-test", word: "to run", translation: "laufen", language: "en", school: false };
const state = vm.runInContext("state", context);
state.currentMode = "input";
state.session = [word];
state.index = 0;

context.checkAnswer("laufen", word);
assert.equal(state.correct, 1);
assert.equal(workerCreates, 0, "Accepted answers must never start model work");
assert.deepEqual(progressAnswers, [true]);

state.answered = false;
state.correct = 0;
state.wrong = 0;
state.xp = 0;
state.sessionFinished = false;
progressAnswers = [];
context.checkAnswer("rennen", word);
assert.equal(workerCreates, 0, "A rejected answer must wait for explicit user consent");
assert.equal(state.correct, 0);
assert.equal(state.wrong, 0, "Scoring waits while the learner chooses whether to ask the model");

const actions = feedbackChildren.find(child => child.className === "zuno-semantic-actions");
assert.ok(actions, "A semantic-review action is shown for an unmatched English answer");
const reviewButton = actions.children.find(child => child.textContent === "Mit lokaler KI prüfen");
assert.ok(reviewButton);
reviewButton.handlers.click();
await new Promise(resolve => setTimeout(resolve, 0));

assert.equal(workerCreates, 1);
assert.equal(modelLoads, 1);
assert.equal(inferences, 1);
assert.equal(state.correct, 1, "A validated semantic correct result receives the existing correct-answer score");
assert.equal(state.wrong, 0);
assert.deepEqual(progressAnswers, [true]);

state.answered = false;
state.correct = 0;
state.wrong = 0;
state.xp = 0;
state.sessionFinished = false;
progressAnswers = [];
context.checkAnswer("rennen", word);
assert.equal(workerCreates, 1, "A ready model instance must be reused");
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(inferences, 2, "A loaded model reviews a later unmatched answer");
assert.equal(state.correct, 1);
assert.deepEqual(progressAnswers, [true]);

state.answered = false;
state.correct = 0;
state.wrong = 0;
state.xp = 0;
state.sessionFinished = false;
progressAnswers = [];
failNextInference = true;
context.checkAnswer("rennen", word);
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(state.correct, 0, "A model failure must not score an answer before the learner chooses");
assert.equal(state.wrong, 0);
const failureActions = feedbackChildren.find(child => child.className === "zuno-semantic-actions");
assert.ok(failureActions, "A recoverable model failure shows explicit choices");
const wasmButton = failureActions.children.find(
  child => child.textContent === "WASM/CPU ausdrücklich versuchen"
);
assert.ok(wasmButton, "WebGPU failures offer a clearly labeled explicit WASM retry");
wasmButton.handlers.click();
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(requestedBackends, ["auto", "wasm"]);
assert.equal(state.correct, 1, "An explicitly selected WASM retry can complete scoring");

console.log("Core vocabulary integration tests passed (stubbed worker only).");
