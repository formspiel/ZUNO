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

  function createOverlay(game) {
    closeGame();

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
    memory: startMemory,
    starfall: startStarfall,
    echoes: startEchoes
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


    if (id === "snake") startSnake();
if (id === "reaction") startReaction();
if (id === "memory") startMemory();
if (id === "starfall") startStarfall();
if (id === "echoes") startEchoes();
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
   STARFALL
   90-second space survival
========================================= */

function startStarfall() {
  const W = 520;
  const H = 340;
  const DURATION = 90;

  stage().classList.remove("zuno-snake-stage");
  stage().innerHTML = `
    <div class="zuno-space-game">
      <canvas id="starfallCanvas" width="${W}" height="${H}"
        aria-label="STARFALL Weltraumspiel"></canvas>
      <div class="zuno-game-hint">
        Bewege dein Schiff mit WASD, Pfeiltasten oder Touch.
      </div>
    </div>
  `;

  actions(`
    <button type="button" id="starfallPause">Pause</button>
    <button type="button" class="secondary" id="starfallExit">Beenden</button>
  `);

  const canvas = document.getElementById("starfallCanvas");
  const ctx = canvas.getContext("2d");

  let player = { x: W / 2, y: H - 55, r: 12, speed: 4.2 };
  let stars = [];
  let asteroids = [];
  let particles = [];
  let keys = {};
  let score = 0;
  let lives = 3;
  let elapsed = 0;
  let paused = false;
  let ended = false;
  let lastTime = performance.now();
  let frame = null;
  let pointerActive = false;
  let target = null;
  let invulnerable = 0;

  const backgroundStars = Array.from({ length: 65 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: randomBetween(.5, 2),
    speed: randomBetween(.2, .8)
  }));

  function spawnStar() {
    stars.push({
      x: randomBetween(18, W - 18),
      y: -15,
      r: 7,
      speed: randomBetween(2.0, 3.2)
    });
  }

  function spawnAsteroid() {
    const radius = randomBetween(10, 19);
    asteroids.push({
      x: randomBetween(radius, W - radius),
      y: -radius,
      r: radius,
      speed: randomBetween(2.0, 3.4),
      rotation: Math.random() * Math.PI,
      spin: randomBetween(-.04, .04)
    });
  }

  function drawBackground(dt) {
    const gradient = ctx.createLinearGradient(0, 0, W, H);
    gradient.addColorStop(0, "#111026");
    gradient.addColorStop(1, "#21194a");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    backgroundStars.forEach(s => {
      s.y += s.speed * dt * .06;
      if (s.y > H) {
        s.y = 0;
        s.x = Math.random() * W;
      }

      ctx.globalAlpha = .35 + s.size * .2;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (invulnerable > 0) {
      ctx.globalAlpha = .45 + Math.sin(elapsed * 20) * .25;
    }

    ctx.shadowColor = "#c9ef9a";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#c9ef9a";
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.lineTo(13, 13);
    ctx.lineTo(0, 8);
    ctx.lineTo(-13, 13);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#7d69e8";
    ctx.beginPath();
    ctx.arc(0, 1, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawAsteroid(a) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rotation);
    ctx.fillStyle = "#817b9b";
    ctx.strokeStyle = "#b5aacd";
    ctx.lineWidth = 2;

    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const angle = i / 9 * Math.PI * 2;
      const radius = a.r * (i % 2 ? .82 : 1);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawStar(s) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.shadowColor = "#c9ef9a";
    ctx.shadowBlur = 15;
    ctx.fillStyle = "#d9ffa7";
    ctx.beginPath();

    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + i * Math.PI / 5;
      const radius = i % 2 === 0 ? s.r : s.r * .42;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawHUD() {
    ctx.fillStyle = "rgba(10,8,28,.65)";
    ctx.fillRect(12, 12, 190, 48);

    ctx.fillStyle = "#fff";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(`STARS  ${score}`, 24, 32);

    ctx.fillStyle = "#c9ef9a";
    ctx.fillText(`LIVES  ${"♥ ".repeat(lives)}`, 24, 51);

    ctx.textAlign = "right";
    ctx.fillStyle = "#fff";
    ctx.fillText(`${Math.max(0, Math.ceil(DURATION - elapsed))}s`, W - 18, 30);
    ctx.textAlign = "left";
  }

  function finish(success) {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(frame);

    const record = saveHighscore("starfall", score);
    message(
      success
        ? `Zeit geschafft! Du hast ${score} Sterne gesammelt.`
        : `Dein Flug ist beendet. Gesammelte Sterne: ${score}.`
    );
    updateRecordMessage(record);

    actions(`
      <button type="button" id="starfallAgain">Nochmal spielen · 200 XP</button>
      <button type="button" class="secondary" id="starfallClose">Schließen</button>
    `);

    bindAction("starfallAgain", () => startGame("starfall"));
    bindAction("starfallClose", closeGame);

    animateStage(success ? "zuno-game-success" : "zuno-game-shake");
  }

  function hitPlayer() {
    if (invulnerable > 0) return;

    lives--;
    invulnerable = 1.4;
    animateStage("zuno-game-shake");

    if (lives <= 0) finish(false);
  }

  function update(dt) {
    elapsed += dt;
    invulnerable = Math.max(0, invulnerable - dt);

    let dx = 0;
    let dy = 0;

    if (keys.ArrowLeft || keys.a) dx--;
    if (keys.ArrowRight || keys.d) dx++;
    if (keys.ArrowUp || keys.w) dy--;
    if (keys.ArrowDown || keys.s) dy++;

    if (pointerActive && target) {
      const vx = target.x - player.x;
      const vy = target.y - player.y;
      const distance = Math.hypot(vx, vy);

      if (distance > 4) {
        player.x += vx / distance * player.speed * 1.5;
        player.y += vy / distance * player.speed * 1.5;
      }
    } else {
      const length = Math.hypot(dx, dy) || 1;
      player.x += dx / length * player.speed * 60 * dt;
      player.y += dy / length * player.speed * 60 * dt;
    }

    player.x = Math.max(18, Math.min(W - 18, player.x));
    player.y = Math.max(24, Math.min(H - 18, player.y));

    if (Math.random() < dt * 1.5) spawnStar();
    if (Math.random() < dt * 1.05) spawnAsteroid();

    stars.forEach(s => s.y += s.speed * 60 * dt);
    asteroids.forEach(a => {
      a.y += a.speed * 60 * dt;
      a.rotation += a.spin;
    });

    stars = stars.filter(s => s.y < H + 20);
    asteroids = asteroids.filter(a => a.y < H + 30);

    stars = stars.filter(s => {
      if (Math.hypot(s.x - player.x, s.y - player.y) < s.r + player.r) {
        score += 10;
        return false;
      }
      return true;
    });

    asteroids.forEach(a => {
      if (Math.hypot(a.x - player.x, a.y - player.y) < a.r + player.r - 3) {
        a.y = H + 100;
        hitPlayer();
      }
    });

    if (elapsed >= DURATION) finish(true);
  }

  function draw(dt) {
    drawBackground(dt);
    stars.forEach(drawStar);
    asteroids.forEach(drawAsteroid);
    drawPlayer();
    drawHUD();
  }

  function loop(now) {
    if (ended || paused || !canvas.isConnected) return;

    const dt = Math.min((now - lastTime) / 1000, .04);
    lastTime = now;

    update(dt);
    draw(dt);

    if (!ended && !paused) frame = requestAnimationFrame(loop);
  }

  function keyDown(event) {
    if ([
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
      " ", "w", "a", "s", "d"
    ].includes(event.key)) event.preventDefault();

    keys[event.key] = true;
  }

  function keyUp(event) {
    keys[event.key] = false;
  }

  function pointerMove(event) {
    const rect = canvas.getBoundingClientRect();
    target = {
      x: (event.clientX - rect.left) * W / rect.width,
      y: (event.clientY - rect.top) * H / rect.height
    };
  }

  function pointerDown(event) {
    pointerActive = true;
    canvas.setPointerCapture?.(event.pointerId);
    pointerMove(event);
  }

  function pointerUp() {
    pointerActive = false;
  }

  function togglePause() {
    if (ended) return;
    paused = !paused;

    const button = document.getElementById("starfallPause");
    if (button) button.textContent = paused ? "Fortsetzen" : "Pause";

    if (paused) {
      cancelAnimationFrame(frame);
      message("Spiel pausiert.");
      draw(0);
      ctx.fillStyle = "rgba(10,8,28,.72)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText("PAUSE", W / 2, H / 2);
      ctx.textAlign = "left";
    } else {
      message("");
      lastTime = performance.now();
      frame = requestAnimationFrame(loop);
    }
  }

  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", pointerUp);

  bindAction("starfallPause", togglePause);
  bindAction("starfallExit", closeGame);

  info("Sammle Sterne. Weiche Asteroiden aus.");
  message("");

  activeCleanup = () => {
    ended = true;
    cancelAnimationFrame(frame);
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointerdown", pointerDown);
    canvas.removeEventListener("pointermove", pointerMove);
    canvas.removeEventListener("pointerup", pointerUp);
    canvas.removeEventListener("pointercancel", pointerUp);
  };

  frame = requestAnimationFrame(loop);
}


/* =========================================
   ECHOES OF THE VOID
   Five-room dungeon adventure
========================================= */

function startEchoes() {
  const W = 520;
  const H = 340;

  stage().classList.remove("zuno-snake-stage");
  stage().innerHTML = `
    <div class="zuno-echoes-game">
      <canvas id="echoesCanvas" width="${W}" height="${H}"
        aria-label="Echoes of the Void Dungeon"></canvas>
      <div class="zuno-game-hint">
        WASD / Pfeile: Bewegen · Leertaste: Angriff · Shift: Dash · Q: Trank
      </div>
    </div>
  `;

  actions(`
    <button type="button" id="echoAttack">Angriff</button>
    <button type="button" class="secondary" id="echoDash">Dash</button>
    <button type="button" class="secondary" id="echoPotion">Trank · 2</button>
    <button type="button" class="secondary" id="echoPause">Pause</button>
  `);

  const canvas = document.getElementById("echoesCanvas");
  const ctx = canvas.getContext("2d");

  const player = {
    x: W / 2,
    y: H - 65,
    r: 11,
    hp: 100,
    maxHp: 100,
    speed: 2.8,
    facing: { x: 0, y: -1 },
    attackCooldown: 0,
    dashCooldown: 0,
    invulnerable: 0,
    potions: 2
  };

  let room = 1;
  let enemies = [];
  let particles = [];
  let keys = {};
  let running = true;
  let paused = false;
  let completed = false;
  let interval = null;
  let attackFlash = 0;
  let touchTarget = null;

  const roomNames = [
    "The Forgotten Gate",
    "Hall of Whispers",
    "The Hollow",
    "Crystal Depths",
    "The Void Throne"
  ];

  function createRoom() {
    enemies = [];

    player.x = W / 2;
    player.y = H - 65;

    if (room < 5) {
      const count = room + 1;

      for (let i = 0; i < count; i++) {
        enemies.push({
          x: randomBetween(70, W - 70),
          y: randomBetween(65, 155),
          r: 12,
          hp: 2 + Math.floor(room / 2),
          maxHp: 2 + Math.floor(room / 2),
          speed: 0.65 + room * .12,
          damage: 8,
          boss: false,
          hitFlash: 0
        });
      }
    } else {
      enemies.push({
        x: W / 2,
        y: 95,
        r: 29,
        hp: 18,
        maxHp: 18,
        speed: 0.85,
        damage: 16,
        boss: true,
        hitFlash: 0
      });
    }

    info(`Raum ${room} / 5 · ${roomNames[room - 1]}`);
  }

  function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, "#171329");
    gradient.addColorStop(1, "#292044");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(201,239,154,.055)";
    ctx.lineWidth = 1;

    for (let x = 20; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    for (let y = 20; y < H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(201,239,154,.28)";
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, W - 24, H - 24);
  }

  function drawHealthBar(x, y, width, hp, maxHp, color) {
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.fillRect(x - width / 2, y, width, 5);
    ctx.fillStyle = color;
    ctx.fillRect(x - width / 2, y, width * Math.max(0, hp / maxHp), 5);
  }

  function drawPlayer() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (player.invulnerable > 0) ctx.globalAlpha = .5;

    ctx.shadowColor = "#c9ef9a";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#c9ef9a";
    ctx.beginPath();
    ctx.arc(0, 0, player.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#6351c7";
    ctx.beginPath();
    ctx.arc(player.facing.x * 5, player.facing.y * 5, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawHealthBar(
      player.x,
      player.y + 18,
      38,
      player.hp,
      player.maxHp,
      "#c9ef9a"
    );
  }

  function drawEnemies() {
    enemies.forEach(enemy => {
      ctx.save();
      ctx.translate(enemy.x, enemy.y);

      ctx.shadowColor = enemy.boss ? "#ff8b68" : "#a99bf5";
      ctx.shadowBlur = enemy.boss ? 20 : 10;
      ctx.fillStyle = enemy.hitFlash > 0 ? "#fff" :
        enemy.boss ? "#9b526d" : "#7966b8";

      ctx.beginPath();
      ctx.arc(0, 0, enemy.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(-4, -2, 2, 0, Math.PI * 2);
      ctx.arc(4, -2, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawHealthBar(
        enemy.x,
        enemy.y - enemy.r - 10,
        enemy.boss ? 70 : 30,
        enemy.hp,
        enemy.maxHp,
        enemy.boss ? "#ff8b68" : "#a99bf5"
      );
    });
  }

  function drawHUD() {
    ctx.fillStyle = "rgba(10,8,28,.75)";
    ctx.fillRect(20, 20, 180, 36);

    ctx.fillStyle = "#fff";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText(`ROOM ${room} / 5`, 32, 43);

    if (room === 5) {
      ctx.fillStyle = "#ff8b68";
      ctx.fillText("BOSS", 135, 43);
    }

    ctx.fillStyle = "#c9ef9a";
    ctx.fillText(`POTIONS ${player.potions}`, W - 115, 43);
  }

  function draw() {
    drawBackground();
    drawEnemies();
    drawPlayer();
    drawHUD();

    if (attackFlash > 0) {
      ctx.strokeStyle = "rgba(201,239,154,.8)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(
        player.x + player.facing.x * 25,
        player.y + player.facing.y * 25,
        24,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
  }

  function endGame(won) {
    if (!running) return;

    running = false;
    clearInterval(interval);

    const record = saveHighscore("echoes", won ? 5 : room);
    message(
      won
        ? "Der Void-Boss ist besiegt. Du hast alle fünf Räume geschafft!"
        : `Dein Abenteuer endet in Raum ${room} von 5.`
    );
    updateRecordMessage(record);

    animateStage(won ? "zuno-game-success" : "zuno-game-shake");

    actions(`
      <button type="button" id="echoAgain">Neue Runde · 500 XP</button>
      <button type="button" class="secondary" id="echoClose">Schließen</button>
    `);

    bindAction("echoAgain", () => startGame("echoes"));
    bindAction("echoClose", closeGame);
  }

  function attack() {
    if (!running || paused || player.attackCooldown > 0) return;

    player.attackCooldown = .42;
    attackFlash = .15;

    let hit = false;

    enemies.forEach(enemy => {
      const dx = enemy.x - player.x;
      const dy = enemy.y - player.y;
      const distance = Math.hypot(dx, dy);

      const dot =
        (dx * player.facing.x + dy * player.facing.y) /
        Math.max(1, distance);

      if (distance < (enemy.boss ? 65 : 48) && dot > -.25) {
        enemy.hp--;
        enemy.hitFlash = .12;
        hit = true;

        for (let i = 0; i < 5; i++) {
          particles.push({
            x: enemy.x,
            y: enemy.y,
            vx: randomBetween(-2, 2),
            vy: randomBetween(-2, 2),
            life: .35
          });
        }
      }
    });

    if (hit) animateStage("zuno-game-success");
    enemies = enemies.filter(enemy => enemy.hp > 0);

    if (enemies.length === 0) {
      if (room === 5) {
        endGame(true);
      } else {
        room++;
        createRoom();
        message(`Raum ${room - 1} geschafft! Weiter geht's.`);
      }
    }
  }

  function dash() {
    if (!running || paused || player.dashCooldown > 0) return;

    player.x += player.facing.x * 65;
    player.y += player.facing.y * 65;
    player.x = Math.max(28, Math.min(W - 28, player.x));
    player.y = Math.max(35, Math.min(H - 35, player.y));
    player.dashCooldown = 1.3;
    player.invulnerable = .25;
  }

  function usePotion() {
    if (!running || paused || player.potions <= 0) return;
    if (player.hp >= player.maxHp) return;

    player.potions--;
    player.hp = Math.min(player.maxHp, player.hp + 35);
    message("Heiltrank verwendet.");
  }

  function update() {
    if (!running || paused) return;

    player.attackCooldown = Math.max(0, player.attackCooldown - .033);
    player.dashCooldown = Math.max(0, player.dashCooldown - .033);
    player.invulnerable = Math.max(0, player.invulnerable - .033);
    attackFlash = Math.max(0, attackFlash - .033);

    let dx = 0;
    let dy = 0;

    if (keys.ArrowLeft || keys.a) dx--;
    if (keys.ArrowRight || keys.d) dx++;
    if (keys.ArrowUp || keys.w) dy--;
    if (keys.ArrowDown || keys.s) dy++;

    if (touchTarget) {
      const vx = touchTarget.x - player.x;
      const vy = touchTarget.y - player.y;
      const distance = Math.hypot(vx, vy);

      if (distance > 8) {
        dx = vx / distance;
        dy = vy / distance;
      } else {
        touchTarget = null;
      }
    }

    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      dx /= length;
      dy /= length;

      player.x += dx * player.speed;
      player.y += dy * player.speed;

      player.facing = { x: dx, y: dy };
    }

    player.x = Math.max(28, Math.min(W - 28, player.x));
    player.y = Math.max(35, Math.min(H - 35, player.y));

    enemies.forEach(enemy => {
      enemy.hitFlash = Math.max(0, enemy.hitFlash - .033);

      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.hypot(dx, dy) || 1;

      if (distance > player.r + enemy.r + 4) {
        enemy.x += dx / distance * enemy.speed;
        enemy.y += dy / distance * enemy.speed;
      } else if (player.invulnerable <= 0) {
        player.hp -= enemy.damage * .033;
        player.invulnerable = .25;
      }
    });

    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.life -= .033;
    });

    particles = particles.filter(p => p.life > 0);

    if (player.hp <= 0) {
      player.hp = 0;
      endGame(false);
      return;
    }

    draw();
  }

  function keyDown(event) {
    const key = event.key.toLowerCase();

    if ([
      "arrowup", "arrowdown", "arrowleft", "arrowright",
      " ", "shift", "q"
    ].includes(key)) event.preventDefault();

    keys[key] = true;

    if (event.repeat) return;

    if (key === " " || key === "enter") attack();
    if (key === "shift") dash();
    if (key === "q") usePotion();
  }

  function keyUp(event) {
    keys[event.key.toLowerCase()] = false;
  }

  function pointerMove(event) {
    const rect = canvas.getBoundingClientRect();
    touchTarget = {
      x: (event.clientX - rect.left) * W / rect.width,
      y: (event.clientY - rect.top) * H / rect.height
    };
  }

  function pointerDown(event) {
    canvas.setPointerCapture?.(event.pointerId);
    pointerMove(event);
  }

  function togglePause() {
    if (!running) return;

    paused = !paused;
    const button = document.getElementById("echoPause");
    if (button) button.textContent = paused ? "Fortsetzen" : "Pause";

    message(paused ? "Spiel pausiert." : "");
    draw();

    if (paused) {
      ctx.fillStyle = "rgba(10,8,28,.72)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText("PAUSE", W / 2, H / 2);
      ctx.textAlign = "left";
    }
  }

  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);

  bindAction("echoAttack", attack);
  bindAction("echoDash", dash);
  bindAction("echoPotion", usePotion);
  bindAction("echoPause", togglePause);

  createRoom();
  draw();

  interval = setInterval(update, 33);

  activeCleanup = () => {
    running = false;
    clearInterval(interval);
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointerdown", pointerDown);
    canvas.removeEventListener("pointermove", pointerMove);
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
