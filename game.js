(() => {
  const GRID_SIZE = 6;
  const WILD_TIER = 'wild';
  const TIER_META = [
    null,
    { symbol: '●', color: '#fb7185' },
    { symbol: '◆', color: '#fbbf24' },
    { symbol: '▲', color: '#34d399' },
    { symbol: '⬡', color: '#38bdf8' },
    { symbol: '★', color: '#a78bfa' },
    { symbol: '☀', color: '#f472b6' },
    { symbol: '✦', color: '#2dd4bf' },
    { symbol: '♛', color: '#fde047' },
    { symbol: '∞', color: '#c084fc' },
    { symbol: '⚡', color: '#fb923c' },
    { symbol: '❖', color: '#60a5fa' },
    { symbol: '✿', color: '#4ade80' },
  ];

  // State
  let grid = [];
  let score = 0;
  let bestScore = Number(localStorage.getItem('prspop_best') || localStorage.getItem('chromapop_best') || 0);
  let highTier = 1;
  let allTimeBestTier = Number(localStorage.getItem('prspop_best_tier') || 1);
  let maxComboRun = 1;
  let hammers = 1;
  let hammerActive = false;
  let isAnimating = false;
  let currentTile = 1;
  let nextTile = 1;
  let holdTile = null;
  let heldThisTurn = false;
  let hoverIdx = null;
  let kbdIdx = 0;
  let isPointerDragging = false;
  let particles = [];
  let rafId = null;

  // DOM
  const boardEl = document.getElementById('board');
  const boardWrapEl = document.getElementById('board-wrap');
  const fxCanvas = document.getElementById('fx-canvas');
  const fxCtx = fxCanvas.getContext('2d');
  const floatingLayer = document.getElementById('floating-layer');
  const scoreEl = document.getElementById('score-val');
  const bestEl = document.getElementById('best-val');
  const highNumBadge = document.getElementById('high-num-badge');
  const highNumValEl = document.getElementById('high-num-val');
  const allTimeHighSubEl = document.getElementById('alltime-high-sub');
  const currentSlotEl = document.getElementById('current-slot');
  const nextSlotEl = document.getElementById('next-slot');
  const holdSlotEl = document.getElementById('hold-slot');
  const hammerBtn = document.getElementById('btn-hammer');
  const hammerCountEl = document.getElementById('hammer-count');
  const holdBtn = document.getElementById('btn-hold');
  const statusHintEl = document.getElementById('status-hint');

  const helpModal = document.getElementById('help-modal');
  const gameoverModal = document.getElementById('gameover-modal');
  const tierLegendEl = document.getElementById('tier-legend');

  const soundBtn = document.getElementById('btn-sound');
  const soundIcon = document.getElementById('sound-icon');
  const themeBtn = document.getElementById('btn-theme');
  const themeIcon = document.getElementById('theme-icon');

  const cellEls = [];

  function init() {
    applyStoredPreferences();
    if (window.presenceTracker) {
      window.presenceTracker.init();
    }
    buildBoardDOM();
    buildLegend();
    bindEvents();
    resizeCanvas();
    startNewGame();
  }

  function applyStoredPreferences() {
    const theme = localStorage.getItem('prspop_theme') || localStorage.getItem('chromapop_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    themeIcon.textContent = theme === 'light' ? '🌙' : '☀️';
    soundIcon.textContent = window.soundEngine.muted ? '🔇' : '🔊';
  }

  /**
   * Formats sequential numbers (1, 2, 3, 4 ... 10, 11, 12...) or WILD.
   */
  function formatTileNumber(tier) {
    if (tier === WILD_TIER) return 'WILD';
    return String(tier);
  }

  function getTierClass(tier) {
    if (tier === WILD_TIER) return 'tier-wild';
    const paletteIdx = ((tier - 1) % 12) + 1;
    return `tier-${paletteIdx}`;
  }

  function getTierMeta(tier) {
    if (tier === WILD_TIER) return { symbol: '★', color: '#38bdf8' };
    const idx = ((tier - 1) % 12) + 1;
    return TIER_META[idx];
  }

  function buildBoardDOM() {
    boardEl.innerHTML = '';
    cellEls.length = 0;
    for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');
      boardEl.appendChild(cell);
      cellEls.push(cell);
    }
  }

  function buildLegend() {
    tierLegendEl.innerHTML = '';
    for (let t = 1; t <= 12; t++) {
      const meta = getTierMeta(t);
      const chip = document.createElement('div');
      chip.className = `legend-chip ${getTierClass(t)}`;
      chip.textContent = `${meta.symbol} ${formatTileNumber(t)}`;
      tierLegendEl.appendChild(chip);
    }
  }

  function createTileElement(tier, extraClass = '') {
    const el = document.createElement('div');
    el.className = `tile ${getTierClass(tier)} ${extraClass}`.trim();

    const meta = getTierMeta(tier);
    const label = formatTileNumber(tier);

    const sym = document.createElement('span');
    sym.className = 'tile-symbol';
    sym.textContent = meta.symbol;

    const num = document.createElement('span');
    let lenClass = '';
    if (label.length === 3) lenClass = 'len-3';
    else if (label.length >= 4) lenClass = 'len-4';
    num.className = `tile-num ${lenClass}`.trim();
    num.textContent = label;

    el.appendChild(sym);
    el.appendChild(num);
    return el;
  }

  function startNewGame() {
    grid = new Array(GRID_SIZE * GRID_SIZE).fill(null);
    score = 0;
    highTier = 2;
    allTimeBestTier = Math.max(allTimeBestTier, highTier);
    maxComboRun = 1;
    hammers = 1;
    hammerActive = false;
    isAnimating = false;
    holdTile = null;
    heldThisTurn = false;
    hoverIdx = null;
    gameoverModal.classList.add('hidden');

    // Seed 5 starter tiles (2s and 4s) spaced apart for immediate merges
    const starterPositions = [7, 10, 15, 22, 27];
    starterPositions.forEach((pos, idx) => {
      grid[pos] = idx % 2 === 0 ? 1 : 2;
    });

    currentTile = pickNextTile();
    nextTile = pickNextTile();
    if (window.presenceTracker) {
      window.presenceTracker.recordPlay();
    }
    setStatusHint('Match <strong>3+</strong> same numbers: <strong>1 → 2 → 3 → 4...</strong> Higher numbers drop as you climb!');
    renderAll();
  }

  function pickNextTile() {
    // Occasional Rainbow Wild tile (~7% chance after score >= 120)
    if (score >= 120 && Math.random() < 0.07) {
      return WILD_TIER;
    }

    const boardNums = grid.filter((v) => typeof v === 'number');
    const boardMax = boardNums.length > 0 ? Math.max(...boardNums) : 2;
    const topCap = Math.max(3, Math.max(boardMax, highTier));

    // Early game: mix 1, 2, and occasional 3
    if (topCap <= 3) {
      const r = Math.random();
      if (r < 0.5) return 1;
      if (r < 0.85) return 2;
      return 3;
    }

    // ~45% chance to drop a number already on the board (biased toward higher numbers) so players can finish merges
    if (boardNums.length > 0 && Math.random() < 0.45) {
      const sorted = [...boardNums].sort((a, b) => b - a);
      const pickIdx = Math.floor(Math.pow(Math.random(), 1.35) * sorted.length);
      return sorted[pickIdx];
    }

    // Otherwise pick across [minSpawn .. topCap] so high numbers keep appearing in PLACE & NEXT
    const minSpawn = Math.max(1, topCap - 4);
    const span = topCap - minSpawn + 1;
    // Slight bias toward middle-to-high numbers so players can keep climbing
    return minSpawn + Math.floor(Math.pow(Math.random(), 0.78) * span);
  }

  function setStatusHint(html) {
    statusHintEl.innerHTML = html;
  }

  function updateHighBadge(bump = false) {
    highNumBadge.className = `mini-tier-badge ${getTierClass(highTier)}`;
    highNumValEl.textContent = formatTileNumber(highTier);
    allTimeHighSubEl.textContent = `MAX ${formatTileNumber(allTimeBestTier)}`;
    if (bump) {
      highNumBadge.classList.remove('bump');
      void highNumBadge.offsetWidth;
      highNumBadge.classList.add('bump');
    }
  }

  function renderAll() {
    scoreEl.textContent = score.toLocaleString();
    bestEl.textContent = bestScore.toLocaleString();
    updateHighBadge(false);

    currentSlotEl.innerHTML = '';
    currentSlotEl.appendChild(createTileElement(currentTile));

    nextSlotEl.innerHTML = '';
    nextSlotEl.appendChild(createTileElement(nextTile));

    holdSlotEl.innerHTML = '';
    if (holdTile !== null) {
      holdSlotEl.classList.remove('empty-slot');
      holdSlotEl.appendChild(createTileElement(holdTile));
    } else {
      holdSlotEl.classList.add('empty-slot');
      holdSlotEl.innerHTML = '<span class="slot-hint">SWAP</span>';
    }

    holdBtn.classList.toggle('disabled', heldThisTurn || isAnimating);

    hammerCountEl.textContent = String(hammers);
    hammerBtn.classList.toggle('active-tool', hammerActive);
    hammerBtn.classList.toggle('disabled', hammers <= 0 || isAnimating);

    renderGrid();
  }

  function renderGrid(animatedIndices = {}) {
    const previewGroup = getPreviewMatches(hoverIdx);

    for (let i = 0; i < grid.length; i++) {
      const cell = cellEls[i];
      cell.innerHTML = '';
      cell.classList.remove('preview-target', 'match-pulse', 'hammer-target');

      const val = grid[i];
      if (val !== null) {
        const animClass = animatedIndices[i] || '';
        cell.appendChild(createTileElement(val, animClass));
        if (hammerActive) {
          cell.classList.add('hammer-target');
        }
        if (previewGroup.has(i)) {
          cell.classList.add('match-pulse');
        }
      } else if (!hammerActive && hoverIdx === i && !isAnimating) {
        cell.classList.add('preview-target');
        cell.appendChild(createTileElement(currentTile, 'tile-ghost'));
      }
    }
  }

  function getNeighbors(idx) {
    const r = Math.floor(idx / GRID_SIZE);
    const c = idx % GRID_SIZE;
    const out = [];
    if (r > 0) out.push(idx - GRID_SIZE);
    if (r < GRID_SIZE - 1) out.push(idx + GRID_SIZE);
    if (c > 0) out.push(idx - 1);
    if (c < GRID_SIZE - 1) out.push(idx + 1);
    return out;
  }

  function findConnectedGroup(startIdx, targetTier, tempGrid = grid) {
    const visited = new Set([startIdx]);
    const queue = [startIdx];
    while (queue.length > 0) {
      const curr = queue.shift();
      for (const n of getNeighbors(curr)) {
        if (!visited.has(n) && tempGrid[n] === targetTier) {
          visited.add(n);
          queue.push(n);
        }
      }
    }
    return Array.from(visited);
  }

  function resolveWildTargetTier(idx) {
    const neighborTiers = new Set();
    for (const n of getNeighbors(idx)) {
      if (grid[n] !== null && grid[n] !== WILD_TIER) {
        neighborTiers.add(grid[n]);
      }
    }
    let bestCandidate = null;
    let bestCandidateScore = -1;
    for (const t of neighborTiers) {
      const sim = grid.slice();
      sim[idx] = t;
      const group = findConnectedGroup(idx, t, sim);
      if (group.length >= 3 && group.length * t > bestCandidateScore) {
        bestCandidateScore = group.length * t;
        bestCandidate = t;
      }
    }
    if (bestCandidate !== null) return bestCandidate;
    return neighborTiers.size > 0 ? Math.max(...neighborTiers) : 1;
  }

  function getPreviewMatches(idx) {
    if (idx === null || hammerActive || isAnimating || grid[idx] !== null) {
      return new Set();
    }
    const effectiveTier = currentTile === WILD_TIER ? resolveWildTargetTier(idx) : currentTile;
    const sim = grid.slice();
    sim[idx] = effectiveTier;
    const group = findConnectedGroup(idx, effectiveTier, sim);
    if (group.length >= 3) {
      return new Set(group.filter((i) => i !== idx));
    }
    return new Set();
  }

  async function handleCellAction(idx) {
    if (isAnimating || idx === null || idx < 0 || idx >= grid.length) return;

    if (hammerActive) {
      if (grid[idx] !== null && hammers > 0) {
        hammers -= 1;
        hammerActive = false;
        const removedTier = grid[idx];
        grid[idx] = null;
        window.soundEngine.playHammer();
        emitBurst(idx, getTierMeta(removedTier).color, 16);
        spawnFloatingText(idx, 'Cleared!');
        setStatusHint('Tile cleared! Keep climbing higher.');
        hoverIdx = null;
        renderAll();
      }
      return;
    }

    if (grid[idx] !== null) return;

    isAnimating = true;
    hoverIdx = null;
    const placedTier = currentTile === WILD_TIER ? resolveWildTargetTier(idx) : currentTile;
    grid[idx] = placedTier;
    heldThisTurn = false;

    window.soundEngine.playPlace();
    addScore(placedTier * 10);
    renderGrid({ [idx]: 'tile-spawn' });

    let combo = 0;

    while (true) {
      const tier = grid[idx];
      if (tier === null) break;

      const group = findConnectedGroup(idx, tier);
      if (group.length < 3) break;

      combo += 1;
      maxComboRun = Math.max(maxComboRun, combo);

      await wait(140);

      const consumeAnims = {};
      group.forEach((cellIdx) => {
        if (cellIdx !== idx) consumeAnims[cellIdx] = 'tile-consume';
      });
      renderGrid(consumeAnims);
      await wait(155);

      const newTier = tier + 1;
      group.forEach((cellIdx) => {
        grid[cellIdx] = null;
      });
      grid[idx] = newTier;

      const isNewRunHigh = newTier > highTier;
      const isNewAllTimeHigh = newTier > allTimeBestTier;
      if (isNewRunHigh) {
        highTier = newTier;
      }
      if (isNewAllTimeHigh) {
        allTimeBestTier = newTier;
        localStorage.setItem('prspop_best_tier', String(allTimeBestTier));
      }
      if (isNewRunHigh || isNewAllTimeHigh) {
        updateHighBadge(true);
      }

      const gained = group.length * newTier * 25 * combo;
      addScore(gained);

      window.soundEngine.playMerge(combo, newTier);
      emitBurst(idx, getTierMeta(newTier).color, 18 + combo * 6);

      const numLabel = formatTileNumber(newTier);
      if (combo >= 2) {
        spawnFloatingText(idx, `${combo}x COMBO! +${gained.toLocaleString()}`, true);
      } else if (isNewRunHigh) {
        spawnFloatingText(idx, `★ HIGH #${numLabel}!`, true);
      } else {
        spawnFloatingText(idx, `+${gained.toLocaleString()}`);
      }

      if (combo >= 3) {
        hammers += 1;
        setStatusHint(`🔥 <strong>${combo}x Combo!</strong> Earned +1 Clear Hammer (🔨)`);
      } else if (isNewAllTimeHigh) {
        setStatusHint(`🏆 <strong>New All-Time High Number: ${numLabel}!</strong>`);
      } else if (isNewRunHigh) {
        setStatusHint(`✨ Reached <strong>#${numLabel}</strong>! Keep merging higher.`);
      }

      renderGrid({ [idx]: 'tile-upgrade' });
      await wait(160);
    }

    currentTile = nextTile;
    nextTile = pickNextTile();
    isAnimating = false;
    renderAll();

    if (isBoardFull()) {
      triggerGameOver();
    }
  }

  function addScore(points) {
    score += points;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem('prspop_best', String(bestScore));
    }
    scoreEl.textContent = score.toLocaleString();
    bestEl.textContent = bestScore.toLocaleString();
  }

  function isBoardFull() {
    return grid.every((cell) => cell !== null);
  }

  function triggerGameOver() {
    window.soundEngine.playGameOver();
    document.getElementById('go-score').textContent = score.toLocaleString();
    document.getElementById('go-best').textContent = bestScore.toLocaleString();
    document.getElementById('go-high-num').textContent = formatTileNumber(highTier);
    document.getElementById('go-alltime-num').textContent = formatTileNumber(allTimeBestTier);
    document.getElementById('go-combo').textContent = `${maxComboRun}x`;
    document.getElementById('new-record-pill').classList.toggle('hidden', score < bestScore || score === 0);
    gameoverModal.classList.remove('hidden');
  }

  function handleHoldSwap() {
    if (isAnimating || heldThisTurn) return;
    hammerActive = false;
    if (holdTile === null) {
      holdTile = currentTile;
      currentTile = nextTile;
      nextTile = pickNextTile();
    } else {
      const tmp = currentTile;
      currentTile = holdTile;
      holdTile = tmp;
    }
    heldThisTurn = true;
    window.soundEngine.playSwap();
    renderAll();
  }

  function toggleHammer() {
    if (isAnimating || hammers <= 0) return;
    hammerActive = !hammerActive;
    setStatusHint(
      hammerActive
        ? '🔨 <strong>Tap any tile</strong> on the board to clear it.'
        : 'Match <strong>3+</strong> same numbers: <strong>1 → 2 → 3 → 4...</strong> Higher numbers drop as you climb!'
    );
    renderAll();
  }

  function spawnFloatingText(cellIdx, text, isCombo = false) {
    const cell = cellEls[cellIdx];
    const wrapRect = boardWrapEl.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();

    const el = document.createElement('div');
    el.className = `float-text ${isCombo ? 'float-combo' : ''}`.trim();
    el.textContent = text;
    el.style.left = `${cellRect.left - wrapRect.left + cellRect.width / 2}px`;
    el.style.top = `${cellRect.top - wrapRect.top + cellRect.height / 2}px`;

    floatingLayer.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  function resizeCanvas() {
    const rect = boardWrapEl.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    fxCanvas.width = rect.width * dpr;
    fxCanvas.height = rect.height * dpr;
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function emitBurst(cellIdx, color, count = 18) {
    const cell = cellEls[cellIdx];
    const wrapRect = boardWrapEl.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const cx = cellRect.left - wrapRect.left + cellRect.width / 2;
    const cy = cellRect.top - wrapRect.top + cellRect.height / 2;

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 1.6 + Math.random() * 3.4;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2.5 + Math.random() * 3.5,
        color,
        alpha: 1,
      });
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tickParticles);
    }
  }

  function tickParticles() {
    const rect = boardWrapEl.getBoundingClientRect();
    fxCtx.clearRect(0, 0, rect.width, rect.height);

    particles = particles.filter((p) => p.alpha > 0.04);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.alpha *= 0.91;

      fxCtx.globalAlpha = p.alpha;
      fxCtx.fillStyle = p.color;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.globalAlpha = 1;

    if (particles.length > 0) {
      rafId = requestAnimationFrame(tickParticles);
    } else {
      rafId = null;
    }
  }

  function getCellFromPoint(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const cell = el ? el.closest('.cell') : null;
    if (!cell) return null;
    return Number(cell.dataset.index);
  }

  function bindEvents() {
    window.addEventListener('resize', resizeCanvas);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(resizeCanvas).observe(boardWrapEl);
    }

    boardEl.addEventListener('pointerdown', (e) => {
      if (isAnimating) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      isPointerDragging = true;
      const idx = getCellFromPoint(e.clientX, e.clientY);
      if (idx !== null && idx !== hoverIdx) {
        hoverIdx = idx;
        renderGrid();
      }
    });

    boardEl.addEventListener('pointermove', (e) => {
      if (isAnimating) return;
      if (e.pointerType === 'touch' && !isPointerDragging) return;
      const idx = getCellFromPoint(e.clientX, e.clientY);
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        renderGrid();
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!isPointerDragging) return;
      isPointerDragging = false;
      const idx = getCellFromPoint(e.clientX, e.clientY);
      if (idx !== null) {
        handleCellAction(idx);
      } else {
        hoverIdx = null;
        renderGrid();
      }
    });

    boardEl.addEventListener('pointerleave', () => {
      if (!isPointerDragging && hoverIdx !== null) {
        hoverIdx = null;
        renderGrid();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!helpModal.classList.contains('hidden') || !gameoverModal.classList.contains('hidden')) {
        if (e.key === 'Escape') {
          helpModal.classList.add('hidden');
        }
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        handleHoldSwap();
        return;
      }

      const row = Math.floor(kbdIdx / GRID_SIZE);
      const col = kbdIdx % GRID_SIZE;
      let moved = false;

      if (e.key === 'ArrowRight' && col < GRID_SIZE - 1) { kbdIdx += 1; moved = true; }
      else if (e.key === 'ArrowLeft' && col > 0) { kbdIdx -= 1; moved = true; }
      else if (e.key === 'ArrowDown' && row < GRID_SIZE - 1) { kbdIdx += GRID_SIZE; moved = true; }
      else if (e.key === 'ArrowUp' && row > 0) { kbdIdx -= GRID_SIZE; moved = true; }
      else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleCellAction(kbdIdx);
        return;
      }

      if (moved) {
        e.preventDefault();
        cellEls.forEach((c) => c.classList.remove('kbd-focus'));
        cellEls[kbdIdx].classList.add('kbd-focus');
        hoverIdx = kbdIdx;
        renderGrid();
      }
    });

    holdBtn.addEventListener('click', handleHoldSwap);
    hammerBtn.addEventListener('click', toggleHammer);
    document.getElementById('btn-restart').addEventListener('click', startNewGame);
    document.getElementById('btn-play-again').addEventListener('click', startNewGame);

    soundBtn.addEventListener('click', () => {
      const muted = window.soundEngine.toggleMute();
      soundIcon.textContent = muted ? '🔇' : '🔊';
    });

    themeBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('prspop_theme', next);
      themeIcon.textContent = next === 'light' ? '🌙' : '☀️';
    });

    document.getElementById('btn-help').addEventListener('click', () => helpModal.classList.remove('hidden'));
    document.getElementById('btn-close-help').addEventListener('click', () => helpModal.classList.add('hidden'));
    document.getElementById('btn-start-play').addEventListener('click', () => helpModal.classList.add('hidden'));
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  init();
})();
