/*
  Shared helpers for the ZUNO data check: a minimal DOM/storage stub to run
  the app's scripts in node, and the code that turns the app's data objects
  into the inventories stored in zuno-data-integrity.json.
  Used by snapshot-static-app.mjs.
*/

import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function canonical(value) {
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }

  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + canonical(value[key])
    ).join(",") + "}";
  }

  return JSON.stringify(value);
}

export function hashData(value) {
  return sha256(canonical(value));
}

export function normalizeKey(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFC")
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ");
}

function createElement(id = "") {
  const element = {
    id,
    value: id === "unitSelect" ? "acrossCultures" : "",
    textContent: "",
    innerHTML: "",
    src: "",
    dataset: {},
    options: [],
    children: [],
    style: {},
    classList: {
      add() {},
      remove() {},
      toggle() {}
    },
    addEventListener() {},
    appendChild() {},
    removeChild() {},
    querySelector() {
      return element;
    },
    getContext() {
      return new Proxy({}, {
        get() {
          return () => {};
        }
      });
    },
    setAttribute() {},
    getAttribute() {
      return null;
    },
    add() {},
    focus() {}
  };

  return element;
}

export function createContext() {
  const elements = new Map();
  const storage = new Map();

  function getElement(id) {
    if (!elements.has(id)) {
      elements.set(id, createElement(id));
    }

    return elements.get(id);
  }

  const document = {
    getElementById: getElement,
    querySelector() {
      return createElement();
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return createElement(tag);
    },
    createTextNode() {
      return createElement();
    },
    body: createElement("body"),
    head: createElement("head"),
    documentElement: createElement("html"),
    addEventListener() {},
    open() {},
    write() {},
    close() {}
  };

  const context = {
    console: {
      log() {},
      warn() {},
      error() {}
    },
    document,
    window: null,
    localStorage: {
      getItem(key) {
        return storage.has(key) ? storage.get(key) : null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
      removeItem(key) {
        storage.delete(key);
      }
    },
    URL,
    URLSearchParams,
    Blob,
    Option: function Option(value, label) {
      this.value = value;
      this.text = label;
    },
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
    setInterval() {
      return 1;
    },
    clearInterval() {},
    requestAnimationFrame() {
      return 1;
    },
    cancelAnimationFrame() {},
    fetch: async () => ({
      ok: true,
      json: async () => []
    }),
    alert() {},
    confirm() {
      return true;
    },
    prompt() {
      return null;
    },
    speechSynthesis: {
      cancel() {},
      speak() {},
      getVoices() {
        return [];
      }
    },
    SpeechSynthesisUtterance: function SpeechSynthesisUtterance() {},
    navigator: {},
    location: {
      search: "",
      href: "",
      protocol: "https:"
    },
    matchMedia() {
      return { matches: false };
    },
    performance: {
      now() {
        return 0;
      }
    },
    Intl,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Error
  };

  context.window = context;
  return { context, storage };
}

export function instrumentBeforeIifeEnd(source, expression, name) {
  const marker = "})();";
  const position = source.lastIndexOf(marker);

  if (position === -1) {
    throw new Error(`Could not instrument ${name}.`);
  }

  return source.slice(0, position) +
    `globalThis.${expression}\n` +
    source.slice(position);
}

function generalEntries(languageDatabases) {
  return Object.entries(languageDatabases).flatMap(([language, database]) => {
    const normalizedLanguage = language.toLowerCase();

    return database.split(/\r?\n/).filter(Boolean).map((line, index) => {
      const [word, translation, level] = line.split("|");

      return {
        id: `general-${normalizedLanguage}-${index}`,
        key: normalizeKey(word),
        word,
        translation,
        level,
        language: normalizedLanguage,
        source: "historical-core"
      };
    });
  });
}

function unitInventory(unitVocabulary, language = "en") {
  return Object.entries(unitVocabulary).map(([unitKey, unit]) => ({
    key: unitKey,
    title: unit.title,
    sections: unit.sections.map((section, sectionIndex) => ({
      index: sectionIndex,
      title: section.title,
      words: section.words.map(([word, translation], wordIndex) => ({
        id: `school-${language}-${unitKey}-${sectionIndex}-${wordIndex}`,
        key: normalizeKey(word),
        word,
        translation,
        language
      }))
    }))
  }));
}

function mapEntries(map) {
  return Object.entries(map).map(([key, alternatives]) => ({
    key,
    normalizedKey: normalizeKey(key),
    alternatives: [...alternatives]
  })).sort((left, right) => left.normalizedKey.localeCompare(right.normalizedKey));
}

export function exampleEntries(map) {
  return Object.entries(map).map(([key, sentences]) => ({
    key,
    normalizedKey: normalizeKey(key),
    sentences: [...sentences]
  })).sort((left, right) => left.normalizedKey.localeCompare(right.normalizedKey));
}

function germanExampleEntries(map) {
  return Object.entries(map).map(([key, examples]) => ({
    key,
    normalizedKey: normalizeKey(key),
    examples: examples.map(example => ({
      text: example.text,
      highlight: example.highlight
    }))
  })).sort((left, right) => left.normalizedKey.localeCompare(right.normalizedKey));
}

function findDuplicates(entries, label) {
  const grouped = new Map();

  entries.forEach(entry => {
    const key = entry.normalizedKey ?? normalizeKey(entry.key);
    const group = grouped.get(key) || [];
    group.push(entry);
    grouped.set(key, group);
  });

  return [...grouped.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({
      key,
      label,
      count: group.length,
      ids: group.map(entry => entry.id ?? null),
      values: group.map(entry => ({
        word: entry.word ?? null,
        translation: entry.translation ?? null,
        source: entry.source ?? null
      }))
    }));
}

export function buildDataInventories({
  coreSnapshot,
  coreExamples,
  patchSnapshot,
  examplesSnapshot,
  aiSnapshot,
  assets,
  frenchUnits = {}
}) {
  const general = generalEntries(coreSnapshot.languageDatabases);
  const additionalEnglish = patchSnapshot.appendedWords.map(entry => ({
    id: null,
    key: normalizeKey(entry[0]),
    word: entry[0],
    translation: entry[1] || "",
    level: null,
    language: "en",
    source: "unit1-appended-words"
  }));

  const vocabulary = {
    english: [...general.filter(entry => entry.language === "en"), ...additionalEnglish],
    french: general.filter(entry => entry.language === "fr")
  };

  /* Französische Unités gibt es erst seit dem Auspacken; die Baseline
     hat keine, daher bleibt sie unverändert reproduzierbar. */
  const units = [
    ...unitInventory(coreSnapshot.unitVocabulary),
    ...unitInventory(frenchUnits, "fr")
  ];
  const acceptedAnswers = {
    legacy: mapEntries(patchSnapshot.answerAlternatives),
    englishSynonyms: mapEntries(aiSnapshot.synonymData),
    germanTranslations: mapEntries(aiSnapshot.translationData),
    frenchSynonyms: mapEntries(aiSnapshot.frenchSynonymData),
    frenchTranslations: mapEntries(aiSnapshot.frenchTranslationData)
  };

  const inventories = {
    vocabulary,
    units,
    examples: {
      coreSource: coreExamples,
      patchedSource: exampleEntries(
        Object.assign({}, coreSnapshot.exampleSentences, patchSnapshot.curatedExamples)
      ),
      runtime: {
        english: exampleEntries(examplesSnapshot.exampleSentences),
        french: exampleEntries(examplesSnapshot.frenchExampleSentences),
        german: germanExampleEntries(examplesSnapshot.germanExamples)
      }
    },
    acceptedAnswers,
    localStorage: [
      {
        key: "zuno_xp",
        expectedType: "string",
        parsedType: "number",
        source: "historical-core",
        default: 0
      },
      {
        key: "zuno_streak",
        expectedType: "string",
        parsedType: "number",
        source: "historical-core",
        default: 0
      },
      {
        key: "zuno_learned",
        expectedType: "string",
        parsedType: "array<string>",
        source: "historical-core",
        default: []
      },
      {
        key: "zuno_stats",
        expectedType: "string",
        parsedType: "object<string,{correct:number,wrong:number}>",
        source: "historical-core",
        default: {}
      },
      {
        key: "zuno_sessions",
        expectedType: "string",
        parsedType: "number",
        source: "historical-core",
        default: 0
      },
      {
        key: "zuno_last_lesson_day",
        expectedType: "string",
        parsedType: "YYYY-MM-DD",
        source: "progress.js",
        default: null
      },
      {
        key: "zuno_ai_pending_synonyms_v1",
        expectedType: "string",
        parsedType: "array<suggestion>",
        source: "zuno-ai.js",
        default: []
      },
      {
        key: "zunoArcadeHighscores",
        expectedType: "string",
        parsedType: "object<game,string|number>",
        source: "games.js",
        default: {}
      },
      {
        key: "zuno_admin_streak_snapshot_v1",
        expectedType: "string",
        parsedType: "number",
        source: "index.html",
        default: null
      },
      {
        key: "zuno_neural_progress_v1",
        expectedType: "string",
        parsedType: "object<schemaVersion,cards,sessions,recentWordIds>",
        source: "js/neural.js",
        default: {
          schemaVersion: 2,
          cards: {},
          sessions: [],
          recentWordIds: []
        }
      }
    ],
    assets
  };

  const unitEntries = units.flatMap(unit =>
    unit.sections.flatMap(section => section.words)
  );

  const duplicateReport = {
    vocabulary: findDuplicates(
      [...vocabulary.english, ...vocabulary.french],
      "vocabulary"
    ),
    units: findDuplicates(unitEntries, "textbook-units"),
    examples: {
      coreSource: findDuplicates(coreExamples, "core-examples"),
      runtimeEnglish: findDuplicates(
        inventories.examples.runtime.english,
        "runtime-english-examples"
      ),
      runtimeFrench: findDuplicates(
        inventories.examples.runtime.french,
        "runtime-french-examples"
      ),
      runtimeGerman: findDuplicates(
        inventories.examples.runtime.german,
        "runtime-german-examples"
      )
    },
    acceptedAnswers: Object.fromEntries(
      Object.entries(acceptedAnswers).map(([name, entries]) => [
        name,
        findDuplicates(entries, name)
      ])
    )
  };

  const hashes = {
    vocabulary: hashData(inventories.vocabulary),
    units: hashData(inventories.units),
    examples: hashData(inventories.examples),
    acceptedAnswers: hashData(inventories.acceptedAnswers),
    localStorage: hashData(inventories.localStorage),
    assets: hashData(inventories.assets),
    duplicates: hashData(duplicateReport)
  };

  hashes.complete = hashData({
    inventories,
    duplicates: duplicateReport,
    hashes
  });

  return { inventories, duplicateReport, hashes };
}
