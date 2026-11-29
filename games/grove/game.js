/*
 * Guava Grove — presentation. Draws the board, ladder and tray, handles
 * dragging (touch, mouse and keyboard), plays merges and harvests, keeps the
 * score, best and best stage, saves after every move with one undo step, and
 * talks to the native shell for haptics. The rules are all in engine.js.
 */
(function () {
  'use strict';

  var E = window.Engine;
  var KEY_STATE = 'guava-grove:state';
  var KEY_UNDO = 'guava-grove:undo';
  var KEY_BEST = 'guava-grove:best';
  var KEY_TOP = 'guava-grove:top';
  var KEY_SEEN = 'guava-grove:seen-rules';
  var params = new URLSearchParams(location.search);
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tile colours by stage (0 is the bee), matching the .tN classes, for particles.
  var TILE = ['#ffe28a', '#efe2c6', '#cfe2b0', '#f9d9de', '#f29b90', '#efc673', '#e4505d', '#9a62d0', '#3f5b56'];
  var MERGE_STEP = 270;   // ms between links of a merge chain

  // --- storage and bridge -----------------------------------------------------

  function load(key) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function save(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* private mode or full: play on without saving */ }
  }
  function haptic(kind) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic) {
        window.webkit.messageHandlers.haptic.postMessage(kind);
      } else if (window.AndroidBridge && window.AndroidBridge.haptic) {
        window.AndroidBridge.haptic(kind);
      }
    } catch (e) { /* no shell */ }
  }

  // --- elements ---------------------------------------------------------------

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $('board'), stageEl = $('stage'), fxEl = $('fx'), flashEl = $('flash'), calloutEl = $('callout');
  var scoreEl = $('score'), bestEl = $('best'), ladderEl = $('ladder'), trayEl = $('tray');
  var dragEl = $('drag'), dragInner = $('dragInner'), toastEl = $('toast'), cardEl = $('card'), liveEl = $('live');
  var slots = Array.prototype.slice.call(trayEl.querySelectorAll('.slot'));
  var newBtn = $('newGame'), undoBtn = $('undo'), cardUndo = $('cardUndo');

  // --- state ------------------------------------------------------------------

  var state = null;
  var undoState = null;          // one step back
  var best = Number(load(KEY_BEST)) || 0;
  var bestTop = Number(load(KEY_TOP)) || 0;   // highest stage ever
  var bestAtStart = best;
  var celebrated = false;
  var shownScore = 0;
  var cells = [];
  var rungs = [];
  var layout = { board: 0, pitch: 0, cell: 0, pad: 0, gap: 0, mini: 0 };

  function startState() {
    if (params.get('demo') === 'true') return demoState();
    var saved = load(KEY_STATE);
    if (saved && E.isValid(saved) && !saved.over) {
      var u = load(KEY_UNDO);
      undoState = u && E.isValid(u) ? u : null;
      return saved;
    }
    var seed = params.get('seed');
    return E.newGame(seed ? Number(seed) : undefined);
  }

  /** One seed from a three-link chain to a first guava, and a domino that harvests a row. */
  function demoState() {
    return E.fromRows([
      '.........',
      '...22....',
      '..1.33...',
      '..1......',
      '.........',
      '.........',
      '.2.......',
      '3213121..',
      '.........'
    ], [{ shape: 'dot', tiers: [1] }, { shape: 'i2h', tiers: [2, 3] }, { bee: true }], { seed: 77 });
  }

  function name(t) { return t === 0 ? 'bee' : E.NAMES[t]; }
  function glyph(t) {
    return '<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><use href="#g' + t + '"></use></svg>';
  }

  // --- layout -----------------------------------------------------------------

  function measure() {
    var app = $('app');
    var cs = getComputedStyle(app);
    var w = app.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var h = app.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    // The website adds a row above the bar for its link back to the games list.
    var topline = $('topline');
    var header = 74 + (topline ? topline.offsetHeight + 14 : 0), gaps = 3 * 14 + 8;
    // Board, plus a tray about a third of it, plus a ladder a ninth of it.
    var board = Math.floor(Math.min(w, 540, (h - header - gaps) / (1.34 + 1 / 9)));
    board = Math.max(board, 240);
    var n = state.size;
    var gap = Math.max(2, Math.round(board * 0.009));
    var pad = gap * 2;
    var cell = (board - 2 * pad - (n - 1) * gap) / n;
    layout = { board: board, gap: gap, pad: pad, cell: cell, pitch: cell + gap, mini: 0 };
    var tray = Math.round(board * 0.34);
    layout.mini = Math.min((board / 3) / 3.4, (tray - 8) / 3.2, layout.pitch * 0.92);
    var root = document.documentElement.style;
    root.setProperty('--board', board + 'px');
    root.setProperty('--tray', tray + 'px');
    root.setProperty('--n', n);
    root.setProperty('--g', gap + 'px');
    root.setProperty('--pad', pad + 'px');
    resizeCanvas();
  }

  // --- rendering --------------------------------------------------------------

  function buildBoard() {
    boardEl.textContent = '';
    cells = [];
    for (var i = 0; i < state.size * state.size; i++) {
      var d = document.createElement('div');
      d.className = 'cell';
      boardEl.appendChild(d);
      cells.push(d);
    }
  }

  function buildLadder() {
    ladderEl.textContent = '';
    rungs = [null];
    for (var t = 1; t <= E.MAX_TIER; t++) {
      if (t > 1) { var a = document.createElement('div'); a.className = 'arrow'; ladderEl.appendChild(a); }
      var r = document.createElement('div');
      r.className = 'rung t' + t;
      r.innerHTML = glyph(t);
      r.title = name(t);
      ladderEl.appendChild(r);
      rungs.push(r);
    }
  }

  /** Paint one board cell as stage t (0 empty). */
  function paintCell(i, t) {
    var el = cells[i];
    el.className = t ? 'cell tile t' + t : 'cell';
    var key = t ? String(t) : '';
    if (el._g !== key) { el.innerHTML = t ? glyph(t) : ''; el._g = key; }
    el.style.removeProperty('--chain');
  }

  function paintBoard(board) {
    for (var i = 0; i < cells.length; i++) paintCell(i, board[i]);
  }

  function renderBoard() {
    paintBoard(state.board);
    boardEl.setAttribute('aria-label', describeBoard());
  }

  function describeBoard() {
    var count = {};
    state.board.forEach(function (t) { if (t) count[t] = (count[t] || 0) + 1; });
    var parts = [];
    for (var t = E.MAX_TIER; t >= 1; t--) if (count[t]) parts.push(count[t] + ' ' + name(t) + (count[t] > 1 ? 's' : ''));
    return 'Board: ' + (parts.length ? parts.join(', ') : 'empty') + '. Score ' + state.score + '.';
  }

  function renderLadder(popTier) {
    for (var t = 1; t <= E.MAX_TIER; t++) {
      var r = rungs[t];
      r.classList.toggle('on', t <= state.top);
      r.classList.toggle('peak', t === bestTop);
      if (t === popTier && !reduceMotion) { r.classList.remove('pop'); void r.offsetWidth; r.classList.add('pop'); }
    }
    ladderEl.setAttribute('aria-label', 'Stages: seed, sprout, blossom, guava, basket, crate, cart, orchard. ' +
      (state.top ? 'This game reached ' + name(state.top) + '.' : 'Nothing grown yet.') +
      (bestTop ? ' Best ever: ' + name(bestTop) + '.' : ''));
  }

  function renderTray(animateIn) {
    slots.forEach(function (slotEl, i) {
      var p = state.tray[i];
      slotEl.textContent = '';
      slotEl.classList.remove('lifted', 'enter');
      slotEl.classList.toggle('cant', !!p && !E.fits(state, p));
      if (!p) { slotEl.setAttribute('aria-label', 'Empty'); return; }
      var mini = drawPiece(p, layout.mini, 'mini-cell', Math.max(1, Math.round(layout.mini * 0.1)));
      mini.className = 'mini';
      if (animateIn && !reduceMotion) {
        mini.style.animationDelay = (i * 70) + 'ms';
        slotEl.classList.add('enter');
      }
      slotEl.appendChild(mini);
      slotEl.setAttribute('aria-label', 'Piece ' + (i + 1) + ': ' + p.tiers.map(name).join(', ') +
        (E.fits(state, p) ? '' : ', does not fit'));
    });
  }

  function drawPiece(piece, size, cellClass, gap) {
    var e = E.extent(piece);
    var wrap = document.createElement('div');
    var pitch = size + gap;
    wrap.style.width = (e.cols * pitch - gap) + 'px';
    wrap.style.height = (e.rows * pitch - gap) + 'px';
    piece.cells.forEach(function (rc, i) {
      var d = document.createElement('div');
      var t = piece.tiers[i];
      d.className = cellClass + ' t' + t;
      d.innerHTML = glyph(t);
      d.style.left = (rc[1] * pitch) + 'px';
      d.style.top = (rc[0] * pitch) + 'px';
      d.style.width = size + 'px';
      d.style.height = size + 'px';
      wrap.appendChild(d);
    });
    return wrap;
  }

  function renderScore(animate) {
    var target = state.score;
    bestEl.textContent = Math.max(best, target);
    if (!animate || reduceMotion) { shownScore = target; scoreEl.textContent = target; return; }
    var from = shownScore, start = performance.now(), dur = Math.min(800, 250 + (target - from) * 2);
    scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump');
    (function tick(now) {
      var t = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - t, 3);
      shownScore = Math.round(from + (target - from) * eased);
      scoreEl.textContent = shownScore;
      if (t < 1) requestAnimationFrame(tick);
    })(start);
  }

  function renderUndo() {
    undoBtn.disabled = !undoState;
    cardUndo.hidden = !undoState;
  }

  function renderAll() {
    renderBoard();
    renderLadder(0);
    renderTray(false);
    renderScore(false);
    renderUndo();
  }

  // --- geometry ---------------------------------------------------------------

  function cellRect(i) {
    var r = Math.floor(i / state.size), c = i % state.size;
    return { x: layout.pad + c * layout.pitch, y: layout.pad + r * layout.pitch, w: layout.cell, h: layout.cell };
  }
  function boardOrigin() {
    var b = boardEl.getBoundingClientRect();
    return { x: b.left + layout.pad, y: b.top + layout.pad };
  }

  // --- the move animation timeline (a new move or undo cuts it short) ----------

  var timers = [];
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function flushAnim() {
    if (!timers.length) return;
    timers.forEach(clearTimeout);
    timers = [];
    fxEl.textContent = '';
    renderBoard();
  }

  // --- drag and drop ----------------------------------------------------------

  var drag = null;
  var ghost = [];

  function clearGhost() {
    ghost.forEach(function (i) {
      cells[i].classList.remove('hot', 'merge');
      paintCell(i, state.board[i]);
    });
    ghost = [];
  }

  function showGhost(piece, r, c) {
    clearGhost();
    var n = state.size;
    piece.cells.forEach(function (rc, k) {
      var i = (r + rc[0]) * n + (c + rc[1]);
      var el = cells[i], t = piece.tiers[k];
      el.className = 'cell tile ghost t' + t;
      el.innerHTML = glyph(t); el._g = 'ghost';
      ghost.push(i);
    });
    var pv = E.preview(state, piece, r, c);
    if (!pv) return;
    pv.merging.forEach(function (i) { cells[i].classList.add('merge'); ghost.push(i); });
    var hot = {};
    pv.rows.forEach(function (row) { for (var cc = 0; cc < n; cc++) hot[row * n + cc] = true; });
    pv.cols.forEach(function (col) { for (var rr = 0; rr < n; rr++) hot[rr * n + col] = true; });
    Object.keys(hot).forEach(function (k) { var i = Number(k); cells[i].classList.add('hot'); ghost.push(i); });
  }

  function beginDrag(slot, e) {
    if (!state || state.over || drag) return;
    var piece = state.tray[slot];
    if (!piece) return;
    flushAnim();
    var ext = E.extent(piece);
    var touch = e.pointerType !== 'mouse';
    drag = {
      slot: slot, piece: piece, pointerId: e.pointerId, touch: touch,
      w: ext.cols * layout.pitch - layout.gap, h: ext.rows * layout.pitch - layout.gap,
      rows: ext.rows, cols: ext.cols, r: null, c: null, valid: false
    };
    dragInner.textContent = '';
    dragInner.appendChild(drawPiece(piece, layout.cell, 'drag-cell', layout.gap));
    dragInner.style.transform = 'scale(' + (layout.mini / layout.cell) + ')';
    slots[slot].classList.add('lifted');
    positionDrag(e.clientX, e.clientY);
    dragEl.style.display = 'block';
    requestAnimationFrame(function () { dragInner.style.transform = 'scale(1)'; });
    haptic('pick');
  }

  function dragTopLeft(x, y) {
    // Under a finger the piece rides above it, so the finger never hides where it lands.
    var lift = drag.touch ? layout.pitch * 1.25 : -drag.h / 2;
    return { x: x - drag.w / 2, y: y - drag.h - lift };
  }

  function positionDrag(x, y) {
    var tl = dragTopLeft(x, y);
    dragEl.style.transform = 'translate(' + tl.x + 'px,' + tl.y + 'px)';
    var o = boardOrigin();
    var n = state.size;
    var fc = (tl.x - o.x) / layout.pitch, fr = (tl.y - o.y) / layout.pitch;
    var c = Math.round(fc), r = Math.round(fr);
    // Forgive a little overhang at the edges.
    if (c < 0 && fc > -0.75) c = 0;
    if (r < 0 && fr > -0.75) r = 0;
    if (c > n - drag.cols && fc < n - drag.cols + 0.75) c = n - drag.cols;
    if (r > n - drag.rows && fr < n - drag.rows + 0.75) r = n - drag.rows;
    var valid = E.canPlace(state, drag.piece, r, c);
    if (valid === drag.valid && r === drag.r && c === drag.c) return;
    drag.r = r; drag.c = c; drag.valid = valid;
    if (valid) showGhost(drag.piece, r, c);
    else clearGhost();
  }

  function endDrag(cancelled) {
    if (!drag) return;
    var d = drag;
    drag = null;
    clearGhost();
    if (!cancelled && d.valid) {
      dragEl.style.display = 'none';
      commit(d.slot, d.r, d.c);
      return;
    }
    // Fly back to the tray.
    var slotRect = slots[d.slot].getBoundingClientRect();
    var s = layout.mini / layout.cell;
    var tx = slotRect.left + slotRect.width / 2 - d.w / 2;
    var ty = slotRect.top + slotRect.height / 2 - d.h + (d.h * s) / 2;
    if (reduceMotion) { dragEl.style.display = 'none'; slots[d.slot].classList.remove('lifted'); return; }
    dragEl.style.transition = 'transform 220ms cubic-bezier(.3,.8,.4,1)';
    dragEl.style.transform = 'translate(' + tx + 'px,' + ty + 'px)';
    dragInner.style.transform = 'scale(' + s + ')';
    setTimeout(function () {
      dragEl.style.transition = '';
      dragEl.style.display = 'none';
      slots[d.slot].classList.remove('lifted');
    }, 230);
  }

  slots.forEach(function (slotEl, i) {
    slotEl.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      beginDrag(i, e);
      if (drag) { try { slotEl.setPointerCapture(e.pointerId); } catch (err) { /* old browsers */ } }
    });
    slotEl.addEventListener('pointermove', function (e) {
      if (drag && e.pointerId === drag.pointerId) { e.preventDefault(); positionDrag(e.clientX, e.clientY); }
    });
    slotEl.addEventListener('pointerup', function (e) {
      if (drag && e.pointerId === drag.pointerId) endDrag(false);
    });
    slotEl.addEventListener('pointercancel', function (e) {
      if (drag && e.pointerId === drag.pointerId) endDrag(true);
    });
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // --- keyboard: 1-3 pick a piece, arrows move it, Enter places, Esc puts it back ---

  var kbd = null;
  function kbdShow() {
    if (!kbd) return;
    var piece = state.tray[kbd.slot];
    if (E.canPlace(state, piece, kbd.r, kbd.c)) { showGhost(piece, kbd.r, kbd.c); return; }
    clearGhost();
    var n = state.size;
    piece.cells.forEach(function (rc) {
      var i = (kbd.r + rc[0]) * n + (kbd.c + rc[1]);
      if (i >= 0 && i < cells.length) { cells[i].classList.add('hot'); ghost.push(i); }
    });
  }
  function kbdEnd() {
    kbd = null;
    clearGhost();
    slots.forEach(function (s) { s.style.outline = ''; });
  }
  document.addEventListener('keydown', function (e) {
    if (!state) return;
    if (rulesOpen()) {
      if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); closeRules(); }
      return;
    }
    if (e.key === '?' || e.key === 'h' || e.key === 'H') { e.preventDefault(); kbdEnd(); openRules(); return; }
    var undoKey = e.key === 'u' || e.key === 'U' || ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z'));
    if (undoKey) { e.preventDefault(); kbdEnd(); undo(); return; }
    if (cardEl.classList.contains('on')) {
      if (e.key === 'Enter') { e.preventDefault(); restart(); }
      return;
    }
    if (e.key === 'n' || e.key === 'N') { requestNewGame(); return; }
    var num = Number(e.key);
    if (num >= 1 && num <= 3 && state.tray[num - 1]) {
      flushAnim();
      var p = state.tray[num - 1], ext = E.extent(p);
      var pos = E.positions(state, p)[0] || [0, 0];
      kbd = { slot: num - 1, r: pos[0], c: pos[1], rows: ext.rows, cols: ext.cols };
      slots.forEach(function (s, i) { s.style.outline = i === num - 1 ? '3px solid var(--button)' : ''; });
      kbdShow();
      e.preventDefault();
      return;
    }
    if (!kbd) return;
    var n = state.size;
    var moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      kbd.r = Math.max(0, Math.min(n - kbd.rows, kbd.r + moves[e.key][0]));
      kbd.c = Math.max(0, Math.min(n - kbd.cols, kbd.c + moves[e.key][1]));
      kbdShow();
      e.preventDefault();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (E.canPlace(state, state.tray[kbd.slot], kbd.r, kbd.c)) {
        var k = kbd; kbdEnd(); commit(k.slot, k.r, k.c);
      }
    } else if (e.key === 'Escape') {
      kbdEnd();
    }
  });

  // --- a move -----------------------------------------------------------------

  function commit(slot, r, c) {
    flushAnim();
    var before = state;
    var res = E.place(before, slot, r, c);
    if (!res.ok) { renderTray(false); return; }
    state = res.state;
    undoState = before;
    save(KEY_STATE, state.over ? null : state);
    save(KEY_UNDO, state.over ? null : undoState);

    // Play the move out from the moment the piece lands.
    var work = before.board.slice();
    res.placed.forEach(function (idx, k) { work[idx] = res.placedTiers[k]; });
    paintBoard(work);
    if (!reduceMotion) res.placed.forEach(function (idx) { var el = cells[idx]; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); });
    if (res.bee) floatText(name(res.bee) + '!', cellCentre(res.placed[0]).x, cellCentre(res.placed[0]).y - layout.pitch * 0.4, false);

    var t = res.merges.length ? 140 : 0;
    res.merges.forEach(function (m) {
      later(function () { playMerge(m, work); }, t);
      t += MERGE_STEP;
    });
    if (res.newTop) later(function () { reachTier(res.newTop); }, t);
    if (res.lineCount) {
      later(function () { playHarvest(res, work); }, t + (res.newTop >= 4 ? 120 : 0));
    }
    later(function () {
      renderBoard();
      if (!res.lineCount) fxEl.textContent = '';
    }, t + 40);
    later(function () { fxEl.textContent = ''; timers = []; }, t + 1500);

    if (!res.merges.length && !res.lineCount) haptic('place');

    renderScore(true);
    checkRecord();
    renderUndo();
    if (res.dealt) later(function () { renderTray(true); }, Math.min(t, 300) + 120);
    else renderTray(false);

    if (res.over) setTimeout(gameOver, t + (res.lineCount ? 1200 : 500));
    announce(res);
  }

  function announce(res) {
    var msg = '';
    res.merges.forEach(function (m) { msg += 'Merged into a ' + name(m.into) + '. '; });
    if (res.lineCount) msg += res.lineCount + (res.lineCount === 1 ? ' line' : ' lines') + ' harvested. ';
    msg += '+' + res.gained + '. Score ' + state.score + '.';
    if (res.over) msg += ' No room left.';
    liveEl.textContent = msg;
  }

  function cellCentre(i) { var rc = cellRect(i); return { x: rc.x + rc.w / 2, y: rc.y + rc.h / 2 }; }

  function fxTile(i, t, cls) {
    var rc = cellRect(i);
    var d = document.createElement('div');
    d.className = 'fx-tile t' + t + (cls ? ' ' + cls : '');
    d.innerHTML = glyph(t);
    d.style.left = rc.x + 'px'; d.style.top = rc.y + 'px';
    d.style.width = rc.w + 'px'; d.style.height = rc.h + 'px';
    fxEl.appendChild(d);
    return d;
  }

  // --- effects ----------------------------------------------------------------

  /** The group slides into the anchor, which grows into the next stage. */
  function playMerge(m, work) {
    var at = cellCentre(m.at);
    var stageRect = stageEl.getBoundingClientRect();
    m.from.forEach(function (i) {
      if (i === m.at) return;
      work[i] = 0;
      paintCell(i, 0);
      if (reduceMotion) return;
      var d = fxTile(i, m.tier, 'slide');
      var from = cellCentre(i);
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          d.style.transform = 'translate(' + (at.x - from.x) + 'px,' + (at.y - from.y) + 'px) scale(0.55)';
          d.style.opacity = '0.3';
        });
      });
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 240);
    });
    var grow = function () {
      work[m.at] = m.into;
      paintCell(m.at, m.into);
      var el = cells[m.at];
      el.style.setProperty('--chain', m.chain);
      if (!reduceMotion) { el.classList.remove('grow'); void el.offsetWidth; el.classList.add('grow'); }
      var x = stageRect.left + at.x, y = stageRect.top + at.y;
      burst(x, y, TILE[m.into], 6 + m.chain * 3, 0.9 + m.chain * 0.25);
      ring(x, y, layout.pitch * (1.2 + m.chain * 0.5), TILE[m.into], 3 + m.chain);
      floatText('+' + m.points, at.x, at.y - layout.pitch * 0.3, m.chain >= 2);
      if (m.chain >= 2) callout('Chain ×' + m.chain, null, false);
      haptic(m.chain >= 2 ? 'big' : 'clear');
    };
    if (reduceMotion) grow(); else setTimeout(grow, 190);
  }

  /** A first stage this game: a callout from guava up, and a party for a best ever. */
  function reachTier(t) {
    var record = t > bestTop;
    if (record) { bestTop = t; save(KEY_TOP, bestTop); }
    renderLadder(t);
    if (t < 4) return;
    callout('First ' + name(t) + '!', record && t > 4 ? 'Best ever' : null, true, t);
    haptic('success');
    if (!reduceMotion) {
      var r = stageEl.getBoundingClientRect();
      setTimeout(function () { fireworks(r.left + r.width / 2, r.top + r.height * 0.42, t - 2); }, 180);
    }
    if (record) setTimeout(function () { confetti(70); }, 250);
  }

  function playHarvest(res, work) {
    var n = state.size;
    var count = res.lineCount;
    var big = count >= 3 || res.points.harvest >= 729;
    var stageRect = stageEl.getBoundingClientRect();

    var cx = 0, cy = 0;
    res.harvested.forEach(function (h) { var p = cellCentre(h.i); cx += p.x; cy += p.y; });
    cx /= res.harvested.length; cy /= res.harvested.length;
    var px = 0, py = 0;
    res.placed.forEach(function (i) { var p = cellCentre(i); px += p.x; py += p.y; });
    px /= res.placed.length; py /= res.placed.length;

    res.harvested.forEach(function (h) {
      work[h.i] = 0;
      paintCell(h.i, 0);
      var d = fxTile(h.i, h.tier, 'vanish');
      var p = cellCentre(h.i);
      var delay = Math.hypot(p.x - px, p.y - py) / layout.pitch * (big ? 28 : 22);
      if (!reduceMotion) {
        d.style.animationDelay = Math.round(delay) + 'ms';
        setTimeout(function () {
          burst(stageRect.left + p.x, stageRect.top + p.y, TILE[h.tier], big ? 7 : 4, big ? 1.4 : 1);
          if (h.tier >= 4) sparkle(stageRect.left + p.x, stageRect.top + p.y);
        }, delay + 110);
      }
    });

    if (!reduceMotion) {
      res.rows.forEach(function (row) {
        var b = document.createElement('div');
        b.className = 'fx-beam';
        b.style.left = (layout.pad - layout.cell * 0.2) + 'px';
        b.style.width = (n * layout.pitch + layout.cell * 0.4) + 'px';
        b.style.top = (layout.pad + row * layout.pitch - layout.cell * 0.15) + 'px';
        b.style.height = (layout.cell * 1.3) + 'px';
        fxEl.appendChild(b);
      });
      res.cols.forEach(function (col) {
        var b = document.createElement('div');
        b.className = 'fx-beam v';
        b.style.top = (layout.pad - layout.cell * 0.2) + 'px';
        b.style.height = (n * layout.pitch + layout.cell * 0.4) + 'px';
        b.style.left = (layout.pad + col * layout.pitch - layout.cell * 0.15) + 'px';
        b.style.width = (layout.cell * 1.3) + 'px';
        fxEl.appendChild(b);
      });
    }

    floatText('+' + res.points.harvest, cx, cy, true);

    var word = count >= 4 ? 'Bumper crop!' : count === 3 ? 'Triple harvest!' : count === 2 ? 'Double harvest!' : 'Harvest!';
    var sub = res.points.harvest >= 729 ? '+' + res.points.harvest : null;
    if (count >= 2 || big || !res.newTop) callout(word, sub, big);

    if (big) {
      haptic('big');
      setTimeout(function () { haptic('success'); }, 180);
      if (!reduceMotion) {
        shake(true);
        flash();
        var sx = stageRect.left + stageRect.width / 2, sy = stageRect.top + stageRect.height / 2;
        ring(sx, sy, stageRect.width * 0.8, '#fff2b3', 7);
        setTimeout(function () { fireworks(sx, sy, count + 1); }, 200);
      }
    } else {
      haptic(count === 2 ? 'big' : 'clear');
      if (count === 2 && !reduceMotion) shake(false);
    }
  }

  function floatText(text, x, y, gold) {
    var d = document.createElement('div');
    d.className = 'fx-float' + (gold ? ' gold' : '');
    d.textContent = text;
    d.style.left = x + 'px';
    d.style.top = y + 'px';
    fxEl.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 1000);
  }

  function callout(word, sub, big, badgeTier) {
    var r = stageEl.getBoundingClientRect();
    calloutEl.style.setProperty('--cx', (r.left + r.width / 2) + 'px');
    calloutEl.style.setProperty('--cy', (r.top + r.height * 0.44) + 'px');
    calloutEl.className = 'callout' + (big ? ' big' : '');
    calloutEl.innerHTML = '';
    if (badgeTier) {
      var b = document.createElement('span');
      b.className = 'badge fx-tile t' + badgeTier;
      b.style.position = 'relative';
      b.innerHTML = glyph(badgeTier);
      calloutEl.appendChild(b);
    }
    var w = document.createElement('span'); w.className = 'word'; w.textContent = word; calloutEl.appendChild(w);
    if (sub) { var s = document.createElement('span'); s.className = 'sub'; s.textContent = sub; calloutEl.appendChild(s); }
    void calloutEl.offsetWidth;
    calloutEl.classList.add('show');
  }

  function shake(big) {
    stageEl.classList.remove('shake', 'quake');
    void stageEl.offsetWidth;
    stageEl.classList.add(big ? 'quake' : 'shake');
  }

  function flash() {
    flashEl.classList.remove('on');
    void flashEl.offsetWidth;
    flashEl.classList.add('on');
  }

  // --- particles (one canvas over everything) ----------------------------------

  var canvas = $('particles'), ctx = canvas.getContext('2d');
  var parts = [], rings = [], running = false, dpr = 1;

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  }

  function burst(x, y, color, count, power) {
    if (reduceMotion) return;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = (1.5 + Math.random() * 3.5) * power;
      parts.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2 * power,
        g: 0.22, size: layout.cell * (0.14 + Math.random() * 0.18), color: color,
        life: 1, decay: 0.018 + Math.random() * 0.02, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        shape: Math.random() < 0.5 ? 'leaf' : 'dot'
      });
    }
    run();
  }

  function sparkle(x, y) {
    if (reduceMotion) return;
    for (var i = 0; i < 12; i++) {
      var a = (i / 12) * Math.PI * 2;
      parts.push({ x: x, y: y, vx: Math.cos(a) * 3.2, vy: Math.sin(a) * 3.2, g: 0, size: 3 + Math.random() * 2,
        color: '#fff3b0', life: 1, decay: 0.03, rot: 0, vr: 0, shape: 'dot' });
    }
    run();
  }

  function fireworks(x, y, strength) {
    if (reduceMotion) return;
    var colors = ['#ffe066', '#f29b90', '#cfe2b0', '#efc673', '#e4505d', '#9a62d0', '#f9d9de'];
    var n = 40 + strength * 16;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = 3 + Math.random() * (5 + strength);
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: 0.12,
        size: 2.5 + Math.random() * 3.5, color: colors[i % colors.length], life: 1, decay: 0.012 + Math.random() * 0.012,
        rot: 0, vr: 0, shape: Math.random() < 0.5 ? 'dot' : 'sq' });
    }
    run();
  }

  function confetti(count) {
    if (reduceMotion) return;
    var colors = ['#e4505d', '#f29b90', '#efc673', '#86bd4a', '#3f5b56', '#9a62d0', '#ffe066'];
    var w = window.innerWidth;
    for (var i = 0; i < count; i++) {
      parts.push({ x: Math.random() * w, y: -20 - Math.random() * window.innerHeight * 0.4,
        vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, g: 0.05, size: 6 + Math.random() * 6,
        color: colors[i % colors.length], life: 1, decay: 0.004 + Math.random() * 0.003,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, shape: 'confetti', sway: Math.random() * 6 });
    }
    run();
  }

  function ring(x, y, radius, color, width) {
    if (reduceMotion) return;
    rings.push({ x: x, y: y, r: 4, max: radius, color: color, width: width, life: 1 });
    run();
  }

  function run() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }

  function frame() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.shape === 'confetti') { p.vx *= 0.99; p.x += Math.sin((p.y + p.sway * 40) / 30) * 0.8; p.vy = Math.min(p.vy, 4); }
      else { p.vx *= 0.985; }
      if (p.life <= 0 || p.y > window.innerHeight + 40) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
      ctx.fillStyle = p.color;
      if (p.shape === 'dot') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        if (p.shape === 'leaf') { ctx.beginPath(); ctx.ellipse(0, 0, p.size / 2, p.size / 4, 0, 0, Math.PI * 2); ctx.fill(); }
        else if (p.shape === 'confetti') ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2 * Math.abs(Math.cos(p.rot * 2)) + 1);
        else ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }
    }
    for (var j = rings.length - 1; j >= 0; j--) {
      var g = rings[j];
      g.r += (g.max - g.r) * 0.14 + 1;
      g.life -= 0.035;
      if (g.life <= 0) { rings.splice(j, 1); continue; }
      ctx.globalAlpha = g.life;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = g.width * g.life + 1;
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (parts.length || rings.length) requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }

  // --- records, undo and the end ------------------------------------------------

  function checkRecord() {
    if (state.score > best) {
      best = state.score;
      save(KEY_BEST, best);
      bestEl.textContent = best;
      if (!celebrated && bestAtStart > 0) {
        celebrated = true;
        toastEl.classList.remove('show'); void toastEl.offsetWidth; toastEl.classList.add('show');
        haptic('success');
        confetti(50);
      }
    }
  }

  function undo() {
    if (!undoState || drag) return;
    flushAnim();
    state = undoState;
    undoState = null;
    save(KEY_STATE, state);
    save(KEY_UNDO, null);
    cardEl.classList.remove('on');
    renderAll();
    haptic('place');
    liveEl.textContent = 'Undone. Score ' + state.score + '.';
  }

  function gameOver() {
    if (!state.over) return;   // undone in the meantime
    state.board.forEach(function (t, i) {
      if (!t) return;
      setTimeout(function () { if (state.over) cells[i].classList.add('dead'); }, reduceMotion ? 0 : (Math.floor(i / state.size) * 45 + (i % state.size) * 8));
    });
    haptic('warning');
    var newBest = state.score > bestAtStart && state.score > 0;
    setTimeout(function () {
      if (!state.over) return;
      $('final').textContent = state.score;
      var reached = $('reached');
      reached.innerHTML = '';
      if (state.top) {
        var r = document.createElement('div');
        r.className = 'rung t' + state.top;
        r.innerHTML = glyph(state.top);
        reached.appendChild(r);
        var label = document.createElement('span');
        label.textContent = 'Grew a ' + name(state.top);
        reached.appendChild(label);
      }
      $('stats').textContent = state.merges + (state.merges === 1 ? ' merge' : ' merges') + ' · ' +
        state.harvests + (state.harvests === 1 ? ' harvest' : ' harvests') + ' · best ' + best;
      $('cardTitle').textContent = newBest ? 'What a grove' : 'No room left';
      cardEl.classList.toggle('newbest', newBest);
      renderUndo();
      cardEl.classList.add('on');
      $('again').focus();
      if (newBest) { haptic('success'); confetti(160); setTimeout(function () { fireworks(window.innerWidth / 2, window.innerHeight * 0.35, 4); }, 300); }
    }, reduceMotion ? 200 : 900);
  }

  function restart() {
    flushAnim();
    cardEl.classList.remove('on');
    state = E.newGame(params.get('seed') ? Number(params.get('seed')) : undefined);
    undoState = null;
    bestAtStart = best;
    celebrated = false;
    save(KEY_STATE, state);
    save(KEY_UNDO, null);
    fxEl.textContent = '';
    renderBoard();
    renderLadder(0);
    renderTray(true);
    renderScore(false);
    renderUndo();
    liveEl.textContent = 'New game.';
  }

  var confirmTimer = null;
  function requestNewGame() {
    if (state.score === 0 || state.over) { restart(); return; }
    if (newBtn.classList.contains('confirm')) {
      clearTimeout(confirmTimer);
      newBtn.classList.remove('confirm');
      newBtn.innerHTML = newBtn.dataset.icon;
      restart();
      return;
    }
    newBtn.dataset.icon = newBtn.innerHTML;
    newBtn.classList.add('confirm');
    newBtn.textContent = 'Tap to restart';
    confirmTimer = setTimeout(function () {
      newBtn.classList.remove('confirm');
      newBtn.innerHTML = newBtn.dataset.icon;
    }, 2500);
  }
  newBtn.addEventListener('click', requestNewGame);
  undoBtn.addEventListener('click', undo);
  cardUndo.addEventListener('click', undo);
  $('again').addEventListener('click', restart);

  // --- how to play ------------------------------------------------------------

  var rulesEl = $('rules'), helpBtn = $('help'), rulesBack = null;
  function rulesOpen() { return rulesEl.classList.contains('on'); }
  function openRules() {
    if (drag) endDrag(true);
    rulesBack = document.activeElement;
    $('rulesScroll').scrollTop = 0;
    rulesEl.classList.add('on');
    rulesEl.removeAttribute('aria-hidden');
    $('rulesClose').focus({ preventScroll: true });
    save(KEY_SEEN, true);
  }
  function closeRules() {
    rulesEl.classList.remove('on');
    rulesEl.setAttribute('aria-hidden', 'true');
    if (location.hash === '#rules') history.replaceState(null, '', location.pathname + location.search);
    (rulesBack && rulesBack.focus ? rulesBack : helpBtn).focus({ preventScroll: true });
  }
  rulesEl.setAttribute('aria-hidden', 'true');
  helpBtn.addEventListener('click', openRules);
  $('rulesClose').addEventListener('click', closeRules);
  $('rulesDone').addEventListener('click', closeRules);
  rulesEl.addEventListener('click', function (e) { if (e.target === rulesEl) closeRules(); });
  window.addEventListener('hashchange', function () { if (location.hash === '#rules') openRules(); });

  // --- start ------------------------------------------------------------------

  state = startState();
  if (state.over) state = E.newGame();
  measure();
  buildBoard();
  buildLadder();
  renderAll();
  renderTray(true);
  // Open the rules for a link to #rules, and once for a first-time player.
  if (location.hash === '#rules' || (!load(KEY_SEEN) && !load(KEY_STATE) && !best && !params.get('demo'))) openRules();
  window.addEventListener('resize', function () {
    if (drag) endDrag(true);
    measure();
    renderTray(false);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && drag) endDrag(true);
  });

  // For automated checks in a browser: inspect and play without a finger.
  window.GuavaGrove = {
    state: function () { return state; },
    place: function (slot, r, c) { commit(slot, r, c); return state; },
    undo: function () { undo(); return state; },
    reset: function (seed) { state = E.newGame(seed); undoState = null; renderAll(); },
    load: function (s) { state = s; undoState = null; bestAtStart = best; celebrated = false; renderAll(); }
  };
})();
