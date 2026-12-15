/* =========================================
   ZUNO ACTIONS
   Buttons im HTML tragen data-call="funktion" und optional
   data-arg="wert" statt onclick="…". So braucht die Seite kein
   Inline-JavaScript, und die Content Security Policy in
   index.html kann es komplett verbieten.

   Neue Button-Funktion? -> hier in ALLOWED eintragen.
========================================= */

(() => {
  "use strict";

  const ALLOWED = new Set([
    "leaveExercise",
    "nextQuestion",
    "openZunoNeural",
    "showArcadePage",
    "showDashboard",
    "showStats",
    "showXPPage",
    "speakCurrentWord",
    "startFrenchUnit",
    "startGeneral",
    "startUnit",
    "zunoChooseLanguage",
    "zunoNavigate",
    "zunoResetTestStreak",
    "zunoStartGeneral",
    "zunoStartUnits",
    "zunoTestStreak"
  ]);

  document.addEventListener("click", event => {
    const element = event.target.closest("[data-call]");
    if (!element) return;

    const name = element.dataset.call;
    const action = window[name];

    if (!ALLOWED.has(name) || typeof action !== "function") {
      console.warn("ZUNO: Unbekannte Aktion:", name);
      return;
    }

    if ("arg" in element.dataset) {
      action(element.dataset.arg);
    } else {
      action();
    }
  });
})();
