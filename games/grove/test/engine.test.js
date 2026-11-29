/*
 * Engine tests. Run either way, against the same engine the game ships:
 *   node test/engine.test.js
 *   open test.html in a browser
 */
(function () {
  'use strict';

  var Engine = typeof require !== 'undefined' ? require('../engine.js') : window.Engine;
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

  var E = '.........';
  /** A 9x9 board from its first few rows; the rest are empty. */
  function rows() {
    var out = Array.prototype.slice.call(arguments);
    while (out.length < 9) out.push(E);
    return out;
  }
  function dot(t) { return { shape: 'dot', tiers: [t] }; }

  test('new game: empty 9x9 board, three pieces, nothing scored', function () {
    var s = Engine.newGame(7);
    assertEq(s.size, 9);
    assertEq(s.board.length, 81);
    assert(s.board.every(function (t) { return t === 0; }), 'board not empty');
    assertEq(s.tray.length, 3);
    assert(s.tray.every(Boolean), 'tray has a gap');
    assertEq([s.score, s.top, s.over], [0, 0, false]);
    assert(Engine.isValid(s), 'invalid');
  });

  test('the same seed deals the same game', function () {
    assertEq(Engine.newGame(12345), Engine.newGame(12345));
    assert(!eq(Engine.newGame(1).tray, Engine.newGame(2).tray), 'different seeds dealt the same hand');
  });

  test('dealt pieces hold seeds to blossoms, never three of one stage, and bees are single cells', function () {
    var bees = 0, blossoms = 0;
    for (var seed = 1; seed <= 400; seed++) {
      Engine.newGame(seed).tray.forEach(function (p) {
        if (p.bee) { bees++; assertEq([p.cells.length, p.tiers], [1, [0]], 'bee'); return; }
        var count = {};
        p.tiers.forEach(function (t) {
          assert(t >= 1 && t <= 3, 'stage ' + t + ' dealt');
          if (t === 3) blossoms++;
          count[t] = (count[t] || 0) + 1;
          assert(count[t] < 3, 'three of one stage in ' + p.shape + ' ' + JSON.stringify(p.tiers));
        });
      });
    }
    assert(bees > 10 && bees < 120, bees + ' bees in 1200 pieces');
    assert(blossoms > 0, 'no blossoms dealt');
  });

  test('every shape is connected and starts at row 0, column 0', function () {
    Engine.SHAPES.forEach(function (sh) {
      var minR = Math.min.apply(null, sh.cells.map(function (c) { return c[0]; }));
      var minC = Math.min.apply(null, sh.cells.map(function (c) { return c[1]; }));
      assertEq([minR, minC], [0, 0], sh.name);
      var key = function (c) { return c[0] + ',' + c[1]; };
      var has = {}, seen = {}, stack = [sh.cells[0]];
      sh.cells.forEach(function (c) { has[key(c)] = true; });
      while (stack.length) {
        var c = stack.pop();
        if (seen[key(c)]) continue;
        seen[key(c)] = true;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var nb = [c[0] + d[0], c[1] + d[1]];
          if (has[key(nb)] && !seen[key(nb)]) stack.push(nb);
        });
      }
      assertEq(Object.keys(seen).length, sh.cells.length, sh.name + ' is not connected');
    });
  });

  test('a piece cannot overlap a cell or leave the board', function () {
    var s = Engine.fromRows(rows('1........'), ['o2']);
    var p = s.tray[0];
    assert(!Engine.canPlace(s, p, 0, 0), 'overlapped');
    assert(Engine.canPlace(s, p, 0, 1), 'should fit beside');
    assert(!Engine.canPlace(s, p, 8, 0), 'off the bottom');
    assert(!Engine.canPlace(s, p, 0, 8), 'off the right');
    assert(!Engine.canPlace(s, p, -1, 0), 'off the top');
    assertEq(Engine.place(s, 0, 0, 0).ok, false);
  });

  test('placing scores one point per cell, empties the slot and leaves the input alone', function () {
    var s = Engine.fromRows(rows(), [{ shape: 'o2', tiers: [1, 2, 2, 1] }, 'dot', 'dot']);
    var r = Engine.place(s, 0, 4, 4);
    assert(r.ok);
    assertEq(r.placed, [40, 41, 49, 50]);
    assertEq(r.gained, 4);
    assertEq(r.state.tray[0], null);
    assertEq(r.state.board[41], 2);
    assertEq(s.score, 0, 'input state changed');
    assertEq(s.board[40], 0, 'input board changed');
  });

  test('three seeds side by side merge into a sprout on the placed cell', function () {
    var s = Engine.fromRows(rows('11.......'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(Engine.toRows(r.state)[0], '..2......');
    assertEq(r.merges, [{ at: 2, tier: 1, into: 2, from: [0, 1, 2], chain: 1, points: 3 }]);
    assertEq(r.gained, 1 + 3);
    assertEq([r.state.merges, r.state.top, r.newTop], [1, 2, 2]);
  });

  test('diagonal cells do not join a group', function () {
    var s = Engine.fromRows(rows('1........', '.1.......'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 2, 2);
    assertEq(r.merges, []);
    assertEq(r.state.board.filter(Boolean).length, 3);
  });

  test('a bigger group pays more but still makes one cell', function () {
    var s = Engine.fromRows(rows('11.......', '..1......'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(Engine.toRows(r.state).slice(0, 2), ['..2......', E]);
    assertEq(r.merges[0].from, [0, 1, 2, 11]);
    assertEq(r.points.merge, 6, 'four seeds: 3 x 2');
  });

  test('a new cell that completes a group of its own stage chains, and the chain step multiplies', function () {
    var s = Engine.fromRows(rows('11.22....'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(Engine.toRows(r.state)[0], '..3......');
    assertEq(r.merges.map(function (m) { return [m.tier, m.into, m.chain, m.points]; }), [[1, 2, 1, 3], [2, 3, 2, 18]]);
    assertEq(r.points.merge, 21);
  });

  test('a long chain climbs several stages on one spot', function () {
    // Each stage's pair waits beside the drop cell (2,3).
    var s = Engine.fromRows(rows(
      E,
      '...22....',
      '..1.33...',
      '..1......'
    ), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 2, 3);
    assertEq(r.merges.map(function (m) { return [m.into, m.chain]; }), [[2, 1], [3, 2], [4, 3]]);
    assertEq(Engine.toRows(r.state).slice(0, 4), [E, E, '...4.....', E]);
    assertEq(r.points.merge, 3 * 1 + 9 * 2 + 27 * 3);
    assertEq(r.newTop, 4);
  });

  test('one piece can set off two separate merges, in its cell order', function () {
    var s = Engine.fromRows(rows('11.......', '...33....'), [{ shape: 'i2h', tiers: [1, 3] }, 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(r.merges.map(function (m) { return [m.at, m.into, m.chain]; }), [[2, 2, 1], [3, 4, 1]]);
    assertEq(Engine.toRows(r.state).slice(0, 2), ['..24.....', E]);
  });

  test('orchards are the top and do not merge', function () {
    var s = Engine.fromRows(rows('88.......'), [dot(8), 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(r.merges, []);
    assertEq(Engine.toRows(r.state)[0], '888......');
  });

  test('a bee becomes the highest stage that completes a merge', function () {
    var s = Engine.fromRows(rows('11.33....'), [{ bee: true }, 'dot']);
    var r = Engine.place(s, 0, 0, 2);
    assertEq(r.bee, 3);
    assertEq(r.placedTiers, [3]);
    assertEq(Engine.toRows(r.state)[0], '114......');
  });

  test('a bee with nothing to complete becomes a seed', function () {
    var s = Engine.fromRows(rows('2.3......'), [{ bee: true }, 'dot']);
    var r = Engine.place(s, 0, 4, 4);
    assertEq(r.bee, 1);
    assertEq(r.state.board[40], 1);
  });

  test('a full row is harvested for the worth of what it holds', function () {
    var s = Engine.fromRows(rows('12121212.', '.........'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 0, 8);
    assertEq(r.merges, []);
    assertEq([r.rows, r.cols, r.lineCount], [[0], [], 1]);
    assertEq(r.harvested.length, 9);
    assertEq(r.points.harvest, 5 * 1 + 4 * 3);
    assertEq(r.gained, 1 + 17);
    assertEq(Engine.toRows(r.state)[0], E);
    assertEq(r.state.harvests, 1);
  });

  test('merges happen before harvests, so a merge that opens a gap saves the line', function () {
    var s = Engine.fromRows(rows('23232311.'), [dot(1), 'dot']);
    var r = Engine.place(s, 0, 0, 8);
    assertEq(r.merges.length, 1);
    assertEq(r.lineCount, 0);
    assertEq(Engine.toRows(r.state)[0], '232323..2');
  });

  test('a row and a column through the same cell harvest together, worth times two', function () {
    var b = ['21212121.'];
    for (var i = 1; i < 9; i++) b.push('........' + (i % 2 ? '2' : '1'));
    var s = Engine.fromRows(b, [dot(3), 'dot']);
    var r = Engine.place(s, 0, 0, 8);
    assertEq(r.lineCount, 2);
    assertEq(r.harvested.length, 17, 'the shared cell counts once');
    assertEq(r.points.harvest, (16 + 9 + 16) * 2);
    assert(r.state.board.every(function (t) { return !t; }), 'board should be empty');
  });

  test('a harvest takes high stages with it, for their full worth', function () {
    var s = Engine.fromRows(rows('8123123..'), [{ shape: 'i2h', tiers: [2, 1] }, 'dot']);
    var r = Engine.place(s, 0, 0, 7);
    assertEq(r.lineCount, 1);
    assertEq(r.points.harvest, 2187 + 1 + 3 + 9 + 1 + 3 + 9 + 3 + 1);
  });

  test('placing the last piece deals three new ones', function () {
    var s = Engine.fromRows(rows(), [null, null, 'dot']);
    var r = Engine.place(s, 2, 0, 0);
    assert(r.dealt, 'not dealt');
    assert(r.state.tray.every(Boolean), 'tray not full');
  });

  test('the game is over when nothing in hand fits', function () {
    // A checkerboard of sprouts: single holes only, and no two sprouts touch.
    var b = [];
    for (var r = 0; r < 9; r++) {
      var row = '';
      for (var c = 0; c < 9; c++) row += (r + c) % 2 ? '2' : '.';
      b.push(row);
    }
    var s = Engine.fromRows(b, ['o2', dot(1), 'i2h']);
    var res = Engine.place(s, 1, 0, 0);
    assert(res.ok);
    assert(res.over, 'should be over: only a 2x2 and a domino are left');
    assertEq(Engine.place(res.state, 0, 0, 2).ok, false, 'placing after game over');
  });

  test('a deal always includes a piece that fits when one could', function () {
    var b = [];
    for (var i = 0; i < 9; i++) b.push(i === 4 ? '1212.2121' : (i % 2 ? '121212121' : '212121212'));
    var s = Engine.fromRows(b, [null, null, null]);
    for (var seed = 1; seed <= 60; seed++) {
      s.seed = seed;
      var d = Engine.deal(s);
      assert(Engine.anyFits(d), 'seed ' + seed + ' dealt a dead hand');
    }
  });

  test('preview shows the cells that would merge and the lines that would be harvested', function () {
    var s = Engine.fromRows(rows('11.......', E, '12121212.'), [dot(1), dot(1)]);
    var p = Engine.preview(s, s.tray[0], 0, 2);
    assertEq([p.merging, p.merges, p.rows, p.top], [[0, 1], 1, [], 2]);
    var h = Engine.preview(s, s.tray[1], 2, 8);
    assertEq([h.merging, h.rows], [[], [2]]);
    assertEq(Engine.preview(s, s.tray[0], 0, 1), null, 'overlap is not a preview');
    assertEq(s.board[2], 0, 'preview changed the board');
  });

  test('saved games are checked before they are trusted', function () {
    assert(Engine.isValid(Engine.newGame(5)));
    assert(!Engine.isValid(null));
    var bad = Engine.newGame(5); bad.board[3] = 9;
    assert(!Engine.isValid(bad), 'stage 9 accepted');
    var bad2 = Engine.newGame(5); bad2.tray[0].tiers = [];
    assert(!Engine.isValid(bad2), 'piece without stages accepted');
  });

  test('random play keeps the state valid, the score rising and the top stage honest', function () {
    var s = Engine.newGame(2024);
    var seed = 99;
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    var moves = 0;
    while (!s.over && moves < 500) {
      var options = [];
      s.tray.forEach(function (p, slot) {
        if (p) Engine.positions(s, p).forEach(function (pos) { options.push([slot, pos[0], pos[1]]); });
      });
      assert(options.length > 0, 'not over but no move');
      var o = options[Math.floor(rnd() * options.length)];
      var r = Engine.place(s, o[0], o[1], o[2]);
      assert(r.ok, 'listed move refused');
      assert(Engine.isValid(r.state), 'invalid after move ' + moves);
      assert(r.state.score > s.score, 'score did not rise');
      assert(r.state.top >= Math.max.apply(null, r.state.board), 'top below a stage on the board');
      s = r.state;
      moves++;
    }
    assert(s.over || moves === 500);
  });

  var failed = results.filter(function (r) { return !r.ok; });
  if (typeof require !== 'undefined') {
    results.forEach(function (r) { console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.ok ? '' : '\n  ' + r.error)); });
    console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
    if (failed.length) process.exit(1);
  } else {
    var out = document.getElementById('results');
    out.textContent = results.map(function (r) { return (r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.ok ? '' : '\n  ' + r.error); }).join('\n') +
      '\n\n' + (results.length - failed.length) + '/' + results.length + ' passed';
    document.title = (failed.length ? 'FAIL' : 'PASS') + ' — engine tests';
  }
})();
