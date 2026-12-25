# Stream Deck profiles that follow the scene — Implementation Plan

**Status: done.** Kept for its reasons; how it works now is [STREAM-DECK.md](../../STREAM-DECK.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Stream Deck plugin, "Slippi Dock", whose keys drive the dock and whose two bundled profiles (Hundred Acres, Bair Necessities) follow OBS's program scene page by page.

**Architecture:** The app adds one sticky `/dock` event, `obs-scene`. The plugin (`streamdeck/`) mirrors the `/dock` namespace like the dock does, decides the wanted (profile, page) from a pure page table, calls `switchToProfile`, and runs one key action whose command is picked from a pure catalogue that also says how each key lights and titles from state.

**Tech Stack:** Node 22 (app, CommonJS), `@elgato/streamdeck` SDK v2 (plain JavaScript ESM, bundled with Rollup), `socket.io-client` 4, `@elgato/cli` (`streamdeck link | validate | pack`), the Stream Deck MCP tools for building the profiles.

**Spec:** [docs/superpowers/specs/2026-12-17-stream-deck-profiles-design.md](../specs/2026-12-17-stream-deck-profiles-design.md)

## Global Constraints

- Plugin UUID `com.hundredacres.slippidock`; action UUID `com.hundredacres.slippidock.key`; name "Slippi Dock".
- Profiles: "Hundred Acres" and "Bair Necessities", `DeviceType 0`, `Readonly: false`, `DontAutoSwitchWhenInstalled: true`. `Software.MinimumVersion` "6.5" (`switchToProfile` with a page).
- App address `http://127.0.0.1:<port>`, port default 5001, a plugin global setting.
- Hundred Acres pages (0-based in code, 1-based in the UI): 0 Game ← Game, Player, PlayerRoom · 1 Replay ← the break scene (`breakScene`, else "ReplayScene") · 2 Bracket ← Bracket · 3 Talk ← Commentators, Starting Soon Stages, Sponsor. Anything else: no flip.
- Bair pages, by channel id: 0 gameplay · 1 playerTv · 2 bracket · 3 casters · 4 replay · 5 soon · 6 den. Channel = `bair-channel.target` while `moving`, else `onAir`.
- **Always pull:** switch whenever the wanted (profile, page) differs from the last one sent; none while the app or OBS is unreachable.
- Confirm-by-second-press within 3000 ms for Report set, Clear score, Clear queue.
- Nothing in the plugin talks to OBS; nothing in the app changes shape for existing clients.
- Repo rules: plain-Node tests in `tests/`, run by `node tests/run.js`; docs/BRIDGE-API.md documents every `/dock` event.

## Review Focus

1. **The app restarts or isn't running** → keys show offline and recover on reconnect without a Stream Deck restart; no switch while offline. *(Task 3 test: `pages: no OBS → null`; Task 4 manual check.)*
2. **A patch arrives before `state:full`, or a rev gap** → resync, never a crash. *(Task 4: mirror uses the dock's rev rule; manual check by restarting the app mid-session.)*
3. **Series switched while a scene is on air** → the deck moves to the other profile's page at once. *(Task 3 test: `pages: series change changes profile`.)*
4. **A stray single press on Report** → nothing is sent. *(Task 3 test: `commands: report needs confirm`; Task 4 implements the 3 s window.)*
5. **A Bair key pressed with Hundred Acres on** → no request, "Bair off" title. *(Task 3 test: `commands: bair key off in hundred acres`.)*

---

### Task 1: The app sends the program scene

**Files:**
- Create: `app/lib/obs-scene.js`
- Modify: `app/lib/overlay/channel.js` (RELAY), `app/index.js` (wire it), `app/lib/server/api/clipper.js` (re-publish when settings save, where `clipTv.sync` is already called — find it)
- Test: `tests/stream-deck.test.js` (new: a new area, the deck)

**Interfaces:**
- Produces: `createObsScene({ obs, io, breakScene: () => string }) → { start(), publish(), snapshot() }`; emits `obs_scene` `{ program: string|null, breakScene: string }`; relayed as `obs-scene` on `/dock`, sticky.

- [ ] **Step 1: failing tests** in `tests/stream-deck.test.js` with a fake obs (`onObsEvent`, `onConnected`, `scenes()`):
  - `obs-scene: program on connect` — after `onConnected` handlers run and `scenes()` resolves `{ ok: true, program: "Game" }`, the last emit is `["obs_scene", { program: "Game", breakScene: "ReplayScene" }]`.
  - `obs-scene: follows CurrentProgramSceneChanged` → `{ program: "Bracket", … }`.
  - `obs-scene: null on ConnectionClosed`.
  - `obs-scene: no repeat` — the same scene twice emits once.
  - `obs-scene: relayed sticky on /dock` — `RELAY.obs_scene` is `{ dock: "obs-scene", sticky: true }` (export RELAY for the test if it isn't).
- [ ] **Step 2:** `node tests/stream-deck.test.js` → fails (module missing).
- [ ] **Step 3:** implement; `breakScene()` empty → `"ReplayScene"`. Wire after `clipTv` in `index.js`, `start()` where the others start.
- [ ] **Step 4:** `node tests/run.js` → all pass.
- [ ] **Step 5:** commit `App: obs-scene on /dock, the program scene for the Stream Deck`.

### Task 2: The plugin's pure core — page table and command catalogue

**Files:**
- Create: `streamdeck/package.json`, `streamdeck/src/pages.js`, `streamdeck/src/commands.js`
- Test: `tests/stream-deck.test.js` (required with `require()`: Node 22.12+ loads ESM)

**Interfaces:**
- Produces:
  - `pages.js`: `PROFILES = { hundredAcres: "Hundred Acres", bair: "Bair Necessities" }`, `DEFAULT_PAGES = { hundredAcres: { game: 0, replay: 1, bracket: 2, talk: 3 }, bair: { gameplay: 0, playerTv: 1, bracket: 2, casters: 3, replay: 4, soon: 5, den: 6 } }`, `wanted({ series, scene, bair }, pages = DEFAULT_PAGES) → { profile, page } | null` where `scene` is the `obs-scene` payload and `bair` the `bair-channel` payload.
  - `commands.js`: `COMMANDS` — an array of `{ id, group, label, series?: "bair", confirm?: true, send: (s) => ({ path, body }), lit?: (s) => bool, title?: (s) => string, enabled?: (s) => bool }`; `byId(id)`; `GROUPS` (order for the dropdown). `s` is the mirror's state object: `{ series, scoreboard, view, bracketShot, statsShot, statsConfig, status, bair, bairTv, bairCasters, bairReplay, soon, clipTv, scene }`.
- [ ] **Step 1: failing tests:**
  - `pages: HA game` — `wanted({ series: "hundred-acres", scene: { program: "Player", breakScene: "ReplayScene" } })` → `{ profile: "Hundred Acres", page: 0 }`; PlayerRoom → 0; Sponsor → 3.
  - `pages: HA break scene follows setting` — breakScene "Clips" + program "Clips" → page 1; program "ReplayScene" then → null.
  - `pages: HA unknown` — "DesktopView" → null; `program: null` → null.
  - `pages: bair moving` — `bair: { onAir: "gameplay", moving: true, target: "casters" }` → `{ profile: "Bair Necessities", page: 3 }`; not moving → 0; `onAir: null` → null.
  - `pages: series change changes profile` — same scene, series toggled → different profile.
  - `pages: custom table` — `pages.bair.den = 9` → den gives 9.
  - `commands: every id unique, every group in GROUPS`.
  - `commands: score` — `byId("leftPlus").send()` → `{ path: "/api/score", body: { side: 0, delta: 1 } }`; title with tag "ZODD" score 2 → contains "ZODD" and "2".
  - `commands: report needs confirm` — `byId("report").confirm === true`, also `clearScore`, `clipsClear`; nothing else.
  - `commands: bair key off in hundred acres` — every `series: "bair"` command; `title({ series: "hundred-acres" })` → "Bair off".
  - `commands: bair channel lit` — `bairGameplay.lit({ bair: { onAir: "gameplay", moving: false } })` true; moving → false.
- [ ] **Step 2:** run → fails.
- [ ] **Step 3:** implement. Commands, ids and requests (state for `lit` from the dock's own rules in `dock.js`):
  - Score: `leftPlus|leftMinus|rightPlus|rightMinus` → `/api/score {side, delta}`; `clearScore` → `/api/clear-score`; `swapSides` → `/api/swap-sides`; `swapPorts` → `/api/swap`; `redetect` → `/api/reresolve`.
  - Set: `start` → `/api/start-set` (enabled: `status.currentSet.canStart`); `report` → `/api/report` (enabled: `canReport`).
  - Stats: `statsToggle|statsShow|statsHide` → `/api/set-stats/show {action}` (lit: `statsShot.shown`); `statsAuto` → `/api/set-stats/config {auto: !statsConfig.auto}` (lit: `statsConfig.auto`).
  - Clips: `saveClip` → `/api/clipper/save`; `clipsBack|clipsNext` → `/api/clips/step {by: ∓1}`; `clipsSlower|clipsNormal|clipsFaster` → `/api/clips/speed {speed}`; `clipsClear` → `/api/clips/clear`.
  - Bracket: `camAuto|camPrev|camNext|camLive` → `/api/bracket-camera {action: auto|prev|next|live}` (camAuto lit: shot mode "tour" for the current view); `view<Winners|Losers|Top8|Top16|Full|UpNext>` → `/api/bracket-view {view}` (lit: `view.bracketView`).
  - Bair channel (series bair): `bair<Gameplay|PlayerTv|Bracket|Casters|Replay|Soon|Den>` → `/api/bair/channel {channel}`; Replay's title carries `bairReplay.banked`.
  - Bair glass (series bair): `tvBoth|tvLeft|tvRight|tvRoom` → `/api/bair/tv {view}` (left/right titled with the side's tag); `castersCam|castersRoom` → `/api/bair/casters-tv {room}`; `soonCards|soonVideo|soonRoom` → `/api/bair/soon {glass}`; `soonAuto|soonSoon|soonBrb|soonThanks|soonCredits` → `/api/bair/soon {mode}`.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5:** commit `Stream Deck plugin: the page table and the key catalogue`.

### Task 3: The plugin runtime

**Files:**
- Create: `streamdeck/src/plugin.js` (entry), `streamdeck/src/app-link.js`, `streamdeck/src/dock-key.js`, `streamdeck/rollup.config.mjs`, `streamdeck/com.hundredacres.slippidock.sdPlugin/manifest.json`, `…/ui/dock-key.html`, `…/imgs/` (plugin, category, action icons; key states: off, lit, offline)
- Modify: root `.gitignore` (`streamdeck/node_modules`, `streamdeck/*.sdPlugin/bin`, `streamdeck/*.streamDeckPlugin`)

**Interfaces:**
- Consumes: `wanted`, `PROFILES`, `DEFAULT_PAGES` (pages.js); `COMMANDS`, `byId`, `GROUPS` (commands.js).
- Produces: `createAppLink({ port }) → { state, connected, onChange(fn), post(path, body) → Promise<{ok, error?}>, setPort(port) }` mirroring `/dock`: `state:full`/`state:patch` (gap → `state:resync`), `status`, `series`, `obs-scene`, `bair-channel`, `bair-tv`, `bair-casters`, `bair-replay`, `bair-soon`, `clip-tv`. Global settings `{ port, pages }`.
- [ ] **Step 1:** `npm install` in `streamdeck/` (`@elgato/streamdeck`, `socket.io-client`, dev: `rollup`, `@rollup/plugin-node-resolve`, `@rollup/plugin-commonjs`, `@rollup/plugin-json`); `npm i -g @elgato/cli`.
- [ ] **Step 2:** `app-link.js`, then `dock-key.js`: `class DockKey extends SingletonAction` with `manifestId` set (no decorators). Draw every visible key on any change (state image + title unless the user typed a title — `onTitleParametersDidChange`); `onKeyDown`: offline/disabled/series-off → `showAlert`; `confirm` → first press titles "Sure?" for 3000 ms; send → `showAlert` on `!ok`, else `showOk` only for keys with no `lit`. Property inspector: a grouped select of commands (setting `command`), the port, and the page table (global settings).
- [ ] **Step 3:** `plugin.js`: register DockKey, connect; on every link change compute `wanted(...)` and, if it differs from the last sent, `switchToProfile(device, profile, page)` for each connected `DeviceType 0` device.
- [ ] **Step 4:** `npm run build && streamdeck validate com.hundredacres.slippidock.sdPlugin` → no errors.
- [ ] **Step 5:** `streamdeck link …sdPlugin`, restart; with the app running, place a Dock key on MeleeTournament, check a score key titles and presses; stop the app → offline look; start → recovers.
- [ ] **Step 6:** commit `Stream Deck plugin: Slippi Dock — the Dock key and following the scene`.

### Task 4: Build, export and bundle the profiles

**Files:**
- Create: `streamdeck/com.hundredacres.slippidock.sdPlugin/profiles/Hundred Acres.streamDeckProfile`, `…/profiles/Bair Necessities.streamDeckProfile`
- Modify: manifest `Profiles`

- [ ] **Step 1:** with the MCP tools: create profiles "Hundred Acres" (4 pages) and "Bair Necessities" (7 pages) on the 15-key deck; place keys per the spec's tables (HA scene row: Elgato OBS Studio Scene actions with the scene names; More▸ folder; Videos▸ copied from MeleeTournament's Videos folder — same source settings; Bair: Dock keys).
- [ ] **Step 2:** export each (zip of its `ProfilesV3/<id>.sdProfile` folder renamed `.streamDeckProfile`, or Preferences → Export) into `profiles/`; add `Profiles` to the manifest.
- [ ] **Step 3:** delete the working copies, `streamdeck restart`/relink; accept the install prompt; check the two profiles exist once.
- [ ] **Step 4:** with OBS and the app running: switch scenes in OBS → the deck follows, from a folder too; Bair: change channel from the dock → the deck flips at the move's start; series switch → profile switches.
- [ ] **Step 5:** `streamdeck pack` → `.streamDeckPlugin` (gitignored); commit the profiles and manifest.

### Task 5: Docs

**Files:**
- Create: `docs/STREAM-DECK.md`
- Modify: `docs/BRIDGE-API.md` (`obs-scene`), `CLAUDE.md` (companion docs line, `streamdeck/` in "What This Repo Is"), `tests/README.md` (`stream-deck.test.js` row)

- [ ] **Step 1:** write them (install, profiles, page table and fixing a reordered profile, re-exporting edits, troubleshooting: Watch OBS off, Stream Deck < 6.5, pages reordered, app not running).
- [ ] **Step 2:** `node tests/run.js` → pass (dock-static and preflight unaffected).
- [ ] **Step 3:** commit `Docs: the Stream Deck`.
