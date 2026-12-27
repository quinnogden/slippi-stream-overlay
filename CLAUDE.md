# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> This app replaced TournamentStreamHelper (TSH) on 2026-10-01. The last TSH-era commit is tagged **`tsh-final`**.

## What This Repo Is

One Node app that runs a Melee tournament stream: it reads live Slippi games, owns the scoreboard, runs the event from start.gg, keeps the player DB, serves every OBS overlay, and gives the operator one dock to drive it from.

1. **`app/`** — the app. `index.js` is the composition root; everything else is in `lib/`. The dock is `public/dock/`.
2. **`overlays/`** — every OBS browser source, the shared overlay runtime, the theme packs and the stock character icons; the stats popup's portraits and stage pictures are downloaded into `overlays/assets/packs/` (gitignored) from the dock, except the VS screen pack (`packs/full/`), which is committed upscaled 2×. Served at `/o/` and `/assets/`.
3. **`start.bat`** — the launcher (installs dependencies on first run; starts the app again after a crash, any exit code but 0 and 1).
4. **`streamdeck/`** — the Stream Deck plugin, Slippi Dock (its own `package.json`, `npm run build`): dock keys, and the deck follows the scene on air. Its two profiles are bundled in it.
5. **`tests/`** — `node tests/run.js` (all files in parallel, ~10s; `node tests/run.js dock crew` runs only the files whose name matches). No framework; each `*.test.js` is a plain Node script that exits non-zero. Deliberately narrow: only failures that are invisible until they are on stream. Read [tests/README.md](tests/README.md) before adding one — extend the file that covers the area rather than starting a new one, the sandbox has gotchas, and hand-written state produces tests that pass without exercising anything.

### Companion docs — read the relevant one before working, don't re-derive it

