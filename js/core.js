/* =========================================
   ZUNO CORE
   Grundgerüst der App: Zustand, Fortschritt (localStorage),
   Lektionen, Abfrage, Antwortprüfung, Statistiken.
   Die Lerninhalte kommen aus data/*.js.

   Erweiterungen hängen sich nicht mehr durch Überschreiben ein,
   sondern werden hier direkt aufgerufen, wenn sie geladen sind:
   - window.ZUNOAI (js/zuno-ai.js): kuratierte Antwortprüfung,
     Tippfehlerhinweis, optionale lokale semantische Prüfung
   - window.ZUNOProgress (js/progress.js): XP-Anzeige, Streak,
     Animationen
========================================= */

const languageDatabases = {
  en: window.ZUNO_DATA.en.general,
  fr: window.ZUNO_DATA.fr.general
};

const unitVocabulary = window.ZUNO_DATA.en.units;

/* Grundbestand plus kuratierte Sätze (die gewinnen bei gleichem Wort) */
const exampleSentences = Object.assign(
  {},
  window.ZUNO_DATA.en.examples,
  window.ZUNO_DATA.en.curatedExamples
);

/* Weitere gültige englische Antworten (Abfrage Deutsch → Englisch) */
const answerAlternatives = window.ZUNO_DATA.en.answerAlternatives;

/* getExample, highlightWord: siehe js/zuno-examples.js */

const state = {
  xp: Number(localStorage.getItem('zuno_xp') || 0),
  streak: Number(localStorage.getItem('zuno_streak') || 0),
  learned: safeJsonParse(localStorage.getItem('zuno_learned'), []),
  stats: safeJsonParse(localStorage.getItem('zuno_stats'), {}),
  session: [],
  index: 0,
  correct: 0,
  wrong: 0,
  isSchool: false,
  sessionLanguage: 'en',
  currentMode: 'input',
  answered: false,
  sessionFinished: false
};

function safeJsonParse(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch (error) {
    return fallback;
  }
}

function saveState() {
  localStorage.setItem('zuno_xp', String(state.xp));
  localStorage.setItem('zuno_streak', String(state.streak));
  localStorage.setItem('zuno_learned', JSON.stringify(state.learned));
  localStorage.setItem('zuno_stats', JSON.stringify(state.stats));
}

