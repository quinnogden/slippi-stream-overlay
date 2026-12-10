# The console mirror: one app and OBS

The plan for folding the Slippi Launcher's console mirror and a mirror-only copy of Melee Unlocked into the app, agreed on 2026-12-05 and approved on 2026-12-06. **On hold: nothing is built yet, and development waits until the owner starts it.** The next step then is an implementation plan for phases 0 and 1. Each phase's working notes go under it as it lands, the way [BAIR.md](BAIR.md) does.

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
- The on-air game is drawn by the port in OBS's **"Game"** scene, and the capture card shows through between games.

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

## Left to the builder

- The dock's layout for the Wiis card, the on-air pick, the lights and the cut key, following [DOCK.md](DOCK.md)'s rules (folded keys, container queries, `guard()`).
- The still card's look, per series (use `visual-craft`), and its OBS source name.
- The names of the OBS sources and data files, the module split inside `lib/console/`, and the catch-up thresholds.
- How the fake Wii is built and where it lives (`tests/` or `app/scripts/`), within [tests/README.md](../tests/README.md)'s rules.
- How `obs-health.js` finds the port's sound (window audio or an application audio capture).

## Not confirmed yet

- That console replays play back exactly in the port (phase 0 answers it).
- How far the mirror runs behind the console, and the capture card's own delay (measure it in phase 4).
- Whether network streaming and USB replay writing together cost the Wii anything (phase 4).
- How long a Wii holds a dead session after its cable drops (phase 4).
- Whether LuckyStats keeps accepting a pasted `l7u_` upload key. Replay Reporter v2.9 moved to a browser sign-in for the same app id; nothing says pasted keys are going, but check before the next live upload. (Not this plan's: it's the stream-set replays', [REPLAYS.md](REPLAYS.md).)
- That OBS captures the port's Direct3D 12 window and its sound cleanly while the encoder runs (phase 4).
- Whether OBS still mixes a hidden scene item's sound, which decides how the sound follows the picture (decision 12).
