(() => {
  const PAIR_META = [
    { color: '#fb7185', symbol: '●' },
    { color: '#fbbf24', symbol: '◆' },
    { color: '#34d399', symbol: '▲' },
    { color: '#38bdf8', symbol: '★' },
    { color: '#a78bfa', symbol: '⬡' },
    { color: '#f472b6', symbol: '✦' },
    { color: '#fb923c', symbol: '❖' },
  ];

  const DIFFICULTIES = {
    easy: { size: 5, pairs: 4, label: 'Easy' },
    medium: { size: 6, pairs: 5, label: 'Medium' },
    hard: { size: 7, pairs: 6, label: 'Hard' },
    daily: { size: 5, pairs: 4, label: 'Daily' },
  };

  let mode = 'easy'; // 'easy' | 'medium' | 'hard' | 'daily'
  let gridSize = 5;
  let levels = { easy: 1, medium: 1, hard: 1, daily: 1 };
  let endpoints = new Map();
  let pairEndpoints = [];
  let paths = [];
  let activePair = null;
  let isSolved = false;
  let elapsedSec = 0;
  let timerHandle = null;
  let autoNextTimer = null;
  let streak = Number(localStorage.getItem('nodeflow_streak') || 0);
  let muted = localStorage.getItem('chromapop_muted') === '1';
  let audioCtx = null;

  const boardEl = document.getElementById('board');
  const wrapEl = document.getElementById('board-wrap');
  const canvas = document.getElementById('pipe-canvas');
  const ctx = canvas.getContext('2d');
  const lvlLabelEl = document.getElementById('lvl-label');
  const lvlValEl = document.getElementById('lvl-val');
  const fillEl = document.getElementById('fill-val');
  const streakEl = document.getElementById('streak-val');
  const hintEl = document.getElementById('status-hint');
  const solveBanner = document.getElementById('solve-banner');
  const winModal = document.getElementById('win-modal');
  const cellEls = [];

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function makeRng(seedStr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += 0x6d2b79f5;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function playTone(freq, dur = 0.1) {
    if (muted) return;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  function neighbors(idx, size) {
    const r = Math.floor(idx / size);
    const c = idx % size;
    const out = [];
    if (r > 0) out.push(idx - size);
    if (r < size - 1) out.push(idx + size);
    if (c > 0) out.push(idx - 1);
    if (c < size - 1) out.push(idx + 1);
    return out;
  }

  function shuffleInPlace(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function buildHamiltonianPath(size, rng) {
    const total = size * size;
    const validStarts = [];
    for (let i = 0; i < total; i++) {
      const r = Math.floor(i / size);
      const c = i % size;
      // Odd-sized grids only admit Hamiltonian paths starting on even parity cells.
      if (total % 2 === 0 || (r + c) % 2 === 0) validStarts.push(i);
    }

    const MAX_STEPS = 2500;
    for (let attempt = 0; attempt < 25; attempt++) {
      const start = validStarts[Math.floor(rng() * validStarts.length)];
      const visited = new Uint8Array(total);
      const path = [start];
      visited[start] = 1;
      let steps = 0;
      let aborted = false;

      function dfs(curr) {
        if (path.length === total) return true;
        if (++steps > MAX_STEPS) {
          aborted = true;
          return false;
        }
        const cands = shuffleInPlace(
          neighbors(curr, size).filter((n) => !visited[n]),
          rng
        );
        cands.sort((a, b) => {
          const degA = neighbors(a, size).filter((x) => !visited[x]).length;
          const degB = neighbors(b, size).filter((x) => !visited[x]).length;
          return degA - degB;
        });
        for (const next of cands) {
          visited[next] = 1;
          path.push(next);
          if (dfs(next)) return true;
          path.pop();
          visited[next] = 0;
          if (aborted) return false;
        }
        return false;
      }

      if (dfs(start)) return path;
    }

    const snake = [];
    const flipR = rng() < 0.5;
    const flipC = rng() < 0.5;
    const transpose = rng() < 0.5;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const rr = flipR ? size - 1 - r : r;
        const rawC = r % 2 === 0 ? c : size - 1 - c;
        const cc = flipC ? size - 1 - rawC : rawC;
        snake.push(transpose ? cc * size + rr : rr * size + cc);
      }
    }
    return snake;
  }

  function generatePuzzle(size, targetPairs, seedStr) {
    const rng = makeRng(seedStr);
    const fullPath = buildHamiltonianPath(size, rng);
    const total = fullPath.length;
    const minLen = 4;

    const lengths = new Array(targetPairs).fill(minLen);
    let slack = total - targetPairs * minLen;
    while (slack > 0) {
      const i = Math.floor(rng() * targetPairs);
      lengths[i] += 1;
      slack -= 1;
    }

    const pairs = [];
    let cursor = 0;
    for (const len of lengths) {
      const seg = fullPath.slice(cursor, cursor + len);
      pairs.push({ a: seg[0], b: seg[seg.length - 1] });
      cursor += len;
    }
    return pairs;
  }

  function loadPuzzle() {
    if (autoNextTimer) {
      clearTimeout(autoNextTimer);
      autoNextTimer = null;
    }

    const cfg = DIFFICULTIES[mode];
    gridSize = cfg.size;
    const seed = mode === 'daily'
      ? `daily-${todayKey()}`
      : `${mode}-lvl-${levels[mode]}-${Date.now()}-${Math.random()}`;

    pairEndpoints = generatePuzzle(gridSize, cfg.pairs, seed);
    endpoints = new Map();
    paths = pairEndpoints.map(() => []);

    pairEndpoints.forEach((p, id) => {
      endpoints.set(p.a, id);
      endpoints.set(p.b, id);
    });

    activePair = null;
    isSolved = false;
    elapsedSec = 0;
    solveBanner.classList.add('hidden');
    winModal.classList.add('hidden');
    hintEl.innerHTML = `<strong>${cfg.label}</strong>: Connect matching symbols &amp; fill <strong>100%</strong> of squares!`;

    if (timerHandle) clearInterval(timerHandle);
    timerHandle = setInterval(() => {
      if (!isSolved) {
        elapsedSec += 1;
        if (mode === 'daily') lvlValEl.textContent = `${elapsedSec}s`;
      }
    }, 1000);

    buildBoardDOM();
    resizeCanvas();
    updateStats();
    drawPipes();

    if (window.presenceTracker) window.presenceTracker.recordPlay();
  }

  function buildBoardDOM() {
    boardEl.innerHTML = '';
    boardEl.style.gridTemplateColumns = `repeat(${gridSize}, 1fr)`;
    boardEl.style.gridTemplateRows = `repeat(${gridSize}, 1fr)`;
    cellEls.length = 0;

    for (let i = 0; i < gridSize * gridSize; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.index = String(i);
      if (endpoints.has(i)) {
        const pairId = endpoints.get(i);
        const meta = PAIR_META[pairId];
        const dot = document.createElement('div');
        dot.className = 'node-dot';
        dot.style.background = meta.color;
        dot.textContent = meta.symbol;
        cell.appendChild(dot);
      }
      boardEl.appendChild(cell);
      cellEls.push(cell);
    }
  }

  function isPairComplete(pairId) {
    const p = paths[pairId];
    if (p.length < 2) return false;
    const { a, b } = pairEndpoints[pairId];
    const head = p[0];
    const tail = p[p.length - 1];
    return (head === a && tail === b) || (head === b && tail === a);
  }

  function updateStats() {
    if (mode === 'daily') {
      lvlLabelEl.textContent = 'TIME';
      lvlValEl.textContent = `${elapsedSec}s`;
    } else {
      lvlLabelEl.textContent = `${DIFFICULTIES[mode].label.toUpperCase()} LVL`;
      lvlValEl.textContent = String(levels[mode]);
    }
    streakEl.textContent = `${streak}🔥`;

    const covered = new Set();
    pairEndpoints.forEach((p) => { covered.add(p.a); covered.add(p.b); });
    paths.forEach((p) => p.forEach((cell) => covered.add(cell)));

    const pct = Math.round((covered.size / (gridSize * gridSize)) * 100);
    fillEl.textContent = `${pct}%`;

    pairEndpoints.forEach((p, id) => {
      const done = isPairComplete(id);
      cellEls[p.a].querySelector('.node-dot').classList.toggle('connected', done);
      cellEls[p.b].querySelector('.node-dot').classList.toggle('connected', done);
    });

    if (!isSolved && pct === 100 && pairEndpoints.every((_, id) => isPairComplete(id))) {
      handleWin();
    }
  }

  function handleWin() {
    isSolved = true;
    activePair = null;
    playTone(587.33, 0.12);
    setTimeout(() => playTone(783.99, 0.18), 100);

    streak += 1;
    localStorage.setItem('nodeflow_streak', String(streak));
    streakEl.textContent = `${streak}🔥`;

    if (mode === 'daily') {
      const today = todayKey();
      localStorage.setItem('nodeflow_last_day', today);
      document.getElementById('win-eyebrow').textContent = `DAILY PUZZLE · ${today}`;
      document.getElementById('win-time').textContent = `${elapsedSec}s`;
      document.getElementById('win-streak').textContent = `${streak}🔥`;
      winModal.classList.remove('hidden');
      return;
    }

    // Easy / Medium / Hard: show celebratory banner & automatically load the next level!
    const completedLevel = levels[mode];
    levels[mode] += 1;
    solveBanner.textContent = `✅ ${DIFFICULTIES[mode].label} Level ${completedLevel} Complete! Next →`;
    solveBanner.classList.remove('hidden');
    hintEl.textContent = `Great! Loading ${DIFFICULTIES[mode].label} Level ${levels[mode]}…`;

    autoNextTimer = setTimeout(() => {
      loadPuzzle();
    }, 1050);
  }

  function resizeCanvas() {
    const w = wrapEl.clientWidth;
    const h = wrapEl.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPipes();
  }

  function cellCenter(idx) {
    const wRect = wrapEl.getBoundingClientRect();
    const cRect = cellEls[idx].getBoundingClientRect();
    return {
      x: cRect.left - (wRect.left + wrapEl.clientLeft) + cRect.width / 2,
      y: cRect.top - (wRect.top + wrapEl.clientTop) + cRect.height / 2,
      size: cRect.width,
    };
  }

  function drawPipes() {
    const w = wrapEl.clientWidth;
    const h = wrapEl.clientHeight;
    ctx.clearRect(0, 0, w, h);
    if (cellEls.length === 0) return;

    const sampleSize = cellEls[0].getBoundingClientRect().width || 44;

    paths.forEach((path, pairId) => {
      if (path.length === 0) return;
      const color = PAIR_META[pairId].color;

      ctx.fillStyle = color + '28';
      path.forEach((idx) => {
        const c = cellCenter(idx);
        ctx.beginPath();
        ctx.roundRect(c.x - c.size * 0.44, c.y - c.size * 0.44, c.size * 0.88, c.size * 0.88, 8);
        ctx.fill();
      });

      if (path.length < 2) return;

      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(8, sampleSize * 0.34);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach((idx, i) => {
        const pt = cellCenter(idx);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
    });
  }

  function getCellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const cell = el ? el.closest('.cell') : null;
    return cell ? Number(cell.dataset.index) : null;
  }

  function ownerOfCell(idx) {
    for (let id = 0; id < paths.length; id++) {
      if (paths[id].includes(idx)) return id;
    }
    return null;
  }

  function handlePointerDown(idx) {
    if (isSolved || idx === null) return;

    if (endpoints.has(idx)) {
      const pairId = endpoints.get(idx);
      paths[pairId] = [idx];
      activePair = pairId;
      playTone(330, 0.06);
      drawPipes();
      updateStats();
      return;
    }

    const existingOwner = ownerOfCell(idx);
    if (existingOwner !== null) {
      const pos = paths[existingOwner].indexOf(idx);
      paths[existingOwner] = paths[existingOwner].slice(0, pos + 1);
      activePair = existingOwner;
      drawPipes();
      updateStats();
    }
  }

  function stepIntoCell(idx) {
    const path = paths[activePair];
    if (path.length === 0) return false;

    const last = path[path.length - 1];
    if (idx === last) return false;

    const selfPos = path.indexOf(idx);
    if (selfPos !== -1) {
      paths[activePair] = path.slice(0, selfPos + 1);
      return true;
    }

    if (!neighbors(last, gridSize).includes(idx)) return false;

    const { a, b } = pairEndpoints[activePair];
    if (path.length > 1 && (last === a || last === b)) return false;

    if (endpoints.has(idx) && endpoints.get(idx) !== activePair) return false;

    const other = ownerOfCell(idx);
    if (other !== null && other !== activePair) {
      const cutPos = paths[other].indexOf(idx);
      paths[other] = paths[other].slice(0, cutPos);
    }

    path.push(idx);
    if (endpoints.has(idx) && endpoints.get(idx) === activePair && path.length > 1) {
      playTone(523.25, 0.1);
    } else {
      playTone(280 + path.length * 14, 0.04);
    }
    return true;
  }

  function handlePointerMove(idx) {
    if (isSolved || activePair === null || idx === null) return;
    const path = paths[activePair];
    if (path.length === 0) return;

    const last = path[path.length - 1];
    if (idx === last) return;

    let changed = false;
    if (neighbors(last, gridSize).includes(idx) || path.includes(idx)) {
      changed = stepIntoCell(idx);
    } else {
      // Allow fast straight-line drags across multiple cells in the same row or column.
      const r1 = Math.floor(last / gridSize);
      const c1 = last % gridSize;
      const r2 = Math.floor(idx / gridSize);
      const c2 = idx % gridSize;
      if (r1 === r2 || c1 === c2) {
        const dr = Math.sign(r2 - r1);
        const dc = Math.sign(c2 - c1);
        let cr = r1;
        let cc = c1;
        while (cr !== r2 || cc !== c2) {
          cr += dr;
          cc += dc;
          const nextIdx = cr * gridSize + cc;
          if (!stepIntoCell(nextIdx)) break;
          changed = true;
        }
      }
    }

    if (changed) {
      drawPipes();
      updateStats();
    }
  }

  boardEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    handlePointerDown(getCellFromPoint(e.clientX, e.clientY));
  });
  window.addEventListener('pointermove', (e) => {
    if (activePair !== null) handlePointerMove(getCellFromPoint(e.clientX, e.clientY));
  });
  window.addEventListener('pointerup', () => { activePair = null; });

  const tabs = [
    { id: 'tab-easy', mode: 'easy' },
    { id: 'tab-medium', mode: 'medium' },
    { id: 'tab-hard', mode: 'hard' },
    { id: 'tab-daily', mode: 'daily' },
  ];
  function setMode(nextMode) {
    mode = nextMode;
    tabs.forEach((x) => document.getElementById(x.id).classList.toggle('active', x.mode === mode));
    loadPuzzle();
  }
  tabs.forEach((t) => {
    document.getElementById(t.id).addEventListener('click', () => setMode(t.mode));
  });

  document.getElementById('btn-clear').addEventListener('click', () => {
    if (isSolved) return;
    paths = pairEndpoints.map(() => []);
    drawPipes();
    updateStats();
  });

  document.getElementById('btn-next-puzzle').addEventListener('click', () => {
    setMode('easy');
  });

  document.getElementById('btn-share').addEventListener('click', async () => {
    const shareText = `Node Flow (${todayKey()}) · ⏱ ${elapsedSec}s · 🔥 ${streak} Solved\nPlayed on Technojanlogy Arcade`;
    try {
      await navigator.clipboard.writeText(shareText);
      document.getElementById('btn-share').textContent = '✅ Copied!';
      setTimeout(() => { document.getElementById('btn-share').textContent = '📋 Copy Result'; }, 1800);
    } catch {
      hintEl.textContent = shareText;
    }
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

  window.addEventListener('resize', resizeCanvas);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resizeCanvas).observe(wrapEl);
  if (window.presenceTracker) window.presenceTracker.init();

  loadPuzzle();
})();
