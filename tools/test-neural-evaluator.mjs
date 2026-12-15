#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = {};
vm.runInNewContext(
  fs.readFileSync(path.join(root, "js/neural-evaluator.js"), "utf8"),
  sandbox,
  { filename: "js/neural-evaluator.js" }
);
const evaluator = sandbox.ZUNONeuralEvaluator;

function result(status, explanation) {
  return { status, explanation };
}

function assertPlainResult(actual, expected) {
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
}

test("accepts only the three statuses and a short German explanation", () => {
  for (const status of ["correct", "partially_correct", "incorrect"]) {
    assertPlainResult(
      evaluator.validateResult(result(status, "Die Bedeutung passt sinngemäß.")),
      result(status, "Die Bedeutung passt sinngemäß.")
    );
  }
});

test("rejects malformed, arbitrary, unsafe, and non-German model output", () => {
  assert.throws(() => evaluator.parseModelOutput("not json"));
  assert.throws(() => evaluator.validateResult(result("maybe", "Die Antwort passt.")));
  assert.throws(() => evaluator.validateResult({
    ...result("correct", "Die Antwort passt genau."),
    confidence: 1
  }));
  assert.throws(() => evaluator.validateResult(result("correct", "The meaning is right.")));
  assert.throws(() => evaluator.validateResult(result("correct", "<b>Die Antwort passt.</b>")));
  assert.throws(() => evaluator.validateResult(result("correct", "x".repeat(241))));
});

test("parses a fenced or surrounded JSON result but validates the payload", () => {
  const expected = result("partially_correct", "Die Antwort ist teilweise richtig.");
  assertPlainResult(
    evaluator.parseModelOutput("```json\n" + JSON.stringify(expected) + "\n```"),
    expected
  );
  assertPlainResult(
    evaluator.parseModelOutput("Ergebnis:\n" + JSON.stringify(expected)),
    expected
  );
});

test("exact answers bypass the model and remain available offline", async () => {
  let called = false;
  const answer = await evaluator.evaluateWithFallback({
    async evaluate() {
      called = true;
      throw new Error("offline");
    }
  }, "  To   avoid. ", "to avoid", "avoid");

  assert.equal(answer.status, "correct");
  assert.equal(answer.source, "exact");
  assert.equal(called, false);
});

test("uses a validated semantic result and falls back safely on errors", async () => {
  const semantic = await evaluator.evaluateWithFallback({
    async evaluate() {
      return result("partially_correct", "Die Antwort passt teilweise zur Bedeutung.");
    }
  }, "shun", "to avoid", "avoid");
  assert.equal(semantic.status, "partially_correct");
  assert.equal(semantic.source, "model");

  const fallback = await evaluator.evaluateWithFallback({
    async evaluate() {
      return { status: "correct", explanation: "This is good." };
    }
  }, "avoidance", "to avoid", "avoid");
  assert.equal(fallback.status, "incorrect");
  assert.equal(fallback.source, "fallback");
  assert.match(fallback.explanation, /exakt/);
});

test("uses WebGPU q4f16 first and retries with the WASM q4 model", async () => {
  const attempts = [];
  const fallback = [];
  const selected = await evaluator.loadWithBackendFallback({
    async supportsWebGPU() { return true; },
    async loadForBackend(device, dtype) {
      attempts.push([device, dtype]);
      if (device === "webgpu") throw new Error("GPU memory unavailable");
      return "CPU model";
    },
    onFallback(error) { fallback.push(error.message); }
  });

  assert.deepEqual(attempts, [["webgpu", "q4f16"], ["wasm", "q4"]]);
  assert.equal(selected.device, "wasm");
  assert.equal(selected.value, "CPU model");
  assert.deepEqual(fallback, ["GPU memory unavailable"]);
});

test("skips WebGPU when unavailable and propagates CPU initialization errors", async () => {
  const attempts = [];
  const selected = await evaluator.loadWithBackendFallback({
    async supportsWebGPU() { return false; },
    async loadForBackend(device, dtype) {
      attempts.push([device, dtype]);
      return "CPU model";
    }
  });
  assert.deepEqual(attempts, [["wasm", "q4"]]);
  assert.equal(selected.device, "wasm");

  await assert.rejects(() => evaluator.loadWithBackendFallback({
    async supportsWebGPU() { throw new Error("adapter error"); },
    async loadForBackend() { throw new Error("memory exhausted"); }
  }), /memory exhausted/);
});

