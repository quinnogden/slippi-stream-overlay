# The Stream Deck

The 15-key Stream Deck drives the dock and **follows the scene on air**: when OBS's program changes (or, on Bair, a channel change starts), the deck goes to that scene's page, from any profile and out of any folder. One plugin of our own does it, **Slippi Dock** (`streamdeck/`, UUID `com.hundredacres.slippidock`), and it ships two profiles: **Hundred Acres** and **Bair Necessities**. The series picks the profile (Series and theme; `lib/series.js`). The Stream Deck Mini and the old **MeleeTournament** profile are left alone.

The design and its decisions are [superpowers/specs/2026-12-17-stream-deck-profiles-design.md](superpowers/specs/2026-12-17-stream-deck-profiles-design.md).

## How it works

```
OBS ──→ app (obs-client.js) ──→ lib/obs-scene.js ── obs_scene ──→ /dock ──→ plugin ──→ switchToProfile(deck, profile, page)
                         lib/bair/channels.js ── bair_channel ─┘           │
                                                                           └──→ Dock keys: POST /api/…  (and their look, from the same state)
```

- **The plugin is a dock client.** It connects to `http://127.0.0.1:<port>/dock` (Socket.io, reconnecting forever), mirrors `state:full` / `state:patch` the way the dock does, and listens to `status`, `series`, `obs-scene`, `bair-channel`, `bair-tv`, `bair-casters`, `bair-replay`, `bair-soon`, `clip-tv`, `tab` and `setups` ([BRIDGE-API.md](BRIDGE-API.md)). **It never talks to OBS**: the app holds that connection, so the deck follows only while **Watch OBS** or the clipper is on.
- **Which page** (`streamdeck/src/pages.js`, pure, tested):
  - **Hundred Acres**, by the program scene: **Game** ← Game, Player, PlayerRoom · **Replay** ← the dock's Break scene (`ReplayScene` when none is picked) · **Bracket** ← Bracket · **Talk** ← Commentators, Starting Soon Stages, Sponsor · **Several** ← Multi (several Wiis on stream). Anything else (DesktopView, a nested scene) leaves the deck where it is.
  - **Bair**, by channel: where the camera is **going** while it moves, so the keys are there when it arrives; else the one on air. A page each: Gameplay, Player TV, Bracket, Casters, Replay, Starting Soon, Den.
- **It pulls at every change of what's on air** (the program scene, or Bair's channel), even to a scene on the page it's already on: Room pressed from the More▸ folder brings the deck out to the Game page. Nothing else pulls, so a deck moved by hand stays until the scene next changes. A reconnect to the app, a deck plugged in or a change in the Dock key's settings pulls once. A Bair move and its arrival are one pull. Nothing pulls while the app is unreachable.
- **Studio mode:** it's the program that counts, so the deck flips when a scene is taken to air, not when it's picked into preview. Hundred Acres' scene keys (Elgato's OBS plugin, copied from MeleeTournament) send to **preview**, as before.

## The Dock key

