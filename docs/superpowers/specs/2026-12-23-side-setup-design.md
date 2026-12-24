# A second Wii (the Side setup): design

Status: **approved** 2026-12-23. Nothing is built. Built **after** hands-off sets ([2026-12-23-hands-off-sets-design.md](2026-12-23-hands-off-sets-design.md)), the operator's order.

Words used here: a **setup** is one Wii with its set, score, ports and game folder. **Main** is today's stream Wii and **Side** is the new one. **On air** is the setup the overlays and the game picture show. The **open tab** is the setup the dock is changing. The two can differ.

## Why

The stream goes quiet when the main setup waits for a player or for the bracket to catch up. A second Wii, off to the side, usually has a set worth showing. The operator wants to cut to it from the dock, with that set's names, score and reporting working as they do on Main, then cut back without losing either set.

**It worked if**, in a rehearsal with both Wiis playing at once, two whole sets are scored and reported correctly while the operator cuts between them at least six times, including mid-game, and touches nothing in OBS by hand.

## Goals

- Both setups keep scoring whichever is on air.
- One press puts Main, Side, or Side with no camera on air.
- A Side set goes through the whole workflow: pick it from the bracket, start, score, report, learn mains, stats, replays.
- A layout with no player camera, for a setup in another room.

## Non-goals

- Two streams at once, or both games on screen together.
- Bair. With Bair on, the Side setup is off and its keys are hidden. It can follow later.
- Moving the PTZ from the app. The operator turns it.
- Clips from Side.
- More than two setups. Nothing should make a third harder than it has to be, but nothing is built for it.
- Replacing the Launcher's mirror, or using the app's own Wii link for Side.

**Failure even if it works:** Main behaves differently with Side turned off; a press changes a set the operator didn't mean; viewers see one setup's game under the other's names; the camera shows an empty chair, or the wrong room, on a no-camera set.

## Approaches

| | What | Why / why not |
|---|---|---|
| **Two full setups, one app (picked)** | Each setup has its own store, port map, live-game state, game source and modes, running the same code. Overlays follow the one on air, the dock follows the open tab | Off-air scoring is the same code as on-air. The most app code to change, so Main has to be proven unchanged |
| One setup plus a parked set | One scoreboard, with the sets swapped in and out and a small scorer for the parked one | Less change, but scoring exists twice, and the small one would miss port changes, handwarmers and a load mid-game |
| Run the app twice | A second copy on another port, with its own dock and scenes | Almost no app changes, but no Main / Side tab, and both copies would write one player file, catch the same hotkeys and share start.gg's request limit without knowing it |

## What the operator decided

- An off-air set keeps scoring.
- Hundred Acres first, no fixed date. Hands-off sets are built before this.
- One scoreboard with a Main / Side tab, not a second scoreboard block.
- Hotkeys and Stream Deck keys change **the open tab**, not the setup on air.
- Going on air also cuts OBS to the **Game** scene.
- The no-camera look is a **taller side panel**: no hole, cards at full height.
- Side gets everything but clips.

## What was found