test("normalizes explicit device and generation limits", () => {
  assertPlainResult(
    evaluator.normalizeLoadOptions({ devicePreference: "wasm", maxNewTokens: 96 }),
    { devicePreference: "wasm", maxNewTokens: 96 }
  );
  assertPlainResult(
    evaluator.normalizeLoadOptions({ devicePreference: "unknown", maxNewTokens: 4096 }),
    { devicePreference: "auto", maxNewTokens: 64 }
  );
});

test("creates the worker only when a model request is made", async () => {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.messages = [];
      workers.push(this);
    }
    postMessage(message) {
      this.messages.push(message);
      queueMicrotask(() => {
        this.onmessage({
          data: { id: message.id, type: "progress", message: "Loading" }
        });
        this.onmessage({
          data: {
            id: message.id,
            type: message.type === "load" ? "ready" : "result",
            device: "wasm",
            result: result("correct", "Die Antwort passt genau.")
          }
        });
      });
    }
    terminate() {}
  }

  const client = evaluator.createWorkerClient("js/neural-model-worker.js", FakeWorker);
  assert.equal(workers.length, 0);
  const progress = [];
  const loaded = await client.load({ devicePreference: "wasm" },
    message => progress.push(message.message));
  assert.equal(loaded.device, "wasm");
  assert.equal(workers.length, 1);
  assert.equal(workers[0].options.type, "module");
  assert.deepEqual(progress, ["Loading"]);

  const checked = await client.evaluate("avoid".repeat(50), "to avoid", "avoid");
  assert.equal(checked.status, "correct");
  assert.equal(workers[0].messages[1].maxNewTokens, 64);
  assert.equal(workers[0].messages[1].answer.length, 200);
});

test("coalesces concurrent model loads and forwards progress to each caller", async () => {
  let resolveLoad;
  const workers = [];
  class DeferredWorker {
    constructor() {
      workers.push(this);
    }
    postMessage(message) {
      this.message = message;
      resolveLoad = () => this.onmessage({
        data: { id: message.id, type: "ready", device: "wasm" }
      });
    }
    terminate() {}
  }

  const client = evaluator.createWorkerClient("worker.js", DeferredWorker);
  const progressA = [];
  const progressB = [];
  const first = client.load({ devicePreference: "wasm" }, value => progressA.push(value));
  const second = client.load({ devicePreference: "auto" }, value => progressB.push(value));
  assert.equal(first, second);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].message.devicePreference, "wasm");

  workers[0].onmessage({
    data: { id: workers[0].message.id, type: "progress", message: "Download" }
  });
  resolveLoad();
  await Promise.all([first, second]);
  assert.equal(progressA.length, 1);
  assert.equal(progressB.length, 1);
});

test("cancel terminates the worker and rejects the active load", async () => {
  let terminated = 0;
  let loadMessage;
  class CancellableWorker {
    postMessage(message) {
      loadMessage = message;
    }
    terminate() {
      terminated += 1;
    }
  }

  const client = evaluator.createWorkerClient("worker.js", CancellableWorker);
  const pending = client.load();
  client.cancel();
  await assert.rejects(pending, /abgebrochen/);
  assert.equal(terminated, 1);
});

test("does not automatically retry a failed model load", async () => {
  let loadRequests = 0;
  let workersStarted = 0;
  let workersTerminated = 0;
  class FailingWorker {
    constructor() {
      workersStarted += 1;
    }
    postMessage(message) {
      if (message.type !== "load") return;
      loadRequests += 1;
      queueMicrotask(() => this.onmessage({
        data: {
          id: message.id,
          type: "error",
          code: "network",
          message: "Download failed."
        }
      }));
    }
    terminate() {
      workersTerminated += 1;
    }
  }

  const client = evaluator.createWorkerClient("worker.js", FailingWorker);
  await assert.rejects(client.load(), /Download failed/);
  assert.equal(loadRequests, 1);
  assert.equal(workersStarted, 1);
  assert.equal(workersTerminated, 1);
});
