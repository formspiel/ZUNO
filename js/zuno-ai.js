
/* =========================================
   ZUNO AI
   Answer Checker + Shared Synonym Feedback
   Version 4.0
========================================= */

(() => {
  "use strict";

  const STORAGE_KEY = "zuno_ai_pending_synonyms_v1";

  const SUPABASE_URL = "https://nmowzwrxcbvvzodmxlao.supabase.co";
  const SUPABASE_KEY = "sb_publishable_tMDQZ8FJgjtCbTHMxBvGEw_3Cuwymj-";
  const SUPABASE_TABLE = "synonym_suggestions";

  const approvedSynonyms = new Map();
  const approvedTranslations = new Map();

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

  function scopedKey(language, word) {
    return getLanguage({ language }) + "|" + normalize(word);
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
     5. SUPABASE
  ========================================= */

  function supabaseHeaders(extra = {}) {
    return {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      ...extra
    };
  }

  async function uploadSuggestion(suggestion) {
    const payload = {
      word: suggestion.word,
      translation: suggestion.translation,
      answer: suggestion.answer,
      language: suggestion.language,
      mode: suggestion.mode,
      word_key: suggestion.wordKey,
      unit_key: suggestion.unitKey,
      word_id: suggestion.wordId,
      created_at: suggestion.createdAt,
      status: "pending"
    };

    const response = await fetch(
      SUPABASE_URL + "/rest/v1/" + SUPABASE_TABLE,
      {
        method: "POST",
        headers: supabaseHeaders({
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        }),
        body: JSON.stringify(payload)
      }
    );

    if (!response.ok) {
      throw new Error(await response.text());
    }

    return true;
  }

  async function fetchApprovedSuggestions() {
    const url = new URL(
      SUPABASE_URL + "/rest/v1/" + SUPABASE_TABLE
    );

    url.searchParams.set(
      "select",
      "word,answer,language,mode,status"
    );

    url.searchParams.set("status", "eq.approved");
    url.searchParams.set("limit", "1000");

    try {
      const response = await fetch(url.toString(), {
        method: "GET",
        headers: supabaseHeaders()
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const rows = await response.json();

      approvedSynonyms.clear();
      approvedTranslations.clear();

      rows.forEach(item => {
        if (!item.word || !item.answer) return;

        const language = String(item.language || "en").toLowerCase();
        const key = scopedKey(language, item.word);
        const answer = String(item.answer).trim();

        const target = item.mode === "reverse"
          ? approvedSynonyms
          : item.mode === "input"
            ? approvedTranslations
            : null;

        if (!target) return;

        if (!target.has(key)) {
          target.set(key, []);
        }

        target.get(key).push(answer);
      });

      updateSuggestionPanel();

      console.log(
        "ZUNO AI: Approved suggestions loaded:",
        rows.length
      );

      return rows.length;

    } catch (error) {
      console.warn(
        "ZUNO AI: Shared suggestions unavailable:",
        error
      );

      return 0;
    }
  }

  /* =========================================
     6. SYNONYM LOOKUP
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

    const shared =
      approvedSynonyms.get(scopedKey(lang, word)) || [];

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
      ...shared,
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

    const shared =
      approvedTranslations.get(
        scopedKey(language, word.word)
      ) || [];

    const fromWord = getWordArray(word, [
      "acceptedTranslations",
      "translationAlternatives"
    ]);

    return [
      ...modern,
      ...shared,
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
     10. LOCAL SUGGESTION STORAGE
  ========================================= */

  function getPendingSuggestions() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];

      return Array.isArray(parsed) ? parsed : [];

    } catch (error) {
      console.error("ZUNO AI suggestions:", error);
      return [];
    }
  }

  function savePendingSuggestions(items) {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items)
    );
  }

  function createWordKey(word) {
    return [
      normalize(word.word),
      normalize(word.translation),
      getLanguage(word),
      word.unitKey || "",
      word.id || ""
    ].join("|");
  }

  async function addSuggestion(answer, word, mode) {
    const submitted = String(answer ?? "").trim();

    if (!submitted || !word || !word.word) {
      return {
        success: false,
        uploaded: false,
        message: "Der Vorschlag konnte nicht gespeichert werden."
      };
    }

    const language = getLanguage(word);
    const suggestions = getPendingSuggestions();
    const wordKey = createWordKey(word);

    const duplicate = suggestions.some(item =>
      item.wordKey === wordKey &&
      item.mode === mode &&
      normalize(item.answer) === normalize(submitted)
    );

    if (duplicate) {
      return {
        success: false,
        uploaded: false,
        message:
          "Dieser Vorschlag wurde bereits auf diesem Gerät gespeichert."
      };
    }

    const suggestion = {
      id: "zuno-" + Date.now() + "-" +
        Math.random().toString(36).slice(2, 8),

      word: String(word.word),
      translation: String(word.translation || ""),
      answer: submitted,

      language,
      mode,
      wordKey,

      unitKey: word.unitKey == null
        ? null
        : String(word.unitKey),

      wordId: word.id == null
        ? null
        : String(word.id),

      createdAt: new Date().toISOString(),
      status: "pending",
      uploaded: false
    };

    suggestions.push(suggestion);

    savePendingSuggestions(suggestions);
    updateSuggestionPanel();

    try {
      await uploadSuggestion(suggestion);

      suggestion.uploaded = true;

      savePendingSuggestions(suggestions);
      updateSuggestionPanel();

      return {
        success: true,
        uploaded: true,
        message: "Vorschlag gespeichert und an ZUNO gesendet!"
      };

    } catch (error) {
      console.error("ZUNO AI upload:", error);

      return {
        success: true,
        uploaded: false,
        message:
          "Lokal gespeichert, aber der Upload ist fehlgeschlagen. " +
          "Der Vorschlag bleibt auf diesem Gerät erhalten."
      };
    }
  }

  /* =========================================
     11. EXPORT AND CLEAR
  ========================================= */

  function exportSuggestions() {
    const suggestions = getPendingSuggestions();

    if (!suggestions.length) {
      alert("Es gibt noch keine Vorschläge zum Exportieren.");
      return;
    }

    const data = {
      app: "ZUNO",
      exportVersion: 4,
      exportedAt: new Date().toISOString(),
      totalSuggestions: suggestions.length,
      suggestions
    };

    const blob = new Blob(
      [JSON.stringify(data, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "zuno-synonym-proposals.json";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function clearSuggestions() {
    const suggestions = getPendingSuggestions();

    if (!suggestions.length) {
      alert("Die Vorschlagsliste ist bereits leer.");
      return;
    }

    if (!confirm(
      "Möchtest du wirklich alle lokalen Vorschläge löschen? " +
      "Exportiere sie vorher, wenn du sie behalten möchtest."
    )) return;

    localStorage.removeItem(STORAGE_KEY);

    updateSuggestionPanel();

    alert("Die lokalen Vorschläge wurden geleert.");
  }

  /* =========================================
     12. SUGGESTION PANEL
  ========================================= */

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]);
  }

  function getSuggestionDescription(item) {
    const language = String(item.language || "en").toLowerCase();

    if (language === "fr") {
      return item.mode === "reverse"
        ? "Französische Antwort"
        : "Deutsche Übersetzung";
    }

    return item.mode === "reverse"
      ? "Englisches Synonym"
      : "Deutsche Übersetzung";
  }

  function updateSuggestionPanel() {
    const count = document.getElementById("zunoSuggestionCount");
    const list = document.getElementById("zunoSuggestionList");
    const syncStatus = document.getElementById("zunoSyncStatus");

    if (!count || !list) return;

    const suggestions = getPendingSuggestions();

    count.textContent = suggestions.length;

    if (syncStatus) {
      const uploaded = suggestions.filter(
        item => item.uploaded
      ).length;

      const notUploaded = suggestions.length - uploaded;

      syncStatus.textContent = suggestions.length
        ? uploaded + " online · " + notUploaded + " nur lokal"
        : "Noch keine lokalen Vorschläge";
    }

    if (!suggestions.length) {
      list.innerHTML =
        '<p style="color:#777;margin:0;">Noch keine Vorschläge gesammelt.</p>';

      return;
    }

    list.innerHTML = suggestions
      .slice(-8)
      .reverse()
      .map(item => `
        <div style="
          padding:10px 12px;
          margin-top:8px;
          background:#f5f3ff;
          border-radius:12px;
          border:1px solid #e8e3ff;
        ">
          <strong>${escapeHTML(item.word)}</strong>
          <span style="color:#777;"> → </span>
          <strong>${escapeHTML(item.answer)}</strong>

          <div style="
            font-size:12px;
            color:#777;
            margin-top:4px;
          ">
            ${escapeHTML(getSuggestionDescription(item))}
            · ${item.uploaded
              ? "☁️ Online eingereicht"
              : "📱 Nur lokal"}
          </div>
        </div>
      `)
      .join("");

    if (suggestions.length > 8) {
      list.innerHTML += `
        <p style="
          font-size:12px;
          color:#777;
          margin-top:10px;
        ">
          Und ${suggestions.length - 8} weitere Vorschläge ...
        </p>
      `;
    }
  }

  function createSuggestionPanel() {
    const container = document.getElementById("zunoAIAdminPanel");

    if (!container) return;

    if (document.getElementById("zunoSuggestionPanel")) {
      updateSuggestionPanel();
      return;
    }

    const panel = document.createElement("section");

    panel.id = "zunoSuggestionPanel";

    panel.style.cssText = `
      padding:16px 0 0;
    `;

    panel.innerHTML = `
      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
        flex-wrap:wrap;
      ">
        <div>
          <div style="
            font-size:12px;
            font-weight:800;
            color:#7d69e8;
            letter-spacing:.08em;
          ">ZUNO AI</div>

          <h3 style="margin:5px 0;">Synonym-Vorschläge</h3>

          <p style="margin:0;color:#777;font-size:14px;">
            Neue Antworten werden gesammelt und müssen geprüft werden.
          </p>
        </div>

        <div style="
          min-width:54px;
          height:54px;
          display:grid;
          place-items:center;
          border-radius:16px;
          background:#f0edff;
          color:#6552c8;
          font-size:22px;
          font-weight:900;
        ">
          <span id="zunoSuggestionCount">0</span>
        </div>
      </div>

      <div id="zunoSuggestionList" style="margin-top:16px;"></div>

      <p id="zunoSyncStatus" style="
        margin:12px 0 0;
        color:#777;
        font-size:12px;
      ">Synchronisierung wird vorbereitet ...</p>

      <div style="
        display:flex;
        gap:10px;
        flex-wrap:wrap;
        margin-top:18px;
      ">
        <button
          type="button"
          id="zunoExportSuggestions"
          style="
            border:0;
            border-radius:12px;
            padding:12px 16px;
            background:#7d69e8;
            color:white;
            font-weight:800;
          "
        >↓ Vorschläge exportieren</button>

        <button
          type="button"
          id="zunoClearSuggestions"
          style="
            border:1px solid #e5e2ed;
            border-radius:12px;
            padding:12px 16px;
            background:white;
            color:#777;
            font-weight:700;
          "
        >Liste leeren</button>
      </div>

      <p style="margin:12px 0 0;color:#888;font-size:12px;">
        Online eingereichte Vorschläge werden in Supabase gesammelt.
        Freigegebene Vorschläge können allen Nutzern zur Verfügung stehen.
      </p>
    `;

    container.appendChild(panel);

    document
      .getElementById("zunoExportSuggestions")
      .addEventListener("click", exportSuggestions);

    document
      .getElementById("zunoClearSuggestions")
      .addEventListener("click", clearSuggestions);

    updateSuggestionPanel();
  }

  /* =========================================
     13. CHALLENGE BUTTON
  ========================================= */

  function addChallengeButton(answer, word, mode) {
    const feedback = document.getElementById("feedbackArea");

    if (
      !feedback ||
      document.getElementById("zunoChallengeButton")
    ) {
      return;
    }

    const language = getLanguage(word);

    const button = document.createElement("button");

    button.id = "zunoChallengeButton";
    button.type = "button";
    button.textContent = "🤔 Ich hatte Recht";

    button.style.cssText = `
      width:100%;
      margin-top:12px;
      padding:13px 16px;
      border:1px solid #ded8ff;
      border-radius:13px;
      background:#f5f2ff;
      color:#6552c8;
      font-weight:800;
      cursor:pointer;
    `;

    button.addEventListener("click", async () => {
      let description;

      if (language === "fr") {
        description = mode === "reverse"
          ? "als französische Antwort"
          : "als deutsche Übersetzung";
      } else {
        description = mode === "reverse"
          ? "als englisches Synonym"
          : "als deutsche Übersetzung";
      }

      if (!confirm(
        'Soll "' + answer + '" für "' + word.word + '" ' +
        description + " zur Prüfung vorgeschlagen werden?\n\n" +
        "Der Vorschlag wird nicht automatisch akzeptiert."
      )) return;

      button.disabled = true;
      button.textContent = "⏳ Wird gespeichert ...";

      const result = await addSuggestion(
        answer,
        word,
        mode
      );

      if (!result.success) {
        button.disabled = false;
        button.textContent = "🤔 Ich hatte Recht";
        alert(result.message);
        return;
      }

      button.textContent = result.uploaded
        ? "✓ An ZUNO gesendet"
        : "✓ Lokal gespeichert";

      button.style.background = result.uploaded
        ? "#eaf7e8"
        : "#fff4df";

      button.style.color = result.uploaded
        ? "#397c38"
        : "#94651c";

      alert(result.message);
    });

    feedback.appendChild(button);
  }

  /* =========================================
     14. ANTWORTPRÜFUNG (aufgerufen von answerMatches in js/core.js)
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
     15. FEEDBACK (aufgerufen von checkAnswer in js/core.js)
  ========================================= */

  function afterAnswer(answer, word, mode, isCorrect) {
    if (isCorrect) {
      showTypoHint(word, mode);
      return;
    }

    lastTypo = null;

    if (
      word &&
      ["en", "fr"].includes(getLanguage(word)) &&
      (mode === "input" || mode === "reverse") &&
      String(answer ?? "").trim()
    ) {
      addChallengeButton(answer, word, mode);
    }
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
     16. PUBLIC INTERFACE
  ========================================= */

  window.ZUNOAI = {
    version: "4.0",

    normalize,
    matches,
    afterAnswer,

    checkEnglishAnswer,
    checkFrenchAnswer,
    checkGermanTranslation,

    getSynonyms,
    getPendingSuggestions,
    addSuggestion,

    exportSuggestions,
    clearSuggestions,
    updateSuggestionPanel,
    fetchApprovedSuggestions,

    acceptedEnglishAnswers,
    getFrenchAcceptedAnswers,
    getTranslationAlternatives,

    getLanguage
  };

  /* =========================================
     17. INITIALIZE
  ========================================= */

  createSuggestionPanel();
  fetchApprovedSuggestions();

  console.log("ZUNO AI v4.0 loaded.");
})();
