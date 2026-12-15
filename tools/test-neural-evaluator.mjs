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
  const loaded = await client.load(message => progress.push(message.message));
  assert.equal(loaded.device, "wasm");
  assert.equal(workers.length, 1);
  assert.equal(workers[0].options.type, "module");
  assert.deepEqual(progress, ["Loading"]);

  const checked = await client.evaluate("avoid", "to avoid", "avoid");
  assert.equal(checked.status, "correct");
});
