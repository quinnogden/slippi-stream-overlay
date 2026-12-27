# OBS on the stream PC

What OBS needs for this app, what the stream PC has, what its load is, the plugin clean-up OBS 34 forces, and a reference for the plugins worth knowing. **The build steps themselves are elsewhere**, so they aren't kept in two places: [BAIR.md → Setting up OBS on the stream PC](BAIR.md#setting-up-obs-on-the-stream-pc) (parts C–F, both series) and [FRESH-INSTALL.md](FRESH-INSTALL.md) Phase 5 (browser sources, the dock, obs-websocket, the clip feed).

## What the app needs from OBS

| What | Needed for | Without it |
|---|---|---|
| **OBS 33.0.2 or newer** | Every page: Chromium 150 is what the overlays are built for. 33.0.2 fixed a browser-source crash on Windows at startup. | 33.0.1 runs the pages, with that crash risk. |
| **obs-websocket** on 4455, its password under Settings → OBS | Clips, OBS health (the dock's Live · Rec · Audio lights and problems bar), source refresh, Bair's channel changes and cameras. | The app runs; all of those are off. |
| **Source Record 0.5.0 or newer** (Exeldro) | The clip feed: the combo clipper, Save clip, the Hundred Acres break, Bair's ZAINITH. `clip-feed-obs.js` refuses to run without it. | No clips at all, both series. |
| **Move 3.2.2 or newer** (Exeldro), a transition named exactly **`Bair Move`** | Bair's channel change: the camera pulling back to the Den's wall and pushing in. | Bair still runs; each channel change is a fade and the dock's Channel block says the zoom is off. |
| **Browser Source Hardware Acceleration** on (Settings → Advanced → Sources) | Every page's animation. | Pages stutter. |
| **OBS's own replay buffer off**, `auto_replays.py` removed from Tools → Scripts | Nothing: the clip feed replaced both. Preflight warns while the buffer runs. | An encode nobody uses. |

**If OBS relaunches in Safe Mode after a crash, obs-websocket is off** (OBS 33 stopped Safe Mode from starting it). Clips, the health lights and Bair's channels all go dark at once, and the dock's "OBS unreachable" is the only sign. Restart OBS normally.

## The two events in OBS

Each event has a **scene collection of its own** on the stream PC (Scene Collection menu), and the app's **series** has to match the one loaded (dock: Series and theme). With Bair on, the app switches Bair's scenes and cameras, which don't exist in the Hundred Acres collection; with Hundred Acres on, it asks OBS nothing about Bair.

| | **Hundred Acres** | **Bair Necessities** |
|---|---|---|
| Scene collection | **MeleeTournament(HundredAcres)** | **BairSceneCollection** |
| Dock: Series and theme | Hundred Acres (the `hundred-acres` pack) | Bair Necessities (the series; `theme.css` untouched) |
| Scenes | Built by hand: Game, Player, Commentators, Bracket, PlayerRoom, ReplayScene, Starting Soon Stages, SideCam, Sponsor, MultiView, over nested GameScene, PlayerCamScene, CommentatorCamScene, PlayerRoomCamScene and OverlayScene | **Only the scripts' scenes**: every "Bair …", "Part · …" and "Zoom · …" scene from `app/scripts/bair-obs.js`, and "Clip Feed" and "Clip Feed · Playback". Re-run both after an app update |
| The game | `Slippi`, a capture of the Launcher's Dolphin mirror, in GameScene (cropped L251 R243); its sound is `MeleeAudio` | `Slippi` too, its capture matching **Slippi Dolphin.exe** rather than the window's title (the title carries Dolphin's version and renderer, so an update unhooked it), cropped L306 R299 into the 73:60 frame, under `GameHDMI` (HDPro 3, the game off a capture card), which the app turns on between games and off during them ([BAIR.md](BAIR.md#the-games-source-and-the-auto-channel)). The mirror's sound is its own Capture Audio; the card's is `MeleeAudio` (HDPro Audio 3). Our own player's "Bair · Wii player" takes `Slippi`'s place while it draws Main |
| More than one Wii | `node app/scripts/side-setup-obs.js`: a picture and a sound for each beside `Slippi` in GameScene, "Slippi · Sound" for Main's, the scene `Multi` for several at once, and the popup by itself in Player ("Stats · No camera", off) for a Wii with no camera ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#putting-a-wii-on-stream)). Where [our own player](WII.md#our-own-player-libconsoleplayersjs) is set up, also "Wii player …" and its "· Sound" for every Wii, Main too | Main only |
| Player cameras | **One**: `PlayerCam` (OBSBOT Tail Air) with both players side by side, shown whole | **Two**: `Player1Cam` (HDPro 1) and `Player2Cam` (HDPro 2), capture-card inputs. Plus `CommentatorCam` (Anker PowerConf C200) for TOSHIBAIR and `PlayerRoomCam` (the OBSBOT Tail Air) for the room |
| Sound | Each scene's own mics | **"Part · Sound"**: `MeleeAudio`, `CommentaryMic`, `Yeti` and `Slippi` (off the frame, for its sound), nested at the bottom of every channel's scene, so every channel, the Den and each move carry it. Mute in the mixer |
| Clip feed (`clip-feed-obs.js`) | `--cam-split "PlayerCam"`: its left half is the left player's camera, its right half the right's, each reaching ~50px past the middle so it fills the highlights frame's 466×504 camera hole. Clips go to `C:\Stream Stuff\Videos\Clip Feed`, 15s each | `--cam-left "Player1Cam" --cam-right "Player2Cam" --no-break` (no break scenes: ZAINITH is the break), into the same folder |
| Where clips play | The break scene (**ReplayScene**): "Clip Feed · Break" nested under the highlights page (`ReplayOverlay`, `/o/highlights`); the dock's **Break scene** names it | ZAINITH, on the Den's wall and its own channel; no break scene |
| Move plugin | Not used | `Bair Move`, the channel change's zoom (a fade without it) |
| Hotkeys | The score, ports, sides, stats, Save clip and the clip queue (Ctrl+Shift+, . - = /) | The same, plus the Bair channels (Ctrl+Alt+3/4/5/6/1/2/0), the player TV's cameras (Ctrl+Alt+7/8/9) and the room camera (Ctrl+Alt+R) |

**The clip feed is built once per collection.** OBS keeps a scene collection's scenes to itself, so run `clip-feed-obs.js` with that collection loaded, once in each. Both scripts remember the names they were given **per collection** (`app/data/clip-feed-obs.json` and `bair-obs.json`, keyed by the collection's name: `app/scripts/obs-saved.js`), so a re-run in either needs none.

**Don't switch collections on stream.** While the clip buffer runs it can also freeze OBS, as closing it can, unless [Close guard](#close-guard) is installed. If it freezes, end it in Task Manager and open it again. **The app itself is fine with a switch.** OBS loading another collection is, to the app, a fresh connection (`obs-client.js` on `CurrentSceneCollectionChanged`): the Bair cameras and channels, the clip player and the health lights read the new collection at once. Then switch the dock's series to match (Series and theme).

## The load, and streaming to two places

Measured on 2026-12-25 (Ryzen 5 7600X, 32 GB, RTX 2070 Super, which has one encoder chip):

| | |
|---|---|
| OBS idle | About 2% CPU, 0.5 ms to draw a frame, 384 frames of 5 million skipped in 23 hours |
| The clip feed's buffer, always running | 18% of the encoder |
| …and one 1080p60 stream (preset P4) | 35%; 41% at P6 |
| …and a second 1080p60 encode | 67% |
| Four mirrors, the buffer and a recording | 60 fps, no frame lost, GPU 46%, CPU 20% |

- **Twitch and YouTube from one encode is the cheap way**: a second output that shares the main encoder costs only upload. A relay such as Restream does the same with one upload. An output with an encoder of its own costs the second 32% above.
- **Extra outputs aren't in OBS's stream status**, so the dock's Live light covers the main one only. With a relay, that's the one there is.
- **VSync and supersampling off in the mirror don't make it steadier.** Leave them as they are.
- **Process Priority stays High** (Settings → Advanced → General). OBS runs at it only while it streams or records, and at Normal the rest of the time, so frames lost on a full processor with nothing going out say little about the stream. Measured 2026-12-26 with every processor thread taken and four of our own players on: 2 to 4% of frames lost at Normal, none at High.

## The stream PC's plugins, checked 2026-12-22

**OBS 33.0.3.** Read from the plugin files themselves. *Where*: **PF** is the legacy `C:\Program Files\obs-studio\obs-plugins\64bit`, **PD** the new `C:\ProgramData\obs-studio\plugins\<name>\`, **PD-old** ProgramData with the old `bin\64bit` layout. OBS 33 marks PF and PD-old plugins **Legacy**; they load until OBS 34. "Latest" is as of the 2026-11-20 plugin research (`docs/research/obs-plugins-for-melee-streams.md`, still in git at `5193549`), not re-checked.

| Plugin | Installed | Where | Latest (Nov 20) | The app uses it? | What to do |
|---|---|---|---|---|---|
| **Source Record** | 0.5.0 | PD | 0.5.0 | **yes: the clip feed** | Keep |
| **Close guard** (ours) | — | PD | — | no | [Keep](#close-guard): OBS can freeze as it closes without it |
| **Move** | 3.2.2 | PD | 3.2.2 | **yes: `Bair Move`** | Keep |
| Advanced Scene Switcher | 1.37.2, **removed 2026-12-24** | — | 1.37.2 | no: the app does its job | Moved to `C:\Stream Stuff\obs-backup-2026-12-24` ([below](#advanced-scene-switcher-replaced)). Delete the stale `obs-plugins\64bit\adv-ss-plugins` folder (needs an administrator); OBS doesn't load it |
| DistroAV (NDI) | 6.2.2 | PD | 6.2.2 | no | Keep |
| Composite Blur, Advanced Masks, Stroke Glow Shadow | 1.6.1 each | PD | 1.6.1 | no | Keep (the OBS 33 builds) |
| Retro Effects, Noise | 1.1.1 each | PD | 1.1.1 | no | Keep |
| obs-multi-rtmp | 0.7.3.0 | PD-old | 0.7.4.5 (targets OBS 32) | no | It's what sends YouTube today, on the main encoder. Not needed with a relay. Use one multistream plugin, not two: two docks are two places to forget an output |
| Stream Deck (Elgato) | 5.5.4.2 | PD-old | — | no | Update from the Stream Deck app when it offers one; reports of "failed to load" on OBS 32 |
| Aitum Multistream | 1.0.7 | PF | 1.0.8 | no | Turned off. The one to move to if obs-multi-rtmp doesn't make it to OBS 34 |
| obs-shaderfilter | 2.6.1 | PF | 2.6.1 ("OBS 33 support") | no | Relocate |
| Downstream Keyer | 0.4.3 | PF | 0.4.5 | no | Update and relocate |
| Transition Table | 0.3.1 | PF | 0.3.1 (OBS 33 unconfirmed) | no | Relocate when a build for OBS 33 appears |
| StreamUP | 2.1.0 | PF | 2.4.1 ("ready for OBS 33 and 34") | no | Update; turn on its daily backups |
| StreamUP Scene as Transition | 1.2.1 | PF | 1.3.1 (fixes the "Filter To Trigger" broken since OBS 32.1) | no | Update |
| Quick Access Utility | 1.0.4 | PF | 1.1.1 ("OBS 33 support") | no | Update |
| 3D Effect | 0.1.5 | PF | 0.1.5 (OBS 33 folders) | no | Relocate |
| Source Clone | 0.2.3 | PF | 0.2.3 | no | Relocate |
| Scene Tree (jcocano/obs-scene-tree) | 0.1.1 (added 2026-12-16) | PD | 0.1.1 | no | Keep: folders in the scene list (Docks → Scene Tree); loads on 33.0.3 |
| Source Copy | 0.4.0 | PD | 0.4.0 | no | Keep |
| Time Warp Scan | 0.1.8 | PF | 0.1.8 | no | Relocate |
| Freeze Filter | 0.3.5 | PF | 0.3.5 | no | Relocate |
| Audio Monitor | 0.10.1 | PF | 0.10.1 | no | **Only on a source whose device is plugged in** ([it leaks](#what-has-gone-wrong)). Relocate; OBS 33 deprecates the monitoring APIs it likely uses |
| Waveform | (no version) | PF | 1.9.1 (targets OBS 32) | no | Relocate |
| Background Removal (royshil) | 1.1.13 | PF | 1.4.1 | no | Update, or drop it for OBS's own NVIDIA Background Removal (RTX) |
| DroidCam | (no version) | PF | 2.5.0 | no | Keep only if a phone camera is used |
| Source Profiler | 0.0.9 | PF | — | no | Keep: it names the source behind render lag |
| JRDockie | — | PF | not researched | no | Check it in the Plugin Manager |
| Dynamic Delay 0.1.4 (2022), Gradient Source 0.3.2 (2023), Recursion Effect 0.1.0 (2024), Pixel Art 0.0.4 | | PF | no OBS 33-era release | no | **At risk at OBS 34.** Build nothing new on them |

**`C:\Program Files\obs-studio\obs-plugins\32bit` held old copies of 16 of these**; on 2026-12-22 only 3D Effect 0.1.5 is left in it. OBS has had no 32-bit build since 28.0, so nothing loads them; delete the folder's contents once OBS is backed up.

## What has gone wrong

- **OBS slowly eats memory and handles, until it dies after about two days: Audio Monitor set to a device that isn't plugged in.** The plugin (0.10.1) loses a handle for every packet of sound, 100 a second for a captured one: about 11 GB after 23 hours. Muting the source doesn't help. Turn the filter off, or plug the device in, then restart OBS with the dock's **Close OBS**: only that gives the memory back. It's off on "Slippi · Sound" since 2026-12-25, because its device is the TV. "Slippi" has the same filter, but makes no sound of its own, so it doesn't leak.
- **A reopened mirror stays black in its capture.** A game capture with *Use anti-cheat compatibility hook* on (OBS's default) can go round in "attempting to hook" for minutes on a mirror whose game is paused. It's off on the captures the scripts make; leave it off. Unpausing the game brings the picture back.
- **OBS freezes when it's closed with its X** while the clip buffer runs: Source Record's fault ([below](#source-record-the-clip-feed)), and [Close guard](#close-guard) is the fix.

## Updating OBS, in order

The full order for a first setup, with a check after each step, is BAIR.md parts B–F. An update comes down to:

1. **Back up** (BAIR.md step 4): Scene Collection → Export for **BairSceneCollection** and **MeleeTournamentHundredAcres**, Profile → Export, into a dated folder.
2. **Update OBS**, then check its release notes for the browser's version: the overlays are built for Chromium 150.
3. **Check Move and Source Record** (step 6): Move is in Scene Transitions → +, Source Record in a scene's Filters → +.
4. **Tools → Plugin Manager**, then Help → Log Files → the current log, for anything that **failed to load** after the update.
5. Then `node app/scripts/preflight.js` with the app and OBS up, and press **Save clip** once.

## Before OBS 34: the plugins have to move

From **OBS 34.0 (due around August 2027) plugins in Program Files stop loading** ([OBS KB](https://obsproject.com/kb/legacy-plugin-locations)). The supported place is `C:\ProgramData\obs-studio\plugins\<name>\<name>.dll` with `data\` beside it; ProgramData's older `<name>\bin\64bit\` layout is Legacy too. OBS skips a legacy copy of a plugin it already found there, so a relocated plugin won't load twice.

- **Moving a plugin is reinstalling it** from a build made for OBS 33's layout, then deleting its PF `.dll`, `.pdb` and `data\obs-plugins\<name>\`. Copying an old build's files into ProgramData isn't the same thing.
- **Do it on a non-event day**, one plugin at a time, with the scene collection exported first. Re-test whatever filters a plugin draws.
- **OBS 32 stopped loading plugins built for a newer OBS**, and OBS 33 dropped Qt 6.4–6.9 and FFmpeg 6/7. That's why the FiniteSingularity plugins ship separate OBS 33 builds: download the one for your OBS.
- The real exposure is the four at-risk plugins above and obs-multi-rtmp. Each has a maintained replacement (Composite Blur, Shaderfilter, Aitum Multistream), so the risk is forgetting them, not losing a capability.

## The two plugins the app drives

### Source Record: the clip feed

How the app uses it is [CLIP-FEED.md](CLIP-FEED.md); the scene and filter are built by `app/scripts/clip-feed-obs.js`. What bites in OBS:

- **The filter's replay length defaults to 5s.** The script sets 15; the app wants 15 or more (OBS health says when it's short). A re-run lays its settings over the filter's (the encoder and its options are kept), so the folder and length are whatever the script was last given: `app/data/clip-feed-obs.json`.
- **The script also sets the encoder's keyframe interval to 1s** (`keyint_sec`, which the filter holds with the encoder's other options). The encoder's default, 250 frames (~4.2s at 60fps), made a slowed or sped-up clip jump back up to 4s: OBS's media source seeks only to keyframes. **Source Record never updates an encoder that's running**, so the setting takes only once the buffer restarts: the script restarts it when it changes the interval (which empties the buffer), and a hand edit of the filter needs its buffer turned off and on. Measured 2026-12-16: the setting saved but clips still ~4.2s apart until the restart, then 1.0s.
- **The clips play in two media sources, "Clip Feed · Clip" and "Clip Feed · Clip B"**, stacked in "Clip Feed · Playback". The app shows one and hides the other, so leave their eyes alone: a media source blanks for 2–5 frames whenever its settings change, and the app loads each change in the hidden one, then cuts.
- **Each Source Record output is one more encode**, always running. If the Stats dock shows frames skipped by encoding lag, lower the "Clip Feed · Buffer" filter's output size (BAIR.md step 20).
- **Odd output resolutions error out.** Keep the size even in both directions.
- **Enabling the filter starts its outputs; disabling it stops them.** The app turns it on at connect when **Start the feed's buffer** is on.
- **Source Record's own save hotkey bypasses the app**: a clip saved that way isn't in the library. Save with Ctrl+Shift+C or the dock's Save clip.
- **Closing OBS with the buffer running can freeze it** (Source Record 0.5.0, and its master on 2026-12-22): 3 of 9 closes in the stream PC's logs, each ending on `Source Record: synchronous stop timed out`. **[Close guard](#close-guard) stops the buffer first, however OBS is closed**; without it, close OBS with the dock's Close OBS (`lib/obs-close.js`), which does the same. The cause, from the frozen process's stacks: at exit the plugin stops the buffer inside its update, on OBS's graphics thread, and then `obs_output_destroy` waits there with no limit; a replay buffer only stops on its next encoded packet (`obs-ffmpeg-mux.c replay_buffer_data`), which needs that thread to draw a frame. Stopped while OBS runs normally, the plugin does the waiting on a thread of its own. **Changing scene collection takes the same path** (it froze the test OBS too), and only Close guard covers it. A frozen OBS has already saved its scenes: end it in Task Manager, then pick Normal Mode.
- Forum reports: crackling audio in some setups, and about +7ms of render time just from installing it. Measure on this PC.

### Close guard

A small OBS plugin of our own (`closeguard/` in the Wii player's folder, `C:\Stream Stuff\wii-player`) with no settings and nothing to see. When OBS says it's closing or changing scene collection, it turns off every Source Record buffer and waits until they've stopped, about half a second, while OBS is still drawing. Only then does OBS take the scenes apart. It works with OBS's X, the dock's Close OBS and the app closed.

- **Install:** close OBS from the dock, copy the plugin's folder to `C:\ProgramData\obs-studio\plugins\close-guard`, start OBS. To take it out, delete that folder.
- **The buffer comes back on by itself**: the filter is saved with it on.
- **It has to be told before Source Record is**, whose filters stop the wrong way once they know OBS is closing. OBS tells the last to ask first, so it asks again after every Source Record filter that's made.
- **Its line in OBS's log** says how it went: `[close-guard] closing: 1 clip buffer(s) stopped after 380 ms`. "Still running" means OBS may freeze as before.
- **When Source Record is updated**, check that line at the next close, and run `node measure/closing.js 10` in the Wii player's folder: it closes the separate test OBS ten times and counts the freezes (`GUARD=off` for without). If a new version never freezes without it, take it out.

### Move: `Bair Move`

Bair's channel change switches through a Move transition the app selects and times itself (`SetCurrentSceneTransition`, `SetCurrentSceneTransitionDuration`): name it **`Bair Move`**, pick an easing (cubic in-out reads as a camera), leave the duration to the app. Keep the stock Cut and Fade. How the transition pairs sources, and why Bair's scenes are built the way they are for it, is in [BAIR.md → The channel change](BAIR.md#the-channel-change).

- **The transition pairs each item in scene A with one in B by eight rules, first hit wins:** a Transition Override filter; the same source or exact name; a Source Clone of it; three "name part" rules (contains, numbers removed from the end, last word removed); the same source type with **byte-identical settings**; three nested-scene rules. Matched items tween position, scale, rotation, bounds and crop; unmatched ones fly in from the left and out to the right. Matched sources need the same bounding-box type and alignment.
- **Renaming a source updates an override's `source` but not its `match_source`**, so a forced match silently breaks after a rename.
- **Leave "Shutdown source when not visible" off** on any browser source a Move transition carries (BAIR.md step 15).
- **Settings pushed over obs-websocket don't take** ([issue #269](https://github.com/exeldro/obs-move-transition/issues/269), open): writing a Move Source filter's `transform_text` and then enabling it does nothing until the filter is opened in OBS's UI. Pre-build Move filters in OBS and only *start* them from outside.
- Known weak spots on 3.2.x: a system crash on enabling Studio Mode (#274); a source showing in Preview but not Program (#292); a visibility-only Move Source that never disables itself (#288).

## Plugins the app doesn't use, for reference

None of these is needed. They're here so a future idea starts from what's known.

### Move's other filters

- **Move Source** (on a scene or group) animates one item to a stored transform, with its own duration, delays, easing and curve. It has about 17 start triggers (show, hide, activate, media started/ended, the transition's match, load, **UDP**), chains with Next Move or **Reverse** (End or Hotkey: "A → Reverse on Hotkey" is a one-key toggle), and registers a hotkey per filter. With `enabled_match_moving` on, enabling the filter starts the move and it disables itself at the end, ready to fire again. **Move Source Swap** trades two items' transforms.
- **Move Value** tweens any int, float, colour or text setting on a source or a sibling filter (Single, Settings, Random, Add, Typing), but never a boolean: how you'd animate a blur radius or a mask.
- **Audio Move** maps a live level to a transform or setting. Open bugs: stops after a restart (#273), ignores sync offset (#278).
- **Move Action** fires at a move's start and end: a frontend action, visibility, mute, hotkey, filter enable, a UDP packet, **any obs-websocket request**, or a **vendor event on vendor `move`**, which is how OBS could tell the app a move happened.
- **Move DirectShow** drives a UVC webcam's real pan, tilt, zoom and focus. Capture cards expose none of it.

### Advanced Scene Switcher (replaced)

**The app's own scene switcher does its job** ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#what-changes-by-itself)): the player camera between games, and the overlay for one to four Wiis. It came out of the stream PC on 2026-12-24; the plugin and both scene collections, macros included, are in `C:\Stream Stuff\obs-backup-2026-12-24`, with a note on putting them back. **While the plugin is loaded the app leaves the player camera to it.** For anyone who puts it back:

Everything is a macro, evaluated every **300ms**; conditions combine left to right. Trigger modes: always, only when the result changes, when any condition changes, when any condition rises. **Use "only when the result changes" on any macro that switches scenes**, or it re-switches every tick and fights the operator. A paused macro isn't evaluated at all (keep the costly Video condition paused when idle). **Its HTTP server binds 0.0.0.0**, which exposes it on venue Wi-Fi and Tailscale.

The app could drive it on its existing connection with `CallVendorRequest`, vendor `AdvancedSceneSwitcher`: `AdvancedSceneSwitcherMessage {message}` (makes a matching Websocket condition true for one tick: pair it with "any condition rises"), `AdvancedSceneSwitcherRunMacro {name}` (runs the actions now, skipping conditions) and `AdvancedSceneSwitcherSetVariables`. **An unknown macro or variable name is logged and dropped, not returned as an error.** ASS ignores generic `BroadcastCustomEvent`s; its own Websocket action sends a `VendorEvent` back, which the app already receives (it subscribes to `All`). **Never let the app and ASS both switch scenes on the same event**: they race.

### Transitions and keyers

- **Transition Table** (installed): a From → To table of transitions and durations with an "Any" wildcard, applied by writing each scene's transition override, so it governs the app's switches too. Don't hand-set per-scene overrides while it's on; bind its Disable hotkey as an "everything cuts" key. **With Bair on, the app picks the transition itself for a channel change**: check the two don't fight before turning the table on for Bair scenes.
- **Downstream Keyer** (installed): a dock whose tabs each lay one scene over the program output, with show/hide transitions, an exclude list, auto-hide and hotkeys. Good for an event bug or a Tech Difficulties slate; not for the scoreboard or side panel, whose show and hide are already the app's. **A DSK source isn't in the program scene**, so the app's "in the scene on air" health rule may judge it differently.
- **Scene as Transition** (installed): any scene as a transition, so a full-screen `/o/…` page could be an animated break-in instead of a stinger video. Its audio may not reach the stream until one transition has run after launch: cycle it once at show start.
- **StreamUP** (installed): update checker, daily backups (last 10 kept), browser-source refresh, and many vendor requests. **Quick Access Utility** (installed): a search dock for `localhost:5001` lists every app overlay with one-click Refresh, a manual fallback to the dock's own.

### Effects: StreamFX is paid now, and what's installed covers it

StreamFX is Patreon-only, with no confirmed OBS 32/33 build; the free FreeFX fork is reported broken since OBS 30.2.

| StreamFX feature | Installed replacement |
|---|---|
| 3D Transform | 3D Effect, or Shaderfilter `perspective` |
| Blur | Composite Blur (adds tilt-shift, motion, pixelate, temporal and source/image masks) |
| Shaders | obs-shaderfilter |
| SDF effects | Stroke Glow Shadow |
| Dynamic Mask | Advanced Masks |
| Source Mirror | Source Clone |
| Virtual Greenscreen | OBS's own NVIDIA Background Removal (RTX), or royshil's |

- **Shaderfilter**: a syntax error shows nothing in OBS, the source just renders blank; the reason is only in the log. `drop_shadow` costs O(N²) in its size, `rainbow` is expensive.
- **Composite Blur**: Dual Kawase is the cheap algorithm at large radii. **CSS `backdrop-filter` in a browser source blurs only the page's own content, never the game under it**, so frosted glass behind an overlay has to be built in OBS: a Source Clone of the game, a Dual Kawase blur, and a source mask from the overlay.
- **Retro Effects**: CRT, NTSC, VHS, glitch, and Cathode Boot (a CRT power on/off). Bair draws its CRT look itself (baked plates); keep these off the live game and the bracket's text.
- **On a single PC, keep off any scene with the game**: Gaussian blur over radius 30, a large `drop_shadow`, `rainbow`, Temporal blur, Recursion Effect, two AI background removers at once. When the dock flags render lag, **Source Profiler** names the source.

### Recording, replay and output

- **Replay Source** keeps raw frames in RAM (about 3MB a 1080p frame, so ~2GB for 10s at 60fps): instant slow-motion replays, at a large memory cost. Source Record's encoded buffer is the cheap alternative, already running.
- **Dynamic Delay** (at risk) rewinds a live source in slow motion; while it rewinds, the scoreboard runs ahead of the picture. **Freeze Filter** holds a source's current frame while enabled.
- **DistroAV** sends a clean NDI feed: casters' monitors or a second capture PC, on wired gigabit only.
- **Audio Monitor** builds a caster headphone mix without touching OBS's monitoring device; OBS 33 also added per-source monitoring hotkeys of its own.

### Not installed, and whether it earns a slot

| Candidate | Verdict |
|---|---|
| A VST chain on the caster mics (ReaPlugs, Airwindows), or OBS's NVIDIA audio effects | Recommended. Test before an event (a VST2 crash was reported on 32.0.4). |
| m-overlay (an external app, not a plugin) | If an input display is wanted: it reads Dolphin and is Melee's standard. Prefer it to Input Overlay. |
| LocalVocal | Captions, for accessibility. Crash reports: test first. |
| Aitum Vertical | Only with a plan for vertical clips. |
| Color Monitor | Scopes, for matching cameras and a CRT capture. |
| Tuna, Teleport, Source Dock, Ashmanix Countdown, win-capture-audio | Skip: the app or OBS itself covers them, or they're reported flaky. |
| Scene Tree View (folders in the scene list) | **jcocano/obs-scene-tree 0.1.1 installed 2026-12-16** in `C:\ProgramData\obs-studio\plugins\obs-tree` (its own notes say `%AppData%`, the old per-user folder: don't). Built for OBS 30+, needs only Qt and libobs DLLs OBS 33 ships; **loads on OBS 33.0.3** (the log's `[obs-tree] loaded (v0.1.1)`, 2026-12-16), and the operator is using it. Docks → Scene Tree. Removing it is deleting that folder. Not the others: DigitOtter's original (v0.1.6, 2023, for OBS 29.1) fails to load from OBS 32 (its issue #40); TheThirdRail's fork (v0.2.0) is built against Qt 6.8.3 *exactly* and libobs 32, with a "cannot be loaded" report on 32.1.2, and OBS 33.0.3 ships Qt 6.11; ronplanken/gd-scene-tree (OBS 31+) is the fallback. |

There is **no Melee- or Slippi-specific OBS plugin**: grassroots Melee production lives in external tools (TournamentStreamHelper, Melee Stream Tool, Project Clippi), which this app replaces.

## Still unverified

- Transition Table, Scene as Transition and the Stream Deck plugin under OBS 33: check the log for "failed to load" after the update.
- **The load of a real stream night**, with every game and camera running at once.
