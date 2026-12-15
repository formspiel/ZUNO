/* ZUNO Neural: versioned progress, adaptive review, and local diagnostics. */
(() => {
  "use strict";

  const SCHEMA_VERSION = 2;
  const HISTORY_LIMIT = 20;
  const SESSION_LIMIT = 90;
  const RECENT_WORD_LIMIT = 30;
  const BASE_INTERVAL_MS = 10 * 60 * 1000;
  const MIN_INTERVAL_MS = 60 * 1000;
  const MAX_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
  const MIN_EASE = 1.3;
  const MAX_EASE = 3;

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function number(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function wholeNumber(value, fallback) {
    return Math.max(0, Math.floor(number(value, fallback)));
  }

  function emptyProgress() {
    return {
      schemaVersion: SCHEMA_VERSION,
      cards: Object.create(null),
      sessions: [],
      recentWordIds: []
    };
  }

  function isWordId(id) {
    return /^(en|fr)-\d+$/.test(id);
  }

  function normalizeEvent(event) {
    if (!event || typeof event !== "object" || typeof event.correct !== "boolean") {
      return null;
    }
    const reviewedAt = wholeNumber(event.reviewedAt, 0);
    if (!reviewedAt) return null;

    return {
      correct: event.correct,
      responseMs: clamp(wholeNumber(event.responseMs, 0), 0, 15 * 60 * 1000),
      reviewedAt
    };
  }

  function normalizeCard(record) {
    if (!record || typeof record !== "object" || Array.isArray(record)) return null;

    const attempts = wholeNumber(record.attempts, 0);
    const history = Array.isArray(record.history)
      ? record.history.map(normalizeEvent).filter(Boolean).slice(-HISTORY_LIMIT)
      : [];

    return {
      attempts,
      correct: Math.min(attempts, wholeNumber(record.correct, 0)),
      streak: Math.min(attempts, wholeNumber(record.streak, 0)),
      dueAt: wholeNumber(record.dueAt, 0),
      intervalMs: clamp(
        wholeNumber(record.intervalMs, BASE_INTERVAL_MS),
        MIN_INTERVAL_MS,
        MAX_INTERVAL_MS
      ),
      ease: clamp(number(record.ease, 2.2), MIN_EASE, MAX_EASE),
      mastery: clamp(number(record.mastery, 0), 0, 5),
      lastReviewedAt: record.lastReviewedAt === null ||
        record.lastReviewedAt === undefined
        ? null
        : wholeNumber(record.lastReviewedAt, 0),
      history,
      masteryEstimated: Boolean(record.masteryEstimated)
    };
  }

  function estimateLegacyMastery(card) {
    if (!card.attempts) return 0;
    const accuracy = card.correct / card.attempts;
    const streak = Math.min(card.streak / 3, 1);
    return Math.round(clamp(accuracy * 2.5 + streak * 2.5, 0, 5));
  }

  function normalizeSession(record) {
    if (!record || typeof record !== "object" ||
        !["en", "fr"].includes(record.language) ||
        typeof record.level !== "string") {
      return null;
    }

    const total = wholeNumber(record.total, 0);
    const startedAt = wholeNumber(record.startedAt, 0);
    const completedAt = wholeNumber(record.completedAt, 0);
    if (!total || !startedAt || completedAt < startedAt) return null;

    return {
      startedAt,
      completedAt,
      language: record.language,
      level: record.level,
      total,
      correct: Math.min(total, wholeNumber(record.correct, 0)),
      durationMs: wholeNumber(record.durationMs, 0),
      wordIds: Array.isArray(record.wordIds)
        ? record.wordIds.filter(id => typeof id === "string").slice(0, total)
        : []
    };
  }

  function normalizeProgress(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
        !parsed.cards || typeof parsed.cards !== "object" ||
        Array.isArray(parsed.cards)) {
      throw new Error("Stored learning data has an unexpected format.");
    }

    const progress = emptyProgress();
    Object.keys(parsed.cards).forEach(id => {
      if (!isWordId(id)) return;
      const card = normalizeCard(parsed.cards[id]);
      if (card) progress.cards[id] = card;
    });

    progress.sessions = Array.isArray(parsed.sessions)
      ? parsed.sessions.map(normalizeSession).filter(Boolean).slice(-SESSION_LIMIT)
      : [];
    progress.recentWordIds = Array.isArray(parsed.recentWordIds)
      ? parsed.recentWordIds.filter(id => typeof id === "string").slice(-RECENT_WORD_LIMIT)
      : [];

    return progress;
  }

  function migrateProgress(raw) {
    if (raw === null || raw === undefined || raw === "") {
      return { progress: emptyProgress(), migrated: false };
    }

    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Stored learning data has an unexpected format.");
    }

    if (parsed.schemaVersion === SCHEMA_VERSION) {
      const progress = normalizeProgress(parsed);
      return {
        progress,
        migrated: JSON.stringify(progress) !== JSON.stringify(parsed)
      };
    }

    if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) {
      throw new Error("Stored learning data uses an unsupported version.");
    }

    const progress = emptyProgress();
    if (!parsed.cards || typeof parsed.cards !== "object" ||
        Array.isArray(parsed.cards)) {
      throw new Error("Legacy learning data has an unexpected format.");
    }

    Object.keys(parsed.cards).forEach(id => {
      if (!isWordId(id)) return;
      const legacy = parsed.cards[id];
      if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) return;

      const attempts = wholeNumber(legacy.attempts, 0);
      const correct = Math.min(attempts, wholeNumber(legacy.correct, 0));
      const streak = Math.min(attempts, wholeNumber(legacy.streak, 0));
      const card = {
        attempts,
        correct,
        streak,
        dueAt: wholeNumber(legacy.dueAt, 0),
        intervalMs: BASE_INTERVAL_MS,
        ease: 2.2,
        mastery: 0,
        lastReviewedAt: null,
        history: [],
        masteryEstimated: true
      };
      card.mastery = estimateLegacyMastery(card);
      progress.cards[id] = card;
    });

    return { progress, migrated: true };
  }

  function recentAccuracy(history) {
    const recent = history.slice(-5);
    if (!recent.length) return 0;
    return recent.filter(event => event.correct).length / recent.length;
  }

  function recordAnswer(progress, wordId, result, now) {
    const previous = normalizeCard(progress.cards[wordId]) || normalizeCard({});
    const correct = Boolean(result.correct);
    const responseMs = clamp(
      wholeNumber(result.responseMs, 0),
      0,
      15 * 60 * 1000
    );
    const reviewedAt = wholeNumber(now, Date.now());
    const attempts = previous.attempts + 1;
    const streak = correct ? previous.streak + 1 : 0;
    const history = previous.history.concat([{
      correct,
      responseMs,
      reviewedAt
    }]).slice(-HISTORY_LIMIT);
    const accuracy = recentAccuracy(history);
    const easeChange = !correct
      ? -0.25
      : responseMs < 5000 ? 0.12 : responseMs > 30000 ? -0.12 : 0;
    const ease = clamp(previous.ease + easeChange, MIN_EASE, MAX_EASE);
    const masteryChange = !correct
      ? -1
      : responseMs < 5000 ? 1 : responseMs > 30000 ? 0.25 : 0.5;
    const mastery = clamp(previous.mastery + masteryChange, 0, 5);
    const speedFactor = responseMs < 5000
      ? 1.2
      : responseMs > 30000 ? 0.75 : 1;
    const performanceFactor = 0.6 + accuracy * 0.8;
    const startingInterval = previous.attempts
      ? Math.max(MIN_INTERVAL_MS, previous.intervalMs)
      : BASE_INTERVAL_MS;
    const intervalMs = correct
      ? clamp(
        startingInterval * (previous.attempts ? ease : 1) *
          speedFactor * performanceFactor,
        MIN_INTERVAL_MS,
        MAX_INTERVAL_MS
      )
      : Math.max(MIN_INTERVAL_MS, Math.min(BASE_INTERVAL_MS, previous.intervalMs * 0.2));

    const nextCard = {
      attempts,
      correct: previous.correct + (correct ? 1 : 0),
      streak,
      dueAt: reviewedAt + intervalMs,
      intervalMs,
      ease,
      mastery,
      lastReviewedAt: reviewedAt,
      history,
      masteryEstimated: false
    };

    return {
      progress: Object.assign({}, progress, {
        cards: Object.assign({}, progress.cards, { [wordId]: nextCard })
      }),
      card: nextCard
    };
  }

  function answerHistory(card) {
    return Array.isArray(card.history) ? card.history.slice(-8) : [];
  }

  function scoreWeakness(card) {
    const events = answerHistory(card);
    if (!events.length) {
      const attempts = wholeNumber(card.attempts, 0);
      return attempts
        ? clamp((1 - wholeNumber(card.correct, 0) / attempts) * 0.8, 0, 1)
        : 0;
    }

    const misses = events.filter(event => !event.correct).length;
    let switches = 0;
    for (let index = 1; index < events.length; index += 1) {
      if (events[index].correct !== events[index - 1].correct) switches += 1;
    }
    const slow = events.filter(event => event.responseMs >= 20000).length;
    const masteryRisk = (5 - clamp(number(card.mastery, 0), 0, 5)) / 5;
    return clamp(
      (misses / events.length) * 0.65 +
        (events.length > 1 ? switches / (events.length - 1) * 0.25 : 0) +
        (slow / events.length) * 0.1 +
        masteryRisk * 0.1,
      0,
      1
    );
  }

  function languageName(language) {
    return language === "fr" ? "Französisch" : "Englisch";
  }

  function detectWeaknesses(words, progress) {
    const weaknesses = [];
    const topicMap = new Map();
    const languageMap = new Map();

    words.forEach(word => {
      const card = normalizeCard(progress.cards[word.id]) || normalizeCard({});
      const events = answerHistory(card);
      const recent = events.slice(-8);
      const misses = recent.filter(event => !event.correct).length;
      const successes = recent.length - misses;
      const accuracy = recent.length
        ? successes / recent.length
        : card.attempts ? card.correct / card.attempts : null;
      const observedMisses = recent.length
        ? misses
        : Math.max(0, card.attempts - card.correct);
      const observedTotal = recent.length || card.attempts;
      const averageResponseMs = recent.length
        ? recent.reduce((sum, event) => sum + event.responseMs, 0) / recent.length
        : 0;
      const language = word.language || word.id.split("-")[0];
      const wordLabel = word.word;

      if (card.attempts >= 3 && accuracy !== null &&
          observedMisses >= 2 && accuracy <= 0.6) {
        weaknesses.push({
          type: "forgotten",
          wordId: word.id,
          language,
          word: wordLabel,
          level: word.level,
          score: scoreWeakness(card),
          explanation: recent.length
            ? misses + " von " + recent.length +
              " letzten Antworten waren falsch. Dieses Wort wird häufig vergessen."
            : observedMisses + " von " + observedTotal +
              " gespeicherten Antworten waren falsch. Dieses Wort wird häufig vergessen."
        });
      }

      let switches = 0;
      for (let index = 1; index < recent.length; index += 1) {
        if (recent[index].correct !== recent[index - 1].correct) switches += 1;
      }
      if (recent.length >= 4 && misses >= 2 && successes >= 2 && switches >= 2) {
        weaknesses.push({
          type: "inconsistent",
          wordId: word.id,
          language,
          word: wordLabel,
          level: word.level,
          score: scoreWeakness(card),
          explanation: "Die letzten Antworten wechseln häufig zwischen richtig und falsch."
        });
      }

      if (recent.length >= 3 && averageResponseMs >= 15000) {
        weaknesses.push({
          type: "slow",
          wordId: word.id,
          language,
          word: wordLabel,
          level: word.level,
          score: Math.min(1, averageResponseMs / 45000),
          explanation: "Die letzten Antworten dauerten im Schnitt " +
            Math.round(averageResponseMs / 1000) +
            " Sekunden. Zusätzliche Abrufübung kann das Tempo festigen."
        });
      }

      const topicKey = language + ":" + word.level;
      const topic = topicMap.get(topicKey) || {
        language,
        level: word.level,
        correct: 0,
        total: 0
      };
      topic.correct += card.correct;
      topic.total += card.attempts;
      topicMap.set(topicKey, topic);

      const languageStats = languageMap.get(language) || {
        language,
        correct: 0,
        total: 0,
        masteryTotal: 0,
        reviewedWords: 0
      };
      languageStats.correct += card.correct;
      languageStats.total += card.attempts;
      if (card.attempts > 0) {
        languageStats.masteryTotal += card.mastery;
        languageStats.reviewedWords += 1;
      }
      languageMap.set(language, languageStats);
    });

    topicMap.forEach(topic => {
      if (topic.total < 4 || topic.correct / topic.total >= 0.7) return;
      const label = languageName(topic.language) + " · " + topic.level;
      weaknesses.push({
        type: "topic",
        key: topic.language + ":" + topic.level,
        language: topic.language,
        level: topic.level,
        score: 1 - topic.correct / topic.total,
        explanation: label + ": " + topic.correct + " von " + topic.total +
          " Antworten richtig (" +
          Math.round(topic.correct / topic.total * 100) +
          "%). Dieser Lernbereich braucht zusätzliche Übung."
      });
    });

    const languageStats = [...languageMap.values()];
    const english = languageMap.get("en");
    const french = languageMap.get("fr");
    let languageGap = null;
    if (english && french && english.total >= 3 && french.total >= 3) {
      const englishRate = english.correct / english.total;
      const frenchRate = french.correct / french.total;
      if (Math.abs(englishRate - frenchRate) >= 0.15) {
        const weaker = englishRate < frenchRate ? english : french;
        const stronger = weaker.language === "en" ? french : english;
        languageGap = {
          weakerLanguage: weaker.language,
          strongerLanguage: stronger.language,
          difference: Math.round(Math.abs(englishRate - frenchRate) * 100),
          explanation: languageName(weaker.language) + " liegt bei " +
            Math.round(weaker.correct / weaker.total * 100) +
            "%, " + languageName(stronger.language) + " bei " +
            Math.round(stronger.correct / stronger.total * 100) +
            "%. Plane mehr Wiederholungen für " + languageName(weaker.language) + " ein."
        };
        weaknesses.push({
          type: "language-gap",
          score: Math.abs(englishRate - frenchRate),
          explanation: languageGap.explanation
        });
      }
    }

    weaknesses.sort((left, right) => right.score - left.score);
    languageStats.forEach(item => {
      item.accuracy = item.total ? item.correct / item.total : null;
      item.averageMastery = item.reviewedWords
        ? item.masteryTotal / item.reviewedWords
        : 0;
      delete item.masteryTotal;
    });

    return { weaknesses, languageStats, languageGap };
  }

  function recentEvents(progress) {
    return Object.entries(progress.cards).flatMap(([wordId, card]) =>
      (card.history || []).map(event => Object.assign({ wordId }, event))
    );
  }

  function retentionTrend(progress, days, now) {
    const count = Math.max(1, wholeNumber(days, 14));
    const today = new Date(wholeNumber(now, Date.now()));
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const allEvents = recentEvents(progress);
    const results = [];

    for (let offset = count - 1; offset >= 0; offset -= 1) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() - offset);
      const key = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
      ].join("-");
      const startAt = date.getTime();
      const endAt = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() + 1
      ).getTime();
      const events = allEvents.filter(event =>
        event.reviewedAt >= startAt && event.reviewedAt < endAt
      );
      const correct = events.filter(event => event.correct).length;
      results.push({
        date: key,
        total: events.length,
        correct,
        accuracy: events.length ? correct / events.length : null
      });
    }

    return results;
  }

  function upcomingReviews(words, progress, now, limit) {
    const lookup = new Map(words.map(word => [word.id, word]));
    const currentTime = wholeNumber(now, Date.now());
    const maximum = Math.max(0, wholeNumber(limit, 8));

    return Object.keys(progress.cards).reduce((reviews, wordId) => {
      const word = lookup.get(wordId);
      const card = normalizeCard(progress.cards[wordId]);
      if (!word || !card || !card.attempts) return reviews;
      reviews.push(Object.assign({}, word, {
        dueAt: card.dueAt,
        overdueMs: Math.max(0, currentTime - card.dueAt),
        mastery: card.mastery
      }));
      return reviews;
    }, []).sort((left, right) =>
      left.dueAt - right.dueAt || right.overdueMs - left.overdueMs
    ).slice(0, maximum);
  }

  function shuffledRank(items, recentIds, random, score) {
    const recent = new Set(recentIds || []);
    return items.map(word => ({
      word,
      score: score ? score(word) : 0,
      recent: recent.has(word.id) ? 1 : 0,
      tie: random()
    })).sort((left, right) =>
      right.score - left.score ||
      left.recent - right.recent ||
      left.tie - right.tie ||
      left.word.id.localeCompare(right.word.id)
    ).map(item => item.word);
  }

  function generateSession(words, progress, options) {
    const settings = options || {};
    const now = wholeNumber(settings.now, Date.now());
    const requestedSize = clamp(wholeNumber(settings.size, 10), 1, 30);
    const random = typeof settings.random === "function" ? settings.random : Math.random;
    const recentIds = settings.recentWordIds || progress.recentWordIds || [];
    const bank = words.filter(word =>
      (!settings.language || word.language === settings.language) &&
      (!settings.level || word.level === settings.level)
    );
    const due = [];
    const weak = [];
    const steady = [];
    const fresh = [];

    bank.forEach(word => {
      const card = normalizeCard(progress.cards[word.id]) || normalizeCard({});
      if (!card.attempts) {
        fresh.push(word);
      } else if (card.dueAt <= now) {
        due.push(word);
      } else if (scoreWeakness(card) >= 0.3) {
        weak.push(word);
      } else {
        steady.push(word);
      }
    });

    const dueRanked = shuffledRank(due, recentIds, random, word =>
      now - (normalizeCard(progress.cards[word.id]) || {}).dueAt
    );
    const weakRanked = shuffledRank(weak, recentIds, random, word =>
      scoreWeakness(normalizeCard(progress.cards[word.id]) || {})
    );
    const steadyRanked = shuffledRank(steady, recentIds, random, word =>
      -(normalizeCard(progress.cards[word.id]) || {}).lastReviewedAt || 0
    );
    const freshRanked = shuffledRank(fresh, recentIds, random);
    const availableReviews = dueRanked.length + weakRanked.length + steadyRanked.length;
    const newTarget = freshRanked.length && availableReviews
      ? Math.min(freshRanked.length, Math.max(1, Math.round(requestedSize * 0.2)))
      : Math.min(freshRanked.length, requestedSize);
    const size = availableReviews
      ? Math.min(requestedSize, availableReviews + newTarget)
      : newTarget;
    const reviewLimit = size - newTarget;
    const selected = [];
    const selectedIds = new Set();
    const add = items => {
      for (const word of items) {
        if (selected.length >= size) break;
        if (selectedIds.has(word.id)) continue;
        selectedIds.add(word.id);
        selected.push(word);
      }
    };

    add(dueRanked.slice(0, reviewLimit));
    add(weakRanked.slice(0, Math.max(0, reviewLimit - selected.length)));
    add(steadyRanked.slice(0, Math.max(0, reviewLimit - selected.length)));
    add(freshRanked.slice(0, newTarget));
    add(dueRanked);
    add(weakRanked);
    add(steadyRanked);
    add(freshRanked);

    const newCount = selected.filter(word =>
      !(progress.cards[word.id] && progress.cards[word.id].attempts)
    ).length;
    return {
      requestedSize,
      words: selected,
      newCount,
      reviewCount: selected.length - newCount,
      weakCount: selected.filter(word =>
        scoreWeakness(normalizeCard(progress.cards[word.id]) || {}) >= 0.3
      ).length
    };
  }

  window.ZUNONeuralEngine = Object.freeze({
    SCHEMA_VERSION,
    HISTORY_LIMIT,
    SESSION_LIMIT,
    RECENT_WORD_LIMIT,
    emptyProgress,
    migrateProgress,
    recordAnswer,
    scoreWeakness,
    detectWeaknesses,
    retentionTrend,
    upcomingReviews,
    generateSession
  });
})();
