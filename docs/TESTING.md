# Testing Without a Tournament

How to verify a change when there's no bracket running, no console plugged in, and possibly no OBS open.

Most of this is manual, and the expensive failures are the ones that only appear live — a score going to the wrong player, a frozen dock, a parser that stops mid-set, a report naming the loser. This is the set of harnesses that reproduce those conditions on a laptop. Keep one-off scratch scripts in your temp scratchpad; the exception is [Layer 0](#layer-0--the-automated-checks) below, which is the small set of checks that earned a permanent home.

**Start with the two cheap ones:**

```bash
node tests/run.js                                   # automated checks, a few seconds
cd app && node scripts/preflight.js --offline
```

Preflight checks the setup offline; drop `--offline` once the app (and OBS, if the clipper matters) is up for the live probes. [FRESH-INSTALL.md](FRESH-INSTALL.md) says what it covers.

---

## Layer 0 — The automated checks

```bash
node tests/run.js                              # everything, in parallel (~10s), no deps beyond the app's own
node tests/run.js dock side-panel              # only the files whose name contains these
node tests/side-panel.test.js                  # one file, with detail
node tests/combo-detector.test.js              # run after touching the combo score, the finder or the detector
node tests/overlays-static.test.js             # every overlay url resolves
```

[`tests/`](../tests/README.md) holds the failures worth automating: the ones that are **invisible until they are on stream**, where the manual reproduction step is "run a tournament" — which side gets the point, which entrant a report names, an overlay that stops updating, a dock that eats input. [tests/README.md](../tests/README.md) has a line on each saying what it protects and why that failure is expensive.

It is not a general test suite and shouldn't grow into one. But if you fix an overlay or dock bug that only showed up live, that is exactly the kind of thing that belongs in `tests/`; `tests/helpers/overlay-sandbox.js` runs any overlay page — or the dock — headlessly against the real channel, and [tests/README.md](../tests/README.md) documents its gotchas.

**Do not hand-write state for a new test.** Build it with the app's own models from a captured tournament (`tests/fixtures/startgg/`, loaded by `tests/helpers/fake-startgg.js`). Invented state silently fails every predicate — which produces a test that passes because it exercised nothing.

---

## Layer 1 — Pure modules

`combo-detector.js`, `handwarmer.js`, `char_map.js`, `ports/port-map.js`, `event/bracket-model.js`, `event/set-model.js` and `scoreboard/set-text.js` do no I/O of their own, so they're callable directly. This is where most logic changes should be checked first.

```bash
cd app

# Character mapping
node -e 'const {resolveCharacter,characterByName}=require("./lib/char_map");
console.log(resolveCharacter(2, 3), characterByName("Captain Falcon", 1));'

# Port mapping — everything is passed in
node -e 'const {PortMap}=require("./lib/ports/port-map"); const m=new PortMap();
console.log(m.info());'
```

The store (`lib/scoreboard/store.js`) has no I/O either: build one, call its commands, read `snapshot()` / `reportable()`. That is the fastest way to answer "what does a report send after Switch Sides".

---

## Layer 2 — Replaying a `.slp`

`createFolderSource` polls a folder, so any `.slp` you drop in gets processed as if it were live. This is how you test scoring, handwarmer detection and combo detection end to end.

### The trick that makes it faithful

**Copying a finished replay into `SLP_FOLDER` does not reproduce live conditions, and the difference matters.**

A `.slp` header is 11 bytes — `{U\x03raw[$U#l` — followed by `rawDataLength` as a **UInt32BE at offset 11**. While Slippi is still writing, that field is **0**, which is what tells the parser to stop at the last complete command. A finished file declares its true length, and slippi-js's `iterateEvents` computes `stopReadingAt` from the header — so if the bytes are still arriving, it reads past the real data and leaves `readPosition` **permanently** past EOF. Nothing recovers: `game-end` never fires and the rest of the set goes unscored.

So there are two distinct scenarios, and both need testing:

**A. Faithful live game** — zero the length field, then append in chunks:

```js
// stream-slp.js — writes a growing "live" .slp into SLP_FOLDER
const fs = require("fs"), path = require("path");
const SRC = process.argv[2];                       // a finished .slp
const DEST = path.join(require("./config").SLP_FOLDER, `Game_TEST${Date.now()}.slp`);

const src = fs.readFileSync(SRC);
const live = Buffer.from(src);
live.writeUInt32BE(0, 11);                         // ← rawDataLength = 0, as Slippi writes it

let pos = 0;
const CHUNK = 64 * 1024;
fs.writeFileSync(DEST, live.slice(0, 1024));       // header first
pos = 1024;
const t = setInterval(() => {
  if (pos >= live.length) {
    clearInterval(t);
    // Slippi stamps the real length when it closes the file.
    const fd = fs.openSync(DEST, "r+");
    fs.writeSync(fd, src.slice(11, 15), 0, 4, 11);
    fs.closeSync(fd);
    console.log("done:", DEST);
    return;
  }
  fs.appendFileSync(DEST, live.slice(pos, pos + CHUNK));
  pos += CHUNK;
}, 250);
```

Expected: `[bridge] New game file:`, the two sides' characters logged and drawn on `/o/scoreboard`, `[clipper]` lines if the clipper is on, then one `[handwarmer]` line and `Game over — left/right side wins`, with the score going up on that side in the dock.

**B. The OneDrive hazard** — copy a *finished* replay in slowly **without** zeroing the header (`cp` a large file across a slow link, or write it in chunks keeping the real length). Expected: `[bridge] Parser read past EOF … rebuilding`, and then normal behaviour. That log line is the guard in [game-source.js](../app/lib/game-source.js) working. If you instead see silence and no game end, the guard has regressed — this is the single most damaging regression possible in that file, because it costs the remainder of a set.

### Testing the handlers without any file at all

`index.js` binds to an `EventEmitter`, so the game-mode handlers can be driven directly with a mock — no `.slp`, no Slippi, no timing:

```js
const EventEmitter = require("events");
const src = new EventEmitter();
src.getStatus = () => ({ connected: true, detail: "mock" });
// then emit "game-start" (rawPlayers, stageId) / "game-end" {…} / "highlight" {…}
```

`tests/port-map.test.js` and `tests/mains-learning.test.js` do exactly this through the real modes, store and port map; copy their setup rather than starting from scratch.

### A Wii, without a Wii

`app/scripts/fake-wii.js` plays a `.slp` out over Slippi Nintendont's own protocol (TCP 51441, 60 frames a second, one client at a time, a returning client resumed from its cursor) and announces itself with `SLIP_READY` every 10s while it's free:

```powershell
node app/scripts/fake-wii.js "C:/path/to/Game.slp" --nick "Fake Wii" --loop
```

With the app up, the fake Wii is listed under **Settings → Wii → Wiis**. Turn on **Use** (the first is Main, the next gets a tab), and its games score like a real Wii's. A second at once needs its own `--port 51442 --mac 02:00:00:00:00:02`, and is added by address (**Wii network → A Wii isn't found**, `127.0.0.1:51442`) before its Use is turned on: an announcement doesn't say which port, so a heard one is tried on 51441. `tests/wii-link.test.js` drives the link against it.