function showOnly(id) {
  ['dashboard', 'settings', 'unitSettings', 'exercise', 'result', 'statsPage', 'xpPage', 'arcadePage', 'learningPage', 'englishLearningPage', 'frenchLearningPage', 'frenchUnitSettings', 'adminPage'].forEach((key) => {
    document.getElementById(key).classList.toggle('hidden', key !== id);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showDashboard() { showOnly('dashboard'); updateDashboard(); }
/* showGeneralSettings, showUnitSettings: siehe js/navigation.js */
function showStats() { renderStats(); showOnly('statsPage'); }

function parseGeneralDatabase(lang) {
  return (languageDatabases[lang] || '').trim().split('\n').filter(Boolean).map((line, index) => {
    const [word, translation, level] = line.split('|');
    return {
      id: `general-${lang}-${index}`,
      word,
      translation,
      level,
      language: lang,
      school: false
    };
  });
}

function getAllSchoolWords() {
  const words = [];
  Object.entries(unitVocabulary).forEach(([unitKey, unit]) => {
    unit.sections.forEach((section, sectionIndex) => {
      section.words.forEach(([word, translation], wordIndex) => {
        words.push({
          id: `school-en-${unitKey}-${sectionIndex}-${wordIndex}`,
          word,
          translation,
          language: 'en',
          school: true,
          unitKey,
          sectionIndex
        });
      });
    });
  });
  /* Französische Unités (js/french-units.js) zählen beim Fortschritt mit */
  if (window.ZUNOFrench) words.push(...window.ZUNOFrench.getAllWords());
  return words;
}

function getUnitWords(unitKey, choice) {
  const unit = unitVocabulary[unitKey];
  const result = [];
  unit.sections.forEach((section, sectionIndex) => {
    if (choice === 'all' || Number(choice) === sectionIndex) {
      section.words.forEach(([word, translation], wordIndex) => {
        result.push({
          id: `school-en-${unitKey}-${sectionIndex}-${wordIndex}`,
          word,
          translation,
          language: 'en',
          school: true,
          section: section.title
        });
      });
    }
  });
  return result;
}

function updateDashboard() {
  document.getElementById('headerXP').textContent = state.xp;
  document.getElementById('headerStreak').textContent = state.streak;
  const all = getAllSchoolWords();
  const learned = all.filter((word) => state.learned.includes(word.id)).length;
  document.getElementById('learnedCount').textContent = `${learned} / ${all.length} Wörter`;
  document.getElementById('dashboardProgress').style.width = `${all.length ? (learned / all.length * 100) : 0}%`;
  const hour = new Date().getHours();
  const greeting = document.getElementById('greeting');
  if (hour < 12) greeting.textContent = 'Guten Morgen!';
  else if (hour < 18) greeting.textContent = 'Schön, dass du da bist!';
  else greeting.textContent = 'Guten Abend!';
  if (hour >= 22 || hour < 6) document.getElementById('dashboardMascot').src = 'assets/mascot/sleep.png';
  else document.getElementById('dashboardMascot').src = 'assets/mascot/welcome.png';
  if (window.ZUNOProgress) window.ZUNOProgress.onDashboardUpdate();
}

function refreshUnitSections() {
  const key = document.getElementById('unitSelect').value;
  const select = document.getElementById('unitSection');
  select.innerHTML = '<option value="all">Alle Abschnitte</option>';
  unitVocabulary[key].sections.forEach((section, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = section.title;
    select.appendChild(option);
  });
}

/* Auswahlliste der englischen Units aus den Daten aufbauen */
function fillUnitSelect() {
  const select = document.getElementById('unitSelect');
  select.innerHTML = '';
  Object.entries(unitVocabulary).forEach(([key, unit]) => {
    select.add(new Option(unit.title, key));
  });
}

fillUnitSelect();
document.getElementById('unitSelect').addEventListener('change', refreshUnitSections);
refreshUnitSections();

function startGeneral() {
  const lang = document.getElementById('generalLanguage').value;
  const level = document.getElementById('generalLevel').value;
  const words = parseGeneralDatabase(lang).filter((word) => word.level === level);
  if (!words.length) {
    alert('Für dieses Niveau sind gerade keine Wörter vorhanden.');
    return;
  }
  startSession(shuffle(words), false, lang);
}

function startUnit() {
  const key = document.getElementById('unitSelect').value;
  const section = document.getElementById('unitSection').value;
  const words = getUnitWords(key, section);
  if (!words.length) {
    alert('In diesem Abschnitt gibt es noch keine Vokabeln.');
    return;
  }
  startSession(shuffle(words), true, 'en');
}

function shuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startSession(words, isSchool, lang) {
  state.session = words;
  state.index = 0;
  state.correct = 0;
  state.wrong = 0;
  state.isSchool = isSchool;
  state.sessionLanguage = lang;
  state.answered = false;
  state.sessionFinished = false;
  state._zunoStreakRecorded = false;
  showOnly('exercise');
  renderQuestion();
}

function getModes() {
  return ['input', 'choice', 'reverse'];
}

function renderQuestion() {
  const word = state.session[state.index];

  if (!word) {
    return finishSession();
  }

  state.answered = false;

  document.getElementById('questionCounter').textContent =
    (state.index + 1) + ' / ' + state.session.length;

  document.getElementById('lessonProgress').style.width =
    (state.index / state.session.length * 100) + '%';

  document.getElementById('feedbackArea').innerHTML = '';
  document.getElementById('nextButton').classList.add('hidden');

  const mode = getModes()[state.index % 3];
  state.currentMode = mode;

  const target = document.getElementById('targetWord');
  const example = document.getElementById('exampleSentence');
  const mascot = document.getElementById('exerciseMascot');

  /* Bild nur einmal setzen: ein schneller Wechsel bricht den ersten Download ab */
  mascot.src = mode === 'input' ? 'assets/mascot/study.png' : 'assets/mascot/think.png';

  if (mode === 'reverse') {
    const language = word.language === 'fr'
      ? 'Französisch'
      : 'Englisch';

    document.getElementById('modeLabel').textContent =
      'Wie heißt das auf ' + language + '?';

    target.textContent = word.translation;

    const germanExample = getGermanExample(word);

    if (germanExample) {
      example.innerHTML = zunoHighlightExample(
        germanExample.text,
        germanExample.highlight
      );

      example.classList.remove('hidden');
    } else {
      example.textContent = '';
      example.classList.add('hidden');
    }

  } else {
    document.getElementById('modeLabel').textContent =
      mode === 'choice'
        ? 'Wähle die richtige Übersetzung'
        : 'Übersetze das Wort';

    target.textContent = word.word;

    /* Wortobjekt übergeben: Wörter, die es auf Englisch und
       Französisch gibt („direction“), bekommen den Satz der richtigen Sprache */
    const sentence = getExample(word);

    if (sentence) {
      example.innerHTML = highlightWord(
        sentence,
        word.word
      );

      example.classList.remove('hidden');
    } else {
      example.textContent = '';
      example.classList.add('hidden');
    }
  }

  renderAnswerArea(word);
  addDontKnowButton(word);
}

/* „Weiß ich nicht“: zählt als falsch, das Wort kommt gleich noch einmal */
function addDontKnowButton(word) {
  const answerArea = document.getElementById('answerArea');

  if (!answerArea || state.answered) return;
  if (answerArea.querySelector('#zunoDontKnow')) return;

  const button = document.createElement('button');

  button.id = 'zunoDontKnow';
  button.type = 'button';
  button.textContent = 'Weiß ich nicht';
  button.className = 'secondary-btn';

  button.style.cssText = [
    'display:block',
    'width:100%',
    'margin-top:10px',
    'padding:12px 16px',
    'border:1px solid #e5e2f2',
    'border-radius:12px',
    'background:#f7f6fc',
    'color:#6252bd',
    'font:inherit',
    'font-weight:600',
    'cursor:pointer'
  ].join(';');

  button.addEventListener('click', function() {
    if (state.answered) return;

    const currentWord = state.session[state.index];

    // Das Wort wird für eine spätere Wiederholung vorgemerkt.
    state.session.splice(state.index + 1, 0, currentWord);

    checkAnswer('', currentWord);
  });

  answerArea.appendChild(button);
}

function renderAnswerArea(word) {
  const area = document.getElementById('answerArea');
  area.innerHTML = '';
  if (state.currentMode === 'choice') {
    const options = makeOptions(word);
    const wrapper = document.createElement('div');
    wrapper.className = 'answer-options';
    options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'option';
      const letter = document.createElement('span');
      letter.className = 'option-letter';
      letter.textContent = ['A', 'B', 'C', 'D'][index];
      const label = document.createElement('span');
      label.textContent = option;
      button.appendChild(letter);
      button.appendChild(label);
      button.onclick = () => checkAnswer(option, word);
      wrapper.appendChild(button);
    });
    area.appendChild(wrapper);
  } else {
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'answerInput';
    input.placeholder = state.currentMode === 'reverse'
      ? (word.language === 'fr' ? 'Französisches Wort eingeben …' : 'Englisches Wort eingeben …')
      : 'Deutsche Übersetzung eingeben …';
    input.autocomplete = 'off';
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      /* Bei falscher Antwort bekommt „Weiter“ den Fokus. Ohne
         preventDefault würde derselbe Enter-Druck ihn gleich auslösen
         und die Lösung überspringen. Ein zweites Enter geht weiter. */
      event.preventDefault();
      submitTypedAnswer();
    });
    area.appendChild(input);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'primary-btn';
    button.style.marginTop = '12px';
    button.textContent = 'Antwort prüfen';
    button.onclick = submitTypedAnswer;
    area.appendChild(button);
    input.focus();
  }
}

