/*
 * Orchard Logic — the hidden pictures, one per puzzle.
 *
 * Each is 10x10. "." is the background, which follows the theme; every other
 * letter is a colour from the picture's own palette, fixed in both themes.
 */
(function (root) {
  'use strict';

  var PICTURES = [
    {
      name: 'guava',
      rows: [
        '....gG....',
        '...gG.....',
        '..LLLLLL..',
        '.LppppppL.',
        'LppsppsppL',
        'LpppPPpppL',
        'LpspPPpspL',
        '.LppppppL.',
        '..LLLLLL..',
        '..........'
      ],
      colors: { g: '#3d6b25', G: '#5c8f33', L: '#7fb24a', p: '#ff8f87', P: '#ffc9bd', s: '#fbe9c8' }
    },
    {
      name: 'strawberry',
      rows: [
        '..g.gg.g..',
        '...gggg...',
        '.rrrggrrr.',
        'rrsrrrrsrr',
        'rrrrrsrrrr',
        'rsrrrrrrsr',
        '.rrrsrrrr.',
        '..rrrrsr..',
        '...rrrr...',
        '....rr....'
      ],
      colors: { g: '#4c9a3a', r: '#e4505d', s: '#ffe08a' }
    },
    {
      name: 'pair of cherries',
      rows: [
        '......gg..',
        '.....bg...',
        '....b.b...',
        '...b...b..',
        '..b....b..',
        '.rr...rr..',
        'rhrr.rhrr.',
        'rrrr.rrrr.',
        'rrrr.rrrr.',
        '.rr...rr..'
      ],
      colors: { g: '#4c9a3a', b: '#8a5a1c', r: '#c62f45', h: '#ff9aa8' }
    },
    {
      name: 'pear',
      rows: [
        '.....b....',
        '.....bgg..',
        '....yy....',
        '...yyyy...',
        '...yyyy...',
        '..yyyyyy..',
        '.yyhyyyyy.',
        '.yhyyyyYy.',
        '.yyyyyyYy.',
        '..yyyyYy..'
      ],
      colors: { b: '#8a5a1c', g: '#4c9a3a', y: '#c9d94a', Y: '#9fb53a', h: '#eef5a0' }
    },
    {
      name: 'lemon',
      rows: [
        '......gg..',
        '....lgg...',
        '..llllll..',
        '.lhhlllll.',
        'llhllllllL',
        'lllllllllL',
        '.lllllllL.',
        '..llllLL..',
        '....ll....',
        '..........'
      ],
      colors: { g: '#4c9a3a', l: '#f5d742', L: '#d9b02a', h: '#fff3a8' }
    },
    {
      name: 'watermelon slice',
      rows: [
        '..........',
        '..........',
        'rrrrrrrrrr',
        'wrrkrrkrrw',
        'GwrrrrrrwG',
        '.GwrkkrwG.',
        '..GwrrwG..',
        '...GwwG...',
        '....GG....',
        '..........'
      ],
      colors: { r: '#f0606e', k: '#2f2b27', w: '#cfe8a8', G: '#3f8a3a' }
    },
    {
      name: 'bunch of grapes',
      rows: [
        '.....b....',
        '....gbgg..',
        '.pphpphpp.',
        '.pppppppp.',
        '..phpphp..',
        '..pppppp..',
        '...phpp...',
        '...pppp...',
        '....pp....',
        '..........'
      ],
      colors: { b: '#8a5a1c', g: '#4c9a3a', p: '#8a4fbf', h: '#c9a2ef' }
    },
    {
      name: 'apple',
      rows: [
        '.....b....',
        '....bgg...',
        '..aa.aaa..',
        '.aaaaaaaa.',
        'ahhaaaaaaa',
        'ahaaaaaaaa',
        'aaaaaaaaaa',
        '.aaaaaaaa.',
        '.aaaaaaaa.',
        '..aa..aa..'
      ],
      colors: { b: '#8a5a1c', g: '#4c9a3a', a: '#d9393f', h: '#ff8a8a' }
    }
  ];

  /** The colour of square i in a picture, or null for the background. */
  function colorAt(picture, cols, i) {
    var ch = picture.rows[Math.floor(i / cols)][i % cols];
    return ch === '.' ? null : picture.colors[ch];
  }

  var api = { list: PICTURES, colorAt: colorAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pictures = api;
})(typeof window !== 'undefined' ? window : this);
