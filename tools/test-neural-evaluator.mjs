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

test("selects WebGPU when available and WASM when unavailable or explicitly preferred", async () => {
  const selected = await evaluator.selectInitialBackend({
    devicePreference: "auto",
    async supportsWebGPU() { return true; },
  });

  const unavailable = await evaluator.selectInitialBackend({
    devicePreference: "auto",
    async supportsWebGPU() { return false; },
  });

  const preferred = await evaluator.selectInitialBackend({
    devicePreference: "wasm",
    async supportsWebGPU() {
      assert.fail("WASM preference must not probe WebGPU");
    }
  });

  assertPlainResult(selected, { device: "webgpu", dtype: "q4f16" });
  assertPlainResult(unavailable, { device: "wasm", dtype: "q4" });
  assertPlainResult(preferred, { device: "wasm", dtype: "q4" });

  const adapterError = await evaluator.selectInitialBackend({
    devicePreference: "auto",
    async supportsWebGPU() { throw new Error("adapter error"); },
  });
  assertPlainResult(adapterError, { device: "wasm", dtype: "q4" });
});

test("prefers WASM on iPadOS and touch-enabled iPad desktop mode", async () => {
  assert.equal(evaluator.isAppleTouchDevice({
    userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)",
    platform: "iPad",
    maxTouchPoints: 5
  }), true);
  assert.equal(evaluator.isAppleTouchDevice({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    platform: "MacIntel",
    maxTouchPoints: 5
  }), true);
  assert.equal(evaluator.isAppleTouchDevice({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    platform: "MacIntel",
    maxTouchPoints: 1
  }), false);

  const selected = await evaluator.selectInitialBackend({
    devicePreference: "auto",
    preferWasm: true,
    async supportsWebGPU() {
      assert.fail("Touch Apple devices must not probe WebGPU in automatic mode");
    }
  });
  assertPlainResult(selected, { device: "wasm", dtype: "q4" });
});

test("does not switch backend after WebGPU initialization fails", async () => {
  const attempts = [];
  await assert.rejects(() => evaluator.loadSelectedBackend({
    devicePreference: "auto",
    async supportsWebGPU() { return true; },
    async loadForBackend(device, dtype) {
      attempts.push([device, dtype]);
      throw new Error("GPU memory unavailable");
    }
  }), /GPU memory unavailable/);

  assert.deepEqual(attempts, [["webgpu", "q4f16"]]);
});

test("normalizes explicit device and generation limits", () => {
  assertPlainResult(
    evaluator.normalizeLoadOptions({ devicePreference: "wasm", maxNewTokens: 96 }),
    { devicePreference: "wasm", preferWasm: false, maxNewTokens: 96 }
  );
  assertPlainResult(
    evaluator.normalizeLoadOptions({ devicePreference: "unknown", maxNewTokens: 4096 }),
    { devicePreference: "auto", preferWasm: false, maxNewTokens: 64 }
  );
});

test("passes iPadOS desktop-mode backend preference from the page to the worker", () => {
  const sentMessages = [];
  const originalNavigator = sandbox.navigator;
  sandbox.navigator = {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    platform: "MacIntel",
    maxTouchPoints: 5
  };
  class RecordingWorker {
    constructor() {}
    postMessage(message) { sentMessages.push(message); }
    terminate() {}
  }

  const client = evaluator.createWorkerClient("worker.js", RecordingWorker);
  const loadPromise = client.load().catch(error => error);
  assertPlainResult(sentMessages[0], {
    id: 1,
    type: "load",
    devicePreference: "auto",
    preferWasm: true,
    maxNewTokens: 64
  });
  client.cancel();
  return loadPromise.then(() => {
    if (originalNavigator === undefined) delete sandbox.navigator;
    else sandbox.navigator = originalNavigator;
  });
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
          data: {
            id: message.id,
            type: "progress",
            stage: message.type === "load" ? "downloading" : "first-inference",
            message: "Loading"
          }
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
    message => progress.push(message));
  assert.equal(loaded.device, "wasm");
  assert.equal(workers.length, 1);
  assert.equal(workers[0].options.type, "module");
  assert.equal(progress[0].stage, "downloading");
  assert.equal(progress[0].message, "Loading");

  const inferenceProgress = [];
  const checked = await client.evaluate(
    "avoid".repeat(50),
    "to avoid",
    "avoid",
    undefined,
    message => inferenceProgress.push(message)
  );
  assert.equal(checked.status, "correct");
  assert.equal(workers[0].messages[1].maxNewTokens, 64);
  assert.equal(workers[0].messages[1].answer.length, 200);
  assert.equal(inferenceProgress[0].stage, "first-inference");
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
  let worker;
  let terminated = 0;
  class CancellableWorker {
    constructor() {
      worker = this;
    }
    postMessage() {}
    terminate() {
      terminated += 1;
    }
  }

  const client = evaluator.createWorkerClient("worker.js", CancellableWorker);
  const pending = client.load();
  client.cancel();
  await assert.rejects(pending, /abgebrochen/);
  assert.equal(terminated, 1);
  assert.equal(worker.onmessage, null);
  assert.equal(worker.onerror, null);
});

