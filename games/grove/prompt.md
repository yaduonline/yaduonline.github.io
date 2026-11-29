# Guava Grove — game prompt

A block puzzle where matching pieces merge into something better. It mixes the
placement of Block Blast, the merge-three of Triple Town and the climb of 2048.

## Rules
- A square **9×9** board, empty at the start.
- You hold **three pieces** at a time: small shapes of one to four cells. Drag any of them anywhere it fits. Pieces don't rotate.
- Every cell of a piece holds a stage of the grove. There are eight:
  **seed → sprout → blossom → guava → basket → crate → cart → orchard**.
  Pieces bring seeds, sprouts and the odd blossom. A piece never holds three of the same stage, so a merge always needs the board.
- **Merge:** after a placement, any group of **three or more** matching stages joined side by side (not diagonally) that includes a cell you just placed merges into **one** cell of the next stage, on the placed cell. The rest of the group empties.
  If one piece touches several groups, they merge one after another, in the piece's cell order.
- **Chain:** if the new cell now makes a group of three with its own stage, it merges again on the same spot, and so on up the ladder. Orchards are the top and don't merge.
- **Bee:** about one piece in twenty-five is a single bee. It becomes whatever stage makes the best merge where you drop it (the highest one that completes a group), or a seed if none would.
- **Harvest:** after merging, any full **row or column** is harvested and empties, whatever it holds. Rows and columns go together, and a shared cell counts once. Merges happen first, so a merge that opens a gap saves the line.
- When all three pieces are placed, three new ones are dealt. A deal always includes a piece that fits, if any piece could.
- The game ends when none of the pieces in hand fits anywhere.

## Scoring
Each stage is worth three times the one before: seed 1, sprout 3, blossom 9, guava 27, basket 81, crate 243, cart 729, orchard 2,187.
- **1 point per cell** placed.
- **Merge:** the new cell's worth × (group size − 2), times the chain step. Three seeds make a sprout: +3. Four seeds: +6. The second link of a chain doubles, the third triples.
- **Harvest:** the worth of everything in the harvested lines × the number of lines. A row of seeds is barely worth it; a row with an orchard in it is worth 2,187 or more.

The tension is the point: merging keeps the board open and builds worth, and harvesting cashes it in but takes everything in the line with it.

## Features
- A **How to play** page (the ? button, `?` or `H`, or a link to `#rules`) explains the stages, merging, chains, bees, harvests and points with drawn examples. It opens once on a player's first launch.
- One step of **Undo** (button, `U`, or ⌘/Ctrl+Z), also offered on the game-over card.
- **New game** asks for a second tap if there is progress to lose.
- Score, persistent **Best**, and a **ladder** of the eight stages under the score: the ones reached this game are lit, and the best stage ever is marked.
- The game and its undo step are saved after every move and restored on launch.

## Feel
- The dragged piece floats above your finger. The board shows a ghost of the drop, pulses the cells that would merge and lights up lines that would be harvested.
- Merges: the group slides into the placed cell, which pops up as the next stage. Each link of a chain pops bigger.
- The first time a game reaches a stage from guava up: "First guava!" in big lettering. A new best stage ever gets confetti.
- Harvests: a beam down each line, the cells burst, and the score floats up. Two lines: "Double harvest!" Three or more: a quake and fireworks.
- Haptics in the apps for pick-up, placement, merges, harvests, records and game over. Respects `prefers-reduced-motion`.

## Controls
- Touch or mouse: drag from the tray.
- Keyboard: 1–3 picks a piece, arrows move it, Enter places it, Esc puts it back, U undoes, N starts a new game (twice to confirm), ? opens How to play.

## Visual design
- Page and board follow light and dark mode in the site's three-state token shape (`:root`, the dark media query, `[data-theme="dark"]`).
- Stage colours are the game and stay fixed in both themes, muted and warm like Guava Merge: cream seed, sage sprout, blush blossom, green guava, honey basket, strawberry crate, plum cart, deep sage orchard with a gold tree.
- Each stage has a simple drawn glyph (SVG, no images), so stages read by shape as well as colour.
- Accent / primary button: `#3f5b56`, `#6f948d` in dark mode.

## Structure
- `web/engine.js`: pure rules with a seeded random number generator in the state, so a saved game resumes exactly. No DOM.
- `web/game.js`: drawing, drag and drop, effects, storage, native bridge.
- `tests/engine.test.js`: runs in Node and in the browser.
- `?demo=true` opens a board one move from a chain merge and a harvest; `?seed=N` fixes the deals.
