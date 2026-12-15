/* ZUNO Neural: adaptive review with an isolated, optional local model. */
(() => {
  "use strict";

  const STORAGE_KEY = "zuno_neural_progress_v1";
  const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
  const engine = window.ZUNONeuralEngine;
  const evaluator = window.ZUNONeuralEvaluator;
  const $ = id => document.getElementById(id);

  const elements = {
    notice: $("neuralNotice"),
    home: $("neuralHome"),
    lesson: $("neuralLesson"),
    summary: $("neuralSummary"),
    setupForm: $("neuralSetupForm"),
    language: $("neuralLanguage"),
    level: $("neuralLevel"),
    direction: $("neuralDirection"),
    goal: $("neuralGoal"),
    availability: $("neuralAvailability"),
    start: $("neuralStartButton"),
    startLabel: $("neuralStartLabel"),
    modelLoad: $("neuralModelLoadButton"),
    modelCancel: $("neuralModelCancelButton"),
    modelWasm: $("neuralModelWasmButton"),
    modelDevice: $("neuralModelDevice"),
    maxTokens: $("neuralMaxTokens"),
    modelEnabled: $("neuralModelEnabled"),
    modelProgress: $("neuralModelProgress"),
    modelStatus: $("neuralModelStatus"),
    wordCount: $("neuralWordCount"),
    dueCount: $("neuralDueCount"),
    answeredCount: $("neuralAnsweredCount"),
    overallMastery: $("neuralOverallMastery"),
    masteryTrack: $("neuralMasteryTrack"),
    masteryFill: $("neuralMasteryFill"),
    masteryNote: $("neuralMasteryNote"),
    retentionChart: $("neuralRetentionChart"),
    retentionSummary: $("neuralRetentionSummary"),
    retentionNote: $("neuralRetentionNote"),
    languageStats: $("neuralLanguageStats"),
    languageGap: $("neuralLanguageGap"),
    weaknessList: $("neuralWeaknessList"),
    upcomingList: $("neuralUpcomingList"),
    historyList: $("neuralHistoryList"),
    questionCount: $("neuralQuestionCount"),
    progress: $("neuralProgressFill"),
    progressBar: document.querySelector(".neural-progress"),
    queueHint: $("neuralQueueHint"),
    questionDirection: $("neuralQuestionDirection"),
    question: $("questionTitle"),
    answerForm: $("neuralAnswerForm"),
    answer: $("neuralAnswer"),
    feedback: $("neuralFeedback"),
    submit: $("neuralSubmitButton"),
    skip: $("neuralSkipButton"),
    next: $("neuralNextButton"),
    summaryCopy: $("neuralSummaryCopy"),
    score: $("neuralScore"),
    accuracy: $("neuralAccuracy")
  };

  let wordBanks = {};
  let progressByWord = {};
  let storageAvailable = false;
  let storageWarning = "";
  let migrationNotice = "";
  let session = null;
  const modelClient = evaluator
    ? evaluator.createWorkerClient("js/neural-model-worker.js")
    : null;
  let modelReady = false;
  let modelBusy = false;
  let modelLoadAttempt = 0;

  function showNotice(message, kind) {
    elements.notice.textContent = message;
    elements.notice.dataset.kind = kind || "info";
    elements.notice.hidden = !message;
  }

  function refreshNotice() {
    if (!storageAvailable) {
      showNotice(storageWarning, "warning");
      return;
    }
    showNotice(migrationNotice, migrationNotice ? "info" : "");
  }

  function parseBank(language) {
    const database = window.ZUNO_DATA &&
      window.ZUNO_DATA[language] &&
      window.ZUNO_DATA[language].general;

    if (typeof database !== "string") return [];

    return database.split(/\r?\n/).filter(Boolean).reduce((words, line, index) => {
      const parts = line.split("|");
      const word = (parts[0] || "").trim();
      const translation = (parts[1] || "").trim();
      const level = (parts[2] || "").trim().toUpperCase();

      if (word && translation && LEVELS.includes(level)) {
        words.push({
          id: language + "-" + index,
          language,
          language,
          word,
          translation,
          level
        });
      }

      return words;
    }, []);
  }

  function loadProgress() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const migration = engine.migrateProgress(raw);
      progressByWord = migration.progress;
      storageAvailable = true;
      if (migration.migrated) {
        migrationNotice = "Dein bisheriger Fortschritt wurde ins adaptive Lernformat übernommen.";
        saveProgress();
      }
      refreshNotice();
    } catch (error) {
      progressByWord = engine.emptyProgress();
      storageAvailable = false;
      storageWarning = "Gespeicherter Fortschritt ist nicht verfügbar. Dieses Training läuft nur vorübergehend im Arbeitsspeicher.";
      refreshNotice();
      console.warn("ZUNO Neural: local progress is unavailable.", error);
    }
  }

  function saveProgress() {
    if (!storageAvailable) return;

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progressByWord));
    } catch (error) {
      storageAvailable = false;
      storageWarning = "Der Gerätespeicher ist nicht verfügbar. Deine aktuelle Runde läuft weiter, aber Fortschritt wird nicht dauerhaft gespeichert.";
      refreshNotice();
      console.warn("ZUNO Neural: could not persist local progress.", error);
    }
  }

  function currentBank() {
    const language = elements.language.value;
    const level = elements.level.value;
    return (wordBanks[language] || []).filter(word => word.level === level);
  }

  function allWords() {
    return (wordBanks.en || []).concat(wordBanks.fr || []);
  }

  function formatLanguage(language) {
    return language === "fr" ? "Französisch" : "Englisch";
  }

  function appendEmpty(list, message) {
    list.textContent = "";
    const item = document.createElement("li");
    item.className = "neural-list-empty";
    item.textContent = message;
    list.appendChild(item);
  }

  function appendListItem(list, title, detail, meta) {
    const item = document.createElement("li");
    item.className = "neural-list-item";

    const main = document.createElement("div");
    main.className = "neural-list-main";
    const heading = document.createElement("strong");
    heading.textContent = title;
    main.appendChild(heading);

    if (detail) {
      const description = document.createElement("p");
      description.textContent = detail;
      main.appendChild(description);
    }

    item.appendChild(main);
    if (meta) {
      const aside = document.createElement("span");
      aside.className = "neural-list-meta";
      aside.textContent = meta;
      item.appendChild(aside);
    }
    list.appendChild(item);
  }

  function formatReviewTime(timestamp, now) {
    const difference = timestamp - now;
    if (timestamp <= 0) return "Fällig";
    if (difference <= 0) {
      const overdueDays = Math.floor(-difference / (24 * 60 * 60 * 1000));
      return overdueDays > 0 ? overdueDays + " T. überfällig" : "Jetzt fällig";
    }
    if (difference < 60 * 60 * 1000) {
      return "in " + Math.max(1, Math.ceil(difference / 60000)) + " Min.";
    }
    if (difference < 24 * 60 * 60 * 1000) {
      return "in " + Math.ceil(difference / (60 * 60 * 1000)) + " Std.";
    }
    return new Date(timestamp).toLocaleDateString("de-DE", {
      day: "numeric",
      month: "short"
    });
  }

  function renderRetention(trend) {
    elements.retentionChart.textContent = "";
    let total = 0;
    let correct = 0;

    trend.forEach((day, index) => {
      total += day.total;
      correct += day.correct;
      const item = document.createElement("div");
      const accuracy = day.accuracy === null ? 0 : day.accuracy;
      const date = new Date(day.date + "T00:00:00");
      const label = index % 2 === 0 || index === trend.length - 1
        ? String(date.getDate())
        : "";
      item.className = "neural-day";
      item.dataset.empty = String(day.total === 0);
      item.setAttribute("role", "listitem");
      item.setAttribute(
        "aria-label",
        day.date + ": " + (day.total
          ? Math.round(accuracy * 100) + "% richtig aus " + day.total + " Antworten"
          : "keine Antworten")
      );
      item.title = day.date + (day.total
        ? " · " + Math.round(accuracy * 100) + "% · " + day.total + " Antworten"
        : " · keine Antworten");

      const bar = document.createElement("span");
      bar.className = "neural-day-bar";
      bar.style.height = day.total ? Math.max(8, accuracy * 72) + "px" : "3px";
      item.appendChild(bar);

      const dayLabel = document.createElement("span");
      dayLabel.className = "neural-day-label";
      dayLabel.textContent = label;
      dayLabel.setAttribute("aria-hidden", "true");
      item.appendChild(dayLabel);
      elements.retentionChart.appendChild(item);
    });

    elements.retentionSummary.textContent = total
      ? Math.round(correct / total * 100) + "%"
      : "–";
    elements.retentionNote.textContent = total
      ? total + " Antworten erfasst · Tagesbalken zeigen die Trefferquote."
      : "Nach deinen ersten Antworten erscheint hier dein Verlauf.";
  }

  function renderLanguageStats(stats) {
    elements.languageStats.textContent = "";
    ["en", "fr"].forEach(language => {
      const item = stats.find(entry => entry.language === language);
      const row = document.createElement("tr");
      const values = [
        formatLanguage(language),
        item && item.total
          ? item.correct + " / " + item.total
          : "0 / 0",
        item && item.reviewedWords
          ? Math.round(item.averageMastery / 5 * 100) + "%"
          : "–"
      ];

      values.forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
      });
      elements.languageStats.appendChild(row);
    });
  }

  function renderWeaknesses(report) {
    const entries = report.weaknesses.slice(0, 6);
    if (!entries.length) {
      appendEmpty(
        elements.weaknessList,
        "Noch keine wiederkehrenden Schwächen erkannt. Mehrere echte Antworten machen die Hinweise aussagekräftiger."
      );
      return;
    }

    elements.weaknessList.textContent = "";
    entries.forEach(entry => {
      let title;
      let meta = "";
      if (entry.word) {
        title = entry.word + " · " + formatLanguage(entry.language);
        const card = progressByWord.cards[entry.wordId];
        if (card) meta = Math.round(card.mastery * 20) + "% Mastery";
      } else if (entry.type === "topic") {
        title = formatLanguage(entry.language) + " · " + entry.level;
        meta = "Lernbereich";
      } else {
        title = "Sprachbalance";
        meta = "Vergleich";
      }
      appendListItem(elements.weaknessList, title, entry.explanation, meta);
    });
  }

  function renderUpcoming(words, now) {
    const reviews = engine.upcomingReviews(words, progressByWord, now, 6);
    if (!reviews.length) {
      appendEmpty(
        elements.upcomingList,
        "Nach deinen ersten Antworten erscheinen hier fällige und geplante Wörter."
      );
      return;
    }

    elements.upcomingList.textContent = "";
    reviews.forEach(review => {
      appendListItem(
        elements.upcomingList,
        review.word,
        review.translation + " · " + formatLanguage(review.language) + " · " + review.level,
        formatReviewTime(review.dueAt, now)
      );
    });
  }

  function renderHistory(sessions) {
    const recent = sessions.slice().reverse().slice(0, 6);
    if (!recent.length) {
      appendEmpty(elements.historyList, "Abgeschlossene Runden erscheinen hier.");
      return;
    }

    elements.historyList.textContent = "";
    recent.forEach(item => {
      appendListItem(
        elements.historyList,
        formatLanguage(item.language) + " · " + item.level,
        new Date(item.completedAt).toLocaleDateString("de-DE", {
          day: "numeric",
          month: "short"
        }) + " · " + Math.round(item.durationMs / 1000) + " Sek.",
        item.correct + " / " + item.total
      );
    });
  }

  function renderDashboard() {
    const words = allWords();
    const now = Date.now();
    const reviewed = words.filter(word => cardProgress(word).attempts > 0);
    const mastery = reviewed.length
      ? reviewed.reduce((sum, word) => sum + cardProgress(word).mastery, 0) /
        reviewed.length
      : 0;
    const masteryPercent = Math.round(mastery / 5 * 100);
    const estimated = reviewed.some(word => cardProgress(word).masteryEstimated);
    const report = engine.detectWeaknesses(words, progressByWord);

    elements.overallMastery.textContent = masteryPercent + "%";
    elements.masteryFill.style.width = masteryPercent + "%";
    elements.masteryTrack.setAttribute("aria-valuenow", String(masteryPercent));
    elements.masteryNote.textContent = reviewed.length
      ? "Durchschnitt aus " + reviewed.length + " geübten Wörtern." +
        (estimated ? " Ein Teil basiert auf migrierten Zählern." : "")
      : "Noch keine Antworten ausgewertet.";

    renderRetention(engine.retentionTrend(progressByWord, 14, now));
    renderLanguageStats(report.languageStats);
    elements.languageGap.hidden = !report.languageGap;
    elements.languageGap.textContent = report.languageGap
      ? report.languageGap.explanation
      : "";
    renderWeaknesses(report);
    renderUpcoming(words, now);
    renderHistory(progressByWord.sessions);
  }

  function cardProgress(word) {
    const record = progressByWord.cards[word.id];
    if (!record || typeof record !== "object") {
      return {
        attempts: 0,
        correct: 0,
        streak: 0,
        dueAt: 0,
        intervalMs: 10 * 60 * 1000,
        ease: 2.2,
        mastery: 0,
        lastReviewedAt: null,
        history: [],
        masteryEstimated: false
      };
    }

    return record;
  }

  function updateOverview() {
    const bank = currentBank();
    const now = Date.now();
    const plan = engine.generateSession(bank, progressByWord, {
      language: elements.language.value,
      level: elements.level.value,
      size: Number(elements.goal.value) || 10,
      recentWordIds: progressByWord.recentWordIds
    });
    const tracked = Object.values(progressByWord.cards);
    const totalAnswers = tracked.reduce((sum, item) =>
      sum + (Math.max(0, Number(item.attempts) || 0)), 0
    );
    const due = bank.reduce((sum, word) => {
      const record = cardProgress(word);
      return sum + (record.attempts > 0 && record.dueAt <= now ? 1 : 0);
    }, 0);

    elements.wordCount.textContent = String(bank.length);
    elements.dueCount.textContent = String(due);
    elements.answeredCount.textContent = String(totalAnswers);
    elements.availability.textContent = bank.length
      ? bank.length + " Wörter · " + due + " fällig · nächste Runde: " +
        plan.words.length + " Karten (" + plan.newCount + " neu)"
      : "Für diese Sprache und dieses Niveau sind keine Wörter vorhanden.";
    elements.start.disabled = bank.length === 0;
    renderDashboard();
  }

  function startRound(event) {
    event.preventDefault();
    const plan = engine.generateSession(currentBank(), progressByWord, {
      language: elements.language.value,
      level: elements.level.value,
      size: Number(elements.goal.value) || 10,
      recentWordIds: progressByWord.recentWordIds
    });

    if (!plan.words.length) {
      showNotice("Für diese Auswahl gibt es keine Wörter. Wähle eine andere Sprache oder ein anderes Niveau.", "warning");
      return;
    }

    session = {
      words: plan.words,
      index: 0,
      correct: 0,
      direction: elements.direction.value,
      startedAt: Date.now(),
      questionShownAt: 0,
      partial: 0,
      newCount: plan.newCount,
      reviewCount: plan.reviewCount,
      weakCount: plan.weakCount
    };

    refreshNotice();
    elements.home.hidden = true;
    elements.summary.hidden = true;
    elements.lesson.hidden = false;
    renderQuestion();
  }

  function renderQuestion() {
    const word = session.words[session.index];
    session.questionShownAt = Date.now();
    const promptIsForeign = session.direction === "foreign-to-german";
    const prompt = promptIsForeign ? word.word : word.translation;
    const directionName = elements.language.value === "fr" ? "Französisch" : "Englisch";
    const saved = cardProgress(word);
    const due = saved.attempts > 0 && saved.dueAt <= Date.now();

    elements.question.textContent = prompt;
    elements.questionDirection.textContent = promptIsForeign
      ? directionName.toUpperCase() + " → DEUTSCH"
      : "DEUTSCH → " + directionName.toUpperCase();
    elements.questionCount.textContent =
      (session.index + 1) + " von " + session.words.length;
    const persistenceHint = storageAvailable
      ? "deine Antwort wird lokal gespeichert"
      : "Fortschritt bleibt nur in dieser Sitzung";
    elements.queueHint.textContent = saved.attempts === 0
      ? "Neues Wort · " + persistenceHint
      : due
        ? "Zur Wiederholung · " + persistenceHint
        : "Zusätzliche Übung · später erneut fällig";
    elements.progress.style.width =
      (session.index / session.words.length * 100) + "%";
    elements.progressBar.setAttribute(
      "aria-valuenow",
      String(Math.round(session.index / session.words.length * 100))
    );

    elements.answer.value = "";
    elements.answer.disabled = false;
    elements.submit.hidden = false;
    elements.skip.hidden = false;
    elements.next.hidden = true;
    elements.feedback.textContent = "";
    elements.feedback.removeAttribute("data-result");
  }

  function normalizeAnswer(answer) {
    return String(answer || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim()
      .replace(/[.,!?;:]+$/g, "")
      .replace(/\s+/g, " ");
  }

  function setModelStatus(message, kind) {
    elements.modelStatus.textContent = message;
    elements.modelStatus.dataset.state = kind || "info";
  }

  function modelStageLabel(stage) {
    const labels = {
      downloading: "Download der Modell-Dateien",
      tokenizer: "Tokenizer laden",
      initializing: "ONNX-Sitzungen initialisieren",
      "first-inference": "erste Inferenz",
      inference: "Inferenz"
    };
    return labels[stage] || "Modell laden";
  }

  async function loadLocalModel(devicePreference) {
    if (modelBusy || modelReady) return;
    if (!modelClient) {
      setModelStatus("Der lokale Modell-Client konnte nicht geladen werden. Die exakte Prüfung funktioniert weiter.", "error");
      return;
    }

    const attempt = ++modelLoadAttempt;
    const preference = devicePreference || elements.modelDevice.value;
    modelBusy = true;
    elements.modelLoad.disabled = true;
    elements.modelWasm.hidden = true;
    elements.modelCancel.hidden = false;
    elements.modelCancel.disabled = false;
    elements.modelDevice.disabled = true;
    elements.maxTokens.disabled = true;
    elements.modelLoad.textContent = "Modell wird geladen …";
    elements.modelProgress.hidden = false;
    elements.modelProgress.removeAttribute("value");
    setModelStatus("Lade Transformers.js und starte den angeforderten Modellpfad …", "loading");

    try {
      const loaded = await modelClient.load({
        devicePreference: preference
      }, message => {
        if (message.percent !== null && message.percent !== undefined) {
          elements.modelProgress.value = message.percent;
          setModelStatus(
            (message.message || "Modell wird geladen …") +
              (message.file ? " " + message.file : "") +
              " " + message.percent + "%",
            "loading"
          );
        } else {
          elements.modelProgress.removeAttribute("value");
          setModelStatus(message.message || "Modell wird geladen …", "loading");
        }
      });
      if (attempt !== modelLoadAttempt) return;
      modelReady = true;
      modelBusy = false;
      elements.modelCancel.hidden = true;
      elements.modelDevice.disabled = false;
      elements.maxTokens.disabled = false;
      elements.modelEnabled.disabled = false;
      elements.modelEnabled.checked = true;
      elements.modelProgress.hidden = true;
      elements.modelLoad.textContent = "Modell geladen";
      elements.modelLoad.disabled = true;
      elements.modelWasm.hidden = true;
      setModelStatus(
        "Modell bereit (" + (loaded.device === "webgpu" ? "WebGPU" : "WASM/CPU") +
          "). Der erste Modelllauf startet erst beim Prüfen einer Antwort.",
        "ready"
      );
    } catch (error) {
      if (attempt !== modelLoadAttempt) return;
      modelBusy = false;
      modelClient.terminate();
      elements.modelProgress.hidden = true;
      elements.modelCancel.hidden = true;
      elements.modelDevice.disabled = false;
      elements.maxTokens.disabled = false;
      elements.modelLoad.disabled = false;
      elements.modelLoad.textContent = "Erneut versuchen";
      elements.modelEnabled.checked = false;
      elements.modelEnabled.disabled = true;
      const canConfirmWasm = error &&
        error.stage === "initializing" &&
        error.backend === "webgpu";
      elements.modelWasm.hidden = !canConfirmWasm;
      const message = error && error.message
        ? error.message
        : "Das Modell konnte nicht geladen werden.";
      setModelStatus(
        "Fehler bei „" + modelStageLabel(error && error.stage) + "“: " + message +
          (canConfirmWasm
          ? " WebGPU wurde nicht automatisch gewechselt. Bestätige unten ausdrücklich, wenn du stattdessen WASM/CPU versuchen möchtest."
          : " Es wurde kein automatischer erneuter Versuch gestartet. Die exakte Prüfung bleibt verfügbar."),
        "error"
      );
      if (error && error.diagnostic) {
        console.error(
          "ZUNO Neural: local model initialization diagnostic",
          error.diagnostic
        );
      }
    }
  }

  function cancelModelLoad() {
    if (!modelBusy) return;
    modelLoadAttempt += 1;
    modelBusy = false;
    modelReady = false;
    if (modelClient) modelClient.cancel();
    elements.modelProgress.hidden = true;
    elements.modelEnabled.checked = false;
    elements.modelEnabled.disabled = true;
    elements.modelWasm.hidden = true;
    elements.modelCancel.hidden = true;
    elements.modelDevice.disabled = false;
    elements.maxTokens.disabled = false;
    elements.modelLoad.disabled = false;
    elements.modelLoad.textContent = "Lokales Modell laden";
    setModelStatus(
      "Ladevorgang abgebrochen. Der Worker wurde beendet. Ein neuer Versuch startet nur, wenn du erneut auf „Lokales Modell laden“ drückst.",
      "info"
    );
  }

  async function submitAnswer(event, skipped) {
    if (event) event.preventDefault();
    if (!session || elements.submit.hidden || elements.submit.disabled) return;

    const word = session.words[session.index];
    const target = session.direction === "foreign-to-german"
      ? word.translation
      : word.word;
    const submittedAnswer = elements.answer.value;
    const now = Date.now();
    const responseMs = Math.max(0, now - session.questionShownAt);
    const useModel = !skipped &&
      word.language === "en" &&
      modelReady &&
      elements.modelEnabled.checked;
    let result;

    if (skipped) {
      result = {
        status: "incorrect",
        explanation: "Übersprungen. Gesucht war: " + target
      };
    } else if (useModel) {
      elements.submit.disabled = true;
      elements.skip.disabled = true;
      $("neuralExitButton").disabled = true;
      elements.answer.disabled = true;
      elements.feedback.textContent = "Qwen3 prüft die Bedeutung lokal …";
      elements.feedback.dataset.result = "pending";
      result = await evaluator.evaluateWithFallback(
        modelClient,
        submittedAnswer,
        target,
        word.word,
        { maxNewTokens: Number(elements.maxTokens.value) },
        message => {
          setModelStatus(message.message || "Prüfe Antwort lokal …", "loading");
          if (message.stage === "first-inference") {
            elements.feedback.textContent = "Die erste lokale Inferenz läuft möglicherweise länger als spätere Prüfungen …";
          }
        }
      );
    } else {
      const correct = normalizeAnswer(submittedAnswer) === normalizeAnswer(target);
      result = {
        status: correct ? "correct" : "incorrect",
        explanation: correct
          ? "Richtig. Gut behalten."
          : "Noch nicht ganz."
      };
    }

    if (!session) return;
    if (useModel && result.source !== "fallback") {
      setModelStatus("Modell bereit. Die Antwort wurde lokal geprüft.", "ready");
    }
    const isCorrect = result.status === "correct";
    const isPartial = result.status === "partially_correct";
    const updated = engine.recordAnswer(progressByWord, word.id, {
      correct: isCorrect,
      responseMs
    }, now);
    progressByWord = updated.progress;
    if (result.source === "fallback") {
      modelReady = false;
      modelClient.terminate();
      elements.modelEnabled.checked = false;
      elements.modelEnabled.disabled = true;
      elements.modelWasm.hidden = true;
      elements.modelLoad.disabled = false;
      elements.modelLoad.textContent = "Modell neu laden";
      setModelStatus(
        "Fehler bei „" + modelStageLabel(result.stage) +
          "“. Die semantische Prüfung ist fehlgeschlagen; diese Antwort wurde exakt bewertet. Das Modell wird nicht automatisch neu gestartet.",
        "error"
      );
    }
    if (isCorrect) {
      session.correct += 1;
    } else if (isPartial) {
      session.partial += 1;
    } else {
      // Incorrect answers still shorten the existing adaptive review interval.
    }

    const answerFeedback = [result.explanation];
    if (!isCorrect) answerFeedback.push("Gesucht war: " + target);
    if (result.source === "fallback") {
      answerFeedback.push("Es wurde nur exakt verglichen.");
    }
    elements.feedback.textContent = answerFeedback.join(" ");
    elements.feedback.dataset.result = result.status;
    elements.answer.disabled = true;
    elements.submit.hidden = true;
    elements.submit.disabled = false;
    elements.skip.hidden = true;
    elements.skip.disabled = false;
    $("neuralExitButton").disabled = false;
    elements.next.hidden = false;
    const completion = Math.round((session.index + 1) / session.words.length * 100);
    elements.progress.style.width = completion + "%";
    elements.progressBar.setAttribute("aria-valuenow", String(completion));
    elements.next.textContent = session.index === session.words.length - 1
      ? "Runde beenden"
      : "Weiter →";
    saveProgress();
    updateOverview();
    elements.next.focus();
  }

  function advanceRound() {
    if (!session) return;

    session.index += 1;
    if (session.index >= session.words.length) {
      showSummary();
      return;
    }
    renderQuestion();
    elements.answer.focus();
  }

  function showSummary() {
    const total = session.words.length;
    const accuracy = Math.round(session.correct / total * 100);
    const completedAt = Date.now();
    const summary = {
      startedAt: session.startedAt,
      completedAt,
      language: elements.language.value,
      level: elements.level.value,
      total,
      correct: session.correct,
      durationMs: Math.max(0, completedAt - session.startedAt),
      wordIds: session.words.map(word => word.id)
    };
    const recentWordIds = session.words.map(word => word.id)
      .concat(progressByWord.recentWordIds)
      .filter((id, index, list) => list.indexOf(id) === index)
      .slice(0, engine.RECENT_WORD_LIMIT);

    progressByWord = Object.assign({}, progressByWord, {
      sessions: progressByWord.sessions.concat([summary]).slice(-engine.SESSION_LIMIT),
      recentWordIds
    });
    elements.lesson.hidden = true;
    elements.summary.hidden = false;
    elements.score.textContent = session.correct + " / " + total;
    elements.accuracy.textContent = accuracy + "% richtig";
    elements.summaryCopy.textContent =
      session.reviewCount + (session.reviewCount === 1 ? " Wiederholung, " : " Wiederholungen, ") +
      session.newCount + (session.newCount === 1 ? " neues Wort und " : " neue Wörter und ") +
      session.weakCount + (session.weakCount === 1
        ? " gezielt ausgewählte Schwäche. "
        : " gezielt ausgewählte Schwächen. ") +
      (session.partial
        ? session.partial + (session.partial === 1
          ? " teilweise richtige Antwort; sie zählt vorsichtshalber als Wiederholung. "
          : " teilweise richtige Antworten; sie zählen vorsichtshalber als Wiederholung. ")
        : "") +
      (accuracy >= 80
        ? "Deine sicheren Wörter rücken im Wiederholungsplan nach hinten."
        : "Wörter mit Fehlern kommen beim nächsten Training früher zurück.");
    saveProgress();
    updateOverview();
    session = null;
    elements.returnButton.focus();
  }

  function returnHome() {
    session = null;
    elements.lesson.hidden = true;
    elements.summary.hidden = true;
    elements.home.hidden = false;
    refreshNotice();
    updateOverview();
  }

  function initialize() {
    if (!engine) {
      elements.start.disabled = true;
      elements.startLabel.textContent = "Training nicht verfügbar";
      showNotice("Der lokale Lernkern konnte nicht geladen werden. Lade die Seite neu oder prüfe die Installation.", "error");
      return;
    }

    elements.setupForm.setAttribute("aria-busy", "false");
    wordBanks.en = parseBank("en");
    wordBanks.fr = parseBank("fr");

    if (!wordBanks.en.length && !wordBanks.fr.length) {
      elements.start.disabled = true;
      elements.startLabel.textContent = "Training nicht verfügbar";
      elements.availability.textContent = "Lerninhalte konnten nicht geladen werden.";
      showNotice("Die lokalen Vokabeldaten konnten nicht geladen werden. Lade die Seite neu oder prüfe die Installation.", "error");
      return;
    }

    elements.startLabel.textContent = "Training starten";
    if (!wordBanks.en.length) {
      elements.language.value = "fr";
      elements.language.querySelector('option[value="en"]').disabled = true;
    }
    if (!wordBanks.fr.length) {
      elements.language.querySelector('option[value="fr"]').disabled = true;
    }

    loadProgress();
    updateOverview();

    elements.setupForm.addEventListener("submit", startRound);
    elements.modelLoad.addEventListener("click", loadLocalModel);
    elements.modelCancel.addEventListener("click", cancelModelLoad);
    elements.modelWasm.addEventListener("click", () => {
      void loadLocalModel("wasm");
    });
    elements.language.addEventListener("change", updateOverview);
    elements.level.addEventListener("change", updateOverview);
    elements.goal.addEventListener("change", updateOverview);
    elements.answerForm.addEventListener("submit", event => {
      void submitAnswer(event, false);
    });
    elements.skip.addEventListener("click", () => {
      void submitAnswer(null, true);
    });
    elements.next.addEventListener("click", advanceRound);
    $("neuralExitButton").addEventListener("click", returnHome);
    $("neuralReturnButton").addEventListener("click", returnHome);
  }

  elements.returnButton = $("neuralReturnButton");
  initialize();
})();
