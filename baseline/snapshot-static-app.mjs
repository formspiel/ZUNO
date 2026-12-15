#!/usr/bin/env node

/*
  Takes a snapshot of the app's data (vocabulary, units, examples, accepted
  answers, localStorage keys, images) in the format of
  zuno-data-integrity.json.

  The data and logic files are executed in the same order as index.html
  loads them, with a minimal DOM/storage stub. Nothing is fetched.

    node baseline/snapshot-static-app.mjs /tmp/zuno-candidate.json
    node baseline/validate-data-integrity.mjs --candidate /tmp/zuno-candidate.json --allow-additions

  Writing the snapshot to baseline/zuno-data-integrity.json makes the
  current state the new reference (only after an intended change).
*/

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  ROOT,
  buildDataInventories,
  createContext,
  exampleEntries,
  instrumentBeforeIifeEnd,
  sha256
} from "./inventory.mjs";

const output = path.resolve(process.argv[2] || "zuno-candidate.json");
const read = relativePath => fs.readFileSync(path.join(ROOT, relativePath), "utf8");

/* Script order as in index.html, so the check covers what the browser runs. */
const scriptOrder = [...read("index.html").matchAll(/<script src="([^"]+)"><\/script>/g)]
  .map(match => match[1]);

const snapshotAfter = {
  "js/core.js":
    "\nglobalThis.__coreSnapshot={languageDatabases,unitVocabulary,exampleSentences,state};"
};

/* Data that was once added by a separate patch and is still listed as its
   own source: curated examples, accepted alternatives, and the words
   appended to the last section of unit1 (after its first 7 words). */
const APPENDED_AFTER = 7;

function patchSnapshotFrom(en) {
  const sections = en.units.unit1.sections;

  return {
    curatedExamples: en.curatedExamples,
    answerAlternatives: en.answerAlternatives,
    appendedWords: sections[sections.length - 1].words.slice(APPENDED_AFTER)
  };
}

const snapshotInsideIife = {
  "js/zuno-ai.js":
    "__aiSnapshot={synonymData,translationData,frenchSynonymData,frenchTranslationData};",
  "js/zuno-examples.js":
    "__examplesSnapshot={exampleSentences,frenchExampleSentences,germanExamples,vocabulary};"
};

const { context } = createContext();
const sandbox = vm.createContext(context);

/* Pure UI scripts hold no learning data and need a real DOM; the baseline
   generator did not run them either. */
const uiOnly = new Set([
  "js/speech.js",
  "js/navigation.js",
  "js/french-units.js",
  "js/progress.js",
  "js/games.js",
  "js/offline.js"
]);

for (const file of scriptOrder) {
  if (uiOnly.has(file)) continue;

  let source = read(file);

  if (snapshotAfter[file]) source += snapshotAfter[file];
  if (snapshotInsideIife[file]) {
    source = instrumentBeforeIifeEnd(source, snapshotInsideIife[file], file);
  }

  new vm.Script(source, { filename: file }).runInContext(sandbox);
}

context.__patchSnapshot = patchSnapshotFrom(context.window.ZUNO_DATA.en);

for (const name of ["__coreSnapshot", "__aiSnapshot", "__examplesSnapshot"]) {
  if (!context[name]) {
    throw new Error(`Snapshot ${name} missing – is the script still loaded by index.html?`);
  }
}

/* Images: every file under assets/ must stay byte for byte the same. */
function listFiles(directory) {
  return fs.readdirSync(path.join(ROOT, directory), { withFileTypes: true })
    .flatMap(entry => entry.isDirectory()
      ? listFiles(path.join(directory, entry.name))
      : [path.join(directory, entry.name).split(path.sep).join("/")])
    .sort();
}

const assets = listFiles("assets").map(relativePath => {
  const content = fs.readFileSync(path.join(ROOT, relativePath));

  return {
    path: relativePath,
    bytes: content.length,
    sha256: sha256(content)
  };
});

const { inventories, duplicateReport, hashes } = buildDataInventories({
  coreSnapshot: context.__coreSnapshot,
  coreExamples: exampleEntries(context.window.ZUNO_DATA.en.examples),
  patchSnapshot: context.__patchSnapshot,
  examplesSnapshot: context.__examplesSnapshot,
  aiSnapshot: context.__aiSnapshot,
  assets,
  frenchUnits: context.window.ZUNO_DATA.fr.units || {}
});

/* LocalStorage keys: every key the baseline lists must still be used by
   the app, and the app must not use keys the baseline does not know. */
const appSource = ["index.html", ...scriptOrder, "js/neural.js"].map(read).join("\n");
const listedKeys = inventories.localStorage.map(entry => entry.key);

for (const key of listedKeys) {
  if (!appSource.includes(`"${key}"`) && !appSource.includes(`'${key}'`)) {
    throw new Error(`LocalStorage key ${key} is no longer used by the app.`);
  }
}

const literalKeys = [...appSource.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*["']([^"']+)["']/g)]
  .map(match => match[1])
  .filter(key => !listedKeys.includes(key));

if (literalKeys.length) {
  throw new Error(`LocalStorage keys not covered by the baseline: ${literalKeys.join(", ")}`);
}



fs.writeFileSync(output, JSON.stringify({
  schemaVersion: 1,
  scripts: scriptOrder,
  inventories,
  duplicates: duplicateReport,
  hashes
}, null, 2) + "\n");

console.log(`Wrote ${output}`);
