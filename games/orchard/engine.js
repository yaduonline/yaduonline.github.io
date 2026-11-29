/*
 * Orchard Logic — rules engine.
 *
 * Minesweeper with Picross line counts. Worms hide in a grid. Every row and
 * column shows how many worms it holds, and every dug square shows how many
 * of its eight neighbours hold one. Dig every safe square to finish; each
 * square dug colours in one pixel of a hidden fruit picture. Digging a worm
 * costs one of three apples, and losing all three ends the puzzle.
 *
 * Every puzzle is checked by the solver below, so it never needs a guess:
 * the generator opens a clearing, and when the solver gets stuck it reveals
 * one more square as a given, until the solver can finish on its own.
 *
 * No DOM access. Functions take a state and return a new one, so this file
 * runs in the game, in Node for tests, and inside app web views. Puzzles come
 * from a seed, so the daily puzzle is the same on every device.
 *
 * A state is plain JSON (what the game saves):
 *   { rows, cols, seed, picture, worm: [0|1], open: [0|1], flag: [0|1],
 *     hit: [0|1], given: [0|1], rowCount, colCount, lives, slips, moves,
 *     status: 'playing' | 'won' | 'lost' }
 * Arrays are row-major. hit marks worms that were dug by mistake (they stay
 * shown, flagged). given marks squares the puzzle opened at the start.
 */
