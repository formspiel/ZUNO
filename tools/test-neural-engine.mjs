#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = { window: {} };
vm.runInNewContext(
  fs.readFileSync(path.join(root, "js/neural-engine.js"), "utf8"),
  sandbox,
  { filename: "js/neural-engine.js" }
);

const engine = sandbox.window.ZUNONeuralEngine;
const NOW = new Date(2026, 5, 15, 12).getTime();

function answer(progress, id, correct, responseMs, offset) {
  return engine.recordAnswer(
    progress,
    id,
    { correct, responseMs },
    NOW + (offset || 0)
  ).progress;
}

function word(id, language, level, label) {
  return {
    id,
    language,
    level,
    word: label || id,
    translation: "Übersetzung " + id
  };
}

test("migrates legacy counters without inventing answer events or dates", () => {
  const legacyDueAt = NOW + 7200000;
  const result = engine.migrateProgress(JSON.stringify({
    cards: {
      "en-0": { attempts: 8, correct: 6, streak: 2, dueAt: legacyDueAt },
      "fr-4": { attempts: 2, correct: 4, streak: 2, dueAt: 0 },
      broken: null
    }
  }));
  const migrated = result.progress.cards["en-0"];

  assert.equal(result.progress.schemaVersion, 2);
  assert.equal(result.migrated, true);
  assert.equal(migrated.attempts, 8);
  assert.equal(migrated.correct, 6);
  assert.equal(migrated.streak, 2);
  assert.equal(migrated.dueAt, legacyDueAt);
  assert.equal(migrated.lastReviewedAt, null);
  assert.equal(migrated.history.length, 0);
  assert.equal(migrated.masteryEstimated, true);
  assert.equal(result.progress.cards["fr-4"].correct, 2);
  assert.equal(result.progress.cards.broken, undefined);
});

test("rejects malformed or unsupported progress without mutating it", () => {
  assert.throws(() => engine.migrateProgress("{not-json"));
  assert.throws(() => engine.migrateProgress({ schemaVersion: 9, cards: {} }));
});

test("response speed and history adapt intervals and ease per card", () => {
  const empty = engine.emptyProgress();
  const fast = engine.recordAnswer(
    empty,
    "en-0",
    { correct: true, responseMs: 2000 },
    NOW
  );
  const slow = engine.recordAnswer(
    empty,
    "en-1",
    { correct: true, responseMs: 50000 },
    NOW
  );
  const repeated = engine.recordAnswer(
    fast.progress,
    "en-0",
    { correct: true, responseMs: 4000 },
    NOW + fast.card.intervalMs
  );

  assert.ok(fast.card.ease > slow.card.ease);
  assert.ok(fast.card.intervalMs > slow.card.intervalMs);
  assert.ok(repeated.card.intervalMs > fast.card.intervalMs);
  assert.equal(fast.card.history[0].responseMs, 2000);
  assert.equal(fast.card.lastReviewedAt, NOW);
});

test("incorrect answers reset streak and shorten the next interval", () => {
  const first = engine.recordAnswer(
    engine.emptyProgress(),
    "en-0",
    { correct: true, responseMs: 3000 },
    NOW
  );
  const second = engine.recordAnswer(
    first.progress,
    "en-0",
    { correct: false, responseMs: 12000 },
    NOW + first.card.intervalMs
  );

  assert.equal(second.card.streak, 0);
  assert.equal(second.card.correct, 1);
  assert.equal(second.card.history.at(-1).correct, false);
  assert.ok(second.card.intervalMs < first.card.intervalMs);
  assert.ok(second.card.mastery < first.card.mastery);
});

test("per-word history stays bounded", () => {
  let progress = engine.emptyProgress();
  for (let index = 0; index < engine.HISTORY_LIMIT + 5; index += 1) {
    progress = answer(progress, "en-0", index % 2 === 0, index * 1000, index * 1000);
  }
  assert.equal(progress.cards["en-0"].history.length, engine.HISTORY_LIMIT);
});

