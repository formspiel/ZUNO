# ZUNO architecture

ZUNO is a static web app (HTML, CSS, JavaScript) served by GitHub Pages.
There is no build step and no backend; everything the app needs is in this
repository, so it also works offline.

## Files

```text
index.html              page markup; loads everything below in this order
sw.js                   service worker (must stay next to index.html)

css/app.css             base styles
css/games.css           arcade styles
css/animations.css      animations
css/navigation.css      sidebar, learning pages, XP page, admin page

data/en.js              English: general vocabulary, units, examples, accepted answers
data/fr.js              French: general vocabulary, examples, accepted answers
data/fr-units.js        French textbook vocabulary by unité (written by tools/import-vocab.mjs)
data/de.js              German example sentences (used when asking German → English)

js/core.js              app state, progress (localStorage), lessons, questions, answer checking, stats
js/speech.js            audio button (speech synthesis)
js/navigation.js        sidebar navigation, language choice, XP page, admin
js/actions.js           connects buttons (data-call="…") to their functions
js/french-units.js      practising French by unité, accepted spelling variants
js/zuno-ai.js           finer answer checking (synonyms, typos), shared suggestions (Supabase)
js/zuno-examples.js     example-sentence lookup and generation
js/progress.js          XP, streak, lesson completion
js/games.js             ZUNO Arcade
js/offline.js           registers sw.js
js/version.js           version shown in the footer (placeholder; written on deploy)

assets/mascot/          mascot: welcome, study, celebrate, think, sleep, thumbs-up
assets/icons/           app icon (app-icon.png is the full-size original, not loaded)

baseline/               data-integrity check (see baseline/README.md)
tools/import-vocab.mjs  imports vocabulary JSON from the OCR prompt into data/fr-units.js
tools/check-examples.mjs checks every word: real example sentence, word highlighted,
                        German sentence, all spellings of the answer accepted
docs/                   documentation; docs/prompts/ has the prompt for reading vocabulary from book photos
.github/                deploy workflow and its scripts
```

Buttons in `index.html` have no `onclick`; they name their function in
`data-call` (and an optional argument in `data-arg`), and `js/actions.js`
calls it. New functions must be added to its allow list. This keeps all
JavaScript in files, so the Content Security Policy in `index.html` can
forbid inline scripts.

The data files contain only data. They fill `window.ZUNO_DATA.en`,
`.fr` and `.de` and must be loaded before `js/core.js`.

No script overrides a function of another one. `js/core.js` owns the
question flow and calls the optional modules where they add something:
`window.ZUNOAI.matches()` / `.afterAnswer()` (`js/zuno-ai.js`) and
`window.ZUNOProgress.onDashboardUpdate()` / `.onAnswer()` /
`.onLessonFinished()` (`js/progress.js`). Without them the app still works
with the basic checking.

## Adding vocabulary

- General vocabulary: one line per word in `general` in `data/en.js` or
  `data/fr.js`, format `word|translation|level`.
- A new English unit: add an entry at the end of `units` in `data/en.js`.
  It appears in the unit list automatically. Use a neutral title of our
  own (e.g. `Unit 2 · Thema`), not the textbook's chapter titles.
- Accepted alternative answers: `answerAlternatives`, `synonyms` or
  `translations` in the language file.
- French textbook vocabulary: read the pages with the prompt in
  `docs/prompts/franzoesisch-vokabeln-ocr.md`, save the JSON and run
  `node tools/import-vocab.mjs datei.json`. It only appends to
  `data/fr-units.js` (re-running it is harmless), keeps only example
  sentences marked as self-written (book sentences stay out, the repo is
  public) and skips entries marked `"unsicher": true`. Units and sections
  appear in the app automatically. Step-by-step guide (German): section
  „Neue Unité in die App übernehmen“ in the prompt file.

German example sentences: `extraExamples` in `data/de.js` take precedence;
`examples` fills in the words `extraExamples` does not cover.

Word IDs are derived from the position of a word (`general-en-12`,
`school-en-unit1-2-5`, `school-fr-unite1-2-5`). Progress in localStorage is stored by these IDs, so
**add new words at the end** of a list or section; inserting or removing in
the middle shifts the IDs of the words after it.

After changing data, run the data check (see `baseline/README.md`) with
`--allow-additions`: new words pass, removed or changed ones fail.

## Publishing and version

`.github/workflows/pages.yml` publishes the app on every push to `main`
(GitHub Pages source: "GitHub Actions"). It

1. checks the files (`.github/scripts/check-site.mjs`): all scripts parse,
   every loaded file exists and is in the offline list of `sw.js`,
   and reports words without a real example sentence or highlight
   (`tools/check-examples.mjs`, does not stop the deploy),
2. copies `index.html`, `sw.js`, `css/`, `data/`, `js/` and `assets/`
   (without the full-size icon) into the site,
3. writes the build number, date and commit into `js/version.js` and a
   per-version cache name into `sw.js`
   (`.github/scripts/write-version.mjs`).

The footer then shows e.g. `ZUNO · Version 42 · 11.12.2026 · abc1234`;
a local copy shows `ZUNO · Entwicklungsversion`. The version number is the
workflow's run number and counts up with every deploy. Forks do not deploy.

## Offline

`sw.js` uses "network first": online, every file is loaded fresh (new
versions show up immediately); offline, the last loaded copy is used.
When a new file is added to the app, add it to `FILES` in `sw.js`.
Opening `index.html` directly from disk (file://) works too, without the
service worker.

Shared synonym suggestions (Supabase) need a connection; offline the app
uses the built-in answer lists only.

## Answer checking

Typed answers (English → German, German → English, German → French) may
contain one typo (one letter wrong, missing or extra) if the expected answer
has at least 4 letters. A typo does not count if the typed text is itself
another word of the app (e.g. "present" for "prevent"). Multiple choice is
always exact. The feedback then shows the correct spelling.

French unités also accept the spelling variants of the book notation
(`js/french-units.js`): brackets (`der Schul(jahres)beginn` → Schulbeginn or
Schuljahresbeginn), slashes (`un Allemand/une Allemande` → either form),
placeholders (`illuminer qc` → illuminer, `etw. beleuchten` → beleuchten) and
German without the article (`eine Reise` → Reise). The French article stays
required, so the gender is learned with the word.

## Admin area

The admin area opens only via `https://kiu10.github.io/ZUNO/?admin`; there
is no password. This is not protection – nothing in a public static page can
be secret – it just keeps the area out of the normal navigation. It only
changes data in the browser it runs in. Anything that must really be
protected (the shared synonym suggestions) has to be secured with Row Level
Security in Supabase.

## Progress storage

Progress lives in the browser's localStorage under these keys, unchanged
since the original app: `zuno_xp`, `zuno_streak`, `zuno_learned`,
`zuno_stats`, `zuno_sessions`, `zuno_last_lesson_day`,
`zuno_ai_pending_synonyms_v1`, `zunoArcadeHighscores`,
`zuno_admin_streak_snapshot_v1`. localStorage belongs to the site address
(`https://kiu10.github.io`), so progress carries over as long as the app is
served from there.

## History

Until December 2026 `index.html` was a loader: on every start it downloaded
two old commits of itself from raw.githubusercontent.com (`3ade709`, the
app, and `e91adbe`, a patch), changed them by text replacement and replaced
the page with the result. That needed a connection and broke whenever the
replaced text did not match. The app was unpacked into the files above; the
data check in `baseline/` confirms that no vocabulary, example or accepted
answer was lost.