const trickyGroups = [
  ['immigrant', 'emigrant', 'migration', 'immigration'],
  ['to immigrate', 'to emigrate', 'to migrate', 'to settle'],
  ['to achieve', 'to succeed', 'to manage', 'to improve'],
  ['to prevent', 'to protect', 'to avoid', 'to beware'],
  ['to communicate', 'to pronounce', 'to translate', 'to understand'],
  ['responsibility', 'responsible', 'to be responsible for', 'to take responsibility'],
  ['ancestor', 'generation', 'community', 'background'],
  ['to overhear', 'to hear', 'to listen', 'to notice'],
  ['to apply for', 'to apply (to)', 'application', 'to settle'],
  ['to glow', 'to shine', 'to sting', 'to sweep'],
  ['chart', 'graph', 'overview', 'handout'],
  ['tradition', 'traditional', 'culture', 'custom'],
  ['to resent sb/sth', 'to respect', 'to assist', 'to distract']
];

/* Antwortoptionen: verwechselbare Wörter zuerst, dann zufällige */
function makeOptions(correctWord) {
  const correct = correctWord.translation;
  const correctNormalized = normalize(correct);

  const candidates = [];

  {
    trickyGroups.forEach(group => {
      if (group.some(name =>
        name.toLowerCase() === correctWord.word.toLowerCase()
      )) {
        group.forEach(name => {
          const match = state.session.find(item =>
            item !== correctWord &&
            item.word.toLowerCase() === name.toLowerCase()
          );

          if (match) {
            candidates.push(match.translation);
          }
        });
      }
    });
  }

  const pool = state.session
    .filter(item => item !== correctWord)
    .map(item => item.translation);

  const all = [...candidates, ...shuffle(pool)];
  const unique = [];
  const seen = new Set([correctNormalized]);

  all.forEach(option => {
    const normalized = normalize(option);

    if (!normalized || seen.has(normalized)) return;

    seen.add(normalized);
    unique.push(option);
  });

  return shuffle([
    ...unique.slice(0, 3),
    correct
  ]);
}