- **[docs/FRESH-INSTALL.md](docs/FRESH-INSTALL.md)**: setting up a machine or a fresh OBS profile. **When the user says "run the fresh-install checklist", work that document**, starting with `node app/scripts/preflight.js` (read-only, its mechanical half, then live probes of the app, start.gg and OBS; exits non-zero on any failure).
- **[docs/TOURNAMENT-DAY.md](docs/TOURNAMENT-DAY.md)**: the operator's checks before doors and what to press for each fault. A new health issue or fix goes in it.
- **[docs/HANDS-OFF.md](docs/HANDS-OFF.md)**: hands-off sets for the operator: how a set is named, what it asks, what holds a report. **[docs/SEVERAL-WIIS.md](docs/SEVERAL-WIIS.md)**: running one to four Wiis: adding one, friendlies, On stream, No cam, Several, Auto, the OBS script. A change to either behaviour goes in its guide.
- **[docs/TESTING.md](docs/TESTING.md)**: verifying a change with no bracket running: the checks, replaying `.slp` files *faithfully* (a finished replay does **not** reproduce live conditions: the `rawDataLength` note), booting against a past event, screenshots, the regression checklist.
- **[docs/BRIDGE-API.md](docs/BRIDGE-API.md)**: the state sections, events and `/api/*` routes, with their traps. Read it before changing anything a browser consumes: nothing validates, so a shape change fails silently in a source.
- **[docs/STATS-POPUP.md](docs/STATS-POPUP.md)**: the stats popup end to end. **[docs/OVERLAYS.md](docs/OVERLAYS.md)**: each overlay page, the motion helpers, the theme packs. **[docs/DOCK.md](docs/DOCK.md)**: the dock's pages and blocks, editing them, what each block does. **[docs/REPLAYS.md](docs/REPLAYS.md)**: stream-set replays and the LuckyStats upload.
- **[docs/WII.md](docs/WII.md)**: the Wii network card, the two ways the Wiis get connected (the app's own link, or the Slippi Launcher), and our own player. Read it before touching how the app gets live games from a Wii.
- **[docs/BAIR.md](docs/BAIR.md)**: the Bair Necessities CRT set: decisions, how each TV works, the stream PC's OBS checklist. **[docs/OBS.md](docs/OBS.md)**: OBS on the stream PC, its plugins and load, faults seen before, the move before OBS 34. **[docs/CLIP-FEED.md](docs/CLIP-FEED.md)**: the clip feed, the clip library, the break scene's player.
- **[docs/STREAM-DECK.md](docs/STREAM-DECK.md)**: the Stream Deck: the Slippi Dock plugin (`streamdeck/`), how the deck follows the scene (`obs-scene`, the Bair channel), the Dock key, the two profiles, building, linking and re-exporting them.
- **[docs/README.md](docs/README.md)**: every guide, and the designs and research behind them. A design is kept for its reasons: where a guide differs, the guide is right. A new guide or design goes in that list.

---

## Running

`start.bat` at the repo root, or `cd app && node index.js`. Everything it prints is also in `app/data/logs/` (one file a day, 14 kept: `lib/log-file.js`). An uncaught exception exits 70 (`start.bat` restarts it), or 1 in the first 10s (it would only happen again). One port (default **5001**) serves the dock (`/dock`; `/` and `/control` redirect there), every overlay (`/o/…`), the icons (`/assets/icons/`), the API and Socket.io.

Config is [app/config.js](app/config.js) (committed defaults), with the gitignored `app/config.local.js` merged over it by a **shallow** `Object.assign`:

- `SLP_FOLDER` — the Slippi spectate folder. The app exits at startup if it doesn't exist.
- `BRIDGE_PORT` — every OBS source names it.
- `BRACKETS` — the series' start.gg short link (**hyphenated**) and keyword `match` + `fallbackSlug` per kind.
- `PLAYERS_FILE` — the player DB; `null` = `app/data/local_players.json`.
- `STARTGG_TOKEN` — **never in `config.js`**. Missing token: brackets still load (keyless fallback), Start/Report/stats are off.
- `LUCKYSTATS_KEY` — **never in `config.js`**. A luckystats.gg API key (from a claimed account's settings). Missing key: no Lucky Rank, Elo or win projection on the side panel; nothing else changes.
- `LUCKYSTATS_UPLOAD_KEY` — **never in `config.js`**. A luckystats.gg *upload* key (`l7u_…`, Account → API → App uploads; a player-data key can't upload). Missing key: stream sets are still kept (and archived), just not uploaded.
- `REPLAY_ARCHIVE_FOLDER` — where each stream set's replays + context.json are copied, one folder per set. `null` = no copy.
- `WII_FOLDER` — where the app's own Wii link writes the games of a Wii that is no setup's, one folder per Wii (a setup's go to its own). `null` = `~/Slippi Wii`. Not under OneDrive.
- `WII_PLAYER` — our own Wii player: `{ folder, iso, volume }`, only in `config.local.js`. `null` = there's none, and the dock says nothing of it.
- `BAIR_VIDEO_FOLDER` — the folder the Soon page's break videos are picked from. `null` = the file set in OBS.
- **`data/settings.json` wins over both** for `SLP_FOLDER`, `REPLAY_ARCHIVE_FOLDER`, `BAIR_VIDEO_FOLDER` and the three keys: Settings → Accounts writes it (`lib/settings.js applySaved`, from `config.js`), and the dock is only ever told a secret's last four.

Three keys have their defaults in their module, not `config.js`, and are only set from `config.local.js`, merged per key: `HOTKEYS` (`lib/hotkey.js`), `CLIPPER` (`lib/clipper-settings.js`; starting values only — the dock's gitignored `clipper-settings.json` wins) and `SET_TEXT` (`lib/scoreboard/set-text.js`: `{ singles, doubles }` — singles "Bo5" once the set's loser is guaranteed top 6, "Flex" before, doubles Bo3 into Bo5 at grand finals; starting values only — the dock's **Best-of rules** save `setRules` in `live-state.json`, which wins). `BRACKETS` overridden in `config.local.js` replaces the whole object, so `event-target.js`'s `normalizeBrackets` fills missing keys. A `config.local.js` that fails to load throws rather than being skipped.

---

## Architecture

```
The app's Wii link (or the Slippi Launcher) → live .slp in SLP_FOLDER, and in each side's folder
        ↓  (polled every 500ms — game-source.js)
modes/ ─ port-map ─→ ScoreboardStore ←── dock commands (/api/*), hotkeys, event service (loadSet)
                          │  change
          ┌───────────────┼──────────────────┬───────────────┐
   overlay channel     persist.js        stats/          mains-learning
   (/overlay, /dock)   data/live-state   (player_stats)  (player DB, at set end)
          ↓
   overlays/ (OBS)  +  the dock
start.gg ←→ startgg-client.js  (event service reads, stats, Start, Report)
OBS      ←→ obs-client.js      (clip saves from the clip feed, health: obs-health.js)
LuckyStats ← replays/uploader.js (each stream set's .slp + context.json, after Report)
```

### `app/`

```
index.js                   composition root
config.js                  committed defaults     config.local.js  gitignored (token, per-machine paths)
clipper-settings.json      gitignored, written by the dock — must stay at this path
data/                      gitignored: live-state.json (a side Wii's: live-state-<id>.json), dock-layout.json, crews.json, stream-sets.json, hands-off.json, live-scores.json, setups.json, scene-switcher.json, consoles.json, wii-link-live.json, and local_players.json by default
*.example.*                tracked samples of the per-machine files (config.local, clipper-settings,
                           data/local_players) — docs/FRESH-INSTALL.md "Starting from scratch"
stats-cache/               gitignored, one start.gg set history per player
public/dock/               the operator dock (index.html, blocks.js, pages.js, dock.js, dock.css, fonts/)
scripts/                   preflight.js  capture-startgg.js  spoof-stats.js  screenshots/ (the README images)
                           hands-off-report.js (how well hands-off sets named an event's sets)
                           match-check.js + match-check/ (past nights through the matching code: measure it, or learn from them)
                           headless.js (closes bair-bake's and screenshots' headless browser, deletes its profile)
                           fake-wii.js (a Wii stand-in)  clip-score.js (ranks a replay folder by the combo score)
                           clip-rate.js + clip-rate.html (rate clips good/bad, each played in Dolphin)
                           clip-feed-obs.js (the clip feed's OBS scene)  side-setup-obs.js (the other Wiis in OBS)  side-setup-check.js (preflight's look at them)  obs-saved.js (the OBS scripts' input names, per scene collection)
                           bair-bake.js (the Bair plates)  bair-obs.js (the Bair OBS scenes)
                           bair-showcase/ (every Bair page played by hand, offline)
lib/
  setups/                  setups.js  create-setup.js  side-store.js  manage.js  on-air.js  multi.js  scene-switcher.js
  scoreboard/              store.js  persist.js  set-text.js
  ports/                   port-map.js
  players/                 player-db.js  mains-learning.js  fill-mains.js  lucky-mains.js
  hands-off/               index.js  match.js  evidence.js  files.js  trial.js
  crew/                    crew-model.js  saved-crews.js
  event/                   event-service.js  event-target.js  bracket-model.js  bracket-feed.js
                           bracket-director.js  bracket-ops.js  set-model.js  queries.js
  overlay/                 channel.js
  modes/                   index.js  singles.js  doubles.js  game-end.js
  server/                  app.js  squeeze.js  routes.js  overlays.js  control-status.js  report-set.js
                           start-set.js  live-score.js  auto-report.js  set-gate.js  which-setup.js  dock-build.js
    api/                   status  hands-off  scoreboard  crew  event  players  casters  clipper  replays  set-stats  setup  bair-soon  settings  setups  dock-layout  wii-network  wii-link
  stats/                   index.js  set-history.js  normalize.js  queries.js  luckystats.js
  set-stats/               index.js  game-stats.js  worker.js  set-view.js  director.js  portraits.js
                           art-packs.js  catalog.js  stages.js  fun-stats.js  accolades.js  stories.js  history.js
  replays/                 index.js  stream-sets.js  context.js  bundle.js  archive.js  uploader.js  slp-file.js
  bair/                    scenes.js  gameplay-cams.js  player-tv-cams.js  casters-cam.js  channels.js  game-switch.js  auto-channel.js  soon.js  soon-rotation.js  obs-items.js
  clips/                   feed.js  library.js  clip-tv.js
  console/                 net-plan.js  net-probe.js  wii-network.js  wii-client.js  wii-link.js  wii-keeper-client.js  wii-keeper.js  wii-keeper-build.js  wii-engine.js  wii-writer.js  wii-relay.js  late-frames.js  mirrors.js  players.js
  game-source.js  combo-detector.js  combo-score.js  combo-finder.js  clip-recorder.js  obs-client.js  obs-health.js  obs-close.js  obs-scene.js  picture-watch.js  overlay-rescue.js  log-file.js  clipper-settings.js  dock-layout.js  safe-emitter.js  atomic-file.js  series.js  slippi.js
  startgg-client.js  luckystats-account.js  settings.js  hotkey.js  lan-urls.js  port-guard.js  handwarmer.js
  char_map.js  slippi-launcher.js
  players.js  state.js
```

**`index.js` is a composition root, not a god object.** It builds what the stream has one of (`shared`), and `setups/create-setup.js` adds one Wii's own half and hands a single `ctx` to each feature factory: `{ config, io, state, store, portMap, playerDb, startgg, clipperSettings, comboDetector, obs, event, series, settings, setups }`, where `io` is that setup's `emit()` on the overlay channel. Main's store (+persist) → channel → event service → bracket feed → the rest of Main (mains learning, hands-off, modes, source, stats, set stats, report/start, auto-report) → control status → clip recorder → replays → bracket ops → hotkeys → routes. The three things a setup needs that are built after it (`refresh`, `replays`, `bracketOps`) are read from `shared` when used. `modes` subscribes to the store's events, which is why it comes before anything that shows its port map.

### The setups — `lib/setups/`

A **setup** is one Wii with its own scoreboard, ports, live game, game folder, stats and hands-off ([the design](docs/superpowers/specs/2026-12-23-side-setup-design.md)). Main always; up to three more (`side`, `side2`, `side3`) in `data/setups.json`, each one's **Use** switch under Settings → Wii (`manage.js` `use()`: connected, a setup, our own player's picture; steps in [docs/SEVERAL-WIIS.md](docs/SEVERAL-WIIS.md)). With Main alone the app does what it always did (compared message by message).

- **On air** is what the overlays show, **the open tab** what the dock and the hotkeys change. `setups.js` owns both, and is the only thing that changes either.
- **A module that follows the scoreboard follows every setup's**: `setupsOf(ctx)` with `onEach(event, fn)`, never `store.on`. Given a lone `store` (tests, scripts) it's Main's alone.
- **`side-store.js`**: a side's store reads and writes Main's tournament, casters, bracket, view, rules and stats settings; its set is its own (`live-state-<id>.json`, `hands-off-<id>.json`; Main's have no suffix).
- **Only the setup on air is looked up**: player stats, the popup's replay reading and combo detection are off for a Wii in the background (`playerStats.setShown`, `setStats.setShown`, `clipsWhile`). It has its games, score, naming, report and upload, nothing more. Anything new that costs start.gg requests or processing takes the same gate.
- **`event.deskFor(store)`** is the event service as a side's modules see it: set loads go to its scoreboard, `loadingSet` answers for it.
- **A route that touches a set works on `req.setup`** (`server/which-setup.js`), never on Main's store: the open tab, checked against the press's `X-Tab`, or the Wii whose question it answers (`X-Wii`).
- **No set, and no player, is on two Wiis** (`claims()` in `hands-off/index.js`): hands-off passes over what another has, and a set that fits games on two is named on neither.
- **Over 3 minutes between games is a new group; less says nothing** (`hands-off/files.js` `GAP_MS`). Time never names a set that would then be reported. Over 2½ minutes between two games of a set (`MISSED_MS`), or a Wii heard calling out on the network with nothing connected before one (`cutOff()`), only holds the report: a game may be missing.
- **`on-air.js` is the one way a Wii goes on stream** (`put()`): popup down, OBS's items (on before off, all put back when OBS refuses one), the overlays in one patch, then the cut; one press at a time. Items never mutes. It also points each capture at the window whose title ends in exactly its Wii's nickname (a `wii_player` source, our own player's, at the nickname itself: `ownPlayer()`, which has no mirror to be closed), and matches OBS to what's on air at every connect. What things are called in OBS is `scripts/side-setup-obs.js`'s, per collection; without its names only Main can be on.
- **Several on stream** (`setups.beside`, small beside the big one on air): every overlay but `/o/multi` and all the sound follow the big one, and stats, combos and clips need a Wii on stream **alone** (`setups.alone()`). A check for "can viewers see it" is `setups.onStream`, not `onAir`. Places are `overlays/multi/geometry.js`'s, for the page and OBS alike; with that scene on program, `multi.js` covers the page before anything moves.
- **A side can go on without the player camera** (`setups.camera`, the overlays' own `camera` section; never Main): `on-air.js` hides and shows what the script's `noCam` names, and touches nothing of the camera's unless it had taken it off.
- **`scene-switcher.js` is all that changes the scene by itself** (Hundred Acres; [docs/SEVERAL-WIIS.md](docs/SEVERAL-WIIS.md#what-changes-by-itself)): the player camera between games, by the picture, and **Auto overlay**, off until it's turned on, which puts on the Wiis with a set being played through `on-air.js put({ auto: true })`. A press by hand turns Auto off; `auto` never moves the dock's tab. It only leaves `Game`, `Player` and `Multi`, **no answer from OBS is never a black picture** (`code` 702 is), and **nothing cuts while a transition runs** (`obs-scene.js` `changing()`): OBS names the new scene only at its end, and a cut asked for before that starts it over.
- **Clips follow the Wii on stream**, and none is saved for 15s after a change (`clipHold()`: the buffer still holds the other game).
- `stopSide()` has to undo whatever a new per-setup module starts.

**`lib/state.js`** holds what isn't the scoreboard: the live game (`currentGameState`, `currentRawPlayers`), the clipper's counters, `lastControlStatus`, `source`. **The file documents which module writes which field — keep that current.**

### The scoreboard — `lib/scoreboard/`

**`store.js` (`ScoreboardStore`) is the one owner of live state**: the set on the scoreboard, the loaded tournament, the casters, the overlays' view settings (`bracketView`, `bracketPhaseGroupId`), the bracket section and the bracket overlay's shot (`bracketShot`, not saved), the best-of rule (`setRules`, saved) and the stats popup's sections. Every change is a command (`loadSet`, `closeSet`, `clearSet`, `detachSet`, `recordGame`, `bump`, `clearScore`, `setScore`, `setPlayer`, `setDoubles`, `setCharacter`, `setSideColor`, `switchSides`, `setOverrides`, `setTournament`, `setCasters`, `setBracketView`, `setBracketPhaseGroup`, `setBracket`, `setBracketShot`, `setSetRules`, `setStatsConfig`, `setSetStats`, `setStatsShot`, `flipGames`, `markReported`, `undo`) that bumps `rev` and emits `change` with the sections it touched. Nothing outside the file mutates state. A change worth taking back runs in `undoable()` and returns an id for `undo()`: one deep, and refused once a game, a name or the set has changed; what else was set by hand since stays.

Two decisions remove whole classes of bugs:

- **A side carries its start.gg entrant id.** `sides[0]` is the left column; `switchSides()` reverses the array, so the entrant id travels with the name. Reporting reads `sides[w].entrantId` — no "which slot is column 1 while swapped" inversion, nothing to poll.
- **The score is derived from the game list.** A Slippi game end appends a game (with the characters each side played); ± appends or removes a manual one. The per-game list a report sends can never disagree with the scoreboard, and Switch Sides flips both at once by construction.

`change` carries `recorded: true` when a Slippi game was just added: react to that, never to the number of games, because an Undo puts games back. Store events besides `change`: **`set-closing`** (the outgoing set, before anything replaces it — `closeSet()`, which `loadSet`/`clearSet`/`startCrew` call), **`set-loaded`**, **`sides-switched`**. **Every listener runs on its own** (`lib/safe-emitter.js`, which the game source uses too): one that throws is logged, and neither stops the others (the overlay channel, the save) nor comes back out of the command — a stats bug thrown out of `recordGame` used to reach the game source and leave it on the finished file, no game recorded for the rest of the session. `reportable()` answers whether the loaded set can be reported and with what. A crew battle is a set too (see Crew battles), with its own commands (`startCrew`, `crewPick`, `crewStock`, `crewApplyGame`, `crewRoster`).

- **`persist.js`** — every `change` schedules a debounced, atomic write (`lib/atomic-file.js`: temp + rename, retried while Windows holds the file) to `data/live-state.json`; `restore()` on boot. A missing, corrupt or other-version save leaves the store empty — a stale shape is worse than a blank scoreboard. The `bracket` section is never saved (re-read on boot), so a bracket refresh never writes the file. `index.js` flushes pending writes on `exit`.
- **`set-text.js`** — pure. `bestOfLabel` from `lPlacement` (works on preview sets and whether top 8 is its own phase or not) and the **rule** — `defaultLabel` until the set's loser is guaranteed top `topN`, `topLabel` from there (`topN` 0 = never, 2 = grand finals and the reset; any of Flex/Bo3/Bo5 either side), because the switch point moves with the bracket and some events run Bo3 into Bo5. **One rule per kind**: the store's `setRules` is `{ singles, doubles, autoReport }` (defaults Flex → Bo5 at top 6, and Bo3 → Bo5 at grand finals), `scoreboard.isDoubles` picks one, and a flat rule (an old save, a flat `SET_TEXT`) is the singles one (the dock's Best-of rules, `POST /api/set-rules`). **`setIsWon(label, score)`** — when a set is over by its format: BoN first to ceil(N/2), **Flex at 2–0 or first to 3** (a Bo3 that became a Bo5 at 1–1: 2–1 goes on); any other label never is. `losersMarks`: [L] on the grand-finals player from losers, both in the reset. Operator overrides always win.

### Ports — `lib/ports/port-map.js` + `lib/modes/`

`PortMap` says which side (0 left, 1 right) — and in doubles which slot — each Slippi port plays for. One chain, at each game start:

1. **Continuity** — the same ports as the last game of this set keep their mapping *and* the method that chose it. This is what makes a manual swap stick for the rest of the set.
2. **Characters** — each port's character against a reference per side: the last recorded game's characters when the ports moved mid-set, the players' DB mains at the start of a set or on a re-detect. Costume only breaks a tie between identical characters; in doubles the assignment with more hits across both sides wins.
3. **Positional** — lower port (doubles: the group holding the lowest port) on the left. Flagged amber in the dock.

`portMap.method` is `character | positional | manual`. Pure apart from logging; the caller passes the reference characters in.

**`lib/modes/index.js`** dispatches singles/doubles (`players.js#isDoubles`: 4 active players with Slippi team ids), runs the chain, and writes live characters into the store. It also reacts to the store: **`set-loaded`** clears the map and, if a game is running, re-detects at once; **`sides-switched`** flips the map and re-emits the live game. `swapPorts()` (Swap ports / `Ctrl+Shift+S`) flips the map with method `manual` and re-applies the live characters; `reresolvePorts()` (Detect ports) re-runs the chain against mains only and needs a live game. After either, games already scored the other way are `portInfo().earlier`, and the dock asks (`settleEarlier()`).

**`game-end.js` reads the winner's side from the port map at game end**, not game start, so anything corrected during the game decides who gets the point. **A game — its point, characters and `.slp` — belongs to the set on the scoreboard when it ends**, so a set loaded during game 1 gets game 1. One that ends while a load from start.gg is still in flight (`event.loadingSet`, the re-read) is **held** (`modes/index.js`) until the event service's `set-load-settled`, then recorded on the set it brought against its re-detected ports — never on the set being replaced; a hold ends at 30s or the next game start. A game that ends *before* the operator presses load is the old set's: ✕ it there on Stream sets, ± the new set's score on the Scoreboard, and Attach… its file to the new set once that's off the scoreboard. A handwarmer records nothing; an unmapped winner records nothing and says so. Doubles team colours (`MELEE_TEAM_COLORS` in `doubles.js`) go onto the sides as `color`.

### Players — `lib/players/`

- **`player-db.js` (`PlayerDb`)** — TSH's `local_players.json` format, edited in place, so it can always be handed back. Unknown fields round-trip; the app's additions are keys TSH ignores (`startggPlayerId`, `learnedMains`, `played`, `mainSetByHand`). **A player has several characters**: `played` counts sets per character, costume and name tag (`learnSet`, once per start.gg set id), `charactersOf` lists them all, and `preferredMain` is the pin (`mainSetByHand`: the first of TSH's `mains.ssbm`, `setMain`), else the most played, else the first listed. Learning never clears a pin. `knownOf` is the same as the matching weighs it; the `{}` stub and TSH's odd shapes (`mains: "{}"`, null prefix) are tolerated, not fixed. Writes are debounced, atomic, and **byte-identical to TSH's own** for unchanged records (Python's `ensure_ascii` `\uXXXX` escapes, the file's CRLF) — checked against the real 208-player file. Mains are `[displayName, skin]` (display names from `char_map`). `search` / `refOf` / `at` back the dock's Player list: a record is addressed by `ref` (its index, stable for the process) **plus its tag**, and a mismatch is a 409, so a stale search can't edit someone else.
- **`mains-learning.js`** — what each player played, from the set's game list, into the DB **when the set is over**: on a successful report, and on `set-closing`. One set in the counts, however many games. Committing the same set twice is skipped (report-then-load learns once). Never learned: handwarmers and manual games (no characters), a doubles team when it isn't clear which partner was on which port (`hands-off/evidence.js` `partners()`), a typed name with no DB record. start.gg players are upserted; typed names are only found.
- **`fill-mains.js`** — the Player list's **Fill in characters**: LuckyStats' main (by start.gg *user* id) for everyone with none, through `addCharacter`: not a pin, so the first set learned goes before it. Never a player with a character, never a tag two people share. `lookUp()` runs by itself when an event loads: LuckyStats' main and second character for its entrants, each once (`setLucky`, which the matching weighs).
- **Order matters in the event service:** `loadSet` calls `store.closeSet()` *before* it reads the incoming players' mains, so back-to-back players open on what they just played. `tests/event-service.test.js` pins it.

### Crew battles — `lib/crew/`

Two crews of 1–10 play 1v1 games; each player starts on `stocksEach` (default 4, 1–9) and the winner stays in with what they have left. Kept apart from the normal flow by construction:

- **A crew battle is a set with `crew`** (`set.crew` in the store; the rules are pure functions in `crew-model.js`). `startCrew` closes the set on the scoreboard like a load does, and `loadSet`/`clearSet` end the battle the same way — there is no separate mode flag to drift. It persists with the set (no `STATE_VERSION` bump: restore merges over `emptySet()`).
- **`scoreboard()` derives the sides from it**, so the scoreboard overlay, the port map and the dock's names need no crew branch: the score is each crew's stocks left, the name card is the player in with their own sponsor (the crew's name alone, in the tag, with nobody in — the overlay hides a blank tag), the round "Crew Battle", no best-of, never doubles. `crewView()` adds the `crew` section the side panel and the Crew battle block draw.
- **Nobody goes in by themselves.** The operator sends each crew's player in (`crewPick`), starters included. At game end (`game-end.js`, with `stocks` per port from the last frame) the winner keeps `max(1, min(carried, lastFrame))` — "SD to match" means the last frame is the truth, and a forgotten SD can't gain a stock — the loser goes to 0 and their side is unpicked. The usual checks still decide the game; a handwarmer, an unmapped winner or a side with nobody in applies nothing and sends `crew_notice` (dock only).
- **The set's commands are no-ops in one** (`recordGame`, `clearScore`, `setScore`, `setPlayer`, `setDoubles`), and `/api/player`, `/api/doubles`, `/api/players/assign` and `/api/clear-score` are 409s. `bump` (the Scoreboard's ±, the score hotkeys) is one stock for the player in. `switchSides` reverses the crews with the sides.
- **No stats and no learning**: `playerId` is null, `stats/index.js` reads no target and `mains-learning.js` learns nothing from a crew battle.
- **`saved-crews.js`** — `app/data/crews.json`, written only on the Crew battle block's Save (atomic; keyed by name in any case; tag/prefix/pronoun only — mains are looked up at start). An unreadable file is moved to `crews.json.bad`, not overwritten.
- **Roster edits are live** (`crewRoster`: rename, reorder, add, remove), but someone who has played, lost a stock or is in can't be taken off.

### Hands-off sets — `lib/hands-off/`

Sets run with nobody at the desk ([the guide](docs/HANDS-OFF.md), [the design](docs/superpowers/specs/2026-12-23-hands-off-sets-design.md)): `index.js` works out which set is being played from the characters, costumes and name tags (singles or doubles, whichever event is loaded), puts it on the scoreboard on the right ports, lets `auto-report.js` report it, clears, and does it again. **Off by default (the dock's Hands-off), and off, it changes nothing**: only `trial.js` runs, on or off, logging what it would have named beside what the operator loaded (`data/hands-off-trial.jsonl`; `node app/scripts/hands-off-report.js` sums up an event). `index.js`'s header has the states; the dock's side is in DOCK.md.

- **A set loaded or typed by hand is the operator's**: never renamed, questioned or cleared until it's reported. `store` marks a set the app named `byApp`; one named by a tap is `saved.named`, and two others starting on it is asked about too.
- **Never reported on a guess**: with no name the games are scored without one, and a run that ends waits (`data/hands-off.json`). A ± game, a game missed while the app was off, changed ports, games of the same two waiting with no name or an open question holds the report (`holds()`), and start.gg is re-read first: a result already there is never reported over. **A set won and held gives way to the next game** (`waiting[].won`): it takes no more games, and no games are named as it again.
- **`modes` asks it before a game is recorded** (`beforeGame`, `takeGame`), so friendlies and games played while a question is open never reach the scoreboard. Each entry point catches its own errors: it can't stop a game being scored.
- **`evidence.js`** (pure) gives every open set a chance, both ways round: each player's characters (every one they've been seen on, against how common it is here), costume, name tag, and start.gg's start time, beside "none of these". `match.js` (pure) makes an answer of it: 95% names (`NAME`), 97% with every game in reports by itself (`REPORT`, `unproven()`). It's judged again after every game. **Every number in it was measured on past nights: change none without `node app/scripts/match-check.js --measure` before and after** ([docs/TESTING.md](docs/TESTING.md#past-nights)).
- **A start.gg start after the first game is over is no clue**: it's the app's own. Doubles averages both ways the partners can sit, and leaves costumes out (team colours). A winners or losers final won as a Bo3 waits for Report (`maybeLonger()`): half of them were Bo5.
- **A set over on start.gg before these games ended isn't theirs** (`tooLate()`, an old list): `misnamed()` takes the app's own name off and keeps the games, never a name given by hand.
- **A game the event can't have** (four people on a singles night) is `taking: "other"`: not scored on anything the app runs.
- **A set on our start.gg stream settles two that fit only when somebody put it there** (`bracketOps.markedByHand`): loading a set marks it too, and that would be the app reading its own answer.
- **Nothing is a match until Start tournament is pressed, and everything is after it** (`setups.begun`, one for every Wii, kept in `data/setups.json` with the tournament it's for). Before it, only a set loaded by hand is scored; a game just before the press holds that pair's report (`justBefore()`). Friendlies are only ever the operator's word.

### The event — `lib/event/`

**`event-service.js` (`EventService`)** owns the loaded start.gg event:

```
short link → this week's tournament → its singles/doubles event   switchEvent(kind)
event → phases → phase groups → every set, as bracket graphs     loadEvent / refresh
graphs → the picker, playable sets first                          openSets()
one set, re-read fresh → enriched from the player DB → the store  loadSet(setId)
```

- **Reads only, budgeted in the background.** The graphs refresh on a timer through the bracket's lane of `startgg.backgroundQuery()`, every 15s (slower when a poll had to read groups whole, paced to 8 requests a minute; never past 90s); a completed phase group is read once.
- **A poll asks only what changed** (`_pollOnce`, start.gg's `updatedAfter`: strictly after, on start.gg's clock, never the PC's), and reads a group whole when that can't be the whole story (the cases: BRIDGE-API.md `/api/sets`). Under `phaseGroup`, not `event.sets`: start.gg marks `event` cacheable for 60s. The operator's presses go straight out; a generation counter drops a refresh in flight for the previous event.
- **Every read falls back to start.gg's keyless web endpoint**, so the dock works without a token.
- **The loaded event is part of the store** (`tournament`), so it survives a restart and reloads on boot.
- **`loadSet`** re-reads the set (and still loads, with a warning, when it can't), fills pronoun and main from the DB (pinned → most played → listed), and upserts new start.gg players. While it's out, `loadingSet` is true; `set-load-settled` says it's over (see game-end above).
- **No stream queue of our own.** The series picks whatever set is playable, so the picker sorts playable (both entrants known, not started) first, then live, then waiting; and the stats pre-fetch the next playable sets' players. A set a TO put on our start.gg stream leads the ready ones in the dock.
- **start.gg goes blank when a bracket starts** (40–80s with 7 players, measured): a group that had sets and reads as none keeps its last list (`rebuilding`, up to 5 min) and is read again in 15s. Then every set comes back renumbered (`preview_…` → numbers; a TO's reset renumbers again), and **the set on the scoreboard follows its match** — same letter, same two entrants (`set-model.findSameMatch`; a preview set falls back to the pair alone) — to the new id with its games kept (`store.relinkSet`, `set-relinked`). Only after a whole, clean read.
- **A press shows before start.gg's lists do** (`afterAction`): Report, Start and the bracket card's presses are laid over the reads until a read started after the press agrees, or 2 min pass, and the event is polled again 4s and 12s later. **A report moves its winner and loser on at once** (`_advance`, by start.gg's own edges: placement 1 its winner, 2 its loser; never a DQ'd loser, and a GF reset only when the losers side won), so Up next shows the next set ready the moment it lands, and takes the sets start.gg's `reportBracketSet` answers with (a **list**: the set and the ones it changed). `tests/event-service.test.js` pins all of it.
- **A tournament picked in Your tournaments replaces the short link** (`pickTournament`, `tournament.picked`, saved; BRIDGE-API.md `/api/tournament`); `_resolveTarget` is the one place that reads it.
- **The dock is told when the picker changes** (`sets:changed`) and fetches `/api/sets` again; its own 90s poll is only a fallback.

**`bracket-ops.js`**: the dock's **Run the bracket** (DOCK.md). **The set on the scoreboard is reported from the Scoreboard only.** Each set loaded goes on our start.gg stream (`markOnStream`); a preview set's mark waits for its real id.

**`event-target.js`** — pure: `normalizeBrackets`, `pickEvent` (exactly one event must contain all of a kind's keywords — **ambiguity is refused, never guessed**), `sameEvent`, `normalizeEventUrl`. The short link is resolved by `startgg.resolveShortLink()` through start.gg's **web redirect**, by hand (`maxRedirects: 0`), because the API returns `null` for a short slug. The event is looked up, not appended: a renamed event under a stale slug loads as an empty bracket with no error anywhere, so `fallbackSlug` is used only when the lookup can't run, and that sets a `warning`.

**`bracket-model.js`** — pure: a phase group's sets → a graph built from start.gg's own edges (`slots.prereqType/prereqId/prereqPlacement`), never from seed math. Losers rounds are negative and need not start at -1; **a bye is an edge to a set that isn't in the list**; the reset is the set whose two slots both come from the GF (start.gg deletes it once GF 1 is won from winners); preview (unstarted) sets carry edges and `lPlacement` too. `selectView(graph, view)` for `winners | losers | top8 | top16 | full` — Top N is the sets whose `lPlacement ≤ N−1`, plus GF.

**`bracket-feed.js`** publishes one phase group into the store's `bracket` section (the dock's pick, else the on-air set's group, else the furthest running): all five views, the **pages** (cut with the overlay's own `layout.js` `paginate`, required from Node and cached by structure, so the dock and every source agree and a score bump doesn't recut) and **Up Next** across every group. **`bracket-director.js`** owns `bracketShot` (not saved): the tour's clock, a held page or the Board camera; a view or group switch opens on the action page, **held unless it was touring** (the camera never starts touring behind the operator). Both sections' shapes and rules are in [docs/BRIDGE-API.md](docs/BRIDGE-API.md). **`set-model.js`** — pure: `loadPayload` (what loading a set puts on the scoreboard; the [L] fact comes from the graph) and `pickerList`. **`queries.js`** — the GraphQL, shared with `scripts/capture-startgg.js` so fixtures carry exactly the fields the app reads; sized against the 1000-object ceiling (measured: a finished singles set is 29 objects, doubles 33 — 40 a page was refused on every full bracket), `PAGE_SIZES = [28, 14, 7]`.

### start.gg — `lib/startgg-client.js`

**The only module that talks to start.gg**, which is the invariant worth keeping: two would mean two places handling token expiry, rate limits and timeouts. All GraphQL goes through one `_gql()`:

- **Reads marked `fallback: true` re-post to `www.start.gg/api/-/gql`** (keyless, TSH's headers) on no token, 429, 5xx or a network error. **Mutations never fall back** — they must carry the operator's token.
- **`backgroundQuery()`** — the budget: waits while the last 60s hold `BACKGROUND_BUDGET` (50) requests, and stands down 30s after a 429. **The bracket's reads have a lane of their own** (`lane: "bracket"`, used by `getEvent`/`getPhaseGroupSets` in the background): their own queue and `BRACKET_BUDGET` (65), so a stats crawl can't hold up Up next and neither can crowd out a report. The operator's calls (report, start, switch, load) are never delayed, so stats and refreshes can slow each other down but can't make a report fail. **An operator's event load reads four pages at once** (`_loadQuery`; four groups side by side in `_readGroups`), and past `BRACKET_BUDGET` goes to the keyless endpoint, so a hundred-page event leaves room for a report. Timed reads stay one at a time.
- start.gg's 1000-object refusal is flagged `complexity: true` so a caller splits instead of reading it as empty. `getPhaseGroupSets` sizes the next page from the refusal's own count ("actual: N") and **keeps the size that fit per group**, so a big bracket isn't refused once per refresh.
- `resolveShortLink()` is deliberately neither GraphQL nor gated on the token.
- **`myTournaments()`** (Your tournaments): with a token, `currentUser.tournaments` (the keyless endpoint can't answer `currentUser`). Without one, through the LuckyStats login's relay (`setRelay`, wired in `index.js`): LuckyStats' `companion/startgg` runs **only Lucky Stats Live's own operations, by name** (`TournamentsQuery`, …; our own queries can't go through it), and its list has no dates, so they're read keyless in one aliased batch by slug.

### The LuckyStats login — `lib/luckystats-account.js`

**Log in** (the dock's Accounts and folders) is Lucky Stats Live's PKCE browser login, answered on a one-shot server on **127.0.0.1** (remote address, host, `state` by `timingSafeEqual` and the code all checked). The `l7u_` key goes in `data/settings.json` and is what uploads and the start.gg relay use (else `LUCKYSTATS_UPLOAD_KEY`). Login and logout are refused while an upload is using the current key. The flow on the dock: DOCK.md.

### Reporting and starting — `lib/server/`

- **`report-set.js`** — `store.reportable()` → the winner's `entrantId` plus every game's winner as `gameData` (winners only — no stages or characters; start.gg has no score field without game data). Refuses with no token, no set, a preview set, or a tie. By hand the dock confirms first, and warns when the set isn't won yet; Auto-report (below) sends it after its countdown. A success (`setups/create-setup.js` `report()`) learns mains, reloads stats, and shows the set reported in the bracket at once (`event.afterAction`).
- **`auto-report.js`**: the dock's **Auto-report** switch (DOCK.md). The first Slippi game recorded on a start.gg set starts it, and a Slippi game that wins it by its best-of (`setIsWon`) reports it after a **5s countdown**, through `reportCurrentSet` like the Scoreboard's Report, so learning and the upload follow. Only a Slippi game being recorded sets it off, never a ± or an Undo; anything that changes the result calls it off; once per load (`scoreboard.reported`, saved with the set). Pinned in `tests/scoreboard-store.test.js`.
- **`live-score.js`**: the score on start.gg during the set, for every Wii at once, with Auto-report or hands-off on. It's a report with no winner, which leaves the set in progress; the game that wins the set is left to the report. **A score of ours stays only while its set is on a scoreboard, in hands-off's waiting list, or reported**; otherwise it comes off after 10s. Off is a `resetSet` (start.gg ignores an empty game list), so it's only sent when start.gg still shows the set in progress with exactly our score, and **every report goes through `reporting()`**, which waits out a reset that's on its way: it would wipe the result. A reset leaves `startedAt` behind, so `openSets` ignores it on a set that isn't live. `tests/start-set.test.js` pins it.
- **`start-set.js`** — start.gg's `markSetInProgress`. `canStart` only for states **1** (created) / **6** (called). **`evaluateStartability()` is synchronous by contract**: it answers from a per-set-id cache and schedules the one lookup in the background — a query per 2s tick would spend 30 of start.gg's 80-per-60s on a value that changes twice a set, and reporting would be the first thing to break. The first tick after a load reads "Checking start.gg…". A failed lookup is asked again after 15s — a reload of the same set is the same id, so it would never miss the cache. Not fired from game 1 unless the operator turns Auto-report on (`auto-report.js`): a mis-loaded set would be marked; handwarmers record nothing, so never start one. `tests/start-set.test.js` pins the caching.
- **`set-gate.js`** — the refusals both share (no token / no set / preview set), so the two buttons can't disagree about what a real set is.
- **Preview sets** (`preview_<phase>_<round>_<n>`) are what an unstarted event's sets are; they can be loaded and shown but never started or reported from the Scoreboard. When the TO starts the bracket, the set on the scoreboard moves to its real id by itself (see The event).

### The overlay channel and runtime

**`lib/overlay/channel.js`** — Socket.io namespaces `/overlay` and `/dock`: `state:full` on connect and on request, then one `state:patch { from, rev, ops }` per tick (whole top-level sections); a client whose rev is behind `from` missed one and sends `state:resync`. The feature modules emit their own event names through `ctx.io` and `RELAY` maps each per namespace; an event with no entry goes nowhere, and nothing is sent on the default namespace. The events, which are sticky, and the patch rules are in [docs/BRIDGE-API.md](docs/BRIDGE-API.md).

**`overlays/shared/overlay-client.js`** is every page's runtime: `Overlay.connect({ tag })` → `ov.select(path, fn)` (runs only when that path's JSON changed, so a casters edit can't re-animate the scoreboard), `ov.on(event)`, `ov.ready`, and the helpers (`h()`, `icon()`, `fitText()`/`fitGroup()`, `squeeze()`, `param()`, `reveal()`; [docs/OVERLAYS.md](docs/OVERLAYS.md)). **The page fades in by itself** (`body` at opacity 0 until `.ready`; `highlights.js`, which never connects, calls `Overlay.reveal()`). **A theme switch reloads the page**, not a stylesheet swap: the old pack's tokens and fonts would linger and every measured fit would be stale (`highlights.js` hears it through `Overlay.followTheme()`). The state mirror has no DOM, so `tests/overlay-patch.test.js` runs the same file under Node.

**Motion is the layout's, never the pack's.** `overlay.css` holds the curves (`--ease-out` for arriving **and** leaving, no `--ease-in`) and `Overlay.motion.ease()` reads the same ones. **`--motion-tempo` (3; the sandbox uses `TEMPO_FALLBACK`, 1.5) sets the speed of all of it**: every CSS duration is `calc(… * var(--motion-tempo))`, every script duration goes through `Overlay.motion.ms()`; dwell times ignore it. **Every show/hide goes through the helpers** (`swap`, `draw`, `reel`, `presence`, `glide`, `motion.pose`; each in OVERLAYS.md "Motion helpers"), and every pose goes through `Overlay.motion.play()`. **Chrome composites no animation with a `blur()` in its filter**, so `play()` gives the blur its own animation; `el.animate()` with a pose puts the whole move on the main thread. `tests/overlay-motion.test.js` pins them.

**`lib/server/overlays.js`** — `PAGES` (url → file) and the `/o/` + `/assets/` mounts (plus `/assets/luckystats/` → the saved luckystats images); `resolveOverlayPath()` is the same table the tests resolve through. **Every url a page uses is absolute** (`/o/shared/overlay.css`), so a source works with or without a trailing slash. **Every overlay stylesheet sits exactly one level under `/o/`**, because a theme pack's `--logo-url` is resolved against the stylesheet that uses the `var()` (see Theme packs).

### The dock — `app/public/dock/`

**Pages of movable blocks** (Live, Break, Bracket, Prep, Wrap up, and Bair's Soon), a page set for each series, shared by every device and edited from the dock (`lib/dock-layout.js`, `app/data/dock-layout.json`). Fed by the `/dock` namespace's state plus `status`. `blocks.js` (pure: the catalogue, the shipped pages, `nextStep()`; loaded by the page, the app and Node alike) · `pages.js` (where blocks go, editing) · `dock.js` (draws every block, by id). **How to add a block, what each one does and every rule are in [docs/DOCK.md](docs/DOCK.md): read it before touching the dock.** What bites from anywhere:

- **A block is one node, moved between pages and the shelf.** Look its parts up by id, never by where it is; never copy it. A new one goes in `BLOCKS` **and** as a `<section data-block>` in `index.html`.
- **Send someone to a block with `openBlock(id)`** (`data-open`, `openKey()`, a health fix's `open-block`): which page it's on is the operator's choice.
- **What needs an answer goes in the lines under the header** (problems, Report, the countdown, Clear set, a changed name, late ports), which are on every page, never in a block. `confirmIn()` asks it, and hands the keyboard back.
- **No `innerHTML`** (nodes built with `Overlay.h()`), and **every renderer is wrapped in `guard()`**, so one that throws is logged instead of freezing the dock. `tests/dock-static.test.js` checks every id the scripts look up and every route they call.
- **An open dock reloads itself after an update** (`build`, `lib/server/dock-build.js`), unless `pages.unsaved()`: a new form or draft must count there.
- **A layout that depends on a box's width is a container query on it** (`@container strip`, `@container dock`), never a class set from script.
- **Every key has a `title` that says what it does**, and why when it's off: What's this? reads it out.
- **Input survives pushes**: a name being typed isn't overwritten mid-word, nor its block moved (Escape sends nothing); the casters are a draft until Put on stream; the clipper form latches dirty.
- **A tag or prefix changed on the Scoreboard asks whether it's the same player**; Different player unlinks the set (`store.detachSet()`). Capitalisation alone doesn't, nor does an edit in the Player list. **Start and Report exist only for a set loaded from start.gg** (`setId`).
- **A copied key is a proxy** (`data-proxy`): it presses the real key, and `syncProxies()` copies its state once per push (`afterRender()`), so there is one handler and one set of rules.
- **A field's own keydown handler goes after `autocomplete()`** and skips a `defaultPrevented` key, or Enter on a suggestion also commits the typed text. Tooltips are the dock's own (`#tip`): OBS's dock browser cuts native ones off.
- `localStorage` is wrapped (it can throw); fonts are self-hosted (venue Wi-Fi). `lan-urls.js` lists **Tailscale (`100.64/10`) first**: it survives a venue network change and guest Wi-Fi client isolation.

### Hotkeys — `lib/hotkey.js`

Global via `uiohook-napi` (native, required lazily). Defaults: `Ctrl+Shift+S` swap ports, `Ctrl+Shift+X` switch sides, `Ctrl+Shift+1`/`2` a game to left/right, `+Alt` takes one away, `Ctrl+Shift+0` clears the score, `Ctrl+Shift+G` puts the stats popup up or down, `Ctrl+Shift+C` saves a clip, and the clips playing: `Ctrl+Shift+,`/`.` back and on through the queue, `Ctrl+Shift+-`/`=` slower and faster, `Ctrl+Shift+/` normal speed; `Ctrl+Alt+3`/`4`/`5`/`6`/`1`/`2`/`0` change the Bair channel (Gameplay, Player TV, Bracket, Casters, Replay, Starting Soon, Den), `Ctrl+Alt+7`/`8`/`9` the player TV's cameras (both, left, right), `Ctrl+Alt+R` the room camera. `airMain`, `airSide`, `airSide2` and `airSide3` put a Wii on stream and have no chord until one is set. Three rules, each a way a global key goes wrong at a desk: **modifiers match exactly** (`Ctrl+Shift+Alt+1` isn't also `Ctrl+Shift+1`); **a held key fires once** (Windows auto-repeats keydown with no keyup); **no chord without Ctrl, Alt or Win** (the hook sees every keystroke on the machine and still passes it to the focused app). A bad or clashing `HOTKEYS` entry is reported and left unbound, never thrown. If the module won't load, single keys in the app's own terminal (`s x 1 2 q w 0 g c`, `, . - = /` for the clips playing, `3 4 5 6 r b d` for the Bair channels, `7 8 9` for the player TV's cameras and `o` for the room). Each press logs `[hotkey] …` with the resulting score — the operator is looking at OBS, not the dock. In a crew battle ± is a stock for that side's player in (the log names them) and clear-score does nothing. `installHotkeys` returns `{ mode, bindings, errors }` for the dock's Hotkeys block and its key hints.

### Control status — `lib/server/control-status.js`

The dock's status: health (`startgg` from the event service's last read, `slippi`), the port map and how it was chosen, the current set (report/start gating), the clipper, OBS's health (`obsHealth`, below), and the tournament and token state preflight reads. A field nothing reads doesn't belong — the scoreboard reaches the dock as state. Everything is local — **no network call in a rebuild**. Rebuilt every 2s and on demand; concurrent `refresh()` callers share one in-flight rebuild, and `refresh()` never rejects. The object's shape is written once, in `compose()`, used for both the startup seed and every rebuild — a new field goes there and nowhere else (`tests/control-status-shape.test.js`).

### OBS health — `lib/obs-health.js`

The dock's **OBS · Streaming · Rec · Audio** lights and the problems bar ([docs/DOCK.md](docs/DOCK.md) lists what's flagged). `obs-client.js` gathers (one socket, open while **Watch OBS** or the clipper is on: a 3s poll, the `InputVolumeMeters` event, each input's mute and volume, this app's browser sources); `obs-health.js` (pure) judges, `evaluate(obs.health(), { setLoaded, gameLive, gameSince, pages }, now)` → `{ lights, issues }`, on control-status's 2s tick. `tests/control-status-shape.test.js` pins the rules.

- **Every timed rule waits out a grace** (`GRACE`): each condition is normal for a moment. **Meters are levels before the mute**, so mute and volume are checked on their own.
- **An overlay that didn't load:** each page sends `auth.page` (`channel.pages()`), and an OBS browser source of this app with no page after 15s is flagged with **Refresh** (OBS's own refresh of the page). A source set to shut down while hidden counts only while it shows. `overlay-rescue.js` presses that Refresh itself, up to three times (a refusal while OBS is opening or changing scene collection isn't one of them).
- **Every request to OBS goes through `obs-client.js` `_call()`**, which gives up after 8s (30s for the scripts) and when the socket closes: obs-websocket-js never settles a request a frozen OBS doesn't answer, and one left waiting held up the channel change until a restart.
- **Close OBS from the dock** (`obs-close.js`), not with its X: Source Record can freeze an OBS that closes, or changes scene collection, with the clip buffer running. Our Close guard plugin prevents both, however it's closed ([docs/OBS.md](docs/OBS.md#close-guard)). The buffer comes back on at the next connect, by a mark in the filter's settings.
- **`picture-watch.js`** screenshots the game and camera inputs the OBS scripts were given (160×90, every 5s, one at a time) for black and frozen pictures. A fix is an `issue.fix` action, handled in the dock's `OBS_FIXES`.

### The Wiis — `lib/console/`

**Settings → Wii → Wiis** lists the Wiis on the network: **Use** on one has the app's own link connect to it and **our own player** draw it (`setup.player`). **Use the Slippi Launcher instead** turns both off for every Wii: the Launcher connects, and its console mirror is the picture. **Wii network** is for a Wii that isn't found: how they reach this PC (direct cable over Windows ICS, or a router or switch), where each one is, and the static address to type into Wii Network Tools. Both in full, and why: [docs/WII.md](docs/WII.md).

- **The network card never connects to a Wii**: it only hears Nintendont's `SLIP_READY` broadcast (UDP 20582). **A Wii takes one client**: the link or the Launcher, never both.
- **SLIP_READY carries the Wii's built-in Wi-Fi hardware address, even on a USB adapter**: on the wire the adapter's own address answers, so a router reservation needs the adapter's.
- **`players.js` runs one player per Wii that uses it**: a program of its own, started again after every game. It outlives the app during a game (`running.json` finds it again) and ends with it between games, so nothing else may start or stop one. **A game's last picture is held 3s after it** (`HOLD_MS`, the plugin's own), and what changes at a game's end changes over that: never on the app's word that a game ended or began, which is seconds off the picture. A Wii's mirror and player sources are both in OBS: `on-air.js` `inUseOf()` says which pair is in use, and the other stays off.
- **The connections and the files are a program of their own** (`wii-keeper.js` running `wii-engine.js`, through `wii-keeper-client.js`), so a game goes on over an app restart. `wii-link.js` only decides. A file the program loads goes in `wii-keeper-build.js` `FILES`, or an updated app goes on with the old code.
- **The link writes the files the Launcher would, where it would**: a Wii's games go to the folder of the setup with its nickname (`manage.setupOf()`), and nothing that reads them may care which wrote them. A game goes on in the same file when the program is started again (`wii-writer.js` `resume`, `data/wii-link-live.json`): our player follows that file, so never start a second one for it. `app/scripts/fake-wii.js` stands in for a Wii (`tests/wii-link.test.js`).

### Port reclaim — `lib/port-guard.js`

`EADDRINUSE` on `BRIDGE_PORT` is the normal restart case (a window left open, a crash that left node running), so the new process takes the port back itself — wired in `lib/server/app.js`.

- **Identity gate.** It only kills a process that answers `GET /api/identity` with `{ app: "slippi-bridge", pid }` (the identity string is kept from the bridge era on purpose). An unidentified occupant is reported and left running — killing an unrelated program would be far worse than refusing to start.
- An occupant that answers as the app but reports no pid is refused, not hunted for with `netstat`.
- **Retry is bind-driven**: Windows releases a killed process's socket asynchronously, so `waitForPortFree()` polls by binding a throwaway server. One attempt only.
- The `listening` log is a `httpServer.once("listening")` handler, **not** a `listen()` callback: a failed `listen()` leaves its callback attached, and the retry would log twice.

### Handwarmer detection — `lib/handwarmer.js`

A weighted score ≥ 2 = handwarmer: each player's `totalDamage < 150` (+1/−1), LRAS end method 7 (+1/−1), both players > 1 stock in the last frame (+2), duration < 60s (+1). If `stats.overall` is empty, returns `false` (no vacuous-truth positives).

- **Score-only suppression:** characters still update; no game is recorded.
- **Rage quit:** LRAS + not a handwarmer + a valid `lrasInitiatorIndex` → the point goes to the other side (in doubles, someone on the other team by `teamId`, not the quitter's partner).
- Every game end prints one `[handwarmer]` line with the per-check deltas and the verdict.

Gotchas (do not regress): use `totalDamage`, not `totalDamageDealt`; read stocks from `getLatestFrame()`, not `stats.stocks` (empty on LRAS); in doubles **don't `filter(Boolean)` `lastFrame.players`** — that drops null dead-player entries and leaves only the winners, falsely flagging every doubles game (use `p?.post?.stocksRemaining ?? 0`); `killCount` is unreliable in 4-player games, so that check is singles only.

### Reading the live game — `lib/game-source.js`

`createFolderSource(config, detector?)` polls its setup's folder (Main's is `SLP_FOLDER`) every 500ms (a `knownFiles` set ignores files present at startup, but for a game that's still on: a restart mid-game still scores it — **`fs.watch` is not used**, it misses new files on Windows/OneDrive paths) and emits `game-start` (`rawPlayers, stageId`), `game-end` (`{ winnerPlayerIndex, isHandwarmer, stocks }` — `stocks` is each port's last-frame count, `stocksByPort()`, for crew battles) and `highlight`. Which port won is the pure `pickWinner()` (GAME!, RESOLVED — how most doubles games end — then a last-frame stock fallback), pinned by `tests/game-winner.test.js`.

- **A finished file is let go before `game-end` is emitted**, and the emitter is a `SafeEmitter`: nothing a listener does can keep the watcher on that file.
- **One `SlippiGame` per file, not per tick**, so `processOnTheFly` parses only appended bytes (~4× cheaper across a game) — what makes a 500ms conversion scan affordable.
- **The parser can be poisoned, and it's guarded.** A live `.slp` has `rawDataLength = 0` in its header until Slippi closes it. A file whose header already declares its full length while bytes are still arriving (a finished replay landing via OneDrive sync) makes `iterateEvents` leave `readPosition` past EOF permanently: no `game-end`, the rest of the set unscored. `game-source.js` compares `readPosition` with the file size each tick and rebuilds the parser when it's past EOF; there's also an `errorStreak` rebuild after ~5s of read failures.
- **A file that stopped growing with no game end is let go once a newer one is beside it** (5s, `abandonIfStale`), also when it was cut partway through a record, which the parser never gets to the end of: held on to, that Wii went unscored for the rest of the night.

### Combo clipper — the clip feed (Source Record)

Detects notable combos **live, mid-game** and asks OBS to save a clip, so it exists by the time the point is over (the buffer only holds the last N seconds, so a scan at game end is too late). **OBS's own replay buffer isn't used.** Clips come from the **clip feed** ([docs/CLIP-FEED.md](docs/CLIP-FEED.md)): a scene, "Clip Feed", of the game and the two player cameras and nothing else (`lib/clips/feed.js`, built by `app/scripts/clip-feed-obs.js`), with Exeldro's **Source Record** filter keeping a 15s buffer of it, the game's sound only, whatever is on air. So a clip is the same picture in either series, and anything showing one crops the game and each camera out of it.

**Pipeline:** `game-source.js` → `combo-detector.js` (pure, no clock) → `clip-recorder.js` (cooldown, per-game cap, save delay, the recent ring) → `obs-client.js` (`saveClip()`: Source Record's `replay_buffer_save` vendor request, then the path from `replay_buffer_saved`; **the only module that talks to OBS**; lazy connect with backoff, never throws upward, `getStatus()` and `health()` synchronous; **OBS loading another scene collection is a fresh connect**: `onConnected` handlers run again with `{ collection: true }`, because each event has its own collection and OBS sends no `InputRemoved` for the old one's sources) → the clip library (`lib/clips/library.js`, `app/data/clips.json`) → `slippi_clip_saved` → the dock and the side panel's toast. Clip errors go to the dock only, never the broadcast. Saving by hand (`Ctrl+Shift+C`, **Save clip**) is the same chain with no combo and no toast. Playback (two media sources taking turns, "Clip Feed · Clip" and "Clip Feed · Clip B", `lib/clips/clip-tv.js`, one engine for both series; the bank, Clip playback and speed) is in CLIP-FEED.md.

- **No status request in Source Record**: whether the feed records is read from its filter's settings (`GetSourceFilter`; a setting at the plugin's default isn't returned, so a missing `replay_buffer` is off and a missing length is 5s).
- **`slippi_clip_saved` carries the attacker.** slippi-js's `conversion.playerIndex` is the player who got **hit**; the attacker is `lastHitBy`.
- **The buffer is 15s and so is the combo** (`feed.js` `SECONDS`, `combo-score.js` `WINDOW_SEC`; the operator's call 2026-12-17: cap the combo, don't lengthen the buffer). Moves over 15s before the kill aren't scored, and `tests/combo-detector.test.js` fails if the window outgrows the buffer. `saveDelayMs` (~2.5s) still comes off the buffer's reach, so a combo that started 12.5–15s back can lose its first hit or two.
- **What clips** is the combo score at **Clip combos from** (`clipGrade`, Solid 10.5 by default) or **the old limits** (`clipRule`), both in `lib/combo-score.js`, judged after the same clauses (`judgeMoves`) on slp_combo_finder's run (`lib/combo-finder.js`). The clauses, the score's terms and the measurements: CLIP-FEED.md "What clips" and [docs/research/combo-detection.md](docs/research/combo-detection.md) §8. **Check any change on the stream PC's ~2,100 tournament replays** (`Documents\Slippi\slp files`) through the live detector. The `[clipper] Combo by …` log is the operator's only feedback on the rule.
- **Singles only, upstream and unfixable:** `getSinglesPlayerPermutationsFromSettings` returns `[]` unless 2 players, so `stats.conversions` is empty in doubles. The dock says so.
- **Settings**: `DEFAULTS` → `config.CLIPPER` → `clipper-settings.json`, merged per key, validated and clamped (values come from a browser form), written atomically.
- **Tuning:** `app/scripts/clip-score.js` ranks a folder by the score; `clip-rate.js` rates kills good or bad in Dolphin into `app/data/clip-labels.csv`. Both and ComboDetector call the one `scoreInGame()` (`limitsInGame()` for the old limits), so they can't disagree.

### Stream-set replays — `lib/replays/`

Replay Reporter for Slippi's job (github.com/jmlee337/replay-manager-for-slippi), for the sets played on stream: each set's `.slp` files and a `context.json` in **Replay Reporter's own format**, as one folder, copied to `REPLAY_ARCHIVE_FOLDER` and uploaded to LuckyStats.gg, whose importer reads exactly what Replay Reporter writes. **The modules, the format's rules, the upload protocol, Stream sets, and what's unverified until the first live use are in [docs/REPLAYS.md](docs/REPLAYS.md): read it before touching `lib/replays/`.** What bites from anywhere:

- **Each game remembers its file.** `game-source.js` adds `replay: { file, startMs, lastFrame, stageId }` to `game-end`, and `game-end.js` adds each side's ports with what each played, read from the port map at game end like the winner; `switchSides` reverses it with the characters. A ± game has `replay: null`; a handwarmer records nothing, so its file never joins a set.
- **`uploader.js` is the only module that sends uploads to luckystats.gg** (`Authorization: Bearer <LUCKYSTATS_UPLOAD_KEY>` + `X-App-Id: replay-reporter`). The idempotency key and digest are journaled in `data/stream-sets.json` before the request, so a restart resumes the same upload.
- **`archive.js` copies, never moves**: `SLP_FOLDER` is Slippi's. `context.js`'s rules are pinned by `tests/replays.test.js`. Nothing reaches the broadcast.

### Side panel stats — `lib/stats/`

The side panel's player cards, head-to-head and Just Finished. A head-to-head goes wrong quietly: start.gg refuses any response over **1000 objects** (a refusal read as "no sets" loses them), and `user.events` is only the account's own events (ZODD-01's reaches 276 events back to 2023, against 2,275 sets back to 2015).

- **`queries.js`**: sized against the ceiling; `idList()` refuses anything that isn't a positive integer. **`set-history.js`**: every set a player has played (`Player.sets`), saved to `stats-cache/player-<id>.json` and topped up; a refused page is re-read at half size, never counted as empty.
- **`normalize.js`** (pure): **find the opponent by id, the other side is the player** (old-tag sets carry the *old* player id); **read both histories, union by set id**; Melee singles, finished, not DQ'd, with a winner. The reference records it was checked against are in BRIDGE-API.md `player_stats`.
- **`index.js`**: driven by the store, a generation counter drops late answers. **Singles only** (a doubles set or crew battle has no pair); no token: `enabled: false`. **Every async path ends in a catch**: the app only logs a rejection nobody hears (`[bridge] Unhandled rejection`), but the pair never loads and `player-stats.test.js` dies with it; a shape it didn't expect is `error` (`failPair`) and retried.
- **`luckystats.js`** (the only module that talks to luckystats.gg, Bearer `LUCKYSTATS_KEY`): **it takes start.gg USER ids, not player ids, and a player id isn't refused, it answers with someone else** (ZODD-01's 1097 is "Captain Crunch"), so `normalize.luckyFromResponse` places each answer by its `startggUserId`, never by position. **Where the two overlap, start.gg wins** (luckystats' head-to-head undercounts; the win probability is `glickoOnly`). The advanced ratings (`plus`) are **only ever shown as a plain sentence**, never by name. Images only from luckystats' own hosts, rasters only, saved into `stats-cache/luckystats/` (`/assets/luckystats/`): no source loads from the web.

### The stats popup — `lib/set-stats/` + `/o/set-stats`

After a game, the game just played against the set so far; once the set is won, the wrap-up. Each counted game's `.slp` is read off the main thread (`worker.js`, which reads hands-off's missed games too), `set-view.js` (pure) builds `setStats`, `director.js` puts it up and down (`statsShot`), the dock's Stats blocks set `statsConfig`, and `/o/set-stats` draws it. **The pipeline, the art packs and portraits, the layouts and their motion, and the rigs are in [docs/STATS-POPUP.md](docs/STATS-POPUP.md): read it before touching `lib/set-stats/` or `overlays/set-stats/`**, and [docs/research/melee-stat-accolades.md](docs/research/melee-stat-accolades.md) before adding an accolade or a story. What bites from anywhere:

- **Singles sets loaded from start.gg only** (`index.js hasStats()`): doubles, crew battles and a set with no `setId` have no stats, their replays are never read and their games start no automatic show.
- **A view that can't be built publishes none** (`set-view.js unavailable()`, never the last one, which may be the previous set's), and a popup that's up comes down (`dropIfEmpty`).
- **The Players bar draws it too** (a full-frame `<iframe class="stats-frame">` in `/o/scoreboard/players`; `?stats=0` leaves it out for a scene that keeps `/o/set-stats` as its own source). Never both, or it draws twice.
- **Every wait is a timer, never an animation's promise**: a source that isn't painting never finishes an animation, and an awaited exit would leave the popup up forever.
- **The art isn't in the repo** (Settings → This PC → Art packs downloads it into `overlays/assets/packs/`), except the VS screen pack, committed upscaled 2× (`packs/full/`): a newer release in the dock's Download all replaces it with the low-res art, and `git checkout -- overlays/assets/packs/full` puts it back.

### Overlays — `overlays/`

All pages load `/o/shared/overlay.css` and `/o/shared/overlay-client.js`; the bracket and highlights also load `/o/shared/atmosphere.css` (the title bars' light, grain and vignette — theme tokens only, loaded between `overlay.css` and the page's own stylesheet). The stream PC runs OBS 33.0.2+ (Chromium 150), so pages may use newer CSS (Known Gotchas). **An element's own placement is the individual `translate`, `scale` and `rotate` properties, never `transform`**: every animation (the CSS entrances, `swap()`, `presence()`, `play()`) moves `transform`, which applies on top of them, so a centred pill keeps its `translate: -50% -50%` through any entrance. Multi-line text is balanced (`text-wrap-style: balance` on `body`). **One token per colour**: a wash at an alpha is `rgb(from var(--text-color) r g b / 0.3)`, never a `-rgb` twin to keep in sync. **An element with its own `filter` sets `--enter-filter` to that filter**: a `blur()` against a different filter list can't interpolate and flips halfway. Entrances stagger by `--enter-order` × `--enter-stagger`, set per page.

- **Scoreboard** (`/o/scoreboard`, `/o/scoreboard/players`), **Casters** (`/o/casters[?i=N]`), **Bracket** (`/o/bracket[?view=]`, `?view=upnext`), **Highlights** (`/o/highlights`), **Several Wiis** (`/o/multi`) and **Side panel** (`/o/side-panel[?panel=<id>]`) are each in [docs/OVERLAYS.md](docs/OVERLAYS.md): read it before touching one. What bites from anywhere:
  - **`bracket/layout.js` is pure and loaded by the page, the dock and Node alike**, so all three agree on the pages. Nothing pans: a view that doesn't fit at the legibility floor (`layout.VIEWPORT`) is pruned, then paged.
  - **Highlights is decoration only** and reads no state; its `:root` geometry must equal the OBS source transforms (`?guides=1` outlines each measured hole).
  - **The side panel's card rules are `overlays/shared/side-cards.js`**, which Bair's screen card runs on too: a rule changed there changes both (`tests/side-panel.test.js`). Stats are oriented by start.gg player id against each column *now*, so Switch Sides needs no refetch. A card that can't be populated never comes on, and no stats card shows while the popup is up. Every card with luckystats data carries "Powered by LuckyStats.gg" and the clover (the endpoint's condition). `fitText()` is synchronous: call it after the node is in the document (`rAF` never fires in a source that isn't painting).
- **Bair Necessities** (`/o/bair/*`): a page family of its own, not a theme pack; it reads no pack token. Each page is a baked plate with live DOM on top, every position from `overlays/bair/geometry.js`, which `app/scripts/bair-obs.js` also reads: **change a look in the bake sources, then re-bake; change a position in `geometry.js`, then re-bake and re-run the OBS script.** The app drives OBS for it (the gameplay cams per layout, the channels, the TVs' cameras, the game's source: Main's player, or the mirror, during a game and the capture card between them; every name in `lib/bair/scenes.js`) **only with Bair on** (Series and theme → Bair Necessities, `lib/series.js`): with Hundred Acres on, the Bair modules ask OBS nothing. The dev PC isn't the stream PC: the OBS checklist is in [docs/BAIR.md](docs/BAIR.md), with everything else.

### Theme packs

```
overlays/theme.css                   a SWITCH: one @import naming the active pack
overlays/themes/<pack>/theme.css     every token, the @font-face, the two logo urls; @imports flair.css
overlays/themes/<pack>/flair.css     the pack's background flair (optional)
overlays/themes/<pack>/{logo,sponsor}.png, fonts/, flair artwork
```

Every overlay links `overlay.css`, which imports the switch. All packs live in the repo at once (`hundred-acres`, on air, and `salty-suite`); re-skinning is the one `@import` line, which **Series and theme** rewrites (`POST /api/theme`): every overlay fades out and reloads. The choice is the file itself, so it survives a restart and shows as a git change: **switching it back afterwards is the step that's easy to forget**. The select's last entry, **Bair Necessities**, is the series (`lib/series.js`), not a pack, and leaves `theme.css` alone. Each pack's tokens, flair and fonts: [docs/OVERLAYS.md](docs/OVERLAYS.md).

- **Two url rules in a pack.** A normal `url()` resolves against the pack file (`./fonts/…`); one **inside a custom property** resolves where the `var()` is used, so `--logo-url` is `url("../themes/<pack>/logo.png")`. Copying a pack means editing both; preflight and `tests/overlays-static.test.js` resolve them. Logos are CSS-only, never `<img>`.
- **`@import` must precede every other rule** in a file, or it is silently dropped. Fonts are self-hosted: a Google Fonts fallback fails on venue Wi-Fi.
- **Flair belongs to the pack**: a layout gives empty slots (`.flair-<context>`, 8 `<i>`s) and the pack's `flair.css` draws in them. **`.flair` has no z-index on purpose**: it would become a stacking context and a slot's `mix-blend-mode` would blend with nothing. A token no overlay reads doesn't go in a pack.

### Character map — `lib/char_map.js`

Slippi character ids (0–25) → `{ codename, display }`; `CSS_ORDER` is Melee's select-screen order (the dock's picker); `characterByName` maps the DB's display names back. Icons are `overlays/assets/icons/chara_2_{codename}_{costume:02d}.png` — TSH's 123 stock icons, committed (Game & Watch's file is `game_and_watch`, matching the codename). No icon path is sent anywhere; pages build it with `Overlay.icon()`. `tests/overlays-static.test.js` and preflight check every character and costume has one.

---

## Known Gotchas

- `config.js` is git-tracked — never put secrets there. The start.gg token and the luckystats keys go in the gitignored `config.local.js` or, from the dock, `app/data/settings.json` (also gitignored).
- **`config.local.js` and `clipper-settings.json` stay at the `app/` root**, even though the code that reads them lives in `lib/`: `.gitignore` pins those exact paths, and moving either would start tracking the token or the OBS password.
- **`app/data/` holds the player DB by default** as well as `live-state.json`, the saved crews (`crews.json`), the dock's pages (`dock-layout.json`), the series (`series.json`: Hundred Acres or Bair) and the stream-set history and upload journal (`stream-sets.json` — deleting it mid-event loses which sets were uploaded). When cleaning up after a test boot, delete `live-state.json`, never the folder.
- **Never run TSH against the app's player file.** TSH rewrites the whole file on save and never re-reads it. Copy the file, don't share it.
- The parser is **persistent per file**: anything added to the poll loop must tolerate a live file and must not assume a fresh parse each tick.
- **start.gg:** a response over 1000 objects is refused *whole* — split and retry, never "no results". `Player.sets(filters: …)` returns zero sets with any filter at all; fetch unfiltered and filter locally. `event.sets(filters: { playerIds: [a, b] })` is **OR**. `user.events` is not a player's history. The API returns `null` for a short slug — only the web redirect resolves it, and the link is **hyphenated** (`start.gg/100acres` is a hard 404).
- **A browser source whose page failed to load doesn't retry.** Start the app before OBS, or refresh the sources (the dock flags one that didn't load, with a Refresh key). A loaded page survives app restarts (socket.io reconnects and gets `state:full`).
- **Build for the latest OBS's browser.** The stream PC runs OBS 33.0.2 or newer, whose browser sources and docks are CEF 150, so Chromium 150 (OBS 31 and 32 were Chromium 127; the 33.0 release notes, checked 2026-12-04). New work may use what Chromium 150 supports, and the Chromium 103 fallbacks are gone. The dock is also opened on phones and tablets: judge its features against their browsers too. When OBS updates, check its release notes for the CEF version.
- **Don't synthesise global keypresses to test the hotkeys** — they also type into whatever window has focus. Press them by hand.
- **`scripts/` is one level deeper than the app.** `preflight.js` resolves the app at `..` and the repo at `../..`, and requires most of what it checks **lazily** (it has to run before `npm install`). `tests/preflight.test.js` runs it offline so a moved module fails a test rather than a pre-event check.
- `slippi_game_start` / `slippi_clip_saved` keep a `teamNum` field (`side + 1`) — the payload's long-standing name for the side, not a TSH team.
- `TournamentStreamHelper-*/` is gitignored wholesale: an old TSH install left in or beside the repo, with its own `user_data/` (a real player DB). The app reads nothing from it; preflight only mentions it (and offers its `local_players.json` as a copy source on a machine with no player file).