---

## Layer 3 — The app, offline from the bracket

Run the app against **a copy** of the player file and, if you want a real bracket, a past event — never this week's live one if you'll press Start or Report:

```js
// boot.js — node boot.js <path to app> <players copy> <event slug>
const path = require("path");
const [app, players, slug] = process.argv.slice(2);
const c = require(path.join(app, "config"));
c.PLAYERS_FILE = players;
const { EventService } = require(path.join(app, "lib/event/event-service"));
EventService.prototype.start = function () { this.loadEvent(slug); this._schedule(); };
require(path.join(app, "index.js"));
```

Past events load and read normally (e.g. `tournament/hundred-acres-48/event/melee-singles-flex-bo5`). The app still writes `app/data/live-state.json`; delete that afterwards **and nothing else in `data/`** — the default player file lives there too.

```bash
curl -s http://localhost:5001/api/identity
curl -s http://localhost:5001/api/status
curl -s http://localhost:5001/api/state
curl -s "http://localhost:5001/api/sets?finished=1"
curl -s -X POST -H "Content-Type: application/json" -d '{"side":0,"delta":1}' http://localhost:5001/api/score
curl -s -X POST http://localhost:5001/api/swap-sides
```

Payload shapes and the traps in each route are in [BRIDGE-API.md](BRIDGE-API.md). Two worth repeating: `/api/swap` (ports) and `/api/swap-sides` (the scoreboard) are **not** interchangeable, and `/api/sets?refresh=1` re-reads every phase group from start.gg — don't loop it.

