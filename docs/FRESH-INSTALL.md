# Fresh Install Checklist

For bringing this repo up on a **new machine** or a **fresh OBS profile**.

## How to use this

Say to Claude Code:

> **Run the fresh-install checklist.** *(optionally: "just OBS" / "just verify")*

Claude does every step marked **[claude]** — file checks, config audits, probes — and reports a pass/fail line per item. Steps marked **[you]** are GUI or credential work nobody else can do; Claude will stop and ask for them at the right point rather than guessing.

Work the phases in order. The player file (Phase 2) and the clip feed (Phase 5) are the two things that look like "it's broken" much later if skipped.

### The script that does the mechanical half

```bash
cd app
node scripts/preflight.js              # everything, including live probes
node scripts/preflight.js --offline    # files and config only — no network
node scripts/preflight.js --json       # machine-readable
```

[preflight.js](../app/scripts/preflight.js) automates Phases 2 and 7: dependencies, config, the hotkeys, the player file, the icons, the overlay pages, the theme pack, the stats popup's art, the clipper settings, then live probes of the app, the start.gg token, this week's short link and both bracket buttons, the luckystats.gg keys, and OBS (including the clip feed's buffer and its length). It exits non-zero if anything fails.

It is **read-only** — it prints the exact command or menu path to fix each finding rather than changing anything itself. It also runs before `npm install`, so it can diagnose a missing `node_modules`.

### Updating a machine that already runs it

Not a fresh install — just these, in order:

1. Close the app's window. `git status` at the repo root: a tracked file changed on this machine (a Theme switch in `overlays/theme.css`, say) blocks the pull — `git checkout -- <file>` puts it back. Then `git pull`.
2. `app/package.json` changed in the pull? `npm install` in `app/` — `start.bat` installs only when `node_modules` is missing.
3. Compare `app/config.local.example.js` with your `config.local.js` for keys you don't have yet.
4. `node app/scripts/preflight.js` — it names anything still missing, the stats popup's art included.
5. `start.bat`, then in OBS refresh every browser source and the dock (a loaded page keeps its old scripts until refreshed).

---

## Phase 0 — What a fresh clone actually contains **[claude]**

| Present after clone | Missing — must be installed or made |
|---|---|
| `app/` — the app, `config.js`, `config.local.example.js` | `app/node_modules/` → `npm install` (`start.bat` does it on first run) |
| `overlays/` — every OBS page, the theme packs, the character icons | `app/config.local.js` → copy from `config.local.example.js` |
| `start.bat` | `app/data/local_players.json` — this machine's player DB (Phase 2; optional when starting fresh) |
| | `app/clipper-settings.json` → written by the dock (Settings → Clips or OBS) on first save (optional) |
| `app/data/local_players.example.json`, `app/clipper-settings.example.json` — samples of the two data files above | |

`app/data/` (the player file, the saved live scoreboard, the saved crews and the stream-set history), `stats-cache/` and `clipper-settings.json` are per machine and gitignored; only the `*.example.*` samples are tracked. [Starting from scratch](#starting-from-scratch) says what each one is for.

---

## Phase 1 — Prerequisites **[you]**

- [ ] **Node.js 18+**, best the current LTS (tested on 22 and 26) — `node -v`
- [ ] **Slippi Desktop App** installed
- [ ] **OBS 33.0.2+** — the overlays are built for its browser (Chromium 150); obs-websocket is built in
- [ ] **Source Record** (Exeldro's OBS plugin, 0.5 or newer) — for combo clips and the break scene's clips (Phase 5). VLC and Python aren't needed: no OBS script is.
- [ ] *Bair only:* **Move** (Exeldro's OBS plugin, 3.2.2 or newer) — the channel change's zoom; without it, a fade

What's installed on the stream PC, at which version and where, is [OBS.md](OBS.md).

TSH is **not** needed.

---

## Phase 2 — App files **[claude]**, credentials **[you]**

- [ ] `cd app && npm install`
- [ ] Confirm all six deps resolve: `@slippi/slippi-js`, `axios`, `express`, `obs-websocket-js`, `socket.io`, `uiohook-napi`
      *(`uiohook-napi` is a native module — if it fails to build, the global hotkeys fall back to keys typed into the app's own window and everything else still works. Report it, don't treat it as fatal.)*
- [ ] Create `config.local.js` from `config.local.example.js` if absent
- [ ] **[you]** Paste a start.gg token into `config.local.js` — generate at [start.gg → Developer Settings](https://start.gg/admin/profile/developer). Viewable once; expires after a year. **Never** put it in `config.js`, which is committed. Without one the brackets still load (start.gg's keyless web endpoint), but Start, Report and the side panel's player stats are off.
- [ ] **[you]** Optional: a luckystats.gg API key as `LUCKYSTATS_KEY` in `config.local.js` — create it in your luckystats.gg account settings (the account must be claimed). It adds Lucky Rank, class and region to the player cards and the win probability to the head-to-head card. Without it those just don't appear. Preflight checks it live.
- [ ] **[you]** Optional: a luckystats.gg **upload** key as `LUCKYSTATS_UPLOAD_KEY` — Account → API → App uploads (it begins `l7u_`; the API key above can't upload). Connect the start.gg account that admins the tournament on LuckyStats' game data tab. Each reported stream set's replays then go to LuckyStats (the dock's Stream sets, on Wrap up). Optional too: `REPLAY_ARCHIVE_FOLDER`, a folder to copy each stream set's replays into. Preflight checks the key live.
- [ ] **[you]** Set `SLP_FOLDER` in `config.local.js` to this machine's Slippi spectate folder. The committed default is another machine's, and the app exits at startup if the folder doesn't exist.

  > The token, both LuckyStats keys, `SLP_FOLDER`, `REPLAY_ARCHIVE_FOLDER` and `BAIR_VIDEO_FOLDER` can also be set from the dock (Settings → Accounts, or Log in for LuckyStats). They are saved in `app/data/settings.json`, gitignored, which wins over `config.local.js`.

- [ ] **The player DB.** It is TSH's `local_players.json` format, and each machine has its own:
  - copy another machine's (or a TSH install's `user_data/local_players.json`) to `app/data/local_players.json` — preflight prints the exact `copy` command when it finds a TSH one beside the repo. **Copy, don't point at it**: TSH rewrites the whole file on save;
  - or set `PLAYERS_FILE` in `config.local.js` to wherever this machine keeps it;
  - or start empty: players are added from start.gg as their sets load, and their mains are learned as they play. See [Starting from scratch](#starting-from-scratch).
- [ ] `BRIDGE_PORT` stays 5001 unless there's a reason — every OBS source names it
- [ ] *Optional* `HOTKEYS` in `config.local.js`, per action (each chord needs Ctrl, Alt or Win; `null` turns one off). Preflight checks them.

### Starting from scratch

You don't need any old data. You need **one** file: `config.local.js`, for `SLP_FOLDER` (plus the start.gg token if you want Start, Report and stats; see above). The app creates everything else, and each per-machine file has a tracked sample that shows its format:

| File (gitignored) | Who writes it | Sample | On a fresh machine |
|---|---|---|---|
| `app/config.local.js` | you | `app/config.local.example.js` | **Required.** Copy the sample, set `SLP_FOLDER` and (optionally) the token. |
| `app/data/local_players.json` | the app (and you, optionally) | `app/data/local_players.example.json` | **Optional.** Leave it absent, or seed it (below). |
| `app/clipper-settings.json` | the dock's Settings, Clips and OBS | `app/clipper-settings.example.json` | Leave it absent. Save either once (Phase 5) and the file is written. The sample lists every key with its default, for reference. |
| `app/data/live-state.json` | the app, on every scoreboard change | none | Leave it absent. It's version-stamped, so a hand-written copy would be ignored. |
| `app/data/stream-sets.json` | the app, when a stream set is reported or replaced | none | Leave it absent. It's also the upload journal: **never delete it mid-event**, or which sets were uploaded is lost. |
| `app/data/crews.json` | the dock's Crew battle block, on Save | none | Leave it absent. |
| `app/data/dock-layout.json` | the dock's Edit pages, on Save | none | Leave it absent: each series opens on its own pages. Copy it from another machine to bring your pages along. |
| `app/data/settings.json` | the dock's Settings → Accounts | none | Leave it absent. Holds the keys and folders set there, and wins over `config.local.js`. **Secret**: don't copy it around. |
| `app/data/setups.json`, `live-state-<id>.json` | the dock's Wiis | none | Leave them absent. The other Wiis, and each one's scoreboard. |
| `app/data/live-scores.json` | the score sent during a set | none | Leave it absent. It lists the scores the app has up on start.gg, so a restart can still take a wrong one off |
| `app/data/hands-off.json`, `hands-off-<id>.json` | hands-off sets | none | Leave them absent. Whether it's on, and the sets waiting for a name: don't delete them mid-event. |
| `app/data/scene-switcher.json` | the dock's Scene switcher | none | Leave it absent. |
| `app/data/clip-feed-obs.json`, `side-setup-obs.json`, `bair-obs.json` | the OBS scripts | none | Leave them absent: each script writes its own, with this PC's OBS names. |
| `app/stats-cache/player-<id>.json` | the app, from start.gg | none | Leave it absent. Built the first time a player is on stream (~70s for two long-time regulars, then ~1.5s). |

**The player DB from nothing.** With no file, the startup log and preflight show a warning (not a failure). Here's what happens over the first event:

- Loading a set from start.gg adds both players, with their prefix and start.gg id. So does picking one of the loaded event's entrants in the Scoreboard's tag field. A typed name that isn't in the DB isn't added.
- When a singles set is reported or replaced, the characters each player used are saved as their mains. Their next set opens on that character, and game 1's ports match.
- In the dock's **Player list** you can fix a prefix, pronoun or twitter, or pin a main. The player list only edits players already in the file; there's no "add player" button. Setting a main for one of the loaded event's entrants in the **Event roster** adds them.

So the only reason to seed the file by hand is to have pronouns or mains right for regulars **before** their first set on stream:

```bat
cd app\data
copy local_players.example.json local_players.json
```

Then replace the three sample players with your own. **Don't leave them in**: a real player with the same tag would match a sample player's record. Stop the app before editing: it reads the file once at startup and overwrites it on its next save. Field by field:

| Field | Meaning |
|---|---|
| `gamerTag`, `prefix` | Players are matched by tag (with or without prefix). `prefix` may be `""`. |
| `pronoun`, `twitter` | Shown on the overlays. `""` for none. |
| `mains.ssbm` | `[[character, costume, ""], …]`, the characters they play, main first. It's what their sets open on until Slippi has counted one. `character` must be the display name exactly as in [char_map.js](../app/lib/char_map.js) (`"Fox"`, `"Captain Falcon"`, `"Mr. Game & Watch"`, `"Dr. Mario"` …). `costume` is the in-game colour index from 0. The third slot is TSH's and is always `""`. |
| `learnedMains`, `played`, `mainSetByHand` | Written by the app: characters most recent first, sets counted per character, costume and name tag, and whether the first of `mains.ssbm` is pinned. Don't hand-write them. |
| `startggPlayerId` | Written by the app on a set load. Don't hand-write it: it's matched before the tag, so a wrong id shows someone else's pronouns and mains. |
| `name`, `custom_textbox`, `country_code`, `state_code` | TSH's fields. The app ignores them but keeps them, so the file can go back to TSH. |

`[]` is also a valid, empty file.

---

## Phase 3 — Slippi **[you]**

- [ ] The Wii connected, one way or the other ([WII.md](WII.md)): **Settings → Wii**, **Use the Slippi Launcher instead** unticked, **Use** on for the Wii and the Launcher closed (the picture then needs our own player), or that box ticked and the Launcher connected in **mirror/spectate** mode
- [ ] It is writing a live `.slp` into `SLP_FOLDER` (start a game and watch a file appear)
- [ ] **[claude]** With the app running, the dock's **Slippi** light is green and a game start logs `[bridge] New game file: …`

> If `SLP_FOLDER` is a OneDrive path, know that a *finished* replay syncing in from another machine can land there mid-session. The parser has a guard for it (`[bridge] Parser read past EOF … rebuilding`) — that log line is the guard working, not a fault.

---

## Phase 4 — Start the app **[you]**

Double-click **`start.bat`** at the repo root (or `node index.js` in `app/`). The console lists the dock url, the phone urls, the player file and its count, the event it reloaded, and the hotkeys it bound. Closing the window stops the app.

Start it **before** OBS, or refresh the browser sources after: a source whose page failed to load doesn't retry. Once loaded, sources survive app restarts.

---

## Phase 5 — OBS **[you]**

### Browser sources

The dock's **Settings → This PC** lists every url with a copy button. All are on the app's one port:

| Source | URL | Size | Notes |
|---|---|---|---|
| Scoreboard | `http://localhost:5001/o/scoreboard` | 1920 × 1080 | |
| Players bar | `http://localhost:5001/o/scoreboard/players` | 1920 × 1080 | Draws the stats popup too, above the bar. Add `?stats=0` if the scene also has the Set stats source below |
| Side panel | `http://localhost:5001/o/side-panel` | 611 × 1080 | Webcam layered **behind** it, in the transparent 587 × 330 cutout. `?animate=false` drops the ambient animation |
| Bracket | `http://localhost:5001/o/bracket` | 1920 × 1080 | Follows the dock's Bracket camera; `?view=top8` (`winners`, `losers`, `top16`, `full`, `upnext`) pins one |
| Highlights | `http://localhost:5001/o/highlights` | 1920 × 1080 | The replay/break scene frame; see below |
| Casters | `http://localhost:5001/o/casters` | any | Every caster in a row; `?i=0`, `?i=1` … for one per cam |
| Set stats | `http://localhost:5001/o/set-stats` | 1920 × 1080 | Optional — the Players bar already draws the popup. As its own source (for layering, or a scene without the bar): **above the Players bar**, with the bar on `?stats=0`; transparent until the dock's Stats popup (or `Ctrl+Shift+G`, or the automatic show after a game) puts it up |

- [ ] Canvas **1920 × 1080** (Settings → Video)
- [ ] On each source: **uncheck "Shutdown source when not visible"** and **"Refresh browser when scene becomes active"** — otherwise the side panel's rotation and the socket restart on every scene change
- [ ] **Stats popup art**: not in the repo apart from the VS screen pack (committed upscaled, already installed) — the dock's **Settings → This PC → Art packs → Download all** fetches the portrait sets and stage pictures (~250 MB from GitHub) into `overlays/assets/packs/`. Do it before the event, on a good connection, not on venue Wi-Fi. Preflight lists any that are missing. The app logs `[set-stats] Portraits: …` at startup; Settings → Stats popup says when none is downloaded and picks which set draws the characters. Without them the popup works, just without characters and stage pictures
- [ ] *More than one Wii:* turn them on in the dock (Settings → Wii), then `node app/scripts/side-setup-obs.js --dry-run`, then without it ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#setting-obs-up)). Export the scene collection first
- [ ] *Our own Wii player, in place of the Slippi mirror:* its plugin, `WII_PLAYER` and the OBS script ([WII.md](WII.md#our-own-player-libconsoleplayersjs))
- [ ] **Highlights geometry** must match the clip and cam sources' transforms or you get a visible gap between frame and footage. Don't edit CSS — copy the numbers out of OBS's **Edit Transform** and pass them on the URL (`?clip=x,y,w,h&cam=y,w,h&camx=leftX,rightX`), then load it once with `?guides=1` to check the labelled rectangles against OBS. Defaults assume clip `480,140 960×800` and cams at `0,288` / `1454,288`, each `466×504` (running right up to the clip's frame). The clip feed script's `--clip/--cam/--camx` take the same numbers when they differ.

### Operator dock
- [ ] Docks → Custom Browser Docks → name it, URL `http://localhost:5001/dock`
- [ ] Phone or tablet: the startup log and Settings → This PC list `http://<ip>:5001/dock` per network — the Tailscale address first, since it survives venue Wi-Fi with client isolation

### The clip feed — required for the combo clipper and the break's clips
Clips come from Source Record's buffer on a scene of the game and the two cameras, not OBS's own replay buffer ([CLIP-FEED.md](CLIP-FEED.md)). Do this after obs-websocket (below), since the script talks to OBS through it.
- [ ] **[you]** Install **Source Record** (Exeldro's plugin, 0.5 or newer, from the OBS forum) and restart OBS. Tools → Scripts isn't involved
- [ ] **[you]** Settings → Output → Replay Buffer → **off**: nothing uses OBS's own any more (preflight warns while it runs)
- [ ] **[claude]** `cd app && node scripts/clip-feed-obs.js --list`, then `node scripts/clip-feed-obs.js --game "<input>" --cam-left "<input>" --cam-right "<input>"` (one camera with both players side by side, as Hundred Acres has: `--cam-split "<input>"` instead of the two; add `--crop-from "<scene>"` to borrow the capture card's crop, `--audio "<input>"` if the game's sound isn't the game input's or the dock's Game audio, `--folder "<path>"` for where clips go: default `Videos\Clip Feed`). It makes "Clip Feed" with the **"Clip Feed · Buffer"** filter (15s, the game's sound only), "Clip Feed · Playback" and the break's crops
- [ ] **[you]** In the filter's properties: the **encoder** is the stream's (e.g. NVENC), and "Different audio" names the game's sound

### obs-websocket
- [ ] Tools → WebSocket Server Settings → **Enable WebSocket server**, port **4455**
- [ ] Show Connect Info → copy the password
- [ ] In the dock's **Settings → OBS**: the URL (`ws://127.0.0.1:4455`) and the password → **Save connection**. The app watches OBS's health from then on (the header's Streaming · Rec · Audio lights), clipper on or not
- [ ] There, check **Game audio** names the capture card's input (it guesses by name), and turn on **Expect a recording** if this setup records locally
- [ ] In **Settings → Clips**: the **Break scene** (Hundred Acres: the scene that plays the clips, Phase 6) → **Save settings**
- [ ] Turn the clipper **on**, then press **Save clip** (or `Ctrl+Shift+C`) — a clip should hit the feed's folder and appear in the recent list with its file name (a name proves the plugin's event came back). Do this *before* a bracket starts; it proves the whole chain.

> Clips are **singles only**. slippi-js computes conversions only for 2-player games, so doubles produces no clips at all — that's upstream and unfixable here.

---

## Phase 6 — The break scene's clips **[you]** + **[claude]**

The app plays the clips (`lib/clips/clip-tv.js`); there's no OBS script any more. The clip feed script made **"Clip Feed · Break"**: the clip's game and both players' cameras, cropped from the feed into the highlights frame's holes.

1. **[you]** In the break scene, replace the old playlist source (and any live cameras in the frame's holes) with **"Clip Feed · Break"**, nested whole, under the highlights browser source. If the highlights page's url moves its holes (`?clip=` `?cam=` `?camx=`), re-run the feed script with the same numbers (`--clip x,y,w,h --cam y,w,h --camx left,right`).
2. **[you]** The dock's **Break scene** names that scene.
3. **[claude]** Verify: save two clips, switch to the break scene → they play in order, oldest first, looping, with each clip's own cameras filling the frame's camera holes; Clip playback's Back, Next and speed keys (and their hotkeys) work; switch away and back → the same two play again; save a third, switch back → only the third plays.

---

## Phase 7 — End-to-end verification **[claude]**

```bash
cd app && node scripts/preflight.js
```

With the app and OBS up, every live section should pass: the app identifies itself, an event is loaded, the Slippi folder is watched, the hotkeys bound **globally**, the token (and any luckystats.gg key) is accepted, the short link resolves to this week's tournament and both bracket buttons find exactly one event, and the clip feed is recording and long enough. Then by eye:

- [ ] The dock's three health lights are green, and it keeps updating (lights dim after ~12s without a status)
- [ ] Typing a caster name survives a few seconds of pushes without being overwritten
- [ ] The scoreboard source shows the loaded set's names; the side panel shows the tournament name and rotates
- [ ] A combo with the clipper on (or a handwarmer combo with the thresholds lowered) → the toast slides in over the side panel's bottom card and back out, leaving nothing stuck on screen
- [ ] The dock opens from a phone at the logged address

---

## Phase 8 — Dry run before doors open **[you]**

- [ ] On **Prep**, press **Singles** in Tonight's event; on **Live**, load a ready set from Up next
- [ ] Play one real game start to finish: characters update, the score goes to the **right** player
- [ ] Check the dock's ports badge — **Matched** and **Set by hand** are confident; **amber Guess is one to verify before game 1 ends**. Wrong? **Swap ports** fixes it for the rest of the set.
- [ ] *More than one Wii:* each one's tab scores its own game, and each goes on stream with the right picture, sound and names
- [ ] *Hands-off:* with it on, play a game as two entrants with an open set. The set is named, or the dock asks which it is
- [ ] Press each hotkey once by hand and watch the `[hotkey]` line and the dock agree
- [ ] Play a handwarmer (both players quit out early): characters update, **score does not**
- [ ] **Swap sides** and back: names, score and characters cross together
- [ ] If reporting: play a set out on a throwaway tournament and report it, then confirm on start.gg — never against a live bracket as a test

---

## Quick reference

| | |
|---|---|
| Start | `start.bat` at the repo root |
| Dock | `http://localhost:5001/dock` (Settings → This PC has every url) |
| Overlays | `http://localhost:5001/o/…` |
| obs-websocket | `ws://127.0.0.1:4455` |
| Hotkeys (defaults) | `Ctrl+Shift+S` swap ports · `Ctrl+Shift+X` switch sides · `Ctrl+Shift+1`/`2` a game to left/right · add `Alt` to take one away · `Ctrl+Shift+0` clear score · `Ctrl+Shift+G` stats popup · `Ctrl+Shift+C` save clip · `Ctrl+Shift+,`/`.` clip back/next · `Ctrl+Shift+-`/`=`/`/` clip slower/faster/normal |
| Player DB | `app/data/local_players.json`, or `PLAYERS_FILE` |

Secrets and per-machine files: see [CLAUDE.md → Known Gotchas](../CLAUDE.md#known-gotchas).

**Symptom → cause shortcuts** (during an event: [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md))

| Symptom | First thing to check |
|---|---|
| App exits at startup | `SLP_FOLDER` doesn't exist on this machine (Phase 2) |
| Every player opens on no character, no pronouns | No player file — the startup log warns; Phase 2 |
| An OBS source is blank | It was added before the app started — the dock's problems bar names it; press its Refresh |
| Unstyled overlay / missing logo | The theme pack (`overlays/theme.css`) — preflight checks it |
| Brackets load but Start/Report are off | No start.gg token, or it expired — preflight's live check says which |
| Hotkeys do nothing | uiohook-napi didn't load (Settings → This PC → Hotkeys says "Console only"), or another app took the chord |
| A side Wii can't go on stream | The OBS script hasn't run in this scene collection since it was added ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#setting-obs-up)) |
| Clipper never fires | Doubles (structurally impossible), the clip feed not recording (What gets clipped says why), or thresholds too high |
| Clips exist but start mid-combo | The feed's buffer shorter than 15s (Phase 5) |
| Clips save but never play on the break | The Break scene in Settings → Clips isn't the scene on air, or a save came back with no path (the plugin's event missing) |
| Port 5001 in use | Handled automatically for a stale copy of the app; anything else on 5001 and it refuses to start and says so |

---

*See [../README.md](../README.md) for what each feature does, [../CLAUDE.md](../CLAUDE.md) for the architecture and the non-obvious constraints behind these steps, and [TESTING.md](TESTING.md) for verifying a change without a live tournament.*
