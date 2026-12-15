/* =========================================
   ZUNO NAVIGATION
   Seitenleiste, Sprachauswahl, XP-Seite, Arcade-Einstieg, Admin.
========================================= */

(() => {
  "use strict";

  /* Der Admin-Bereich ist nur über die Adresse erreichbar:
     https://kiu10.github.io/ZUNO/?admin
     Das ist kein Schutz (auf einer öffentlichen Seite kann nichts
     geheim bleiben), sondern hält ihn nur aus der normalen
     Navigation heraus. Er ändert nur Daten im eigenen Browser. */
  const ADMIN_MODE = new URLSearchParams(window.location.search).has("admin");
  const STREAK_SNAPSHOT_KEY = "zuno_admin_streak_snapshot_v1";

  let selectedLanguage = "en";

  function refreshXPDisplays() {
    const xp = Number(state.xp) || 0;

    const balance = document.getElementById("zunoXPBalance");
    if (balance) balance.textContent = xp;

    const streak = Number(state.streak) || 0;
    const streakElement = document.getElementById("zunoXPStreak");

    if (streakElement) streakElement.textContent = streak;
  }

  function updateStreakStatus() {
    const status = document.getElementById("zunoStreakTestStatus");
    if (!status) return;

    status.textContent = "Aktueller Streak: " + state.streak + " Tage";
  }

  window.zunoTestStreak = function() {
    let snapshot = localStorage.getItem(STREAK_SNAPSHOT_KEY);

    if (snapshot === null) {
      snapshot = String(Number(state.streak) || 0);
      localStorage.setItem(STREAK_SNAPSHOT_KEY, snapshot);
    }

    state.streak = (Number(state.streak) || 0) + 1;
    saveState();
    refreshXPDisplays();
    updateStreakStatus();
  };

  window.zunoResetTestStreak = function() {
    const snapshot = localStorage.getItem(STREAK_SNAPSHOT_KEY);

    if (snapshot === null) {
      alert("Es gibt keinen gespeicherten Test-Streak.");
      return;
    }

    state.streak = Math.max(0, Number(snapshot) || 0);
    saveState();
    localStorage.removeItem(STREAK_SNAPSHOT_KEY);

    refreshXPDisplays();
    updateStreakStatus();

    alert("Dein ursprünglicher Streak wurde wiederhergestellt.");
  };

  function setActiveNavigation(destination) {
    document.querySelectorAll("[data-zuno-nav]").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.zunoNav === destination
      );
    });
  }

  window.zunoNavigate = function(destination) {
    setActiveNavigation(destination);

    switch (destination) {
      case "menu":
        showDashboard();
        break;

      case "learning":
        showOnly("learningPage");
        break;

      case "stats":
        showStats();
        break;

      case "arcade":
        showArcadePage();
        break;

      case "admin":
        showAdminPage();
        break;

      case "french":
        showOnly("frenchLearningPage");
        break;
    }
  };

  window.openZunoNeural = function() {
    window.location.href = "zuno-neural.html";
  };

  window.zunoChooseLanguage = function(language) {
    selectedLanguage = language;

    if (language === "fr") {
      showOnly("frenchLearningPage");
    } else {
      showOnly("englishLearningPage");
    }
  };

  window.zunoStartGeneral = function(language) {
    selectedLanguage = language;

    const languageSelect = document.getElementById("generalLanguage");

    if (languageSelect) {
      languageSelect.value = language;
    }

    state.sessionLanguage = language;
    showGeneralSettings();
  };

  window.zunoStartUnits = function(language) {
    selectedLanguage = language;

    if (language === "fr") {
      showOnly("frenchUnitSettings");
      return;
    }

    showUnitSettings();
  };

  window.startFrenchUnit = function() {
    const unit = document.getElementById("zunoFrenchUnit").value;
    const atelier = document.getElementById("zunoFrenchAtelier").value;

    if (window.ZUNOFrench && typeof window.ZUNOFrench.startUnit === "function") {
      window.ZUNOFrench.startUnit(unit, atelier);
      return;
    }

    alert("Die französischen Vokabeln werden im nächsten Schritt eingebunden.");
  };

  /* showXPPage, showArcadePage: siehe js/progress.js */

  window.showAdminPage = function() {
    if (!ADMIN_MODE) return;

    showOnly("adminPage");
    updateStreakStatus();

    if (
      window.ZUNOAI &&
      typeof window.ZUNOAI.updateSuggestionPanel === "function"
    ) {
      window.ZUNOAI.updateSuggestionPanel();
    }
  };

  /* EINSTELLUNGEN: Sprache vorwählen, Französisch hat eigene Unités */
  function showGeneralSettings() {
    const languageSelect = document.getElementById("generalLanguage");

    if (languageSelect) {
      languageSelect.value = selectedLanguage;
    }

    showOnly("settings");
  }

  function showUnitSettings() {
    showOnly(selectedLanguage === "fr" ? "frenchUnitSettings" : "unitSettings");
  }

  /* VERSION (js/version.js, beim Veröffentlichen erzeugt) */
  function showVersion() {
    const footer = document.getElementById("zunoVersion");
    const version = window.ZUNO_VERSION;
    if (!footer || !version) return;

    footer.textContent = version.number === "dev"
      ? "ZUNO · Entwicklungsversion"
      : ["ZUNO · Version " + version.number, version.date, version.commit]
          .filter(Boolean)
          .join(" · ");
  }

  showVersion();

  document.addEventListener("DOMContentLoaded", refreshXPDisplays);

  if (ADMIN_MODE) {
    document.addEventListener("DOMContentLoaded", () => {
      const button = document.querySelector('[data-zuno-nav="admin"]');
      if (button) button.hidden = false;

      zunoNavigate("admin");
    });
  }
  window.addEventListener("load", refreshXPDisplays);
})();
