(() => {
  "use strict";

  // --- DOM Elements ---
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const hud = document.getElementById("hud");
  const scoreValue = document.getElementById("scoreValue");
  const roundValue = document.getElementById("roundValue");
  const timerValue = document.getElementById("timerValue");
  const windArrow = document.getElementById("windArrow");
  const windValue = document.getElementById("windValue");
  const windMeterFill = document.getElementById("windMeterFill");
  const arrowsLeftEl = document.getElementById("arrowsLeft");
  const pauseBtn = document.getElementById("pauseBtn");
  const muteBtn = document.getElementById("muteBtn");

  const aimReadout = document.getElementById("powerControlBar");
  const powerSlider = document.getElementById("powerSlider");
  const powerPctEl = document.getElementById("powerPct");
  const angleDegEl = document.getElementById("angleDeg");

  const startScreen = document.getElementById("startScreen");
  const instructionsScreen = document.getElementById("instructionsScreen");
  const exitScreen = document.getElementById("exitScreen");
  const pauseScreen = document.getElementById("pauseScreen");
  const gameOverScreen = document.getElementById("gameOverScreen");
  const startBtn = document.getElementById("startBtn");
  const instructionsBtn = document.getElementById("instructionsBtn");
  const closeInstructionsBtn = document.getElementById("closeInstructionsBtn");
  const exitBtn = document.getElementById("exitBtn");
  const reopenMenuBtn = document.getElementById("reopenMenuBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  const pauseRestartBtn = document.getElementById("pauseRestartBtn");
  const pauseMenuBtn = document.getElementById("pauseMenuBtn");
  const restartBtn = document.getElementById("restartBtn");
  const endMenuBtn = document.getElementById("endMenuBtn");
  const levelButtons = document.querySelectorAll(".level-btn");

  const bestScoreStart = document.getElementById("bestScoreStart");
  const bestScoreEnd = document.getElementById("bestScoreEnd");
  const finalScoreEl = document.getElementById("finalScore");
  const finalBullseyesEl = document.getElementById("finalBullseyes");
  const finalTitleEl = document.getElementById("finalTitle");
  const endBadgeEl = document.getElementById("endBadge");
  const endSubtitleEl = document.getElementById("endSubtitle");

  // --- Constants ---
  const TOTAL_ROUNDS = 6;
  const ARROWS_PER_ROUND = 3;
  const ROUND_TIME = 45; // seconds per round
  const GRAVITY = 520; // px/s^2
  const MAX_POWER = 920; // px/s
  const MAX_DRAG_DIST = 160;
  const STORAGE_KEY = "archery_wind_best_score";
  const UNLOCK_KEY = "archery_wind_unlocked_level";

  // --- Audio Synthesizer (Web Audio API, no external assets) ---
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    }

    playTone(freq, duration, type = "sine", gainVal = 0.12, slideTo = null) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    release() {
      this.playTone(240, 0.14, "triangle", 0.16, 95);
    }

    hitTarget(isBullseye) {
      this.playTone(130, 0.1, "sine", 0.2, 60);
      if (isBullseye) {
        setTimeout(() => this.playTone(587.33, 0.16, "sine", 0.14), 40);
        setTimeout(() => this.playTone(880, 0.28, "sine", 0.14), 120);
      }
    }

    hitGround() {
      this.playTone(90, 0.12, "triangle", 0.12, 45);
    }

    victory() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.22, "sine", 0.12), i * 90);
      });
    }

    gameOver() {
      [300, 240, 180].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.22, "triangle", 0.12), i * 110);
      });
    }
  }

  const sfx = new SoundFX();

  // --- Game State ---
  let width = 0;
  let height = 0;
  let groundY = 0;

  let gameState = "MENU"; // MENU, AIMING, FLYING, PAUSED, ROUND_END, GAME_OVER
  let stateBeforePause = "AIMING";
  let selectedStartLevel = 1;
  let score = 0;
  let bullseyes = 0;
  let round = 1;
  let arrowsLeft = ARROWS_PER_ROUND;
  let roundTimer = ROUND_TIME;
  let bestScore = Number(localStorage.getItem(STORAGE_KEY) || 0);
  let unlockedLevel = Math.max(1, Math.min(TOTAL_ROUNDS, Number(localStorage.getItem(UNLOCK_KEY) || 1)));

  // Wind in px/s^2 horizontal acceleration (positive = blowing right, negative = blowing left)
  let windAccel = 0;
  let windDisplaySpeed = 0; // m/s for UI

  // Archer position
  const archer = { x: 120, y: 0 };

  // Targets (supports multiple targets in higher levels)
  let targets = [];

  // Active & stuck arrows
  let activeArrow = null;
  let stuckArrows = [];

  // Drag & keyboard aiming
  let isDragging = false;
  let dragStart = { x: 0, y: 0 };
  let dragCurrent = { x: 0, y: 0 };
  let aimVelocity = { vx: 0, vy: 0 };
  let kbAngleDeg = 22;
  let kbPowerPct = 65;

  // Visuals
  let clouds = [];
  let trees = [];
  let windParticles = [];
  let hitPopups = [];
  let burstParticles = [];
  let grassBlades = [];
  let skyGradient = null;
  let groundGradient = null;

  // --- Resize & Environment Setup ---
  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * window.devicePixelRatio;
    canvas.height = height * window.devicePixelRatio;
    ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);

    groundY = height - Math.max(85, height * 0.14);
    archer.x = Math.max(85, Math.min(150, width * 0.12));
    archer.y = groundY - 48;

    skyGradient = ctx.createLinearGradient(0, 0, 0, groundY);
    skyGradient.addColorStop(0, "#1e3a8a");
    skyGradient.addColorStop(0.55, "#3b82f6");
    skyGradient.addColorStop(1, "#bae6fd");

    groundGradient = ctx.createLinearGradient(0, groundY, 0, height);
    groundGradient.addColorStop(0, "#15803d");
    groundGradient.addColorStop(1, "#064e3b");

    initEnvironment();
    if (gameState !== "MENU") {
      positionTargetForRound();
    }
  }

  function initEnvironment() {
    clouds = Array.from({ length: 6 }, () => ({
      x: Math.random() * width,
      y: 40 + Math.random() * (groundY * 0.38),
      scale: 0.6 + Math.random() * 0.8,
      speed: 8 + Math.random() * 14,
    }));

    windParticles = Array.from({ length: 34 }, () => ({
      x: Math.random() * width,
      y: Math.random() * groundY,
      len: 12 + Math.random() * 24,
      alpha: 0.12 + Math.random() * 0.25,
      speedFactor: 0.7 + Math.random() * 0.6,
    }));

    grassBlades = Array.from({ length: Math.floor(width / 14) }, (_, i) => ({
      x: i * 14 + Math.random() * 8,
      h: 10 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
    }));

    trees = Array.from({ length: Math.max(5, Math.floor(width / 220)) }, (_, i) => ({
      x: 70 + i * (width / Math.max(5, Math.floor(width / 220))) + (Math.random() - 0.5) * 40,
      scale: 0.75 + Math.random() * 0.5,
      type: i % 2 === 0 ? "pine" : "oak",
      phase: Math.random() * Math.PI * 2,
    }));
  }

  function positionTargetForRound() {
    targets = [];
    const minX = Math.max(archer.x + 260, width * 0.48);
    const maxX = Math.min(width - 80, width * 0.88);
    const span = maxX - minX;

    if (round === 1) {
      targets.push({ x: minX + span * 0.15, baseY: groundY - 110, y: groundY - 110, radius: 48, moveAmp: 0, moveSpeed: 0, phase: 0 });
    } else if (round === 2) {
      // Level 2: Two stationary targets at different distances and heights requiring angle adjustment
      targets.push({ x: minX + span * 0.25, baseY: groundY - 90, y: groundY - 90, radius: 44, moveAmp: 0, moveSpeed: 0, phase: 0 });
      targets.push({ x: minX + span * 0.65, baseY: groundY - 175, y: groundY - 175, radius: 42, moveAmp: 0, moveSpeed: 0, phase: 0 });
    } else if (round === 3) {
      // Level 3: Shooting power challenge with near and far targets
      targets.push({ x: minX + span * 0.12, baseY: groundY - 115, y: groundY - 115, radius: 42, moveAmp: 12, moveSpeed: 1.3, phase: 0 });
      targets.push({ x: minX + span * 0.88, baseY: groundY - 135, y: groundY - 135, radius: 40, moveAmp: 20, moveSpeed: 1.5, phase: 1.0 });
    } else if (round === 4) {
      targets.push({ x: minX + span * 0.3, baseY: groundY - 105, y: groundY - 105, radius: 40, moveAmp: 0, moveSpeed: 0, phase: 0 });
      targets.push({ x: minX + span * 0.78, baseY: groundY - 155, y: groundY - 155, radius: 38, moveAmp: 22, moveSpeed: 1.6, phase: 1.2 });
    } else if (round === 5) {
      targets.push({ x: minX + span * 0.28, baseY: groundY - 135, y: groundY - 135, radius: 38, moveAmp: 26, moveSpeed: 1.8, phase: 0.4 });
      targets.push({ x: minX + span * 0.82, baseY: groundY - 165, y: groundY - 165, radius: 36, moveAmp: 32, moveSpeed: 2.1, phase: 2.0 });
    } else {
      // Level 6: 3 challenging targets
      targets.push({ x: minX + span * 0.2, baseY: groundY - 100, y: groundY - 100, radius: 36, moveAmp: 20, moveSpeed: 1.8, phase: 0 });
      targets.push({ x: minX + span * 0.56, baseY: groundY - 160, y: groundY - 160, radius: 35, moveAmp: 34, moveSpeed: 2.2, phase: 1.5 });
      targets.push({ x: minX + span * 0.92, baseY: groundY - 130, y: groundY - 130, radius: 34, moveAmp: 28, moveSpeed: 2.4, phase: 3.1 });
    }
  }

  function updateWindUI() {
    windDisplaySpeed = (windAccel / 15).toFixed(1);
    windValue.textContent = `${Math.abs(windDisplaySpeed)} m/s`;
    windArrow.textContent = windAccel >= 0 ? "→" : "←";

    const pct = Math.min(100, Math.round((Math.abs(windAccel) / 180) * 100));
    const color = pct > 65 ? "#ef4444" : pct > 35 ? "#f59e0b" : "#22c55e";
    windArrow.style.color = color;
    if (windMeterFill) {
      windMeterFill.style.width = `${pct}%`;
      windMeterFill.style.background = color;
    }
  }

  function rollWind() {
    if (round === 1) {
      // Calm wind for basic aiming
      windAccel = (Math.random() - 0.5) * 16;
    } else {
      const minWind = 15 + round * 16;
      const maxWind = 45 + round * 22;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const mag = minWind + Math.random() * (maxWind - minWind);
      windAccel = dir * mag;
    }
    updateWindUI();
  }

  function shiftWind() {
    const delta = (Math.random() - 0.5) * 65;
    const maxWind = 70 + round * 22;
    windAccel = Math.max(-maxWind, Math.min(maxWind, windAccel + delta));
    updateWindUI();
    spawnPopup(width * 0.5, 110, "WIND SHIFT!", "#bae6fd");
  }

  function updateHUD() {
    scoreValue.textContent = score;
    roundValue.textContent = `${round} / ${TOTAL_ROUNDS}`;
    timerValue.textContent = `${Math.ceil(roundTimer)}s`;
    timerValue.style.color = roundTimer <= 10 ? "#ef4444" : "#f8fafc";

    arrowsLeftEl.innerHTML = "";
    for (let i = 0; i < ARROWS_PER_ROUND; i++) {
      const pip = document.createElement("div");
      pip.className = "arrow-pip" + (i >= arrowsLeft ? " used" : "");
      arrowsLeftEl.appendChild(pip);
    }
  }

  // --- Match Flow ---
  function startMatch() {
    sfx.init();
    score = 0;
    bullseyes = 0;
    round = selectedStartLevel;
    arrowsLeft = ARROWS_PER_ROUND;
    roundTimer = ROUND_TIME;
    stuckArrows = [];
    hitPopups = [];
    burstParticles = [];
    activeArrow = null;

    startScreen.classList.add("hidden");
    pauseScreen.classList.add("hidden");
    gameOverScreen.classList.add("hidden");
    hud.classList.remove("hidden");
    aimReadout.classList.remove("hidden");

    positionTargetForRound();
    rollWind();
    updateHUD();
    gameState = "AIMING";
  }

  function togglePause() {
    if (gameState === "AIMING" || gameState === "FLYING") {
      stateBeforePause = gameState;
      gameState = "PAUSED";
      isDragging = false;
      aimReadout.classList.add("hidden");
      pauseScreen.classList.remove("hidden");
    } else if (gameState === "PAUSED") {
      pauseScreen.classList.add("hidden");
      gameState = stateBeforePause;
    }
  }

  function updateLevelButtons() {
    levelButtons.forEach((btn) => {
      const lvl = Number(btn.dataset.level);
      btn.disabled = lvl > unlockedLevel;
      btn.title = lvl > unlockedLevel ? `Complete Level ${lvl - 1} to unlock` : `Start at Level ${lvl}`;
    });
  }

  function returnToMenu() {
    gameState = "MENU";
    isDragging = false;
    activeArrow = null;
    hud.classList.add("hidden");
    aimReadout.classList.add("hidden");
    pauseScreen.classList.add("hidden");
    gameOverScreen.classList.add("hidden");
    bestScoreStart.textContent = bestScore;
    updateLevelButtons();
    startScreen.classList.remove("hidden");
  }

  function nextRoundOrEnd() {
    if (round >= TOTAL_ROUNDS) {
      endMatch(true);
      return;
    }
    round += 1;
    if (round > unlockedLevel) {
      unlockedLevel = round;
      localStorage.setItem(UNLOCK_KEY, String(unlockedLevel));
    }
    arrowsLeft = ARROWS_PER_ROUND;
    roundTimer = ROUND_TIME;
    stuckArrows = [];
    positionTargetForRound();
    rollWind();
    updateHUD();
    gameState = "AIMING";
  }

  function endMatch(isVictory) {
    gameState = "GAME_OVER";
    hud.classList.add("hidden");
    aimReadout.classList.add("hidden");

    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }

    finalScoreEl.textContent = score;
    finalBullseyesEl.textContent = bullseyes;
    bestScoreEnd.textContent = bestScore;

    if (isVictory) {
      sfx.victory();
      endBadgeEl.textContent = "VICTORY";
      endBadgeEl.style.color = "#22c55e";
      endSubtitleEl.classList.add("hidden");
      if (score >= 900) finalTitleEl.textContent = "Master Archer!";
      else if (score >= 500) finalTitleEl.textContent = "Sharp Shooter!";
      else finalTitleEl.textContent = "Range Cleared!";
    } else {
      sfx.gameOver();
      endBadgeEl.textContent = "GAME OVER";
      endBadgeEl.style.color = "#ef4444";
      finalTitleEl.textContent = "Time's Up!";
      endSubtitleEl.textContent = `You ran out of time on Round ${round}.`;
      endSubtitleEl.classList.remove("hidden");
    }

    gameOverScreen.classList.remove("hidden");
  }

  // --- Input Handling (Mouse & Touch) ---
  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  function onPointerDown(e) {
    if (gameState !== "AIMING") return;
    sfx.init();
    isDragging = true;
    const pos = getPointerPos(e);
    dragStart = { x: archer.x + 12, y: archer.y - 10 };
    dragCurrent = pos;
    updateAimFromDrag();
    aimReadout.classList.remove("hidden");
  }

  function onPointerMove(e) {
    if (!isDragging || gameState !== "AIMING") return;
    dragCurrent = getPointerPos(e);
    updateAimFromDrag();
  }

  function onPointerUp() {
    if (!isDragging || gameState !== "AIMING") return;
    isDragging = false;
    aimReadout.classList.add("hidden");

    const speed = Math.hypot(aimVelocity.vx, aimVelocity.vy);
    if (speed < 120) return; // Cancel tiny accidental clicks

    // Launch arrow
    arrowsLeft -= 1;
    updateHUD();
    sfx.release();

    activeArrow = {
      x: archer.x + 16,
      y: archer.y - 10,
      vx: aimVelocity.vx,
      vy: aimVelocity.vy,
      angle: Math.atan2(aimVelocity.vy, aimVelocity.vx),
      trail: [],
    };
    gameState = "FLYING";
  }

  function updateAimFromDrag() {
    // Pull back vector: from current pointer to dragStart
    let dx = dragStart.x - dragCurrent.x;
    let dy = dragStart.y - dragCurrent.y;
    const dist = Math.min(MAX_DRAG_DIST, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);

    const powerRatio = dist / MAX_DRAG_DIST;
    const speed = powerRatio * MAX_POWER;

    aimVelocity.vx = Math.cos(angle) * speed;
    aimVelocity.vy = Math.sin(angle) * speed;

    powerPctEl.textContent = `${Math.round(powerRatio * 100)}%`;
    const deg = Math.round((-angle * 180) / Math.PI);
    angleDegEl.textContent = `${deg}°`;
  }

  canvas.addEventListener("mousedown", onPointerDown);
  window.addEventListener("mousemove", onPointerMove);
  window.addEventListener("mouseup", onPointerUp);

  canvas.addEventListener("touchstart", (e) => {
    e.preventDefault();
    onPointerDown(e);
  }, { passive: false });
  window.addEventListener("touchmove", (e) => {
    if (isDragging) e.preventDefault();
    onPointerMove(e);
  }, { passive: false });
  window.addEventListener("touchend", onPointerUp);

  startBtn.addEventListener("click", startMatch);
  instructionsBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    instructionsScreen.classList.remove("hidden");
  });
  closeInstructionsBtn.addEventListener("click", () => {
    instructionsScreen.classList.add("hidden");
    startScreen.classList.remove("hidden");
  });
  exitBtn.addEventListener("click", () => {
    window.close();
    startScreen.classList.add("hidden");
    exitScreen.classList.remove("hidden");
  });
  reopenMenuBtn.addEventListener("click", () => {
    exitScreen.classList.add("hidden");
    startScreen.classList.remove("hidden");
  });
  restartBtn.addEventListener("click", startMatch);
  pauseBtn.addEventListener("click", togglePause);
  resumeBtn.addEventListener("click", togglePause);
  pauseRestartBtn.addEventListener("click", startMatch);
  pauseMenuBtn.addEventListener("click", returnToMenu);
  endMenuBtn.addEventListener("click", returnToMenu);

  levelButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      levelButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      selectedStartLevel = Number(btn.dataset.level);
    });
  });

  function syncKeyboardAim() {
    const rad = (-kbAngleDeg * Math.PI) / 180;
    const speed = (kbPowerPct / 100) * MAX_POWER;
    aimVelocity.vx = Math.cos(rad) * speed;
    aimVelocity.vy = Math.sin(rad) * speed;
    powerPctEl.textContent = `${kbPowerPct}%`;
    powerSlider.value = String(kbPowerPct);
    angleDegEl.textContent = `${kbAngleDeg}°`;
    aimReadout.classList.remove("hidden");
  }

  powerSlider.addEventListener("input", () => {
    kbPowerPct = Number(powerSlider.value);
    syncKeyboardAim();
  });

  function shootArrow() {
    if (gameState !== "AIMING") return;
    const speed = Math.hypot(aimVelocity.vx, aimVelocity.vy);
    if (speed < 120) return;

    arrowsLeft -= 1;
    updateHUD();
    sfx.release();

    activeArrow = {
      x: archer.x + 16,
      y: archer.y - 10,
      vx: aimVelocity.vx,
      vy: aimVelocity.vy,
      angle: Math.atan2(aimVelocity.vy, aimVelocity.vx),
      trail: [],
    };
    aimReadout.classList.add("hidden");
    gameState = "FLYING";
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "p" || e.key === "P") {
      togglePause();
      return;
    }
    if ((e.key === "r" || e.key === "R") && gameState !== "MENU") {
      startMatch();
      return;
    }
    if (gameState !== "AIMING") return;

    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
      e.preventDefault();
      kbAngleDeg = Math.min(80, kbAngleDeg + 2);
      syncKeyboardAim();
    } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
      e.preventDefault();
      kbAngleDeg = Math.max(-15, kbAngleDeg - 2);
      syncKeyboardAim();
    } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
      e.preventDefault();
      kbPowerPct = Math.min(100, kbPowerPct + 4);
      syncKeyboardAim();
    } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
      e.preventDefault();
      kbPowerPct = Math.max(20, kbPowerPct - 4);
      syncKeyboardAim();
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (Math.hypot(aimVelocity.vx, aimVelocity.vy) < 120) {
        syncKeyboardAim();
      }
      shootArrow();
    }
  });

  muteBtn.addEventListener("click", () => {
    sfx.muted = !sfx.muted;
    muteBtn.textContent = sfx.muted ? "🔇" : "🔊";
  });

  // --- Physics & Update ---
  function spawnPopup(x, y, text, color) {
    hitPopups.push({ x, y, text, color, life: 1.3 });
  }

  function spawnBurst(x, y, color) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 180;
      burstParticles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.6 + Math.random() * 0.4,
        color,
      });
    }
  }

  function update(dt, timeSec) {
    if (gameState === "PAUSED") return;

    // Round countdown timer
    if (gameState === "AIMING" || gameState === "FLYING") {
      roundTimer -= dt;
      if (roundTimer <= 0) {
        roundTimer = 0;
        updateHUD();
        endMatch(false);
        return;
      }
      timerValue.textContent = `${Math.ceil(roundTimer)}s`;
      timerValue.style.color = roundTimer <= 10 ? "#ef4444" : "#f8fafc";
    }
    // Clouds drift with wind + gentle base breeze
    const cloudDrift = 12 + windAccel * 0.25;
    for (const c of clouds) {
      c.x += (c.speed * 0.4 + cloudDrift) * dt;
      if (c.x > width + 140) c.x = -140;
      if (c.x < -140) c.x = width + 140;
    }

    // Wind particles
    const windVel = windAccel * 2.2;
    for (const p of windParticles) {
      p.x += windVel * p.speedFactor * dt;
      p.y += Math.sin(timeSec * 2 + p.x * 0.01) * 10 * dt;
      if (p.x > width + 40) p.x = -40;
      if (p.x < -40) p.x = width + 40;
    }

    // Target bobbing
    for (const t of targets) {
      if (t.moveAmp > 0) {
        t.y = t.baseY + Math.sin(timeSec * t.moveSpeed + t.phase) * t.moveAmp;
      }
    }

    // Popups & bursts
    for (let i = hitPopups.length - 1; i >= 0; i--) {
      hitPopups[i].y -= 32 * dt;
      hitPopups[i].life -= dt;
      if (hitPopups[i].life <= 0) hitPopups.splice(i, 1);
    }

    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const b = burstParticles[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 260 * dt;
      b.life -= dt;
      if (b.life <= 0) burstParticles.splice(i, 1);
    }

    // Active Arrow Physics
    if (gameState === "FLYING" && activeArrow) {
      activeArrow.trail.push({ x: activeArrow.x, y: activeArrow.y });
      if (activeArrow.trail.length > 22) activeArrow.trail.shift();

      activeArrow.vx += windAccel * dt;
      activeArrow.vy += GRAVITY * dt;
      activeArrow.x += activeArrow.vx * dt;
      activeArrow.y += activeArrow.vy * dt;
      activeArrow.angle = Math.atan2(activeArrow.vy, activeArrow.vx);

      // Check collision against all targets
      for (let ti = 0; ti < targets.length; ti++) {
        const t = targets[ti];
        const dx = activeArrow.x - t.x;
        const dy = activeArrow.y - t.y;
        const dist = Math.hypot(dx, dy);

        if (dist <= t.radius && Math.abs(dx) < t.radius * 0.65) {
          let pts = 10;
          let label = "+10";
          let color = "#f8fafc";
          let isBull = false;

          if (dist <= t.radius * 0.22) {
            pts = 100;
            label = "+100 BULLSEYE!";
            color = "#fbbf24";
            isBull = true;
            bullseyes += 1;
            spawnBurst(activeArrow.x, activeArrow.y, "#fbbf24");
          } else if (dist <= t.radius * 0.48) {
            pts = 50;
            label = "+50";
            color = "#38bdf8";
          } else if (dist <= t.radius * 0.74) {
            pts = 25;
            label = "+25";
            color = "#4ade80";
          }

          score += pts;
          updateHUD();
          sfx.hitTarget(isBull);
          spawnPopup(t.x, t.y - t.radius - 14, label, color);

          stuckArrows.push({
            x: activeArrow.x,
            y: activeArrow.y,
            angle: activeArrow.angle,
            offsetY: activeArrow.y - t.y,
            targetIndex: ti,
            onTarget: true,
          });
          finishArrowFlight();
          return;
        }
      }

      // Ground or out-of-bounds
      if (activeArrow.y >= groundY) {
        sfx.hitGround();
        stuckArrows.push({
          x: activeArrow.x,
          y: groundY,
          angle: activeArrow.angle,
          onTarget: false,
        });
        spawnPopup(activeArrow.x, groundY - 20, "MISS", "#94a3b8");
        finishArrowFlight();
      } else if (activeArrow.x > width + 80 || activeArrow.x < -80) {
        finishArrowFlight();
      }
    }
  }

  function finishArrowFlight() {
    activeArrow = null;
    if (arrowsLeft <= 0) {
      gameState = "ROUND_END";
      setTimeout(nextRoundOrEnd, 950);
    } else {
      shiftWind();
      gameState = "AIMING";
    }
  }

  // --- Rendering ---
  function drawSky() {
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, width, groundY);

    // Sun
    ctx.fillStyle = "rgba(253, 224, 71, 0.85)";
    ctx.beginPath();
    ctx.arc(width * 0.84, 78, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(253, 224, 71, 0.2)";
    ctx.beginPath();
    ctx.arc(width * 0.84, 78, 52, 0, Math.PI * 2);
    ctx.fill();

    // Distant hills
    ctx.fillStyle = "#1e40af";
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.quadraticCurveTo(width * 0.25, groundY - 120, width * 0.55, groundY - 40);
    ctx.quadraticCurveTo(width * 0.8, groundY - 130, width, groundY - 50);
    ctx.lineTo(width, groundY);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawClouds() {
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    for (const c of clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.arc(24, -8, 30, 0, Math.PI * 2);
      ctx.arc(54, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawWindParticles() {
    if (Math.abs(windAccel) < 5) return;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 1.5;
    for (const p of windParticles) {
      ctx.globalAlpha = p.alpha;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + (windAccel >= 0 ? p.len : -p.len), p.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawTrees(timeSec) {
    const sway = (windAccel / 150) * 6;
    for (const tree of trees) {
      const topSway = sway + Math.sin(timeSec * 1.6 + tree.phase) * 2.5;
      ctx.save();
      ctx.translate(tree.x, groundY);
      ctx.scale(tree.scale, tree.scale);

      // Trunk
      ctx.fillStyle = "#5c3a21";
      ctx.fillRect(-6, -42, 12, 42);

      if (tree.type === "pine") {
        ctx.fillStyle = "#14532d";
        ctx.beginPath();
        ctx.moveTo(topSway, -118);
        ctx.lineTo(-28, -58);
        ctx.lineTo(28, -58);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#166534";
        ctx.beginPath();
        ctx.moveTo(topSway * 0.6, -92);
        ctx.lineTo(-34, -36);
        ctx.lineTo(34, -36);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = "#15803d";
        ctx.beginPath();
        ctx.arc(topSway * 0.5, -66, 28, 0, Math.PI * 2);
        ctx.arc(-18 + topSway * 0.4, -52, 20, 0, Math.PI * 2);
        ctx.arc(18 + topSway * 0.4, -52, 20, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawGround(timeSec) {
    ctx.fillStyle = groundGradient;
    ctx.fillRect(0, groundY, width, height - groundY);

    // Swaying grass blades (batched into a single stroke for smooth 60fps)
    const sway = (windAccel / 140) * 10;
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const b of grassBlades) {
      const tipX = b.x + sway + Math.sin(timeSec * 3 + b.phase) * 3;
      ctx.moveTo(b.x, groundY + 2);
      ctx.lineTo(tipX, groundY - b.h);
    }
    ctx.stroke();
  }

  function drawRangeDetails(timeSec) {
    // Distance markers along the range
    ctx.fillStyle = "#78350f";
    ctx.font = "700 11px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    const markers = [0.35, 0.55, 0.75];
    markers.forEach((m, idx) => {
      const mx = width * m;
      ctx.fillRect(mx - 2, groundY - 14, 4, 14);
      ctx.fillStyle = "#fef3c7";
      ctx.fillText(`${(idx + 1) * 20}m`, mx, groundY - 18);
      ctx.fillStyle = "#78350f";
    });

    // Wind sock pole near the archer
    const poleX = archer.x - 42;
    const poleTopY = groundY - 95;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(poleX, groundY);
    ctx.lineTo(poleX, poleTopY);
    ctx.stroke();

    // Animated wind sock
    const dir = windAccel >= 0 ? 1 : -1;
    const strength = Math.min(1, Math.abs(windAccel) / 140);
    const sockLen = 18 + strength * 22;
    const droop = (1 - strength) * 18 + Math.sin(timeSec * 6) * 3;

    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.moveTo(poleX, poleTopY);
    ctx.lineTo(poleX + dir * sockLen, poleTopY + droop - 4);
    ctx.lineTo(poleX + dir * sockLen, poleTopY + droop + 5);
    ctx.lineTo(poleX, poleTopY + 10);
    ctx.closePath();
    ctx.fill();
  }

  function drawTargets() {
    for (const t of targets) {
      // Stand legs
      ctx.strokeStyle = "#78350f";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(t.x - 16, groundY);
      ctx.lineTo(t.x, t.y);
      ctx.lineTo(t.x + 16, groundY);
      ctx.stroke();

      // Concentric rings
      const rings = [
        { r: t.radius, color: "#f8fafc" },
        { r: t.radius * 0.74, color: "#1e293b" },
        { r: t.radius * 0.48, color: "#0284c7" },
        { r: t.radius * 0.22, color: "#ef4444" },
      ];

      for (const ring of rings) {
        ctx.fillStyle = ring.color;
        ctx.beginPath();
        ctx.arc(t.x, t.y, ring.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Center dot
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath();
      ctx.arc(t.x, t.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawArcher() {
    const ax = archer.x;
    const ay = archer.y;

    // Quiver on back with visible arrows
    ctx.save();
    ctx.translate(ax - 12, ay - 6);
    ctx.rotate(-0.32);
    ctx.fillStyle = "#78350f";
    ctx.fillRect(-4, -10, 8, 26);
    // Arrow fletchings sticking out of quiver
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(-3, -15, 2, 5);
    ctx.fillRect(1, -16, 2, 6);
    ctx.restore();

    // Legs & boots
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ax - 9, groundY - 2);
    ctx.lineTo(ax - 2, ay + 20);
    ctx.lineTo(ax + 11, groundY - 2);
    ctx.stroke();

    ctx.fillStyle = "#451a03";
    ctx.fillRect(ax - 13, groundY - 5, 9, 5);
    ctx.fillRect(ax + 7, groundY - 5, 9, 5);

    // Torso (archery tunic)
    ctx.fillStyle = "#166534";
    ctx.beginPath();
    ctx.roundRect(ax - 8, ay - 14, 16, 36, 5);
    ctx.fill();

    // Belt
    ctx.fillStyle = "#78350f";
    ctx.fillRect(ax - 8, ay + 10, 16, 4);

    // Head & sporty cap
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(ax, ay - 25, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#14532d";
    ctx.beginPath();
    ctx.arc(ax, ay - 27, 10.5, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(ax, ay - 29, 13, 3); // Cap visor

    // Bow angle & draw
    let bowAngle = -0.25;
    let pullRatio = 0;
    if (isDragging) {
      bowAngle = Math.atan2(aimVelocity.vy, aimVelocity.vx);
      pullRatio = Math.hypot(aimVelocity.vx, aimVelocity.vy) / MAX_POWER;
    }

    ctx.save();
    ctx.translate(ax + 12, ay - 10);
    ctx.rotate(bowAngle);

    // Extended bow arm
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-8, 2);
    ctx.lineTo(14, 0);
    ctx.stroke();

    // Recurve bow limbs
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 26, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // Bowstring
    const pullX = -pullRatio * 18;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, -24);
    ctx.lineTo(pullX, 0);
    ctx.lineTo(6, 24);
    ctx.stroke();

    // Drawing arm
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-10, -2);
    ctx.lineTo(pullX, 0);
    ctx.stroke();

    // Nocked arrow when aiming
    if (gameState === "AIMING") {
      drawArrowShape(pullX + 14, 0, 0);
    }

    ctx.restore();
  }

  function drawTrajectoryPreview() {
    if (gameState !== "AIMING") return;
    if (!isDragging && aimReadout.classList.contains("hidden")) return;
    const startX = archer.x + 16;
    const startY = archer.y - 10;

    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    for (let i = 1; i <= 14; i++) {
      const t = i * 0.055;
      // Calculate predicted position using angle, power, gravity, and wind
      const px = startX + aimVelocity.vx * t + 0.5 * windAccel * t * t;
      const py = startY + aimVelocity.vy * t + 0.5 * GRAVITY * t * t;
      ctx.globalAlpha = Math.max(0.1, 1 - i * 0.065);
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawArrowShape(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Shaft
    ctx.strokeStyle = "#fef3c7";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(10, 0);
    ctx.stroke();

    // Arrowhead
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(7, -3.5);
    ctx.lineTo(7, 3.5);
    ctx.closePath();
    ctx.fill();

    // Fletching
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(-27, -4);
    ctx.lineTo(-18, 0);
    ctx.lineTo(-27, 4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawArrows() {
    // Stuck arrows
    for (const a of stuckArrows) {
      const yPos =
        a.onTarget && targets[a.targetIndex]
          ? targets[a.targetIndex].y + a.offsetY
          : a.y;
      drawArrowShape(a.x, yPos, a.angle);
    }

    // Active arrow + trail
    if (activeArrow) {
      if (activeArrow.trail.length > 1) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(activeArrow.trail[0].x, activeArrow.trail[0].y);
        for (let i = 1; i < activeArrow.trail.length; i++) {
          ctx.lineTo(activeArrow.trail[i].x, activeArrow.trail[i].y);
        }
        ctx.stroke();
      }
      drawArrowShape(activeArrow.x, activeArrow.y, activeArrow.angle);
    }
  }

  function drawEffects() {
    for (const b of burstParticles) {
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.font = "800 18px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    for (const p of hitPopups) {
      ctx.globalAlpha = Math.min(1, p.life);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  // --- Main Loop ---
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;
    const timeSec = now / 1000;

    update(dt, timeSec);

    drawSky();
    drawClouds();
    drawTrees(timeSec);
    drawWindParticles();
    drawGround(timeSec);
    if (gameState !== "MENU") {
      drawRangeDetails(timeSec);
      drawTargets();
      drawArcher();
      drawTrajectoryPreview();
      drawArrows();
      drawEffects();
    }

    requestAnimationFrame(loop);
  }

  // --- Init ---
  bestScoreStart.textContent = bestScore;
  updateLevelButtons();
  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(loop);
})();
