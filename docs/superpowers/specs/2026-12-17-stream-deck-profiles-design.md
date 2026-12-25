# Stream Deck profiles that follow the scene — design

2026-12-17. Status: **built**. How it works now is [STREAM-DECK.md](../../STREAM-DECK.md). Approved approach: **profiles per scene** (A below).

## Intent

The operator runs the stream from OBS and the dock. During a set they shouldn't have to look away from OBS to find a dock button: the 15-key Stream Deck should already show the keys the scene on air needs. This matters most for Bair Necessities, where the dock's rows already change by channel: the Glass row is the player TV's cameras on Player TV, the casters' camera and the room on Casters, cards, video and room on Starting Soon. It's useful for Hundred Acres too.

The current profile, **MeleeTournament** (15-key Stream Deck, one page and three folders), is the reference. It dates from the TSH era: OBS scene keys (Comms, Room, Replay, two unnamed), TSH hotkeys (Reset Scores, P1/P2 Score +1, Swap Colors, Swap Sides, Clip), a Replay Control folder of hotkeys, a **Videos** folder of OBS source toggles (the memes: Pooh Twerk, Punch, Quick Scope, Crunch Cat, Happy Cat…) and a **Brackets** folder of source toggles that the bracket overlay's camera has since replaced.

## Goals

- Two new profiles on the 15-key Stream Deck: **Hundred Acres** and **Bair Necessities**.
- **The deck follows the scene.** When OBS's program scene changes, the deck goes to that scene's page. **It jumps even from inside a folder** (the operator's decision). On Bair, it goes to the page as soon as a channel change starts, so the keys are there when the camera arrives.
- **The series picks the profile**: Bair on (Setup → Theme → Bair Necessities, `lib/series.js`) → the Bair profile; otherwise Hundred Acres.
- **Dock keys call the app**, not global hotkeys, so every dock button can be on the deck, hotkey or not, and **keys show the app's state** the way the dock does: lit when on (the channel on air, the glass showing, Auto), the score, the players' tags on the TV camera keys, the Replay channel's banked clips.
- Editable in the Stream Deck app: rearrange, retitle, add keys from any plugin.

## Non-goals

- The **Stream Deck Mini** and its "Profile 1": untouched.
- MeleeTournament: left as it is (it can be deleted by hand later).
- A dock key for everything: text fields (names, casters, lines), the Players tab, Setup, Crew drafting, Run the bracket's per-set keys, Replays.
- New global hotkeys: the plugin makes them unnecessary.

## Anti-goals

- **A press that does the wrong thing on air.** Report and anything that can't be undone must not fire on one stray press.
- **A deck that's silently dead.** If the app isn't reachable, keys show it (the alert icon on press, and a dimmed/offline look), never just nothing.
- **A second thing talking to OBS for the app's own work.** The scene comes from the app (which already holds OBS's connection), not from the plugin opening its own.
- Flipping that fights the operator: a scene the profile has no page for (DesktopView, nested scenes) leaves the deck where it is.

## Constraints (verified)