- **The Launcher already runs one mirror per Wii** (its source keys mirrors, and the playback Dolphins with them, by the console's address, with no limit found). This PC's Launcher has two connections, both with nickname folders on, so each Wii writes to its own folder under `C:\Slippi\Spectate`. The app watches one of them.
- **Telling the two windows apart in OBS isn't proven.** Slippi's comm spec says the console's name goes in the window title, and an old capture's saved title ends in `| quinn`. The capture used today has a saved title with **no** name, only the frame rate, which changes. OBS matches a title when it hooks the window, and `Slippi` is set to fall back to any window of the same type, so today it could hook Side's window.
- **`Game` and `Player` are the same scene underneath.** Both nest `GameScene`, the side panel and the scoreboard. `Player` lays the camera and the players bar over them.
- **Advanced Scene Switcher moves between them**: two active macros compare a picture with a black image and go to Game when there's a game and to Player when there isn't. They look set to watch `GameScene`, not the `Slippi` source. If so, they follow whichever game `GameScene` shows, with no change. To confirm in stage 0.
- **`Slippi` is also in "Clip Feed"**, which is always being drawn, so its capture stays hooked when it's hidden in `GameScene`.

## How it works

### Setups (`app/lib/setups/`)

- `createSetup({ id, folder })` builds what a setup owns: a `ScoreboardStore`, a `PortMap`, the live game (`currentGameState`, `currentRawPlayers`), a folder source, the modes, and the modules that listen to one set: mains learning, set stats, auto-report, hands-off mode, report and start. These are the existing factories, called once per setup.
- **Shared by both:** the start.gg client and event service (one loaded event, its lists and its request budget), the player DB, OBS, the player stats' saved histories, the replay uploader and stream-set history, the settings, the casters, the best-of rules, the stats popup's settings and the bracket overlay.
- `setups.js` owns three values: `onAir` (`main` | `side`), `camera` (on or off, for Side) and `open` (the tab). It is the only thing that changes them.
- **Main keeps its save file and shape** (`live-state.json`), with the shared sections in it. Side has `live-state-side.json`. `setups.json` holds whether Side is on, its folder and name, and the three values above. All in `app/data/`.
- **Side is off until it's turned on.** Off, no second source polls, no tab shows, and nothing is asked of OBS.

### Which set a press changes

- **The open tab is shared by every device**, because hotkeys belong to the whole PC. Changing it on a phone changes it in the OBS dock.
- **Putting a setup on air opens its tab.** Changing the tab never changes what's on air.
- **Every dock and Stream Deck command says which setup it was drawn for.** If the tab has changed since, the app refuses it and the dock says so, the way the Player list already refuses a stale row. A press can't land on the other set because someone else changed the tab a moment before.
- A hotkey has no screen, so it takes the open tab, and its log line names the setup.
- **The stats popup belongs to what's on air.** Its key on the off-air tab is off and says why. A popup that's up comes down before a change of setup, and the setup coming on air starts with it down.

### Going on air

`Main`, `Side` and `Side, no cam`, from the dock, the Stream Deck or a hotkey (left unbound until the operator picks chords). In order:

1. The stats popup comes down.
2. In `GameScene`, the setup's capture and its sound turn on and the other's turn off. Items, never mutes, as Bair's switch does: `Slippi` and `MeleeAudio` for Main, `Slippi Side` for Side, whose sound is its capture's own.
3. The overlays get the other setup's set, stats and camera choice in one patch.
4. OBS cuts to `Game` (the scene's name is a setting).

- **If OBS refuses step 2, nothing else happens** and the dock says which source failed: the old setup stays up whole, so the names never disagree with the game. With OBS not connected, the overlays still change and the dock says the picture didn't.
- Pressing the one already on air does nothing, except that `Side` and `Side, no cam` change the camera choice.
- The dock warns, without stopping the press, when the setup has no set loaded or its mirror has no picture.
- On a restart, or OBS reconnecting, the app puts the items back to match `onAir`. It doesn't change the scene.

### OBS

A script, `app/scripts/side-setup-obs.js`, in the style of the existing two (it remembers its names per collection and is safe to run again), adds:

- `Slippi Side`, a game capture, in `GameScene` with the same crop and place as `Slippi`, off.
- `Slippi Side` in "Clip Feed", off the frame's right edge, so its capture stays hooked while Main is on air. Clips never show it. `clip-feed-obs.js` has to leave it there on a re-run.
- `/o/set-stats` in `Player`, off, for the no-camera set (below).

The script and the app tell the two windows apart by whichever way stage 0 proves.

### No camera

- **The side panel**: the top section goes, and the card area runs from under the tournament name to the bottom, about 980px tall instead of 650. Every card gets a layout that uses the height, bigger type first and then more rows. The camera choice travels in the overlay state, so the source's address never changes. The operator sees every card as a picture before this goes further.
- **In OBS**, the app hides `PlayerCamScene` in `Game`. In `Player` it hides `PlayerCamScene` and the players bar, and turns `/o/set-stats` on. What's left in `Player` is the Game layout, so when the scene switcher goes to Player between games, viewers see no change, and the stats popup still has somewhere to draw.
- Main, or Side with the camera, puts all of it back.

### The dock

```
[ Main  2-1 ● ]  [ Side  1-1  game live ]      ON AIR: Main
+--------------------------------------------------+
|  OFF AIR: you're changing Side                   |
|  Player C   1  -  1   Player D                   |
|  [Swap] [Ports] [Report] ...                     |
|  [Main]  [Side]  [Side, no cam]    <- put on air |
+--------------------------------------------------+
```

- The tab bar sits in the header, on every page, with each setup's score and whether a game is live. It shows only with Side on.
- On the off-air tab the Scoreboard says so in words and in colour, all the time it's open.
- Up next, Ports, Every set, Crew battle and the character picker all act on the open tab. A set loaded on one setup can't be loaded on the other: its row says where it is.
- Questions and problems from either setup show whichever tab is open, and name their setup: Report, the auto-report countdown, ports that are a guess, a changed name.
- **Settings → Wii → Side setup**: on or off, the folder (picked from the Launcher's), its name, and the Game scene's name. It refuses Main's folder, and it can't be on together with the app's own Wii link.

### start.gg, stats, replays

- One event is loaded for both. When a TO starts the bracket and every set is renumbered, both setups follow their match.
- Auto-report and hands-off mode work for each setup, each with its own switch for hands-off, its own countdown and its own unsure games. Neither ever changes what's on air.
- **"Our stream" on start.gg:** Main's set is marked when it loads, as now. Side's is marked when it first goes on air, so players aren't called to a stream that isn't showing them.
- Player stats load for both pairs, on-air first, inside the existing request budget.
- A Side set's replays are saved and uploaded like any stream set, whether or not it was ever on air.

### Clips

While Side is on air, auto-clips are paused and Save clip is off, with the reason in its tip: the clip feed holds Main's game, and the PTZ may be pointing at Side. The break scene keeps playing the clips already saved.

## Stages

Each works alone, and each is checked before the next.

0. **Prove the mirrors.** Two Wiis (or two `fake-wii.js` stand-ins), two Launcher mirrors, two captures in a throwaway scene. Pass: each capture finds its own window after the mirrors are opened in either order, after one is closed and reopened, and after OBS restarts, and each has only its own sound. Also confirm what the two macros watch, and the load on the PC with both mirrors and the stream running. **If the windows can't be told apart, stop and come back to the operator** with the choices: the app points each capture at its window itself, or Side comes in on a capture card.
1. **Two setups inside, Side off.** No visible change. Every existing test passes, and a replayed set gives the same state as before.
2. **Side off air.** The tab, loading, scoring, ports, reporting, both sets surviving a restart.
3. **On air.** The three keys, the OBS script, the overlays following.
4. **No camera.** The tall side panel and the scene changes.
5. **The rest.** Side's stats and replays, the Stream Deck's keys (Main, Side, Side no cam, change tab), preflight, the docs, then the rehearsal above.

## Tests

In the files that cover each area, plus one new `tests/setups.test.js`. Only what would go unseen until it's on stream:

- Games ending on both setups at once each land on their own set.
- A command drawn for one tab is refused after the tab changes.
- The overlays never get a patch that mixes two setups, and a page that connects mid-change gets the one on air.
- A failed OBS switch leaves the old setup up.
- A set that fits the games on both setups isn't named on either.
- With Side off, the state sent to overlays and dock is the same as today's.
- One set can't be loaded on both.

## Left to the builder

- How the overlay channel numbers its patches when the setup behind them changes. A gap must still make a page ask for everything.
- Whether the shared sections move out of the store or stay in Main's.
- The layout of each tall card, within "bigger type first, then more rows".
- Names of routes, events and files, except those given here.

## Calls made here, not by the operator

- The open tab is shared by all devices, and a stale press is refused.
- Side's set is marked on our stream when it goes on air, not when it loads.
- Auto-clips and Save clip are off while Side is on air.
- Replays of a Side set that was never on air are uploaded too.
- One start.gg event for both setups.
- Side can't run together with the app's own Wii link.
- New hotkeys start unbound.
