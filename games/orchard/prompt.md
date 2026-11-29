# Orchard Logic — game prompt

A logic puzzle: Minesweeper's neighbour numbers, Picross's line counts and
Wordle's one puzzle a day. Worms hide in the orchard; dig every safe square
and a fruit picture appears.

## Rules
- A **10×10** grid of covered squares. Some hide worms: 22 in the daily puzzle; 16, 22 or 28 in practice.
- **Line counts:** each row and column shows how many worms it holds.
- **Square numbers:** a dug square shows how many of its eight neighbours hide a worm. A square with none opens its neighbours too.
- The puzzle starts with a small clearing already dug.
- Digging a worm costs one of **three apples**; the worm stays shown and flagged. With no apples left, the puzzle is lost and can be tried again.
- Dig every square without a worm to win. Each dug square is tinted with its pixel of the hidden picture; at the end the whole picture fills in.
- **Never a guess:** every puzzle is checked by a solver that uses only the counts and numbers (single-clue rules plus subset and overlap rules between pairs of clues). If the solver would get stuck, the generator opens one more square at the start. Of several worm layouts, the one needing the fewest extra squares is kept.

## Controls
- Tap a square to dig it, hold to flag it. A **Dig / Flag** switch swaps the two.
- Tap a number whose flags around it match: its other neighbours are dug.
- Tap a line count whose flags match (it turns dark): the rest of the line is dug.
- Mouse: right-click flags. Keyboard: arrows move, Space or Enter digs (or opens around a number), F flags, M switches Dig and Flag, ? opens How to play.

## Daily and practice
- **Daily:** one puzzle a day, numbered from #1 on 28 November 2026, made from the date so it's the same everywhere with no server. A new fruit each day.
- Only a day's first finish counts. Solving on consecutive days builds a **streak**.
- **Share** (system share sheet, or copied) sends only the number, the apples kept and the streak — never the picture:
  `Orchard Logic #1` / `🍎🍎🪱 solved` / `🔥 3-day streak`.
- **Practice:** endless puzzles at Easy, Medium and Hard.
- Both puzzles save after every move.

## Feel
- Holding a square fills a ring, then flags it.
- Digging pops squares open; a worm wobbles and an apple drops.
- Line counts dim when every square in the line is dug or flagged, darken when their flags match, and turn red when there are too many flags. Nothing about them gives away unflagged worms.
- On a win the picture sweeps in diagonally, then a card names the fruit.
- Haptics in the apps for digs, flags, worms and the finish. Respects `prefers-reduced-motion`.
- A **How to play** page (? button, `?`, or `#rules`) opens once on first launch.

## Visual design
- Page, covered squares and numbers follow light and dark mode in the site's three-state token shape (`:root`, the dark media query, `[data-theme="dark"]`).
- Picture colours are fixed in both themes; the picture background follows the theme.
- Accent / primary button: `#3f5b56`, `#6f948d` in dark mode.

## Structure
- `web/engine.js`: rules, generator and solver, with a seeded random number generator. No DOM.
- `web/pictures.js`: the 10×10 pictures.
- `web/game.js`: drawing, input, daily and streak, storage, sharing, native bridge.
- `tests/engine.test.js`: runs in Node and in the browser.
- `?seed=N` fixes a practice puzzle; `?date=YYYY-MM-DD` shows another day's daily.
