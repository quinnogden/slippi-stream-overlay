# A second Wii (the Side setup): design

Status: **built**. Approved 2026-12-23, **widened 2026-12-24** (next section, which wins where it differs from the rest). How it works now is [SEVERAL-WIIS.md](../../SEVERAL-WIIS.md). Four real Wiis at once, and the load of a real stream, haven't been tried.

## Widened on 2026-12-24

**The main goal is now every Wii running its own sets**: the app reads each Wii's game files, works out the set, starts it, scores it, reports it, uploads it to LuckyStats with its files, clears and waits for the next. Showing one of them on stream is the second goal, and showing two to four at once the third.

What the operator decided:

- **Up to four setups**, Main included: `main`, `side`, `side2`, `side3`, the Wiis' nicknames. Everything below that says "Side" goes for each of them.
- **Fully automatic reporting on every one.** The operator keeps friendlies off tracked Wiis: a **Tracking** switch per setup, or disconnecting it in the Launcher.
- **A setup scores with its mirror closed.** The Launcher's Connect alone writes the game files; Mirror is only for a Wii that's to be seen.
- **Several at once is one look**: a featured game with one to three small ones, in a scene of its own (`Multi`, page `/o/multi`). A Wii with its mirror closed gets a score card there. No camera and no stats popup in it, and only the featured game's sound.
- **start.gg stations are an optional extra**: a setup can be given a station number, and the set the TO put on that station is the first choice there, if the characters fit.
- **The time between games is a fallback** for matching files to a set (below).
- **Stats and clips are only for the Wii on stream by itself.** One in the background has its games and score tracked, and nothing else is looked up until it's put on stream.

What follows from it:

