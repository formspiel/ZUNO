# ZUNO data check

Makes sure that no vocabulary, example sentence, accepted answer or
progress key gets lost when the app is changed.

## Files

- `zuno-data-integrity.json` – the reference: inventories of all learning
  data, localStorage keys and images, with hashes and a duplicate report.
- `snapshot-static-app.mjs` – takes a snapshot of the current app in the
  same format (runs `data/` and `js/` in the order `index.html` loads them,
  offline, no packages needed).
- `validate-data-integrity.mjs` – checks the reference and compares a
  snapshot with it.
- `inventory.mjs` – shared helpers (DOM stub, building the inventories).

## Checking a change

```bash
node baseline/snapshot-static-app.mjs /tmp/zuno-candidate.json
```

```bash
node baseline/validate-data-integrity.mjs --candidate /tmp/zuno-candidate.json --allow-additions
```

Without flags everything must match exactly. `--allow-additions` is for new
vocabulary or example sentences: everything in the reference must still be
there unchanged (entries with an id or key are matched by it, other lists
must keep the reference as their beginning). New entries and words appended
at the end of a list pass and are reported as a note. A removed, changed or
inserted-in-the-middle entry still fails, because word IDs depend on position.

For deliberate bigger changes there are two more flags:

- `--allow-reworded-examples`: sentence texts may differ, but every word
  must keep as many sentences as before.
- `--allow-renamed-titles`: unit and section titles may differ; keys,
  sections and words may not.

## Accepting a change as the new reference

Only after an intended change has passed the check (with the flags above):

```bash
node baseline/snapshot-static-app.mjs baseline/zuno-data-integrity.json
```

Then commit the new reference together with the change.

## History

The first reference (December 2026) was built from the app as it was then
loaded at runtime from two old commits (`3ade709` and `e91adbe`), to prove
that unpacking the app lost nothing. After the example sentences were
reworded and the textbook's chapter titles replaced by neutral ones, both
checked against that first reference, the reference was renewed from the
current app (complete hash
`018b1d3c4aec57ab8620ef95e00e937daa8aae7e4bece7f667b41428f9571da7`).
The first reference is still in the git history.

## Scope

- General English (100 entries) and French (76) vocabulary with IDs.
- Textbook units, sections, word IDs and order: 5 English units
  (300 words) and the French unités from `data/fr-units.js`.
- English, French and German example sentences (German with highlight).
- Accepted alternative answers (English, German, French).
- localStorage key names, types and defaults. Every key in the reference
  must still be used by the app, and the app may not use unknown keys.
- Images under `assets/` (byte count and SHA-256).
- Duplicate report. Eight English words appear in two units on purpose
  (e.g. `to succeed (in)`, `the outback`, `ancestor`).

Not included: values stored in a browser (they differ per user).
