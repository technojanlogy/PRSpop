(() => {
  const canvas = document.getElementById('stack-canvas');
  const ctx = canvas.getContext('2d');
  const stageWrap = canvas.parentElement;
  const scoreEl = document.getElementById('score-val');
  const streakEl = document.getElementById('streak-val');
  const bestEl = document.getElementById('best-val');
  const tapPromptEl = document.getElementById('tap-prompt');
  const gameoverOverlay = document.getElementById('gameover-overlay');

  const BLOCK_H = 28;
  const BASE_W = 190;
  const PERFECT_TOL = 7;

  let width = 360;
  let height = 460;
  let stack = [];
  let debris = [];
  let ripples = [];
  let floaters = [];
  let activeBlock = null;
  let cameraY = 0;
  let targetCameraY = 0;
  let score = 0;
  let bestScore = Number(localStorage.getItem('beatstack_best') || 0);
  let streak = 0;
  let maxStreak = 0;
  let perfectCount = 0;
  let gameOver = false;
  let muted = localStorage.getItem('chromapop_muted') === '1';
  let audioCtx = null;
  let lastTs = performance.now();

  function getAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playNote(isPerfect, step) {
    const ac = getAudio();
    if (!ac) return;
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = scale[Math.min(scale.length - 1, step % scale.length)];
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = isPerfect ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isPerfect ? freq : 190 + (step % 6) * 20, now);
    if (isPerfect) osc.frequency.exponentialRampToValueAtTime(freq * 1.06, now + 0.14);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  function playMiss() {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.25);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  function blockColor(level) {
    const hue = (level * 19 + 195) % 360;
    return `hsl(${hue}, 82%, 58%)`;
  }

  function resize() {
    const rect = stageWrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = rect.width;
    height = rect.height;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startNewGame() {
    stack = [
      { x: width / 2 - BASE_W / 2, y: height - 56, w: BASE_W, h: BLOCK_H, color: blockColor(0) },
    ];
    debris = [];
    ripples = [];
    floaters = [];
    score = 0;
    streak = 0;
    maxStreak = 0;
    perfectCount = 0;
    cameraY = 0;
    targetCameraY = 0;
    gameOver = false;
    gameoverOverlay.classList.add('hidden');
    tapPromptEl.style.display = 'block';

    if (window.presenceTracker) window.presenceTracker.recordPlay();
    spawnNextBlock();
    updateHUD();
  }

  function spawnNextBlock() {
    const top = stack[stack.length - 1];
    const level = stack.length;
    const speed = Math.min(440, 175 + level * 7.5);
    const fromLeft = level % 2 === 1;
    activeBlock = {
      x: fromLeft ? 10 : width - top.w - 10,
      y: top.y - BLOCK_H,
      w: top.w,
      h: BLOCK_H,
      vx: fromLeft ? speed : -speed,
      color: blockColor(level),
    };

    const desiredTop = height * 0.56;
    if (activeBlock.y + targetCameraY < desiredTop) {
      targetCameraY = desiredTop - activeBlock.y;
    }
  }

  function dropBlock() {
    if (gameOver || !activeBlock) return;
    tapPromptEl.style.display = 'none';

    const prev = stack[stack.length - 1];
    const diff = activeBlock.x - prev.x;

    // Complete miss
    if (Math.abs(diff) >= activeBlock.w) {
      debris.push({
        x: activeBlock.x,
        y: activeBlock.y,
        w: activeBlock.w,
        h: BLOCK_H,
        vx: diff > 0 ? 40 : -40,
        vy: 0,
        rot: 0,
        vrot: diff > 0 ? 2 : -2,
        color: activeBlock.color,
        alpha: 1,
      });
      activeBlock = null;
      triggerGameOver();
      return;
    }

    let placedX = activeBlock.x;
    let placedW = activeBlock.w;
    let isPerfect = false;

    if (Math.abs(diff) <= PERFECT_TOL) {
      isPerfect = true;
      placedX = prev.x;
      streak += 1;
      maxStreak = Math.max(maxStreak, streak);
      perfectCount += 1;

      // 5+ Perfect streak widens block slightly as a clutch reward!
      if (streak >= 5 && placedW < BASE_W) {
        const bonus = Math.min(18, BASE_W - placedW);
        placedW += bonus;
        placedX = Math.max(12, Math.min(width - placedW - 12, placedX - bonus / 2));
        floaters.push({ x: placedX + placedW / 2, y: activeBlock.y - 24, text: 'PERFECT + WIDE!', color: '#34d399', alpha: 1 });
      } else {
        floaters.push({ x: placedX + placedW / 2, y: activeBlock.y - 12, text: `PERFECT x${streak}!`, color: '#fde047', alpha: 1 });
      }

      ripples.push({ x: placedX - 6, y: activeBlock.y - 3, w: placedW + 12, h: BLOCK_H + 6, alpha: 0.9 });
    } else {
      streak = 0;
      const overlapLeft = Math.max(prev.x, activeBlock.x);
      const overlapRight = Math.min(prev.x + prev.w, activeBlock.x + activeBlock.w);
      placedX = overlapLeft;
      placedW = overlapRight - overlapLeft;

      // Spawn falling sliced piece
      const sliceW = activeBlock.w - placedW;
      const sliceX = diff > 0 ? overlapRight : activeBlock.x;
      debris.push({
        x: sliceX,
        y: activeBlock.y,
        w: sliceW,
        h: BLOCK_H,
        vx: diff > 0 ? 55 : -55,
        vy: -20,
        rot: 0,
        vrot: diff > 0 ? 2.8 : -2.8,
        color: activeBlock.color,
        alpha: 1,
      });
    }

    stack.push({ x: placedX, y: activeBlock.y, w: placedW, h: BLOCK_H, color: activeBlock.color });
    score += 1;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem('beatstack_best', String(bestScore));
    }

    playNote(isPerfect, isPerfect ? streak - 1 : score);
    updateHUD();
    spawnNextBlock();
  }

  function triggerGameOver() {
    gameOver = true;
    playMiss();
    document.getElementById('go-score').textContent = String(score);
    document.getElementById('go-best').textContent = String(bestScore);
    document.getElementById('go-streak').textContent = `${maxStreak}🔥`;
    document.getElementById('go-perfects').textContent = String(perfectCount);
    gameoverOverlay.classList.remove('hidden');
  }

  function updateHUD() {
    scoreEl.textContent = String(score);
    streakEl.textContent = `${streak}🔥`;
    bestEl.textContent = String(bestScore);
  }

  function tick(now) {
    const dt = Math.min(0.04, (now - lastTs) / 1000);
    lastTs = now;

    cameraY += (targetCameraY - cameraY) * Math.min(1, dt * 8);

    if (activeBlock && !gameOver) {
      activeBlock.x += activeBlock.vx * dt;
      if (activeBlock.x <= 8) {
        activeBlock.x = 8;
        activeBlock.vx = Math.abs(activeBlock.vx);
      } else if (activeBlock.x + activeBlock.w >= width - 8) {
        activeBlock.x = width - activeBlock.w - 8;
        activeBlock.vx = -Math.abs(activeBlock.vx);
      }
    }

    debris.forEach((d) => {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 680 * dt;
      d.rot += d.vrot * dt;
      d.alpha -= 0.75 * dt;
    });
    debris = debris.filter((d) => d.alpha > 0.02);

    ripples.forEach((r) => { r.alpha -= 1.8 * dt; r.x -= 18 * dt; r.w += 36 * dt; });
    ripples = ripples.filter((r) => r.alpha > 0.02);

    floaters.forEach((f) => { f.y -= 42 * dt; f.alpha -= 1.15 * dt; });
    floaters = floaters.filter((f) => f.alpha > 0.02);

    draw();
    requestAnimationFrame(tick);
  }

  function drawBlock(b) {
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(b.x + 3, b.y + 2, Math.max(0, b.w - 6), 4);
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(0, cameraY);

    stack.forEach((b) => {
      if (b.y + cameraY > height + 40 || b.y + cameraY < -60) return;
      drawBlock(b);
    });

    if (activeBlock) drawBlock(activeBlock);

    ripples.forEach((r) => {
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${r.alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 8);
      ctx.stroke();
      ctx.restore();
    });

    debris.forEach((d) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, d.alpha);
      ctx.translate(d.x + d.w / 2, d.y + d.h / 2);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.roundRect(-d.w / 2, -d.h / 2, d.w, d.h, 5);
      ctx.fill();
      ctx.restore();
    });

    floaters.forEach((f) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.alpha);
      ctx.fillStyle = f.color;
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    });

    ctx.restore();
  }

  // Init & Preferences
  const themeBtn = document.getElementById('btn-theme');
  const themeIcon = document.getElementById('theme-icon');
  const soundBtn = document.getElementById('btn-sound');
  const soundIcon = document.getElementById('sound-icon');

  const theme = localStorage.getItem('prspop_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon.textContent = theme === 'light' ? '🌙' : '☀️';
  soundIcon.textContent = muted ? '🔇' : '🔊';

  themeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('prspop_theme', next);
    themeIcon.textContent = next === 'light' ? '🌙' : '☀️';
  });

  soundBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    muted = !muted;
    localStorage.setItem('chromapop_muted', muted ? '1' : '0');
    soundIcon.textContent = muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-restart').addEventListener('click', (e) => {
    e.stopPropagation();
    startNewGame();
  });
  document.getElementById('btn-play-again').addEventListener('click', (e) => {
    e.stopPropagation();
    startNewGame();
  });

  stageWrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.overlay')) return;
    dropBlock();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (gameOver) startNewGame();
      else dropBlock();
    }
  });

  window.addEventListener('resize', resize);
  if (window.presenceTracker) window.presenceTracker.init();
  resize();
  startNewGame();
  requestAnimationFrame(tick);
})();
