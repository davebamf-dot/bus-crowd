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

## How it plays

- **Car park (bottom):** buses face any of 8 directions and drive straight out the way their arrow points, round the ring road and into one of 4 boarding bays. Extra Bay can add up to 2 more.
- **Crowd (top):** a line of passengers walks round and round a loop. Anyone on the loop whose colour matches a bus in a bay hops on, so nobody gets stuck behind one person. Everyone else waits in the middle and steps onto the loop as space frees up.
- **Jam:** all bays are full and nobody walking the loop matches any of those buses.
- **Seats:** 12, 18 or 30 per bus, so there are lots of passengers.

## How the main pieces work

- **Geometry:** buses are rectangles at 45 degree steps. Who blocks whom is worked out once per level (a bus can leave when the strip it sweeps through touches no bus still there), so the solver stays fast.
- **Solver:** memoised depth-first search over (buses gone, passengers boarded per colour, bay contents). Every level, hand-made or generated, is solved before it is used.
- **Generator:** seeded by level number, so a level is always the same. Buses are placed in reverse exit order, so the car park can always be emptied. The passenger order comes from a sliding window over that exit order, and the loop length sets how far ahead players can reach.
- **Checks on every level:** passenger counts equal seats per colour; solvable without boosters; every sequence of the first 3 moves still leaves it solvable.
- **Difficulty labels are measured:** the fewest bays the solver needs, plus how often 40 simulated casual players jam. Every 10th level aims for Hard and every 25th for Super Hard; if the generator can't hit that, the badge shows what the level actually measured.
- **Background building:** big levels are built on a background thread (made from the page's own code, no network), and the next level is prepared while you play.
- **Stars:** the fewest possible moves equals the number of buses, so 3 stars means no wasted taps.