One action, **Dock key**, with a command picked in its settings (`streamdeck/src/commands.js`): the score (± each side, Clear score, Swap sides, Swap ports, Re-detect), Start and Report, the stats popup, the clips (Save, the queue's Back/Next/speed, Clear queue), the bracket camera and views, [the Wiis](#more-than-one-wii), and on Bair the channels, the player TV's and casters' glass, and Starting Soon's glass and mode.

- **It looks like the dock**: lit when it's what's on (the channel on air, the glass showing, the camera's mode, the popup up), live titles (the tags and score on ±, the banked clips), dimmed when the app says no (Start/Report with no start.gg set) or when it's the other series' key. To keep a title of your own on a key, turn its **Live title** off (offline, "Bair off" and "Sure?" still show).
- **How every key is drawn** (`src/key-art.js`, the plugin's keys and the profiles' own keys alike): dark, mostly text, the text drawn into the key's picture (as big as its line count allows; a long tag wraps, a long word squeezes a little before it shrinks), and the border the colour of what kind of key it is, filled when lit:

  | Colour | Keys |
  |---|---|
  | green | ± a game, Clear score (Hundred Acres' Reset score: press twice) |
  | indigo | Sides, Ports, Detect |
  | orange | Start, Report |
  | violet | the stats popup, Player info (shows and hides the Player scene's PlayerTSH) |
  | red | Save clip and the clips playing |
  | yellow | the bracket's camera and views |
  | sky blue | which Wii is on stream, and which the dock is changing |
  | teal | a Bair TV's glass (cams, room, Soon's cards/video/room) |
  | pink | what Starting Soon says |
  | grey | folders, Back |

  **Scene keys** (Hundred Acres' OBS scene keys, Bair's channels, names only) sit on the scene picture from MeleeTournament's scene keys (`imgs/scene-idle.png`, navy; `scene-live.png`, light blue on air). Change those two files to change every scene key; the profiles' copies are made by `profiles.cjs`.
- **Start tournament (hands-off)** is under **Set** in the key's settings, and isn't on the shipped pages: put it where you like. It says "Tourney started" and is lit once it's pressed ([what it does](HANDS-OFF.md#start-tournament)).
- **Report, Clear score, Clear queue and Start tournament take two presses**: the first shows "Sure?" for 3 s. So does putting a Wii on stream by itself while its mirror is closed ("No mirror. Sure?").
- **No app**: every key dims, and a press shows the alert. A press the app refuses shows the alert too.
- **Its settings also hold the plugin's own**, shared by every key: the app's port (5001) and **the page table** (each page's number in its profile, from 1). The plugin can't read a page's name, so **if you reorder a profile's pages, fix the table here**, or the deck flips to the wrong page.

### More than one Wii

With several on stream (OBS on `Multi`) the deck goes to its **Several** page: a column for each Wii, its **big** key over its **small** one, each with that Wii's score.

| | Main | Side | Side 2 | Side 3 | |
|---|---|---|---|---|---|
| top row | Game | Player | Replay | Comms | More ▸ |
| **big** | big | big | big | big | All Wiis / Just the big one |
| **small** | small | small | small | small | Auto overlay |

To get there from any other page: **More ▸**, whose bottom row puts one Wii on stream (Main, Side, Side 2, Side 3) or **All Wiis**. **Auto overlay** and **Auto cam** are above it.

Three keys are for all of them:

| Key | What it does | Lit when |
|---|---|---|
| **All Wiis** / **Just** *the big one* | With one on: puts every Wii with a set on its scoreboard beside it (not a friendlies setup). With several on: takes all but the big one off | never |
| **Auto overlay** | The Wiis with a set being played go on stream by themselves ([what it does](SEVERAL-WIIS.md#what-changes-by-itself)). Putting one on by hand, from the deck too, turns it off | it's on |
| **Auto cam** | The player camera between games, on or off | it's on, and the app is doing it |

And five for each Wii ([SEVERAL-WIIS.md](SEVERAL-WIIS.md)), all under **Wiis** in the key's settings. They're for Main, Side, Side 2 and Side 3, whatever you've named them; the key shows the name, and "not set up" when there's no such Wii.

| Key | What it does | Lit when |
|---|---|---|
| **On stream** | Puts that Wii on stream by itself, as the dock's On stream keys do. Shows its score | it's on stream alone |
| **On stream, no player camera** | The same with the tall side panel (not Main) | it's on stream that way |
| **Several, big** | Makes it the big game, with everything on stream now beside it. Pressed with one Wii on, that one goes small | it's the big one |
| **Several, small** | Adds it beside the big one, or takes it off. Taking the last one off leaves the big one alone | it's a small one |
| **Dock tab** | Opens its tab | its tab is open |

**The other keys work on the open tab**, like the dock: ±, Start, Report, the ports and the stats popup change that Wii, on stream or not. Putting a Wii on stream opens its tab, so usually the two are the same.

## Installing

**On the stream PC, for development** (where it is now: linked):

```powershell
cd streamdeck; npm install; npm run build; streamdeck link com.hundredacres.slippidock.sdPlugin
```

`npm run build` bundles `src/` into `…sdPlugin/bin/` (gitignored) and makes `logs/`, which the SDK's logger needs and can't make through a link. After a build, quit Stream Deck from its tray icon and open it again. `streamdeck restart com.hundredacres.slippidock` is quicker but needs developer mode (`streamdeck dev`), which was off on 2026-12-24: without it the command says it restarted and does nothing, and only Stream Deck's own log says so.

**On another machine**: `streamdeck pack com.hundredacres.slippidock.sdPlugin` (from `streamdeck/`, after a build) writes `com.hundredacres.slippidock.streamDeckPlugin` (gitignored); double-click it.

**The profiles install themselves the first time the plugin switches to one** (seen 2026-12-17 on Stream Deck 8.0 with the linked plugin: the profile appears with `InstalledByPluginUUID` and the deck lands on the page). So Hundred Acres appears the first time OBS shows one of its scenes with Hundred Acres on, Bair Necessities the first time a Bair channel is on air with Bair on.

**The installed profiles are yours**: edit them in Stream Deck as you like (move keys, add any plugin's). Don't reorder or add pages without fixing the page table. A Hundred Acres installed before 2026-12-24 has no Several page: `profiles.cjs --wiis` (below) adds it.

## Changing the starting layouts

The bundled files (`…sdPlugin/Hundred Acres.streamDeckProfile`, `…/Bair Necessities.streamDeckProfile`) are the layouts a fresh install starts with. Two scripts, both from the repo root:

- **`node streamdeck/scripts/export-profiles.cjs`** (`--from <folder> "Hundred Acres"` for a profile unpacked somewhere else) — saves the deck's current **Hundred Acres** and **Bair Necessities** into those files (Stream Deck's own export format, the deck's id left blank). Run it after editing a layout on the deck that the repo should keep.
- **`node streamdeck/scripts/profiles.cjs`** — writes the layouts in its `LAYOUTS` table into the two profiles in Stream Deck's profile folder, **replacing every key on them**. Stream Deck must be closed (Quit on its tray icon: closing the window only hides it), and the profiles must exist with the right number of pages. Hundred Acres' scene keys (and their pictures) and its **Videos** folder come from MeleeTournament. This is how the starting layouts were made; don't run it over layouts you've edited by hand. With **`--wiis`** it's for exactly those: it adds the Several page as Hundred Acres' fifth and the Wiis' keys in the empty places of its More ▸ folders, changes no key that's there, and adds nothing a second time (Stream Deck closed; it refuses a profile that hasn't the four pages it came with). `tests/stream-deck.test.js` checks every Dock key in it names a real command.

Gotchas met building them:

- A page made in Stream Deck gets **Previous/Next page keys** in its bottom corners. The layouts replace them; the deck turns pages by itself.
- `switchToProfile`'s page counts from 0; the plugin's log (`[follow] … page N`) and the settings' table count from 1.
- A profile the plugin didn't install can't be switched to by it, even with the same name.
- **A folder belongs to one key.** Stream Deck keeps a folder's key only on the first page that links to it and drops the rest on install, so each page's More▸ (and each Videos▸) is a folder of its own. Adding a folder key to a page in the Stream Deck app works the same way: make a new folder, don't point at another page's.

## Troubleshooting

| The deck… | Check |
|---|---|
| doesn't flip | The plugin's log (`streamdeck/com.hundredacres.slippidock.sdPlugin/logs/`, `[follow]` lines). No `[link] connected`: the app isn't running, or the port in the key's settings is wrong. Connected but no `[follow]`: OBS isn't connected to the app (Watch OBS off), or the scene isn't in the table above. |
| doesn't change for several Wiis | Hundred Acres has no fifth page, Several: `node streamdeck/scripts/profiles.cjs --wiis` with Stream Deck closed. |
| flips to the wrong page | The page table in any Dock key's settings, against the profile's page order. |
| shows dim keys | The app isn't reachable (all of them), or the key is the other series'. |
| flipped once, now stays | It pulls when the scene changes, not on its own: it'll move at the next scene change. |