test("version two sanitizes corrupted records and bounds retained history", () => {
  const history = Array.from({ length: 30 }, (_, index) => ({
    correct: index % 2 === 0,
    responseMs: index * 1000,
    reviewedAt: NOW + index
  }));
  const sessions = Array.from({ length: engine.SESSION_LIMIT + 5 }, () => ({
    startedAt: NOW,
    completedAt: NOW + 1000,
    language: "en",
    level: "B1",
    total: 1,
    correct: 1,
    durationMs: 1000,
    wordIds: ["en-0"]
  }));
  const corrupted = JSON.parse(JSON.stringify({
    schemaVersion: 2,
    cards: {
      invalid: null,
      "en-0": {
        attempts: 6,
        correct: 10,
        streak: 10,
        dueAt: NOW,
        history
      }
    },
    sessions,
    recentWordIds: Array.from({ length: 40 }, (_, index) => "word-" + index)
  }));
  Object.defineProperty(corrupted.cards, "__proto__", {
    value: { attempts: 9, correct: 9, streak: 9, dueAt: NOW },
    enumerable: true
  });
  const result = engine.migrateProgress(corrupted);

  assert.equal(result.progress.cards.invalid, undefined);
  assert.equal(result.progress.cards["__proto__"], undefined);
  assert.equal(result.progress.cards["en-0"].correct, 6);
  assert.equal(result.progress.cards["en-0"].history.length, engine.HISTORY_LIMIT);
  assert.equal(result.progress.sessions.length, engine.SESSION_LIMIT);
  assert.equal(result.progress.recentWordIds.length, engine.RECENT_WORD_LIMIT);
  assert.equal(result.migrated, true);
});

test("detects forgotten, inconsistent, level, and language weaknesses", () => {
  let progress = engine.emptyProgress();
  const english = word("en-forgotten", "en", "B1", "avoid");
  const french = word("fr-steady", "fr", "B1", "attendre");

  [false, true, false, true].forEach((correct, index) => {
    progress = answer(progress, english.id, correct, 18000, index * 60000);
  });
  for (let index = 0; index < 4; index += 1) {
    progress = answer(progress, french.id, true, 2500, (index + 5) * 60000);
  }

  const report = engine.detectWeaknesses([english, french], progress);
  const types = report.weaknesses.map(item => item.type);

  assert.ok(types.includes("forgotten"));
  assert.ok(types.includes("inconsistent"));
  assert.ok(types.includes("slow"));
  assert.ok(types.includes("topic"));
  assert.ok(types.includes("language-gap"));
  assert.equal(report.languageGap.weakerLanguage, "en");
  assert.match(report.weaknesses.find(item => item.type === "forgotten").explanation, /falsch/);
});

test("legacy counters can identify forgotten words without fabricated history", () => {
  const progress = engine.migrateProgress({
    cards: { "en-0": { attempts: 5, correct: 2, streak: 0, dueAt: NOW } }
  }).progress;
  const report = engine.detectWeaknesses(
    [word("en-0", "en", "B1", "forget")],
    progress
  );

  assert.ok(report.weaknesses.some(item => item.type === "forgotten"));
  assert.equal(progress.cards["en-0"].history.length, 0);
});

