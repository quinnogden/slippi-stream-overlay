# tests/

```bash
node tests/run.js                 # everything, in parallel (~10s)
node tests/run.js dock crew       # only the files whose name contains "dock" or "crew"
node tests/side-panel.test.js     # one file, with full output
```

**No framework, no dependencies, nothing to configure.** Each `*.test.js` is a plain Node script that prints a summary and exits non-zero on failure. `run.js` runs them in parallel and only shows output from the ones that fail.

> [!IMPORTANT]
> **This is not a general test suite, and it isn't trying to become one.**
>
> Almost everything in this repo is checked by hand against a live bracket (see [docs/TESTING.md](../docs/TESTING.md)). What belongs here is the narrow set of failures that are **invisible until they're on stream**: a browser source that renders but behaves wrong, a layout that silently stops updating, a rotation that flashes, a point credited to the wrong player. They're worth automating because the manual way to catch them is "run a tournament".

## Contents

- [What's here](#whats-here)
- [Adding a test](#adding-a-test)
- [Writing an overlay test](#writing-an-overlay-test)
- [The start.gg captures](#the-startgg-captures)

---

## What's here

One line per file. **The file's own header comment says exactly what it pins and why** — read it before changing a rule it covers.

### 🖥️ Overlays

| File | Guards |
|---|---|
| `side-panel.test.js` | The side panel's rotation doesn't flash, its stats and win projection follow the players through Switch Sides, a crew battle shows its rosters, it closes over the camera's place when there is none, and the Last Game card takes its next look each time it comes on (never under the popup); a card that can't be populated (nothing to draw, a draw that throws, odd data) never comes on, and the rest rotate on. |
| `bracket-overlay.test.js` | The bracket overlay's layout, pages, Board camera, tour, Up Next and live feed, on every capture. |
| `overlay-patch.test.js` | Every browser source's copy of the state stays equal to the app's, and each tells the app which page it is. |
| `overlay-motion.test.js` | Show/hide and swap animations end on the right content; the score reel turns the right way. |
| `overlays-static.test.js` | Every URL an overlay page loads resolves, and every character and costume has an icon (and a baked Bair sticker). |
| `bair.test.js` | The Bair pages' sticker stack is what each side played (newest on top, three at most, never sliding), a tape prints the same on every source and keeps its tilt through a corrected name, the OBS script crops each source to its hole's shape, the player TV's readouts light each score, and the stats popup can't empty the Bair screen card. |
| `set-stats.test.js` | The stats popup's numbers follow the players through Switch Sides; it comes up after a game, never into the next one; every layout draws in every style without letting a name inject markup; a hide ends in a source that isn't painting; the players bar's logo makes way for it; a layout with its own window box goes up in it; the pack picked draws the portraits; a broken read costs its game, and a view that can't be built shows nothing and takes the popup down; doubles is never read or shown, a four-player game on a singles set included; the art packs download in one click and a failed update keeps the old pack. |

### 🎛️ Dock and hotkeys

| File | Guards |
|---|---|
| `dock.test.js` | The dock, run against a real app: the pages, editing them and the clash of two saves, the Scoreboard, What's this?, Follow, search bars, folding, input that survives pushes, autocomplete, Up next following the app's reads, a crew battle, Stream sets, and hands-off's questions over the real engine. |
| `dock-static.test.js` | The dock's wiring: every id, route and file it uses exists; a phone gets each file whole, squeezed. |
| `hotkey.test.js` | Global hotkeys match exactly, fire once, and never crash the app. |
| `stream-deck.test.js` | The Stream Deck follows the scene: the app sends the program scene (and the Break scene) to the dock once per change, each scene or Bair channel picks the right profile and page, and every Dock key and laid-out key names a real command with the right confirm, gating and offline look; the Wiis' keys send the right one, and ask before a closed mirror goes on stream. |

### 🏁 Scoring, ports and players

| File | Guards |
|---|---|
| `port-map.test.js` | The point goes to the right side, however the ports were matched or corrected; a game and its .slp go on the set up when it ends, even one whose load from start.gg was still in flight. |
| `game-winner.test.js` | The right port wins each game, including rage quits in doubles; a game file deleted mid-game doesn't stop the next one being scored; a game that's on when the app starts is scored, once. |
| `scoreboard-store.test.js` | Reports name the real winner after any Switch Sides; the scoreboard survives a restart; a listener that throws can't stop a game being recorded or heard; auto-report reports a set once, only when a Slippi game wins it by its best-of (Flex at 2–1 goes on, a ± never does), after a countdown that a changed result or Cancel calls off and a new set id starts again, never from an Undo, and game 1 starts it. |
| `crew.test.js` | A crew battle's stocks move right at game end, and it stays out of the normal flow. |
| `set-text.test.js` | Flex / Bo5 and the dock's rules for it (singles and doubles each their own, an old flat save as singles), when a set is won by its format (Flex at 2–0 or 3), [L] marks and the set picker's order. |
| `mains-learning.test.js` | What players played is learned into the DB, and only when it should be (a doubles team only once it's clear which partner is which); Fill in characters never changes a player who has one, nor uses a tag two people share. |
| `setups.test.js` | More than one Wii at once: games ending together each go on their own set and report their own winner; the overlays (on air) and the dock (open tab) never hold halves of two; the tournament, casters and rules are shared; a Wii in the background has no stats looked up, replays read or combos found until it's on stream; a Wii taken off, put back or restarted keeps its set and leaves the others alone; Main alone keeps its files. Hands-off on every Wii: no set or player on two of them, stations and the time between games, missed files, the Launcher's folders and nicknames never shared. In the real dock: a press meant for another tab is refused, and an answer goes to the Wii that asked. |
| `on-air.test.js` | Putting a Wii on stream, against a stand-in OBS (`helpers/fake-obs.js`): the picture, sound, clip feed and overlays change together or not at all, whatever OBS refuses or however slow it is; `side` never takes `side2`'s mirror; a closed mirror asks first, and our own player has none to close; several at once each keep their own place, names and score (`/o/multi` too), and only the big one is heard; a side with no camera loses all of it, once the panel has closed over it, and any other press brings it back; what changes by itself (the player camera between games, Auto overlay) goes by a picture that's really gone, or our own player's as it ends, never over black, leaves friendlies and closed mirrors out, never cuts away from a live game, and tries again what OBS refused; the OBS script plans without changing anything and can be run twice. |
| `hands-off.test.js` | Which bracket set the app would say is being played, from characters, costumes, name tags and start.gg's start time: never on a guess between two that fit, never on the app's own stream mark, never one that was over before the games ended; friendlies after a set are told from a grand final reset; watching changes nothing, and can't stop a game being scored. With hands-off on: a set is named on the right ports, reported once and cleared; nothing unsure, changed by hand, maybe short of a game or already on start.gg is ever reported; a friendlies setup's games are never read; a set loaded by hand is left alone; Wrong set takes everything back; a waiting set is never sent twice; two who change ports mid-set keep their own points; a restart loses nothing. In doubles: each condition of the rule that names a set from two pairs of characters, each name on its own port, a final that may be a Bo5 waiting, and a game of the other kind never scored. |
| `player-db.test.js` | `local_players.json` stays byte-identical to TSH's format for unchanged records; several characters per player, counted, pinned and taken back. |

### 🏆 start.gg, events and stats

| File | Guards |
|---|---|
| `event-service.test.js` | Loading events and sets from start.gg, on real captured tournaments; a bracket starting (the blank read, the set on air following its new id); presses shown before start.gg catches up, a report's winner and loser in their next sets at once (the GF reset and a DQ included); a poll asking only what changed, and reading whole what that can't show (renumbered sets, a deleted reset); the bracket card's call order, reports and stream marks. |
| `bracket-model.test.js` | The bracket graph: grand final and reset, byes, DQs, the five views. |
| `bracket-target.test.js` | Singles / Doubles pick the right event, and refuse to guess. |
| `start-set.test.js` | The Start button doesn't spend start.gg's rate limit. The score during a set: each game's goes to start.gg but the one that wins it, a wrong set's comes off again, and a reset never wipes somebody else's result. |
| `startgg-fallback.test.js` | Reads fall back to the keyless endpoint; mutations never do; the bracket's reads never queue behind the stats; a report's answer is a list of sets, and a report that went through is never called a failure. |
| `player-stats.test.js` | Head-to-head rules, checked against hand-verified records; luckystats answers land on the right player; an answer of an unexpected shape never ends the app. |

### ⚙️ App plumbing

| File | Guards |
|---|---|
| `combo-detector.test.js` | The live clipper on games built frame by frame: a varied kill clips at its grade and not above it, a punish with a long free gap is judged on its last string, a kill under 20% never clips, a conversion is judged once. slp_combo_finder's Solid limits and grab chains. The score fails a throw-and-pummel chain, zeroes a punish under three real hits and a three-hit edgeguard, counts a chain grab's regrabs, a jab string and back-to-back shines once, splits at a 1.5 s pause, and judges damage against the victim. The old limits judge after the same clauses, and the toggle swaps the rule set. |
| `control-status-shape.test.js` | The dock's status has the same shape from the first tick, and never rejects; OBS's health: the stream's bitrate and drops, not streaming with a set loaded or a game on, the game's sound silent or muted, an overlay that didn't load. |
| `preflight.test.js` | The pre-event check runs to the end offline, and the repo's own files (theme pack, icons, overlay pages) pass it; a side Wii with no folder, or with another's nickname, is reported. |
| `wii-link.test.js` | Against `app/scripts/fake-wii.js` playing `fixtures/slp/short-game.slp`: three Wiis at once, each one's game written to its own setup's folder byte for byte and scored with the right winner; a drop mid-game, and the app restarted mid-game, each leave one whole replay; the link's own program goes on with no app, and is replaced when it dies or is another build's; a Wii restarted meanwhile or gone for good has its file closed; a busy Wii and a refused one are told apart; frames held up by the network are told from a pause; Disconnect sticks through a restart. |
| `wii-network.test.js` | The Wii's suggested address is free and stays the same on a network visited again, but moves (and says so) when another device takes it. The direct cable's address never changes. No address is picked before that network's own scan finishes. A Wii this PC can't reach, and a Launcher pointed at an old address, are flagged. |
| `replays.test.js` | A stream set's context.json is Replay Reporter's, its history survives captures, and its upload resumes rather than doubles. |

### 🧰 Helpers and fixtures *(not tests)*

| File | What it is |
|---|---|
| `helpers/fake-startgg.js` | Loads captured tournaments from `fixtures/startgg/` (`loadCapture`, `eventFrom`, `rewind`) and stands in for `StartggClient` with captured answers (`fakeStartgg`). |
| `helpers/overlay-sandbox.js` | Runs a real overlay page, or the dock, in a `vm`: its own `index.html` parsed into a small fake DOM, its scripts (overlay-client.js included), connected to a real channel. `fire(el, type)` clicks and types. |
| `helpers/setups-rig.js` | The app with more than one Wii, on a captured bracket, with each Wii's games sent as its own source sends them. |
| `helpers/fake-obs.js` | A stand-in OBS under the real `ObsClient`: scenes, items, inputs, windows and pictures that change as OBS's do, and can be made to refuse, stall or go away. |
| `helpers/make-slp-fixture.js` | Cuts a real replay down to a short fixture with its names blanked. |
| `fixtures/slp/short-game.slp` | What it made: one second of a real game, with its end. |
| `fixtures/luckystats/pair.json` | A real luckystats.gg `/api/stream/players` answer for a pair, scrubbed: tags, user ids and region replaced, numbers kept. Its players are start.gg users 9001 and 9002. |
| `fixtures/startgg/*.json` | Real start.gg tournaments, scrubbed, captured by `app/scripts/capture-startgg.js`. See [The start.gg captures](#the-startgg-captures). |

---

## Adding a test

- **Extend the file that already covers the area** before starting a new one. A new feature in the dock is a `test(…)` in `dock.test.js` using its `rig()`, not a new file.
- **Pin the rule, not the feature.** One assertion that would fail if the rule broke beats a walk through every button. Don't assert on something's absence after removing it — the code is gone, and git remembers.
- **Mutation-check it once**: break the rule in the source, see the test fail, put it back.
- **Keep it fast.** The files run in parallel, so the slowest file is the suite's wall time (`run.js` prints each file's time). Wait on a condition (`dock.test.js`'s `until(cond)`) rather than a fixed `sleep()`, and keep animations at the sandbox's default `timeScale` unless the test is about timing (`overlay-motion.test.js` is, and says why its scale is what it is).
- **Own your state.** Each file makes its own temp dir (`fs.mkdtempSync`) and listens on port 0, so files can run side by side. Never write into `app/data/` or the real `overlays/theme.css`.

---

## Writing an overlay test

The overlays are browser scripts, so `require()` can't reach them. `helpers/overlay-sandbox.js` runs one the way OBS would, fed by the app's own channel:

```js
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { createOverlayChannel } = require("../app/lib/overlay/channel");
const { loadOverlay, fakeIo, texts, sleep } = require("./helpers/overlay-sandbox");

const store = new ScoreboardStore();
store.loadSet(loadPayload(graph, setId));         // a real set-model payload
const { io, nsps } = fakeIo();
const channel = createOverlayChannel({ io, store });
const page = await loadOverlay({ page: "side-panel", nsps, search: "?panel=player-1" });

store.switchSides();                              // drive the app, not the page
channel.emit("player_stats", snapshot);           // events under their original names
await sleep(15);                                  // patches flush on the next tick
texts(page.$("#panel-recent-sets"));              // assert on what the page drew
page.window.SidePanel.rotator;                    // whatever the page exposes on window
```

The dock runs the same way with `htmlFile`, a `resolve` for its `/dock/` scripts and a `fetch` aimed at an in-process app. `dock.test.js` is the worked example; it ends with `process.exit`, since the dock's polls keep Node alive.

### Sandbox gotchas

> [!WARNING]
> Each of these will otherwise cost you about an hour.

1. **The DOM is the page's own markup.** `index.html` is parsed into the fake DOM, so `querySelector` finds what the page really has, and returns `null` for what it doesn't. A `null` is a real bug in the page, not in the sandbox. Selectors are tag, `#id`, `.class`, `[attr]`, `[attr="v"]`, descendant combinators and commas — anything else throws.
2. **Animations finish on a timer:** `timeScale` (default 0.01) × their real length, in browser order. A cancelled one never finishes. `timeScale` speeds up animations only: a page's own `setTimeout` runs in real time at `Overlay.motion.ms()`, which can't see overlay.css's `--motion-tempo` (no cascade) and uses its fallback, 1.5. A page that waits on timers (every Bair page, the bracket's board swap, the stats popup) needs `loadOverlay({ tempo })` to be fast; too low a tempo puts a step inside a test's own `sleep()` and breaks the order it checks. There is no geometry (every element is 200px wide with 100px of content, so nothing is ever fitted), no cascade and no paint.
3. **Events don't bubble.** `fire(el, "click")` reaches that element's own listeners and nothing else (a disabled element ignores a click, as in a browser). To type, set `el.value = …`, then `fire(el, "input")` and `fire(el, "change")`. `focus()` and `blur()` move `document.activeElement`.
4. **Never `assert.strictEqual(node, …)`.** A failing assert inspects its operands with getters on, and a fake DOM node drags the whole document in: the test hangs instead of failing. Assert on a boolean or a string.
5. **The page's arrays come from another realm.** `assert.deepStrictEqual(page.window.X.list, [...])` fails on the prototype alone. Compare `JSON.parse(JSON.stringify(…))` instead.
6. **Build state with the app's own models, never by hand.** Use a store loaded from a captured set, and stats from `lib/stats/normalize.js` over the captured event. Hand-written state is how the old side-panel tests came to pass while exercising nothing: their slot predicates read shapes no real state had.

> [!NOTE]
> The sandbox answers *"did the script do the right thing?"*, never *"does it look right?"*. Anything visual stays in [docs/TESTING.md](../docs/TESTING.md): a headless Chrome screenshot of the page served by the running app.

---

## The start.gg captures

`fixtures/startgg/<tournament>[.<label>].json` are real start.gg responses: the tournament, every Melee event's phases and phase groups, and every set (with the `slots.prereqType/prereqId` edges a bracket is built from).

### Capturing one

```bash
cd app
node scripts/capture-startgg.js                  # whatever config.BRACKETS.shortLink points at now
node scripts/capture-startgg.js --label live-r2  # a named snapshot of the same
node scripts/capture-startgg.js --past 3         # plus the series' last 3 tournaments
```

- **Captures are scrubbed.** The live data carries real attendee data, and this repo is not the place for it. Tags become `Player<n>` and prefixes `Team<n>`; tournament, event, phase and round names are kept.
- **Every id goes through a single table**, so a `prereqId` still points at the set (or seed) it named, and the graph still joins up.
- **An existing capture is never overwritten.** The same tournament before it starts, mid-event and after are three different test cases. A repeat run without `--label` is saved as `<slug>.<HHMM>.json`.

### What's covered

| Case | Where |
|---|---|
| Unstarted bracket (`preview_` set ids, which do carry prereq edges and `lPlacement`) | `hundred-acres-51.json` |
| The same bracket unstarted and finished (ids don't carry over; each capture is scrubbed on its own) | `hundred-acres-51.json`, `-51.final.json` |
| Grand Final reset played | `hundred-acres-49.json`, `-51.final.json` |
| Grand Final with no reset | `hundred-acres-47.json`, `-48.json` |
| DQs | `-47`, `-49` |
| Doubles; single elimination (redemption) | all; `-47` |
| A big single bracket (51 entrants, 100 sets: 3884×3962 as one board) | `hundred-acres-50.json` (captured by slug, renamed) |
| Several pools at once, then a Top 16 phase (147 entrants, 4 pools) | `bair-necessities.json` (captured by slug, renamed) |
| Mid-event, from a finished capture | `rewind(capture, frac, { live })` in `helpers/fake-startgg.js`: unplays the sets finished after that point and empties the slots they fed — real structure, no invented sets |
| ⚠️ **Set in progress** | **Missing.** It only exists during an event, so capture mid-event with `--label live`. |