- **In the background** a Wii's set is still named, reported, uploaded and cleared: that takes its games, the bracket already loaded and the set's start.gg details its upload needs. Off are the players' histories and ratings, reading its replays for the popup, the popup itself and looking for combos. Put on stream, its set's games are read and its players looked up then: seconds, or up to a minute for a player the app has never seen.
- **Clips follow the Wii on stream**, whichever it is (this replaces "Everything but clips" below). So the clip feed shows that Wii's game, and its cameras only when that Wii has the camera. Combos from before it came on are never clipped.
- **With several on stream** there are no stats and no clips.
- **No two setups take one set.** A set with a player who is already in a set on another setup is ruled out, and a set that fits the games on two setups isn't named on either.
- **A capture's window must end in exactly its Wii's nickname**, so `side` never takes `side2`'s.
- **A closed mirror asks before going on air** (instead of the warning below that didn't stop the press).
- A Wii with nothing connected to it announces itself on the network, and the dock says so.
- Turning off or removing the setup on air is refused. Removing one with a set loaded asks first, and never deletes replays.
- Going to Bair puts Main back on air first. After any change of Wii, clips wait 15 seconds, for what the buffer still holds.
- Hands-off never changes what's on air. **Auto overlay** does, when it's turned on (asked for 2026-12-24): [SEVERAL-WIIS.md](../../SEVERAL-WIIS.md#what-changes-by-itself). A restart comes back with the same setups on air.
- One start.gg event is loaded at a time, for every setup.

### Time between games, the fallback (asked for 2026-12-24)

Characters come first. When they don't settle which set a Wii's games are, the app goes by which files were played close together.

**Measured** on this PC's files: 177 gaps between two games of one set (17 singles sets from one night, 85 doubles sets from 30), from the end of one game to the start of the next. Half were under a minute and the longest was 2.3 minutes. After a set, the next game came anywhere from under a minute to 15 minutes later, and within 3 minutes 55 times in 85. (The doubles sets were put together from runs with no gap over 7 minutes, so a longer break inside a set wouldn't have shown.) Only 64 of 174 groups of doubles games had exactly one start.gg set finishing when they did.

So **more than 3 minutes is a new group, and less says nothing**. A group is one Wii's games on the same ports with no longer gap than that. It's used to:

- **End a run with no name.** The games before the gap go to Waiting for a name.
- **Tell a new set from friendlies.** The same two characters on the same ports after a gap are judged again, instead of being taken for friendlies.
- **Pick up missed games.** Files in the same group that the app didn't score (it was off, or restarting) go on the set, instead of only holding its report.
- **Match a waiting group to a set somebody else reported**: start.gg shows exactly one set that finished when the group did, with the same score, and the characters don't rule it out. The files go on that set and upload. start.gg already has the result, so nothing is reported.

**It never names a set that would then be reported**: on its own, time fits more than one set too often, and a wrong name reaches the live bracket. At most it puts the likeliest set first in the question.

**The stages are now:** 1 the list of setups inside, with only Main on · 2 every Wii runs its own sets · 3 one Wii on stream · 4 two to four on stream · 5 one Wii with no camera · 6 the Stream Deck, preflight, the docs and the rehearsal · 7 hands-off doubles ([the check, and what was built](2026-12-23-hands-off-sets-design.md#doubles-checked-on-2026-12-24)).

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

- Two streams at once.
- Bair. With Bair on, the Side setup is off and its keys are hidden. It can follow later.
- Moving the PTZ from the app. The operator turns it.
- Stats or clips from a Wii that isn't on stream.
- More than four setups.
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
- Side gets everything but clips. *(Clips too, since 2026-12-24, while it's on stream.)*

## What was found

- **The Launcher already runs one mirror per Wii** (its source keys mirrors, and the playback Dolphins with them, by the console's address, with no limit found). This PC's Launcher has two connections, both with nickname folders on, so each Wii writes to its own folder under `C:\Slippi\Spectate`. The app watches one of them.
- **OBS can tell the two windows apart by the Wii's nickname** (stage 0, below). `Slippi` can't as it's set today: its saved title is out of date in both scene collections, so it falls back to any mirror, and it took the other Wii's when its own closed.
- **`Game` and `Player` are the same scene underneath.** Both nest `GameScene`, the side panel and the scoreboard. `Player` lays the camera and the players bar over them.
- **Advanced Scene Switcher moved between them** (the app does since 2026-12-24): two active macros compare a picture with a black image and go to Game when there's a game and to Player when there isn't. In the Hundred Acres collection both watch the scene `GameScene`, not the `Slippi` source (confirmed in stage 0), so they follow whichever game `GameScene` shows, with no change.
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
- `Slippi Side` in "Clip Feed", off the frame's right edge, so its capture stays hooked while Main is on air. While Side is on, it takes the game's place there and `Slippi` moves off the edge. `clip-feed-obs.js` has to leave it there on a re-run.
- `/o/set-stats` in `Player`, off, for the no-camera set (below).

**Each capture takes only its own Wii's mirror**, by the nickname its window title ends in (`… | HLE | main`, `… | HLE | side`):

- Both captures, `Slippi` included, are set to **Window title must match** (`priority: 1`), so one with no window stays empty instead of taking the other's.
- The rest of the title holds Slippi's version and the renderer, so a title saved once stops matching at the next update. The app finds the window ending in the setup's nickname in the list OBS offers for the capture, and sets it. (The list is how OBS's own properties window fills its menu; reading it from the app is still to be tried.)
- The compatibility hook is off (`anti_cheat_hook: false`), as `Slippi` has it. It's on by default, and with it on a capture got stuck on a reopened mirror whose game was paused.
- One capture per mirror, shared by every scene that shows it: a second one on the same mirror fails.
- The two Wiis need different nicknames (slippi-wiiconf). Preflight and the Side setup settings say so when they match. Renaming a Wii also moves its games to a new folder, so `SLP_FOLDER` has to follow.

### No camera

- **The side panel**: the top section goes, and the card area runs from under the tournament name to the bottom, about 980px tall instead of 650. Every card gets a layout that uses the height, bigger type first and then more rows. The camera choice travels in the overlay state, so the source's address never changes. The operator sees every card as a picture before this goes further.
- **In OBS**, the app hides `PlayerCamScene` in `Game`. In `Player` it hides `PlayerCamScene` and the players bar, and turns `/o/set-stats` on. What's left in `Player` is the Game layout, so when the scene switcher goes to Player between games, viewers see no change, and the stats popup still has somewhere to draw.
- Main, or Side with the camera, puts all of it back.
- **As built (2026-12-24):** 11 finished sets and 6 run rows on the tall cards, the rest is bigger type. In `Game` the camera is turned off 2.5s after the press, once the panel has closed over it. The clip feed's cameras go off too, so those clips have black there.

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
- Player stats load for the pair on stream only.
- A Side set's replays are saved and uploaded like any stream set, whether or not it was ever on air.

### Clips

Clips are of the Wii on stream: the clip feed shows its game, and the cameras only when it has the camera. For 15 seconds after a change of Wii, auto-clips are paused and Save clip is off, with the reason in its tip: the buffer still holds the other game. The same while several are on stream. The break scene keeps playing the clips already saved.

## Stages

*(As first approved. The order now is at the top; stage 0 stands.)*

Each works alone, and each is checked before the next.

0. **Prove the mirrors.** Two Wiis (or two `fake-wii.js` stand-ins), two Launcher mirrors, two captures in a throwaway scene. Pass: each capture finds its own window after the mirrors are opened in either order, after one is closed and reopened, and after OBS restarts, and each has only its own sound. Also confirm what the two macros watch, and the load on the PC with both mirrors and the stream running. **If the windows can't be told apart, stop and come back to the operator** with the choices: the app points each capture at its window itself, or Side comes in on a capture card.

   **Passed on 2026-12-23** (OBS 33.0.3, Slippi playback 3.7.0, two real Wiis, in the Bair collection). With both named `quinn` the titles were identical and it failed. Named `main` and `side`, each capture held its own window with the mirrors opened in either order, with either one closed and reopened, and after OBS restarted, checked against the live game files. With `main` closed, `Slippi` stayed empty. Both games running: about 13% CPU and 25% GPU, no dropped frames.

   **Not covered:** the load while streaming, and hearing the sound (OBS's log shows each capture taking its sound from its own mirror's window, but nobody listened). Both belong in stage 3's check, with the Hundred Acres collection.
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
- Auto-clips and Save clip are off for 15 seconds after a change of Wii, and while several are on stream.
- Replays of a Side set that was never on air are uploaded too.
- One start.gg event for both setups.
- Side can't run together with the app's own Wii link.
- New hotkeys start unbound.
