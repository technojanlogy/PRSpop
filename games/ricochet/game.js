(() => {
  const canvas = document.getElementById('rico-canvas');
  const ctx = canvas.getContext('2d');
  const stageWrap = canvas.parentElement;
  const waveEl = document.getElementById('wave-val');
  const ballsEl = document.getElementById('balls-val');
  const bestEl = document.getElementById('best-val');
  const speedBtn = document.getElementById('btn-speed');
  const aimHintEl = document.getElementById('aim-hint');
  const gameoverOverlay = document.getElementById('gameover-overlay');

  const COLS = 7;
  const BALL_R = 6.5;
  const BALL_SPEED = 560;
  const LAUNCH_INTERVAL = 0.065;

  let width = 360;
  let height = 460;
  let cellW = 48;
  let rowH = 44;
  let dangerY = 400;

  let wave = 1;
  let bestWave = Number(localStorage.getItem('ricochet_best_wave') || 1);
  let score = 0;
  let totalBalls = 1;
  let bonusBallsEarned = 0;
  let launcherX = 180;
  let nextLauncherX = null;
  let launcherY = 430;

  let bricks = [];      // { col, row, hp, maxHp, flash }
  let pickups = [];     // { col, row, hit }
  let balls = [];       // { x, y, vx, vy, active }
  let particles = [];
  let launchQueue = 0;
  let launchTimer = 0;
  let launchDir = { dx: 0, dy: -1 };
  let isShooting = false;
  let isAiming = false;
  let aimPoint = null;
  let speedMult = 1;
  let gameOver = false;
  let noteStep = 0;
  let muted = localStorage.getItem('chromapop_muted') === '1';
  let audioCtx = null;
  let lastTs = performance.now();

  function playHitNote() {
    if (muted) return;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const scale = [329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const freq = scale[noteStep % scale.length];
    noteStep += 1;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  function resize() {
    const rect = stageWrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = rect.width;
    height = rect.height;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    cellW = (width - 16) / COLS;
    rowH = Math.min(46, Math.max(36, (height - 95) / 8));
    launcherY = height - 28;
    dangerY = launcherY - 22;
    if (!isShooting) {
      launcherX = Math.max(24, Math.min(width - 24, launcherX));
    }
  }

  function startNewGame() {
    wave = 1;
    score = 0;
    totalBalls = 1;
    bonusBallsEarned = 0;
    bricks = [];
    pickups = [];
    balls = [];
    particles = [];
    isShooting = false;
    isAiming = false;
    speedMult = 1;
    gameOver = false;
    launcherX = width / 2;
    nextLauncherX = null;
    speedBtn.classList.add('hidden');
    speedBtn.classList.remove('active');
    gameoverOverlay.classList.add('hidden');
    aimHintEl.style.display = 'block';

    if (window.presenceTracker) window.presenceTracker.recordPlay();
    spawnWaveRow();
    updateHUD();
  }

  function spawnWaveRow() {
    // Shift existing bricks & pickups down 1 row
    bricks.forEach((b) => { b.row += 1; });
    pickups.forEach((p) => { p.row += 1; });
    pickups = pickups.filter((p) => rowToY(p.row) + rowH < dangerY);

    // Check game over
    if (bricks.some((b) => rowToY(b.row) + rowH - 6 >= dangerY)) {
      triggerGameOver();
      return;
    }

    // Spawn 1 bonus ball pickup + 2..5 blocks on row 0
    const cols = [0, 1, 2, 3, 4, 5, 6].sort(() => Math.random() - 0.5);
    const pickupCol = cols[0];
    pickups.push({ col: pickupCol, row: 0, hit: false });

    const blockCount = Math.min(5, 2 + Math.floor(Math.random() * 3) + (wave > 6 ? 1 : 0));
    for (let i = 1; i <= blockCount; i++) {
      const hp = Math.random() < 0.25 ? wave * 2 : wave;
      bricks.push({ col: cols[i], row: 0, hp, maxHp: hp, flash: 0 });
    }
  }

  function colToX(col) {
    return 8 + col * cellW;
  }

  function rowToY(row) {
    return 14 + row * rowH;
  }

  function brickColor(hp) {
    const hue = (hp * 24 + 10) % 360;
    return `hsl(${hue}, 84%, 56%)`;
  }

  function emitSparks(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 130;
      particles.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: 2 + Math.random() * 2.5, color, alpha: 1 });
    }
  }

  function launchVolley(dx, dy) {
    isShooting = true;
    aimHintEl.style.display = 'none';
    nextLauncherX = null;
    bonusBallsEarned = 0;
    noteStep = 0;
    launchDir = { dx, dy };
    launchQueue = totalBalls;
    launchTimer = 0;
    balls = [];
    speedBtn.classList.remove('hidden');
  }

  function stepPhysics(dt) {
    // Spawn queued orbs
    if (launchQueue > 0) {
      launchTimer -= dt;
      while (launchQueue > 0 && launchTimer <= 0) {
        balls.push({
          x: launcherX,
          y: launcherY,
          vx: launchDir.dx * BALL_SPEED,
          vy: launchDir.dy * BALL_SPEED,
          active: true,
        });
        launchQueue -= 1;
        launchTimer += LAUNCH_INTERVAL;
      }
    }

    const subSteps = 2;
    const subDt = dt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      for (const ball of balls) {
        if (!ball.active) continue;
        ball.x += ball.vx * subDt;
        ball.y += ball.vy * subDt;

        // Walls
        if (ball.x - BALL_R <= 4) {
          ball.x = 4 + BALL_R;
          ball.vx = Math.abs(ball.vx);
        } else if (ball.x + BALL_R >= width - 4) {
          ball.x = width - 4 - BALL_R;
          ball.vx = -Math.abs(ball.vx);
        }
        if (ball.y - BALL_R <= 4) {
          ball.y = 4 + BALL_R;
          ball.vy = Math.abs(ball.vy);
        }

        // Prevent horizontal lock
        if (Math.abs(ball.vy) < 40) {
          ball.vy = ball.vy >= 0 ? 45 : -45;
        }

        // Bonus ball pickups
        for (const p of pickups) {
          if (p.hit) continue;
          const px = colToX(p.col) + cellW / 2;
          const py = rowToY(p.row) + rowH / 2;
          if (Math.hypot(ball.x - px, ball.y - py) <= BALL_R + 11) {
            p.hit = true;
            bonusBallsEarned += 1;
            emitSparks(px, py, '#34d399', 10);
            playHitNote();
          }
        }

        // Brick collisions
        for (const b of bricks) {
          if (b.hp <= 0) continue;
          const rx = colToX(b.col) + 3;
          const ry = rowToY(b.row) + 3;
          const rw = cellW - 6;
          const rh = rowH - 6;

          const closestX = Math.max(rx, Math.min(ball.x, rx + rw));
          const closestY = Math.max(ry, Math.min(ball.y, ry + rh));
          const dx = ball.x - closestX;
          const dy = ball.y - closestY;

          if (dx * dx + dy * dy <= BALL_R * BALL_R) {
            if (Math.abs(dx) > Math.abs(dy)) ball.vx = -ball.vx;
            else ball.vy = -ball.vy;

            // Push slightly outside to avoid double-hit tunneling
            ball.x += Math.sign(ball.vx) * 1.5;
            ball.y += Math.sign(ball.vy) * 1.5;

            b.hp -= 1;
            b.flash = 1;
            score += 10;
            playHitNote();
            emitSparks(closestX, closestY, brickColor(b.hp + 1), b.hp <= 0 ? 14 : 5);
            break;
          }
        }

        // Floor return
        if (ball.y >= launcherY) {
          ball.active = false;
          if (nextLauncherX === null) {
            nextLauncherX = Math.max(24, Math.min(width - 24, ball.x));
          }
        }
      }
    }

    bricks = bricks.filter((b) => b.hp > 0);
    pickups = pickups.filter((p) => !p.hit);

    if (isShooting && launchQueue === 0 && balls.every((b) => !b.active)) {
      finishVolley();
    }
  }

  function finishVolley() {
    isShooting = false;
    speedMult = 1;
    speedBtn.classList.add('hidden');
    speedBtn.classList.remove('active');

    if (nextLauncherX !== null) launcherX = nextLauncherX;
    totalBalls += bonusBallsEarned;
    wave += 1;
    if (wave > bestWave) {
      bestWave = wave;
      localStorage.setItem('ricochet_best_wave', String(bestWave));
    }

    spawnWaveRow();
    updateHUD();
  }

  function triggerGameOver() {
    gameOver = true;
    document.getElementById('go-wave').textContent = String(wave);
    document.getElementById('go-best').textContent = String(bestWave);
    document.getElementById('go-balls').textContent = `${totalBalls}⚡`;
    document.getElementById('go-score').textContent = score.toLocaleString();
    gameoverOverlay.classList.remove('hidden');
  }

  function updateHUD() {
    waveEl.textContent = String(wave);
    ballsEl.textContent = `${totalBalls}⚡`;
    bestEl.textContent = String(bestWave);
  }

  function getAimDirection() {
    if (!aimPoint) return null;
    let dx = aimPoint.x - launcherX;
    let dy = aimPoint.y - launcherY;
    // Allow both direct aiming above launcher AND slingshot pull below launcher
    if (dy > 15) {
      dx = -dx;
      dy = -dy;
    }
    if (dy > -24) dy = -24;
    const len = Math.hypot(dx, dy);
    if (len < 12) return null;
    return { dx: dx / len, dy: dy / len };
  }

  function tick(now) {
    const rawDt = Math.min(0.035, (now - lastTs) / 1000);
    lastTs = now;

    if (isShooting && !gameOver) {
      const steps = speedMult;
      for (let i = 0; i < steps; i++) stepPhysics(rawDt);
    }

    bricks.forEach((b) => { if (b.flash > 0) b.flash = Math.max(0, b.flash - rawDt * 6); });
    particles.forEach((p) => { p.x += p.vx * rawDt; p.y += p.vy * rawDt; p.alpha -= 2.2 * rawDt; });
    particles = particles.filter((p) => p.alpha > 0.03);

    draw();
    requestAnimationFrame(tick);
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);

    // Danger baseline
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.25)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(10, dangerY);
    ctx.lineTo(width - 10, dangerY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bricks
    for (const b of bricks) {
      const x = colToX(b.col) + 3;
      const y = rowToY(b.row) + 3;
      const w = cellW - 6;
      const h = rowH - 6;
      ctx.fillStyle = b.flash > 0.2 ? '#ffffff' : brickColor(b.hp);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();

      ctx.fillStyle = b.flash > 0.2 ? '#0f172a' : '#ffffff';
      ctx.font = '900 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.hp), x + w / 2, y + h / 2);
    }

    // +1 Pickups
    for (const p of pickups) {
      const px = colToX(p.col) + cellW / 2;
      const py = rowToY(p.row) + rowH / 2;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+1', px, py);
    }

    // Aim laser
    if (isAiming && !isShooting && !gameOver) {
      const dir = getAimDirection();
      if (dir) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 7]);
        ctx.beginPath();
        ctx.moveTo(launcherX, launcherY);
        ctx.lineTo(launcherX + dir.dx * 280, launcherY + dir.dy * 280);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Launcher orb
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(launcherX, launcherY, BALL_R + 2, 0, Math.PI * 2);
    ctx.fill();

    // Active balls
    ctx.fillStyle = '#38bdf8';
    for (const ball of balls) {
      if (!ball.active) continue;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
      ctx.fill();
    }

    // Particles
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.alpha);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function pointerCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  stageWrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.overlay') || isShooting || gameOver) return;
    isAiming = true;
    aimPoint = pointerCoords(e);
  });

  window.addEventListener('pointermove', (e) => {
    if (!isAiming) return;
    aimPoint = pointerCoords(e);
  });

  window.addEventListener('pointerup', () => {
    if (!isAiming) return;
    isAiming = false;
    const dir = getAimDirection();
    aimPoint = null;
    if (dir && !isShooting && !gameOver) {
      launchVolley(dir.dx, dir.dy);
    }
  });

  speedBtn.addEventListener('click', () => {
    speedMult = speedMult === 1 ? 2 : 1;
    speedBtn.classList.toggle('active', speedMult === 2);
  });

  const themeBtn = document.getElementById('btn-theme');
  const themeIcon = document.getElementById('theme-icon');
  const soundBtn = document.getElementById('btn-sound');
  const soundIcon = document.getElementById('sound-icon');

  const theme = localStorage.getItem('prspop_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon.textContent = theme === 'light' ? '🌙' : '☀️';
  soundIcon.textContent = muted ? '🔇' : '🔊';

  themeBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('prspop_theme', next);
    themeIcon.textContent = next === 'light' ? '🌙' : '☀️';
  });

  soundBtn.addEventListener('click', () => {
    muted = !muted;
    localStorage.setItem('chromapop_muted', muted ? '1' : '0');
    soundIcon.textContent = muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-restart').addEventListener('click', startNewGame);
  document.getElementById('btn-play-again').addEventListener('click', startNewGame);

  window.addEventListener('resize', resize);
  if (window.presenceTracker) window.presenceTracker.init();
  resize();
  startNewGame();
  requestAnimationFrame(tick);
})();