(function (root) {
  'use strict';

  var ROWS = 10, COLS = 10;
  var WORMS = 22;
  // Practice levels. The daily puzzle is medium.
  var LEVELS = { easy: { name: 'Easy', worms: 16 }, medium: { name: 'Medium', worms: 22 }, hard: { name: 'Hard', worms: 28 } };
  var LIVES = 3;
  var TRIES = 14;             // worm layouts tried per puzzle; the one with fewest givens wins
  var DAY_ONE = Date.UTC(2026, 10, 28);   // puzzle #1

  // --- seeded randomness (mulberry32) -------------------------------------

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- geometry -------------------------------------------------------------

  var nbCache = {};
  function neighbours(rows, cols, i) {
    var key = rows + 'x' + cols;
    var table = nbCache[key];
    if (!table) {
      table = nbCache[key] = [];
      for (var k = 0; k < rows * cols; k++) {
        var r = Math.floor(k / cols), c = k % cols, list = [];
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          var rr = r + dr, cc = c + dc;
          if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) list.push(rr * cols + cc);
        }
        table.push(list);
      }
    }
    return table[i];
  }

  function counts(rows, cols, worm) {
    var n = [];
    for (var i = 0; i < rows * cols; i++) {
      var k = 0;
      neighbours(rows, cols, i).forEach(function (j) { k += worm[j]; });
      n.push(k);
    }
    return n;
  }

  function lineCounts(rows, cols, worm) {
    var rc = [], cc = [];
    for (var r = 0; r < rows; r++) rc.push(0);
    for (var c = 0; c < cols; c++) cc.push(0);
    for (var i = 0; i < rows * cols; i++) if (worm[i]) { rc[Math.floor(i / cols)]++; cc[i % cols]++; }
    return { rows: rc, cols: cc };
  }

  /** Squares opened by digging i: i itself, and if it has no worm neighbours, the whole clearing around it. */
  function flood(rows, cols, worm, nums, open, i) {
    var out = [], seen = {};
    var stack = [i];
    seen[i] = true;
    while (stack.length) {
      var k = stack.pop();
      if (open[k] || worm[k]) continue;
      out.push(k);
      if (nums[k] === 0) {
        neighbours(rows, cols, k).forEach(function (j) {
          if (!seen[j] && !open[j] && !worm[j]) { seen[j] = true; stack.push(j); }
        });
      }
    }
    return out;
  }

  // --- solver -----------------------------------------------------------------

  /**
   * Solve as far as logic goes, without guessing. known: 0 unknown, 1 safe and
   * open, 2 worm. Uses the numbers on open squares and the row and column
   * counts, with single-constraint rules plus subset and overlap rules between
   * pairs of constraints. Returns { known, solved, steps }.
   */
  function solve(rows, cols, worm, startOpen) {
    var size = rows * cols;
    var nums = counts(rows, cols, worm);
    var lines = lineCounts(rows, cols, worm);
    var known = [];
    for (var i = 0; i < size; i++) known.push(startOpen[i] ? 1 : 0);
    var steps = 0;

    function constraint(cells, total) {
      var s = [], k = total;
      for (var a = 0; a < cells.length; a++) {
        var j = cells[a];
        if (known[j] === 0) s.push(j);
        else if (known[j] === 2) k--;
      }
      return { s: s, k: k };
    }
    function rowCells(r) { var out = []; for (var c = 0; c < cols; c++) out.push(r * cols + c); return out; }
    function colCells(c) { var out = []; for (var r = 0; r < rows; r++) out.push(r * cols + c); return out; }
    var ROW = [], COL = [];
    for (var r0 = 0; r0 < rows; r0++) ROW.push(rowCells(r0));
    for (var c0 = 0; c0 < cols; c0++) COL.push(colCells(c0));

    function gather() {
      var list = [];
      for (var i2 = 0; i2 < size; i2++) {
        if (known[i2] !== 1) continue;
        var con = constraint(neighbours(rows, cols, i2), nums[i2]);
        if (con.s.length) list.push(con);
      }
      for (var r = 0; r < rows; r++) { var cr = constraint(ROW[r], lines.rows[r]); if (cr.s.length) list.push(cr); }
      for (var c = 0; c < cols; c++) { var cc = constraint(COL[c], lines.cols[c]); if (cc.s.length) list.push(cc); }
      return list;
    }

    function mark(cells, v) {
      var changed = false;
      cells.forEach(function (j) {
        if (known[j] === 0) {
          if (v === 1 && worm[j]) throw new Error('solver contradiction: worm marked safe');
          if (v === 2 && !worm[j]) throw new Error('solver contradiction: safe marked worm');
          known[j] = v; changed = true;
        }
      });
      return changed;
    }

    var progress = true;
    while (progress) {
      progress = false;
      var cons = gather();
      // Single constraints.
      for (var a = 0; a < cons.length; a++) {
        var con = cons[a];
        if (con.k === 0) progress = mark(con.s, 1) || progress;
        else if (con.k === con.s.length) progress = mark(con.s, 2) || progress;
      }
      if (progress) { steps++; continue; }
      // Pairs that share a square.
      var byCell = {};
      cons.forEach(function (con, idx) { con.s.forEach(function (j) { (byCell[j] = byCell[j] || []).push(idx); }); });
      var tried = {};
      outer:
      for (var x = 0; x < cons.length; x++) {
        var A = cons[x], inA = {};
        A.s.forEach(function (j) { inA[j] = true; });
        for (var p = 0; p < A.s.length; p++) {
          var others = byCell[A.s[p]];
          for (var q = 0; q < others.length; q++) {
            var y = others[q];
            if (y === x || tried[x + ',' + y]) continue;
            tried[x + ',' + y] = true;
            var B = cons[y];
            var onlyA = [], onlyB = [], both = 0;
            var inB = {};
            B.s.forEach(function (j) { inB[j] = true; if (inA[j]) both++; else onlyB.push(j); });
            A.s.forEach(function (j) { if (!inB[j]) onlyA.push(j); });
            // Worms in B outside A: at least kB - min(kA, both), at most kB - max(0, kA - |onlyA|).
            var minShared = Math.max(0, A.k - onlyA.length);
            var maxShared = Math.min(A.k, both);
            var bOutMin = B.k - maxShared, bOutMax = B.k - minShared;
            if (onlyB.length && bOutMax === 0) { mark(onlyB, 1); progress = true; }
            else if (onlyB.length && bOutMin === onlyB.length) { mark(onlyB, 2); progress = true; }
            if (progress) break outer;
          }
        }
      }
      if (progress) steps++;
    }
    var solved = true;
    for (var z = 0; z < size; z++) if (!worm[z] && known[z] !== 1) { solved = false; break; }
    return { known: known, solved: solved, steps: steps };
  }

  // --- generation -------------------------------------------------------------

  function layWorms(rows, cols, count, rand) {
    var size = rows * cols, worm = [], order = [];
    for (var i = 0; i < size; i++) { worm.push(0); order.push(i); }
    for (var k = size - 1; k > 0; k--) {
      var j = Math.floor(rand() * (k + 1));
      var t = order[k]; order[k] = order[j]; order[j] = t;
    }
    for (var w = 0; w < count; w++) worm[order[w]] = 1;
    return worm;
  }

  /** One worm layout: open a clearing, then add givens until the solver finishes. Null if there is no clearing. */
  function build(rows, cols, worm, rand) {
    var size = rows * cols;
    var nums = counts(rows, cols, worm);
    // Start from the zero square nearest the middle (ties broken by the seed).
    var best = -1, bestD = Infinity;
    var midR = (rows - 1) / 2, midC = (cols - 1) / 2;
    for (var i = 0; i < size; i++) {
      if (worm[i] || nums[i] !== 0) continue;
      var d = Math.abs(Math.floor(i / cols) - midR) + Math.abs(i % cols - midC) + rand() * 0.5;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return null;
    var open = [];
    for (var z = 0; z < size; z++) open.push(0);
    flood(rows, cols, worm, nums, open, best).forEach(function (j) { open[j] = 1; });
    var hints = 0;
    for (var guard = 0; guard < size; guard++) {
      var res = solve(rows, cols, worm, open);
      if (res.solved) {
        return { open: open, hints: hints, steps: res.steps };
      }
      // Stuck: reveal one more safe square, next to what is known if possible.
      var frontier = [], rest = [];
      for (var k = 0; k < size; k++) {
        if (worm[k] || res.known[k] === 1) continue;
        var touches = neighbours(rows, cols, k).some(function (j) { return res.known[j] !== 0; });
        (touches ? frontier : rest).push(k);
      }
      var pool = frontier.length ? frontier : rest;
      var pick = pool[Math.floor(rand() * pool.length)];
      flood(rows, cols, worm, nums, open, pick).forEach(function (j) { open[j] = 1; });
      hints++;
    }
    return null;
  }

  /**
   * A new puzzle from a seed. opts: { rows, cols, worms, picture }.
   * Tries several worm layouts and keeps the one that needs the fewest givens.
   */
  function newPuzzle(seed, opts) {
    opts = opts || {};
    var rows = opts.rows || ROWS, cols = opts.cols || COLS, count = opts.worms || WORMS;
    seed = (seed === undefined || seed === null) ? Math.floor(Math.random() * 2147483647) : seed >>> 0;
    var rand = rng(seed);
    var pick = null;
    for (var t = 0; t < TRIES; t++) {
      var worm = layWorms(rows, cols, count, rand);
      var built = build(rows, cols, worm, rand);
      if (!built) continue;
      var openCount = built.open.reduce(function (a, b) { return a + b; }, 0);
      // Fewest givens first, then the smallest starting area, so there is more to dig.
      var score = built.hints * 1000 + openCount;
      if (!pick || score < pick.score) pick = { worm: worm, open: built.open, hints: built.hints, score: score };
      if (built.hints === 0 && openCount <= 12) break;
    }
    var lines = lineCounts(rows, cols, pick.worm);
    var size = rows * cols, zeros = [];
    for (var i = 0; i < size; i++) zeros.push(0);
    return {
      rows: rows, cols: cols, seed: seed,
      picture: opts.picture !== undefined ? opts.picture : Math.floor(rand() * 1e6),
      worm: pick.worm, open: pick.open.slice(), given: pick.open.slice(),
      flag: zeros.slice(), hit: zeros.slice(),
      rowCount: lines.rows, colCount: lines.cols,
      lives: LIVES, slips: 0, moves: 0, hints: pick.hints, status: 'playing'
    };
  }

  /** Build a state from rows of text: '*' worm, 'o' open at the start, '.' covered. For tests. */
  function fromRows(text, extra) {
    var rows = text.length, cols = text[0].length, worm = [], open = [];
    text.forEach(function (line) {
      for (var c = 0; c < cols; c++) { worm.push(line[c] === '*' ? 1 : 0); open.push(line[c] === 'o' ? 1 : 0); }
    });
    var lines = lineCounts(rows, cols, worm), zeros = worm.map(function () { return 0; });
    var s = {
      rows: rows, cols: cols, seed: 1, picture: 0, worm: worm, open: open, given: open.slice(),
      flag: zeros.slice(), hit: zeros.slice(), rowCount: lines.rows, colCount: lines.cols,
      lives: LIVES, slips: 0, moves: 0, hints: 0, status: 'playing'
    };
    if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
    return s;
  }

  // --- play -------------------------------------------------------------------

  function clone(s) { return JSON.parse(JSON.stringify(s)); }
  function numbers(s) { return counts(s.rows, s.cols, s.worm); }

  function isWon(s) {
    for (var i = 0; i < s.worm.length; i++) if (!s.worm[i] && !s.open[i]) return false;
    return true;
  }

  function finish(s) {
    if (isWon(s)) {
      s.status = 'won';
      for (var i = 0; i < s.worm.length; i++) if (s.worm[i]) s.flag[i] = 1;
    } else if (s.lives <= 0) {
      s.status = 'lost';
    }
  }

  /**
   * Dig several squares as one move (one square, a chord, or a whole line).
   * Returns { state, opened: [indices], slips: [indices], status }.
   */
  function digMany(state, list) {
    var s = clone(state);
    var out = { state: s, opened: [], slips: [], status: s.status };
    if (s.status !== 'playing') return out;
    var nums = numbers(s);
    var acted = false;
    for (var a = 0; a < list.length; a++) {
      var i = list[a];
      if (s.status !== 'playing') break;
      if (s.open[i] || s.flag[i]) continue;
      acted = true;
      if (s.worm[i]) {
        s.hit[i] = 1; s.flag[i] = 1;
        s.lives--; s.slips++;
        out.slips.push(i);
        finish(s);
        continue;
      }
      flood(s.rows, s.cols, s.worm, nums, s.open, i).forEach(function (j) {
        s.open[j] = 1; s.flag[j] = 0; out.opened.push(j);
      });
      finish(s);
    }
    if (acted) s.moves++;
    out.status = s.status;
    return out;
  }

  function dig(state, i) { return digMany(state, [i]); }

  function toggleFlag(state, i) {
    var s = clone(state);
    if (s.status !== 'playing' || s.open[i] || s.hit[i]) return s;
    s.flag[i] = s.flag[i] ? 0 : 1;
    return s;
  }

  function flagsAround(s, i) {
    var k = 0;
    neighbours(s.rows, s.cols, i).forEach(function (j) { k += s.flag[j]; });
    return k;
  }

  /** Squares a chord on open square i would dig: its covered, unflagged neighbours, once the flags around it match its number. */
  function chordTargets(s, i) {
    if (!s.open[i]) return [];
    var nums = numbers(s);
    if (flagsAround(s, i) !== nums[i]) return [];
    return neighbours(s.rows, s.cols, i).filter(function (j) { return !s.open[j] && !s.flag[j]; });
  }

  function lineCells(s, kind, n) {
    var out = [];
    if (kind === 'row') for (var c = 0; c < s.cols; c++) out.push(n * s.cols + c);
    else for (var r = 0; r < s.rows; r++) out.push(r * s.cols + n);
    return out;
  }

  /** Flags placed in a line (worms dug by mistake count, since they stay flagged). */
  function lineFlags(s, kind, n) {
    return lineCells(s, kind, n).reduce(function (k, j) { return k + s.flag[j]; }, 0);
  }

  /** Squares tapping a line's count would dig: once its flags match the count, every other covered square. */
  function lineTargets(s, kind, n) {
    var total = kind === 'row' ? s.rowCount[n] : s.colCount[n];
    if (lineFlags(s, kind, n) !== total) return [];
    return lineCells(s, kind, n).filter(function (j) { return !s.open[j] && !s.flag[j]; });
  }

  /** A line is done when every square in it is dug or flagged (what the player can see, so it gives nothing away). */
  function lineDone(s, kind, n) {
    return lineCells(s, kind, n).every(function (j) { return s.open[j] || s.flag[j]; });
  }

  function remaining(s) {
    var k = 0;
    for (var i = 0; i < s.worm.length; i++) if (!s.worm[i] && !s.open[i]) k++;
    return k;
  }

  function isValid(s) {
    if (!s || typeof s !== 'object') return false;
    var size = s.rows * s.cols;
    if (!(s.rows > 0 && s.cols > 0)) return false;
    var arrays = ['worm', 'open', 'flag', 'hit', 'given'];
    for (var a = 0; a < arrays.length; a++) if (!Array.isArray(s[arrays[a]]) || s[arrays[a]].length !== size) return false;
    if (!Array.isArray(s.rowCount) || s.rowCount.length !== s.rows) return false;
    if (!Array.isArray(s.colCount) || s.colCount.length !== s.cols) return false;
    if (['playing', 'won', 'lost'].indexOf(s.status) < 0) return false;
    return typeof s.lives === 'number';
  }

  // --- the daily puzzle -----------------------------------------------------

  /** Puzzle number for a local calendar date (#1 is 28 November 2026). */
  function dayNumber(date) {
    var d = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((d - DAY_ONE) / 86400000) + 1;
  }
  function dateKey(date) {
    var m = date.getMonth() + 1, d = date.getDate();
    return date.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  /** The same seed for the same date everywhere. */
  function daySeed(n) {
    var h = 2166136261 >>> 0, str = 'orchard-logic:' + n;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  function daily(date, pictureCount) {
    var n = dayNumber(date);
    var count = pictureCount || 1;
    var s = newPuzzle(daySeed(n), { picture: ((n - 1) % count + count) % count });
    s.day = n;
    s.date = dateKey(date);
    return s;
  }

  /** Streak after recording a result for day n, given the last solved day and the streak then. */
  function nextStreak(prevDay, prevStreak, n, solved) {
    if (!solved) return 0;
    if (prevDay === n) return prevStreak;
    return prevDay === n - 1 ? prevStreak + 1 : 1;
  }

  var api = {
    ROWS: ROWS, COLS: COLS, WORMS: WORMS, LIVES: LIVES, LEVELS: LEVELS,
    rng: rng, neighbours: neighbours, counts: counts, lineCounts: lineCounts, numbers: numbers,
    solve: solve, newPuzzle: newPuzzle, fromRows: fromRows, clone: clone,
    dig: dig, digMany: digMany, toggleFlag: toggleFlag, chordTargets: chordTargets, flagsAround: flagsAround,
    lineCells: lineCells, lineFlags: lineFlags, lineTargets: lineTargets, lineDone: lineDone,
    remaining: remaining, isWon: isWon, isValid: isValid,
    dayNumber: dayNumber, dateKey: dateKey, daySeed: daySeed, daily: daily, nextStreak: nextStreak
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : this);
