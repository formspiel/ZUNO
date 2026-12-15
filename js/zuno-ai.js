
/* =========================================
   ZUNO AI
   Curated Answer Checker + Optional Local Semantic Review
   Version 5.0
========================================= */

(() => {
  "use strict";

  let semanticClient = null;
  let semanticModelReady = false;

  /* =========================================
     1. NORMALIZATION
  ========================================= */

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/\s*\((?:infml|informal|umgangssprachlich|d\.?\s*h\.?)\)\s*/gi, " ")
      .replace(/\bsth\b/g, "something")
      .replace(/\bsb\b/g, "somebody")
      .replace(/\betw\b/g, "etwas")
      .replace(/\bjmdm\b/g, "jemandem")
      .replace(/\bjmdn\b/g, "jemanden")
      .replace(/[^\p{L}\p{N}\s']/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function unique(values) {
    return [...new Set(
      values
        .map(normalize)
        .filter(Boolean)
    )];
  }

  function getLanguage(word) {
    return String(word?.language || "en").toLowerCase();
  }

  function getWordArray(word, properties) {
    const result = [];

    properties.forEach(property => {
      const value = word?.[property];

      if (Array.isArray(value)) {
        result.push(...value);
      } else if (typeof value === "string" && value.trim()) {
        result.push(...value.split(";"));
      }
    });

    return result;
  }

  /* =========================================
     2. APPROVED ENGLISH SYNONYMS
  ========================================= */

  const synonymData = window.ZUNO_DATA.en.synonyms;

  /* =========================================
     3. GERMAN TRANSLATION ALTERNATIVES
  ========================================= */

  const translationData = window.ZUNO_DATA.en.translations;

  /*
    Französische Alternativen werden zusätzlich direkt
    aus den Vokabelobjekten gelesen.

    Unterstützte Eigenschaften:
    - acceptedAnswers
    - alternatives
    - synonyms
    - acceptedTranslations
    - translationAlternatives

    So muss der Wortschatz nicht doppelt gepflegt werden.
  */

  const frenchSynonymData = window.ZUNO_DATA.fr.synonyms;
  const frenchTranslationData = window.ZUNO_DATA.fr.translations;

  /* =========================================
     4. CONTROLLED ENGLISH VERB FORMS
  ========================================= */

  const irregularVerbs = {
    be: ["be", "am", "is", "are", "was", "were", "been", "being"],
    have: ["have", "has", "had", "having"],
    do: ["do", "does", "did", "done", "doing"],
    go: ["go", "goes", "went", "gone", "going"],
    get: ["get", "gets", "got", "gotten", "getting"],
    make: ["make", "makes", "made", "making"],
    take: ["take", "takes", "took", "taken", "taking"],
    speak: ["speak", "speaks", "spoke", "spoken", "speaking"],
    understand: ["understand", "understands", "understood", "understanding"],
    learn: ["learn", "learns", "learned", "learnt", "learning"],
    catch: ["catch", "catches", "caught", "catching"],
    bring: ["bring", "brings", "brought", "bringing"],
    think: ["think", "thinks", "thought", "thinking"],
    write: ["write", "writes", "wrote", "written", "writing"],
    read: ["read", "reads", "reading"],
    say: ["say", "says", "said", "saying"],
    run: ["run", "runs", "ran", "running"],
    meet: ["meet", "meets", "met", "meeting"],
    leave: ["leave", "leaves", "left", "leaving"],
    come: ["come", "comes", "came", "coming"],
    sink: ["sink", "sinks", "sank", "sunk", "sinking"],
    keep: ["keep", "keeps", "kept", "keeping"],
    know: ["know", "knows", "knew", "known", "knowing"],
    become: ["become", "becomes", "became", "becoming"],
    find: ["find", "finds", "found", "finding"],
    feel: ["feel", "feels", "felt", "feeling"],
    teach: ["teach", "teaches", "taught", "teaching"],
    shine: ["shine", "shines", "shone", "shining"],
    buy: ["buy", "buys", "bought", "buying"],
    fight: ["fight", "fights", "fought", "fighting"],
    stand: ["stand", "stands", "stood", "standing"],
    sit: ["sit", "sits", "sat", "sitting"],
    hold: ["hold", "holds", "held", "holding"],
    tell: ["tell", "tells", "told", "telling"],
    win: ["win", "wins", "won", "winning"],
    lose: ["lose", "loses", "lost", "losing"],
    send: ["send", "sends", "sent", "sending"],
    build: ["build", "builds", "built", "building"],
    break: ["break", "breaks", "broke", "broken", "breaking"],
    choose: ["choose", "chooses", "chose", "chosen", "choosing"],
    drive: ["drive", "drives", "drove", "driven", "driving"],
    eat: ["eat", "eats", "ate", "eaten", "eating"],
    fall: ["fall", "falls", "fell", "fallen", "falling"],
    fly: ["fly", "flies", "flew", "flown", "flying"],
    grow: ["grow", "grows", "grew", "grown", "growing"],
    hear: ["hear", "hears", "heard", "hearing"],
    hide: ["hide", "hides", "hid", "hidden", "hiding"],
    pay: ["pay", "pays", "paid", "paying"],
    sell: ["sell", "sells", "sold", "selling"],
    swim: ["swim", "swims", "swam", "swum", "swimming"],
    wear: ["wear", "wears", "wore", "worn", "wearing"]
  };

  function regularVerbForms(verb) {
    const forms = [verb];

    if (verb.endsWith("y") && !/[aeiou]y$/.test(verb)) {
      forms.push(
        verb.slice(0, -1) + "ies",
        verb.slice(0, -1) + "ied",
        verb.slice(0, -1) + "ying"
      );
    } else if (verb.endsWith("e")) {
      forms.push(
        verb + "s",
        verb + "d",
        verb.slice(0, -1) + "ing"
      );
    } else {
      forms.push(
        verb + "s",
        verb + "ed",
        verb + "ing"
      );

      if (
        verb.length <= 5 &&
        !/[wxy]$/.test(verb) &&
        /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(verb)
      ) {
        const doubled = verb + verb.slice(-1);
        forms.push(doubled + "ed", doubled + "ing");
      }
    }

    return forms;
  }

  function getVerbForms(verb) {
    return irregularVerbs[verb] || regularVerbForms(verb);
  }

  /* Schreibweisen aus dem Buch: Klammern sind optional, Schrägstriche
     trennen Varianten („to head (for/to)“ → head, head for, head to;
     „I can't help (+ -ing)“ → I can't help). Die Klammern müssen vor
     normalize() aufgelöst werden, weil normalize() sie entfernt. */
  function headwordSpellings(word) {
    const raw = String(word ?? "");
    const spellings = [raw];

    if (window.ZUNOFrench) {
      spellings.push(...window.ZUNOFrench.frenchVariants(raw));
    } else {
      spellings.push(raw.replace(/\s*\([^)]*\)/g, " "));
    }

    return unique(spellings.map(normalize).filter(Boolean));
  }

  function getHeadwordForms(word) {
    const result = [];

    headwordSpellings(word).forEach(spelling => {
      const phrase = spelling.replace(/^to\s+/, "");

      result.push(spelling, phrase);

      if (!phrase) return;

      if (phrase.startsWith("be ")) {
        const remainder = phrase.slice(3);

        ["am", "is", "are", "was", "were", "been", "being"].forEach(form => {
          result.push(form + " " + remainder);
        });

        return;
      }

      const match = phrase.match(/^([a-z']+)(.*)$/);
      if (!match) return;

      const verb = match[1];
      const remainder = match[2] || "";

      getVerbForms(verb).forEach(form => {
        result.push(form + remainder);
      });
    });

    return unique(result.filter(Boolean));
  }

  /* =========================================
     5. SYNONYM LOOKUP
  ========================================= */

  function getSynonyms(word, language = "en") {
    const key = normalize(word);
    const lang = String(language || "en").toLowerCase();

    const data = lang === "fr"
      ? frenchSynonymData
      : synonymData;

    const modern = Object.entries(data)
      .filter(([name]) => normalize(name) === key)
      .flatMap(([, values]) => values);

    let legacy = [];

    if (lang === "en") {
      const legacyMap = window.ZUNO_DATA.en.answerAlternatives || {};

      const matchingKey = Object.keys(legacyMap).find(
        name => normalize(name) === key
      );

      if (matchingKey) {
        legacy = legacyMap[matchingKey];
      }
    }

    return [...new Set([
      ...modern,
      ...legacy
    ])];
  }

  function acceptedEnglishAnswers(word) {
    const values = [
      ...getHeadwordForms(word),
      ...getSynonyms(word, "en").flatMap(getHeadwordForms)
    ];

    return new Set(unique(values));
  }

  /* =========================================
     TIPPFEHLER-TOLERANZ
     Beim Eintippen darf ein Buchstabe falsch sein, fehlen oder
     zu viel sein – aber erst bei Lösungen ab 4 Buchstaben, damit
     kurze Wörter wie „to“/„do“ nicht verwechselt werden.
     Kein Tippfehler ist es, wenn die Eingabe selbst eine andere
     Vokabel der App ist („present“ statt „prevent“).
     Multiple Choice bleibt exakt.
  ========================================= */

  const TYPO_MIN_LENGTH = 4;
  let lastTypo = null;
  let knownAnswers = null;

  /* Alle Wörter und Übersetzungen der App, normalisiert. */
  function getKnownAnswers() {
    if (knownAnswers) return knownAnswers;

    const known = new Set();

    const add = (word, translation) => {
      [word, String(word ?? "").replace(/^to\s+/i, "")]
        .concat(String(translation ?? "").split(";"))
        .map(normalize)
        .filter(Boolean)
        .forEach(value => known.add(value));
    };

    try {
      Object.values(unitVocabulary).forEach(unit =>
        (unit.sections || []).forEach(section =>
          (section.words || []).forEach(([word, translation]) =>
            add(word, translation)
          )
        )
      );

      Object.values(window.ZUNO_DATA.fr.units || {}).forEach(unit =>
        (unit.sections || []).forEach(section =>
          (section.words || []).forEach(([word, translation]) =>
            add(word, translation)
          )
        )
      );

      Object.values(languageDatabases).forEach(database =>
        String(database).split(/\r?\n/).forEach(line => {
          const [word, translation] = line.split("|");
          add(word, translation);
        })
      );
    } catch (_) {
      /* Daten fehlen (z. B. in einem Test): nur mit dem bisher Gesammelten weiter */
    }

    knownAnswers = known;
    return known;
  }

  function withinOneEdit(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;

    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;

    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
    if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
    return a.slice(i) === b.slice(i + 1);
  }

  /* Exakt oder mit einem Tippfehler in candidates enthalten?
     Bei einem Tippfehler wird die richtige Schreibweise gemerkt. */
  function matchesWithTypo(submitted, candidates) {
    const list = [...candidates];

    if (list.includes(submitted)) return true;

    if (getKnownAnswers().has(submitted)) return false;

    const close = list.find(candidate =>
      candidate.length >= TYPO_MIN_LENGTH &&
      withinOneEdit(submitted, candidate)
    );

    if (close) {
      lastTypo = close;
      return true;
    }

    return false;
  }

  /* =========================================
     7. ENGLISH ANSWER CHECKING
  ========================================= */

  function checkEnglishAnswer(answer, word) {
    if (!answer || !word || !word.word) return false;

    const submitted = normalize(answer);

    if (!submitted) return false;

    return matchesWithTypo(submitted, acceptedEnglishAnswers(word.word));
  }

  /* =========================================
     8. GERMAN TRANSLATION CHECKING
  ========================================= */

  function germanVariants(value) {
    const raw = String(value ?? "").trim();
    const variants = [raw];

    const genderMatch = raw.match(/^(.+?)\/-in$/i);

    if (genderMatch) {
      variants.push(
        genderMatch[1],
        genderMatch[1] + "in"
      );
    }

    return unique(variants);
  }

  function getTranslationAlternatives(word) {
    const language = getLanguage(word);
    const key = normalize(word.word);

    const data = language === "fr"
      ? frenchTranslationData
      : translationData;

    const modernKey = Object.keys(data).find(
      name => normalize(name) === key
    );

    const modern = modernKey ? data[modernKey] : [];

    const fromWord = getWordArray(word, [
      "acceptedTranslations",
      "translationAlternatives"
    ]);

    return [
      ...modern,
      ...fromWord
    ];
  }

  function checkGermanTranslation(answer, word) {
    if (!answer || !word || !word.word) return false;

    const submitted = normalize(answer);

    if (!submitted) return false;

    const original = String(word.translation || "")
      .split(";")
      .map(item => item.trim());

    const candidates = unique([
      word.translation,
      ...original,
      ...getTranslationAlternatives(word)
    ].flatMap(germanVariants));

    /* Ein Teil („Hintergrund“) oder die ganze Lösung wie angezeigt
       („Hintergrund; Herkunft“). */
    if (matchesWithTypo(submitted, candidates)) return true;

    /* Mehrere richtige Teile, mit ; oder , getrennt, in beliebiger
       Reihenfolge („Herkunft, Hintergrund“). */
    const parts = String(answer)
      .split(/[;,]/)
      .map(normalize)
      .filter(Boolean);

    return parts.length > 1 &&
      parts.every(part => matchesWithTypo(part, candidates));
  }

  /* =========================================
     9. FRENCH ANSWER CHECKING
  ========================================= */

  function getFrenchAcceptedAnswers(word) {
    const values = [
      word.word,
      ...getSynonyms(word.word, "fr"),
      ...getWordArray(word, [
        "acceptedAnswers",
        "alternatives",
        "synonyms",
        "frenchAlternatives",
        "acceptedFrenchAnswers"
      ])
    ];

    return new Set(unique(values));
  }

  function checkFrenchAnswer(answer, word) {
    if (!answer || !word || !word.word) return false;

    const submitted = normalize(answer);

    if (!submitted) return false;

    return matchesWithTypo(submitted, getFrenchAcceptedAnswers(word));
  }

  /* =========================================
     10. ANTWORTPRÜFUNG (aufgerufen von answerMatches in js/core.js)
     Gibt true/false zurück, oder null, wenn die Grundprüfung in
     core.js entscheiden soll.
  ========================================= */

  function matches(answer, word, mode) {
    lastTypo = null;

    if (!word) return null;

    const language = getLanguage(word);

    if (mode === "reverse") {
      if (language === "en") return checkEnglishAnswer(answer, word);
      if (language === "fr") return checkFrenchAnswer(answer, word);
    }

    if (mode === "input" && (language === "en" || language === "fr")) {
      return checkGermanTranslation(answer, word);
    }

    return null;
  }

  /* =========================================
     11. FEEDBACK UND LOKALE SEMANTISCHE PRÜFUNG
  ========================================= */

  function afterAnswer(answer, word, mode, isCorrect) {
    if (isCorrect) {
      showTypoHint(word, mode);
      return;
    }

    lastTypo = null;
  }

  function canUseSemanticReview(answer, word, mode) {
    return Boolean(
      String(answer ?? "").trim() &&
      word &&
      getLanguage(word) === "en" &&
      ["input", "reverse"].includes(mode) &&
      matches(answer, word, mode) === false
    );
  }

  function getSemanticClient() {
    const evaluator = window.ZUNONeuralEvaluator;
    if (!evaluator || typeof evaluator.createWorkerClient !== "function") {
      throw new Error("Die lokale Modellprüfung ist in diesem Browser nicht verfügbar.");
    }

    if (!semanticClient) {
      semanticClient = evaluator.createWorkerClient("js/neural-model-worker.js");
    }

    return semanticClient;
  }

  async function reviewWithLocalModel(answer, word, mode, onProgress, devicePreference) {
    if (!canUseSemanticReview(answer, word, mode)) {
      throw new Error("Die lokale Prüfung ist nur für nicht akzeptierte englische Antworten verfügbar.");
    }

    const client = getSemanticClient();
    if (!semanticModelReady) {
      await client.load({
        devicePreference: devicePreference === "wasm" ? "wasm" : "auto"
      }, onProgress);
      semanticModelReady = true;
    }

    const expected = mode === "reverse" ? word.word : word.translation;
    const question = mode === "reverse" ? word.translation : word.word;

    try {
      return await client.evaluate(answer, expected, question, {}, onProgress);
    } catch (error) {
      semanticModelReady = false;
      throw error;
    }
  }

  function cancelSemanticReview() {
    if (!semanticClient) return;
    semanticClient.cancel();
    semanticClient = null;
    semanticModelReady = false;
  }

  function isSemanticModelReady() {
    return semanticModelReady;
  }

  /* Richtig, aber mit Tippfehler: richtige Schreibweise anzeigen. */
  function showTypoHint(word, mode) {
    const hadTypo = lastTypo !== null;
    lastTypo = null;

    const feedback = document.getElementById("feedbackArea");
    const good = feedback && feedback.querySelector(".feedback.good");

    if (!hadTypo || !good || !word) return;

    const hint = document.createElement("div");
    hint.className = "small";
    hint.style.marginTop = "6px";
    hint.textContent = "Kleiner Tippfehler – richtig geschrieben: " +
      (mode === "reverse" ? word.word : word.translation);
    good.appendChild(hint);
  }

  /* =========================================
     12. PUBLIC INTERFACE
  ========================================= */

  window.ZUNOAI = {
    version: "5.0",

    normalize,
    matches,
    afterAnswer,
    canUseSemanticReview,
    reviewWithLocalModel,
    cancelSemanticReview,
    isSemanticModelReady,

    checkEnglishAnswer,
    checkFrenchAnswer,
    checkGermanTranslation,

    getSynonyms,

    acceptedEnglishAnswers,
    getFrenchAcceptedAnswers,
    getTranslationAlternatives,

    getLanguage
  };

  console.log("ZUNO AI v5.0 loaded.");
})();