function submitTypedAnswer() {
  const input = document.getElementById('answerInput');
  if (!input) return;
  const value = input.value.trim();
  if (!value) return;
  checkAnswer(value, state.session[state.index]);
}

function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\bsth\b\.?/g, 'something')
    .replace(/\bsb\b\.?/g, 'somebody')
    .replace(/\betw\b\.?/g, 'etwas')
    .replace(/\bjmdm\b\.?/g, 'jemandem')
    .replace(/\bjmdn\b\.?/g, 'jemanden')
    .replace(/[.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
}

/* Kleine Tippfehler zählen als richtig */
function editDistance(a, b) {
  const matrix = Array.from(
    {length: b.length + 1},
    () => []
  );

  for (let i = 0; i <= a.length; i++) {
    matrix[0][i] = i;
  }

  for (let j = 0; j <= b.length; j++) {
    matrix[j][0] = j;
  }

  for (let j = 1; j <= b.length; j++) {
    for (let i = 1; i <= a.length; i++) {
      matrix[j][i] = Math.min(
        matrix[j][i - 1] + 1,
        matrix[j - 1][i] + 1,
        matrix[j - 1][i - 1] +
          (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }

  return matrix[b.length][a.length];
}

function closeEnough(submitted, expected) {
  if (!submitted || !expected) return false;
  if (submitted === expected) return true;

  const maxDistance = expected.length >= 8 ? 2 : 1;

  return editDistance(submitted, expected) <= maxDistance;
}

function answerMatches(answer, word) {
  if (!word) return false;

  const aiResult = window.ZUNOAI
    ? window.ZUNOAI.matches(answer, word, state.currentMode)
    : null;

  if (aiResult !== null) return aiResult;

  const expected = state.currentMode === 'reverse'
    ? word.word
    : word.translation;

  const submitted = normalize(answer);

  if (!submitted) return false;

  const accepted = String(expected)
    .split(';')
    .map(normalize)
    .filter(Boolean);

  // Multiple Choice:
  // Die komplette angezeigte Übersetzung ODER eine einzelne
  // gültige Übersetzungsvariante wird akzeptiert.
  if (state.currentMode === 'choice') {
    return submitted === normalize(expected) ||
      accepted.includes(submitted);
  }

  if (accepted.some(item =>
    closeEnough(submitted, item)
  )) {
    return true;
  }

  if (state.currentMode === 'reverse') {
    const alternatives =
      answerAlternatives[String(word.word).toLowerCase()] || [];

    if (alternatives.some(item =>
      closeEnough(
        submitted,
        normalize(item)
      )
    )) {
      return true;
    }
  }

  return false;
}

function checkAnswer(answer, word) {
  if (state.answered) return;
  state.answered = true;
  const isCorrect = answerMatches(answer, word);
  const canReview = !isCorrect &&
    window.ZUNOAI &&
    typeof window.ZUNOAI.canUseSemanticReview === 'function' &&
    window.ZUNOAI.canUseSemanticReview(answer, word, state.currentMode);

  if (canReview) {
    disableAnswerControls();
    if (window.ZUNOAI.isSemanticModelReady()) {
      showSemanticReviewProgress();
      runSemanticReview(answer, word);
    } else {
      showSemanticReviewPrompt(answer, word);
    }
    return;
  }

  settleAnswer(answer, word, isCorrect);
}

function disableAnswerControls() {
  document.querySelectorAll('.option').forEach(button => {
    button.disabled = true;
  });
  document.querySelectorAll('#answerArea input, #answerArea button').forEach(element => {
    element.disabled = true;
  });
}

function showSemanticReviewPrompt(answer, word) {
  const feedback = document.getElementById('feedbackArea');
  feedback.innerHTML = '';
  const message = document.createElement('div');
  message.className = 'feedback bad';
  message.textContent =
    'Diese Antwort passt nicht zu den gespeicherten Lösungen. Eine optionale lokale KI-Prüfung kann sie semantisch bewerten.';
  feedback.appendChild(message);

  const actions = document.createElement('div');
  actions.className = 'zuno-semantic-actions';
  const reviewButton = document.createElement('button');
  reviewButton.type = 'button';
  reviewButton.className = 'secondary-btn';
  reviewButton.textContent = 'Mit lokaler KI prüfen';
  reviewButton.addEventListener('click', () => {
    reviewButton.disabled = true;
    skipButton.disabled = true;
    showSemanticReviewProgress();
    runSemanticReview(answer, word);
  });

  const skipButton = document.createElement('button');
  skipButton.type = 'button';
  skipButton.className = 'secondary-btn';
  skipButton.textContent = 'Ohne KI fortfahren';
  skipButton.addEventListener('click', () => {
    settleAnswer(answer, word, false);
  });

  actions.append(reviewButton, skipButton);
  feedback.appendChild(actions);
}

function showSemanticReviewProgress() {
  const feedback = document.getElementById('feedbackArea');
  feedback.innerHTML = '';
  const message = document.createElement('div');
  message.className = 'feedback';
  message.setAttribute('role', 'status');
  message.setAttribute('aria-live', 'polite');
  message.textContent = 'Lokale Modellprüfung wird vorbereitet …';
  feedback.appendChild(message);

  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'secondary-btn';
  cancelButton.textContent = 'Prüfung abbrechen';
  cancelButton.addEventListener('click', () => {
    if (window.ZUNOAI) window.ZUNOAI.cancelSemanticReview();
  });
  feedback.appendChild(cancelButton);
  return message;
}

function showSemanticReviewFailure(answer, word, error) {
  const feedback = document.getElementById('feedbackArea');
  feedback.innerHTML = '';

  const message = document.createElement('div');
  message.className = 'feedback bad';
  message.textContent =
    'Die lokale KI konnte die Antwort nicht prüfen. Deine Antwort wird noch nicht gewertet.';
  feedback.appendChild(message);

  const diagnostic = error && error.diagnostic ? error.diagnostic : {};
  const stage = String(diagnostic.stage || error && error.stage || 'unbekannt').slice(0, 40);
  const backend = String(diagnostic.backend || error && error.backend || '').slice(0, 20);
  const detail = document.createElement('p');
  detail.className = 'small';
  detail.textContent = [
    `Phase: ${stage}`,
    backend ? `Ausführung: ${backend}` : '',
    diagnostic.message ? `Fehler: ${String(diagnostic.message).slice(0, 300)}` : ''
  ].filter(Boolean).join(' · ');
  feedback.appendChild(detail);

  const actions = document.createElement('div');
  actions.className = 'zuno-semantic-actions';

  if (backend.toLowerCase() === 'webgpu') {
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.className = 'secondary-btn';
    retryButton.textContent = 'WASM/CPU ausdrücklich versuchen';
    retryButton.addEventListener('click', () => {
      retryButton.disabled = true;
      fallbackButton.disabled = true;
      showSemanticReviewProgress();
      runSemanticReview(answer, word, 'wasm');
    });
    actions.appendChild(retryButton);
  }

  const fallbackButton = document.createElement('button');
  fallbackButton.type = 'button';
  fallbackButton.className = 'secondary-btn';
  fallbackButton.textContent = 'Ohne KI fortfahren';
  fallbackButton.addEventListener('click', () => {
    settleAnswer(answer, word, false, {
      status: 'incorrect',
      explanation:
        'Die lokale KI war nicht verfügbar. Es zählt die gespeicherte exakte Lösung.',
      source: 'fallback'
    });
  });
  actions.appendChild(fallbackButton);
  feedback.appendChild(actions);
}

async function runSemanticReview(answer, word, devicePreference = 'auto') {
  const message = document.querySelector('#feedbackArea [role="status"]') ||
    showSemanticReviewProgress();
  try {
    const result = await window.ZUNOAI.reviewWithLocalModel(
      answer,
      word,
      state.currentMode,
      progress => {
        if (!progress) return;
        const label = progress.message ||
          (progress.stage ? `Lokale Modellprüfung: ${progress.stage}` : "");
        const percent = Number.isFinite(progress.percent)
          ? ` (${Math.round(progress.percent)}%)`
          : "";
        if (label) message.textContent = `${label}${percent}`;
      },
      devicePreference
    );
    settleAnswer(answer, word, result.status === 'correct', result);
  } catch (error) {
    if (error && error.diagnostic) {
      console.error("ZUNO vocabulary AI initialization diagnostic", {
        name: error.diagnostic.name,
        message: error.diagnostic.message,
        stage: error.diagnostic.stage,
        backend: error.diagnostic.backend
      });
    } else if (!/abgebrochen|beendet/i.test(String(error && error.message || ""))) {
      console.error("ZUNO vocabulary AI review failed", {
        name: String(error && error.name || "Error").slice(0, 100),
        stage: String(error && error.stage || "unknown").slice(0, 40),
        backend: String(error && error.backend || "").slice(0, 20)
      });
    }
    showSemanticReviewFailure(answer, word, error);
  }
}

function settleAnswer(answer, word, isCorrect, semanticResult = null) {
  if (isCorrect) {
    state.correct += 1;
    state.xp += 10;
    if (word.school) {
      state.learned = [...new Set([...state.learned, word.id])];
    }
  } else {
    state.wrong += 1;
  }

  if (word.school) recordSchoolAnswer(word, isCorrect);
  saveState();

  document.querySelectorAll('.option').forEach((button) => {
    button.disabled = true;
    const optionText = button.querySelector('span:last-child')?.textContent || button.textContent;
    if (
      (isCorrect && normalize(optionText) === normalize(answer)) ||
      answerMatches(optionText, word)
    ) button.classList.add('correct');
    else if (normalize(optionText) === normalize(answer)) button.classList.add('wrong');
  });
  disableAnswerControls();

  const feedback = document.getElementById('feedbackArea');
  const correctAnswer = state.currentMode === 'reverse' ? word.word : word.translation;
  const feedbackText = semanticResult?.status === 'partially_correct'
    ? `◐ Teilweise passend. Richtig wäre: ${escapeHTML(correctAnswer)}`
    : isCorrect
      ? `${semanticResult ? '✓ Semantisch passend!' : '✓ Richtig!'} +10 XP`
      : `✕ Nicht ganz. Richtig wäre: ${escapeHTML(correctAnswer)}`;
  feedback.innerHTML = `<div class="feedback ${isCorrect ? 'good' : 'bad'}">${feedbackText}</div>`;
  if (semanticResult && semanticResult.explanation) {
    const explanation = document.createElement('p');
    explanation.className = 'small';
    explanation.textContent = semanticResult.explanation;
    feedback.appendChild(explanation);
  }
  document.getElementById('exerciseMascot').src = isCorrect ? 'assets/mascot/thumbs-up.png' : 'assets/mascot/think.png';
  updateDashboard();
  if (window.ZUNOAI) window.ZUNOAI.afterAnswer(answer, word, state.currentMode, isCorrect);
  if (window.ZUNOProgress) window.ZUNOProgress.onAnswer(isCorrect);

  const isLastQuestion =
    state.index === state.session.length - 1;

  if (isLastQuestion) {
    document.getElementById('nextButton').classList.add('hidden');

    window.setTimeout(() => {
      if (
        state.answered &&
        !state.sessionFinished &&
        state.index === state.session.length - 1
      ) {
        finishSession();
      }
    }, 1500);

  } else if (isCorrect) {
    document.getElementById('nextButton').classList.add('hidden');

    window.setTimeout(() => {
      if (state.answered && state.index < state.session.length - 1) {
        nextQuestion();
      }
    }, 1500);

  } else {
    document.getElementById('nextButton').classList.remove('hidden');
    document.getElementById('nextButton').focus();
  }
}

function recordSchoolAnswer(word, isCorrect) {
  const key = word.language;
  if (!state.stats[key]) state.stats[key] = { correct: 0, wrong: 0 };
  if (isCorrect) state.stats[key].correct += 1;
  else state.stats[key].wrong += 1;
}

function nextQuestion() {
  state.index += 1;
  renderQuestion();
}

function finishSession() {
  if (window.ZUNOProgress) window.ZUNOProgress.onLessonFinished();
  if (state.sessionFinished) return;
  state.sessionFinished = true;
  const total = state.correct + state.wrong;
  document.getElementById('resultTitle').textContent = state.correct === total ? 'Perfekt gemacht!' : 'Lesson geschafft!';
  document.getElementById('resultEmoji').textContent = state.correct === total ? '🏆' : (state.correct / Math.max(total, 1) >= 0.7 ? '🎉' : '💪');
  document.getElementById('resultScore').textContent = `${state.correct} / ${total} richtig`;
  document.getElementById('resultPercent').textContent = `${Math.round((state.correct / Math.max(total, 1)) * 100)} % Trefferquote`;
  document.getElementById('resultCorrect').textContent = state.correct;
  document.getElementById('resultWrong').textContent = state.wrong;
  document.getElementById('resultXP').textContent = state.correct * 10;
  document.getElementById('resultMascot').src = 'assets/mascot/celebrate.png';
  const sessions = Number(localStorage.getItem('zuno_sessions') || 0) + 1;
  localStorage.setItem('zuno_sessions', String(sessions));
  showOnly('result');
  saveState();
}

function leaveExercise() {
  if (confirm('Lesson wirklich beenden? Dein bisheriges Ergebnis wird gespeichert.')) {
    finishSession();
  }
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function gradeFromPercent(percent) {
  if (percent >= 90) return 1;
  if (percent >= 75) return 2;
  if (percent >= 60) return 3;
  if (percent >= 50) return 4;
  if (percent >= 25) return 5;
  return 6;
}

function gradeLabel(percent, total) {
  return total === 0 ? '–' : String(gradeFromPercent(percent));
}

function statCard(label, value, sub = '') {
  return `<div class="stat"><span>${label}</span><strong>${value}</strong>${sub ? `<div class="small">${sub}</div>` : ''}</div>`;
}

function renderStats() {
  const en = state.stats.en || { correct: 0, wrong: 0 };
  const fr = state.stats.fr || { correct: 0, wrong: 0 };
  const totalCorrect = en.correct + fr.correct;
  const totalWrong = en.wrong + fr.wrong;
  const total = totalCorrect + totalWrong;
  const percent = total ? Math.round(totalCorrect / total * 100) : 0;
  document.getElementById('overallGrade').textContent = gradeLabel(percent, total);
  document.getElementById('overallAccuracy').textContent = total ? `${percent}%` : '–';
  document.getElementById('overallAccuracyBar').style.width = `${percent}%`;
  document.getElementById('overallTotals').textContent = `${totalCorrect} richtige von ${total} beantworteten Schulvokabel-Fragen`;
  document.getElementById('allSchoolStats').innerHTML =
    statCard('Richtig', totalCorrect) +
    statCard('Falsch', totalWrong) +
    statCard('Beantwortet', total) +
    statCard('Trefferquote', total ? `${percent}%` : '–');
  renderLanguageStats('englishSchoolStats', en);
  renderLanguageStats('frenchSchoolStats', fr);
  const sessions = Number(localStorage.getItem('zuno_sessions') || 0);
  document.getElementById('extraStats').innerHTML =
    statCard('Gesamt-XP', state.xp) +
    statCard('Gelernte Wörter', getAllSchoolWords().filter((word) => state.learned.includes(word.id)).length) +
    statCard('Abgeschlossene Lessons', sessions);
}

function renderLanguageStats(id, data) {
  const total = data.correct + data.wrong;
  const percent = total ? Math.round(data.correct / total * 100) : 0;
  document.getElementById(id).innerHTML =
    statCard('Richtig', data.correct) +
    statCard('Falsch', data.wrong) +
    statCard('Beantwortet', total) +
    statCard('Trefferquote', total ? `${percent}%` : '–');
}

/* speakCurrentWord: siehe js/speech.js */

function updateGreeting() {
  const hour = new Date().getHours();
  const greeting = document.getElementById('greeting');
  if (hour < 12) greeting.textContent = 'Guten Morgen!';
  else if (hour < 18) greeting.textContent = 'Schön, dass du da bist!';
  else greeting.textContent = 'Guten Abend!';
  if (hour >= 22 || hour < 6) document.getElementById('dashboardMascot').src = 'assets/mascot/sleep.png';
}

updateGreeting();
updateDashboard();
renderStats();
