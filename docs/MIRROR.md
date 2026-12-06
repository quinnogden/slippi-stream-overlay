# The console mirror: one app and OBS

The plan for folding the Slippi Launcher's console mirror and a mirror-only copy of Melee Unlocked into the app, agreed on 2026-12-05 and approved on 2026-12-06. **On hold: nothing is built yet, and development waits until the owner starts it.** The next step then is an implementation plan for phases 0 and 1. Each phase's working notes go under it as it lands, the way [BAIR.md](BAIR.md) does.

## What it is

Today a stream needs three programs besides OBS:

| Program | Its job |
|---|---|
| This app | The scoreboard, the event, the overlays, the dock. Reads each game from a `.slp` file in `SLP_FOLDER`. |
| Slippi Launcher | The console mirror: connects to the Wii, writes the live `.slp` files, finds consoles on the network, and launches the playback Dolphin. |
| Slippi's playback Dolphin | Draws the mirrored game for OBS to capture. |

After this plan, the stream PC runs **this app and OBS, and nothing else the operator opens**. The app connects to the Wiis itself, and a fork of [Melee Unlocked](https://github.com/Hero88go/melee-unlocked) (Melee compiled natively from the decompilation) draws the on-air game. The app starts, watches and restarts that fork. A **capture card** on the stream Wii shows menus between games and is the picture of last resort.

**Why, in the owner's words:** combine the three main apps that run a tournament into this one. Nothing is added from the originals beyond what the stream uses. Their updates aren't followed: anything useful upstream is merged by hand.

## Goals, non-goals, anti-goals

**Goals**

- The stream runs with only this app and OBS open.
- The app finds every Wii running Slippi Nintendont on the network, connects to the ones the operator picks, and remembers each by its hardware address, so a Wii whose IP changes is still found.
- One Wii is **on air**, and the operator changes which one from the dock.
- The on-air game is drawn by the port in OBS's **"Game"** scene, and the capture card shows through between games.

**Non-goals**

- Online play, Slippi accounts, the Launcher's replay browser, Broadcast (spectating online Dolphin), and updates of anything.
- Dolphin as a fallback (decision 1).
- Detecting a desync automatically (decision 9).
- Scoring, stats, uploads or the clip feed for off-air Wiis.
- Linux and Mac.

**Anti-goals: a failure even if everything else works**

- The mirror shows a different game from the one being played, and the operator can't cut away in one press.
- **The scoring, replay and stats pipeline comes to depend on the port.** A port crash must never cost a point, a replay file or the stats popup.
- An off-air Wii's game scores on the scoreboard.
- The existing OBS scenes, the Bair layout or the clip feed need rework.
- The fork drifts so far from upstream that a fix can't be merged by hand.

## Constraints

- **The stream PC** is Windows with OBS 33.0.2+. The port runs on that same PC, so it shares the GPU with OBS's encoder.
- **The dev PC isn't the stream PC.** The owner's ISO, a port build and a copy of the stream-set replay archive live on the dev PC, so phases 0 to 3 are built and tested here: the port runs here, and the fake Wii (phase 1) stands in for the console. The real Wii, the capture card and OBS are checked on the stream PC from a checklist (phase 4), where the port is built again from the same ISO.
- **The fork is GPL-3.0** (Melee Unlocked's licence) and lives in its own repo. The app starts its exe, writes the comm file the port reads, and reads the status lines the port prints (decision 21), so the two stay separate programs. **The port is built only from the owner's own NTSC 1.02 ISO, on the owner's own machines.** No build, and nothing derived from the ISO, is committed or shared anywhere.
- **Assumed, not confirmed:** Slippi Nintendont takes one client per Wii. While the app holds a Wii, nothing else connects to that Wii directly. The relay is how another program listens.
- **The Wii folders must be on a local disk, not OneDrive.** `game-source.js`'s past-EOF guard exists because a synced file arrived whole.
- **The capture card is wired to one Wii.**
- The app's existing rules hold:
  - `obs-client.js` is the only module that talks to OBS.
  - **`game-source.js` is the only thing that scores games.** The Wii link (`lib/console/`) may read the console's live data for timing and for the dock's per-Wii status (†), but nothing it reads reaches the scoreboard.
  - Control status makes no network calls.
  - Every OBS layout comes from a script, never set by hand.

## Approaches

How the app hands the live game to the port. **Picked: A.**

| | How | Trade-off |
|---|---|---|
| **A. Comm file + game file** (picked) | The app writes each game to disk (it has to anyway, for scoring and replays) and points the port at it through Slippi's comm file ([COMM_SPEC](https://github.com/project-slippi/slippi-wiki/blob/master/COMM_SPEC.md): `mode: "mirror"`, `replay`, `commandId`, `isRealTimeMode`). | The port already reads comm files and growing `.slp` files (`port/runtime/hle/slippi_playback.cpp`, on Dolphin's own `SlippiGame` reader). The fork adds only the mirror behaviour, and **what goes on air is the code the replay test checks**. The cost is a disk round trip of milliseconds. |
| B. The port reads the app's relay | The port connects over TCP and gets the bytes live. | Saves the file step, but means a new C++ network reader in the fork that the replay test doesn't cover, and more to keep in step with upstream. |
| C. A private pipe | A protocol of our own between the two. | The tightest control, but the most code to own on both sides. |

The Launcher itself works like A: `SlpFileWriter`'s new-file event drives its playback Dolphin through the comm file (`src/console/mirror_manager.ts`).

## Decisions

Each decision with its reason. Items marked † are calls made while writing the plan, for the owner to check.

### What runs

1. **The port is the only display; no Dolphin.** The owner's choice. Until phase 3 lands, the on-air picture is the capture card. **If console replays fail the replay test (phase 0), the port goes no further.** The app keeps its Wii link and the stream runs on the capture card, so the Launcher is retired either way.
2. **The app's Wii link goes on air first** (phase 1), retiring the Launcher before the port is ready. Events in between have no mirror.
3. **The fork adds a mirror mode and strips nothing.** A start mode boots straight into following a comm file: no launcher window, menus or online. The build makes only the game exe. Code the mirror never runs stays in place, so upstream fixes merge almost cleanly.

### The Wii link (app side)

4. **The app speaks to the Wii with slippi-js**, which is already a dependency (6.7.0): `ConsoleConnection` (port 51441) and `SlpFileWriter`, the same pieces the Launcher uses. It's a new module family, `lib/console/`, wired in `index.js` like the others.
5. **Finding Wiis:** listen on UDP 20582 for Nintendont's `SLIP_READY` broadcast, which carries the hardware address and console nickname (the Launcher's `connection_scanner.ts`). Wiis are remembered by hardware address in `app/data/consoles.json`†. A remembered Wii that turns up at a new IP is reconnected by itself. Windows asks to let Node through the firewall the first time; preflight checks for that rule.
6. **Several Wiis, one on air.** Each connected Wii writes into its own subfolder of one root folder (config, local disk). Off-air Wiis keep their games on disk, where nothing reads them, and show their status in the dock: connected, in a game, the characters. **Scoring, stats, replay upload and the clip feed follow only the on-air Wii.** `game-source.js` keeps polling a folder (†, because it keeps the proven reader and the replay pipeline unchanged): the on-air Wii's subfolder. Without the Wii link (the dev PC, replay testing), `SLP_FOLDER` works as it does today.
7. **Switching the on-air Wii:** the mirror switches at once, and the port catches up to the game already in progress. Scoring starts from the next game: files already there when the switch happens are ignored, the way they are at startup (†, because a game half-watched by the scoreboard can't be scored honestly).
8. **The relay:** for each connected Wii, a TCP server on 53741 + its index (the Launcher's numbering) passes on the console's bytes, so another program can listen. **Off by default**, with a switch in Setup.

### On screen and on air

9. **Cutting away is manual and sticky.** A strip key and **Ctrl+Shift+M** (free today) put the "Game" scene on the fallback and keep it there, game after game, until pressed again. The dock shows that the cut is on. It's saved with the live state, so a restart doesn't put a mirror the operator distrusted back on air (†). There's no automatic desync detection (the owner's choice).
10. **One "Game" scene in OBS**, built by a new script (`app/scripts/game-obs.js`†). From top to bottom it holds:
    - the port's window;
    - the capture card;
    - a **still card** (a browser source: the event's logo and the two players' names, in the active series' look) for when the on-air Wii has no capture card, or the cut is on and there's nothing else.

    **"Game" is a drop-in for the capture card (†).** It's the capture card's full frame, bars and all, with the port laid exactly over the capture card's picture area and the still card filling that same area. So a swap never moves the picture, and every crop and position already set on the capture card in other scenes still fits. `game-obs.js` swaps the capture card's input for "Game" **in every scene that uses it**, keeping each item's position, size and crop. That covers Hundred Acres' hand-made scenes and the break scene, Bair's gameplay page and the clip feed, so nothing is redone by hand. `bair-obs.js` and `clip-feed-obs.js` then take `--game "Game"` on any later run.
11. **When the port shows:** from frame −60 of a game until 700ms after GAME! (immediately after an LRAS). That's the Launcher's auto-switcher timing, **measured on the port's own playback, from its status lines (decision 21), not on the console's clock** (†). The port runs an unmeasured few frames behind the Wii. On the console's clock, it could be cut away before it has drawn GAME!, or shown before it has loaded the game. If the port hasn't reported the new game by the time the console starts it, the capture card stays up until the port does. The rest of the time the capture card shows, or the still card when the on-air Wii has no capture card. The cut (9) overrides all of this.
12. **The sound follows the picture.** The port's sound is on only while the port is showing, and the capture card's sound the rest of the time. **Clips get the same sound the stream does** (†), in sync with their picture. Today the clip feed's Source Record filter records one audio input (the capture card), and that has to become whatever "Game" is playing. The mechanism is the builder's: muting, hiding the item, or giving Source Record a mix. The phase 4 checklist confirms it with a saved clip. `obs-health.js` treats the pair as the game's sound, so a muted half isn't flagged and silence across both is.
13. **The port is capped at the stream's framerate** (60) (†). OBS sends 60 fps, so frames above that only take GPU from the encoder. The port's in-between animation stays on.

### The port, run by the app

14. **The app starts the port when the app starts** (its first boot compiles graphics pipelines for 15–30s) and keeps it running. The exe and ISO paths are in `config.local.js` (they're per machine).
15. **A crash or a freeze:** the port exiting, or its heartbeat (decision 21) going silent for a few seconds, means it's down (†): a frozen Direct3D process doesn't exit. The app cuts to the fallback at once, kills and restarts the port, and the port catches up to the live game while hidden. It goes back on air once it reports it's live. A port that won't stay up shows in the dock, and the capture card carries the stream.
16. **The comm file** is written by the app for the on-air Wii, with a new `commandId` for each new game file and for each switch of the on-air Wii. Its `gameStation` is the Wii's nickname, and `isRealTimeMode` is true.

### The fork's mirror mode (`quinnogden/melee-unlocked`†, branch `mirror`)

17. It's started with the comm file's path and the ISO, at the stream's framerate, with a fixed window title so OBS's capture finds it.
18. When the comm file's `commandId` changes, it loads the new replay.
19. **It stays open** when a replay ends, and waits for the next `commandId`. Today `prepare_is_file_ready` calls `host::request_exit` at the end.
20. **It catches up:** when it's behind the live file by more than a few frames, it plays unpaced and undrawn until it's within a frame or two. It never exits on a missing file; it waits for it.
21. **It reports back (†)** with one line per event on stdout:
    - loaded a file (its `commandId`);
    - reached frame −60;
    - GAME! or LRAS;
    - behind by N frames, or caught up;
    - a heartbeat about once a second.

    The app reads these to time the picture (decision 11), to know when a restarted port is live (decision 15), and to spot a freeze. It's plain text on a pipe, so the two stay separate programs.

### Done

22. **Done when** console replays from the stream Wii pass the port's `tools/replay_compare.py` with no mismatches, and a practice session on the stream PC works end to end. The test set is about 50 games from the stream-set archive (`REPLAY_ARCHIVE_FOLDER`), singles and doubles, covering many characters and stages. This is the owner's choice: the first real event is the live test.

    **A mismatch gets one look before it decides anything** (the owner's choice):
    - A broken or cut-off archive file is dropped from the set, with a note saying why.
    - A real drift that's a small fix upstream would take, or already has, is fixed and the set is run again.
    - A drift in the game logic itself ends the port plan (decision 1).

    It's bounded: no open-ended debugging that pulls the fork away from upstream.

## Build order

0. **Prove the port on console replays.** On the dev PC, build Melee Unlocked unchanged from the ISO, copy the test set over from the archive, and run it through `replay_compare.py` (mismatches: decision 22). This comes first because a failure ends the port plan (decision 1) before any fork work is spent. It needs no app changes.
1. **The app's Wii link** (decisions 4–8):
   - discovery, connections, the per-Wii folders and the on-air pick feeding `game-source.js`;
   - the relay;
   - the Setup tab's Wiis card and the dock's Wii light.

   Tested against a **fake Wii**: a small server that speaks the console protocol, replays a recorded `.slp` file at 60 fps and sends `SLIP_READY`. **Goes on air when done:** the Launcher retires, and the picture is the capture card.
2. **The fork's mirror mode** (decisions 17–21), tested with the fake Wii feeding the app, which feeds the port, on the dev PC.
3. **The app drives the port** (decisions 9–16):
   - the comm file and the status lines;
   - starting and restarting the port, and the catch-up;
   - the picture and sound swap, clip sound included;
   - the manual cut;
   - the still card;
   - `game-obs.js` with its swap in every scene, and `obs-health.js`'s pair.
4. **The stream PC:** a checklist (in this file):
   - build the port from the ISO;
   - allow the firewall rule;
   - run `game-obs.js`;
   - connect the Wiis;
   - practice a session, including saving a clip and checking its sound;
   - measure how far the mirror runs behind the capture card.

   Done (decision 22).

## Left to the builder

- The dock's layout for the Wiis card, the on-air pick, the lights and the cut key, following [DOCK.md](DOCK.md)'s rules (folded keys, container queries, `guard()`).
- The still card's look, per series (use `visual-craft`), and its OBS source name.
- The names of the OBS sources and data files, the module split inside `lib/console/`, and the catch-up thresholds.
- How the fake Wii is built and where it lives (`tests/` or `app/scripts/`), within [tests/README.md](../tests/README.md)'s rules.
- How `obs-health.js` finds the port's sound (window audio or an application audio capture).

## Not confirmed yet

- Whether Nintendont takes more than one client at once (assumed not).
- That console replays play back exactly in the port (phase 0 answers it).
- How far the mirror runs behind the console, and the capture card's own delay (measure it in phase 4).
- That OBS captures the port's Direct3D 12 window and its sound cleanly while the encoder runs (phase 4).
- Whether OBS still mixes a hidden scene item's sound, which decides how the sound follows the picture (decision 12).
