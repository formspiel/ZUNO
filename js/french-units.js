/* =========================================
   ZUNO – Französische Unités
   Training nach Unité und Abschnitt mit den Wörtern aus
   data/fr-units.js. Fortschritt wie bei den englischen Units:
   Wort-ID school-fr-<unit>-<abschnitt>-<wort>.

   Damit Schreibweisen aus dem Buch die Antwort nicht unnötig
   streng machen, gelten zusätzlich Varianten als richtig:
   - Klammern: „der Schul(jahres)beginn“ → Schulbeginn, Schuljahresbeginn
   - Schrägstrich: „un Allemand/une Allemande“ → jede Form einzeln
   - Platzhalter: „illuminer qc“ → illuminer, „etw. beleuchten“ → beleuchten
   - Deutsch ohne Artikel: „eine Reise“ → Reise
   Beim Französischen bleibt der Artikel Pflicht (Genus lernen).
========================================= */

(function() {
  "use strict";

  const units = (window.ZUNO_DATA && window.ZUNO_DATA.fr && window.ZUNO_DATA.fr.units) || {};

  const GERMAN_ARTICLE = /^([Dd]er|[Dd]ie|[Dd]as|[Dd]en|[Dd]em|[Dd]es|[Ee]in|[Ee]ine|[Ee]inen|[Ee]inem|[Ee]iner)\s+(\p{Lu}.*)$/u;
  const GERMAN_OBJECT = /^((etw|jdn|jdm|jds)\.(\/(etw|jdn|jdm|jds)\.)?\s+)+/i;
  const FRENCH_OBJECT = /(\s+(qc|qn)(\/(qc|qn))?)+$/i;

  function collapse(value) {
    return String(value)
      .replace(/\s+/g, " ")
      .replace(/\s*(…|\.\.\.)\s*$/, "")
      .trim();
  }

  /* „X(Y)Z“ → „XZ“ und „XYZ“; „(Stadt-)Viertel“ → „Viertel“, „Stadtviertel“ */
  function expandParentheses(value) {
    let results = [String(value)];

    for (let round = 0; round < 4; round++) {
      const next = [];
      let changed = false;

      results.forEach(text => {
        const match = text.match(/\(([^()]*)\)/);

        if (!match) {
          next.push(text);
          return;
        }

        changed = true;

        const before = text.slice(0, match.index);
        const after = text.slice(match.index + match[0].length);
        const inner = match[1].endsWith("-")
          ? match[1].slice(0, -1) + after.trimStart().charAt(0).toLowerCase() + after.trimStart().slice(1)
          : null;

        next.push(before + after);

        /* Erklärungen wie „(Teil der Region Grand Est)“ nur weglassen */
        if (inner !== null) next.push(before + inner);
        else if (!/\s/.test(match[1].trim())) next.push(before + match[1] + after);
      });

      results = next;
      if (!changed) break;
    }

    return results.map(collapse);
  }

  /* Schrägstrich: Die Wortgruppen links und rechts davon sind gleich lang
     („un Allemand/une Allemande“, „dank einer Person/einer Sache“,
     „tous/toutes les …“, „jdn./etw. ernst nehmen“). Ein einzelner
     Buchstabe rechts ist eine Endung: „eine/r“ → eine, einer. */
  function expandSlashes(value) {
    const text = collapse(value);
    const slash = text.indexOf("/");

    if (slash < 0) return [text];

    const left = text.slice(0, slash).trim().split(" ");
    const right = text.slice(slash + 1).trim().split(" ");
    const size = Math.min(left.length, right.length);

    const prefix = left.slice(0, left.length - size);
    const leftPhrase = left.slice(left.length - size);
    const rightPhrase = right.slice(0, size);
    const suffix = right.slice(size);

    if (size === 1 && /^[a-zäöü]$/.test(rightPhrase[0])) {
      rightPhrase[0] = leftPhrase[0] + rightPhrase[0];
    }

    return [leftPhrase, rightPhrase]
      .map(phrase => collapse([...prefix, ...phrase, ...suffix].join(" ")))
      .flatMap(expandSlashes);
  }

  function baseVariants(value) {
    return expandParentheses(value)
      .flatMap(expandSlashes)
      .filter(item => item && !item.endsWith("-"));
  }

  function frenchVariants(word) {
    const variants = baseVariants(word);

    variants.slice().forEach(item => {
      const stripped = item.replace(FRENCH_OBJECT, "").trim();
      if (stripped && stripped !== item) variants.push(stripped);
    });

    return [...new Set(variants)];
  }

  function germanVariants(translation) {
    const variants = String(translation)
      .split(";")
      .flatMap(baseVariants);

    variants.slice().forEach(item => {
      const withoutObject = item.replace(GERMAN_OBJECT, "").trim();
      if (withoutObject && withoutObject !== item) variants.push(withoutObject);
    });

    variants.slice().forEach(item => {
      const match = item.match(GERMAN_ARTICLE);
      if (match) variants.push(match[2]);
    });

    return [...new Set(variants)];
  }

  /* =========================================
     Markierung: die Stelle im Satz, an der das Wort vorkommt.
     Gilt für Französisch, Deutsch und (als Rückfall) Englisch.
     1. wörtlich
     2. alle Inhaltswörter in Reihenfolge („fait partie“, „Ziel angekommen“)
     3. trennbare Verben („findet … statt“, „stellt … her“)
     4. das längste Inhaltswort allein
     Ein Wort im Satz passt, wenn es mit einer gebeugten Form beginnt
     (Tabelle unten) oder genug mit dem Wortstamm gemeinsam hat
     („disparaître“ → „disparu“, „Kampf“ → „Kämpfe“).
  ========================================= */

  /* Akzente und Umlaute für den Vergleich weglassen, Länge bleibt gleich */
  function fold(text) {
    let out = "";

    for (const unit of String(text).split("")) {
      const base = unit.normalize("NFD").charAt(0).toLowerCase();
      out += base.length === 1 ? base : unit;
    }

    return out;
  }

  const STOPWORDS = new Set((
    "le la les l un une des du de d à a au aux en et ou qc qn se s me m te t nous vous y ne pas " +
    "der die das den dem des ein eine einen einem einer etw jdn jdm jds sich zu und oder hier von im am " +
    "the an to of sb sth somebody something someone be"
  ).split(" "));

  /* Gebeugte Formen: „Grundform: Form Form …“ (gilt auch für Zusammensetzungen
     wie „apprendre“, „permettre“, „reconnaître“) */
  const IRREGULAR = {};

  [
    "être: suis es est sommes êtes sont été étais était serai",
    "avoir: ai as a avons avez ont eu avais avait aurai",
    "faire: fais fait faisons faites font fera faisais",
    "aller: vais vas va allons allez vont allé ira allais",
    "dire: dis dit disons dites disent disais",
    "lire: lis lit lisons lisez lisent lu",
    "écrire: écris écrit écrivons écrivent",
    "mettre: mets met mettons mettez mettent mis",
    "savoir: sais sait savons savez savent su saurai",
    "voir: vois voit voyons voyez voient vu verrai",
    "cevoir: çois çoit cevons çoivent çu",
    "plaire: plais plaît plu",
    "naître: nais naît né",
    "connaître: connais connaît connu",
    "craindre: crains craint craignons craignent",
    "eindre: eins eint eignons eignent",
    "battre: bats bat battons battent battu",
    "sentir: sens sent sentons senti",
    "sortir: sors sort sortons sorti",
    "partir: pars part partons parti",
    "servir: sers sert servons servi",
    "dormir: dors dort dormons dormi",
    "agir: agis agit agissons agissent agi",
    "offrir: offre offres offrons offert",
    "ouvrir: ouvre ouvres ouvrons ouvert",
    "venir: viens vient venons venez viennent venu viendr",
    "tenir: tiens tient tenons tiennent tenu tiendr",
    "prendre: prends prend prenons prenez prennent pris",
    "pouvoir: peux peut pouvons pouvez peuvent pu pourr",
    "vouloir: veux veut voulons voulez veulent voulu voudr",
    "devoir: dois doit devons devez doivent dû devr",
    "boire: bois boit buvons boivent bu",
    "croire: crois croit croyons croient cru",
    "vivre: vis vit vivons vivent vécu",
    "courir: cours court courons couru",
    "mourir: meurs meurt mourons meurent mort",
    "suivre: suis suit suivons suivent suivi",
    "résoudre: résous résout résolvons résolu",
    "mouvoir: meus meut mouvons meuvent mu",
    "faux: fausse fausses",
    "doux: douce douces",
    "eux: euse euses",
    "essayer: essaie essaies essaye essay",
    "ayer: aie aies ay",
    "oyer: oie oies oy",
    /* Deutsch */
    "gehen: geht ging gegangen",
    "kommen: kommt kam gekommen",
    "nehmen: nimmt nahm genommen",
    "geben: gibt gab gegeben",
    "sehen: sieht sah gesehen",
    "schließen: schließt schloss geschlossen",
    "finden: findet fand gefunden",
    "sprechen: spricht sprach gesprochen",
    "treffen: trifft traf getroffen",
    "halten: hält hielt gehalten",
    "lassen: lässt ließ gelassen",
    "tun: tut tat getan",
    "sein: ist sind war waren gewesen",
    "haben: hat hatte gehabt",
    "werden: wird wurde geworden",
    "ziehen: zieht zog gezogen",
    "sinken: sinkt sank gesunken",
    "trinken: trinkt trank getrunken",
    "kennen: kennt kannte gekannt kannt",
    "bringen: bringt brachte gebracht",
    "denken: denkt dachte gedacht",
    "schreiben: schreibt schrieb geschrieben",
    "bleiben: bleibt blieb geblieben",
    "fliehen: flieht floh geflohen",
    "helfen: hilft half geholfen",
    "werfen: wirft warf geworfen",
    "fahren: fährt fuhr gefahren",
    "tragen: trägt trug getragen",
    "fallen: fällt fiel gefallen",
    /* Englisch */
    "sweep: swept",
    "lose: lost losing",
    "pay: paid",
    "have: has had having",
    "send: sent",
    "spend: spent",
    "lend: lent",
    "build: built",
    "cling: clung",
    "strive: strove striven",
    "draw: drew drawn",
    "drive: drove driven",
    "rise: rose risen",
    "arise: arose arisen",
    "begin: began begun",
    "swim: swam swum",
    "sing: sang sung",
    "ring: rang rung",
    "drink: drank drunk",
    "give: gave given",
    "forgive: forgave forgiven",
    "forget: forgot forgotten",
    "get: got gotten",
    "hold: held",
    "tell: told",
    "sell: sold",
    "stand: stood",
    "understand: understood",
    "teach: taught",
    "seek: sought",
    "fight: fought",
    "think: thought",
    "bring: brought",
    "buy: bought",
    "catch: caught",
    "fly: flew flown flies",
    "grow: grew grown",
    "know: knew known",
    "throw: threw thrown",
    "show: showed shown",
    "wear: wore worn",
    "tear: tore torn",
    "bear: bore borne born",
    "swear: swore sworn",
    "steal: stole stolen",
    "speak: spoke spoken",
    "break: broke broken",
    "choose: chose chosen",
    "freeze: froze frozen",
    "wake: woke woken",
    "hide: hid hidden",
    "bite: bit bitten",
    "ride: rode ridden",
    "write: wrote written",
    "fall: fell fallen",
    "feel: felt",
    "keep: kept",
    "sleep: slept",
    "leave: left",
    "mean: meant",
    "meet: met",
    "lead: led",
    "feed: fed",
    "bleed: bled",
    "flee: fled",
    "shoot: shot",
    "light: lit",
    "sit: sat",
    "win: won",
    "dig: dug",
    "stick: stuck",
    "strike: struck",
    "hang: hung",
    "shine: shone",
    "find: found",
    "bind: bound",
    "wind: wound",
    "lie: lay lain lying",
    "lay: laid",
    "say: said",
    "make: made",
    "go: went gone goes",
    "do: did done does",
    "see: saw seen",
    "eat: ate eaten",
    "come: came",
    "become: became",
    "run: ran",
    "take: took taken",
    "shake: shook shaken",
    "undertake: undertook undertaken",
    "overcome: overcame",
    "withdraw: withdrew withdrawn",
    "seek: sought"
  ].forEach(line => {
    const [base, forms] = line.split(":");
    IRREGULAR[fold(base.trim())] = forms.trim().split(/\s+/).map(fold);
  });

  const SEPARABLE = [
    "zurück", "zusammen", "voran", "vorbei", "weiter", "heraus", "herein", "hinaus",
    "statt", "teil", "fest", "frei", "fort", "los", "nach", "vor", "weg", "mit",
    "auf", "aus", "ein", "her", "hin", "ab", "an", "bei", "zu", "dar", "durch", "um"
  ];

  /* Grundform ohne typische Endung: „disparaître“ → „dispar“, „finden“ → „find“ */
  function stemOf(base) {
    for (const ending of ["aître", "oître", "aitre", "ndre", "oir", "ire", "re", "er", "ir", "en", "ern", "eln", "el", "e"]) {
      const folded = fold(ending);
      if (base.endsWith(folded) && base.length - folded.length >= 3) {
        return base.slice(0, -folded.length);
      }
    }

    return base;
  }

  function commonPrefix(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  }

  /* Passt das Satzwort (gefaltet) zur Grundform (gefaltet)? */
  function tokenMatches(token, base) {
    if (!token || !base) return false;
    if (token === base) return true;
    if (base.length >= 3 && token.startsWith(base) && token.length - base.length <= 4) return true;

    for (const [key, forms] of Object.entries(IRREGULAR)) {
      if (!base.endsWith(key)) continue;
      const prefix = base.slice(0, base.length - key.length);
      if (forms.some(form => {
        const full = prefix + form;
        return token === full || (full.length >= 3 && token.startsWith(full) && token.length - full.length <= 2);
      })) return true;
    }

    const stem = stemOf(base);
    if (token.length >= 3 && commonPrefix(token, stem) >= Math.min(5, stem.length)) return true;

    /* deutsches Partizip mit „ge“ und Infinitiv mit „zu“:
       „angekommen“, „gekämpft“, „anzupassen“ */
    for (const prefix of ["", ...SEPARABLE]) {
      if (!base.startsWith(prefix)) continue;

      for (const infix of ["ge", "zu"]) {
        if (!token.startsWith(prefix + infix)) continue;
        const rest = prefix + token.slice(prefix.length + infix.length);
        if (rest !== token && (rest === base || commonPrefix(rest, stem) >= Math.min(5, stem.length))) return true;
      }
    }

    return false;
  }

  function sentenceTokens(text) {
    const folded = fold(text);
    const tokens = [];
    const pattern = /[\p{L}\p{N}-]+/gu;
    let match;

    while ((match = pattern.exec(folded))) {
      tokens.push({ start: match.index, end: match.index + match[0].length, word: match[0].replace(/-+$/, "") });
    }

    return tokens;
  }

  function contentWords(variant) {
    return (fold(variant).match(/[\p{L}\p{N}-]+/gu) || [])
      .map(word => word.replace(/^-+|-+$/g, ""))
      .filter(word => word.length >= 2 && !STOPWORDS.has(word));
  }

  function findHighlight(sentence, variants) {
    const text = String(sentence || "");
    const lower = text.toLowerCase();
    const sorted = [...new Set(variants || [])]
      .map(String)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    /* 1. wörtlich */
    for (const variant of sorted) {
      const index = lower.indexOf(variant.toLowerCase());
      if (variant.length >= 3 && index >= 0) {
        return text.slice(index, index + variant.length);
      }
    }

    const tokens = sentenceTokens(text);
    const span = (from, to) => text.slice(tokens[from].start, tokens[to].end);

    /* 2. alle Inhaltswörter in Reihenfolge, höchstens 8 Wörter Abstand */
    for (const variant of sorted) {
      const words = contentWords(variant);
      if (words.length < 2) continue;

      for (let first = 0; first < tokens.length; first++) {
        if (!tokenMatches(tokens[first].word, words[0])) continue;

        let position = first;
        let ok = true;

        for (const word of words.slice(1)) {
          let next = position + 1;
          while (next < tokens.length && next - position <= 4 && !tokenMatches(tokens[next].word, word)) next++;
          if (next >= tokens.length || next - position > 4) { ok = false; break; }
          position = next;
        }

        if (ok && position - first <= 8) return span(first, position);
      }
    }

    /* 3. und 4. einzelne Inhaltswörter, das längste zuerst */
    const words = [...new Set(sorted.flatMap(contentWords))]
      .sort((a, b) => b.length - a.length);

    for (const word of words) {
      /* trennbares Verb: „stattfinden“ → „findet … statt“ */
      const prefix = SEPARABLE.map(fold).find(item => word.startsWith(item) && word.length - item.length >= 4);

      if (prefix) {
        const rest = word.slice(prefix.length);

        for (let i = 0; i < tokens.length; i++) {
          if (!tokenMatches(tokens[i].word, rest)) continue;
          for (let j = i + 1; j < tokens.length && j - i <= 8; j++) {
            if (tokens[j].word === prefix) return span(i, j);
          }
        }
      }

      for (let i = 0; i < tokens.length; i++) {
        if (tokenMatches(tokens[i].word, word)) return span(i, i);
      }
    }

    return "";
  }

  function makeWord(unitKey, section, sectionIndex, entry, wordIndex) {
    const [word, translation] = entry;

    return {
      id: `school-fr-${unitKey}-${sectionIndex}-${wordIndex}`,
      word,
      translation,
      language: "fr",
      school: true,
      unitKey,
      sectionIndex,
      section: section.title,
      acceptedAnswers: frenchVariants(word),
      acceptedTranslations: germanVariants(translation)
    };
  }

  function getUnitWords(unitKey, sectionKey) {
    const unit = units[unitKey];
    if (!unit) return [];

    const words = [];

    unit.sections.forEach((section, sectionIndex) => {
      if (sectionKey !== "all" && section.key !== sectionKey) return;

      section.words.forEach((entry, wordIndex) => {
        words.push(makeWord(unitKey, section, sectionIndex, entry, wordIndex));
      });
    });

    return words;
  }

  function getAllWords() {
    return Object.keys(units).flatMap(key => getUnitWords(key, "all"));
  }

  function startUnit(unitKey, sectionKey) {
    const words = getUnitWords(unitKey, sectionKey || "all");

    if (!words.length) {
      alert("In diesem Bereich gibt es noch keine Vokabeln.");
      return;
    }

    startSession(shuffle(words), true, "fr");
  }

  /* Auswahlfelder aus den Daten füllen */
  function fillSections() {
    const unitSelect = document.getElementById("zunoFrenchUnit");
    const sectionSelect = document.getElementById("zunoFrenchAtelier");
    if (!unitSelect || !sectionSelect) return;

    const unit = units[unitSelect.value];
    sectionSelect.innerHTML = "";
    sectionSelect.appendChild(new Option("Alle Bereiche", "all"));

    (unit ? unit.sections : []).forEach(section => {
      sectionSelect.appendChild(
        new Option(`${section.title} (${section.words.length})`, section.key)
      );
    });
  }

  function fillUnits() {
    const unitSelect = document.getElementById("zunoFrenchUnit");
    if (!unitSelect || !Object.keys(units).length) return;

    unitSelect.innerHTML = "";

    Object.entries(units).forEach(([key, unit]) => {
      unitSelect.appendChild(new Option(unit.title, key));
    });

    unitSelect.addEventListener("change", fillSections);
    fillSections();
  }

  window.ZUNOFrench = {
    units,
    startUnit,
    getUnitWords,
    getAllWords,
    frenchVariants,
    germanVariants,
    findHighlight
  };

  if (typeof document !== "undefined" && document.getElementById) {
    fillUnits();

    /* Das Dashboard wurde schon vor diesem Skript gezeichnet */
    if (typeof updateDashboard === "function") updateDashboard();
  }
})();