test("preserves initialization stage on a worker crash and terminates it", async () => {
  let worker;
  let loadMessage;
  let terminated = 0;
  class CrashingWorker {
    constructor() {
      worker = this;
    }
    postMessage(message) {
      loadMessage = message;
    }
    terminate() {
      terminated += 1;
    }
  }

  const client = evaluator.createWorkerClient("worker.js", CrashingWorker);
  const pending = client.load();
  worker.onmessage({
    data: {
      id: loadMessage.id,
      type: "progress",
      stage: "initializing",
      backend: "webgpu",
      message: "Creating ONNX session"
    }
  });
  worker.onerror({ message: "GPU worker stopped." });

  await assert.rejects(pending, error => {
    assert.match(error.message, /GPU worker stopped/);
    assert.equal(error.stage, "initializing");
    assert.equal(error.backend, "webgpu");
    return true;
  });
  assert.equal(terminated, 1);
});

test("terminates a worker after WebGPU initialization failure without retrying", async () => {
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
          code: "memory",
          stage: "initializing",
          backend: "webgpu",
          message: "WebGPU session initialization failed.",
          diagnostic: {
            name: "GPUValidationError",
            message: "Unsupported buffer usage during session creation.\n" + "x".repeat(1100),
            stage: "initializing",
            backend: "webgpu",
            learnerAnswer: "must not be forwarded"
          }
        }
      }));
    }
    terminate() {
      workersTerminated += 1;
    }
  }

  const client = evaluator.createWorkerClient("worker.js", FailingWorker);
  await assert.rejects(client.load(), error => {
    assert.match(error.message, /WebGPU session initialization failed/);
    assert.equal(error.stage, "initializing");
    assert.equal(error.backend, "webgpu");
    assert.equal(error.diagnostic.name, "GPUValidationError");
    assert.equal(error.diagnostic.message.length, 1000);
    assert.doesNotMatch(error.diagnostic.message, /[\u0000-\u001f\u007f]/);
    assert.deepEqual(
      Object.keys(error.diagnostic).sort(),
      ["backend", "message", "name", "stage"]
    );
    return true;
  });
  assert.equal(loadRequests, 1);
  assert.equal(workersStarted, 1);
  assert.equal(workersTerminated, 1);
});

test("a later backend attempt requires a separate explicit load request", async () => {
  const attempts = [];
  class ExplicitBackendWorker {
    postMessage(message) {
      attempts.push(message.devicePreference);
      queueMicrotask(() => {
        this.onmessage({
          data: {
            id: message.id,
            type: message.devicePreference === "auto" ? "error" : "ready",
            stage: "initializing",
            backend: "webgpu",
            message: "Initialization failed.",
            device: "wasm"
          }
        });
      });
    }
    terminate() {}
  }

  const client = evaluator.createWorkerClient("worker.js", ExplicitBackendWorker);
  await assert.rejects(client.load({ devicePreference: "auto" }), /Initialization failed/);
  assert.deepEqual(attempts, ["auto"]);

  const ready = await client.load({ devicePreference: "wasm" });
  assert.equal(ready.device, "wasm");
  assert.deepEqual(attempts, ["auto", "wasm"]);
});