**The hotkeys are global.** Don't test them by synthesising keypresses — they would also type into whatever window has focus. Press them by hand, watching the `[hotkey]` lines in the console.

---

## Layer 4 — The overlays and the dock

The app serves every page, so there is nothing to stub: open `http://localhost:5001/o/<page>` in Chrome at 1920×1080 (or `/dock` at ~420px wide for the OBS dock, and again at 1280+), and drive it through the API or the dock. Headless Chrome is close to OBS 33's browser (Chromium 150), which every page is built for (CLAUDE.md, Known Gotchas). The dock also has to run in a phone's browser.

- **Screenshots:** headless Chrome with `--screenshot --window-size=1920,1080 --virtual-time-budget=4000` captures a page after load. Virtual time runs ahead of real time, so a change made *after* load won't be in it; for a live update use the DevTools protocol (`--remote-debugging-port`, Node's global `WebSocket`) and screenshot after the API call.
- **The README's images:** `cd app && node scripts/screenshots/screenshots.js` retakes every one in `docs/images/` (name some to retake just those; `--out <dir>` to write elsewhere). It boots the app on port 5099 against the scrubbed `hundred-acres-51` capture with invented tags, so the running app and `app/data/` are untouched, and captures over the DevTools protocol in real time. Look at the results before committing them.
- **Every theme pack.** Switch the pack from the dock's Series and theme (every source reloads itself), and look again — nothing should hardcode a pack colour.

### Side panel

