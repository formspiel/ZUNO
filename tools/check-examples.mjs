#!/usr/bin/env node

/*
  Prüft jedes Wort der App (englische und französische Units, allgemeiner
  Wortschatz A1–C2):
  - Gibt es einen echten Beispielsatz in der Fremdsprache?
  - Ist das gesuchte Wort im Satz markiert?
  - Gibt es einen deutschen Satz (Rückwärts-Modus), und ist er markiert?
  - Werden alle Schreibweisen der Lösung als richtig erkannt?

  Die Skripte laufen wie im Browser (Reihenfolge aus index.html), mit dem
  kleinen DOM-Ersatz aus baseline/inventory.mjs. Nichts wird geladen.

    node tools/check-examples.mjs            Zusammenfassung, Exit-Code 1 bei Fehlern
    node tools/check-examples.mjs --list     zusätzlich jedes betroffene Wort
*/

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { ROOT, createContext } from "../baseline/inventory.mjs";

const read = relativePath => fs.readFileSync(path.join(ROOT, relativePath), "utf8");
const list = process.argv.includes("--list");

const scriptOrder = [...read("index.html").matchAll(/<script src="([^"]+)"><\/script>/g)]
  .map(match => match[1]);

/* Reine Oberflächen-Skripte brauchen ein echtes DOM und ändern keine Daten. */
const uiOnly = new Set([
  "js/speech.js",
  "js/navigation.js",
  "js/progress.js",
  "js/games.js",
  "js/offline.js"
]);

const { context } = createContext();
const sandbox = vm.createContext(context);

for (const file of scriptOrder) {
  if (uiOnly.has(file)) continue;
  new vm.Script(read(file), { filename: file }).runInContext(sandbox);
}

const problems = new vm.Script(`(() => {
  const words = [
    ...getAllSchoolWords(),
    ...parseGeneralDatabase("en"),
    ...parseGeneralDatabase("fr")
  ];

  const found = {
    "ohne Beispielsatz": [],
    "Wort im Satz nicht markiert": [],
    "ohne deutschen Satz": [],
    "deutscher Satz nicht markiert": [],
    "richtige Antwort abgelehnt": []
  };

  const add = (kind, word, detail) =>
    found[kind].push(word.language + " · " + word.word + (detail ? " · " + detail : ""));

  for (const word of words) {
    const sentences = getExamples(word);

    if (!sentences.length) add("ohne Beispielsatz", word);

    sentences
      .filter(sentence => !highlightWord(sentence, word.word).includes("<mark>"))
      .forEach(sentence => add("Wort im Satz nicht markiert", word, sentence));

    const german = getGermanExample(word);

    if (!german) add("ohne deutschen Satz", word);
    else if (!zunoHighlightExample(german.text, german.highlight).includes("<mark>")) {
      add("deutscher Satz nicht markiert", word, german.text);
    }

    const rejected = [];

    state.currentMode = "input";
    String(word.translation).split(";").map(item => item.trim()).filter(Boolean)
      .forEach(item => { if (!answerMatches(item, word)) rejected.push(item); });

    state.currentMode = "reverse";
    if (!answerMatches(word.word, word)) rejected.push(word.word);

    if (rejected.length) add("richtige Antwort abgelehnt", word, rejected.join(", "));
  }

  return { total: words.length, found };
})()`).runInContext(sandbox);

let failures = 0;

console.log(`${problems.total} Wörter geprüft.`);

for (const [kind, items] of Object.entries(problems.found)) {
  failures += items.length;
  console.log(`${items.length ? "✗" : "✓"} ${kind}: ${items.length}`);
  if (list) items.forEach(item => console.log("    " + item));
}

if (failures && !list) {
  console.log("Details: node tools/check-examples.mjs --list");
}

process.exitCode = failures ? 1 : 0;