- **Stream Deck can't follow OBS scenes by itself**: profiles switch only on the focused app, Elgato's OBS plugin has no page switching, and the Marketplace has nothing for it (searched 2026-12-17). So: a plugin of our own.
- **A plugin can only switch to profiles bundled with it** (`Profiles` in its manifest, `.streamDeckProfile` files, name without extension), with `streamDeck.profiles.switchToProfile(deviceId, profile, page)`. The `page` argument needs **Stream Deck 6.5+**. Bundled profiles are offered for install when the plugin is installed (`AutoInstall`); a profile is created in the app and exported (Preferences → Profiles → right-click → Export).
- Plugin SDK v2 (`@elgato/streamdeck`, Node 20), the `streamdeck` CLI (`@elgato/cli`) to scaffold, link for development, validate and pack.
- The 15-key deck is `DeviceType 0`, 5 columns × 3 rows. Installed plugins already include Elgato's **OBS Studio** (scene and source keys, already set up against this OBS).
- **The app already has everything the keys need on the `/dock` Socket.io namespace** (`lib/overlay/channel.js`): `state:full`/`state:patch` (scoreboard, bracket shot), `status` (control status: Start/Report gating), `series`, `bair-channel` (on air, target, moving), `bair-tv`, `bair-casters`, `bair-replay`, `bair-soon`, `clip-tv`. And every press has a route (`/api/score`, `/api/swap-sides`, `/api/swap`, `/api/set-stats/show`, `/api/clipper/save`, `/api/clips/step|speed|clear`, `/api/bracket-camera`, `/api/bracket-view`, `/api/start-set`, `/api/report`, `/api/bair/channel|tv|casters-tv|soon`).
- **Missing in the app: the program scene for Hundred Acres.** `bair-channel` names only Bair's channels; `clip-tv.js` and `channels.js` hear `CurrentProgramSceneChanged` but nothing sends the scene name to the dock.
- Scene names, read from the OBS scene collections on 2026-12-17:
  - Hundred Acres (`MeleeTournamentHundredAcres`): on-air scenes **Starting Soon Stages, Sponsor, Bracket, Commentators, Game, Player, ReplayScene, PlayerRoom, DesktopView**; the rest (`GameScene`, `PlayerCamScene`, `Clip Feed · …`, …) are nested.
  - Bair (`BairSceneCollection`): the channels in `lib/bair/scenes.js` `CHANNELS` (Gameplay, Player TV, Bracket, Commentary, Replay, Starting Soon, Den) and their cameras.
- **This machine is the stream PC** (`qstreampc`, Tailscale 100.103.7.100): the 15-key deck, the Stream Deck app, OBS and the app all run here, so `127.0.0.1` is right and the profiles are built here against the real OBS.
- Repo rules that apply (CLAUDE.md): anything a browser/client consumes is documented in docs/BRIDGE-API.md; nothing validates on either side, so a shape change fails silently.

## Approaches

- **A. Bundled profiles, a page per scene (picked).** The plugin ships the two profiles; each has a page per scene; the plugin calls `switchToProfile(device, profile, page)` on a scene change. Dock keys are the plugin's own action with a dropdown. Editable by drag and drop and mixes in any other plugin's keys. Cost: pages are found by position, so reordering pages breaks the flip (mitigated below).
- **B. One page of slots the plugin fills.** One profile; the plugin assigns each slot's function and look per scene from a layout file in the repo. Instant and can't get out of order, but every layout change is a file edit and other plugins' keys can only sit in fixed slots. Turned down: the operator builds their deck by hand in the Stream Deck app.
- **C. No plugin: Multi Actions** (a scene key that also switches page). Turned down: it only follows presses on the deck, not a channel changed from the dock, a hotkey or the app itself.

## The design

### 1. The app: the program scene on `/dock`

A new sticky dock event, **`obs-scene`** (original name `obs_scene`), `{ program }`: the program scene's name, `null` when OBS isn't connected. Sent on OBS connect (`GetCurrentProgramScene`), on every `CurrentProgramSceneChanged`, and on disconnect. Emitted from `obs-client.js` (the only module that talks to OBS), relayed by `channel.js`'s `RELAY`, documented in docs/BRIDGE-API.md. Series-agnostic. The OBS connection is only open with Watch OBS or the clipper on — Watch OBS defaults on; the plugin says so when it gets `null`.

### 2. The plugin: `streamdeck/`

