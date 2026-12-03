(() => {
  const GRID_SIZE = 5;
  const ITEMS = {
    p1: { id: 'p1', emoji: '🌱', name: 'Sprout', pts: 2, next: 'p2' },
    p2: { id: 'p2', emoji: '🌿', name: 'Bush', pts: 5, next: 'p3' },
    p3: { id: 'p3', emoji: '🌳', name: 'Oak Tree', pts: 12, next: 'p4' },
    p4: { id: 'p4', emoji: '🌸', name: 'Blossom', pts: 25, next: 'p5' },
    p5: { id: 'p5', emoji: '🏡', name: 'Cottage', pts: 60, next: 'p6' },
    p6: { id: 'p6', emoji: '🌬️', name: 'Windmill', pts: 140, next: 'p7' },
    p7: { id: 'p7', emoji: '🏰', name: 'Sky Castle', pts: 350, next: null },
    w1: { id: 'w1', emoji: '💧', name: 'Dew', pts: 2, next: 'w2' },
    w2: { id: 'w2', emoji: '🌊', name: 'Brook', pts: 6, next: 'w3' },
    w3: { id: 'w3', emoji: '🐟', name: 'Koi Pond', pts: 18, next: 'w4' },
    w4: { id: 'w4', emoji: '⛵', name: 'Sailboat', pts: 55, next: 'w5' },
    w5: { id: 'w5', emoji: '🏮', name: 'Lighthouse', pts: 160, next: null },
  };
  const ALL_ORDER = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'w1', 'w2', 'w3', 'w4', 'w5'];

  let board = new Array(GRID_SIZE * GRID_SIZE).fill(null);
  let merges = 0;
  let discovered = new Set(['p1', 'w1']);
  let selectedIdx = null;
  let dragStartIdx = null;
  let clearMode = false;
  let muted = localStorage.getItem('chromapop_muted') === '1';
  let audioCtx = null;

  const gridEl = document.getElementById('island-grid');
  const wrapEl = document.getElementById('island-wrap');
  const floatingLayer = document.getElementById('floating-layer');
  const harmonyEl = document.getElementById('harmony-val');
  const wondersEl = document.getElementById('wonders-val');
  const mergesEl = document.getElementById('merges-val');
  const hintEl = document.getElementById('status-hint');
  const recycleBtn = document.getElementById('btn-recycle');
  const bookModal = document.getElementById('book-modal');
  const bookGridEl = document.getElementById('book-grid');
  const cellEls = [];

  function playChime(pitch = 440) {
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
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.25, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  function loadState() {
    try {
      const savedBoard = JSON.parse(localStorage.getItem('tinyworld_board') || 'null');
      const savedDisc = JSON.parse(localStorage.getItem('tinyworld_discovered') || 'null');
      merges = Number(localStorage.getItem('tinyworld_merges') || 0);
      if (Array.isArray(savedBoard) && savedBoard.length === board.length) {
        board = savedBoard;
        if (Array.isArray(savedDisc)) discovered = new Set(savedDisc);
        return;
      }
    } catch {}
    seedStarterIsland();
  }

  function seedStarterIsland() {
    board = new Array(GRID_SIZE * GRID_SIZE).fill(null);
    board[6] = 'p1';
    board[8] = 'p1';
    board[12] = 'w1';
    board[16] = 'w1';
    board[18] = 'p2';
    discovered = new Set(['p1', 'p2', 'w1']);
    merges = 0;
    saveState();
  }

  function saveState() {
    try {
      localStorage.setItem('tinyworld_board', JSON.stringify(board));
      localStorage.setItem('tinyworld_discovered', JSON.stringify(Array.from(discovered)));
      localStorage.setItem('tinyworld_merges', String(merges));
    } catch {}
  }

  function buildDOM() {
    gridEl.innerHTML = '';
    cellEls.length = 0;
    for (let i = 0; i < board.length; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.index = String(i);
      gridEl.appendChild(cell);
      cellEls.push(cell);
    }
  }

  function getMergeResult(idA, idB) {
    if (!idA || !idB) return null;
    if (idA === idB && ITEMS[idA] && ITEMS[idA].next) {
      return ITEMS[idA].next;
    }
    // Cozy cross-merge: Sprout + Dew = Blossom!
    if ((idA === 'p1' && idB === 'w1') || (idA === 'w1' && idB === 'p1')) {
      return 'p4';
    }
    return null;
  }

  function computeHarmony() {
    return board.reduce((sum, id) => sum + (id && ITEMS[id] ? ITEMS[id].pts : 0), 0);
  }

  function render() {
    harmonyEl.textContent = computeHarmony().toLocaleString();
    wondersEl.textContent = `${discovered.size} / ${ALL_ORDER.length}`;
    mergesEl.textContent = merges.toLocaleString();
    recycleBtn.classList.toggle('active', clearMode);

    const selectedItem = selectedIdx !== null ? board[selectedIdx] : null;

    for (let i = 0; i < board.length; i++) {
      const cell = cellEls[i];
      cell.innerHTML = '';
      cell.classList.remove('selected', 'merge-hint', 'clear-target');

      const id = board[i];
      if (id && ITEMS[id]) {
        const chip = document.createElement('div');
        chip.className = 'item-chip';
        chip.innerHTML = `<span class="item-emoji">${ITEMS[id].emoji}</span><span class="item-lvl">${ITEMS[id].name}</span>`;
        cell.appendChild(chip);

        if (clearMode) cell.classList.add('clear-target');
        if (i === selectedIdx) cell.classList.add('selected');
        else if (selectedItem && getMergeResult(selectedItem, id)) {
          cell.classList.add('merge-hint');
        }
      }
    }
  }

  function spawnFloat(idx, text) {
    const cell = cellEls[idx];
    const wRect = wrapEl.getBoundingClientRect();
    const cRect = cell.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    el.style.left = `${cRect.left - wRect.left + cRect.width / 2}px`;
    el.style.top = `${cRect.top - wRect.top + cRect.height / 2}px`;
    floatingLayer.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  function spawnItem(id, silent = false) {
    const empties = [];
    board.forEach((v, i) => { if (!v) empties.push(i); });
    if (empties.length === 0) {
      hintEl.textContent = 'Island is full! Merge matching items or tap Clear 🧹.';
      return false;
    }
    const idx = empties[Math.floor(Math.random() * empties.length)];
    board[idx] = id;
    discovered.add(id);
    if (!silent) playChime(340);
    saveState();
    render();
    return true;
  }

  function interactCells(fromIdx, toIdx) {
    if (fromIdx === toIdx) return;
    const fromId = board[fromIdx];
    const toId = board[toIdx];
    if (!fromId) return;

    const merged = getMergeResult(fromId, toId);
    if (merged) {
      board[fromIdx] = null;
      board[toIdx] = merged;
      merges += 1;
      const isNew = !discovered.has(merged);
      discovered.add(merged);
      playChime(isNew ? 660 : 500);
      spawnFloat(toIdx, isNew ? `✨ NEW: ${ITEMS[merged].name}!` : `${ITEMS[merged].emoji} ${ITEMS[merged].name}`);
      hintEl.textContent = isNew
        ? `Discovered ${ITEMS[merged].emoji} ${ITEMS[merged].name}!`
        : `Merged into ${ITEMS[merged].emoji} ${ITEMS[merged].name}!`;
      selectedIdx = null;
      saveState();
      render();
      return;
    }

    // Move or swap on island
    board[toIdx] = fromId;
    board[fromIdx] = toId;
    selectedIdx = null;
    playChime(290);
    saveState();
    render();
  }

  function handleCellTap(idx) {
    if (clearMode) {
      if (board[idx]) {
        board[idx] = null;
        clearMode = false;
        playChime(220);
        hintEl.textContent = 'Space cleared! Keep building your island.';
        saveState();
        render();
      }
      return;
    }

    if (selectedIdx === null) {
      if (board[idx]) {
        selectedIdx = idx;
        render();
      }
      return;
    }

    if (selectedIdx === idx) {
      selectedIdx = null;
      render();
      return;
    }

    interactCells(selectedIdx, idx);
  }

  function renderBook() {
    bookGridEl.innerHTML = '';
    ALL_ORDER.forEach((id) => {
      const item = ITEMS[id];
      const unlocked = discovered.has(id);
      const card = document.createElement('div');
      card.className = `book-card ${unlocked ? '' : 'locked'}`.trim();
      card.innerHTML = `<span>${unlocked ? item.emoji : '❓'}</span><small>${unlocked ? item.name : 'Locked'}</small>`;
      bookGridEl.appendChild(card);
    });
  }

  function getCellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const cell = el ? el.closest('.cell') : null;
    return cell ? Number(cell.dataset.index) : null;
  }

  // Init & Events
  buildDOM();
  loadState();
  render();
  if (window.presenceTracker) {
    window.presenceTracker.init();
    window.presenceTracker.recordPlay();
  }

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

  gridEl.addEventListener('pointerdown', (e) => {
    const idx = getCellFromPoint(e.clientX, e.clientY);
    if (idx !== null) dragStartIdx = idx;
  });

  window.addEventListener('pointerup', (e) => {
    if (dragStartIdx === null) return;
    const endIdx = getCellFromPoint(e.clientX, e.clientY);
    const start = dragStartIdx;
    dragStartIdx = null;
    if (endIdx === null) return;

    if (endIdx !== start && board[start]) {
      clearMode = false;
      interactCells(start, endIdx);
    } else {
      handleCellTap(endIdx);
    }
  });

  document.getElementById('btn-spawn-plant').addEventListener('click', () => { clearMode = false; spawnItem('p1'); });
  document.getElementById('btn-spawn-water').addEventListener('click', () => { clearMode = false; spawnItem('w1'); });
  document.getElementById('btn-spawn-pack').addEventListener('click', () => {
    clearMode = false;
    let added = 0;
    for (let i = 0; i < 3; i++) {
      if (spawnItem(Math.random() < 0.65 ? 'p1' : 'w1', true)) added += 1;
    }
    if (added > 0) playChime(420);
  });

  recycleBtn.addEventListener('click', () => {
    clearMode = !clearMode;
    selectedIdx = null;
    hintEl.textContent = clearMode ? 'Tap any item on the island to remove it.' : 'Tap or drag two matching items together!';
    render();
  });

  document.getElementById('btn-book').addEventListener('click', () => {
    renderBook();
    bookModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-book').addEventListener('click', () => bookModal.classList.add('hidden'));

  document.getElementById('btn-reset').addEventListener('click', () => {
    seedStarterIsland();
    selectedIdx = null;
    clearMode = false;
    if (window.presenceTracker) window.presenceTracker.recordPlay();
    hintEl.textContent = 'Fresh island ready! Start merging.';
    render();
  });
})();
