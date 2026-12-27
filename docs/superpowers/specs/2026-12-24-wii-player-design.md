# Our own Wii player, in place of Slippi's mirror: design

Status: **built, stages 1 to 4** ([the player's results](#results-of-stages-1-to-3-2026-12-26), [the app's](#stage-4-in-the-app-2026-12-26)), approved 2026-12-24. The player has been on real Wiis; the app starting it has only been in a separate OBS. Off until it's set up on the stream PC ([how](../../WII.md#our-own-player-libconsoleplayersjs)); the mirror is the stream's until then.

Words used here: the **player** is the new program that draws one Wii's game. The **mirror** is the Slippi Launcher's playback Dolphin window, which does that job today. The **OBS plugin** is the small add-on that puts the player's picture and sound into OBS. The **cushion** is the few frames the player holds back so that a late one doesn't show. A **repeat** is a game frame shown twice in OBS; a **skip** is one never shown.

## Why

The game on stream has a constant small judder, and the operator has seen it slow down when a lot is happening. With up to four Wiis on stream at once there can now be four mirrors open. The operator wants a player that does one thing, show what a Wii is playing at 1080p and a steady 60 fps, and that holds up when everything is running.

**It worked if**, in OBS recordings with four games playing at once, the main game repeats only the frames that OBS's own rate forces, skips none, stays the same distance behind the Wii all the way through, and does all three better than the mirror under the same conditions. Then a session on a real Wii has to agree.

## What the trial showed (2026-12-24)

Run on the stream PC (Ryzen 5 7600X, RTX 2070 Super, 32 GB) with [Melee Unlocked](https://github.com/Hero88go/melee-unlocked) 1.1.11, a native Windows build of Melee that plays Slippi files, against a copy of the Launcher's playback Dolphin. Both followed files growing at game speed, like a live Wii's.

- **The judder is timing, not load.** The Wii sends about 59.94 frames a second, the monitor refreshes at 59.94 and OBS takes 60, each on its own clock. The mirror has no cushion, and a window that isn't in front is drawn less evenly. With four open, three are never in front.
- **The native game is accurate.** 59 console games (43 singles, 16 doubles; 636,951 frames) were played and compared with what the Wii recorded: 42 matched on every frame, and 17 had position differences under 0.0001 units on up to 106 player-frames in a game. None drifted.
- **It isn't lighter than the mirror.** For each window: 0.26–0.43 CPU cores, 3–5% of the graphics card and about 1 GB of memory. The mirror as set today takes 0.23–0.35 cores, 4–7% and 0.6 GB, and only 1–2% of the graphics card with supersampling and VSync off.
- **A cushion helps the native player.** Four at once with uneven delivery: 47.7–49.4 new pictures a second as shipped; 59.1–59.95 with five frames in hand and VSync (59.94 is perfect). The mirror didn't get reliably steadier with the same cushion (49.6–59.95 over both sets of settings).

**What it didn't show:** anything inside OBS (it measured windows on the monitor), a real Wii's delivery (the uneven pattern was made up), or the PC while streaming. The slowdown under load never appeared. So the gain in OBS is expected, not proven, and stage 2 below exists to prove or disprove it before the rest is built.

## Goals

- **1080p at a steady 60 fps**, one new game frame for each OBS frame wherever the Wii has sent one.
- **Main stays a small, fixed distance behind the Wii**, about 3–4 frames (50–67 ms), so the player camera can be lined up with it once and stay lined up.
- **One to four at once** on the stream PC, beside the stream, the clip buffer and the overlays.
- **The same picture as the mirror**, so that no scene, crop or overlay has to move (details below).
- **The app's behaviour doesn't change**: the scene switcher, score cards, On stream, Several and the clip feed work as they do now.
- **Always replaceable by the mirror** with one press in the dock.

## Non-goals

- Playing the game, controllers, netplay, menus, mods, or watching old replays.
- Any size but 1080p, any rate over 60, widescreen, or better-than-Wii graphics.
- Replacing the Launcher's connection. It keeps the Wii's single connection and goes on writing the game files, which scoring, reports and uploads also use.
- Bair Necessities in the first version. Its own capture switching is a later stage.
- Publishing the player for other people.

## Anti-goals

It has failed, even if it runs, when:

- it draws anything over the game that the Wii didn't, such as a prompt, a tip or a message;
- it shows a game that didn't happen, because the native game drifted from the Wii's;
- a fault in it takes down OBS, the app or the scoring;
- it's smooth on its own but costs OBS frames while streaming.

## Approaches

1. **Our own player, feeding OBS directly (picked).** Melee Unlocked cut down to a player with no window, plus an OBS plugin that takes the next finished frame each time OBS draws. The monitor, window focus and OBS's game-capture hook drop out. It's the most work, and the plugin has to keep up with OBS.
2. **Our own player in a window**, captured as the mirror is today. No plugin, but the clocks and window focus still cause judder.
3. **Keep the mirror and give it a better feed**, with supersampling off. The least work, but the trial didn't show it getting reliably steadier.

Picked by the operator on 2026-12-24, with one Wii proven in OBS first. **Approach 3 is what's left if stage 2 fails.**

Melee Unlocked is the base because, of the ports found, it's the one that already plays console games from a file that's still being written. The others found were GD's Melee (Rust), melee-pc (aurora) and a browser viewer, melee-3d-viewer. None of those was run.

## What the operator decided

- **Main's delay** is small and fixed. The sides may run later if that makes them steadier.
- **Between games the picture is black**, like today. The scene switcher and score cards read that.
- **The look is the mirror's.** The game's own name tags and P1–P4 arrows stay. Nothing of the player's own goes on top of the game: no prompts, tips or messages.
- **The one addition is the dimming the mirror has now**: the percents and stocks fade when a character is behind them (the Gecko code *HUD Transparency v1.1* by UnclePunch, on in the Launcher's playback settings).
- **It replaces the mirror on the numbers** and a session on a real Wii. It doesn't need a whole event with the mirror on standby.
- **The mirror is opened only if it's needed**, not kept running.
- **No deadline.**

## How it works

```
Wii → Slippi Launcher (Connect) → live .slp in that Wii's folder
                                    ├→ the app: scoring, reports, uploads (unchanged)
                                    └→ the player: reads it, plays it, draws 1080p frames
                                          ↓ finished frames and sound, shared on this PC
                                       the OBS plugin: one source per Wii
                                          ↓ OBS takes one frame each time it draws
                                       scenes, clip feed, stream
```

**The player**, one per Wii:

- Is started with a Wii's nickname and folder, and follows the newest live file there by itself. It stays running between games and gives black until the next one starts.
- Has no window, menu, launcher, spectator server or network use. What isn't needed for showing a game is left out of the build, or off.
- Plays every frame of the game in order, even ones it won't show, because the picture depends on all of them.
- Keeps finished frames a little ahead, so that one is always ready when OBS asks.
- If it's started mid-game, runs through the game so far as fast as it can, in black, then shows it live. The trial's speed (about 1,100 frames a second without drawing) makes that some 10 seconds for a three-minute game.
- Reads the operator's own Melee 1.02 disc image where the Launcher already has it. It's never copied.

**Timing:**

- The OBS plugin asks for a frame on each OBS frame, and that is the only clock for the picture.
- OBS at exactly 60 is faster than the Wii at 59.94, so **one frame has to repeat about every 17 seconds**. It's a single repeat, made on purpose when the cushion runs one short. OBS stays at 60. Stage 2 also measures it at 59.94 in a test profile, and if that's clearly better the operator gets the choice, with what it does to the cameras.
- **Main:** a cushion of 3–4 frames, set from what the real Wiis' delivery needs. If the Wii goes quiet for longer, the last frame holds. When it's back, frames are skipped evenly until the delay is what it was, within a second.
- **A paused game isn't a late one.** The Wii sends nothing while it's paused, so the last frame holds, and nothing is skipped when play goes on: the cushion just fills again. A late delivery comes back as a burst of frames, a pause doesn't.
- **Sides in the Several scene:** a cushion of up to half a second. Longer would put the score on the overlay visibly ahead of the game.
- **A side put on stream by itself takes Main's delay**, so the camera lines up there too. The change is made while the picture is covered, by the same steps that change Wiis today.

**The picture:** a 1920×1080 frame with the game exactly where the mirror has it, black bars included: 1314 pixels wide, starting 307 from the left (the Several scene crops 307 and 299 off the sides). So a source can take the mirror's place in a scene with the same position and crop. In particular:

- percents and stocks where the mirror has them (its *Center Align 2P HUD* code is on), with the dimming above;
- the game's own name tags, P1–P4 arrows and off-screen bubbles, as the mirror shows them (Melee Unlocked hides name tags unless told otherwise);
- none of Melee Unlocked's own prompts, tips or seek bar;
- nothing on screen between games (the mirror's *Hide Waiting For Game* code is on).

**Sound** comes through the same OBS source, in step with the picture. The app goes on deciding which Wii is heard. A repeated or skipped frame mustn't click.

**The OBS plugin** holds no game logic. If its player is missing, frozen or restarted, it gives black and silence and picks up again by itself. It's installed in the plugin folder OBS 34 needs (`C:\ProgramData\obs-studio\plugins\`).

**The operator** presses **Connect** in the Launcher for each Wii, as now, and not Mirror. The rest starts by itself.

**The app:**

- Starts a player for each Wii that uses one, notices when it stops, starts it again, and says so in the dock's problems. A player goes on through a restart of the app, as a mirror does.
- Has a choice for each Wii: **New player** or **Slippi mirror**. Changing it swaps the OBS sources, picture and sound, wherever that Wii is shown, the clip feed included. Going back to the mirror needs its window open; if it isn't, the dock says to press Mirror in the Launcher.
- Treats a running player the way it treats an open mirror now (`lib/console/mirrors.js`), so score cards and "that Wii's mirror is closed" stay right.
- Leaves `on-air.js` as the one way a Wii goes on stream. Only the part that points a capture at a window doesn't apply to a player's source.
- Extends `scripts/side-setup-obs.js` to make the new sources, with a preview of what it would change first, as now.

## Constraints

- **The stream PC is also where this is built and tested.** Nothing changes in the live OBS scenes, the Launcher or its Dolphin until the operator says so. Tests use a copied scene collection and test nicknames.
- **It needs build tools that aren't installed**: Microsoft's C++ build tools (2022), CMake, Ninja, a GCC 14 or newer for Windows, and OBS's development files. They're several gigabytes, and each download is asked for first.
- **It needs a pinned version of Melee Unlocked's source** (1.1.11). Newer ones are taken on purpose, after the accuracy check, never automatically.
- **Licences:** Melee Unlocked is GPL-3.0, OBS plugins are GPL too, and the decompiled game code has no licence of its own. So the player lives in its own local git repository beside this one, with nothing put online. This repository only gets the app's side of it.
- Windows, one graphics card, OBS 33 today and 34 later.

## How it's tested

**The measurement is what viewers get.** Each test is recorded in OBS at 1080p60. Melee's match clock changes on every frame, so reading it in each recorded frame says exactly which game frame that was. This needs nothing from the player or the mirror, so both are judged the same way. The reader is itself checked first, on a recording with repeats and skips put in on purpose. Time spent paused, before GO and after GAME! isn't counted, since the clock stands still there.

**The mirror is tested at its best**: with supersampling and VSync off, as well as set as it is today. Beating a badly set mirror wouldn't mean anything.

**Conditions:** one game and four; even delivery, and delivery copied from the real Wiis (their files' growth is timed first); the PC quiet, and with the overlays, the clip buffer and a recording at the stream's settings all on. The last step is a private test stream, which the operator starts.

**To replace the mirror on Main, all of these must pass:**

| | Pass |
|---|---|
| Repeats | No more than OBS's 60 against the Wii's 59.94 forces (about 3.6 a minute), plus at most one more in 10 minutes |
| Skips | None in 30 minutes with even or real-Wii delivery, except after a gap longer than the cushion |
| Against the mirror | Fewer repeats and skips than the better-set mirror in each of three runs, under the same conditions |
| Delay | Within one frame of its setting for 30 minutes |
| Accuracy | At least 100 console games, singles and doubles, on every tournament stage: none ends differently, and no position is out by more than 0.01 units |
| Picture | Beside the mirror on every tournament stage: the same layout, tags, arrows and dimming, nothing added on top, no missing effects |
| Sound | No clicks in 30 minutes, and within two frames of the picture |
| Load | With four players and everything on, OBS loses no frames. No player takes more of the graphics card than today's mirror (4–7%), or more than half a CPU core |
| Memory | Level after three hours of games. The aim is the mirror's 0.6 GB; up to 1 GB passes |
| Real Wii | At least 20 games, with pauses, a quit-out, doubles and the Wii unplugged mid-game: black between games, back by itself every time |

The sides must pass all but the delay row, and may repeat or skip up to one frame a minute more.

## Stages

Each ends with numbers to look at. Stage 2 can end the project.

1. **Build and measure.** Build Melee Unlocked from source unchanged and get the trial's accuracy again. Time how the real Wiis' files grow. Make the clock reader, and measure the mirror in OBS with it, so there's a number to beat.
2. **One game in OBS.** The player with no window, the OBS plugin, black between games and the cushion, playing recorded games. **If it doesn't beat the better-set mirror in OBS, stop here**, and look at approach 3 with what was learnt.
3. **The right picture and sound.** The mirror's layout, tags and arrows, the dimming, none of the player's own prompts, and the sound.
4. **Main in the app.** Starting and watching the player, the New player / Slippi mirror choice, and the OBS script. Then a session on a real Wii and lining up the camera. Once the table above passes, Main uses it.
5. **The sides**, up to four at once: their longer cushion, the change of delay when one goes on stream, the whole load test and the private stream.
6. **Finish.** Preflight checks, the operator's guides (`TOURNAMENT-DAY.md`, `SEVERAL-WIIS.md`, `WII.md`, `OBS.md`), and Bair.

## Results of stages 1 to 3 (2026-12-26)

**It beat the mirror in every game but one on the real Wiis, and matched its repeats in that one (10 seconds long).** In full: `C:\Stream Stuff\wii-player\measure\results.md`.

**Live, 2026-12-26:** 12 games on Main and Side, 22.5 minutes of play, our player and a copy of the mirror (set up as today's) in one recording of a separate OBS. The table above asks for 20 games; every kind it names was played.

| A minute | Our player | Mirror |
|---|---|---|
| Repeats (the clocks force 3.6) | 3.6 | 102.7 |
| Skips | 0 | 98.8 |

Ours is one frame behind the mirror, two at times. Pauses, quit-outs, doubles, games 10 seconds apart and a pulled cable all came through. The first five games found a real fault: a Wii writes a game's opening in pieces, and the player opened it too early, which cost a few frames of an entrance or, twice, the first 15 and 55 seconds. It waits now, and all seven games since showed from their start.

**After the live games,** ours and the mirror played the same games side by side, and every difference was followed to its cause:

| | Ours against the mirror |
|---|---|
| Picture | On six stages, 0.43 to 0.55 out of 255 apart; two mirrors are 0.37 to 0.52 apart |
| Sound | The same loudness, balance and music, within 0.6 dB in every band. GAME! plays out and rings off alike |
| Accuracy | Every recorded console game, 2,389 of them, 115 hours: 2,388 exact. The other was a millionth of a unit out for one frame, and is exact since that was fixed |

What was found and fixed: GAME! cut short, random numbers drawn differently on Battlefield and a frozen Stadium, the Bob-omb that went off early, rounding that differed from the console's in the last digit, and shades and lighting that were slightly off.

**One difference is on purpose: the stock icons.** Behind a character, the mirror's fade for 8 frames and then snap back to solid while the character is still there. Ours stay dimmed until the character leaves, which is what was asked for. The percents behave the same in both.

**Before that, without a Wii,** the Wiis' own recordings were fed in at the Wii's speed (an earlier build):

| | Got |
|---|---|
| Repeats and skips, three hours with four players and everything on | 3.47 repeats a minute (the clocks force 3.6). No skips in play; four single frames before GO |
| The mirror, a minute at a time | 63 to 276 repeats and 60 to 272 skips at its best settings, 22 to 270 and 20 to 267 as it's set up today |
| Accuracy | 2,370 console games: 2,368 exact. The other two are exact since the fixes above |
| Picture | The mirror's on every stage, with its dimming, tags and arrows |
| Sound | No clicks in the 20 of 30 minutes that could be compared, 12 to 15 ms behind the picture |
| Load | OBS lost none of 648,000 frames. Each player: 0.28 of a core, about 3% of the graphics card, 0.55 GB and level |
| Faults | 37 of 37 |

The cushion is three frames, from the real Wiis' timing: 99% of frames come within 9 ms of even, and the worst was under four frames late. The players need `--volume 25`, the level of the stream's mirror.

**Rehearsed with the app, 2026-12-25** (four players, a separate OBS, a copy of the app, Hundred Acres #60 played back): the auto overlay, the player camera, sound and score cards work with it.

## Stage 4: in the app (2026-12-26)

Built for every Wii at once, not Main first: a side needed nothing more. How it works and how to set it up are in [WII.md](../../WII.md#our-own-player-libconsoleplayersjs).

**Tested end to end** (`measure/e2e.js`, 47 checks, all passed): a separate OBS, a copy of the app with its own data, and four Wiis' recordings fed in at game speed. It turns Main over to the player and back, on stream and with a game on; ends a player mid-game; restarts the app mid-game and between games; gives it a disc image that isn't there; puts a side on, and all four in `Multi`; takes a Wii off; saves a clip; and runs preflight. Pictures are judged from OBS's own screenshots.

The finished build also passed every fault test again, and 200 recorded games on it were all exact.

**Since the first test with two real Wiis (2026-12-26):** the game fills columns 303 to 1620, all that any of the scenes shows (it stopped at 1614, which left a black line beside it in Multi); its last picture is held for 3 seconds, so nothing changes over black; and a side has 30 frames in hand. Fed the same late frames (eight, 0.15 to 0.46 seconds), 3 frames in hand gave 99 repeats and 95 skips, and 30 gave 3 and none. The half second was more than the operator wanted, so a side now has 6 (a tenth of a second): it hides what a sound network does, not stalls like those.

What differs from the plan above:

- **A player ends with its game and the app starts the next**, rather than running all night. Nothing of one game can reach the next.
- **One that joins a game late is black for longer than the trial's speed said**: about 18 seconds at three and a half minutes in, measured. So the dock asks before a change viewers would see.
- **Both a Wii's mirror and its player stay in OBS**, one of them off, so going back is one switch.
- **Bair Necessities keeps the mirror.**

**Still open:** a session on a real Wii through the app, eight more real games than the twelve so far, and the player camera's delay lined up with the player, which is a frame or two behind the mirror.

## Risks

- **It may not win in OBS.** That's what stage 2 is for.
- **A Melee Unlocked bug on some stage or effect.** The accuracy check covers positions, not looks, so stage 3 compares pictures. Its log named one unported code during the trial, though those games still matched.
- **An OBS update breaks the plugin.** The mirror is one press away, and preflight checks that the plugin loads.
- **A crash mid-set.** The player restarts and runs through the game so far, so viewers see black for some 10 seconds or more. Opening the mirror takes at least as long. The operator chose this over keeping a mirror running.

## Left to the builder

How frames and sound cross from the player to the plugin; which of Melee Unlocked's renderers to use; how the dimming and centred percents are brought over (run as the original codes or rewritten); how a side's delay is changed under the cover; how the sound follows the Wii's rate; file layout, names and logs.