test("session generation prioritizes due and weak cards while limiting new words", () => {
  let progress = engine.emptyProgress();
  const words = [
    word("en-due", "en", "B1"),
    word("en-weak", "en", "B1"),
    word("en-steady", "en", "B1"),
    word("en-steady-2", "en", "B1"),
    word("en-new-1", "en", "B1"),
    word("en-new-2", "en", "B1"),
    word("en-new-3", "en", "B1")
  ];

  [false, false, true, false].forEach((correct, index) => {
    progress = answer(progress, "en-weak", correct, 18000, index * 60000);
  });
  [true, true, true].forEach((correct, index) => {
    progress = answer(progress, "en-steady", correct, 3000, (index + 5) * 60000);
    progress = answer(progress, "en-steady-2", correct, 3000, (index + 5) * 60000);
  });

  progress.cards["en-due"] = {
    ...progress.cards["en-steady"],
    dueAt: NOW - 60000
  };

  const plan = engine.generateSession(words, progress, {
    language: "en",
    level: "B1",
    size: 5,
    now: NOW,
    recentWordIds: ["en-steady"],
    random: () => 0.5
  });

  assert.equal(plan.words.length, 5);
  assert.equal(plan.words[0].id, "en-due");
  assert.ok(plan.newCount <= 1);
  assert.ok(plan.weakCount >= 1);
  assert.equal(new Set(plan.words.map(item => item.id)).size, 5);
});

test("all-new banks still fill a round and recent words are avoided when possible", () => {
  const freshWords = Array.from({ length: 8 }, (_, index) =>
    word("fr-new-" + index, "fr", "A2")
  );
  const freshPlan = engine.generateSession(
    freshWords,
    engine.emptyProgress(),
    { language: "fr", level: "A2", size: 5, now: NOW, random: () => 0.5 }
  );

  assert.equal(freshPlan.words.length, 5);
  assert.equal(freshPlan.newCount, 5);

  const progress = engine.emptyProgress();
  ["en-recent", "en-other"].forEach((id, index) => {
    progress.cards[id] = {
      attempts: 2,
      correct: 2,
      streak: 2,
      dueAt: NOW + 60 * 60 * 1000,
      intervalMs: 60 * 60 * 1000,
      ease: 2.2,
      mastery: 3,
      lastReviewedAt: NOW - 1000,
      history: [],
      masteryEstimated: false
    };
  });
  const reviewPlan = engine.generateSession(
    [
      word("en-recent", "en", "B1"),
      word("en-other", "en", "B1")
    ],
    progress,
    {
      language: "en",
      level: "B1",
      size: 1,
      now: NOW,
      recentWordIds: ["en-recent"],
      random: () => 0.5
    }
  );
  assert.equal(reviewPlan.words[0].id, "en-other");
});

test("partly learned banks keep new vocabulary to a deliberate share", () => {
  const progress = engine.emptyProgress();
  progress.cards["en-reviewed"] = {
    attempts: 2,
    correct: 1,
    streak: 0,
    dueAt: NOW - 1000,
    intervalMs: 60000,
    ease: 2,
    mastery: 1,
    lastReviewedAt: NOW - 60000,
    history: [],
    masteryEstimated: false
  };
  const words = [
    word("en-reviewed", "en", "B1"),
    ...Array.from({ length: 10 }, (_, index) =>
      word("en-new-" + index, "en", "B1")
    )
  ];
  const plan = engine.generateSession(words, progress, {
    language: "en",
    level: "B1",
    size: 10,
    now: NOW,
    random: () => 0.5
  });

  assert.equal(plan.words.length, 3);
  assert.equal(plan.reviewCount, 1);
  assert.equal(plan.newCount, 2);
});

test("retention trends and upcoming review queues use real local events", () => {
  let progress = engine.emptyProgress();
  progress = answer(progress, "en-0", true, 3000, 0);
  progress = answer(progress, "en-0", false, 12000, 86400000);
  const trend = engine.retentionTrend(progress, 3, NOW + 86400000);
  const upcoming = engine.upcomingReviews(
    [word("en-0", "en", "B1")],
    progress,
    NOW + 2 * 86400000,
    5
  );

  assert.equal(trend.length, 3);
  assert.equal(trend[1].total, 1);
  assert.equal(trend[1].accuracy, 1);
  assert.equal(trend[2].total, 1);
  assert.equal(trend[2].accuracy, 0);
  assert.equal(upcoming.length, 1);
  assert.equal(upcoming[0].id, "en-0");
});