At the repo root, beside `app/` (its own `package.json`, the CLI's standard TypeScript + Rollup scaffold), UUID `com.hundredacres.slippidock`, name **Slippi Dock**. It connects to the app's `/dock` namespace with `socket.io-client` at `http://127.0.0.1:<port>` (default 5001; the port is a plugin global setting), reconnecting forever, and mirrors state the way the dock does (`state:full`, `state:patch` with the rev/`state:resync` rule, the sticky events).

**Following the scene.**
- Profile = series: `bair` → "Bair Necessities", else "Hundred Acres".
- Page = a table from scene to page, per profile:
  - Hundred Acres: **Game** page ← Game, Player, PlayerRoom · **Replay** ← the Clips tab's **Break scene** (clipper settings; `ReplayScene` when it's unset — *my call*, so the page follows the same setting the clips do) · **Bracket** ← Bracket · **Talk** ← Commentators, Starting Soon Stages, Sponsor. DesktopView and anything else: no flip.
  - Bair (by channel id, from `bair-channel`: `target` while `moving`, else `onAir`): **Gameplay**, **Player TV**, **Bracket**, **Casters**, **Replay**, **Soon**, **Den**: a page each.
- It calls `switchToProfile` only when the wanted (profile, page) changes — never on every patch, so a deck the operator moved off by hand stays until the scene next changes.
- **Always pull** (the operator's decision): whatever the deck is showing — another profile, a folder, a profile Stream Deck switched to for a focused app — a change of the wanted (profile, page) takes it there, including the first one after the plugin connects to the app and a series switch. Nothing pulls while the app isn't reachable or OBS isn't connected (`program` null and no Bair channel).
- **The page table is a plugin global setting**, editable in any Dock key's property inspector (a page number per page name, defaulting to the shipped order). The plugin can't read page names, so this is how a reordered profile is fixed without a rebuild. (Changed from what was said in conversation — "the plugin warns when the order doesn't match" — because the SDK gives no way to read a page's name.)
- The pure part (scene/channel + series → profile and page) is its own module with a test.

**The Dock key action** (one action, `…slippidock.key`): a dropdown of commands, grouped:

| Group | Commands |
|---|---|
| Score | Left +1, Left −1, Right +1, Right −1, Clear score*, Swap sides, Swap ports, Re-detect ports |
| Set | Start set, Report set* |
| Stats | Stats popup (toggle), Show, Hide, Auto |
| Clips | Save clip, Back, Next, Slower, Normal speed, Faster, Clear queue* |
| Bracket | Camera: Auto, ◀ Prev, Next ▶, ◎ Live; View: Winners, Losers, Top 8, Top 16, Full, Up Next |
| Bair channel | Gameplay, Player TV, Bracket, Casters, Replay, Soon, Den |
| Bair glass | Player TV: Both, Left cam, Right cam, Room · Casters TV: Casters, Room · Soon glass: Cards, Video, Room · Soon mode: Auto, Starting soon, BRB, Thanks, Credits |

\* **Confirm by pressing twice**: the first press shows "Sure?" for 3 s; a second press within that time sends it. Clear set and anything destructive beyond these aren't offered.

Each key draws from the app's state, the same rules the dock uses:
- **Lit** (state 1, a brighter image) when it's what's on: the Bair channel on air (and "heading" while the camera is going to it), the glass showing, the bracket camera mode, the stats popup up, the Soon mode.
- **Live titles**: score keys show the side's tag and score ("ZODD 2"), TV camera keys the player's tag, Bair Replay the banked count, Start/Report dimmed when the app's control status says they can't (with no setId, a preview set).
- **Bair keys in Hundred Acres** (and vice versa) show "Bair off" and do nothing.
- **Offline**: no connection → every Dock key shows an offline look; a press shows the alert icon. A refused press (the app's error) also shows the alert; a success, OK for actions with no visible state change.
- A key's own title, typed in the Stream Deck app, wins over the live title. (*Builder's call* how to detect it: `onTitleParametersDidChange`.)

### 3. The profiles

**Install** (*my call*): `streamdeck link` while building; for the stream, a packed `.streamDeckPlugin` (`streamdeck pack`), double-clicked, so the Stream Deck app needs no developer mode. **The operator's installed copy of each profile is the live one**: edits made in the Stream Deck app are theirs, and a plugin update ships code only — the bundled profile files change only when the operator asks to save their current layout back into the repo (re-export). Whether Stream Deck re-offers a bundled profile on update is checked on the device before the first update.

Built on the 15-key deck with the plugin linked (`streamdeck link`), through the Stream Deck app (the MCP tools), then exported into `streamdeck/<plugin>.sdPlugin/profiles/` and bundled (`DeviceType 0`, `Readonly: false`, `DontAutoSwitchWhenInstalled: true`). The working copies built for the export are deleted once the bundled ones are installed. Starting layouts (row by row, five keys); the operator rearranges as they like.

**Hundred Acres** (top row on every page: scene keys are **Elgato's OBS Studio Scene actions**, already connected to this OBS, lit on the active scene; they don't need the app):

| Page | Row 1 | Row 2 | Row 3 |
|---|---|---|---|
| Game | Game · Player · Replay · Comms · More▸ | L +1 · Sides · Stats · Clip · R +1 | L −1 · Ports · Start · Report* · R −1 |
| Replay | same | Back · Next · Slower · 1× · Faster | Clear queue* · Save clip · — · — · More▸ |
| Bracket | same | Auto · ◀ · Live · ▶ · Up Next | Winners · Losers · Top 8 · Top 16 · Full |
| Talk | same | Stats · Clip · — · — · Videos▸ | — |

**More▸** is a folder: Bracket, Starting Soon Stages, Sponsor, PlayerRoom, DesktopView, and **Videos▸**, the MeleeTournament Videos folder copied over (its OBS source toggles).

**Bair Necessities** (top row on every page: the channels as Dock keys, through the app so the wall's zoom plays: Gameplay · Player TV · Bracket · Casters · Replay):

| Page | Row 2 | Row 3 |
|---|---|---|
| Gameplay | L +1 · Sides · Stats · Clip · R +1 | L −1 · Ports · Start · Report* · R −1 |
| Player TV | Both · Left · Right · Room · Stats | L +1 · Sides · Clip · Report* · R +1 |
| Bracket | Auto · ◀ · Live · ▶ · Up Next | Winners · Losers · Top 8 · Top 16 · Soon |
| Casters | Casters cam · Room · Stats · Clip · — | Soon · Den · — · — · — |
| Replay | Back · Next · Slower · 1× · Faster | Clear queue* · Save clip · Soon · Den · — |
| Soon | Auto · Soon · BRB · Thanks · Credits | Cards · Video · Room · Den · — |
| Den | Soon · — · — · — · — | — |

No Videos folder in Bair: those sources aren't in its scene collection.

### 4. Docs and tests

- **docs/STREAM-DECK.md**: install (CLI, link or `.streamDeckPlugin`), the profiles, the page table, how to re-export after editing, troubleshooting (the deck doesn't flip: Watch OBS off, Stream Deck older than 6.5, pages reordered). A line in CLAUDE.md's companion docs.
- docs/BRIDGE-API.md: `obs-scene`.
- Tests (`tests/`, the repo's plain-Node style, only what's invisible until on stream): the `obs-scene` relay (extend the channel/OBS test that covers relays), and the plugin's scene → page table (the plugin's own pure module, required from `tests/` without the SDK).

## Left to the builder

- The plugin's internals: file layout, how state is mirrored, the key images (simple, legible on a 72 px key, lit/unlit/offline), the property inspector's markup (sdpi-components).
- Whether Start/Report gating reads `status` or the scoreboard.
- How the profiles are exported (the app's Export, or zipping the `ProfilesV3` folder if that's equivalent — verify by re-importing).
- Whether `switchToProfile` from inside a folder lands on the page (expected; verify on the device). If it doesn't, flip to a neutral page first.

## Unverified until tried on the device

- That an installed bundled profile keeps the operator's edits when the plugin is updated.
- `switchToProfile` latency while a Bair move is running (the flip is at the move's start, so it has the move's 1.2 s to land).
