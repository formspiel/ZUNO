
/* =========================================
   ZUNO EXAMPLES
   English + French + German
   Version 3.0
========================================= */

(() => {
  "use strict";

  if (typeof exampleSentences === "undefined") {
    console.error("ZUNO Examples: exampleSentences wurde nicht gefunden.");
    return;
  }

  /* =========================================
     1. ENGLISH EXAMPLES
  ========================================= */

  const extraEnglish = window.ZUNO_DATA.en.extraExamples;

  /* =========================================
     2. GERMAN EXAMPLES
  ========================================= */

  const extraGerman = window.ZUNO_DATA.de.extraExamples;

  /* =========================================
     3. HELPERS
  ========================================= */

  function normalizeKey(value) {
    return String(value ?? "")
      .toLowerCase()
      .normalize("NFC")
      .trim()
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, " ");
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]);
  }

  function getWordText(input) {
    if (typeof input === "object" && input !== null) {
      return String(input.word || input.vocab || input.term || "");
    }

    return String(input ?? "");
  }

  function getWordLanguage(input) {
    if (typeof input === "object" && input !== null) {
      const language = String(
        input.language || input.lang || input.languageCode || ""
      ).toLowerCase();

      if (language.startsWith("fr")) return "fr";
      if (language.startsWith("en")) return "en";
    }

    const key = normalizeKey(getWordText(input));

    if (frenchVocabulary.has(key)) return "fr";

    return "en";
  }

  /* =========================================
     4. COLLECT VOCABULARY
  ========================================= */

  const vocabulary = {
    en: new Map(),
    fr: new Map()
  };

  const frenchVocabulary = new Set();

  function registerWord(language, word, translation = "") {
    const lang = language === "fr" ? "fr" : "en";
    const key = normalizeKey(word);

    if (!key) return;

    if (!vocabulary[lang].has(key)) {
      vocabulary[lang].set(key, {
        word: String(word).trim(),
        translation: String(translation || "").trim(),
        language: lang
      });
    }

    if (lang === "fr") {
      frenchVocabulary.add(key);
    }
  }

  function registerPair(language, entry) {
    if (!Array.isArray(entry) || !entry[0]) return;
    registerWord(language, entry[0], entry[1] || "");
  }

  /* School units */
  if (typeof unitVocabulary !== "undefined") {
    Object.values(unitVocabulary).forEach(unit => {
      (unit.sections || []).forEach(section => {
        (section.words || []).forEach(entry => {
          registerPair("en", entry);
        });
      });
    });
  }

  /* General language databases */
  if (typeof languageDatabases !== "undefined") {
    Object.entries(languageDatabases).forEach(([language, database]) => {
      if (typeof database !== "string") return;

      const lang = language.toLowerCase().startsWith("fr") ? "fr" : "en";

      database.split(/\r?\n/).forEach(line => {
        if (!line.trim()) return;

        const parts = line.split("|");
        if (!parts[0]) return;

        registerWord(lang, parts[0], parts[1] || "");
      });
    });
  }

  /* French school units (data/fr-units.js) */
  Object.values(window.ZUNO_DATA.fr.units || {}).forEach(unit => {
    (unit.sections || []).forEach(section => {
      (section.words || []).forEach(entry => registerPair("fr", entry));
    });
  });

  /* French school vocabulary, if added by another module */
  [
    window.zunoFrenchVocabulary,
    window.frenchVocabulary,
    window.ZUNOFrench?.vocabulary
  ].forEach(source => {
    if (!source) return;

    if (Array.isArray(source)) {
      source.forEach(entry => registerPair("fr", entry));
      return;
    }

    if (typeof source === "object") {
      Object.values(source).forEach(unit => {
        if (Array.isArray(unit)) {
          unit.forEach(entry => registerPair("fr", entry));
          return;
        }

        (unit.sections || []).forEach(section => {
          (section.words || []).forEach(entry => registerPair("fr", entry));
        });
      });
    }
  });

  /* =========================================
     5. FRENCH EXAMPLE DATABASE
  ========================================= */

  const frenchExampleSentences = window.zunoFrenchExamples || {};

  const extraFrench = window.ZUNO_DATA.fr.extraExamples;

  Object.entries(extraFrench).forEach(([word, examples]) => {
    frenchExampleSentences[normalizeKey(word)] = examples.slice(0, 2);
  });

  window.zunoFrenchExamples = frenchExampleSentences;

  /* Selbst formulierte Sätze aus data/fr-units.js:
     [französisch, deutsch, Beispiel FR, Beispiel DE].
     Wörter, die es schon im allgemeinen Wortschatz gibt, behalten ihre
     bisherigen Sätze. Für die übrigen gilt: nur echte Sätze, keine
     Platzhalter (siehe nach dem Auffüllen unten). */
  const frenchGermanExamples = {};
  const frenchUnitSentences = new Map();

  const generalFrenchKeys = new Set([
    ...Object.keys(frenchExampleSentences),
    ...String(languageDatabases.fr || "").split(/\r?\n/)
      .map(line => normalizeKey(line.split("|")[0]))
      .filter(Boolean)
  ]);

  Object.values(window.ZUNO_DATA.fr.units || {}).forEach(unit => {
    (unit.sections || []).forEach(section => {
      (section.words || []).forEach(([word, , exampleFr, exampleDe]) => {
        const key = normalizeKey(word);

        if (exampleDe && !frenchGermanExamples[key]) {
          frenchGermanExamples[key] = exampleDe;
        }

        if (generalFrenchKeys.has(key)) return;

        if (!frenchUnitSentences.get(key)) {
          frenchUnitSentences.set(key, exampleFr || "");
        }
      });
    });
  });

  /* =========================================
     6. EXAMPLE GENERATORS
  ========================================= */

  const adjectiveWords = new Set([
    "actual", "ancient", "foreign", "fluent", "determined",
    "upright", "desperate", "previous", "guilty", "grateful",
    "shut", "gradual", "distant", "temperate", "wealthy",
    "profitable", "renewable", "geographic", "one-sided",
    "regional", "ideal", "mainstream", "entire", "objective",
    "complex", "plain", "concise", "scientific", "identical",
    "rare", "handsome", "sensible", "weary", "meaningful",
    "various", "tight", "shallow", "respectful", "curious",
    "sensitive", "problematic", "traditional", "spiritual",
    "sacred", "smooth", "responsible", "deadly", "comforting"
  ]);

  function cleanWord(word) {
    return String(word ?? "")
      .replace(/^to\s+/i, "")
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/\bsth\b/gi, "something")
      .replace(/\bsb\b/gi, "someone")
      .trim();
  }

  function getEnglishExamples(word, translation = "") {
    const clean = cleanWord(word);
    const key = normalizeKey(word);

    if (key.startsWith("to ")) {
      return [
        "During the school project, we had to " + clean + ".",
        "The guide showed us how to " + clean + " in that situation."
      ];
    }

    if (adjectiveWords.has(key)) {
      return [
        "The " + clean + " decision changed the course of the project.",
        "Everyone noticed how " + clean + " the situation had become."
      ];
    }

    if (
      key.includes("tion") ||
      key.endsWith("ment") ||
      key.endsWith("ity") ||
      key.endsWith("ness") ||
      key.endsWith("ship")
    ) {
      return [
        "The " + clean + " played an important role in the discussion.",
        "We learned how the " + clean + " affected the local community."
      ];
    }

    if (translation) {
      return [
        "The class discovered that " + clean + " means " + translation + ".",
        "The guide used " + clean + " while explaining the topic."
      ];
    }

    return [
      'The word "' + clean + '" appears in the text.',
      'She used "' + clean + '" in her sentence.'
    ];
  }

  function getFrenchExamples(word) {
    const clean = String(word || "").trim();

    /*
      These are grammatically safe example contexts.
      The vocabulary item is quoted so that nouns, verbs,
      expressions and complete phrases all work.
    */

    return [
      "Dans le texte, le mot « " + clean + " » apparaît dans une phrase importante.",
      "La professeure explique le mot « " + clean + " » avec un exemple."
    ];
  }

  /* =========================================
     7. NORMALIZE ENGLISH EXAMPLES
  ========================================= */

  function normalizeExampleDatabase() {
    const normalized = {};

    Object.entries(exampleSentences).forEach(([key, examples]) => {
      const normalizedKey = normalizeKey(key);

      if (!normalizedKey || !Array.isArray(examples)) return;

      normalized[normalizedKey] = examples
        .map(String)
        .filter(example => example.trim())
        .slice(0, 2);
    });

    Object.keys(exampleSentences).forEach(key => {
      delete exampleSentences[key];
    });

    Object.assign(exampleSentences, normalized);
  }

  normalizeExampleDatabase();

  Object.entries(extraEnglish).forEach(([word, examples]) => {
    exampleSentences[normalizeKey(word)] = examples.slice(0, 2);
  });

  vocabulary.en.forEach((item, key) => {
    if (
      !exampleSentences[key] ||
      exampleSentences[key].length < 2
    ) {
      const generated = getEnglishExamples(
        item.word,
        item.translation
      );

      exampleSentences[key] = [
        ...(exampleSentences[key] || []),
        ...generated
      ].slice(0, 2);
    }
  });

  Object.keys(exampleSentences).forEach(key => {
    if (!Array.isArray(exampleSentences[key])) {
      exampleSentences[key] = [];
    }

    if (exampleSentences[key].length < 2) {
      exampleSentences[key] = [
        ...exampleSentences[key],
        ...getEnglishExamples(key)
      ].slice(0, 2);
    }
  });

  /* =========================================
     8. GUARANTEE TWO FRENCH EXAMPLES
  ========================================= */

  Object.entries(frenchExampleSentences).forEach(([key, examples]) => {
    if (!Array.isArray(examples)) {
      delete frenchExampleSentences[key];
      return;
    }

    frenchExampleSentences[normalizeKey(key)] = examples
      .map(String)
      .filter(Boolean)
      .slice(0, 2);
  });

  vocabulary.fr.forEach((item, key) => {
    if (
      !frenchExampleSentences[key] ||
      frenchExampleSentences[key].length < 2
    ) {
      const generated = getFrenchExamples(item.word);

      frenchExampleSentences[key] = [
        ...(frenchExampleSentences[key] || []),
        ...generated
      ].slice(0, 2);
    }
  });

  Object.keys(frenchExampleSentences).forEach(key => {
    if (frenchExampleSentences[key].length < 2) {
      frenchExampleSentences[key] = [
        ...frenchExampleSentences[key],
        ...getFrenchExamples(key)
      ].slice(0, 2);
    }
  });

  frenchUnitSentences.forEach((sentence, key) => {
    if (sentence) frenchExampleSentences[key] = [sentence];
    else delete frenchExampleSentences[key];
  });

  /* =========================================
     9. GERMAN EXAMPLES
  ========================================= */

  if (typeof window.zunoGermanExamples === "undefined") {
    window.zunoGermanExamples = {};
  }

  const germanExamples = window.zunoGermanExamples;

  Object.entries(extraGerman).forEach(([word, examples]) => {
    germanExamples[normalizeKey(word)] = examples.slice(0, 2);
  });

  /* Handgeschriebene Sätze aus data/de.js (examples) für alle Wörter,
     die extraGerman noch nicht abdeckt. Ohne sie würde die App für
     diese Wörter nur Platzhaltersätze erzeugen. */
  Object.entries(window.ZUNO_DATA.de.examples || {}).forEach(([word, examples]) => {
    const key = normalizeKey(word);

    if (!germanExamples[key]) {
      germanExamples[key] = examples.slice();
    }
  });

  const germanRotations = {};

  function generateGermanExamples(word) {
    const translation = String(word.translation || "")
      .split(";")[0]
      .trim();

    if (!translation) return [];

    return [
      {
        text: "Im Unterricht haben wir gelernt, was " + translation + " bedeutet.",
        highlight: translation
      },
      {
        text: "Das Wort " + translation + " kam in unserem letzten Text vor.",
        highlight: translation
      }
    ];
  }

  window.getGermanExample = function(input) {
    const word = typeof input === "object"
      ? input
      : { word: String(input || "") };

    const key = normalizeKey(word.word);

    /* Französische Unités: nur echte Sätze, keine Platzhalter */
    if (word.language === "fr" && word.school) {
      const text = frenchGermanExamples[key];
      if (!text) return null;

      const variants = window.ZUNOFrench
        ? window.ZUNOFrench.germanVariants(word.translation)
        : [String(word.translation || "")];

      return {
        text,
        highlight: window.ZUNOFrench ? window.ZUNOFrench.findHighlight(text, variants) : ""
      };
    }

    if (!germanExamples[key]) {
      germanExamples[key] = generateGermanExamples(word);
    }

    const examples = germanExamples[key] || [];
    if (!examples.length) return null;

    const index = germanRotations[key] || 0;
    germanRotations[key] = (index + 1) % examples.length;

    return examples[index];
  };

  /* =========================================
     10. HIGHLIGHTING
  ========================================= */

  const irregular = {
    be: ["am", "is", "are", "was", "were", "been", "being"],
    have: ["has", "had", "having"],
    do: ["does", "did", "done", "doing"],
    go: ["goes", "went", "gone", "going"],
    make: ["makes", "made", "making"],
    take: ["takes", "took", "taken", "taking"],
    speak: ["speaks", "spoke", "spoken", "speaking"],
    understand: ["understands", "understood", "understanding"],
    learn: ["learns", "learned", "learnt", "learning"],
    catch: ["catches", "caught", "catching"],
    bring: ["brings", "brought", "bringing"],
    sink: ["sinks", "sank", "sunk", "sinking"],
    keep: ["keeps", "kept", "keeping"],
    say: ["says", "said", "saying"],
    meet: ["meets", "met", "meeting"],
    leave: ["leaves", "left", "leaving"],
    come: ["comes", "came", "coming"],
    think: ["thinks", "thought", "thinking"],
    write: ["writes", "wrote", "written", "writing"],
    read: ["reads", "reading"],
    run: ["runs", "ran", "running"],
    find: ["finds", "found", "finding"],
    feel: ["feels", "felt", "feeling"],
    hear: ["hears", "heard", "hearing"],
    build: ["builds", "built", "building"],
    buy: ["buys", "bought", "buying"],
    choose: ["chooses", "chose", "chosen", "choosing"]
  };

  function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function verbForms(verb) {
    if (irregular[verb]) {
      return [verb, ...irregular[verb]];
    }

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
        forms.push(
          verb + verb.slice(-1) + "ed",
          verb + verb.slice(-1) + "ing"
        );
      }
    }

    return forms;
  }

  function makeHighlightPatterns(word) {
    let base = normalizeKey(word);

    base = base.replace(/^to\s+/, "");
    base = base.replace(/\bsth\b/g, "something");
    base = base.replace(/\bsb\b/g, "somebody");

    /* Klammerteile sind optional: „trample (on)“ passt auf
       „trample on“ und auf „trampled the grass“. */
    const phrases = [
      base.replace(/\s*\(\s*(for|to|in|from|at|on)\s*\)/g, " $1"),
      base.replace(/\s*\([^)]*\)/g, " ")
    ].map(phrase => phrase.replace(/\s+/g, " ").trim());

    const patterns = [];

    phrases.forEach(phrase => {
      patterns.push(phrase);

      if (phrase.startsWith("be ")) {
        const rest = phrase.slice(3);

        ["am", "is", "are", "was", "were", "been", "being"].forEach(form => {
          patterns.push(form + " " + rest);
        });
        return;
      }

      const match = phrase.match(/^([a-z']+)(.*)$/);

      if (match) {
        const verb = match[1];
        const rest = match[2] || "";

        verbForms(verb).forEach(form => {
          patterns.push(form + rest);
        });
      }
    });

    return [...new Set(patterns)]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map(pattern => {
        const tokens = pattern.split(/\s+/).map(token => {
          if (token === "something" || token === "somebody") {
            return "[\\p{L}\\p{N}'’-]+";
          }

          return escapeRegex(token);
        });

        return new RegExp(tokens.join("\\s+"), "iu");
      });
  }

  window.highlightWord = function(sentence, word) {
    const text = String(sentence ?? "");
    const patterns = makeHighlightPatterns(word);

    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match) continue;

      const start = match.index;
      const end = start + match[0].length;

      return (
        escapeHTML(text.slice(0, start)) +
        "<mark>" + escapeHTML(text.slice(start, end)) + "</mark>" +
        escapeHTML(text.slice(end))
      );
    }

    /* Französische Wörter: Varianten und Wortstamm („illuminer qc“ → „illumine“) */
    if (window.ZUNOFrench && frenchVocabulary.has(normalizeKey(word))) {
      const found = window.ZUNOFrench.findHighlight(
        text,
        window.ZUNOFrench.frenchVariants(word)
      );

      if (found) return window.zunoHighlightExample(text, found);
    }

    return escapeHTML(text);
  };

  window.zunoHighlightExample = function(sentence, highlight) {
    const text = String(sentence || "");
    const target = String(highlight || "");

    if (!target) return escapeHTML(text);

    const parts = target
      .split(" ... ")
      .map(part => escapeRegex(part));

    try {
      const pattern = new RegExp("(" + parts.join(".*?") + ")", "iu");
      const match = pattern.exec(text);

      if (!match) return escapeHTML(text);

      const start = match.index;
      const end = start + match[0].length;

      return (
        escapeHTML(text.slice(0, start)) +
        "<mark>" + escapeHTML(text.slice(start, end)) + "</mark>" +
        escapeHTML(text.slice(end))
      );
    } catch (_) {
      return escapeHTML(text);
    }
  };

  /* =========================================
     11. PUBLIC EXAMPLE FUNCTIONS
  ========================================= */

  const rotations = {
    en: {},
    fr: {}
  };

  window.getExamples = function(input) {
    const word = getWordText(input);
    const language = getWordLanguage(input);
    const key = normalizeKey(word);

    if (!key) return [];

    const database = language === "fr"
      ? frenchExampleSentences
      : exampleSentences;

    return (database[key] || []).slice(0, 2);
  };

  window.getExample = function(input) {
    const word = getWordText(input);
    const language = getWordLanguage(input);
    const key = normalizeKey(word);

    if (!key) return "";

    const examples = window.getExamples(input);

    if (!examples.length) return "";

    const index = rotations[language][key] || 0;

    rotations[language][key] = (index + 1) % examples.length;

    return examples[index];
  };

  /* =========================================
     12. DIAGNOSTICS
  ========================================= */

  const englishInvalid = [...vocabulary.en.entries()]
    .filter(([key]) =>
      !exampleSentences[key] ||
      exampleSentences[key].length !== 2
    );

  const frenchInvalid = [...vocabulary.fr.entries()]
    .filter(([key]) => !frenchUnitSentences.has(key))
    .filter(([key]) =>
      !frenchExampleSentences[key] ||
      frenchExampleSentences[key].length !== 2
    );

  console.log("ZUNO Examples v3.0 loaded.");
  console.log("English vocabulary:", vocabulary.en.size);
  console.log("French vocabulary:", vocabulary.fr.size);
  console.log("English examples:", Object.keys(exampleSentences).length);
  console.log("French examples:", Object.keys(frenchExampleSentences).length);
  console.log("German examples:", Object.keys(germanExamples).length);

  if (englishInvalid.length || frenchInvalid.length) {
    console.warn("Missing or incomplete examples:", {
      english: englishInvalid,
      french: frenchInvalid
    });
  } else {
    console.log("All registered English and French words have two examples.");
  }

})();
