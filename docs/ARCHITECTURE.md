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
js/zuno-ai.js           curated answer checking, typos, optional local semantic review
js/zuno-examples.js     example-sentence lookup and generation
js/progress.js          XP, streak, lesson completion
js/games.js             ZUNO Arcade
js/offline.js           registers sw.js
js/version.js           version shown in the footer (placeholder; written on deploy)

assets/mascot/          mascot: welcome, study, celebrate, think, sleep, thumbs-up
assets/icons/           app icon (app-icon.png is the full-size original, not loaded)
zuno-neural.html        local adaptive vocabulary practice and optional Qwen3
css/neural.css          Neural page layout and responsive styles
js/neural-engine.js     versioned progress, adaptive scheduling, diagnostics
js/neural-evaluator.js  isolated result validation and lazy model-worker client
js/neural-model-worker.js Qwen3 inference worker (Transformers.js, WebGPU/WASM)
js/neural.js            Neural page controller and local progress persistence

baseline/               data-integrity check (see baseline/README.md)
tools/import-vocab.mjs  imports vocabulary JSON from the OCR prompt into data/fr-units.js
tools/check-examples.mjs checks every word: real example sentence, word highlighted,
                        German sentence, all spellings of the answer accepted
tools/test-neural-engine.mjs tests migration, scheduling and weakness detection
tools/test-neural-evaluator.mjs tests semantic result validation and fallbacks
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

The standard vocabulary exercise offers local semantic review only after
the curated accepted-answer checker rejects an English typed answer. The
learner must explicitly start the first model load; after a successful load,
the model can review later unmatched English answers in that session. French,
multiple-choice and accepted answers never invoke it. A failure or
cancellation leaves the exact-answer learning flow available.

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
   (without the full-size icon), plus `zuno-neural.html`, into the site,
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

Vocabulary practice uses curated local answer lists offline. The optional
Qwen3 semantic review requires the model files to be cached or a connection
for its first download.

## Profiles and shared leaderboard

The current site is static and has no account backend, database migrations, or
authentication configuration. A browser-only username list cannot guarantee
global uniqueness, protect an account, or provide a shared leaderboard, so
those features are not simulated locally.

The retired answer-suggestion client was isolated to `js/zuno-ai.js` (submit
pending suggestions and load approved ones), `js/navigation.js` (refresh the
admin panel), and the admin markup in `index.html`; its only remote table was
`synonym_suggestions`. Its approved rows also supplemented runtime answer
matching. The client calls, UI, and host permission were removed, but no
database table, schema, migration, or user browser data was changed. The
legacy local-storage key is no longer read and is deliberately left in place.

Before enabling accounts, add an authentication method beyond a username,
server-side normalized username uniqueness and reserved/inappropriate-name
checks, and an opt-in leaderboard API that returns only public aggregate
statistics. The leaderboard must not expose email addresses or private account
identifiers. Treat client-submitted game and learning scores as untrusted.
Any progress migration should copy existing local data without deleting or
overwriting the original browser data. Do not enable profile or leaderboard UI
until the backend schema and its account, duplicate-name, privacy, and
migration tests are deployed and passing.

## ZUNO Neural

`zuno-neural.html` is a local adaptive vocabulary system. Its adaptive
schedule, progress, and dashboard remain algorithmic and work without an AI
model. The optional English semantic evaluator is isolated in
`js/neural-evaluator.js` and `js/neural-model-worker.js`; it does not change
the adaptive engine or the existing `zuno_neural_progress_v1` storage format.

The Qwen3 0.6B model is loaded only after the learner requests it. The module
uses the pinned `@huggingface/transformers` 3.8.0 runtime and model revision
`79346d370dfae34801d26993fda9ae2372900fd0` from
`onnx-community/Qwen3-0.6B-ONNX`. Automatic selection uses WebGPU
(`onnx/model_q4f16.onnx`) when an adapter is available on desktop and otherwise
starts with WASM (`onnx/model_q4.onnx`). iPad/iPhone browsers and touch-enabled
iPadOS desktop mode start with WASM to avoid initializing GPU sessions on
devices with tighter browser GPU resource limits. A failed WebGPU session initialization
terminates its worker and never starts WASM automatically; the learner must
explicitly select the visible WASM/CPU action to try that backend. Learners can
also choose WASM before loading or limit generations to 32, 64 or 96 tokens
(default 64); input fields are capped at 200 characters. Only one model
instance and one inference are allowed per worker. Transformers.js browser
caching is enabled where the Cache API is available. Model assets and the
runtime module are fetched by the browser from jsDelivr and Hugging Face; there
is no inference server and answer text is not sent to either host. Cached
resources may remain available offline depending on browser storage and cache
eviction.

Loading progress distinguishes tokenizer file downloads, tokenizer loading,
model file downloads, ONNX session initialization and ready state. The first
inference is reported separately and is not run during initialization. Failures
do not trigger automatic retries; learners must click to make another attempt.
Exact-answer checking remains available independently of model loading and
inference.

