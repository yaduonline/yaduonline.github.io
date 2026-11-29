/*
 * Guava Grove — rules engine.
 *
 * A block puzzle with merging: you are dealt three small pieces whose cells
 * each hold a stage of the grove (seed, sprout, blossom ... orchard). Drop one
 * anywhere it fits. Three or more matching stages joined side by side that
 * include a placed cell merge into one cell of the next stage on the placed
 * cell, and that can chain. Then any full row or column is harvested. When all
 * three pieces are placed a new set is dealt. The game ends when none of the
 * pieces in hand fits anywhere.
 *
 * No DOM access. Every function takes a state and returns a new one, so this
 * file runs in the game, in Node for tests, and inside the app web views.
 * Randomness comes from a seed kept in the state, so a saved game resumes
 * exactly and tests are repeatable.
 *
 * A state is plain JSON (what the game saves):
 *   { size, board: [0..8] (0 empty), tray: [piece | null] x3, score, moves,
 *     merges, harvests, top, over, seed, nextId }
 * board is row-major, size*size, each a stage number. top is the highest stage
 * reached this game.
 * A piece is { id, shape, cells: [[r, c]...], tiers: [stage...], bee: bool }.
 * A bee piece is a single cell whose stage is decided where it lands (tier 0).
 */
(function (root) {
  'use strict';

  var SIZE = 9;
  var TRAY = 3;
  var MAX_TIER = 8;
  var GROUP = 3;              // cells needed to merge
  var BEE_CHANCE = 0.04;
  // Chances of a piece cell being a seed, sprout or blossom.
  var TIER_ODDS = [0.70, 0.24, 0.06];
  var NAMES = ['', 'seed', 'sprout', 'blossom', 'guava', 'basket', 'crate', 'cart', 'orchard'];
  var VALUE = [0];
  for (var v = 1; v <= MAX_TIER; v++) VALUE.push(Math.pow(3, v - 1));

  // No rotation, so every orientation is its own shape. "X" is a cell.
  var SHAPE_DEFS = [
    ['dot', 'X', 2.2],
    ['i2h', 'XX', 2.0], ['i2v', 'X/X', 2.0],
    ['i3h', 'XXX', 1.0], ['i3v', 'X/X/X', 1.0],
    ['c3a', 'XX/X.', 0.7], ['c3b', 'XX/.X', 0.7], ['c3c', 'X./XX', 0.7], ['c3d', '.X/XX', 0.7],
    ['o2', 'XX/XX', 0.5]
  ];

  var SHAPES = SHAPE_DEFS.map(function (d) {
    var cells = [];
    d[1].split('/').forEach(function (row, r) {
      for (var c = 0; c < row.length; c++) if (row[c] === 'X') cells.push([r, c]);
    });
    return { name: d[0], cells: cells, weight: d[2] };
  });
  var SHAPE_BY_NAME = {};
  SHAPES.forEach(function (s) { SHAPE_BY_NAME[s.name] = s; });

  // --- seeded randomness (mulberry32) -------------------------------------

  function step(seed) {
    var t = (seed + 0x6D2B79F5) >>> 0;
    var r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return { seed: t, value: ((r ^ (r >>> 14)) >>> 0) / 4294967296 };
  }

  function rngFrom(seed) {
    var s = seed >>> 0;
    return {
      next: function () { var n = step(s); s = n.seed; return n.value; },
      seed: function () { return s; }
    };
  }

  // --- helpers --------------------------------------------------------------

  function clonePiece(p) {
    if (!p) return null;
    return {
      id: p.id, shape: p.shape, bee: !!p.bee,
      cells: p.cells.map(function (rc) { return [rc[0], rc[1]]; }),
      tiers: p.tiers.slice()
    };
  }

  function clone(state) {
    return {
      size: state.size,
      board: state.board.slice(),
      tray: state.tray.map(clonePiece),
      score: state.score,
      moves: state.moves,
      merges: state.merges,
      harvests: state.harvests,
      top: state.top,
      over: state.over,
      seed: state.seed,
      nextId: state.nextId
    };
  }

  function extent(piece) {
    var h = 0, w = 0;
    piece.cells.forEach(function (rc) { if (rc[0] + 1 > h) h = rc[0] + 1; if (rc[1] + 1 > w) w = rc[1] + 1; });
    return { rows: h, cols: w };
  }

  /** A piece of the named shape. tiers: one stage per cell; bee: a single wildcard. */
  function makePiece(shapeName, id, tiers, bee) {
    var s = SHAPE_BY_NAME[shapeName];
    if (!s) throw new Error('unknown shape ' + shapeName);
    if (bee && s.cells.length !== 1) throw new Error('a bee is a single cell');
    var t = bee ? [0] : (tiers || s.cells.map(function () { return 1; }));
    if (t.length !== s.cells.length) throw new Error('need one stage per cell for ' + shapeName);
    return {
      id: id, shape: s.name, bee: !!bee,
      cells: s.cells.map(function (rc) { return [rc[0], rc[1]]; }),
      tiers: t.slice()
    };
  }

  function pickShape(rng, list) {
    var total = list.reduce(function (sum, s) { return sum + s.weight; }, 0);
    var x = rng.next() * total;
    for (var i = 0; i < list.length; i++) {
      x -= list[i].weight;
      if (x < 0) return list[i];
    }
    return list[list.length - 1];
  }

  function rollTier(rng) {
    var x = rng.next();
    for (var i = 0; i < TIER_ODDS.length; i++) {
      x -= TIER_ODDS[i];
      if (x < 0) return i + 1;
    }
    return 1;
  }

  /** A random piece. Never three of one stage in a piece, so every merge needs the board. */
  function randomPiece(rng, id, among) {
    var shape = pickShape(rng, among || SHAPES);
    if (!among && rng.next() < BEE_CHANCE) return makePiece('dot', id, null, true);
    var count = {};
    var tiers = shape.cells.map(function () {
      var t = rollTier(rng);
      while ((count[t] || 0) >= GROUP - 1) t = t % TIER_ODDS.length + 1;
      count[t] = (count[t] || 0) + 1;
      return t;
    });
    return makePiece(shape.name, id, tiers);
  }

  // --- rules ----------------------------------------------------------------

  function canPlace(state, piece, r, c) {
    if (!piece) return false;
    var n = state.size;
    for (var i = 0; i < piece.cells.length; i++) {
      var rr = r + piece.cells[i][0], cc = c + piece.cells[i][1];
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) return false;
      if (state.board[rr * n + cc]) return false;
    }
    return true;
  }

  function positions(state, piece) {
    var out = [];
    if (!piece) return out;
    var e = extent(piece), n = state.size;
    for (var r = 0; r <= n - e.rows; r++) {
      for (var c = 0; c <= n - e.cols; c++) if (canPlace(state, piece, r, c)) out.push([r, c]);
    }
    return out;
  }

  function fits(state, piece) {
    if (!piece) return false;
    var e = extent(piece), n = state.size;
    for (var r = 0; r <= n - e.rows; r++) {
      for (var c = 0; c <= n - e.cols; c++) if (canPlace(state, piece, r, c)) return true;
    }
    return false;
  }

  function anyFits(state) {
    return state.tray.some(function (p) { return p && fits(state, p); });
  }

  /** The cells joined side by side to `start` that hold the same stage. */
  function groupAt(size, board, start) {
    var t = board[start];
    if (!t) return [];
    var seen = {}, out = [], stack = [start];
    seen[start] = true;
    while (stack.length) {
      var i = stack.pop();
      out.push(i);
      var r = Math.floor(i / size), c = i % size;
      var nbs = [];
      if (r > 0) nbs.push(i - size);
      if (r < size - 1) nbs.push(i + size);
      if (c > 0) nbs.push(i - 1);
      if (c < size - 1) nbs.push(i + 1);
      for (var k = 0; k < nbs.length; k++) {
        var j = nbs[k];
        if (!seen[j] && board[j] === t) { seen[j] = true; stack.push(j); }
      }
    }
    return out.sort(function (a, b) { return a - b; });
  }

  /** The stage a bee becomes at `idx`: the highest that completes a merge, else a seed. */
  function beeTier(size, board, idx) {
    var b = board.slice();
    for (var t = MAX_TIER - 1; t >= 1; t--) {
      b[idx] = t;
      if (groupAt(size, b, idx).length >= GROUP) return t;
    }
    return 1;
  }

  function fullLines(size, board) {
    var rows = [], cols = [];
    for (var r = 0; r < size; r++) {
      var full = true;
      for (var c = 0; c < size; c++) if (!board[r * size + c]) { full = false; break; }
      if (full) rows.push(r);
    }
    for (var c2 = 0; c2 < size; c2++) {
      var fullC = true;
      for (var r2 = 0; r2 < size; r2++) if (!board[r2 * size + c2]) { fullC = false; break; }
      if (fullC) cols.push(c2);
    }
    return { rows: rows, cols: cols };
  }

  /**
   * Drop a piece on a board copy and play out merges and harvests. Pure: the
   * board passed in is not changed. Used by place() and by the drag preview.
   * Returns { board, placed, placedTiers, bee, merges, rows, cols, harvested,
   *           points: {place, merge, harvest}, gained, top }
   * merges: in order, { at, tier, into, from: [indices], chain, points }. tier
   * is the stage that merged, into the stage made at `at`.
   * harvested: [{ i, tier }] for every cell emptied by full lines.
   */
  function resolve(size, board, piece, r, c) {
    var b = board.slice();
    var placed = [], placedTiers = [];
    var bee = null;
    piece.cells.forEach(function (rc, k) {
      var idx = (r + rc[0]) * size + (c + rc[1]);
      placed.push(idx);
      b[idx] = piece.tiers[k];
    });
    if (piece.bee) {
      bee = beeTier(size, b, placed[0]);
      b[placed[0]] = bee;
    }
    placed.forEach(function (idx) { placedTiers.push(b[idx]); });

    var merges = [];
    var mergePoints = 0;
    var top = 0;
    var queue = placed.map(function (idx) { return { i: idx, chain: 1 }; });
    while (queue.length) {
      var q = queue.shift();
      var t = b[q.i];
      if (!t || t >= MAX_TIER) continue;
      var group = groupAt(size, b, q.i);
      if (group.length < GROUP) continue;
      group.forEach(function (j) { b[j] = 0; });
      b[q.i] = t + 1;
      if (t + 1 > top) top = t + 1;
      var pts = VALUE[t + 1] * (group.length - (GROUP - 1)) * q.chain;
      mergePoints += pts;
      merges.push({ at: q.i, tier: t, into: t + 1, from: group, chain: q.chain, points: pts });
      // The new cell may now complete a group of its own stage.
      queue.unshift({ i: q.i, chain: q.chain + 1 });
    }

    var lines = fullLines(size, b);
    var inLine = {};
    lines.rows.forEach(function (row) { for (var cc = 0; cc < size; cc++) inLine[row * size + cc] = true; });
    lines.cols.forEach(function (col) { for (var rr = 0; rr < size; rr++) inLine[rr * size + col] = true; });
    var harvested = Object.keys(inLine).map(Number).sort(function (a, b2) { return a - b2; }).map(function (i) {
      return { i: i, tier: b[i] };
    });
    var lineCount = lines.rows.length + lines.cols.length;
    var worth = 0;
    harvested.forEach(function (h) { worth += VALUE[h.tier]; b[h.i] = 0; });

    placedTiers.forEach(function (pt) { if (pt > top) top = pt; });
    var points = { place: piece.cells.length, merge: mergePoints, harvest: worth * lineCount };
    return {
      board: b, placed: placed, placedTiers: placedTiers, bee: bee, merges: merges,
      rows: lines.rows, cols: lines.cols, lineCount: lineCount, harvested: harvested,
      points: points, gained: points.place + points.merge + points.harvest, top: top
    };
  }

  /** What dropping this piece here would do, without changing anything. Null if it doesn't fit. */
  function preview(state, piece, r, c) {
    if (!canPlace(state, piece, r, c)) return null;
    var res = resolve(state.size, state.board, piece, r, c);
    var merging = {};
    res.merges.forEach(function (m) {
      m.from.forEach(function (i) { if (state.board[i]) merging[i] = true; });
    });
    return {
      rows: res.rows, cols: res.cols, merges: res.merges.length,
      merging: Object.keys(merging).map(Number).sort(function (a, b) { return a - b; }),
      top: res.top
    };
  }

  /** A fresh hand of three. At least one fits whenever any shape would. */
  function deal(state) {
    var s = clone(state);
    var rng = rngFrom(s.seed);
    var hand = null;
    for (var attempt = 0; attempt < 40; attempt++) {
      var tryHand = [];
      for (var i = 0; i < TRAY; i++) tryHand.push(randomPiece(rng, s.nextId + i));
      if (anyFits({ size: s.size, board: s.board, tray: tryHand })) { hand = tryHand; break; }
    }
    if (!hand) {
      var fitting = SHAPES.filter(function (sh) { return fits(s, makePiece(sh.name, 0)); });
      hand = [];
      for (var j = 0; j < TRAY; j++) hand.push(randomPiece(rng, s.nextId + j, j === 0 && fitting.length ? fitting : null));
    }
    s.nextId += TRAY;
    s.tray = hand;
    s.seed = rng.seed();
    s.over = !anyFits(s);
    return s;
  }

  function newGame(seed, size) {
    var s = {
      size: size || SIZE,
      board: [],
      tray: [null, null, null],
      score: 0, moves: 0, merges: 0, harvests: 0, top: 0,
      over: false,
      seed: (seed === undefined ? Math.floor(Math.random() * 4294967296) : seed) >>> 0,
      nextId: 1
    };
    for (var i = 0; i < s.size * s.size; i++) s.board.push(0);
    return deal(s);
  }

  /**
   * Place the tray piece in `slot` with its top-left at (r, c).
   * Returns everything resolve() does, plus { ok, state, newTop, dealt, over }.
   * newTop is the stage if this move raised the game's highest stage, else 0.
   */
  function place(state, slot, r, c) {
    var piece = state.tray[slot];
    if (state.over || !canPlace(state, piece, r, c)) return { ok: false, state: state };

    var res = resolve(state.size, state.board, piece, r, c);
    var s = clone(state);
    s.board = res.board;
    s.tray[slot] = null;
    s.moves += 1;
    s.merges += res.merges.length;
    s.harvests += res.lineCount;
    s.score += res.gained;
    var newTop = res.top > s.top ? res.top : 0;
    if (newTop) s.top = newTop;

    var dealt = false;
    if (s.tray.every(function (p) { return !p; })) { s = deal(s); dealt = true; }
    else s.over = !anyFits(s);

    res.ok = true;
    res.state = s;
    res.newTop = newTop;
    res.dealt = dealt;
    res.over = s.over;
    return res;
  }

  // --- test and debug helpers -----------------------------------------------

  /**
   * Build a state from rows of text: '.' empty, '1'-'8' a stage. Tray is given
   * as shape names (all seeds), { shape, tiers: [...] }, { bee: true }, or null.
   */
  function fromRows(rows, tray, extra) {
    var size = rows.length;
    var s = {
      size: size, board: [], tray: [], score: 0, moves: 0, merges: 0, harvests: 0, top: 0,
      over: false, seed: 1, nextId: 100
    };
    rows.forEach(function (row) {
      if (row.length !== size) throw new Error('board must be square');
      for (var c = 0; c < size; c++) {
        var ch = row[c];
        var t = ch === '.' ? 0 : Number(ch);
        s.board.push(t);
        if (t > s.top) s.top = t;
      }
    });
    (tray || []).forEach(function (t, i) {
      if (!t) s.tray.push(null);
      else if (typeof t === 'string') s.tray.push(makePiece(t, i + 1));
      else if (t.bee) s.tray.push(makePiece('dot', i + 1, null, true));
      else s.tray.push(makePiece(t.shape, i + 1, t.tiers));
    });
    while (s.tray.length < TRAY) s.tray.push(null);
    if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
    return s;
  }

  function toRows(state) {
    var out = [], n = state.size;
    for (var r = 0; r < n; r++) {
      var row = '';
      for (var c = 0; c < n; c++) row += state.board[r * n + c] ? String(state.board[r * n + c]) : '.';
      out.push(row);
    }
    return out;
  }

  function isValid(state) {
    if (!state || typeof state !== 'object') return false;
    var n = state.size;
    if (!(n >= 5 && n <= 16)) return false;
    if (!Array.isArray(state.board) || state.board.length !== n * n) return false;
    if (!Array.isArray(state.tray) || state.tray.length !== TRAY) return false;
    for (var i = 0; i < state.board.length; i++) {
      var t = state.board[i];
      if (typeof t !== 'number' || t < 0 || t > MAX_TIER || t !== Math.floor(t)) return false;
    }
    for (var j = 0; j < TRAY; j++) {
      var p = state.tray[j];
      if (p === null) continue;
      if (!p || !Array.isArray(p.cells) || !p.cells.length || !Array.isArray(p.tiers) || p.tiers.length !== p.cells.length) return false;
    }
    return typeof state.score === 'number' && typeof state.seed === 'number' && typeof state.top === 'number';
  }

  var api = {
    SIZE: SIZE,
    MAX_TIER: MAX_TIER,
    NAMES: NAMES,
    VALUE: VALUE,
    SHAPES: SHAPES,
    newGame: newGame,
    deal: deal,
    place: place,
    preview: preview,
    canPlace: canPlace,
    positions: positions,
    fits: fits,
    anyFits: anyFits,
    groupAt: groupAt,
    extent: extent,
    makePiece: makePiece,
    fromRows: fromRows,
    toRows: toRows,
    isValid: isValid,
    clone: clone
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : this);
