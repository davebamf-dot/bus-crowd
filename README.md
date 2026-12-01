# Bus Crowd

An offline colour-matching traffic puzzle. No adverts, purchases, analytics, tracking, network calls or sign-in. Progress is kept in the browser's local storage only.

**To play:** open `index.html` in any modern browser on a phone or desktop. It is one self-contained file, so you can copy it anywhere.

## Files

| Path | What it is |
|---|---|
| `index.html` | The built game (generated, do not edit by hand) |
| `src/core.js` | Rules, solver, level generator and the 10 hand-made levels. No DOM, runs in Node too |
| `src/game.js` | Rendering, input, animation, audio, boosters, screens, saving |
| `src/style.css`, `src/shell.html` | Styles and page shell |
| `build.py` | Inlines `src/` into `index.html` |
| `test/core.test.js` | Checks hand-made levels and generated levels (`node test/core.test.js 11 200`) |
| `test/ui.test.js` | Plays levels in headless Chromium with Playwright, checks for errors and network requests |

Rebuild after any change: `python3 build.py`

## How the main pieces work

- **Solver:** memoised depth-first search over (buses gone, queue position, bay contents), trying buses whose colour is needed soonest first. Every level, hand-made or generated, is solved before it is used.
- **Generator:** seeded by level number, so a level is always the same. Buses are placed in reverse exit order, so the car park can always be emptied. Colours are assigned along that exit order and the passenger queue is drawn from a sliding window of buses, whose width sets how many bays the player must juggle.
- **Checks on every level:** passenger counts equal seats per colour; solvable without boosters; every sequence of the first 3 moves still leaves it solvable.
- **Difficulty labels:** measured, not assumed. The solver finds the fewest bays that still allow a win, and 40 simulated casual playthroughs give a jam rate. Hard = needs all but one bay and jams at least 30% of casual runs; Super Hard = needs every bay and jams at least 50%. Every 10th level targets Hard and every 25th Super Hard; if the generator can't hit the target, the badge shows what the level actually measured.
- **Stars:** the fewest possible moves equals the number of buses, so 3 stars means no wasted taps (bumps count), 2 stars allows a few.