- `?panel=<id>` holds one panel (for styling); `?animate=false` disables the ambient animation.
- After touching `Rotator`, run `node tests/side-panel.test.js` first — it drives the bursts that actually break it (loading a set, Switch Sides) without needing a bracket.
- Rotation bugs show up two ways. *Acceleration*: panels advancing faster than `SideCards.INTERVAL` means a stale timer chain survived a restart (`side-cards.js` `_transitionTo()`'s `_run` counter is what stops one) — leave it running for several minutes. *Flashing*: the logo appearing several times in a row right after a set load. The second is covered by the test; the first still needs eyes on it.

### Bracket

- Check the big captures (`hundred-acres-50`: one 51-player bracket; `bair-necessities`: four pools and a Top 16) in all six views (`POST /api/bracket-view {"view":"full"}` …), and **mid-event**: `rewind(capture, frac, { live })` in `tests/helpers/fake-startgg.js` winds a finished capture back to any point, so pruning, the live sets and Up Next have something to show. Every page is readable and none pans; Top 8 is one page.
- Step the shot from the API: `POST /api/bracket-camera {"action":"next"}`, `{"action":"pan","dir":"down"}`, `{"action":"overview"}`, `{"action":"auto"}`. Watch a Board move glide, a far jump crossfade, and the round headers stay pinned.
- The overlay's background is transparent: in Chrome, paint `html` dark from the console to see it.
- Tune the page holds (`layout.js` `HOLD`) in OBS, not only in Chrome.

### Highlights (replay scene frame)

- It reads no state and no events, so it renders standalone.
- `?guides=1` outlines each frame's transparent hole and labels it with its **measured** rect, not a read-back of the CSS variables, so a broken `calc()` or a mistyped URL override shows up there instead of on stream. Hold the labels against OBS's Edit Transform values.
- Override the geometry on the URL rather than in CSS (`?clip=`, `?cam=`, `?camx=`, `?pad=`). Blank components are skipped, so `?clip=,,960` sets width alone.

### Dock

- **Freeze test:** leave it open for a minute. Every renderer is wrapped in `guard()`, so one that throws is logged in the console (`[dock] … failed`) instead of freezing the dock — if the health lights dim after ~12s, the status heartbeat stopped arriving.
- **Typing test:** type into a name, a caster or a clipper threshold and wait through several pushes — it must not be overwritten mid-word.
- **Sizes:** 420, 820, 1180 and 1760 wide, compact and roomy (Settings → This device), both series. Nothing scrolls sideways or is cut, on any page.
- **A set never leaves Live:** load from Up next, Start, play, Ports, Stats, Report, load the next. The bright green key is always the right next press.
- **Two docks at once:** edit pages in both and save both (the second is asked whose to keep); type a name in one while the other saves; delete a page the other is on (it goes to the first page).
- **A broken layout file:** put rubbish in `app/data/dock-layout.json` in a test copy and start it. The dock opens on the shipped pages and the file is now `.bad`.

### Past nights

`app/scripts/match-check.js` takes every replay on this PC, matches the ones it can to a start.gg set by finish time and score alone, and works on those:

- `--measure` names each past set through the app's own matching code, with what it knew before that set, and prints named, reported and wrong, next to the rule before 2026-12-24. **Run it before and after any change to `lib/hands-off/evidence.js` or `match.js`.** It starts from a copy of the player list with everything learned taken off, so the answers aren't in it.
- `--learn` lists the characters, costumes and tags each player would gain from those sets. `--learn --write` backs up the player list beside itself and saves them. The app has to be closed, and a second run adds nothing. Sets the clues say were somebody else's are left out and listed.
- `--replays <folder>` is where to look (every folder in it), `--tournament <slug>` adds one it didn't find, `--refresh` reads start.gg and LuckyStats again.

It only reads start.gg. The first run takes minutes; after that everything is in `app/data/match-check/` (gitignored) and a run takes seconds.

### Hands-off sets

`data/hands-off-trial.jsonl` gets two lines per game, singles or doubles (what the app would have named it at the start, what was on the scoreboard at the end), and `node app/scripts/hands-off-report.js` sums up the last event, beside the rule before 2026-12-24: `--all` for every one, or a path to another log. **It judges against what the operator loaded**, so an event run without loading sets says nothing.

**With hands-off on**, `tests/hands-off.test.js` runs the real engine, event service, modes and store over a captured bracket wound back to its middle, with a stand-in start.gg. What only a playback shows: a whole event with nobody answering. Each set reported must be one really played, once, with the right winner for every game; the rest must be in Waiting for a name. How each playback did is in [HANDS-OFF.md](HANDS-OFF.md#before-you-trust-it): a new result goes in that table. **Give a doubles night the best-of it was played with** (`POST /api/set-rules`), or a Bo5 is reported as the Bo3 the rule says. **Never on the live app**: a copy with its own data, port and replay folder, and start.gg's mutations stubbed.

**Rehearsed on the real start.gg** (2026-12-23, a private 8-player test tournament, saved replays fed in as live games): the whole bracket, 15 sets, every winner and game as played. It covered the bracket starting during game 1, two sets that fit, the same character twice, a name tapped the wrong way round and taken back, a TO reporting first, start.gg out of reach as the grand final ended, the reset, and six restarts, one of them mid-set. To do it again: a tournament whose page is **Admins Only** (the token reads it, the keyless fallback can't), a copy of the app with no LuckyStats keys, and `_gql` wrapped so a mutation goes out only for a set whose `phaseGroup` is the test bracket's.

A past event can be played back, but start.gg's finished bracket gives the answer away twice, so take both out first: wind the sets back to each game's start (`tests/helpers/fake-startgg.js` `rewind`, by `completedAt`), and drop each set's `stream`, which the loads that night put there. The player list has learned from that night too: give the playback one with only LuckyStats' word and the sets of the nights before it, taught the way `match-check.js --measure` does.

**Made-up nights** find what real ones don't. Generate a bracket with a few dozen players, give each a character or two and a costume, and play it through the real engine on one to four Wiis with a random fault every few sets: ports changed mid-set, a set reset on start.gg, the bracket renumbered during the countdown, start.gg's list gone stale, a restart. Then check the same rule: every reported set right, and reported once. Seventy such nights on 2026-12-25 found faults the real ones never had, and the fixes are pinned in `tests/hands-off.test.js`, `scoreboard-store.test.js` or `start-set.test.js`.

### More than one Wii

`tests/setups.test.js` runs the real setups on a captured bracket (`tests/helpers/setups-rig.js`), and `tests/on-air.test.js` puts them on stream against a stand-in OBS (`tests/helpers/fake-obs.js`) that can refuse a request, be slow or go away. Those two cover the logic. What needs more:

- **OBS itself:** `node app/scripts/side-setup-obs.js --dry-run`, then each Wii on stream once, listening. Put a Wii on in the middle of its game too.
- **A whole night with things going wrong:** saved replays played into several folders at once in a test copy of the app, with its own data, port and folders, and start.gg's mutations stubbed. Break something at random as it runs: a Wii's cable, start.gg, OBS, the app itself. At the end, every reported set must have the right winner and count, once, and everything else must be waiting. Four such nights (2026-12-24) reported 11 of 49 sets by themselves, none wrong and none twice: most sets had been damaged, and those are held. **Count the games nobody scored too**: a Wii that goes quiet for the rest of the night reports nothing wrong either, which is how a file cut mid-record was missed the first time.
- **The scene switcher:** Auto overlay and the player camera between games go by OBS's pictures and the clock, so the tests move both. On the real OBS, watch one set through, with a pause mid-game.
- **The PC's load** with every mirror open, while streaming privately.

### Stream-set replays

`tests/replays.test.js` covers the context.json and the upload journal against a stand-in LuckyStats. What it can't: LuckyStats' real importer. Without uploading anything, `buildBundle()` (`lib/replays/bundle.js`) can be pointed at a record built from two finished replays in `SLP_FOLDER` (`readReplay()` gives each file's ports and characters) to read the context.json a set would send. **An upload goes to the real tournament collection** — test it on a set from a tournament you run, and Cancel it from Stream sets if it was only a test (before the tournament is finished). Preflight's `Upload key` line is the safe live check.

### Stats popup (`/o/set-stats`)

`tests/set-stats.test.js` pins the logic downstream of reading a replay (sides, timing, every layout × style, the page's state machine). Reading real `.slp` files, and how it looks, is checked here:

- **The rig**: `node .scratch/set-stats-rig/rig.js` (or the `set-stats-rig` entry in `.claude/launch.json`) serves the real dock, the real overlay and the real `lib/set-stats/` on a store fed real replays — no start.gg, no OBS, nothing written to `app/data/`. `/rig` has buttons for a game ending (the next file, recorded as a Slippi game end), the next game starting, Switch Sides and a reset; `SET="a.slp,b.slp,…"` picks the games. Open `/dock` (Stats popup, on Live) and `/o/set-stats` beside it. **`/rig/stage`** is the players bar at 1920×1080 with the popup drawn inside it, as OBS has it, with show/hide, layout (Auto and Condensed included) and style keys: the place to watch the logo hand-off, the swaps and the Condensed plates round the bar. Watch it with the window in view: a hidden pane doesn't paint, so its animations sit still (which is also how to check the popup survives that).
- **In OBS, on the real app**: `node app/scripts/spoof-stats.js` (app closed) writes a set of the newest singles games in `SLP_FOLDER` — or `--from <folder>`, or named `.slp` files; `--games N`, `--tags A,B`, `--round`, `--bestof` — into `app/data/live-state.json`, keeping the real one as `live-state.before-spoof.json`. Start the app and press Stats. `--restore` puts the real scoreboard back; **do that before the event**. Run it on the OBS machine: the popup reads the `.slp` files themselves.
- **Text**: the stress rig (`.scratch/set-stats-rig/stress.js` + `stress-run.js`, see [STATS-POPUP.md](STATS-POPUP.md)) runs every layout in both readings with long names, the widest numbers and the longest wordings, and lists any text cut, overflowing or under 12px. It should list nothing.
- **Check**: every layout in both readings, each portrait style, a hot swap while it's up (into and out of the Lower third and the Condensed, which go down and come back up), Auto with a short wait (up after the wait, down when the next game starts, the wrap-up after the deciding game), layout Auto drawing from Stats layouts' Mid-set ticks and then its Over ticks once the set is won, Switch Sides (the numbers and portraits move with the players), and a game mid-set with no replay (± on the Scoreboard — the Stats popup block says "from N of M games").
- **The numbers**: `node -e "console.log(require('./app/lib/set-stats/game-stats').readGameStats('<file.slp>'))"` from the repo root prints one game's per-port numbers to compare against slippi-set-stats or the replay itself.
- **A background tab doesn't advance animations** — nor does an OBS source that isn't painting. The popup's transitions run on timers for exactly that reason; if it ever sticks up in a browser tab you've switched away from, that's the regression.

---

## Regression checklist for the risky areas

Run these after touching `game-source.js`, `lib/modes/`, `lib/ports/port-map.js` or the store:

- [ ] Real singles game → the point goes to the **correct** side
- [ ] Handwarmer (both quit out early, low damage) → characters update, score does **not**
- [ ] Rage quit (real damage, then LRAS) → point to the *other* player
- [ ] Ports backwards at game 1 → Swap ports (or the hotkey) during the game → the point still lands on the right side, and game 2 keeps the correction
- [ ] Ports backwards, noticed after game 1 → Swap ports asks about game 1 → **Swap them** moves its point
- [ ] Switch Sides mid-set → names, scores and characters cross together; **Report** afterwards names the right winner (`tests/scoreboard-store.test.js` pins this; check the dock's confirm text too)
- [ ] Load a set while game 1 is running → the ports re-detect on their own (toast) against the new players' mains
- [ ] Kill the app mid-game and restart → the picture goes on, and the game is scored when it ends
- [ ] Kill the app mid-set and restart → the scoreboard, score and game list come back (`data/live-state.json`)
- [ ] Report a set → each player's character goes up by one set in the Player list; their next set opens on their most played (or the pinned one)
- [ ] Doubles game → no false handwarmer (null dead-player entries must count as 0 stocks, or every doubles game reads as "everyone still has multiple stocks")

---

## What can't be tested offline

| | |
|---|---|
| **Combo clips in doubles** | Structurally impossible. slippi-js computes conversions only for 2-player games, so `stats.conversions` is permanently empty in doubles. Not a bug to chase. |
| **The OBS save chain** | Needs OBS with Source Record and the clip feed (`app/scripts/clip-feed-obs.js`). `POST /api/clipper/save` (the dock's Save clip) is the smoke test; do it before a bracket, not during. `tests/bair.test.js` runs the chain against a faked socket only. |
| **Buffer length adequacy** | `preflight.js` reads the feed filter's length via obs-websocket, but whether 15s is *enough* only shows up in a real clip. |
| **`uiohook-napi` hotkeys** | Native module; behaves differently per machine. Press them by hand; the dock's Hotkeys and the startup log say whether they bound globally or fell back to the app's own window. |
| **A real Wii's link** | A cable pulled mid-game, a busy Wii, Nintendont's buffer outrun: the fake Wii does what Nintendont's source says it does, so confirm each once on the real one. |
| **start.gg Start / Report** | Write to a real bracket. Test on a throwaway tournament, never a live one. |
| **The dock in OBS and on a tablet** | The list below. |

### The dock in OBS and on a tablet

For the stream PC, with OBS open and nothing live. If a step goes wrong, note the step, the device and what the dock said.

**In OBS**, with the dock at the width you normally keep it (refresh it first: right-click it → Refresh):

- [ ] Go through every page. Nothing is cut off and nothing scrolls sideways. Do it again with the dock dragged as narrow as you would ever have it, and once floating and wide: the blocks spread into columns and the page bar moves to the top.
- [ ] Rest the mouse on a few keys: the explanation shows in full, at the edges of the dock too. Open a list (best-of, Phase group) and pick from it.
- [ ] **Edit pages:** drag a block by its bar, move one with the arrows, **Undo**, **Cancel**. Nothing has changed.
- [ ] Load a set over one with a score: it asks, and **Undo** at the bottom brings the first one back, score and all.
- [ ] Close and reopen OBS: the dock comes back on the page you left.
- [ ] Mute the game's sound in OBS with a set loaded: within a few seconds a line under the header says so, on every page. Unmute and it goes.

**On the tablet**, at the first address in Settings → This PC:

- [ ] The keys are big (Roomy came on by itself), upright and on its side.
- [ ] Hold a character: its costumes open. Scroll Up next with a finger: no set loads by accident.
- [ ] Type a caster's name: the field stays in sight above the keyboard.
- [ ] **Edit pages:** drag a block with a finger, then **Save**. The dock in OBS changes to match. **Pages → Earlier saves** puts it back.
- [ ] Type a caster's name in OBS while someone saves a page on the tablet: the name isn't lost.
- [ ] Lock the tablet for a minute and unlock it: the score is right within a few seconds.

**A whole set**, on a throwaway tournament picked in Your tournaments, from the dock in OBS and then again from the tablet:

- [ ] Load it from Up next, **Start**, play, **Stats** up and down, **Report**, load the next one. You never leave **Live**, and the bright green key was always the right one to press.
- [ ] start.gg shows the right winner and every game.
- [ ] Turn on **Change pages by itself** (Settings → This device) and play another: the page changes when the game starts and when you report, and never while you're typing.

**With Bair on**, if its scenes are in OBS: each **Channel** key changes the scene on air, one pressed while the camera is still pushing in is where it goes next, and the Soon page changes the Starting Soon TV.
