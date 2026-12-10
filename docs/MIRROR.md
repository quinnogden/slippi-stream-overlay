# The console mirror: one app and OBS

The plan for folding the Slippi Launcher's console mirror and a mirror-only copy of Melee Unlocked into the app, agreed on 2026-12-05 and approved on 2026-12-06. **Phases 0–3 were built on the dev PC on 2026-12-09/10** ([What was built](#what-was-built), below the build order). Phase 4 is the stream PC's: [the stream-PC checklist](#the-stream-pc-checklist). Both switches are off until the operator turns them on, so a pulled repo runs exactly as before: the Launcher's mirror feeds the scoreboard and the capture card carries the game.

**Revised 2026-12-09 from [research/wii-networking-and-slippi-mirroring.md](research/wii-networking-and-slippi-mirroring.md)** (Nintendont's, slippi-js's and the Launcher's source, jmlee337's and sticks-stuff's tools, Wii network homebrew). The changes are marked † for the owner to check, like the plan's other calls. The biggest: Nintendont's one-client limit is confirmed from its source, and slippi-js moves to 9.x.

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
- The on-air game is drawn by the port in OBS's **"Game"** scene, and the still card shows between games. **The capture card is never needed** (the owner, 2026-12-10: it only adds the character select and results screens, and between games the stream usually cuts to the full-screen player cam). One can sit under "Game" for a Wii marked as on it, shown between games, the cut and a crash.

**Non-goals**

- Online play, Slippi accounts, the Launcher's replay browser, Broadcast (spectating online Dolphin), and updates of anything.
- Dolphin as a fallback (decision 1).
- Detecting a desync automatically (decision 9).
- Scoring, stats, uploads or the clip feed for off-air Wiis. (The research proposes a way to report off-stream sets without touching the scoreboard: a separate setups ledger tied to start.gg stations, with a USB stick in every Wii. It's [a proposal only](research/wii-networking-and-slippi-mirroring.md#off-stream-wiis-a-proposal-not-a-decision), not part of this plan.)
- Linux and Mac.

**Anti-goals: a failure even if everything else works**

- The mirror shows a different game from the one being played, and the operator can't cut away in one press.
- **The scoring, replay and stats pipeline comes to depend on the port.** A port crash must never cost a point, a replay file or the stats popup. †Nor should a network or app failure cost a replay file: the stream Wii keeps its own copy on a USB stick (decision 6).
- An off-air Wii's game scores on the scoreboard.
- The existing OBS scenes, the Bair layout or the clip feed need rework.
- The fork drifts so far from upstream that a fix can't be merged by hand.

## Constraints

- **The stream PC** is Windows with OBS 33.0.2+. The port runs on that same PC, so it shares the GPU with OBS's encoder.
- **The dev PC isn't the stream PC.** The owner's ISO, a port build and a copy of the stream-set replay archive live on the dev PC, so phases 0 to 3 are built and tested here: the port runs here, and the fake Wii (phase 1) stands in for the console. The real Wii, the capture card and OBS are checked on the stream PC from a checklist (phase 4), where the port is built again from the same ISO.
- **The fork is GPL-3.0** (Melee Unlocked's licence) and lives in its own repo. The app starts its exe, writes the comm file the port reads, and reads the status lines the port prints (decision 21), so the two stay separate programs. **The port is built only from the owner's own NTSC 1.02 ISO, on the owner's own machines.** No build, and nothing derived from the ISO, is committed or shared anywhere.
- **Slippi Nintendont takes exactly one client per Wii** (confirmed from its source, 2026-12-09: one client slot, `listen(…, 1)`, no `accept()` while a client is connected, in `kernel/SlippiNetwork.c`). While the app holds a Wii, nothing else connects to it. A second client gets as far as the TCP connect, then waits in a backlog of one with no handshake reply and times out. So the Launcher must be closed, or never pointed at a Wii the app holds, and the relay is the only way another program listens. The Wii also **stops broadcasting `SLIP_READY` while it has a client**.
- **The network (†).** The Wiis and the stream PC share a dedicated wired segment with no venue uplink and one source of addresses: ICS or static addresses, never a second DHCP server. For one Wii, use the direct cable (ICS, or static IPs on both ends). For two or three, use an unmanaged switch on that segment. Each Wii has a fixed address (static, or reserved by MAC). The one-client limit and a Wii's address moving are the likeliest causes of the past failures through a switch (an inference from the server code, not reproduced), and Launcher users run 6–12 Wiis this way on USB-LAN adapters. Wi-Fi works but is the fallback (decision 16).
- **The Wii folders must be on a local disk, not OneDrive.** `game-source.js`'s past-EOF guard exists because a synced file arrived whole.
- **A capture card, if there is one, is wired to one Wii.** Most streams have none.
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

4. **The app speaks to the Wii with slippi-js**: `ConsoleConnection` (port 51441) and `SlpFileWriter`, the same pieces the Launcher uses. It's a new module family, `lib/console/`, wired in `index.js` like the others. **†Upgrade slippi-js first, from the installed 6.7.0 to 9.x**, as phase 1's first step and for the whole app at once:
   - 6.7.0 predates `SlpFileWriter`'s event-order fix (v7.2.0) and the file-handle fix;
   - v8 moved the Node APIs to `@slippi/slippi-js/node`;
   - v9 returns `undefined` where it returned `null`. `game-source.js`, `handwarmer.js` and the stats worker read `SlippiGame`; their checks seen so far are `== null`, which covers both, but every reader gets checked;
   - `node tests/run.js` passes on the upgrade before any console code is written.
5. **Finding Wiis:** listen on UDP 20582 for Nintendont's `SLIP_READY` broadcast (48 bytes every 10s: the hardware address and console nickname; the Launcher's `connection_scanner.ts`). Wiis are remembered by hardware address in `app/data/consoles.json`†. A remembered Wii that turns up at a new IP is reconnected by itself.
   - **†The broadcast only says a Wii is free.** A Wii with a client goes silent, so a Wii the app holds is judged by its TCP session, never by "not seen for 35s". A remembered Wii that has stopped broadcasting and won't give the app a handshake is shown as **held by another program**.
   - **†Auto-connect remembered Wiis, but a manual disconnect sticks** until the operator reconnects, so the app never silently retakes a Wii someone freed (the Launcher's own auto-connect, PR #603, made the same choice).
   - **†The firewall rule is inbound UDP 20582 for Node**, on the profile the Wii-facing adapter has: ICS and unidentified networks can land on Public. The TCP connect to the Wii is outbound and needs no rule. Windows asks the first time; preflight checks the rule and the adapter's profile. (General Windows behaviour, not yet tried with ICS.)
   - **The broadcast's MAC is the Wii's built-in Wi-Fi address, even on a USB adapter** (confirmed 2026-12-09: d8:6b:f7:… announced while the adapter answered the network as 8c:ae:4c:…). So it's a stable name for the Wii across adapters, but it isn't the address on the wire: a router reservation, or matching the Wii in an ARP table, needs the adapter's.
   - **The listening already exists**, passively, in the Setup tab's Wii network card (`lib/console/wii-network.js`, 2026-12-09; CLAUDE.md "The Wii network card"). It also picks each Wii's fixed address for the day's setup. The Wii link builds on it rather than opening a second socket.
6. **Several Wiis, one on air.** Each connected Wii writes into its own subfolder of one root folder (config, local disk). Off-air Wiis keep their games on disk, where nothing reads them, and show their status in the dock: connected, in a game, the characters. **Scoring, stats, replay upload and the clip feed follow only the on-air Wii.** `game-source.js` keeps polling a folder (†, because it keeps the proven reader and the replay pipeline unchanged): the on-air Wii's subfolder. Without the Wii link (the dev PC, replay testing), `SLP_FOLDER` works as it does today.
   - **†One `ConsoleConnection` per Wii for the app's whole run**, so a reconnect carries the token and cursor and resumes without a gap. A new connection (an app restart) starts from the current game's beginning, so a restart mid-game still gives a whole file while the game is within the Wii's 3 MiB buffer (roughly a minute at the worst case; arithmetic, not measured). A client that falls further behind is jumped ahead (`forcePos`); the dock and the Replays tab flag that game's replay as corrupt.
   - **†Each Wii's health comes from the app's own timers** (time since its last bytes; idle Wiis send a keep-alive every 500ms), not from `ConsoleConnection`'s status alone. slippi-js retries forever and admits its status can stay on "Connecting" forever after a drop. After a bound the Wii shows as unreachable.
   - **†The dock tells refused from timeout.** Refused: Nintendont isn't listening (Melee not booted, Slippi Networking off, or its server gave up after 10 failed starts: restart Melee). Timeout: another program or a stale session holds the Wii, or its address moved.
   - **†A USB stick (exFAT) stays in the stream Wii** as the replay safety copy. Nintendont writes it from the same buffer, on a thread of its own, while it streams. The Replays tab can Attach a file from it. Whether streaming and USB writing together cost anything is untested (phase 4).
7. **Switching the on-air Wii:** the mirror switches at once, and the port catches up to the game already in progress. Scoring starts from the next game: files already there when the switch happens are ignored, the way they are at startup (†, because a game half-watched by the scoreboard can't be scored honestly).
8. **The relay:** for each connected Wii, a TCP server on 53741 + its index (the Launcher's numbering) passes on the console's bytes, so another program can listen. **Off by default**, with a switch in Setup. Since a Wii takes one client, this is the only way anything else (Clippi, slp-realtime, a TO's viewer) gets its data. **†It behaves like the Launcher's** (`console_relay.ts`), so those tools read it unchanged as slippi-js's raw-bytes ("legacy") stream:
   - raw `.slp` bytes;
   - a new listener gets the whole current game, then live bytes;
   - the buffer clears at every game end;
   - `setNoDelay` and a 20s client timeout;
   - bound to `127.0.0.1` unless a listener elsewhere on the LAN is wanted (the Launcher binds `0.0.0.0`).

### On screen and on air

9. **Cutting away is manual and sticky.** A strip key and **Ctrl+Shift+M** (free today) put the "Game" scene on the fallback and keep it there, game after game, until pressed again. The dock shows that the cut is on. It's saved with the live state, so a restart doesn't put a mirror the operator distrusted back on air (†). There's no automatic desync detection (the owner's choice).
10. **One "Game" scene in OBS**, built by a new script (`app/scripts/game-obs.js`†). From top to bottom it holds:
    - the port's window;
    - a **still card** (a browser source: the event's logo and the two players' names, in the active series' look) for whenever the port isn't showing: between games, the cut, a crash;
    - a capture card, only if there is one (`--capture`; otherwise `--replace` names the source that shows the game today, such as the Launcher's playback Dolphin, and "Game" takes its place without keeping it). It shows instead of the still card only for a Wii marked as on it (Setup → Wiis, off by default).

    (Revised 2026-12-10: the capture card was first the between-games picture and the still card its stand-in. "Game" with nothing under the still card shows the still card, never nothing.)

    **"Game" is a drop-in for the capture card (†).** It's the capture card's full frame, bars and all, with the port laid exactly over the capture card's picture area and the still card filling that same area. So a swap never moves the picture, and every crop and position already set on the capture card in other scenes still fits. `game-obs.js` swaps the capture card's input for "Game" **in every scene that uses it**, keeping each item's position, size and crop. That covers Hundred Acres' hand-made scenes and the break scene, Bair's gameplay page and the clip feed, so nothing is redone by hand. `bair-obs.js` and `clip-feed-obs.js` then take `--game "Game"` on any later run.
11. **When the port shows:** from frame −60 of a game until 700ms after GAME! (immediately after an LRAS). That's the Launcher's auto-switcher timing, **measured on the port's own playback, from its status lines (decision 21), not on the console's clock** (†). The port runs an unmeasured few frames behind the Wii. On the console's clock, it could be cut away before it has drawn GAME!, or shown before it has loaded the game. If the port hasn't reported the new game by the time the console starts it, the still card stays up until the port does. The rest of the time the still card shows, or the capture card for a Wii marked as on one. The cut (9) overrides all of this.
12. **The sound follows the picture.** The port's sound is on whenever the port is showing, so during a game the stream's sound is always the port's, matching what it draws. A capture card's sound plays only while the capture card itself is on air **and the port has no game** (character select, results), or under the cut. From the moment the port is sent a game until it shows, neither plays: the capture card's sound would run ahead of the port's picture (the owner's rule, 2026-12-10; `sound()` in `mirror-plan.js`). With the still card up, the game has no sound. **Clips get the same sound the stream does** (†), in sync with their picture. Today the clip feed's Source Record filter records one audio input (the capture card), and that has to become whatever "Game" is playing. The mechanism is the builder's: muting, hiding the item, or giving Source Record a mix. The phase 4 checklist confirms it with a saved clip. `obs-health.js` treats the pair as the game's sound, so a muted half isn't flagged and silence across both is; with the still card up it judges nothing, the port being muted on purpose.
13. **The port is capped at the stream's framerate** (60) (†). OBS sends 60 fps, so frames above that only take GPU from the encoder. The port's in-between animation stays on.

### The port, run by the app

14. **The app starts the port when the app starts** (its first boot compiles graphics pipelines for 15–30s) and keeps it running. The exe and ISO paths are in `config.local.js` (they're per machine).
15. **A crash or a freeze:** the port exiting, or its heartbeat (decision 21) going silent for a few seconds, means it's down (†): a frozen Direct3D process doesn't exit. The app cuts to the fallback at once, kills and restarts the port, and the port catches up to the live game while hidden. It goes back on air once it reports it's live. A port that won't stay up shows in the dock, and the still card (or a capture card) holds the picture.
16. **The comm file** is written by the app for the on-air Wii, with a new `commandId` for each new game file and for each switch of the on-air Wii. Its `gameStation` is the Wii's nickname, and `isRealTimeMode` is true.
    - **†The console link's own real-time flag is a separate, per-Wii setting**: on for a wired Wii, off on Wi-Fi. On the Wii it turns Nagle off, and the Launcher says to use it only when both ends are wired.
    - **†Borrow Auto Stream's rules for driving a player by comm file** (jmlee337's `auto-slp-player`, proven against Dolphin, not the port):
      - write a new `commandId` at most once a second;
      - treat no "loaded" line within 5s of a new `commandId` as a missing or unreadable file;
      - ignore the game end the app itself causes by switching.

      Starting on a file that's already being written (Auto Stream's open issue #121) is what decision 20's catch-up covers.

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
   - †first, slippi-js 6.7.0 → 9.x across the app, with the tests passing (decision 4);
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
   - allow the firewall rule (inbound UDP 20582, on the Wii adapter's profile);
   - †**each Wii, set up with a GameCube controller only** (no Wiimote):
     - first a BootMii NAND backup, kept off the SD card;
     - the network set with **Wii Network Tools** (loopj, v0.2.0), with "Use" pressed on the slot. It ran on the owner's Wii with only a GameCube controller (2026-12-09): a slot saved, Slippi Nintendont booted on it, and the PC connected and read live data at once. It edits all three System Menu connections from a GC pad and saves through IOS's own checked path. WNPV 1.6.1 is the fallback. The slippi-wiiconf on the card can't do this: its network screen never saves anything;
     - a fixed address on that Wii, from the dock's **Setup → Wii network** card: one slot for the direct cable (always 192.168.137.50) and one for the switch (the card's pick for that network), and "Use" on today's;
     - the nickname set with slippi-wiiconf;
     - "Slippi Networking: Yes" in Slippi Nintendont's settings. **Never run jmlee337's Auto Config over a mirror Wii's card**: it writes its settings with networking off;
     - an exFAT USB stick in the stream Wii (decision 6);
   - run `game-obs.js`;
   - connect the Wiis;
   - †confirm on the real Wii:
     - with the app connected, a second client gets no handshake, and `SLIP_READY` stops until the app lets go;
     - a cable pulled for 5s, 30s and 90s mid-game: how long the Wii holds the dead session, and whether the reconnect resumes or overflows;
     - a full set mirrored with the USB stick in, the two files matching and no stutter;
   - practice a session, including saving a clip and checking its sound;
   - †measure how far the mirror runs behind, by filming:
     - the CRT, the port and the capture card side by side at 240 fps, over several games;
     - counting frames at fixed events (a hit, GAME!);
     - wired with the real-time flag, wired without it, and on Wi-Fi if it will ever be used;
     - the numbers recorded here, where they set decision 11's margins. Nothing has been published to go on.

   Done (decision 22).

## What was built

### Phase 0: the port on console replays (2026-12-09)

50 console replays from the owner's Wii (Slippi 3.17) through Melee Unlocked 1.0.57's `melee_source.exe` with its `tools/replay_batch.py` (`--engine source`). **44 of 50 were exact from frame 0 on; all 50 are with the fork's DLL.** The 6 that weren't were Fountain of Dreams (6 of the 9 Fountain games), and the cause was the port's own replay code, not the stage: on the first frame it copied Slippi playback's spawn correction (`RestoreGameFrame`), which writes the player's position into the collision's current and last positions. The console never does that: its spawn check leaves them 10 below and 10 above the spawn, and the entrance's first collision step sweeps the box from there. With the copy the sweep started about 10 units higher, and a player spawned under the left side platform (top at 16.125) was swept up through it and landed on it. On the console that player stays in the air and lands on the floor. The fork's patch makes the copy only when the recording moved the player off the port's own spawn (`sourceport/game/shim/mu_replay.c`, in `melee_game.dll`). Re-run 2026-12-10 with the rebuilt DLL: **50 of 50 exact, frame by frame, in strict mode**, so the 1-ulp differences during the entrance (frames −123 to −1) that the first run showed on 35 games came from the same copy and are gone too. So a Fountain game mirrors like any other, and the capture card is only the manual cut and the crash fallback. The release's own `melee_game.dll` still has the bug: the stream PC needs the rebuilt one (checklist step 2). Slippi Dolphin's own playback makes the same copy, so it likely shows the same thing; not checked.

### Phase 1: the app's Wii link

- slippi-js is 9.1.3, loaded through one module (`lib/slippi.js`, its Node entry).
- `lib/console/wii-client.js` is one connection to one Wii. It tells **refused** (Melee isn't running under Slippi Nintendont), **unreachable**, **busy** (another program holds it: the Wii connects but never greets) and **quiet** apart, and resumes from its cursor after a drop.
- `lib/console/wii-link.js` runs the Wiis: a remembered Wii is connected when it's heard, Disconnect sticks, one Wii is on air, each Wii's games go to `<WII_FOLDER>/<its name>/` and the game source follows the on-air Wii's folder. Saved in `app/data/consoles.json`. Each Wii also carries a **Capture card** flag: on air with no port, a Wii that isn't on the capture card shows the still card.
- `lib/console/wii-relay.js` is the relay, as decision 8 says.
- The dock: **Setup → Wiis** (the link's switch, each Wii's row, add by address, the relay's two switches) and a **Wii** light in the header, shown only with the link on.
- `app/scripts/fake-wii.js` plays a `.slp` out over Nintendont's protocol, one client at a time, with `SLIP_READY`. `tests/wii-link.test.js` runs the link against it.

### Phase 2: the fork's mirror mode

The fork's change is one file, `port/app/main.cpp`, on top of Melee Unlocked **v1.0.57**. It's kept here as [mirror/melee-unlocked-mirror.patch](mirror/melee-unlocked-mirror.patch) (GPL-3.0, like the source it patches), so the stream PC needs no public fork. It adds `--mirror <comm file>`:

- the window comes up and the port waits, printing `[MIRROR_WAITING]` once a second;
- when the comm file names a replay that exists, it prints `[MIRROR_LOADED] <commandId>` and plays it as the port's own live `--replay`, which already catches up with a file still being written (decision 20);
- with `--cout` it prints `[CURRENT_FRAME] N` each frame and `[GAME_END_FRAME] N` at GAME!;
- it exits at the game's end, or when the app's end of its stdin goes away.

**One process per game, not one that stays open (departs from decisions 14 and 19).** The port's replay player is built to end the process at the end of a replay, and reloading inside one process would mean changing a lot of its code. Instead the app starts the next port as soon as the last one exits, so it's up and waiting about 3s after a game ends, long before the next one starts. The first boot of the day still compiles the graphics pipelines (15–30s); after that the shader cache makes it about 1.3s.

### Phase 3: the app drives the port

- `lib/console/mirror-plan.js` (pure): the OBS names, the command line, the stdout lines, `judge()` (when the port is on air) and `picture()`.
- `lib/console/mirror.js`: starts the port, writes the comm file once the on-air game passes frame −100 and removes it once it's opened, watches the port (no line for 90s while booting, 5s while waiting, 3s while playing behind the console; a comm file not opened in 5s; a game opened and not played in 20s), restarts it after 1s, 5s, 15s then every 60s, and turns "Game" over. Saved in `app/data/mirror.json` (`{ on, cut }`).
- **The cut is saved in `app/data/mirror.json`, not the live state** (departs from decision 9's wording, same effect): it belongs to the machine's OBS, not to the set.
- **Hysteresis on top of decision 11:** the port goes on air once it's within 2 frames of the console and stays on until it falls more than 30 behind.
- **The sound (decision 12) is done by muting:** both halves stay in "Game", the one not showing is hidden and muted. `state.mirrorAudio` tells `obs-health.js` which input is live, so the muted half isn't flagged and silence across both is. The clip feed's Source Record filter records the **"Game" scene** as its audio source (`clip-feed-obs.js --audio "Game"`), which gets whichever half is on.
- The still card is `/o/game-still`: the event's logo, the two names and the round, in the active pack's look.
- `app/scripts/game-obs.js` makes "Game" and swaps it in everywhere for the source that showed the game (decision 10): `--replace` that source, or `--capture` a capture card that's kept under "Game".
- The dock: **Mirror the on-air Wii in the port** in Setup → Wiis, refused until `MIRROR_PORT` is set; the strip's **Cut** key and **Ctrl+Shift+M**; the Wii light turns amber when the port is in trouble.

**Measured on the dev PC** (fake Wii → app → fork, warm shader cache): the port up and waiting 1.34s after it's started; the comm file written 0.56s after the game file appeared; playing 0.12s later; on air at frame −60, caught up, 2.76s after the file appeared; off 0.7s after GAME!; the next port waiting about 3s after the end. `tests/wii-link.test.js` pins the timing rules with a fake port.

## The stream-PC checklist

In order. Steps 1–5 are one-time; the rest are each event day until it's routine. Nothing here is on air until step 7's two switches are on.

1. **Pull the repo and run `start.bat` once** (installs slippi-js 9). Then `node app/scripts/preflight.js`: the **wii link** section says what's set up.
2. **Build the port from the ISO** (Windows; Python 3, Git, CMake, the Visual Studio 2022 Build Tools with C++ for the exe, and [WinLibs](https://winlibs.com/) GCC 15.3.0 (UCRT, POSIX threads, SEH; the zip, unpacked to `C:\toolchains\mingw64`; it carries Ninja) for the game DLL; about 15 minutes):
   ```powershell
   git clone https://github.com/hero88go/melee-unlocked.git C:\Code\melee-unlocked
   cd C:\Code\melee-unlocked
   git checkout -b mirror v1.0.57
   git apply "<this repo>\docs\mirror\melee-unlocked-mirror.patch"
   python tools/extract_dol.py "C:/path/to/melee.iso" build/main.dol
   python port/recomp/recomp.py --dol build/main.dol --gct-base 0x8065CC80
   cmake -S . -B build-review -G "Visual Studio 17 2022" -A x64 -DMELEE_BUILD_EXPERIMENTAL_PORT=ON
   cmake --build build-review --config Release --target melee_source --parallel
   git submodule update --init sourceport/extern/melee
   python tools/prepare_native_sources.py
   $env:PATH = "C:\toolchains\mingw64\bin;$env:PATH"
   cmake -S sourceport/game -B build-sourceport-gcc -G Ninja "-DCMAKE_TOOLCHAIN_FILE=../cmake/mingw-w64-x86_64.cmake" "-DMELEE_MINGW_ROOT=C:/toolchains/mingw64"
   cmake --build build-sourceport-gcc --target melee_game --parallel
   ```
   The exe is `build-review\port\Release\melee_source.exe`, and the game is `build-sourceport-gcc\melee_game.dll` with its `melee_game.snapexcl`. **Install Melee Unlocked 1.0.57**, copy its folder to `C:\Melee Mirror` (the DLLs, `Sys`, `SysPlayback`, `Shaders` and the rest; not `Replays`, `User` or `shadercache`), and put the new `melee_source.exe`, `melee_game.dll` and `melee_game.snapexcl` in it, over the release's. **The release's own `melee_game.dll` draws Fountain of Dreams wrong** (phase 0): the patch's fix is in the DLL, not the exe. The DLL and the exe must be the same version. Copying the three files from another of the owner's own PCs that built them is the same thing. Nothing from the build is committed or shared.
3. **`config.local.js`:**
   ```js
   WII_FOLDER: "C:/Slippi Wii",   // not under OneDrive
   MIRROR_PORT: { exe: "C:/Melee Mirror/melee_source.exe", iso: "C:/path/to/melee.iso" },
   ```
   Optional: `window` (default `"1460x1200"`), `volume`, `music` (the music's own volume, 0–100; unset, the port's settings decide, and the music plays), `shaderCache`, `dir`. Restart the app.
4. **The firewall:** allow Node.js on Private *and* Public networks (preflight checks it), or no Wii is heard on a venue network.
5. **Each Wii**, as in the build order's phase 4 list above (BootMii backup, Wii Network Tools, the address from Setup → Wii network, the nickname, Slippi Networking on, a USB stick in the stream Wii).
6. **Connect:** quit the Launcher's console mirror, turn on **Setup → Wiis → Link**, and Connect each Wii. Put the stream Wii on air. **Capture card** is off for every Wii: light it only on a Wii whose capture card you want shown between games.
7. **The port:** turn on **Mirror the on-air Wii in the port**. Its window comes up and waits (the first time, 15–30s of pipeline compiling).

   **The port's look** (internal resolution, anti-aliasing, the CRT filter, sharpness, brightness and the rest) is the port's own `settings.ini`, in its folder: `<WII_FOLDER>\.mirror-port\settings.ini` (`MIRROR_PORT.dir` moves the folder). Each game starts a fresh port, so a change shows from the next game. To change it with the port's own menu (Esc, Video), turn the mirror off and open the port by itself on that file:
   ```powershell
   & "C:\Melee Mirror\melee_source.exe" --iso "C:\path\to\melee.iso" --settings-path "C:\Slippi Wii\.mirror-port\settings.ini"
   ```
   The app sets the window size (`MIRROR_PORT.window`), the frame rate (60), the volume (`MIRROR_PORT.volume`) and, if set, the music's volume (`MIRROR_PORT.music`) on the command line, which wins over the file. The game's music plays with the rest of its sound. Keep the picture 4:3 (no widescreen) unless "Game"'s picture area is reshaped to match: the port is laid over that area.
8. **OBS** (OBS running, the app up and the port's window up):
   ```powershell
   cd app
   node scripts/game-obs.js --list
   node scripts/game-obs.js --replace "<the source showing the game now>" --crop-from "<a scene that crops its bars>" --dry-run
   node scripts/game-obs.js --replace "<the source showing the game now>" --crop-from "<a scene that crops its bars>"
   node scripts/clip-feed-obs.js --game "Game" --audio "Game"
   ```
   The source showing the game now is the Launcher's playback Dolphin (a window or game capture). With a capture card you want kept for between games, give `--capture "<its input>"` instead of `--replace`. With Bair on, also `node scripts/bair-obs.js --game "Game"`. Check every scene that had that source now has "Game" in the same place. Once replaced, the Launcher's Dolphin isn't in any scene: with the mirror off, "Game" shows the still card.
9. **Confirm on the real Wii and OBS** (record the answers in this file):
   - a game goes on air in the port at the start, off at GAME!, and the next game's port is waiting in between;
   - OBS's window capture finds each new port process by itself (`game-obs.js` sets its Window Match Priority to the executable, `melee_source.exe`; if a new process still shows black, that's the item to report back here);
   - a saved clip has the port's sound during the game; with a capture card, its sound only on character select and results, never while the port loads a game;
   - Ctrl+Shift+M cuts to the still card and back;
   - kill `melee_source.exe` in Task Manager mid-game: the still card at once, a new port within a few seconds, back on air once it's caught up;
   - a 1v1 Fountain of Dreams game mirrors like any other: nobody is standing on a side platform at GO;
   - with the app connected, the Launcher's mirror can't get the Wii (it sits on connecting), and with the Launcher holding it, Setup → Wiis says **busy**;
   - the port window's size against the picture area "Game" took over: the port is laid over it, so a different aspect shows as bars or a stretch. `MIRROR_PORT.window` sets it;
   - and the rest of the phase 4 list above (the cable pulls, the USB stick, the delay measurements).

## Left to the builder

- The dock's layout for the Wiis card, the on-air pick, the lights and the cut key, following [DOCK.md](DOCK.md)'s rules (folded keys, container queries, `guard()`).
- The still card's look, per series (use `visual-craft`), and its OBS source name.
- The names of the OBS sources and data files, the module split inside `lib/console/`, and the catch-up thresholds.
- How the fake Wii is built and where it lives (`tests/` or `app/scripts/`), within [tests/README.md](../tests/README.md)'s rules.
- How `obs-health.js` finds the port's sound (window audio or an application audio capture).

## Not confirmed yet

- ~~That console replays play back exactly in the port~~: they do, Fountain of Dreams too once the patched `melee_game.dll` is in (phase 0).
- That OBS's window capture re-hooks each new port process by itself, one per game (phase 2's departure).
- How far the mirror runs behind the console, and the capture card's own delay (measure it in phase 4).
- Whether network streaming and USB replay writing together cost the Wii anything (phase 4).
- How long a Wii holds a dead session after its cable drops (phase 4).
- Whether LuckyStats keeps accepting a pasted `l7u_` upload key. Replay Reporter v2.9 moved to a browser sign-in for the same app id; nothing says pasted keys are going, but check before the next live upload. (Not this plan's: it's the stream-set replays', [REPLAYS.md](REPLAYS.md).)
- That OBS captures the port's Direct3D 12 window and its sound cleanly while the encoder runs (phase 4).
- Whether OBS still mixes a hidden scene item's sound, which decides how the sound follows the picture (decision 12).
