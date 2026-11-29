/*
 * Orchard Logic — presentation: drawing, touch and keyboard, the daily puzzle
 * and streak, saving, sharing and the native haptics bridge. Rules live in
 * engine.js and the pictures in pictures.js.
 *
 *   tap a square       dig (or flag, in Flag mode)
 *   hold a square      flag (or dig, in Flag mode) - a ring fills while you hold
 *   tap a number       dig its other neighbours, once its flags match
 *   tap a line count   dig the rest of the line, once its flags match
 */
(function () {
  'use strict';

  var E = window.Engine, P = window.Pictures;
  var KEY_DAILY = 'orchard-logic:daily';
  var KEY_PRACTICE = 'orchard-logic:practice';
  var KEY_STATS = 'orchard-logic:stats';
  var KEY_PREFS = 'orchard-logic:prefs';
  var KEY_SEEN = 'orchard-logic:seen-rules';
  var HOLD_MS = 350, MOVE_SLOP = 12;
  var params = new URLSearchParams(location.search);
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  var gridEl = $('grid'), titleEl = $('title'), livesEl = $('lives'), levelsEl = $('levels');
  var hintEl = $('hint'), cardEl = $('card'), liveEl = $('live'), toastEl = $('toast');
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('[data-tab]'));
  var levelButtons = Array.prototype.slice.call(document.querySelectorAll('[data-level]'));
  var modeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-mode]'));

  // --- state ------------------------------------------------------------------

  var prefs = load(KEY_PREFS) || {};
  var tab = prefs.tab === 'practice' ? 'practice' : 'daily';
  var level = E.LEVELS[prefs.level] ? prefs.level : 'medium';
  var mode = 'dig';
  var stats = load(KEY_STATS) || { lastDay: 0, streak: 0, best: 0, played: 0, solved: 0, results: {} };
  var state = null;
  var squares = [], rowClues = [], colClues = [], cornerEl = null;
  var cursor = -1;

  function picture(s) { return P.list[((s.picture % P.list.length) + P.list.length) % P.list.length]; }
  function today() { return params.get('date') ? new Date(params.get('date') + 'T12:00') : new Date(); }

  function loadDaily() {
    var d = today();
    var saved = load(KEY_DAILY);
    if (saved && E.isValid(saved) && saved.date === E.dateKey(d)) return saved;
    return E.daily(d, P.list.length);
  }
  function loadPractice() {
    var saved = load(KEY_PRACTICE);
    if (saved && E.isValid(saved) && saved.status === 'playing') return saved;
    return newPractice();
  }
  function newPractice() {
    var seed = params.get('seed') ? Number(params.get('seed')) : undefined;
    var s = E.newPuzzle(seed, { worms: E.LEVELS[level].worms });
    s.level = level;
    return s;
  }
  function persist() { save(tab === 'daily' ? KEY_DAILY : KEY_PRACTICE, state); }

  // --- layout -----------------------------------------------------------------

  function measure() {
    var app = $('app');
    var cs = getComputedStyle(app);
    var w = app.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var h = app.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    var topline = $('topline');
    // Header, title row, level row (practice), mode buttons and hint, gaps.
    var chrome = 42 + 34 + (tab === 'practice' ? 34 + 12 : 0) + 64 + 12 * 4 + (topline ? topline.offsetHeight + 12 : 0);
    var n = state.cols, m = state.rows;
    var pitch = Math.floor(Math.min(w / (n + 0.85), (h - chrome) / (m + 0.85), 52));
    pitch = Math.max(pitch, 24);
    var clue = Math.round(pitch * 0.85);
    var root = document.documentElement.style;
    root.setProperty('--pitch', pitch + 'px');
    root.setProperty('--clue', clue + 'px');
    root.setProperty('--inset', Math.max(1, Math.round(pitch * 0.05)) + 'px');
    root.setProperty('--wide', Math.max(pitch * n + clue, Math.min(w, 300)) + 'px');
    root.setProperty('--rows', m);
    root.setProperty('--cols', n);
  }

  // --- drawing ----------------------------------------------------------------

  function icon(id) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#' + id + '"/></svg>'; }

  /** Build a grid of squares and clues for a state into an element. Used for the board and the How to play example. */
  function buildGrid(el, s, keep) {
    el.textContent = '';
    el.style.setProperty('--rows', s.rows);
    el.style.setProperty('--cols', s.cols);
    var out = { squares: [], rows: [], cols: [], corner: null };
    var corner = document.createElement('div');
    corner.className = 'corner';
    el.appendChild(corner);
    out.corner = corner;
    for (var c = 0; c < s.cols; c++) {
      var cc = document.createElement('button');
      cc.className = 'clue';
      cc.dataset.kind = 'col'; cc.dataset.n = c;
      cc.innerHTML = '<span></span>';
      el.appendChild(cc);
      out.cols.push(cc);
    }
    for (var r = 0; r < s.rows; r++) {
      var rc = document.createElement('button');
      rc.className = 'clue';
      rc.dataset.kind = 'row'; rc.dataset.n = r;
      rc.innerHTML = '<span></span>';
      el.appendChild(rc);
      out.rows.push(rc);
      for (var c2 = 0; c2 < s.cols; c2++) {
        var sq = document.createElement('div');
        sq.className = 'sq covered';
        sq.setAttribute('role', 'gridcell');
        sq.innerHTML = '<i></i>';
        var col = P.colorAt(picture(s), s.cols, r * s.cols + c2);
        if (col) sq.style.setProperty('--pc', col);
        sq.style.setProperty('--d', ((r + c2) * 28) + 'ms');
        el.appendChild(sq);
        out.squares.push(sq);
      }
    }
    if (!keep) return out;
    squares = out.squares; rowClues = out.rows; colClues = out.cols; cornerEl = out.corner;
    return out;
  }

  function paintGrid(g, s, popList) {
    var nums = E.numbers(s);
    var pop = {};
    (popList || []).forEach(function (i) { pop[i] = true; });
    for (var i = 0; i < g.squares.length; i++) {
      var sq = g.squares[i], inner = sq.firstChild, cls, html = '', label;
      if (s.hit[i]) { cls = 'sq open slip'; html = icon('i-worm'); label = 'worm, dug by mistake'; }
      else if (s.open[i]) { cls = 'sq open'; if (nums[i]) { html = String(nums[i]); cls += ' n' + nums[i]; } label = nums[i] ? nums[i] + ' worms around' : 'clear'; }
      else if (s.flag[i]) { cls = 'sq covered flag'; html = icon('i-flag'); label = 'flagged'; }
      else { cls = 'sq covered'; label = 'covered'; }
      if (pop[i] && !reduceMotion) cls += ' pop';
      if (i === cursor && g.squares === squares) cls += ' cursor';
      if (sq.className !== cls) sq.className = cls;
      if (sq._h !== html) { inner.innerHTML = html; sq._h = html; }
      sq.setAttribute('aria-label', 'Row ' + (Math.floor(i / s.cols) + 1) + ', column ' + (i % s.cols + 1) + ': ' + label);
    }
    paintClues(g.rows, s, 'row', s.rowCount);
    paintClues(g.cols, s, 'col', s.colCount);
    var flags = s.flag.reduce(function (a, b) { return a + b; }, 0);
    var worms = s.worm.reduce(function (a, b) { return a + b; }, 0);
    g.corner.innerHTML = icon('i-worm') + '<span>' + (worms - flags) + '</span>';
    g.corner.setAttribute('aria-label', (worms - flags) + ' worms not flagged');
  }

  function paintClues(list, s, kind, totals) {
    list.forEach(function (el, n) {
      var flags = E.lineFlags(s, kind, n);
      var done = E.lineDone(s, kind, n);
      var cls = 'clue';
      if (done) cls += ' finished';
      else if (flags > totals[n]) cls += ' over';
      else if (flags === totals[n]) cls += ' ready';
      if (el.className.replace(' nudge', '') !== cls) el.className = cls;
      el.firstChild.textContent = totals[n];
      el.setAttribute('aria-label', (kind === 'row' ? 'Row ' : 'Column ') + (n + 1) + ': ' + totals[n] + ' worms' + (flags === totals[n] && !done ? ', tap to dig the rest' : ''));
    });
  }

  function renderLives(el, s, dropAt) {
    var html = '';
    for (var k = 0; k < E.LIVES; k++) {
      var lost = k >= s.lives;
      html += '<svg class="life' + (lost ? ' lost' : '') + (k === dropAt && !reduceMotion ? ' drop' : '') + '" viewBox="0 0 24 24"><use href="#i-apple"/></svg>';
    }
    el.innerHTML = html;
    el.setAttribute('aria-label', s.lives + ' of ' + E.LIVES + ' apples left');
  }

  function renderTitle() {
    if (tab === 'daily') {
      titleEl.innerHTML = 'Daily #' + state.day + '<small>' + dailySubtitle() + '</small>';
    } else {
      titleEl.innerHTML = 'Practice<small>' + E.LEVELS[state.level || level].name + ' · ' + E.remaining(state) + ' squares to dig</small>';
    }
  }
  function dailySubtitle() {
    if (state.status === 'won') return 'Solved · back tomorrow' + (stats.streak > 1 ? ' · ' + stats.streak + '-day streak' : '');
    if (state.status === 'lost') return 'Out of apples · back tomorrow';
    return E.remaining(state) + ' squares to dig' + (stats.streak ? ' · streak ' + stats.streak : '');
  }

  function renderHint() {
    if (state.status !== 'playing') { hintEl.textContent = tab === 'daily' ? 'A new puzzle comes tomorrow. Practice has as many as you like.' : 'Tap New for another puzzle.'; return; }
    hintEl.textContent = mode === 'dig'
      ? 'Tap to dig · hold to flag · tap a dark count to dig its line'
      : 'Tap to flag · hold to dig · tap a dark count to dig its line';
  }

  function renderAll(popList) {
    renderTitle();
    renderLives(livesEl, state);
    paintGrid({ squares: squares, rows: rowClues, cols: colClues, corner: cornerEl }, state, popList);
    gridEl.classList.toggle('reveal', state.status === 'won');
    renderHint();
    tabButtons.forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
    levelButtons.forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.level === level)); });
    modeButtons.forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.mode === mode)); });
    levelsEl.hidden = tab !== 'practice';
    $('shareBtn').hidden = !(tab === 'daily' && state.status !== 'playing');
  }

  function show(newState) {
    state = newState;
    cursor = -1;
    measure();
    buildGrid(gridEl, state, true);
    renderAll();
  }

  // --- moves ------------------------------------------------------------------

  function act(list, single) {
    if (state.status !== 'playing' || !list.length) return;
    var before = state;
    var res = E.digMany(state, list);
    if (!res.opened.length && !res.slips.length) return;
    state = res.state;
    persist();
    renderAll(res.opened.concat(res.slips));
    if (res.slips.length) {
      renderLives(livesEl, state, state.lives);
      haptic('error');
      liveEl.textContent = 'A worm! ' + state.lives + ' apples left.';
    } else {
      haptic(res.opened.length > 6 ? 'medium' : 'light');
      liveEl.textContent = single && res.opened.length === 1 ? '' : 'Dug ' + res.opened.length + ' squares.';
    }
    if (state.status !== before.status) finish();
  }

  function flag(i) {
    if (state.status !== 'playing' || state.open[i] || state.hit[i]) return;
    state = E.toggleFlag(state, i);
    persist();
    haptic('select');
    renderAll();
  }

  function tapSquare(i, alt) {
    if (state.status !== 'playing') return;
    if (state.open[i]) {
      var t = E.chordTargets(state, i);
      if (t.length) act(t);
      return;
    }
    var digIt = (mode === 'dig') !== Boolean(alt);
    if (digIt) { if (!state.flag[i]) act([i], true); }
    else flag(i);
  }

  function tapClue(el) {
    if (state.status !== 'playing') return;
    var kind = el.dataset.kind, n = Number(el.dataset.n);
    var t = E.lineTargets(state, kind, n);
    if (t.length) { act(t); return; }
    if (E.lineDone(state, kind, n)) return;
    el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge');
    var total = kind === 'row' ? state.rowCount[n] : state.colCount[n];
    showToast('Flag ' + total + ' worm' + (total === 1 ? '' : 's') + ' in this ' + (kind === 'row' ? 'row' : 'column') + ' first');
  }

  // --- the end ----------------------------------------------------------------

  function finish() {
    var won = state.status === 'won';
    if (tab === 'daily') recordDaily(won);
    if (won) {
      haptic('success');
      liveEl.textContent = 'Solved! It\'s a ' + picture(state).name + '.';
    } else {
      haptic('warning');
      liveEl.textContent = 'Out of apples.';
    }
    setTimeout(openCard, won ? (reduceMotion ? 400 : 1500) : 700);
  }

  function recordDaily(won) {
    var day = state.day;
    if (stats.results[day]) return;   // only the first finish of a day counts
    stats.results[day] = { won: won, lives: state.lives };
    stats.played++;
    if (won) stats.solved++;
    stats.streak = E.nextStreak(stats.lastDay, stats.streak, day, won);
    if (won) stats.lastDay = day;
    stats.best = Math.max(stats.best, stats.streak);
    save(KEY_STATS, stats);
  }

  function openCard() {
    var won = state.status === 'won';
    var pic = picture(state);
    $('cardTitle').textContent = won ? 'It\'s a ' + pic.name + '!' : 'Out of apples';
    var slips = state.slips;
    $('cardSub').textContent = won
      ? (slips === 0 ? 'Solved without a slip.' : 'Solved with ' + slips + ' slip' + (slips === 1 ? '' : 's') + '.')
      : 'The worms won this one.';
    var thumb = $('thumb');
    thumb.hidden = !won;
    if (won) {
      var cells = '';
      for (var i = 0; i < state.rows * state.cols; i++) {
        var col = P.colorAt(pic, state.cols, i);
        cells += '<span style="background:' + (col || 'var(--pic-bg)') + '"></span>';
      }
      thumb.innerHTML = cells;
    }
    renderLives($('cardLives'), state);
    var streakEl = $('cardStreak');
    var main = $('cardMain'), second = $('cardSecond');
    if (tab === 'daily') {
      streakEl.hidden = !(won && stats.streak > 0);
      streakEl.textContent = stats.streak === 1 ? 'Streak started' : stats.streak + '-day streak';
      main.textContent = 'Share';
      main.onclick = share;
      second.textContent = won ? 'Practice' : 'Try again';
      second.onclick = won ? function () { closeCard(); switchTab('practice'); } : retry;
    } else {
      streakEl.hidden = true;
      main.textContent = 'Next puzzle';
      main.onclick = function () { closeCard(); show(newPractice()); persist(); };
      second.textContent = won ? 'Look again' : 'Try again';
      second.onclick = won ? closeCard : retry;
    }
    cardEl.classList.add('on');
    main.focus({ preventScroll: true });
  }
  function closeCard() { cardEl.classList.remove('on'); }

  /** Start the same puzzle over. A retried daily doesn't change the day's result. */
  function retry() {
    closeCard();
    var fresh = E.clone(state);
    fresh.open = fresh.given.slice();
    fresh.flag = fresh.flag.map(function () { return 0; });
    fresh.hit = fresh.hit.map(function () { return 0; });
    fresh.lives = E.LIVES; fresh.slips = 0; fresh.moves = 0; fresh.status = 'playing';
    show(fresh);
    persist();
  }

  function shareText() {
    var r = stats.results[state.day] || { won: state.status === 'won', lives: state.lives };
    var apples = '';
    for (var k = 0; k < E.LIVES; k++) apples += k < r.lives ? '🍎' : '🪱';
    var lines = ['Orchard Logic #' + state.day, apples + (r.won ? ' solved' : ' not this time')];
    if (r.won && stats.streak > 1) lines.push('🔥 ' + stats.streak + '-day streak');
    return lines.join('\n');
  }
  function share() {
    var text = shareText();
    if (navigator.share) {
      navigator.share({ text: text }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showToast('Result copied'); }, function () { showToast(text.replace(/\n/g, ' · ')); });
    } else {
      showToast(text.replace(/\n/g, ' · '));
    }
  }

  var toastTimer = null;
  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }

  // --- tabs, levels, modes ----------------------------------------------------

  function switchTab(t) {
    if (t === tab && state) return;
    tab = t;
    prefs.tab = t; save(KEY_PREFS, prefs);
    show(t === 'daily' ? loadDaily() : loadPractice());
  }
  tabButtons.forEach(function (b) { b.addEventListener('click', function () { switchTab(b.dataset.tab); }); });
  levelButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      if (level === b.dataset.level) return;
      level = b.dataset.level;
      prefs.level = level; save(KEY_PREFS, prefs);
      show(newPractice());
      persist();
    });
  });
  $('shareBtn').addEventListener('click', share);
  $('newPuzzle').addEventListener('click', function () { show(newPractice()); persist(); });
  function setMode(m) { mode = m; renderAll(); haptic('select'); }
  modeButtons.forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.mode); }); });

  // --- touch and mouse ----------------------------------------------------------

  var press = null;
  var ring = document.createElement('div');
  ring.className = 'hold-ring';
  document.body.appendChild(ring);

  function squareAt(target) {
    var sq = target.closest && target.closest('.sq');
    return sq ? squares.indexOf(sq) : -1;
  }
  function showRing(i) {
    if (reduceMotion) return;
    var r = squares[i].getBoundingClientRect();
    var size = Math.max(r.width, 34) * 1.5;
    ring.style.left = (r.left + r.width / 2 - size / 2) + 'px';
    ring.style.top = (r.top + r.height / 2 - size / 2) + 'px';
    ring.style.width = size + 'px';
    ring.style.height = size + 'px';
    ring.style.setProperty('--hold', HOLD_MS + 'ms');
    ring.style.borderColor = mode === 'dig' ? 'var(--flag)' : 'var(--button)';
    ring.classList.remove('on'); void ring.offsetWidth; ring.classList.add('on');
  }
  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timer);
    if (squares[press.i]) squares[press.i].classList.remove('press');
    ring.classList.remove('on');
    press = null;
  }

  gridEl.addEventListener('pointerdown', function (e) {
    if (state.status !== 'playing') return;
    var clue = e.target.closest && e.target.closest('.clue');
    if (clue) return;   // clues act on click
    var i = squareAt(e.target);
    if (i < 0) return;
    if (e.pointerType === 'mouse' && e.button === 2) { tapSquare(i, true); return; }
    if (e.button > 0) return;
    cancelPress();
    press = { i: i, x: e.clientX, y: e.clientY, id: e.pointerId, held: false };
    if (!state.open[i]) { squares[i].classList.add('press'); showRing(i); }
    press.timer = setTimeout(function () {
      if (!press) return;
      press.held = true;
      squares[press.i].classList.remove('press');
      ring.classList.remove('on');
      tapSquare(press.i, true);
    }, HOLD_MS);
  });
  gridEl.addEventListener('pointermove', function (e) {
    if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_SLOP) cancelPress();
  });
  gridEl.addEventListener('pointerup', function (e) {
    if (!press || e.pointerId !== press.id) return;
    var p = press;
    clearTimeout(p.timer);
    squares[p.i].classList.remove('press');
    ring.classList.remove('on');
    press = null;
    if (!p.held) tapSquare(p.i, false);
  });
  gridEl.addEventListener('pointercancel', cancelPress);
  gridEl.addEventListener('click', function (e) {
    var clue = e.target.closest && e.target.closest('.clue');
    if (clue) tapClue(clue);
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // --- keyboard ---------------------------------------------------------------

  document.addEventListener('keydown', function (e) {
    if (rulesOpen()) {
      if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); closeRules(); }
      return;
    }
    if (cardEl.classList.contains('on')) {
      if (e.key === 'Escape') { e.preventDefault(); closeCard(); }
      return;
    }
    if (e.key === '?' || e.key === 'h' || e.key === 'H') { e.preventDefault(); openRules(); return; }
    if (e.key === 'm' || e.key === 'M') { setMode(mode === 'dig' ? 'flag' : 'dig'); return; }
    var moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      e.preventDefault();
      if (cursor < 0) cursor = Math.floor(state.rows / 2) * state.cols + Math.floor(state.cols / 2);
      else {
        var r = Math.floor(cursor / state.cols) + moves[e.key][0], c = cursor % state.cols + moves[e.key][1];
        if (r >= 0 && c >= 0 && r < state.rows && c < state.cols) cursor = r * state.cols + c;
      }
      renderAll();
      return;
    }
    if (cursor < 0) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (state.open[cursor]) tapSquare(cursor, false);
      else if (!state.flag[cursor]) act([cursor], true);
    } else if (e.key === 'f' || e.key === 'F') {
      flag(cursor);
    }
  });

  // --- how to play ------------------------------------------------------------

  var rulesEl = $('rules'), helpBtn = $('help'), rulesBack = null;
  function rulesOpen() { return rulesEl.classList.contains('on'); }
  function openRules() {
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

  // The example in How to play: the worm is under the top-middle square.
  (function () {
    var ex = E.fromRows(['.*.', 'ooo', 'ooo']);
    ex.picture = -1;
    var host = document.createElement('div');
    host.className = 'grid';
    $('example').appendChild(host);
    var g = buildGrid(host, ex, false);
    g.squares.forEach(function (sq) { sq.style.removeProperty('--pc'); });
    paintGrid(g, ex);
  })();

  // --- start ------------------------------------------------------------------

  show(tab === 'daily' ? loadDaily() : loadPractice());
  if (location.hash === '#rules' || !load(KEY_SEEN)) openRules();
  window.addEventListener('resize', function () { cancelPress(); measure(); });
  window.addEventListener('focus', function () {
    // A new day while the page stayed open: bring in the new daily puzzle.
    if (tab === 'daily' && state.date !== E.dateKey(today())) show(loadDaily());
  });

  // For automated checks in a browser.
  window.OrchardLogic = {
    state: function () { return state; },
    dig: function (i) { act([i], true); return state; },
    flag: function (i) { flag(i); return state; },
    solveAll: function () {
      var res = E.solve(state.rows, state.cols, state.worm, state.open);
      var safe = [];
      res.known.forEach(function (k, i) { if (k === 1 && !state.open[i]) safe.push(i); });
      act(safe);
      return state;
    },
    stats: function () { return stats; }
  };
})();
