#!/usr/bin/env node

/*
  Quick checks before publishing:
  - every JavaScript file parses
  - every file an HTML page loads exists
  - every file an HTML page or the scripts load is in the offline list
    of sw.js, and every file in that list exists
*/

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const errors = [];

const jsFiles = ["sw.js", ...["js", "data"].flatMap(dir =>
  fs.readdirSync(path.join(root, dir))
    .filter(name => name.endsWith(".js"))
    .map(name => `${dir}/${name}`)
)];
const htmlFiles = fs.readdirSync(root)
  .filter(name => name.endsWith(".html"));

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ["--check", path.join(root, file)], { stdio: "pipe" });
  } catch (error) {
    errors.push(`${file}: ${error.stderr.toString().trim()}`);
  }
}

const offline = JSON.parse(read("sw.js").match(/const FILES = (\[[\s\S]*?\]);/)[1]);
const loaded = [
  ...htmlFiles,
  ...htmlFiles.flatMap(file =>
    [...read(file).matchAll(/(?:src|href)="([^"#:]+)"/g)]
      .map(match => match[1])
  )
];
const images = jsFiles
  .flatMap(file => [...read(file).matchAll(/["'](assets\/[^"']+\.png)["']/g)])
  .map(match => match[1]);
const javascriptDependencies = jsFiles.flatMap(file => {
  const source = read(file);
  const workerPaths = [...source.matchAll(/new Worker\(\s*["']([^"']+)["']/g)]
    .map(match => match[1]);
  const imports = [...source.matchAll(/\bimport\s+(?:[^'"]*?\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/g)]
    .map(match => path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1])));
  return [...workerPaths, ...imports];
});

for (const file of new Set([...loaded, ...images, ...javascriptDependencies])) {
  if (!fs.existsSync(path.join(root, file))) errors.push(`missing: ${file}`);
  if (!offline.includes(file)) errors.push(`not in sw.js FILES: ${file}`);
}

for (const file of offline) {
  if (file !== "./" && !fs.existsSync(path.join(root, file))) {
    errors.push(`sw.js FILES lists a missing file: ${file}`);
  }
}

if (errors.length) {
  console.error(errors.map(error => "FAIL: " + error).join("\n"));
  process.exit(1);
}

console.log(`PASS: ${jsFiles.length} scripts, ${offline.length} offline files.`);