On a caught model-load failure, the worker preserves a bounded diagnostic
containing only the JavaScript error name, message, lifecycle stage and
selected backend. The page logs this structured diagnostic to the developer
console while continuing to show the learner a generic error; answer text,
prompts and generated output are not included. If Safari terminates the page or
worker process before JavaScript handles the failure, no in-page diagnostic can
be guaranteed.

The Transformers.js 3.8.0 package pins `onnxruntime-web` to
`1.22.0-dev.20250409-89f8206ba4`. That runtime maps the selected `webgpu`
device to ONNX Runtime's WebGPU execution provider and creates its GPU device
during backend/session initialization. The preflight in this app calls
`requestAdapter()` only; success does not prove that `requestDevice()`,
ONNX session creation, shader validation or buffer allocation succeeds. The
corresponding ONNX Runtime source includes WebGPU `MatMulNBits` and
`GatherBlockQuantized` implementations, which is evidence of operator support
in that runtime, not proof that every operator, shape or data type in the
pinned Qwen3 graph is compatible. The model repository file metadata was not
available during the source investigation, so its graph operator inventory
and exact compatibility cannot be established here. An iPad Safari device
test and original runtime diagnostic are required to distinguish unsupported
operators or shader validation from device creation, allocation limits, or
memory pressure.

The ONNX repository provides q4f16 and q4 graph variants for the same 0.6B
model. These quantized variants and the bounded generation avoid larger
precision graphs and unbounded output, but the model still requires substantial
memory for weights, runtime and activations. Browser APIs do not expose a
reliable estimate of available memory for this workload, and there is no fixed
RAM threshold that guarantees successful startup. The UI offers an explicit
cancel action which terminates the worker; failures also terminate the worker.
Transformers.js exposes `dispose()` on a successfully returned model, but if
`InferenceSession.create()` fails before `from_pretrained()` returns, the app
has no model/session handle to dispose explicitly. Terminating that worker
releases its execution context as best effort, but does not guarantee immediate
release of browser- or GPU-managed memory. No warm-up inference is performed.
Model initialization and inference failures leave exact-match practice
available.

The worker requests only a constrained JSON result with `status` and German
`explanation`. The main thread validates the exact shape, status enum,
explanation length, and a German-language marker before using it. Invalid or
failed model output falls back to exact normalized matching. A
`partially_correct` result is shown to the learner but is recorded as not
fully correct by the existing binary adaptive schedule; no user feedback
trains model weights. Run `node tools/test-neural-evaluator.mjs` for the
result-validation, backend fallback, worker single-flight, cancellation and
manual-retry tests. These tests use a fake worker and never download, initialize
or execute the model.

The Neural route's Content Security Policy permits only the pinned runtime
CDN and Hugging Face model-file hosts needed by this worker. Add the page,
client, and worker to `sw.js` and validate JavaScript worker imports through
`.github/scripts/check-site.mjs` when changing its assets.

### Current Neural data model

- Vocabulary is read from `window.ZUNO_DATA.en.general` and
  `window.ZUNO_DATA.fr.general`. Each newline-delimited row is
  `word|German translation|level`; the stable card ID is the language plus
  that row's zero-based position (for example, `en-0`).
- The current localStorage key is `zuno_neural_progress_v1`. Its legacy JSON
  shape is `{ "cards": { "<cardId>": { "attempts", "correct", "streak",
  "dueAt" } } }`. `dueAt` is a Unix timestamp in milliseconds. There is no
  stored response time, review timestamp, answer history, or session history
  in this shape.
- An active round exists only in memory as `{ words, index, correct,
  direction }`; it is not recoverable after closing the page.

### Neural progress migration

The adaptive engine migrates the existing key in place to schema version 2.
It keeps every valid legacy counter and `dueAt` unchanged, adds a conservative
mastery estimate from the available accuracy/streak, and initializes adaptive
ease and interval fields. It does **not** invent response times, review dates,
or historic answer events: those start empty and are learned from new reviews.
Malformed records are skipped; invalid top-level JSON remains untouched and
uses the app's memory-only fallback. The migration is written only after the
new document has been constructed successfully.

Version 2 keeps per-word counters, current streak, mastery, adaptive ease and
interval, last review time, and actual answer events (`correct`,
`responseMs`, `reviewedAt`). Completed rounds are stored separately with
language, level, score, duration, and word IDs. Per-word event history is
bounded to the latest 20 answers, completed rounds to 90, and recently used
word IDs to 30, keeping local storage bounded while retaining useful trends.
Run `node tools/test-neural-engine.mjs` to exercise the engine without a
browser or external packages.
The general vocabulary data has language and level fields but no semantic
topic tags, so topic diagnostics group performance by language and level
rather than claiming a narrower subject category.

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
changes data in the browser it runs in.

## Progress storage

Progress lives in the browser's localStorage under these keys:
`zuno_xp`, `zuno_streak`, `zuno_learned`, `zuno_stats`, `zuno_sessions`,
`zuno_last_lesson_day`, `zunoArcadeHighscores`,
`zuno_admin_streak_snapshot_v1`. The retired synonym-suggestion key, if
present from an older version, is left untouched and no longer read.
localStorage belongs to the site address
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
