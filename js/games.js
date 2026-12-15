/* =========================================
   ZUNO ARCADE
   Enhanced Games Edition
========================================= */

(() => {
  "use strict";

  const GAME_COSTS = {
  snake: 50,
  reaction: 50,
  memory: 50,
  starfall: 200,
  echoes: 500
};

const REDUCED_MOTION = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
).matches;

const HIGH_SCORE_KEY = "zunoArcadeHighscores";

const games = [
  {
    id: "snake",
    title: "Snake",
    icon: "🐍",
    description: "Sammle Punkte und werde immer länger.",
    unlock: 0
  },
  {
    id: "reaction",
    title: "Reaction Rush",
    icon: "⚡",
    description: "Wie schnell kannst du reagieren?",
    unlock: 0
  },
  {
    id: "memory",
    title: "Memory",
    icon: "🧠",
    description: "Finde alle passenden Kartenpaare.",
    unlock: 0
  },
  {
    id: "starfall",
    title: "STARFALL",
    icon: "🌠",
    description: "Sammle Sterne und weiche Asteroiden aus.",
    unlock: 3
  },
  {
    id: "echoes",
    title: "ECHOES OF THE VOID",
    icon: "⚔️",
    description: "Erkunde fünf Räume und stelle dich dem Boss.",
    unlock: 5
  }
];

  let overlay = null;
  let activeCleanup = null;

  /* =========================================
     HIGHSCORES
  ========================================= */

  function getHighscores() {
    try {
      return JSON.parse(localStorage.getItem(HIGH_SCORE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function getHighscore(id) {
    return getHighscores()[id] ?? null;
  }

  function saveHighscore(id, value, lowerIsBetter = false) {
    const scores = getHighscores();
    const previous = scores[id];

    const isNewRecord =
      previous === undefined ||
      (lowerIsBetter ? value < previous : value > previous);

    if (isNewRecord) {
      scores[id] = value;

      try {
        localStorage.setItem(HIGH_SCORE_KEY, JSON.stringify(scores));
      } catch (error) {
        console.warn("ZUNO: Highscore konnte nicht gespeichert werden.", error);
      }
    }

    return isNewRecord;
  }

  function highscoreLabel(id) {
    const score = getHighscore(id);

    if (score === null) return "Noch kein Rekord";
    if (id === "reaction") return `Bestzeit: ${score} ms`;
    if (id === "memory") return `Rekord: ${score} Züge`;

    return `Rekord: ${score} Punkte`;
  }

  /* =========================================
     STYLES
     Visual styles are in games.css.
  ========================================= */

  function injectGameStyles() {
    if (document.getElementById("zunoEnhancedGameStyles")) return;

    const style = document.createElement("style");
    style.id = "zunoEnhancedGameStyles";

    style.textContent = `
      .zuno-game-overlay,
      .zuno-game-window,
      .zuno-game-stage {
        overscroll-behavior: contain;
      }

      .zuno-game-stage {
        position: relative;
        overflow: hidden;
      }

      .zuno-game-stage canvas {
        display: block;
        max-width: 100%;
        height: auto;
        margin: 0 auto;
        touch-action: none;
      }

      .zuno-snake-stage {
        touch-action: none !important;
        overscroll-behavior: none !important;
        -webkit-user-select: none;
        user-select: none;
        -webkit-touch-callout: none;
      }

      .zuno-snake-stage canvas {
        touch-action: none !important;
        -webkit-user-select: none;
        user-select: none;
      }
    `;

    document.head.appendChild(style);
  }

  /* =========================================
     HELPERS
  ========================================= */

  function getStreak() {
    return window.ZUNOProgress
      ? Number(window.ZUNOProgress.streak) || 0
      : 0;
  }

  function getXP() {
    return window.ZUNOProgress
      ? Number(window.ZUNOProgress.xp) || 0
      : 0;
  }

  function isUnlocked(game) {
    return getStreak() >= game.unlock;
  }

  function randomBetween(min, max) {
    return Math.random() * (max - min) + min;
  }

  function animateStage(className) {
    const element = stage();
    if (!element || REDUCED_MOTION) return;

    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);

    setTimeout(() => element.classList.remove(className), 600);
  }

  function showStageParticles(x, y, amount = 14) {
    const element = stage();
    if (!element || REDUCED_MOTION) return;

    const layer = document.createElement("div");
    layer.className = "zuno-stage-particles";
    element.appendChild(layer);

    const rect = element.getBoundingClientRect();

    for (let i = 0; i < amount; i++) {
      const particle = document.createElement("span");
      particle.className = "zuno-stage-particle";

      particle.style.left = `${x - rect.left}px`;
      particle.style.top = `${y - rect.top}px`;
      particle.style.setProperty(
        "--particle-x",
        `${randomBetween(-65, 65)}px`
      );
      particle.style.setProperty(
        "--particle-y",
        `${randomBetween(-65, 65)}px`
      );

      layer.appendChild(particle);
    }

    setTimeout(() => layer.remove(), 850);
  }

  /*
    Important:
    Particles are drawn on a separate transparent canvas.
    The actual game canvas is NEVER cleared by this function.
  */

  function createParticles(canvas, x, y, color, amount = 10) {
    if (REDUCED_MOTION || !canvas || !canvas.isConnected) return;

    const host = stage();
    if (!host) return;

    const sourceRect = canvas.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();

    const overlayCanvas = document.createElement("canvas");
    overlayCanvas.className = "zuno-particle-canvas";
    overlayCanvas.width = canvas.width;
    overlayCanvas.height = canvas.height;

    overlayCanvas.style.left = `${sourceRect.left - hostRect.left}px`;
    overlayCanvas.style.top = `${sourceRect.top - hostRect.top}px`;
    overlayCanvas.style.width = `${sourceRect.width}px`;
    overlayCanvas.style.height = `${sourceRect.height}px`;

    overlayCanvas.setAttribute("aria-hidden", "true");
    host.appendChild(overlayCanvas);

    const ctx = overlayCanvas.getContext("2d");
    if (!ctx) {
      overlayCanvas.remove();
      return;
    }

    const scaleX = canvas.width / sourceRect.width;
    const scaleY = canvas.height / sourceRect.height;

    const particles = [];

    for (let i = 0; i < amount; i++) {
      particles.push({
        x: x * scaleX,
        y: y * scaleY,
        vx: randomBetween(-3, 3),
        vy: randomBetween(-3, 3),
        life: 1,
        size: randomBetween(2, 5)
      });
    }

    let frame = 0;

    function animate() {
      if (!overlayCanvas.isConnected || frame++ > 24) {
        overlayCanvas.remove();
        return;
      }

      ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

      particles.forEach(particle => {
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.life -= .04;

        ctx.globalAlpha = Math.max(0, particle.life);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(
          particle.x,
          particle.y,
          particle.size,
          0,
          Math.PI * 2
        );
        ctx.fill();
      });

      ctx.globalAlpha = 1;
      requestAnimationFrame(animate);
    }

    requestAnimationFrame(animate);
  }

  function updateRecordMessage(isRecord) {
    if (!isRecord) return;

    const element = document.getElementById("zunoGameMessage");
    if (!element) return;

    element.textContent += " 🏆 Neuer Rekord!";
    element.classList.add("zuno-game-record");
  }

  /* =========================================
     ARCADE ERSTELLEN
  ========================================= */

  function createArcade() {
    const arcadePage = document.getElementById("arcadePage");
    if (!arcadePage) return;

    let arcade = document.getElementById("zunoArcade");

    if (!arcade) {
      arcade = document.createElement("section");
      arcade.id = "zunoArcade";

      arcade.innerHTML = `
        <div class="zuno-arcade-heading">
          <div>
            <h1>🎮 ZUNO Arcade</h1>
            <p class="zuno-arcade-subtitle">
              Gib deine verdienten XP für Spielrunden aus.
            </p>
          </div>

          <span class="pill zuno-arcade-xp">
            ⚡ <span id="zunoArcadeXP">0</span> XP
          </span>
        </div>

        <div class="zuno-game-grid" id="zunoGameGrid"></div>
      `;

      arcadePage.appendChild(arcade);
    }

    renderGameCards();
  }

  function renderGameCards() {
    const grid = document.getElementById("zunoGameGrid");
    if (!grid) return;

    grid.innerHTML = games.map(game => {
      const unlocked = isUnlocked(game);

      return `
        <article class="zuno-game-card ${unlocked ? "" : "locked"}">
          <div class="zuno-game-icon">${game.icon}</div>
          <h3>${game.title}</h3>
          <p>${game.description}</p>
          <span class="zuno-game-lock">
            ${unlocked
              ? (game.unlock === 0
                ? "Immer verfügbar"
                : `${game.unlock}-Tage-Streak erreicht`)
              : `🔒 Ab ${game.unlock}-Tage-Streak`}
          </span>
          <p class="zuno-game-highscore">${highscoreLabel(game.id)}</p>
          ${
            unlocked
              ? `<button type="button" data-game="${game.id}">Spielen · ${GAME_COSTS[game.id]} XP</button>`
              : `<button type="button" disabled>Noch gesperrt</button>`
          }
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-game]").forEach(button => {
      button.addEventListener("click", () => openGame(button.dataset.game));
    });

    const xp = document.getElementById("zunoArcadeXP");
    if (xp) xp.textContent = getXP();
  }

  window.updateZUNOArcade = renderGameCards;

  /* =========================================
     GAME OVERLAY
  ========================================= */

  function stopActiveGame() {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
  }

  function closeGame() {
    stopActiveGame();

    if (overlay) {
      overlay.remove();
      overlay = null;
    }

    renderGameCards();
  }

  // STARFALL und Echoes laufen im Vollbild mit eigenem Startmenü.
  const IMMERSIVE_GAMES = {
    starfall: root => mountStarfall(root),
    echoes: root => mountEchoes(root)
  };

  function createImmersiveOverlay(game) {
    overlay = document.createElement("div");
    overlay.className = "zuno-game-overlay zuno-game-immersive";

    overlay.innerHTML = `
      <div class="zuno-game-window" role="dialog" aria-label="${game.title}">
        <div class="zuno-game-top">
          <h2>${game.icon} ${game.title}</h2>
          <button class="zuno-game-close" type="button" aria-label="Spiel schließen">✕</button>
        </div>
        <div class="zuno-game-immersive-stage"></div>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelector(".zuno-game-close")
      .addEventListener("click", closeGame);

    activeCleanup = IMMERSIVE_GAMES[game.id](
      overlay.querySelector(".zuno-game-immersive-stage")
    );
  }

  function createOverlay(game) {
    closeGame();

    if (IMMERSIVE_GAMES[game.id]) {
      createImmersiveOverlay(game);
      return;
    }

    overlay = document.createElement("div");
    overlay.className = "zuno-game-overlay";

    overlay.innerHTML = `
      <div class="zuno-game-window">
        <div class="zuno-game-top">
          <h2>${game.icon} ${game.title}</h2>
          <button class="zuno-game-close" type="button" aria-label="Spiel schließen">✕</button>
        </div>

        <div class="zuno-game-stage" id="zunoGameStage">
          <div>
            <h2>Bereit?</h2>
            <p>${game.description}</p>
            <p><strong>${GAME_COSTS[game.id]} XP</strong> pro Spielrunde</p>
            <p>${highscoreLabel(game.id)}</p>
          </div>
        </div>

        <div class="zuno-game-info" id="zunoGameInfo"></div>
        <div class="zuno-game-actions" id="zunoGameActions">
          <button type="button" id="zunoStartGame">Spiel starten · ${GAME_COSTS[game.id]} XP</button>
        </div>
        <p class="zuno-game-message" id="zunoGameMessage"></p>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelector(".zuno-game-close")
      .addEventListener("click", closeGame);

    overlay.addEventListener("click", event => {
      if (event.target === overlay) closeGame();
    });

    bindAction("zunoStartGame", () => startGame(game.id));
  }

  function openGame(id) {
    const game = games.find(item => item.id === id);
    if (!game || !isUnlocked(game)) return;
    createOverlay(game);
  }

  function stage() {
    return document.getElementById("zunoGameStage");
  }

  function message(text) {
    const element = document.getElementById("zunoGameMessage");
    if (element) element.textContent = text;
  }

  function info(text) {
    const element = document.getElementById("zunoGameInfo");
    if (element) element.textContent = text;
  }

  function actions(html) {
    const element = document.getElementById("zunoGameActions");
    if (element) element.innerHTML = html;
  }

  function bindAction(id, callback) {
    const button = document.getElementById(id);
    if (button) button.addEventListener("click", callback);
  }

  /* =========================================
     COUNTDOWN
     Used by Snake only
  ========================================= */

  function startCountdown(onFinish) {
    let count = 3;
    let stopped = false;
    let timeout = null;

    const element = document.createElement("div");
    element.className = "zuno-countdown";
    element.textContent = count;
    stage().appendChild(element);

    function next() {
      if (stopped || !element.isConnected) return;

      if (count > 1) {
        count--;
        element.textContent = count;

        element.style.animation = "none";
        void element.offsetWidth;
        element.style.animation = "";

        timeout = setTimeout(next, 1000);
      } else {
        element.textContent = "GO!";
        element.classList.add("go");

        timeout = setTimeout(() => {
          element.remove();
          if (!stopped) onFinish();
        }, 500);
      }
    }

    timeout = setTimeout(next, 1000);

    return () => {
      stopped = true;
      clearTimeout(timeout);
      element.remove();
    };
  }

  /* =========================================
     JEDE RUNDE KOSTET 50 XP
  ========================================= */

  

function startGame(id) {
  const game = games.find(item => item.id === id);
  if (!game || !isUnlocked(game)) return;

  const startFunctions = {
    snake: startSnake,
    reaction: startReaction,
    memory: startMemory
  };

  const startFunction = startFunctions[id];

  // Niemals XP abziehen, wenn das Spiel nicht gestartet werden kann.
  if (typeof startFunction !== "function") {
    message("Dieses Spiel ist momentan nicht verfügbar.");
    return;
  }

  if (
    !window.ZUNOProgress ||
    typeof window.ZUNOProgress.startGame !== "function"
  ) {
    message("Das XP-System konnte nicht geladen werden.");
    return;
  }

  stopActiveGame();

  if (!window.ZUNOProgress.startGame(id)) {
    renderGameCards();
    return;
  }

  renderGameCards();
  startFunction();
}

  /* =========================================
     SNAKE
  ========================================= */

  function startSnake() {
    stage().classList.add("zuno-snake-stage");

    stage().innerHTML = `
      <canvas id="zunoSnakeCanvas" width="320" height="320"
        aria-label="Snake-Spiel"></canvas>
      <p class="small">Wische in die gewünschte Richtung.</p>
    `;

    actions("");

    const canvas = document.getElementById("zunoSnakeCanvas");
    const ctx = canvas.getContext("2d");

    const size = 16;
    const cells = 20;

    let snake = [
      { x: 8, y: 10 },
      { x: 7, y: 10 },
      { x: 6, y: 10 }
    ];

    let direction = { x: 1, y: 0 };
    let nextDirection = { ...direction };
    let food = null;
    let score = 0;
    let running = false;
    let interval = null;
    let countdownCleanup = null;
    let touchStart = null;

    function randomFood() {
      const available = [];

      for (let x = 0; x < cells; x++) {
        for (let y = 0; y < cells; y++) {
          if (!snake.some(part => part.x === x && part.y === y)) {
            available.push({ x, y });
          }
        }
      }

      return available.length
        ? available[Math.floor(Math.random() * available.length)]
        : null;
    }

    food = randomFood();

    function changeDirection(x, y) {
      if (x === -direction.x && y === -direction.y) return;
      nextDirection = { x, y };
    }

    function keyHandler(event) {
      const keys = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        w: [0, -1],
        s: [0, 1],
        a: [-1, 0],
        d: [1, 0]
      };

      if (keys[event.key]) {
        event.preventDefault();
        changeDirection(...keys[event.key]);
      }
    }

    function touchStartHandler(event) {
      if (!running || !event.changedTouches.length) return;

      const touch = event.changedTouches[0];

      touchStart = {
        x: touch.clientX,
        y: touch.clientY
      };
    }

    function touchMoveHandler(event) {
      if (running) event.preventDefault();
    }

    function touchEndHandler(event) {
      if (!running || !touchStart || !event.changedTouches.length) return;

      const touch = event.changedTouches[0];
      const dx = touch.clientX - touchStart.x;
      const dy = touch.clientY - touchStart.y;

      touchStart = null;

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      const MIN_SWIPE = 24;
      const AXIS_RATIO = 1.35;

      if (Math.max(absX, absY) < MIN_SWIPE) return;

      if (absX >= absY * AXIS_RATIO) {
        changeDirection(dx > 0 ? 1 : -1, 0);
      } else if (absY >= absX * AXIS_RATIO) {
        changeDirection(0, dy > 0 ? 1 : -1);
      }
    }

    window.addEventListener("keydown", keyHandler);

    canvas.addEventListener("touchstart", touchStartHandler, { passive: true });
    canvas.addEventListener("touchmove", touchMoveHandler, { passive: false });
    canvas.addEventListener("touchend", touchEndHandler, { passive: true });

    const preventGesture = event => event.preventDefault();

    canvas.addEventListener("gesturestart", preventGesture);
    canvas.addEventListener("gesturechange", preventGesture);
    canvas.addEventListener("gestureend", preventGesture);

    function draw() {
      ctx.fillStyle = "#242238";
      ctx.fillRect(0, 0, 320, 320);

      ctx.strokeStyle = "rgba(255,255,255,.035)";
      ctx.lineWidth = 1;

      for (let i = 0; i <= cells; i++) {
        ctx.beginPath();
        ctx.moveTo(i * size, 0);
        ctx.lineTo(i * size, 320);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, i * size);
        ctx.lineTo(320, i * size);
        ctx.stroke();
      }

      if (food) {
        ctx.shadowColor = "#ff8b68";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#ff8b68";
        ctx.beginPath();
        ctx.arc(
          food.x * size + size / 2,
          food.y * size + size / 2,
          6,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      snake.forEach((part, index) => {
        const inset = index === 0 ? 1 : 2;

        ctx.fillStyle = index === 0 ? "#d9ffa7" : "#8fcf79";
        ctx.shadowColor = index === 0 ? "#c9ef9a" : "transparent";
        ctx.shadowBlur = index === 0 ? 8 : 0;

        ctx.beginPath();
        ctx.roundRect(
          part.x * size + inset,
          part.y * size + inset,
          size - inset * 2,
          size - inset * 2,
          5
        );
        ctx.fill();
      });

      ctx.shadowBlur = 0;
    }

    function endGame() {
      if (!running) return;

      running = false;
      clearInterval(interval);

      const isRecord = saveHighscore("snake", score);

      animateStage("zuno-game-shake");
      message(`Game Over! Du hast ${score} Punkte erreicht.`);
      updateRecordMessage(isRecord);

      actions(`<button type="button" id="snakeAgain">Nochmal spielen · 50 XP</button>`);
      bindAction("snakeAgain", () => startGame("snake"));
    }

    function tick() {
      if (!running) return;

      direction = { ...nextDirection };

      const head = {
        x: snake[0].x + direction.x,
        y: snake[0].y + direction.y
      };

      const eating = food && head.x === food.x && head.y === food.y;

      const hitWall =
        head.x < 0 || head.y < 0 ||
        head.x >= cells || head.y >= cells;

      const bodyToCheck = eating ? snake : snake.slice(0, -1);

      const hitSnake = bodyToCheck.some(part =>
        part.x === head.x && part.y === head.y
      );

      if (hitWall || hitSnake) {
        endGame();
        return;
      }

      snake.unshift(head);

      if (eating) {
        score++;
        food = randomFood();

        info(`Punkte: ${score}`);

        createParticles(
          canvas,
          head.x * size + size / 2,
          head.y * size + size / 2,
          "#c9ef9a",
          12
        );

        if (!food) {
          running = false;
          clearInterval(interval);

          const isRecord = saveHighscore("snake", score);

          message("Perfekt! Du hast das ganze Feld gefüllt! 🏆");
          updateRecordMessage(isRecord);
          animateStage("zuno-game-success");

          actions(`<button type="button" id="snakeAgain">Nochmal spielen · 50 XP</button>`);
          bindAction("snakeAgain", () => startGame("snake"));
          return;
        }
      } else {
        snake.pop();
      }

      draw();
    }

    function begin() {
      if (!canvas.isConnected) return;

      running = true;
      interval = setInterval(tick, 125);
      draw();
    }

    info("Punkte: 0");
    draw();

    countdownCleanup = startCountdown(begin);

    activeCleanup = () => {
      running = false;
      clearInterval(interval);

      if (countdownCleanup) countdownCleanup();

      window.removeEventListener("keydown", keyHandler);

      canvas.removeEventListener("touchstart", touchStartHandler);
      canvas.removeEventListener("touchmove", touchMoveHandler);
      canvas.removeEventListener("touchend", touchEndHandler);

      canvas.removeEventListener("gesturestart", preventGesture);
      canvas.removeEventListener("gesturechange", preventGesture);
      canvas.removeEventListener("gestureend", preventGesture);

      stage()?.classList.remove("zuno-snake-stage");
    };
  }

  /* =========================================
     REACTION RUSH
     No countdown. Random wait after first click.
  ========================================= */

  function startReaction() {
    stage().innerHTML = `
      <div class="zuno-reaction-wrap">
        <div class="zuno-reaction-kicker">REACTION TEST</div>

        <button
          type="button"
          id="reactionButton"
          class="zuno-reaction-button"
        >
          <span class="zuno-reaction-orb"></span>
          <span class="zuno-reaction-label">Tippe zum Starten</span>
          <span class="zuno-reaction-sub">Warte auf das grüne Signal</span>
        </button>
      </div>
    `;

    actions("");
    info("Reaktionszeit: –");

    const button = document.getElementById("reactionButton");
    const label = button.querySelector(".zuno-reaction-label");
    const sub = button.querySelector(".zuno-reaction-sub");

    let started = false;
    let finished = false;
    let ready = false;
    let startTime = 0;
    let randomTimeout = null;

    function showAgain() {
      actions(`<button type="button" id="reactionAgain">Nochmal · 50 XP</button>`);
      bindAction("reactionAgain", () => startGame("reaction"));
    }

    button.addEventListener("click", () => {
      if (finished) return;

      /* First click starts the waiting phase. */
      if (!started) {
        started = true;
        button.classList.add("waiting");

        label.textContent = "Konzentriere dich ...";
        sub.textContent = "Nicht zu früh klicken";

        const delay = randomBetween(1500, 4500);

        randomTimeout = setTimeout(() => {
          if (finished || !button.isConnected) return;

          ready = true;
          startTime = performance.now();

          button.classList.remove("waiting");
          button.classList.add("ready");

          label.textContent = "JETZT!";
          sub.textContent = "SOFORT TIPPEN!";
        }, delay);

        return;
      }

      /* Click before green signal. */
      if (!ready) {
        finished = true;
        clearTimeout(randomTimeout);

        button.classList.remove("waiting");
        button.classList.add("too-early");

        label.textContent = "Zu früh!";
        sub.textContent = "Du musst auf Grün warten.";

        animateStage("zuno-game-shake");
        message("Zu früh geklickt! Versuche es nochmal.");
        showAgain();

        return;
      }

      /* Valid reaction. */
      finished = true;

      const reaction = Math.round(performance.now() - startTime);
      const isRecord = saveHighscore("reaction", reaction, true);

      button.classList.remove("ready");
      button.classList.add("result");

      label.textContent = `${reaction} ms`;
      sub.textContent = "Reaktionszeit";

      info(`Deine Zeit: ${reaction} ms`);

      message(
        reaction < 250
          ? "Blitzschnell! ⚡"
          : reaction < 400
            ? "Starke Reaktion!"
            : "Da geht noch was!"
      );

      updateRecordMessage(isRecord);
      animateStage("zuno-game-success");

      const rect = button.getBoundingClientRect();

      showStageParticles(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );

      showAgain();
    });

    activeCleanup = () => {
      finished = true;
      clearTimeout(randomTimeout);
    };
  }

  /* =========================================
     MEMORY
  ========================================= */

  function startMemory() {
    const symbols = [
      "🍋", "🚀", "🐸", "🎧",
      "🌙", "⚽", "🍀", "🎮"
    ];

    const cards = [...symbols, ...symbols]
      .sort(() => Math.random() - 0.5);

    let first = null;
    let locked = false;
    let matches = 0;
    let moves = 0;
    let timeout = null;

    stage().innerHTML = `
      <div class="zuno-memory-grid" id="memoryGrid"></div>
    `;

    const grid = document.getElementById("memoryGrid");

    function makeMatchParticles(button) {
      if (REDUCED_MOTION) return;

      const rect = button.getBoundingClientRect();

      showStageParticles(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
        12
      );
    }

    cards.forEach(symbol => {
      const button = document.createElement("button");

      button.type = "button";
      button.className = "zuno-memory-card";
      button.dataset.symbol = symbol;
      button.setAttribute("aria-label", "Verdeckte Karte");

      button.innerHTML = `
        <span class="zuno-memory-inner">
          <span class="zuno-memory-face zuno-memory-front" aria-hidden="true">?</span>
          <span class="zuno-memory-face zuno-memory-back" aria-hidden="true">${symbol}</span>
        </span>
      `;

      button.addEventListener("click", () => {
        if (
          locked ||
          button.classList.contains("matched") ||
          button.classList.contains("revealed")
        ) return;

        button.classList.add("revealed");
        button.setAttribute("aria-label", symbol);

        if (!first) {
          first = button;
          return;
        }

        moves++;
        locked = true;

        const second = button;

        if (first.dataset.symbol === second.dataset.symbol) {
          first.classList.add("matched");
          second.classList.add("matched");

          first.disabled = true;
          second.disabled = true;

          makeMatchParticles(first);
          makeMatchParticles(second);

          first = null;
          locked = false;
          matches++;

          info(`${matches} / 8 Paare · ${moves} Züge`);

          if (matches === 8) {
            const isRecord = saveHighscore("memory", moves, true);

            message(`Geschafft! Du hast ${moves} Züge gebraucht.`);
            updateRecordMessage(isRecord);
            animateStage("zuno-game-success");

            actions(`<button type="button" id="memoryAgain">Nochmal · 50 XP</button>`);
            bindAction("memoryAgain", () => startGame("memory"));
          }
        } else {
          const previous = first;

          timeout = setTimeout(() => {
            if (!previous.isConnected || !second.isConnected) return;

            previous.classList.remove("revealed");
            second.classList.remove("revealed");

            previous.setAttribute("aria-label", "Verdeckte Karte");
            second.setAttribute("aria-label", "Verdeckte Karte");

            first = null;
            locked = false;
          }, 850);
        }
      });

      grid.appendChild(button);
    });

    info("0 / 8 Paare · 0 Züge");

    activeCleanup = () => clearTimeout(timeout);
  }
  /* =========================================
     VOLLBILD-SPIELE (STARFALL + ECHOES)
     Laufen im ganzen Spielfenster. Die Runde
     kostet XP erst, wenn man im Spiel auf
     „Spiel starten“ tippt.
  ========================================= */

  function payRound(id, errorElement) {
    const cost = GAME_COSTS[id];

    if (
      !window.ZUNOProgress ||
      typeof window.ZUNOProgress.startGame !== "function"
    ) {
      if (errorElement) errorElement.textContent = "Das XP-System konnte nicht geladen werden.";
      return false;
    }

    if (getXP() < cost) {
      if (errorElement) errorElement.textContent = `Du brauchst ${cost} XP für diese Spielrunde.`;
      return false;
    }

    const paid = window.ZUNOProgress.startGame(id);
    renderGameCards();
    return paid;
  }

  /* =========================================
     STARFALL
     A little space adventure
  ========================================= */

  function mountStarfall(root) {
    root.innerHTML = `
      <div class="zuno-sf">
        <canvas class="zuno-sf-canvas" aria-label="STARFALL Weltraumspiel"></canvas>

        <div class="zuno-sf-hud">
          <div class="zuno-sf-pill">⭐ <span data-sf="score">0</span></div>
          <div class="zuno-sf-pill">❤️ <span data-sf="lives">3</span></div>
          <div class="zuno-sf-pill">🏆 <span data-sf="highscore">0</span></div>
        </div>

        <div class="zuno-sf-hint">BEWEGE DICH · SAMMLE STERNE · ÜBERLEBE</div>

        <div class="zuno-sf-overlay" data-sf="overlay"></div>
      </div>
    `;

    const canvas = root.querySelector(".zuno-sf-canvas");
    const ctx = canvas.getContext("2d");
    const overlayElement = root.querySelector('[data-sf="overlay"]');
    const scoreDisplay = root.querySelector('[data-sf="score"]');
    const livesDisplay = root.querySelector('[data-sf="lives"]');
    const highscoreDisplay = root.querySelector('[data-sf="highscore"]');

    let width = 0;
    let height = 0;
    let dpr = 1;

    let running = false;
    let stopped = false;
    let frame = null;

    let score = 0;
    let lives = 3;
    let highscore = Number(getHighscore("starfall")) || 0;

    const player = {
      x: 0,
      y: 0,
      targetX: 0,
      radius: 17,
      speed: 420
    };

    let objects = [];
    let particles = [];
    let stars = [];

    let lastTime = 0;
    let spawnTimer = 0;
    let difficulty = 1;

    const keys = {};

    const random = (min, max) => Math.random() * (max - min) + min;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    /* ---------- Größe ---------- */

    function resize() {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      player.y = height - 90;
      player.x = clamp(player.x || width / 2, 20, width - 20);
      player.targetX = clamp(player.targetX || width / 2, 20, width - 20);

      createBackground();
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root);

    /* ---------- Hintergrund ---------- */

    function createBackground() {
      stars = [];
      const amount = Math.floor(width * height / 5000);

      for (let i = 0; i < amount; i++) {
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height,
          size: random(.5, 2),
          alpha: random(.2, .9),
          speed: random(5, 25)
        });
      }
    }

    function drawBackground(dt) {
      ctx.fillStyle = "#080b19";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#ffffff";

      for (const star of stars) {
        star.y += star.speed * dt;

        if (star.y > height) {
          star.y = 0;
          star.x = Math.random() * width;
        }

        ctx.globalAlpha = star.alpha;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
    }

    /* ---------- Raumschiff ---------- */

    function drawPlayer() {
      ctx.save();
      ctx.translate(player.x, player.y);

      // Triebwerk
      ctx.shadowBlur = 25;
      ctx.shadowColor = "#8b70ff";
      ctx.fillStyle = "#8b70ff";
      ctx.beginPath();
      ctx.moveTo(-7, 13);
      ctx.lineTo(0, random(19, 28));
      ctx.lineTo(7, 13);
      ctx.closePath();
      ctx.fill();

      // Rumpf
      ctx.shadowBlur = 15;
      const gradient = ctx.createLinearGradient(0, -20, 0, 17);
      gradient.addColorStop(0, "#ffffff");
      gradient.addColorStop(1, "#7771ff");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(0, -21);
      ctx.lineTo(17, 15);
      ctx.lineTo(0, 9);
      ctx.lineTo(-17, 15);
      ctx.closePath();
      ctx.fill();

      // Cockpit
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#5ee7ff";
      ctx.beginPath();
      ctx.ellipse(0, -4, 5, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    /* ---------- Sterne und Asteroiden ---------- */

    function spawnObject() {
      const isMeteor = Math.random() < .36;

      objects.push({
        x: random(25, width - 25),
        y: -35,
        radius: isMeteor ? random(15, 23) : 13,
        speed: random(150, 230) * difficulty,
        type: isMeteor ? "meteor" : "star",
        rotation: random(0, Math.PI * 2),
        rotationSpeed: random(-2, 2)
      });
    }

    function drawObject(obj, dt) {
      obj.rotation += obj.rotationSpeed * dt;

      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.rotation);
      ctx.beginPath();

      if (obj.type === "star") {
        ctx.shadowBlur = 20;
        ctx.shadowColor = "#ffe66d";
        ctx.fillStyle = "#ffe66d";

        for (let i = 0; i < 10; i++) {
          const angle = i * Math.PI / 5 - Math.PI / 2;
          const radius = i % 2 === 0 ? 14 : 6;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.closePath();
        ctx.fill();
      } else {
        ctx.shadowBlur = 15;
        ctx.shadowColor = "#ff735e";
        ctx.fillStyle = "#a85c65";

        const points = 9;

        for (let i = 0; i < points; i++) {
          const angle = i * Math.PI * 2 / points;
          const radius = obj.radius * (i % 2 ? .85 : 1);
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#e89a8c";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    }

    /* ---------- Partikel ---------- */

    function createBurst(x, y, color) {
      for (let i = 0; i < 12; i++) {
        const angle = random(0, Math.PI * 2);
        const speed = random(40, 170);

        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: .5,
          maxLife: .5,
          color
        });
      }
    }

    function updateParticles(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) particles.splice(i, 1);
      }
    }

    function drawParticles() {
      for (const p of particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
    }

    /* ---------- Spiellogik ---------- */

    function collides(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius;
    }

    function update(dt) {
      if (!running) return;

      difficulty = 1 + score / 500;

      if (keys.ArrowLeft || keys.a || keys.A) player.targetX -= player.speed * dt;
      if (keys.ArrowRight || keys.d || keys.D) player.targetX += player.speed * dt;

      player.targetX = clamp(player.targetX, 20, width - 20);
      player.x += (player.targetX - player.x) * Math.min(1, dt * 12);

      spawnTimer += dt;
      const spawnInterval = Math.max(.3, .85 - score / 1500);

      if (spawnTimer >= spawnInterval) {
        spawnTimer = 0;
        spawnObject();
      }

      for (let i = objects.length - 1; i >= 0; i--) {
        const obj = objects[i];
        obj.y += obj.speed * dt;

        if (collides(player, obj)) {
          objects.splice(i, 1);

          if (obj.type === "star") {
            score += 10;
            createBurst(obj.x, obj.y, "#ffe66d");
          } else {
            lives--;
            createBurst(obj.x, obj.y, "#ff735e");

            if (lives <= 0) {
              updateHUD();
              endRound();
              return;
            }
          }

          updateHUD();
          continue;
        }

        if (obj.y > height + 40) objects.splice(i, 1);
      }

      updateParticles(dt);
    }

    function updateHUD() {
      scoreDisplay.textContent = score;
      livesDisplay.textContent = lives;
      highscoreDisplay.textContent = highscore;
    }

    /* ---------- Menüs ---------- */

    function showPanel(html) {
      overlayElement.innerHTML = `<div class="zuno-sf-panel">${html}</div>`;
      overlayElement.classList.remove("hidden");

      const start = overlayElement.querySelector('[data-sf="start"]');
      const close = overlayElement.querySelector('[data-sf="close"]');

      if (start) start.addEventListener("click", tryStart);
      if (close) close.addEventListener("click", closeGame);
    }

    function showIntro() {
      showPanel(`
        <h1>STARFALL</h1>
        <div class="zuno-sf-subtitle">A LITTLE SPACE ADVENTURE</div>
        <div class="zuno-sf-description">
          Sammle die Sterne und weiche den Asteroiden aus!<br><br>
          ⭐ Stern = +10 Punkte<br>
          ☄️ Asteroid = -1 Leben<br><br>
          Bewege dein Raumschiff mit WASD,
          den Pfeiltasten oder deinem Finger.
        </div>
        <button type="button" data-sf="start">SPIEL STARTEN · ${GAME_COSTS.starfall} XP</button>
        <p class="zuno-sf-error" data-sf="error" role="alert"></p>
      `);
    }

    function tryStart() {
      if (running) return;
      if (!payRound("starfall", overlayElement.querySelector('[data-sf="error"]'))) return;
      startRound();
    }

    function startRound() {
      score = 0;
      lives = 3;
      difficulty = 1;
      spawnTimer = 0;
      objects = [];
      particles = [];

      player.x = width / 2;
      player.targetX = width / 2;
      player.y = height - 90;

      running = true;
      overlayElement.classList.add("hidden");
      overlayElement.innerHTML = "";
      updateHUD();
    }

    function endRound() {
      running = false;

      if (score > highscore) highscore = score;
      saveHighscore("starfall", score);
      updateHUD();

      showPanel(`
        <h1>GAME OVER</h1>
        <div class="zuno-sf-subtitle">YOUR JOURNEY ENDS HERE</div>
        <div class="zuno-sf-description">
          Du hast dich tapfer geschlagen!<br><br>
          Dein Ergebnis:
        </div>
        <div class="zuno-sf-final">${score} PUNKTE</div>
        <div class="zuno-sf-description">🏆 Highscore: ${highscore}</div>
        <button type="button" data-sf="start">NOCHMAL SPIELEN · ${GAME_COSTS.starfall} XP</button>
        <button type="button" class="zuno-sf-secondary" data-sf="close">Zurück zur Arcade</button>
        <p class="zuno-sf-error" data-sf="error" role="alert"></p>
      `);
    }

    /* ---------- Eingabe ---------- */

    function keyDown(event) {
      keys[event.key] = true;

      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(event.key)) {
        event.preventDefault();
      }

      // Ein fokussierter Knopf löst selbst aus; sonst startet die Leertaste.
      if (event.code === "Space" && !running && !event.target.closest("button")) {
        tryStart();
      }
    }

    function keyUp(event) {
      keys[event.key] = false;
    }

    function pointerX(event) {
      return clamp(event.clientX - canvas.getBoundingClientRect().left, 20, width - 20);
    }

    function pointerDown(event) {
      if (!running) return;
      player.targetX = pointerX(event);
    }

    function pointerMove(event) {
      if (!running || (event.buttons === 0 && event.pointerType === "mouse")) return;
      player.targetX = pointerX(event);
    }

    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);

    /* ---------- Hauptschleife ---------- */

    function draw(dt) {
      drawBackground(dt);
      for (const obj of objects) drawObject(obj, dt);
      drawParticles();
      if (running) drawPlayer();
    }

    function loop(timestamp) {
      if (stopped) return;

      const dt = Math.min((timestamp - lastTime) / 1000 || 0, .04);
      lastTime = timestamp;

      update(dt);
      draw(dt);

      frame = requestAnimationFrame(loop);
    }

    resize();
    updateHUD();
    showIntro();
    frame = requestAnimationFrame(loop);

    return () => {
      stopped = true;
      running = false;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
    };
  }

  /* =========================================
     ECHOES OF THE VOID
     Roguelite mit fünf Räumen und Boss
  ========================================= */

  function mountEchoes(root) {
    root.innerHTML = `
      <div class="zuno-ev">
        <canvas class="zuno-ev-canvas" aria-label="Echoes of the Void Dungeon"></canvas>

        <div class="zuno-ev-ui">
          <div class="zuno-ev-top">
            <div class="zuno-ev-box zuno-ev-stats">
              <div>❤️ <span data-ev="hp">100 / 100</span></div>
              <div class="zuno-ev-bar"><div class="zuno-ev-fill zuno-ev-health" data-ev="hpfill"></div></div>
              <div class="zuno-ev-xpline">XP <span data-ev="xp">0 / 100</span></div>
              <div class="zuno-ev-bar"><div class="zuno-ev-fill zuno-ev-xp" data-ev="xpfill"></div></div>
            </div>
            <div class="zuno-ev-box zuno-ev-center">
              <div>ROOM <span data-ev="room">1</span> / 5</div>
              <div class="zuno-ev-level">LEVEL <span data-ev="level">1</span></div>
            </div>
            <div class="zuno-ev-box zuno-ev-right">
              <div>🪙 <span data-ev="coins">0</span></div>
              <div class="zuno-ev-xpline">🧪 <span data-ev="potions">2</span></div>
            </div>
          </div>

          <div class="zuno-ev-boss hidden" data-ev="boss">
            <span data-ev="bossname">THE VOID KEEPER</span>
            <div class="zuno-ev-bar zuno-ev-bossbar"><div class="zuno-ev-fill zuno-ev-bossfill" data-ev="bossfill"></div></div>
          </div>

          <div class="zuno-ev-hint">WASD / PFEILTASTEN · SPACE ANGRIFF · SHIFT DASH · Q TRANK · ESC PAUSE</div>

          <div class="zuno-ev-bottom">
            <div class="zuno-ev-controls">
              <button type="button" class="zuno-ev-control" data-key="ArrowLeft" aria-label="Links">←</button>
              <button type="button" class="zuno-ev-control" data-key="ArrowDown" aria-label="Runter">↓</button>
              <button type="button" class="zuno-ev-control" data-key="ArrowUp" aria-label="Hoch">↑</button>
              <button type="button" class="zuno-ev-control" data-key="ArrowRight" aria-label="Rechts">→</button>
            </div>
            <div class="zuno-ev-controls zuno-ev-actions">
              <button type="button" class="zuno-ev-control" data-key="q" aria-label="Heiltrank">🧪</button>
              <button type="button" class="zuno-ev-control" data-key="Shift" aria-label="Ausweichen">⚡</button>
              <button type="button" class="zuno-ev-control" data-key=" " aria-label="Angreifen">⚔️</button>
            </div>
          </div>
        </div>

        <div class="zuno-ev-overlay" data-ev="overlay"><div class="zuno-ev-panel" data-ev="panel"></div></div>
      </div>
    `;

    const canvas = root.querySelector(".zuno-ev-canvas");
    const ctx = canvas.getContext("2d");
    const overlayElement = root.querySelector('[data-ev="overlay"]');
    const panel = root.querySelector('[data-ev="panel"]');
    const ui = name => root.querySelector(`[data-ev="${name}"]`);

    const W = 900;
    const H = 600;
    let scale = 1;
    let ox = 0;
    let oy = 0;

    function resize() {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      scale = Math.min(canvas.width / W, canvas.height / H);
      ox = (canvas.width - W * scale) / 2;
      oy = (canvas.height - H * scale) / 2;
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root);

    /* ---------- Spielzustand ---------- */

    let state = "menu";
    let room = 1;
    let score = 0;
    let coins = 0;
    let level = 1;
    let xp = 0;
    let xpNeeded = 100;
    let potions = 2;
    let enemies = [];
    let particles = [];
    let projectiles = [];
    let decorations = [];
    let cameraShake = 0;
    let time = 0;
    let last = 0;
    let frame = null;
    let stopped = false;
    const keys = {};
    let attackPressed = false;
    let dashPressed = false;
    let potionPressed = false;
    let upgradeOptions = [];

    const player = {
      x: 450, y: 310, r: 15,
      hp: 100, maxHp: 100,
      speed: 190,
      damage: 25,
      attackRange: 68,
      attackCooldown: 0,
      dashCooldown: 0,
      dashTime: 0,
      invulnerable: 0,
      facingX: 1, facingY: 0,
      attackAnimation: 0
    };

    const rand = (a, b) => Math.random() * (b - a) + a;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    /* ---------- Eingabe ---------- */

    const keyName = event => (event.key === " " ? " " : event.key.toLowerCase());

    function keyDown(event) {
      const k = keyName(event);
      keys[k] = true;

      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
        event.preventDefault();
      }

      if (k === "escape") {
        event.preventDefault();
        togglePause();
      }
    }

    function keyUp(event) {
      keys[keyName(event)] = false;
    }

    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);

    root.querySelectorAll("[data-key]").forEach(button => {
      const k = button.dataset.key.toLowerCase();

      button.addEventListener("pointerdown", event => {
        event.preventDefault();
        keys[k] = true;
        button.setPointerCapture(event.pointerId);
      });

      const release = event => {
        event.preventDefault();
        keys[k] = false;
      };

      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", () => { keys[k] = false; });
    });

    const isDown = (...names) => names.some(n => keys[n]);

    /* ---------- Räume ---------- */

    function generateRoom() {
      enemies = [];
      projectiles = [];
      particles = [];
      decorations = [];

      player.x = 450;
      player.y = 310;
      player.invulnerable = 1;

      for (let i = 0; i < 35; i++) {
        decorations.push({ x: rand(45, 855), y: rand(45, 555), r: rand(2, 7), a: rand(.08, .25) });
      }

      if (room === 5) {
        spawnEnemy("boss", 450, 120);
        return;
      }

      const amount = 2 + room * 2;

      for (let i = 0; i < amount; i++) {
        let x;
        let y;

        do {
          x = rand(80, 820);
          y = rand(80, 520);
        } while (Math.hypot(x - player.x, y - player.y) < 170);

        const roll = Math.random();
        let type = "slime";
        if (roll > .72) type = "brute";
        else if (roll > .43) type = "wraith";

        spawnEnemy(type, x, y);
      }
    }

    const ENEMY_TYPES = {
      slime: { hp: 45, speed: 75, damage: 9, r: 17, xp: 20, color: "#75bd91" },
      wraith: { hp: 35, speed: 120, damage: 12, r: 14, xp: 25, color: "#a58bdf" },
      brute: { hp: 105, speed: 48, damage: 20, r: 23, xp: 40, color: "#c47b68" },
      boss: { hp: 650, speed: 75, damage: 25, r: 38, xp: 200, color: "#d85b88" }
    };

    function spawnEnemy(type, x, y) {
      const c = ENEMY_TYPES[type];

      enemies.push({
        type, x, y, r: c.r, hp: c.hp, maxHp: c.hp,
        speed: c.speed, damage: c.damage,
        xp: c.xp, color: c.color,
        attackTimer: rand(.2, 1.3),
        hitFlash: 0,
        phase: rand(0, Math.PI * 2),
        shootTimer: type === "boss" ? 2 : rand(1.5, 3),
        enraged: false,
        dead: false
      });
    }

    /* ---------- Partikel ---------- */

    function burst(x, y, color, count = 12) {
      for (let i = 0; i < count; i++) {
        const a = rand(0, Math.PI * 2);
        const s = rand(40, 190);

        particles.push({
          x, y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(.25, .65),
          max: .65,
          color,
          size: rand(2, 5)
        });
      }
    }

    function shake(amount) {
      if (!REDUCED_MOTION) cameraShake = Math.max(cameraShake, amount);
    }

    function updateParticles(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= .96;
        p.vy *= .96;
        p.life -= dt;
        if (p.life <= 0) particles.splice(i, 1);
      }
    }

    /* ---------- Spieler ---------- */

    function movePlayer(dt) {
      let dx = 0;
      let dy = 0;

      if (isDown("a", "arrowleft")) dx--;
      if (isDown("d", "arrowright")) dx++;
      if (isDown("w", "arrowup")) dy--;
      if (isDown("s", "arrowdown")) dy++;

      if (dx || dy) {
        const length = Math.hypot(dx, dy);
        dx /= length;
        dy /= length;
        player.facingX = dx;
        player.facingY = dy;
      }

      if (dashPressed && player.dashCooldown <= 0) {
        player.dashTime = .17;
        player.dashCooldown = 1.1;
        player.invulnerable = Math.max(player.invulnerable, .25);
        burst(player.x, player.y, "#a78bfa", 10);
      }
      dashPressed = false;

      let speed = player.speed;

      if (player.dashTime > 0) {
        speed *= 3.5;
        player.dashTime -= dt;
      }

      player.x = clamp(player.x + dx * speed * dt, 35, 865);
      player.y = clamp(player.y + dy * speed * dt, 45, 555);

      if (player.attackCooldown > 0) player.attackCooldown -= dt;
      if (player.dashCooldown > 0) player.dashCooldown -= dt;
      if (player.invulnerable > 0) player.invulnerable -= dt;
      if (player.attackAnimation > 0) player.attackAnimation -= dt;

      if (attackPressed && player.attackCooldown <= 0) attack();
      attackPressed = false;

      if (potionPressed) usePotion();
      potionPressed = false;
    }

    function attack() {
      player.attackCooldown = .42;
      player.attackAnimation = .2;

      const fx = player.facingX;
      const fy = player.facingY;

      for (const enemy of enemies) {
        if (enemy.dead) continue;

        const dx = enemy.x - player.x;
        const dy = enemy.y - player.y;
        const d = Math.hypot(dx, dy);

        if (d < player.attackRange + enemy.r) {
          const dot = d === 0 ? 1 : (dx * fx + dy * fy) / d;

          if (dot > -.15) {
            damageEnemy(enemy, player.damage);
            if (enemy.type !== "boss") {
              enemy.x += fx * 15;
              enemy.y += fy * 15;
            }
          }
        }
      }

      burst(player.x + fx * 35, player.y + fy * 35, "#d9c4ff", 5);
    }

    function usePotion() {
      if (potions <= 0 || player.hp >= player.maxHp) return;
      potions--;
      player.hp = Math.min(player.maxHp, player.hp + 45);
      burst(player.x, player.y, "#65e6ad", 20);
      updateHUD();
    }

    /* ---------- Kampf ---------- */

    function damageEnemy(enemy, amount) {
      if (enemy.dead) return;

      enemy.hp -= amount;
      enemy.hitFlash = .12;
      shake(3);
      burst(enemy.x, enemy.y, "#e8c4ff", 4);

      if (enemy.type === "boss" && !enemy.enraged && enemy.hp <= enemy.maxHp / 2) {
        // Zweite Phase: schneller, dreifacher Schuss
        enemy.enraged = true;
        enemy.speed *= 1.3;
        enemy.shootTimer = .6;
        shake(10);
        burst(enemy.x, enemy.y, "#ff3d6e", 40);
        ui("bossname").textContent = "THE VOID KEEPER · ERWACHT";
      }

      if (enemy.hp <= 0) {
        enemy.dead = true;
        coins += enemy.type === "boss" ? 100 : Math.floor(rand(4, 13));
        score += enemy.type === "boss" ? 500 : 100;
        gainXP(enemy.xp);
        burst(enemy.x, enemy.y, enemy.color, enemy.type === "boss" ? 60 : 22);
      }
    }

    function damagePlayer(amount) {
      if (player.invulnerable > 0 || state !== "playing") return;

      player.hp -= amount;
      player.invulnerable = .75;
      shake(8);
      burst(player.x, player.y, "#ed6a82", 12);

      if (player.hp <= 0) {
        player.hp = 0;
        endGame(false);
      }

      updateHUD();
    }

    function shoot(from, angle, speed, damage, radius, color) {
      projectiles.push({
        x: from.x, y: from.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: radius, damage, color
      });
    }

    function updateEnemies(dt) {
      for (const enemy of enemies) {
        if (enemy.dead) continue;

        enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
        enemy.attackTimer -= dt;
        enemy.phase += dt;

        const dx = player.x - enemy.x;
        const dy = player.y - enemy.y;
        const d = Math.hypot(dx, dy) || 1;
        const aim = Math.atan2(dy, dx);

        let speed = enemy.speed;

        if (enemy.type === "boss") {
          speed = enemy.speed * (1 + Math.sin(enemy.phase * 2) * .2);
          enemy.shootTimer -= dt;

          if (enemy.shootTimer <= 0) {
            if (enemy.enraged) {
              enemy.shootTimer = 1.25;
              for (const spread of [-.28, 0, .28]) shoot(enemy, aim + spread, 230, 17, 9, "#ff4d7d");
            } else {
              enemy.shootTimer = 1.7;
              shoot(enemy, aim, 190, 17, 9, "#e58cb7");
            }
          }
        }

        if (enemy.type === "wraith" && d < 430) {
          // Geister werfen aus der Ferne Schattenkugeln
          enemy.shootTimer -= dt;

          if (enemy.shootTimer <= 0) {
            enemy.shootTimer = rand(2.2, 3.2);
            shoot(enemy, aim, 170, 8, 6, "#b9a2ff");
          }
        }

        if (d > enemy.r + player.r + 7) {
          enemy.x += dx / d * speed * dt;
          enemy.y += dy / d * speed * dt;
        }

        if (d < enemy.r + player.r + 8 && enemy.attackTimer <= 0) {
          damagePlayer(enemy.damage);
          enemy.attackTimer = enemy.type === "boss" ? .9 : 1.1;
        }
      }

      enemies = enemies.filter(e => !e.dead);
    }

    function updateProjectiles(dt) {
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        if (Math.hypot(p.x - player.x, p.y - player.y) < p.r + player.r) {
          damagePlayer(p.damage);
          projectiles.splice(i, 1);
          continue;
        }

        if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) projectiles.splice(i, 1);
      }
    }

    /* ---------- XP und Verbesserungen ---------- */

    function gainXP(amount) {
      xp += amount;

      if (xp >= xpNeeded) {
        xp -= xpNeeded;
        level++;
        xpNeeded = Math.floor(xpNeeded * 1.35);
        openUpgrade();
      }

      updateHUD();
    }

    const upgrades = [
      { name: "Scharfe Klinge", desc: "+10 Angriffsschaden", apply: () => { player.damage += 10; } },
      {
        name: "Vitalität",
        desc: "+25 maximale Lebenspunkte und Heilung",
        apply: () => {
          player.maxHp += 25;
          player.hp = Math.min(player.maxHp, player.hp + 25);
        }
      },
      { name: "Leichte Füße", desc: "+20% Bewegungsgeschwindigkeit", apply: () => { player.speed *= 1.2; } },
      { name: "Kampferfahrung", desc: "+15% Angriffsreichweite", apply: () => { player.attackRange *= 1.15; } },
      { name: "Alchemie", desc: "+2 Heiltränke", apply: () => { potions += 2; } },
      { name: "Zorn der Leere", desc: "+25% Angriffsschaden", apply: () => { player.damage = Math.floor(player.damage * 1.25); } }
    ];

    function showPanel(html) {
      panel.innerHTML = html;
      overlayElement.classList.remove("hidden");
    }

    function hidePanel() {
      overlayElement.classList.add("hidden");
      panel.innerHTML = "";
    }

    function bind(name, callback) {
      const element = panel.querySelector(`[data-ev="${name}"]`);
      if (element) element.addEventListener("click", callback);
    }

    function openUpgrade() {
      state = "upgrade";
      upgradeOptions = [...upgrades].sort(() => Math.random() - .5).slice(0, 3);

      showPanel(`
        <h2>LEVEL UP!</h2>
        <p>Die Dunkelheit macht dich stärker.<br>Wähle eine Verbesserung:</p>
        <div data-ev="choices"></div>
      `);

      const choices = panel.querySelector('[data-ev="choices"]');

      upgradeOptions.forEach((upgrade, i) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "zuno-ev-choice";

        const title = document.createElement("strong");
        title.textContent = upgrade.name;
        const text = document.createElement("small");
        text.textContent = upgrade.desc;

        button.append(title, text);
        button.addEventListener("click", () => chooseUpgrade(i));
        choices.appendChild(button);
      });
    }

    function chooseUpgrade(i) {
      if (state !== "upgrade") return;
      const choice = upgradeOptions[i];
      if (!choice) return;

      choice.apply();
      hidePanel();
      state = "playing";
      updateHUD();
    }

    /* ---------- Raumwechsel ---------- */

    function checkRoom() {
      if (enemies.length > 0 || state !== "playing") return;

      if (room === 5) {
        endGame(true);
        return;
      }

      state = "roomclear";

      showPanel(`
        <h2>ROOM CLEARED</h2>
        <p>Du hast den Raum überlebt.</p>
        <p>🪙 Gold: ${coins}<br>⭐ Score: ${score}</p>
        <button type="button" class="zuno-ev-main" data-ev="next">${room === 4 ? "DEM WÄCHTER ENTGEGEN →" : "NÄCHSTER RAUM →"}</button>
      `);

      bind("next", () => {
        room++;
        player.hp = Math.min(player.maxHp, player.hp + 15);
        generateRoom();
        state = "playing";
        hidePanel();
        updateHUD();
      });
    }

    /* ---------- HUD ---------- */

    function updateHUD() {
      ui("hp").textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
      ui("hpfill").style.width = `${100 * player.hp / player.maxHp}%`;
      ui("xp").textContent = `${xp} / ${xpNeeded}`;
      ui("xpfill").style.width = `${100 * xp / xpNeeded}%`;
      ui("room").textContent = room;
      ui("level").textContent = level;
      ui("coins").textContent = coins;
      ui("potions").textContent = potions;

      const boss = enemies.find(e => e.type === "boss");
      ui("boss").classList.toggle("hidden", !boss);

      if (boss) {
        ui("bossfill").style.width = `${Math.max(0, boss.hp / boss.maxHp * 100)}%`;
      }
    }

    /* ---------- Zeichnen ---------- */

    function drawRoom() {
      const bossRoom = room === 5;

      ctx.fillStyle = bossRoom ? "#120c18" : "#101522";
      ctx.fillRect(0, 0, W, H);

      for (let x = 0; x < W; x += 60) {
        for (let y = 0; y < H; y += 60) {
          const even = (x / 60 + y / 60) % 2 === 0;
          ctx.fillStyle = bossRoom
            ? (even ? "#1a1220" : "#170f1c")
            : (even ? "#141a29" : "#121827");
          ctx.fillRect(x, y, 59, 59);
        }
      }

      for (const d of decorations) {
        ctx.fillStyle = bossRoom ? `rgba(220, 80, 120, ${d.a})` : `rgba(165, 145, 215, ${d.a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#292d3d";
      ctx.fillRect(0, 0, W, 25);
      ctx.fillRect(0, H - 25, W, 25);
      ctx.fillRect(0, 0, 25, H);
      ctx.fillRect(W - 25, 0, 25, H);

      ctx.strokeStyle = bossRoom ? "#7a3550" : "#53516e";
      ctx.lineWidth = 2;
      ctx.strokeRect(25, 25, W - 50, H - 50);

      ctx.fillStyle = bossRoom ? "rgba(255, 80, 120, .07)" : "#ffffff12";
      ctx.font = "bold 65px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(bossRoom ? "BOSS" : "VOID", 450, 330);
    }

    function drawPlayer() {
      ctx.save();
      ctx.translate(player.x, player.y);

      if (player.invulnerable > 0 && Math.floor(time * 15) % 2 === 0) ctx.globalAlpha = .4;

      ctx.shadowBlur = 22;
      ctx.shadowColor = "#9b7aff";
      ctx.fillStyle = "#8d75df";
      ctx.beginPath();
      ctx.arc(0, 0, player.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#e9ddff";
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#d8c8ff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(player.facingX * 23, player.facingY * 23);
      ctx.stroke();

      if (player.attackAnimation > 0) {
        const angle = Math.atan2(player.facingY, player.facingX);
        ctx.strokeStyle = "#d9b8ff";
        ctx.lineWidth = 5;
        ctx.globalAlpha = .8;
        ctx.beginPath();
        ctx.arc(0, 0, player.attackRange * .72, angle - 1.2, angle + 1.2);
        ctx.stroke();
      }

      ctx.restore();
    }

    function eye(x, y, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawSlime(e, body) {
      // wabbelnder Schleim
      const wobble = Math.sin(e.phase * 6) * .08;
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(0, 2, e.r * (1 + wobble), e.r * (.85 - wobble), 0, Math.PI, 0);
      ctx.quadraticCurveTo(e.r * 1.1, e.r * .8, 0, e.r * .8);
      ctx.quadraticCurveTo(-e.r * 1.1, e.r * .8, -e.r * (1 + wobble), 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255, 255, 255, .25)";
      ctx.beginPath();
      ctx.ellipse(-e.r * .35, -e.r * .35, e.r * .25, e.r * .15, -.5, 0, Math.PI * 2);
      ctx.fill();
      eye(-e.r * .3, -2, 3, "#202030");
      eye(e.r * .3, -2, 3, "#202030");
    }

    function drawWraith(e, body) {
      // Geist mit wehendem Schweif
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, -2, e.r, Math.PI, 0);
      for (let i = 0; i <= 6; i++) {
        const x = e.r - i * (e.r * 2 / 6);
        const y = e.r + Math.sin(e.phase * 8 + i) * 4 + (i % 2 ? 4 : 0);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = "#e9ddff";
      ctx.shadowBlur = 10;
      eye(-e.r * .35, -3, 3.2, "#f4ecff");
      eye(e.r * .35, -3, 3.2, "#f4ecff");
    }

    function drawBrute(e, body) {
      // gepanzerter Koloss mit Hörnern
      ctx.fillStyle = "#8a4c40";
      ctx.beginPath();
      ctx.moveTo(-e.r * .7, -e.r * .6);
      ctx.lineTo(-e.r * 1.05, -e.r * 1.25);
      ctx.lineTo(-e.r * .3, -e.r * .9);
      ctx.moveTo(e.r * .7, -e.r * .6);
      ctx.lineTo(e.r * 1.05, -e.r * 1.25);
      ctx.lineTo(e.r * .3, -e.r * .9);
      ctx.fill();
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, 0, e.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(0, 0, 0, .35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, e.r * .7, .2, Math.PI - .2);
      ctx.stroke();
      ctx.fillStyle = "#202030";
      ctx.fillRect(-e.r * .5, -e.r * .3, e.r * .35, 4);
      ctx.fillRect(e.r * .15, -e.r * .3, e.r * .35, 4);
    }

    function drawBoss(e, body) {
      const pulse = 1 + Math.sin(e.phase * 3) * .06;
      const rage = e.enraged;

      // dunkle Aura
      const aura = ctx.createRadialGradient(0, 0, e.r * .6, 0, 0, e.r * 2.3 * pulse);
      aura.addColorStop(0, rage ? "rgba(255, 40, 90, .45)" : "rgba(216, 91, 136, .35)");
      aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 2.3 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Stacheln
      const spikes = 12;
      ctx.fillStyle = rage ? "#3a0d1c" : "#2a1022";
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = i * Math.PI / spikes + e.phase * .4;
        const r = i % 2 === 0 ? e.r * 1.45 * pulse : e.r * .95;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();

      // Hörner
      ctx.fillStyle = "#e8dcef";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * e.r * .45, -e.r * .7);
        ctx.quadraticCurveTo(side * e.r * 1.25, -e.r * 1.3, side * e.r * .95, -e.r * 1.75);
        ctx.quadraticCurveTo(side * e.r * .95, -e.r * 1.1, side * e.r * .15, -e.r * .85);
        ctx.fill();
      }

      // Körper
      const bodyGradient = ctx.createRadialGradient(0, -e.r * .3, e.r * .2, 0, 0, e.r);
      bodyGradient.addColorStop(0, e.hitFlash > 0 ? "#ffffff" : (rage ? "#ff4d7d" : body));
      bodyGradient.addColorStop(1, "#2b0a18");
      ctx.fillStyle = bodyGradient;
      ctx.shadowBlur = 30;
      ctx.shadowColor = rage ? "#ff2d5f" : "#d85b88";
      ctx.beginPath();
      ctx.arc(0, 0, e.r, 0, Math.PI * 2);
      ctx.fill();

      // glühende Schlitzaugen
      ctx.shadowBlur = 18;
      ctx.shadowColor = "#ffe14d";
      ctx.fillStyle = rage ? "#fff27a" : "#ffd23d";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * e.r * .12, -e.r * .2);
        ctx.lineTo(side * e.r * .62, -e.r * .38);
        ctx.lineTo(side * e.r * .5, -e.r * .08);
        ctx.closePath();
        ctx.fill();
      }

      // Maul mit Zähnen
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#0b0208";
      ctx.beginPath();
      ctx.moveTo(-e.r * .55, e.r * .25);
      ctx.quadraticCurveTo(0, e.r * (rage ? .95 : .75), e.r * .55, e.r * .25);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#f1e6ea";
      for (let i = 0; i < 5; i++) {
        const x = -e.r * .42 + i * e.r * .21;
        ctx.beginPath();
        ctx.moveTo(x - 4, e.r * .28);
        ctx.lineTo(x + 4, e.r * .28);
        ctx.lineTo(x, e.r * .45);
        ctx.fill();
      }
    }

    function drawEnemy(e) {
      ctx.save();
      ctx.translate(e.x, e.y);

      const body = e.hitFlash > 0 ? "white" : e.color;
      ctx.shadowBlur = 15;
      ctx.shadowColor = e.color;

      if (e.type === "slime") drawSlime(e, body);
      else if (e.type === "wraith") drawWraith(e, body);
      else if (e.type === "brute") drawBrute(e, body);
      else drawBoss(e, body);

      ctx.restore();

      if (e.type !== "boss" && e.hp < e.maxHp) {
        ctx.fillStyle = "#30303c";
        ctx.fillRect(e.x - 21, e.y - e.r - 14, 42, 5);
        ctx.fillStyle = "#e56d8d";
        ctx.fillRect(e.x - 21, e.y - e.r - 14, 42 * Math.max(0, e.hp / e.maxHp), 5);
      }
    }

    function drawProjectiles() {
      for (const p of projectiles) {
        ctx.fillStyle = p.color;
        ctx.shadowBlur = 18;
        ctx.shadowColor = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    function drawParticles() {
      for (const p of particles) {
        ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    function render() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#090b12";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, ox, oy);
      ctx.save();

      if (cameraShake > 0) {
        ctx.translate(rand(-cameraShake, cameraShake), rand(-cameraShake, cameraShake));
        cameraShake *= .85;
        if (cameraShake < .2) cameraShake = 0;
      }

      drawRoom();
      for (const enemy of enemies) drawEnemy(enemy);
      drawProjectiles();
      drawParticles();
      drawPlayer();

      ctx.restore();
    }

    /* ---------- Ablauf ---------- */

    function update(dt) {
      time += dt;

      if (state !== "playing") {
        updateParticles(dt);
        return;
      }

      movePlayer(dt);
      if (state !== "playing") return;

      updateEnemies(dt);
      updateProjectiles(dt);
      updateParticles(dt);

      checkRoom();
      updateHUD();
    }

    function showIntro() {
      state = "menu";

      showPanel(`
        <h1>ECHOES</h1>
        <div class="zuno-ev-subtitle">OF THE VOID</div>
        <p>Ein uralter Dungeon erwacht.<br>Fünf Räume. Unzählige Gefahren.<br>Ein Wächter wartet in der Dunkelheit.</p>
        <p>
          <b>WASD / Pfeile</b> – Bewegen<br>
          <b>Leertaste</b> – Angreifen<br>
          <b>Shift</b> – Ausweichen<br>
          <b>Q</b> – Heiltrank
        </p>
        <button type="button" class="zuno-ev-main" data-ev="start">DUNGEON BETRETEN · ${GAME_COSTS.echoes} XP</button>
        <p class="zuno-ev-error" data-ev="error" role="alert"></p>
      `);

      bind("start", tryStart);
    }

    function tryStart() {
      if (!payRound("echoes", panel.querySelector('[data-ev="error"]'))) return;
      startRun();
    }

    function startRun() {
      room = 1;
      score = 0;
      coins = 0;
      level = 1;
      xp = 0;
      xpNeeded = 100;
      potions = 2;

      Object.assign(player, {
        hp: 100, maxHp: 100, speed: 190, damage: 25, attackRange: 68,
        attackCooldown: 0, dashCooldown: 0, dashTime: 0, invulnerable: 1,
        facingX: 1, facingY: 0, attackAnimation: 0
      });

      ui("bossname").textContent = "THE VOID KEEPER";
      generateRoom();

      state = "playing";
      hidePanel();
      updateHUD();
    }

    function endGame(won) {
      state = won ? "won" : "dead";
      saveHighscore("echoes", score);

      showPanel(`
        <h1 class="zuno-ev-end">${won ? "VICTORY" : "GAME OVER"}</h1>
        <p>${won
          ? "Der Void Keeper wurde besiegt. Der Dungeon ist endlich still."
          : "Die Dunkelheit hat dich verschlungen. Doch der Dungeon wartet."}</p>
        <div class="zuno-ev-points">${score} POINTS</div>
        <p>Erreichte Räume: ${room} / 5<br>Level: ${level}<br>Gesammelte Münzen: ${coins}</p>
        <button type="button" class="zuno-ev-main" data-ev="start">ERNEUT SPIELEN · ${GAME_COSTS.echoes} XP</button>
        <button type="button" class="zuno-ev-main zuno-ev-muted" data-ev="close">Zurück zur Arcade</button>
        <p class="zuno-ev-error" data-ev="error" role="alert"></p>
      `);

      bind("start", tryStart);
      bind("close", closeGame);
    }

    function togglePause() {
      if (state === "playing") {
        state = "paused";

        showPanel(`
          <h2>PAUSE</h2>
          <p>Der Dungeon wartet auf dich.</p>
          <button type="button" class="zuno-ev-main" data-ev="resume">WEITERSPIELEN</button>
          <button type="button" class="zuno-ev-main zuno-ev-muted" data-ev="quit">HAUPTMENÜ</button>
        `);

        bind("resume", togglePause);
        bind("quit", showIntro);
      } else if (state === "paused") {
        state = "playing";
        hidePanel();
      }
    }

    function processActions() {
      if (state !== "playing") return;

      if (isDown(" ") && !attackPressed) attackPressed = true;
      else if (!isDown(" ")) attackPressed = false;

      if (isDown("shift") && !dashPressed) dashPressed = true;
      if (!isDown("shift")) dashPressed = false;

      if (isDown("q") && !potionPressed) potionPressed = true;
      else if (!isDown("q")) potionPressed = false;
    }

    function loop(timestamp) {
      if (stopped) return;

      const dt = Math.min((timestamp - last) / 1000 || 0, .033);
      last = timestamp;

      processActions();
      update(dt);
      render();

      frame = requestAnimationFrame(loop);
    }

    resize();
    updateHUD();
    showIntro();
    frame = requestAnimationFrame(loop);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
    };
  }

    /* =========================================
     RICHTIGE ANTWORT ANIMIEREN
  ========================================= */

  window.showCorrectAnimation = function() {
    const target = document.querySelector(".word-card");
    if (!target) return;

    target.classList.remove("zuno-correct");
    void target.offsetWidth;
    target.classList.add("zuno-correct");

    setTimeout(() => target.classList.remove("zuno-correct"), 600);
  };

  /* =========================================
     INITIALISIERUNG
  ========================================= */

  function initialize() {
    injectGameStyles();
    createArcade();

    const originalUpdateDashboard = window.updateDashboard;

    if (
      typeof originalUpdateDashboard === "function" &&
      !originalUpdateDashboard._zunoWrapped
    ) {
      const wrappedUpdateDashboard = function(...args) {
        const result = originalUpdateDashboard.apply(this, args);
        renderGameCards();
        return result;
      };

      wrappedUpdateDashboard._zunoWrapped = true;
      window.updateDashboard = wrappedUpdateDashboard;
    }

    renderGameCards();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }

})();
