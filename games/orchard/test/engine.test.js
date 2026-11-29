/*
 * Engine tests. Run either way, against the same files the game ships:
 *   node tests/engine.test.js
 *   open tests/index.html in a browser
 */
(function () {
  'use strict';

  var node = typeof require !== 'undefined';
  var Engine = node ? require('../web/engine.js') : window.Engine;
  var Pictures = node ? require('../web/pictures.js') : window.Pictures;
  var results = [];

  function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function test(name, fn) {
    try { fn(); results.push({ name: name, ok: true }); }
    catch (e) { results.push({ name: name, ok: false, error: e.message }); }
  }
  function assertEq(actual, expected, msg) {
    if (!eq(actual, expected)) {
      throw new Error((msg || 'mismatch') + '\n  expected ' + JSON.stringify(expected) + '\n  actual   ' + JSON.stringify(actual));
    }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }

  test('numbers count the eight neighbours', function () {
    var s = Engine.fromRows(['*..', '.*.', '...']);
    assertEq(Engine.numbers(s), [1, 2, 1, 2, 1, 1, 1, 1, 1]);
  });

  test('line counts', function () {
    var s = Engine.fromRows(['*.*', '...', '.*.']);
    assertEq(s.rowCount, [2, 0, 1]);
    assertEq(s.colCount, [1, 1, 1]);
  });

  test('a puzzle has the right size, worm count and line counts', function () {
    var s = Engine.newPuzzle(7);
    assertEq([s.rows, s.cols], [Engine.ROWS, Engine.COLS]);
    assertEq(sum(s.worm), Engine.WORMS);
    assertEq(sum(s.rowCount), Engine.WORMS);
    assertEq(sum(s.colCount), Engine.WORMS);
    assert(Engine.isValid(s));
    assertEq(s.status, 'playing');
    assertEq(s.lives, 3);
  });

  test('the same seed makes the same puzzle', function () {
    assertEq(Engine.newPuzzle(1234), Engine.newPuzzle(1234));
    assert(!eq(Engine.newPuzzle(1234).worm, Engine.newPuzzle(1235).worm));
  });

  test('givens are never worms, and the start is a clearing', function () {
    for (var seed = 1; seed <= 60; seed++) {
      var s = Engine.newPuzzle(seed);
      var nums = Engine.numbers(s);
      assert(sum(s.open) > 0, 'nothing open');
      assert(s.open.some(function (o, i) { return o && nums[i] === 0; }), 'no zero square open, seed ' + seed);
      s.open.forEach(function (o, i) { if (o) assertEq(s.worm[i], 0, 'given worm, seed ' + seed); });
    }
  });

  test('every puzzle is solvable without guessing', function () {
    [16, 22, 28].forEach(function (worms) {
      for (var seed = 1; seed <= 80; seed++) {
        var s = Engine.newPuzzle(seed, { worms: worms });
        var res = Engine.solve(s.rows, s.cols, s.worm, s.open);
        assert(res.solved, worms + ' worms, seed ' + seed + ' needs a guess');
      }
    });
  });

  test('the solver uses row and column counts', function () {
    // Two covered squares in the top row and no numbers that tell them apart:
    // the row count of 1 with the column counts decides it.
    var s = Engine.fromRows(['*.', 'oo']);
    var res = Engine.solve(s.rows, s.cols, s.worm, s.open);
    assert(res.solved);
    assertEq(res.known.slice(0, 2), [2, 1]);
  });

  test('the solver never guesses a classic 50/50 without counts that settle it', function () {
    // A worm in one of two squares, mirror images of each other, with line counts equal: unsolvable.
    var s = Engine.fromRows(['*.', '.*', 'oo', 'oo']);
    var res = Engine.solve(s.rows, s.cols, s.worm, s.open);
    assertEq(res.solved, false);
    assertEq(res.known.slice(0, 4), [0, 0, 0, 0]);
  });

  test('digging a safe square opens it; a zero opens its clearing', function () {
    var s = Engine.fromRows(['*....', '.....', '.....']);
    var r = Engine.dig(s, 14);
    assertEq(r.slips, []);
    assert(r.opened.length > 1, 'clearing should open');
    assertEq(r.state.open[0], 0);
    assertEq(r.status, 'won');
  });

  test('digging a worm costs an apple and flags it', function () {
    var s = Engine.fromRows(['*.*', '...', '...']);
    var r = Engine.dig(s, 0);
    assertEq(r.slips, [0]);
    assertEq(r.state.lives, 2);
    assertEq(r.state.flag[0], 1);
    assertEq(r.state.hit[0], 1);
    assertEq(r.status, 'playing');
    assertEq(Engine.dig(r.state, 0).state.lives, 2, 'digging it again does nothing');
  });

  test('three slips end the puzzle', function () {
    var s = Engine.fromRows(['***', '...', '...']);
    var r = Engine.digMany(s, [0, 1, 2]);
    assertEq(r.state.lives, 0);
    assertEq(r.status, 'lost');
    assertEq(Engine.dig(r.state, 8).opened, [], 'no digging after the end');
  });

  test('flags block digging and toggle', function () {
    var s = Engine.fromRows(['*..', '...', '...']);
    s = Engine.toggleFlag(s, 4);
    assertEq(Engine.dig(s, 4).opened, []);
    s = Engine.toggleFlag(s, 4);
    assertEq(s.flag[4], 0);
  });

  test('a chord digs around a number once its flags match', function () {
    var s = Engine.fromRows(['*..', '.o.', '...']);
    assertEq(Engine.chordTargets(s, 4), [], 'no flags yet');
    s = Engine.toggleFlag(s, 0);
    assertEq(Engine.chordTargets(s, 4), [1, 2, 3, 5, 6, 7, 8]);
    var r = Engine.digMany(s, Engine.chordTargets(s, 4));
    assertEq(r.status, 'won');
    assertEq(r.state.moves, 1);
  });

  test('a line count digs the rest of its line once its flags match', function () {
    var s = Engine.fromRows(['*.*.', '....', '....']);
    assertEq(Engine.lineTargets(s, 'row', 0), []);
    s = Engine.toggleFlag(s, 0);
    s = Engine.toggleFlag(s, 2);
    assertEq(Engine.lineTargets(s, 'row', 0), [1, 3]);
    assertEq(Engine.lineTargets(s, 'col', 0), [4, 8]);
    var r = Engine.digMany(s, Engine.lineTargets(s, 'row', 0));
    assert(Engine.lineDone(r.state, 'row', 0));
    assert(!Engine.lineDone(r.state, 'row', 2));
  });

  test('a line only counts as done from what the player can see', function () {
    var s = Engine.fromRows(['*o', 'oo']);
    assertEq(Engine.lineDone(s, 'row', 0), false, 'an unflagged worm gives nothing away');
    assertEq(Engine.lineDone(Engine.toggleFlag(s, 0), 'row', 0), true);
  });

  test('winning flags every worm', function () {
    var s = Engine.fromRows(['*o', 'oo']);
    var r = Engine.dig(Engine.fromRows(['*.', 'oo']), 1);
    assertEq(r.status, 'won');
    assertEq(r.state.flag[0], 1);
    assertEq(Engine.isWon(s), true);
  });

  test('playing by the solver wins without a slip', function () {
    for (var seed = 1; seed <= 25; seed++) {
      var s = Engine.newPuzzle(seed);
      var res = Engine.solve(s.rows, s.cols, s.worm, s.open);
      var safe = [];
      res.known.forEach(function (k, i) { if (k === 1 && !s.open[i]) safe.push(i); });
      var r = Engine.digMany(s, safe);
      assertEq(r.slips, []);
      assertEq(r.status, 'won', 'seed ' + seed);
    }
  });

  test('daily puzzles: numbered from 28 November 2026, the same everywhere', function () {
    assertEq(Engine.dayNumber(new Date(2026, 10, 28)), 1);
    assertEq(Engine.dayNumber(new Date(2026, 11, 1, 23, 30)), 4);
    assertEq(Engine.dateKey(new Date(2027, 0, 5)), '2027-01-05');
    var a = Engine.daily(new Date(2026, 11, 3, 8), 8), b = Engine.daily(new Date(2026, 11, 3, 22), 8);
    assertEq(a, b);
    assertEq(a.day, 6);
    assertEq(a.picture, 5);
    assert(!eq(Engine.daily(new Date(2026, 11, 4), 8).worm, a.worm));
  });

  test('streaks', function () {
    assertEq(Engine.nextStreak(0, 0, 5, true), 1);
    assertEq(Engine.nextStreak(4, 3, 5, true), 4);
    assertEq(Engine.nextStreak(3, 3, 5, true), 1);
    assertEq(Engine.nextStreak(5, 4, 5, true), 4);
    assertEq(Engine.nextStreak(4, 3, 5, false), 0);
  });

  test('isValid rejects broken saves', function () {
    var s = Engine.newPuzzle(3);
    assert(Engine.isValid(s));
    assert(!Engine.isValid(null));
    var bad = Engine.clone(s); bad.worm.pop();
    assert(!Engine.isValid(bad));
    bad = Engine.clone(s); bad.status = 'paused';
    assert(!Engine.isValid(bad));
  });

  test('pictures are 10x10 with every colour defined', function () {
    assert(Pictures.list.length >= 8);
    Pictures.list.forEach(function (p) {
      assertEq(p.rows.length, 10, p.name + ' rows');
      p.rows.forEach(function (row, r) {
        assertEq(row.length, 10, p.name + ' row ' + r);
        for (var c = 0; c < row.length; c++) if (row[c] !== '.') assert(p.colors[row[c]], p.name + ' has no colour for ' + row[c]);
      });
      assert(Pictures.colorAt(p, 10, 0) === null || typeof Pictures.colorAt(p, 10, 0) === 'string');
    });
  });

  // --- report ---
  var failed = results.filter(function (r) { return !r.ok; });
  if (node) {
    results.forEach(function (r) { console.log((r.ok ? '  ok  ' : 'FAIL  ') + r.name + (r.ok ? '' : '\n      ' + r.error)); });
    console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
    if (failed.length) process.exit(1);
  } else {
    window.testResults = results;
    var out = document.getElementById('results');
    if (out) {
      out.textContent = results.map(function (r) { return (r.ok ? '  ok  ' : 'FAIL  ') + r.name + (r.ok ? '' : '\n      ' + r.error); }).join('\n') +
        '\n\n' + (results.length - failed.length) + '/' + results.length + ' passed';
      document.title = (failed.length ? 'FAIL ' : 'ok ') + document.title;
    }
  }
})();
