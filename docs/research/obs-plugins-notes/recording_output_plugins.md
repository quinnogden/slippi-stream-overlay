# OBS plugins for recording, replays, outputs and source plumbing (Melee stream, OBS 33.0.1, Windows), as of Nov 2026

Context the notes are written against: one stream PC on OBS 33.0.1. A Node app drives OBS over obs-websocket: it calls `SaveReplayBuffer` when it sees a combo in the live Slippi file, watches stream and record health, and refreshes browser sources. `obs-scripts/auto_replays.py` listens for `OBS_FRONTEND_EVENT_REPLAY_BUFFER_SAVED` and builds a clip playlist in a VLC/ffmpeg source on the break scene.

- **Installed:** Aitum Multistream, obs-multi-rtmp, DistroAV, Dynamic Delay, Freeze Filter, Source Clone, Source Copy, Source Profiler, Audio Monitor, Waveform, DroidCam.
- **Not installed:** Source Record, Replay Source, Aitum Vertical, Dir Watch Media, Media Playlist Source.

## Versions and what changed in OBS 32/33

### Takeaway
OBS 33.0 (Oct 23, 2026) changes two things that matter for plugins: it updates CEF from 127 to 150, and it moves first-party plugins to a new `core` folder. Third-party plugins still load from their legacy locations until OBS 34. Most of the plugins here have a release made for OBS 31–33. obs-multi-rtmp's releases only name OBS 32.2.1 as their target. OBS 32.x added canvas plumbing but no user-facing interface for a second canvas.

### Cited Findings
- OBS 33.0 shipped Oct 23, 2026. CEF went from 127 to 150, first-party plugins moved to a new `core` folder, and third-party plugins load from their legacy locations until 34.0. The release also added snapping guides and hotkeys to control monitoring on individual sources — [Elgato: OBS 33.0 what's new](https://www.elgato.com/cn/en/explorer/news/streaming/obs-studio-33-0-update-whats-new/); [Phoronix](https://phoronix.com/news/OBS-Studio-33.0); [OBS 33.0.0 notes](https://obsproject.com/osx_update/notes_stable.html)
- OBS 33.0.1 fixed a startup crash when logged into a service integration and a startup crash on macOS 27.2. A third-party report describes a Windows startup crash involving libcef.dll — [newreleases.io 33.0.1](https://newreleases.io/project/github/obsproject/obs-studio/release/33.0.1); [obs-versions.com 33.0.1](https://obs-versions.com/version/33.0.1)
- OBS 32.0 improved audio deduplication "for nested scenes, groups, and multiple canvases". OBS 32.1 (or the 32.1.1 hotfix, depending on the changelog) added "partial support for Canvases to obs-websocket". OBS 32.2 fixed `obs_canvas_get_video_info` returning the wrong frame rate, and fixed canvas mixes not being restored after a video reset — [OBS 32.0 notes](https://obsproject.com/es/blog/obs-studio-32-0-release-notes); [OBS 32.1 notes](https://obsproject.com/blog/obs-studio-32-1-release-notes); [OBS 32.2 notes](https://obsproject.com/blog/obs-studio-32-2-release-notes); [VideoHelp version history](https://www.videohelp.com/software/OBS-Studio/version-history)

Current versions:

| Plugin | Latest version (date) | Notes on OBS 31/32/33 |
|---|---|---|
| Source Record (Exeldro) | 0.5.0 (Nov 7, 2026) | 0.5.0 adds a save-replay hotkey for OBS 33 — [forum](https://obsproject.com/forum/resources/source-record.1285/) |
| Replay Source (Exeldro) | 1.8.2 (Nov 2, 2026) | 1.8.1 fixed a crash with OBS 31; 1.8.2 fixed a crash with internal frames on OBS 32+ — [forum](https://obsproject.com/forum/resources/replay-source.686/) |
| Dynamic Delay (Exeldro) | 0.1.4 (Nov 29, 2022) | Needs OBS 28+; no update since 2022 — [forum](https://obsproject.com/forum/resources/dynamic-delay.1035/) |
| Freeze Filter (Exeldro) | 0.3.5 (Jul 16, 2025) | 0.3.3+ needs OBS 28+ — [forum](https://obsproject.com/forum/resources/freeze-filter.950/) |
| Source Clone (Exeldro) | 0.2.3 (Mar 13, 2026) | Min OBS 28; 0.2.1 fixed cloning from an extra canvas — [forum](https://obsproject.com/forum/resources/source-clone.1632/) |
| Source Copy (Exeldro) | 0.3.0 | 0.2.5 added OBS 31 support — [search summary of forum/updates](https://obsproject.com/forum/resources/source-copy.1261/updates) |
| Aitum Vertical | 1.6.7 (listing updated Oct 27, 2026) | 1.6.7 "fixes backtrack save hotkey for OBS 33"; min OBS 29 — [forum](https://obsproject.com/forum/resources/aitum-vertical.1715/) |
| Aitum Stream Suite | 1.2.5 (updated Oct 27, 2026) | Min OBS 31.1.0, 64-bit only — [forum](https://obsproject.com/forum/resources/aitum-stream-suite.2368/) |
| obs-multi-rtmp (sorayuki) | 0.7.4.5 latest; 0.8.0.0 pre-release (Oct 25) | Builds target OBS 32.2.1; OBS 33 not mentioned — [GitHub releases](https://github.com/sorayuki/obs-multi-rtmp/releases) |
| DistroAV | not stated on the README | Needs OBS 31.1.1+ and NDI Runtime 6.3+ — [GitHub](https://github.com/DistroAV/DistroAV) |
| Waveform (phandasm, not Exeldro) | 1.9.1 | Targets OBS 32.1.2 — [forum/GitHub via search](https://obsproject.com/forum/resources/waveform.1423/) |
| Directory watch media (Exeldro) | 0.7.0 | — [forum](https://obsproject.com/forum/resources/directory-watch-media.801/) |
| Media Playlist Source (CodeYan01) | 0.0.4 seen | Min OBS 30.0.0 — [forum](https://obsproject.com/forum/resources/media-playlist-source.1765) |

### Inferences
- obs-multi-rtmp names OBS 32.2.1 as its target and doesn't mention 33. It should still load on 33.0.1, since legacy plugin locations work until 34, but it is the most likely of these plugins to break. OBS 34 will require updated builds of every third-party plugin that hasn't moved to the new layout.
- The CEF 127 → 150 jump only affects browser sources and docks, not these plugins. It matters to this repo because CLAUDE.md still targets Chromium 103 for the overlays, which is now very conservative.

### Gaps
- I couldn't find a release note confirming that OBS 33 (or 32) has a **user-facing** second-canvas interface, such as a vertical canvas built into the main window. Only API, websocket and bug-fix work on canvases turned up.
- Exact versions for Audio Monitor, DistroAV and Source Profiler weren't retrieved.

## Source Record: recording one source or scene on its own (ISO recording)

### Takeaway
Source Record is a filter that gives any source or scene its own file recording, replay buffer and even RTMP stream. Each gets its own encoder (x264, NVENC H.264/HEVC/AV1, QSV, AMF, or a custom FFmpeg output), and an optional downscale and frame-rate divisor. obs-websocket can drive it through vendor requests. Put on the game capture source, it records a clean game feed without overlays. Its per-source replay buffer can be saved from the Node app with one vendor request.

### Cited Findings
- **What it is:** "a filter that allows you to record a source". Version 0.5.0, first released May 13, 2021, last updated Nov 7, 2026. Minimum OBS 26; Windows, macOS and Linux. To install on Windows, merge the zip into the OBS folder and install the VC++ 2019 redistributable — [Source Record forum page](https://obsproject.com/forum/resources/source-record.1285/)
- **Recent changes:** 0.5.0 added a save-replay hotkey for OBS 33 and a custom FFmpeg output with alpha-channel recording. 0.4.8 raised the maximum time and fixed a freeze on unload. 0.4.7 added filename formatting for the replay buffer and hybrid MOV — [forum page](https://obsproject.com/forum/resources/source-record.1285/)
- **Settings, from the source code:**
  - `record_mode`: None, Always, Streaming, Recording, Streaming or Recording, Virtual Camera.
  - **Record group:** `path`, `filename_formatting`, and `rec_format`: flv, mp4, hybrid_mp4, hybrid_mov, fragmented_mp4/mov, mov, mkv, webm, ts, m3u8.
  - **Split file:** `max_time_sec`, `max_size_mb`, and a "split now" button.
  - `record_max_seconds`: a maximum length.
  - **Custom FFmpeg output:** ProRes 4444, QTRLE, FFV1, VP9 or x264 video; AAC, Opus, FLAC, ALAC, PCM or MP3 audio; an alpha option.
  - **Replay Buffer group:** `replay_duration` from 1 to 10000 s, and its own `replay_filename_formatting`.
  - **Stream group:** `stream_mode` (the same six modes), `server`, and `key`.
  - **Background colour.**
  - **Different Audio group:** `audio_track` (None, All, Track N, or Custom with several tracks) or an `audio_source`.
  - **Scale group:** a resolution preset or custom value, plus a scale type.
  - `frame_rate_divisor`.
  - `encoder`: x264, QSV H.264/AV1, NVENC H.264/AV1/HEVC, AMD H.264/HEVC/AV1, and others, plus an `audio_encoder`.

  — [source-record.c (GitHub raw)](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)
- **Hotkeys registered per filter:** Enable/Disable (a pair), Pause/Unpause Recording, Split Recording, Add Chapter Marker, Save Replay — [source-record.c](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)
- **obs-websocket vendor `source-record`:**
  - `record_start` (`source`, `stop_existing`)
  - `record_pause` / `record_unpause` / `record_split` (`source`)
  - `record_add_chapter` (`source`, `chapter_name`)
  - `record_stop` (`source`)
  - `replay_buffer_start` (`source`, `stop_existing`, `filename`)
  - `replay_buffer_stop` (`source`)
  - `replay_buffer_save` (`source`)
  - `stream_start` (`source`, `stop_existing`, `server`, `key`)
  - `stream_stop` (`source`)

  With an empty `source`, a request acts on every source and scene that has the filter — [source-record.c](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)
- **What the filter's enabled state does:** while the filter is enabled, every tick starts any configured output that isn't running (file, stream, replay). Disabling the filter stops all three outputs but keeps the mode settings, so re-enabling restarts them. **Turning the filter on and off is therefore a trigger.** It can come from the Enable/Disable hotkeys, from obs-websocket `SetSourceFilterEnabled`, or from Advanced Scene Switcher or Move — [source-record.c](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)
- **No frontend-event handling was found** in the module load code (no `OBS_FRONTEND_EVENT` subscription) — [source-record.c (offset 100000)](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)
- **Notes from the plugin's forum thread:**
  - The author says filter order doesn't matter: all of the source's filters are rendered into the recording.
  - A filter on a scene records that scene.
  - Odd resolutions (e.g. 256x133) give an encoder error, so crop or pad 1 px.
  - Users report a CPU hit from the extra encode, and one saw encoding lag of 59% (early versions).

  — [Source Record forum thread](https://obsproject.com/forum/threads/source-record.143697/)
- **Known issues:**
  - Audio crackling; the workaround is a different audio setup or picking an audio track.
  - Reviews report no audio when the filter is on a scene, phasey audio, crashes on OBS launch or close, and dropped frames tied to NVENC. One user's dropped frames stopped when the plugin was disabled.

  — [forum page](https://obsproject.com/forum/resources/source-record.1285/)
- One user reported that installing the plugin, even with no active filter, raised frame render time by about 7 ms (anecdotal) — [Source Record thread post](https://obsproject.com/forum/threads/source-record.143697/post-596630)
- Exeldro himself recommends Source Record's replay buffer (encoded in memory) over Replay Source's raw-frame buffer to save RAM — [Replay Source forum page](https://obsproject.com/forum/resources/replay-source.686/)

### Inferences
- **A clean game feed:** add a Source Record filter to the Melee capture source itself (the Elgato or capture card input, or the Dolphin game capture), not to a scene. Set:
  - Record mode **Recording**, so it follows the main recording.
  - Under **Different Audio**, the track that carries only game audio.
  - NVENC H.264 or HEVC, or AV1 on RTX 40/50 cards, at a CQP or high-bitrate setting.

  The result is an overlay-free ISO of every set alongside the program recording. It is useful for VOD re-edits, for highlight cuts where the scoreboard would be stale, and for archive footage that matches the `.slp` files the app already archives per set.
- **Combo clips without overlays:**
  1. Enable the filter's **Replay Buffer** (e.g. 30 s).
  2. Have the Node app call `CallVendorRequest {vendorName:"source-record", requestType:"replay_buffer_save", requestData:{source:"<game capture name>"}}` beside, or instead of, `SaveReplayBuffer`.

  Because no frontend event was found in Source Record, the save very likely does **not** fire `OBS_FRONTEND_EVENT_REPLAY_BUFFER_SAVED`. `auto_replays.py` would therefore not see these clips. Something would have to pick the file up from its folder: the app itself, Dir Watch Media, or the script's opt-in folder polling. This is unverified.
- **GPU cost:** each Source Record output is another encode session plus a render of the source, possibly at a scaled resolution. On one PC with NVENC, the cost is roughly one more 1080p60 encode per filter. A 720p scale or a frame-rate divisor of 2 reduces it. Watch render and encoder lag in the dock's OBS health lights (`obs-health.js` already flags them) the first time it is enabled.
- **Streaming a second, clean output** (e.g. a TO's "game-only" restream) is possible through the filter's Stream group. Its key is stored in the filter settings in the scene collection JSON, which is a secret-handling concern.

### Gaps
- The NVENC session limit on the user's GPU wasn't checked. NVIDIA raised the consumer limit in 2024, but I didn't retrieve a source in this session.
- I found no explicit statement on whether Source Record's replay save emits any OBS frontend event or obs-websocket event. The "no frontend event" conclusion comes from not finding one in the code, not from documentation.
- I didn't find the exact default filename format, or whether the 0.5.0 "save-replay hotkey for OBS 33" fixes something the OBS 33 hotkey changes broke.

## Replay Source: in-OBS instant replay from memory, against the current replay buffer, save and playlist pipeline

### Takeaway
Replay Source keeps the last N seconds of a source as raw frames in RAM and plays them back without writing a file. Playback can be slow motion, reversed, trimmed and looped, all on hotkeys. It is the fastest way to put an "instant replay" on air. Its raw-frame buffer costs gigabytes of RAM, though, and it can't easily hold a combo from minutes ago. For "show the combo right after the game", the existing encoded replay buffer (or Source Record's) plus a Media Source is the cheaper fit.

### Cited Findings
- **What it is:** "(slow motion) instant replay sources from memory". Version 1.8.2 (Nov 2, 2026), first released 2018, minimum OBS 21. 1.8.1 fixed a crash with OBS 31; 1.8.2 fixed "a crash with internal frames for OBS 32+" — [Replay Source forum page](https://obsproject.com/forum/resources/replay-source.686/)
- **Components:**
  - A **Replay source** that plays.
  - An **(async) replay filter** on the video source that keeps the configured seconds in memory. Its name must match the replay source's name.
  - A **replay audio filter** that supplies audio.

  — [forum page](https://obsproject.com/forum/resources/replay-source.686/)
- **Properties:**
  - Duration and Maximum replays (how many replays are kept).
  - Video source and Audio source.
  - Visibility Action: Restart, Pause, Continue or None.
  - Start delay (ms).
  - End action: Hide, Pause (hold the last frame), Loop or Reverse.
  - **Next scene:** switches scene automatically after playback.
  - Speed percentage (50 = half speed) and Backwards.
  - Directory, filename formatting (default `%CCYY-%MM-%DD %hh.%mm.%ss`), and Lossless (AVI/FLV) for saving to file.
  - Progress crop source.
  - Text source and format, with %SPEED%, %PROGRESS%, %COUNT%, %INDEX%, %DURATION% and %TIME%.

  — [forum page](https://obsproject.com/forum/resources/replay-source.686/)
- **Hotkeys:**
  - Replay control: Load replay, Next, Previous, First, Last, Remove, Clear, Save replay, Restart, Pause.
  - Speed: Faster (+50%), Slower (−33%), Normal-or-faster and Normal-or-slower, Normal, Half, Double.
  - Direction: Reverse, Forward, Backwards.
  - Trimming: Trim front, Trim end, Trim reset.
  - Capture: Enable and Disable, which add and remove the replay filters.

  — [forum page](https://obsproject.com/forum/resources/replay-source.686/)
- **Memory:** frames are stored raw. Exeldro points to Source Record's replay buffer or Aitum Stream Suite's backtrack as lower-memory alternatives. One reviewer saw about 15 GB for 15 s. Other users report crashes on OBS 31 when clearing replays, and a start delay that didn't work with a stinger — [forum page](https://obsproject.com/forum/resources/replay-source.686/)

### Inferences
- **How each pipeline works:**
  - **Current:** OBS's encoded replay buffer → `SaveReplayBuffer` → an mp4 on disk → `auto_replays.py` → VLC/ffmpeg playlist. RAM cost is small (encoded), the clips survive restarts, and they suit a break-scene reel. Latency is the save time plus the source reload.
  - **Replay Source:** no file and no reload; "Load replay" freezes the last N seconds into a slot instantly. Playback at 50% speed, reverse and trimming are available live. RAM is roughly raw frame size × fps × seconds. At 1080p60, an NV12 frame is about 3 MB, so 10 s is about 1.9 GB per stored replay. RGBA is about 8.3 MB per frame, so 10 s is about 5 GB. Several stored replays multiply that, which matches the 15 GB reports. This is arithmetic, not a measurement.
- **Instant on-stream combo replay right after a game:** feasible with Replay Source, but awkward:
  1. The app already detects a combo mid-game.
  2. Instead of, or as well as, `SaveReplayBuffer`, it would fire Replay Source's **Load replay** hotkey over obs-websocket (`TriggerHotkeyByName`). That snapshots the last N seconds into a stored replay, and **Maximum replays** keeps several.
  3. At game end, the app switches to a replay scene where the Replay Source plays the latest stored replay at 50–75% speed, with **End action Hide** and **Next scene** set to the game scene.

  The cost is several GB of RAM held throughout every game, and on a single PC also streaming that is a real risk.
- **Cheaper route with what's already there:** at game end, read `GetLastReplayBufferReplay` over obs-websocket (the request exists in obs-websocket 5; the OBS MCP server in this environment exposes it as `obs-get-last-replay-buffer-replay`). Then point a dedicated Media Source at that path with `SetInputSettings` and show it in a "combo replay" scene, using the Media Source's own speed setting for slow motion. Better still, use a **Source Record** replay buffer on the clean game capture, so the replay has no stale scoreboard. Both use encoded buffers.
- Replay Source's **Save replay** writes the in-memory replay to disk (lossless optional), but it would not fire the OBS replay-buffer-saved event either, so `auto_replays.py` wouldn't see it. This is unverified.

### Gaps
- The exact hotkey names obs-websocket would need for `TriggerHotkeyByName` (e.g. `ReplaySource.Load`) weren't retrieved. List them with `GetHotkeyList` on the live machine.
- No measured RAM figures for a 1080p60 capture-card source on OBS 33 were found; the numbers above are estimates.

## Dynamic Delay: live rewind, slow motion and fast forward

### Takeaway
Dynamic Delay is a filter that buffers a source and plays it behind live at hotkey-chosen speeds (slow forward, fast forward, slow or fast backward), easing back to live. It is a "rewind the last few seconds in slow motion, then catch up" tool. It is old (0.1.4, 2022), RAM-hungry, video-only in practice, and audio doesn't follow, so it suits a game capture whose commentary stays live.

### Cited Findings
- **Version and purpose:** 0.1.4, Nov 29, 2022 (first released 2020). Needs OBS 28+. It delays a live source, plays it at a set speed and speeds it back to live, for "rewinds, slow motion, and time skipping" — [Dynamic Delay forum page](https://obsproject.com/forum/resources/dynamic-delay.1035/)
- **Settings:** Duration (buffer length, which sets the furthest you can go behind live), Easing and Easing duration, and target speeds for Slow Forward, Fast Forward, Slow Backward and Fast Backward. The hotkeys sit on the source. A reviewer mentions a "skip end" control and paired forward and backward commands — [forum page](https://obsproject.com/forum/resources/dynamic-delay.1035/)
- **Audio and memory:** reviews say audio isn't delayed with the video, and that only the picture was delayed when the filter was on a scene. One reviewer saw about 8 GB at 10+ s, another 4.5 GB for 5 s. The author says usage depends on the source's resolution and frame rate. 0.1.3 frees memory when the filter is disabled — [forum page](https://obsproject.com/forum/resources/dynamic-delay.1035/)

### Inferences
- **For Melee:** put it on the game capture only, with a duration of about 8–10 s.
  - On a big moment, the producer hits Slow Backward to rewind, then Slow Forward to replay at about 0.5×, then Fast Forward until it reaches live again.
  - Commentary stays live, which is actually what a caster wants.
  - The game is "behind live" during the replay, so the scoreboard and port-detection overlays (driven by the live `.slp`) will be ahead of the picture until it catches up.
- Disabling the filter between uses frees its memory (0.1.3), so keep it off and enable it only when needed. That also avoids holding GBs of RAM for a whole stream.
- Compared with Replay Source: Dynamic Delay rewinds the live view itself, so nothing is snapshotted. Replay Source stores clips and plays them in a separate source. Neither writes a file by default.

### Gaps
- The exact hotkey list wasn't on the forum page. Read it from Settings → Hotkeys on the stream PC.
- No report of Dynamic Delay on OBS 32/33 specifically, and no update since 2022.

## Freeze Filter: freezing a frame on game end and animating it

### Takeaway
Freeze Filter freezes a source's current frame while the filter is active. The current version is 0.3.5 (Jul 2025), which added an sRGB colour fix, and 0.3.4 added a log option and a screenshot hotkey. With Exeldro's Move plugin (Move Value or Move Source filters) or obs-websocket, the freeze can be triggered on game end and the frozen frame zoomed or slid, for a "GAME!" freeze-frame moment.

### Cited Findings
- **Version and requirements:** "Filter to freeze a frame of a source". 0.3.5 fixes colour for sRGB sources (Jul 16, 2025). 0.3.4 added a log option and a screenshot hotkey. 0.3.3 added Mac ARM support and requires OBS 28+ — [Freeze Filter forum page](https://obsproject.com/forum/resources/freeze-filter.950/)
- A user asked for a hotkey to refresh the frozen frame by hand, which suggests none exists — [forum page](https://obsproject.com/forum/resources/freeze-filter.950/)
- The GitHub README only says "freeze a source using a filter" and gives build steps — [obs-freeze-filter GitHub](https://github.com/exeldro/obs-freeze-filter)

### Inferences
- **Trigger on game end:** the Node app already knows the moment of game end (`game-end`). It can call obs-websocket `SetSourceFilterEnabled` on a Freeze filter on the game capture, show a "GAME!" or stats graphic, and turn the filter off when the next game starts. If the scene uses Move, a Move Source or Move Value filter enabled in the same call can push the frozen frame into a zoom or a corner. The stats popup (`/o/set-stats`) could then sit beside a frozen final frame rather than live Dolphin/Slippi menus.
- A caveat specific to Melee: by the time Slippi writes the game end, the game has usually already shown "GAME!" and may be about to move to the results screen. The frozen frame is "the moment the app learned of it", not the killing blow. To freeze on the hit, the freeze would have to come from a buffer: Dynamic Delay or Replay Source.

### Gaps
- The full settings list could not be retrieved from either the forum page or the README: whether there is a duration or auto-unfreeze, mask or fade options, a refresh interval, and the freeze and unfreeze hotkey names. Check the filter's properties in OBS. I recall a duration and a refresh interval exist, but couldn't verify them, so treat them as unconfirmed.

## Source Clone, Source Copy and OBS's own duplicate or reference

### Takeaway
They solve different problems:

- **Source Clone** makes a new source that mirrors another source (or a scene or canvas) so the copy can have **different filters**: a different crop, mask, colour, or a reduced resolution.
- **Source Copy** is clipboard and file import/export of scenes, sources and filters as JSON, for backup and moving between collections. It never truly duplicates.
- **OBS's built-in Paste (Reference)** shows the *same* source again, filters included. **Paste (Duplicate)** creates an independent second source, which for a capture device means opening the device twice.

### Cited Findings
- **Source Clone:** clones a source so it can have "different filters than the original". Version 0.2.3 (Mar 13, 2026), minimum OBS 28.
  - 0.2.1 fixed cloning sources from an extra canvas. 0.2.2 fixed audio-wrapper crashes and a crash when changing the active clone.
  - The "No filter" checkbox is hidden when the source type doesn't support it.
  - A reviewer saved about 5% GPU with a quarter-resolution clone.
  - Caveats: clones may appear inactive after an OBS restart (fixed by touching a filter), washed-out HDR through a Game Capture clone, and crashes on scene-collection switching (0.1.5).

  — [Source Clone forum page](https://obsproject.com/forum/resources/source-clone.1632/)
- **Source Copy:** copies and pastes scenes, sources and filters to the clipboard or to JSON files, which is useful for backups and moving between profiles. Exeldro says it doesn't duplicate sources: pasting checks whether a source of that name exists first, so pasting within one collection acts like a reference. For a separate copy, he points to OBS's own copy functions or Source Clone. Version 0.3.0 is current; 0.2.5 added OBS 31 support and a scene filter option — [Source Copy forum and search summary](https://obsproject.com/forum/threads/source-copy.142574/); [Linux Mint listing](https://community.linuxmint.com/software/view/obs-source-copy)

### Inferences
- **Uses for this stream:**
  1. **One capture card, two looks.** The main game scene shows the Melee feed 4:3 with no filters. A Source Clone of the same feed carries a crop, rounded mask or blur for a "stats popup background" or break-scene tile. The capture card is opened only once, which avoids a second DirectShow open that a capture card often refuses.
  2. **A clean clone for Source Record.** If the main capture source carries colour or crop filters you don't want in the ISO, record a clone with "No filter".
  3. **Cam variants:** one physical webcam, cropped differently per scene.
- **Source Copy is a backup and portability tool.** Export the stream scenes (and their filters such as Freeze, Source Record and Audio Monitor) as JSON before an OBS upgrade, or carry them to a backup PC. It fits `docs/FRESH-INSTALL.md`: a JSON of the "Game", "Break" and "Highlights" scenes could be kept next to the repo. It contains stream keys only if a filter, such as Source Record's Stream group, stores one.
- Keep the audio of clones in mind: a clone of an audio-capable source can put the game audio in the mix twice. OBS 32 improved deduplication for nested scenes and canvases, but mute the clone's audio unless it's wanted.

### Gaps
- Source Clone's full property list (clone type: source, current scene, previous scene, main view or canvas; active clone; buffer frame) wasn't documented on the pages retrieved.
- OBS's own Paste (Reference) and Paste (Duplicate) behaviour is stated from general OBS knowledge. No page for it was fetched this session.

## Aitum Multistream, Aitum Vertical, Aitum Stream Suite, native canvases and obs-multi-rtmp: which to keep

### Takeaway
- **Aitum Multistream (free)** and **obs-multi-rtmp (free)** do the same job: extra RTMP outputs, each with its own or a shared encoder. Running both doubles the places a stream can be started from, so keep one. Aitum is the more actively packaged option, and it ties into Aitum Vertical.
- **Aitum Vertical (free, 1.6.7, fixed for OBS 33)** adds a second, vertical canvas with its own scenes, outputs and a "backtrack" clip buffer.
- **Aitum Stream Suite (1.2.5, OBS 31.1+)** merges Multistream and Vertical into one plugin. Its pricing is disputed between sources.
- I found no evidence that OBS 32/33 ships a user-facing vertical canvas that would replace Aitum Vertical.

### Cited Findings
- **Aitum Vertical:** a separate canvas for vertical content (TikTok, Shorts, Instagram Live), with horizontal and vertical scenes linkable.
  - 1.6.7 fixes the backtrack save hotkey for OBS 33. 1.6.5 added output stop codes and errors in vendor events, plus a blending method.
  - Minimum OBS 29. About 1.13M downloads.
  - A reviewer objected to an in-app promotional banner. Another saw about 246 kbps reaching Instagram despite a 6000 kbps setting.

  — [Aitum Vertical forum page](https://obsproject.com/forum/resources/aitum-vertical.1715/)
- **What Aitum's site says:** Vertical "adds a second canvas" and offers **backtrack** to capture ready-to-post clips "without a second computer". Multistream is described as a free plugin that sends OBS output to several destinations, and its settings control main and Vertical streams from one place — [Aitum Vertical page](https://aitum-tv.com/vertical/index.html); [Aitum home](https://aitum-tv.com/index.html); [Aitum guides](https://aitum-tv.com/guides/index.html)
- **Aitum Stream Suite:** "combining our multi and vertical OBS plugins into an all in one package". Version 1.2.5, first released Feb 5, 2026, minimum OBS 31.1.0, 64-bit only. 1.2.1 turned the main canvas into a dock and added scenes, sources and transitions docks. 1.2.5 fixed a CEF startup crash and scene loading — [Stream Suite forum page](https://obsproject.com/forum/resources/aitum-stream-suite.2368/)
- **Stream Suite pricing conflicts:** Aitum's site lists "All for $5.49 per month, 14 day free trial", while a Nov 2025 blog says Stream Suite is free — [Aitum](https://aitum.tv/); [Zoltan Toma blog](https://zoltantoma.com/posts/2025/2025-11-15-ten-hours-fighting-obs-multistream-setup/); summarized by search, not independently confirmed
- Exeldro cites **Aitum Stream Suite's backtrack** as a memory-efficient alternative to Replay Source — [Replay Source forum page](https://obsproject.com/forum/resources/replay-source.686/)
- **Vertical outputs need the Vertical plugin:** a guide says Multistream's "Vertical Outputs" apply only if Aitum Vertical is also installed — [Nearstream guide](https://www.nearstream.us/blog/how-to-use-aitum-multistream-obs-plugin); [Upstream guide](https://upstream.so/blog/how-to-multistream-on-obs-with-aitum/)
- **obs-multi-rtmp:**
  - Latest stable 0.7.4.5 (Oct 25), which added hotkeys to start or stop each target and all targets. Pre-release 0.8.0.0 allows editing targets while live, and its notes warn it contains a lot of AI-written code.
  - Builds target OBS 32.2.1, and the 32.1.2 build warns against use on 32.2. OBS 33 is not mentioned.
  - Don't mix the installer and zip layouts on Windows.

  — [obs-multi-rtmp releases](https://github.com/sorayuki/obs-multi-rtmp/releases)
- **OBS core canvas work in 32.x:** only audio deduplication across canvases, partial websocket canvas support, and canvas bug fixes, with no user-facing multi-canvas interface in the notes found — [OBS 32.0](https://obsproject.com/es/blog/obs-studio-32-0-release-notes); [OBS 32.1](https://obsproject.com/blog/obs-studio-32-1-release-notes); [OBS 32.2](https://obsproject.com/blog/obs-studio-32-2-release-notes)

### Inferences
- **Keep Aitum Multistream and remove obs-multi-rtmp**, or at least leave multi-rtmp with no targets.
  - Two multistream docks mean two places where Twitch or YouTube can be started twice, or forgotten.
  - multi-rtmp's newest build (0.8.0.0) is an AI-written pre-release, and its stable line names OBS 32.2.1, not 33.
  - Aitum's plugins received OBS 33 fixes in late Oct 2026.
  - If the Node app's OBS health checks stream status via `GetStreamStatus`, note that only the **main** output is reported. Extra outputs from either plugin aren't covered by the dock's Live light. The app could watch them through obs-websocket `GetOutputList` / `GetOutputStatus`. Aitum Vertical exposes vendor events with stop codes (1.6.5), and multi-rtmp offers no websocket support that I found.
- **Aitum Vertical for a Melee stream:** the game is 4:3, so a vertical canvas of the game window stacked over a cam (or the side-panel overlay) is natural for Shorts and TikTok.
  - **Backtrack** gives a vertical clip buffer the Node app could save when a combo is detected. That would need the hotkey (fixed for OBS 33 in 1.6.7) or an Aitum vendor request; the vendor request name wasn't retrieved.
  - It costs a second canvas render plus its own encoder when streaming or recording vertical.
  - **Value is moderate:** worth it only if someone will post clips.
  - **Stream Suite vs Multistream plus Vertical:** the forum doesn't say whether they can coexist. Don't install Stream Suite alongside the separate plugins without testing on a copy of the profile.
- Native OBS canvases don't supersede Aitum Vertical yet, as far as sources show. The groundwork (canvas APIs, websocket canvas support) suggests plugins like Aitum's now build on core canvases, but no core vertical interface was found.

### Gaps
- The Aitum Multistream forum page returned 404 at the guessed URL, so its current version number is unconfirmed.
- The Stream Suite free vs paid split is unresolved (conflicting sources).
- Whether Aitum Multistream can stream the **Vertical** canvas without Stream Suite on OBS 33 wasn't confirmed beyond the guides above.

## DistroAV (NDI): requirements and tournament uses

### Takeaway
DistroAV (formerly obs-ndi) needs OBS 31.1.1+ and the separately installed **NDI Runtime 6.3+**. It adds an NDI Source (receive), NDI Output (send the program), and an NDI Filter, the "dedicated output" that sends one source or scene. It's the plumbing for a second PC on the LAN, at commentary or a capture station, without capture cards.

### Cited Findings
- **Requirements:** OBS 31.1.1 or newer (x64, ARM64, Apple Silicon) and NDI Runtime 6.3 or newer.
- **Features:** NDI Source; NDI Output (program video and audio); NDI Filter, a dedicated output that sends a single source or scene.
- **Install on Windows:** `winget install DistroAV.DistroAV` (or `choco install distroav`).
- Migrating from OBS-NDI needs the migration guide.
- Not affiliated with OBS or Vizrt.

— [DistroAV GitHub](https://github.com/DistroAV/DistroAV)

### Inferences
- **Tournament uses on this setup:**
  1. **Send the clean game feed to a commentary PC or a second monitor.** An NDI Filter on the game capture sends it with no overlay. Casters can watch with lower latency than the stream (Twitch latency is several seconds) and in sync with their own audio.
  2. **A second Melee setup's capture PC** sends its game to the stream PC as an NDI Source, with no second capture card.
  3. **Send the stream PC's program to a TO or front-of-house display.**
  4. **Receive a remote caster's cam or audio** from a laptop.
- **NDI over venue Wi-Fi is a bad idea.** Use wired gigabit, given the repo's note that venue Wi-Fi is unreliable.
- **Interaction with the overlay app:** none. NDI carries OBS's composited frames, and the browser sources still render only on the stream PC.

### Gaps
- DistroAV's current version and any OBS 33-specific notes weren't on the README.
- Bandwidth modes (high, low, audio-only) weren't confirmed this session.

## Source Profiler: finding which source or filter costs GPU or CPU

### Takeaway
"Source Profiler" is Exeldro's frontend plugin that adds a Source Profiler window to the **Tools menu**. It is built on derrod's source-profiling interface over libobs's `source_profiler` API. That API reports, per source, average and maximum CPU tick and render times and (on Windows, not macOS) GPU render time over a 5-second window.

### Cited Findings
- **The plugin:** "add Source Profiler to tools menu", based on a source profiling interface by derrod, GPL-2.0. The README gives no version or column documentation — [obs-source-profiler GitHub](https://github.com/exeldro/obs-source-profiler)
- **The libobs source profiler API:**
  - It gives per-source performance with average and maximum times sampled over 5 s.
  - GPU timing is not supported on macOS and has limited accuracy, because GPU load and clocks vary. GPU profiling is a separate switch and may cost more.
  - `render_sum` adds up all render time for a source within a frame, so a source rendered twice shows double its per-render average.

  — [OBS docs: Source Profiler](https://docs.obsproject.com/reference-libobs-util-source-profiler)

### Inferences
- **How to read it on this stream:** sort by GPU render time and render sum during a live game with all overlays up. The likely heavy hitters are:
  - the **browser sources** (side panel, scoreboard with the embedded stats-popup iframe, bracket), especially while animating;
  - **blur filters** (the overlays use CSS blur, which is GPU cost inside CEF, not an OBS filter);
  - **Source Clone or Source Record** copies;
  - **Waveform**, while visible.

  A large `render_sum` relative to the per-render average means the source is drawn several times per frame. This happens with nested scenes, Paste (Reference) shown in several visible scenes, Studio Mode preview plus program, or projectors. That is a cue to remove duplicates or use a cheaper clone.
- Use it when the dock's OBS health shows "render lag" (`obs-health.js` already flags it). It answers *which* source caused it.

### Gaps
- The plugin's columns, version and OBS 33 compatibility weren't documented in the pages retrieved. Open it in Tools to confirm.

## Audio Monitor and Waveform: what they're for

### Takeaway
**Audio Monitor (Exeldro)** is a filter or dock that sends a source's audio to any audio device, with per-device levels. It is the way to give commentators a separate headphone mix (game plus each other, minus themselves, for example) without touching OBS's single global monitoring device. **Waveform (phandasm, not Exeldro)** is a visual audio spectrum or meter *source*: cosmetic for the overlay, or a quick visual check.

### Cited Findings
- **Audio Monitor:** sends an OBS source's audio to an audio device through the Audio Monitor filter. Its stated uses include monitoring a source on several devices and setting monitor levels per source and per device. Several filters per source, each to a different device, work, and the dock can send output tracks to several devices.
  - An older developer reply said monitor volume can't be shown in the meters yet (it was on the to-do list).
  - Users report meters that stop updating after fader changes, and crashes with some OBS versions and control apps.

  — [Audio Monitor forum page](https://obsproject.com/forum/resources/audio-monitor.1186); [Audio Monitor thread](https://obsproject.com/forum/threads/audio-monitor.137580/post-508839)
- **Waveform:** "a (cosmetic) frequency spectrum graph and other metrics of an audio source", including peak and RMS meters. It is by phandasm. v1.9.1 targets OBS 32.1.2, and its changelog adds a "Range" (tricolor dB) render mode. It stops rendering while its scene is inactive, by design — [Waveform forum](https://obsproject.com/forum/resources/waveform.1423/); [Waveform GitHub](https://www.github.com/phandasm/waveform); [changelog](https://www.github.com/phandasm/waveform/blob/master/changelog.md)
- OBS 33 adds hotkeys for controlling monitoring on individual sources (native) — [Elgato: OBS 33.0](https://www.elgato.com/cn/en/explorer/news/streaming/obs-studio-33-0-update-whats-new/)

### Inferences
- **Commentator mix with Audio Monitor:** add an Audio Monitor filter to:
  - the **game audio** input (the Elgato or capture input that `obsGameAudio` names) → the casters' headphone interface, at a lower level;
  - each **caster mic** → the same device, if they want to hear each other;
  - optionally the **stream's** desktop audio.

  The broadcast mix and OBS's own monitoring device stay untouched. This is a "foldback" mix on the stream PC with no hardware mixer. Each filter has its own level, so casters get game audio quieter than in the stream.
- **Latency:** Audio Monitor plays the live source and is not delayed with the stream. That suits casters. If **Dynamic Delay** is on the game video, though, the casters hear game audio ahead of the picture during a rewind.
- **Interaction with the app's OBS health:** `obs-health.js` reads `InputVolumeMeters`, and the meters are levels before the mute. Audio Monitor filters don't change the broadcast mix, so they don't affect the "game audio silent" or "muted" checks.
- **Waveform on a Melee stream:** a small audio-reactive bar on the break or highlights scene, or a quick "is the game audio actually arriving" visual for the operator. It isn't needed for health, since the app already reads meters. It costs GPU only while visible.

### Gaps
- Audio Monitor's current version and OBS 33 status weren't retrieved.
- Whether its meters now show monitor volume is unconfirmed (the reply is dated).

## Not-installed plugins: Dir Watch Media and Media Playlist Source, and what is worth adding

### Takeaway
- **Source Record: real value.** It gives an overlay-free ISO of the game, and an overlay-free combo buffer saveable from the Node app with `replay_buffer_save`.
- **Replay Source: situational.** It is the only way to get an instant, slowed, file-less replay on air, but it costs gigabytes of RAM.
- **Aitum Vertical: only if vertical clips will be posted.**
- **Dir Watch Media: small value.** It is a no-code way to show "the newest clip", but the Python playlist already does more.
- **Media Playlist Source: an alternative to the VLC playlist** built on Media Source, but its shuffle and loop are reported unreliable.

### Cited Findings
- **Directory watch media:** a filter for a media source that loads the oldest or newest file in a directory. Version 0.7.0. Users needed the "Created Newest" or "Modified Newest" sort to get the newest file — [Directory watch media forum](https://obsproject.com/forum/resources/directory-watch-media.801/); [thread](https://obsproject.com/forum/threads/directory-watch-media.105921/post-564038)
- **Media Playlist Source:** "an alternative to VLC Video Source" that uses Media Source internally, minimum OBS 30. 0.0.4 fixed a shuffle crash on an empty list. Users report shuffle breaking (looping the same video) and loop-off with shuffle-on being unreliable — [GitHub](https://github.com/CodeYan01/media-playlist-source); [forum](https://obsproject.com/forum/resources/media-playlist-source.1765); [thread](https://obsproject.com/forum/threads/media-playlist-source.168774/post-692870)

### Inferences
- **Ranking for this stream:**
  1. **Source Record:** install. Use it for the ISO of the game capture, and optionally a clean per-source replay buffer that the Node app saves alongside the program buffer. The clean clip's file must reach the playlist some other way than the replay-saved event.
  2. **Replay Source:** try only if the producer wants on-air slow-motion replays between games and the PC has RAM to spare (32 GB+). Keep Duration short (8–10 s) and Maximum replays low. Otherwise, use the Media Source + `GetLastReplayBufferReplay` route described above.
  3. **Aitum Vertical** (or Stream Suite): only with a clips or TikTok plan. Its backtrack is the memory-efficient vertical clip buffer.
  4. **Dir Watch Media:** a fallback for clips saved outside the replay-buffer-saved event, such as Source Record or Replay Source saves. Point a Media Source at the clip folder with "Created Newest", so the newest clean clip shows without the Python script.
  5. **Media Playlist Source:** skip. `auto_replays.py` already handles ffmpeg and VLC sources, and this plugin's shuffle is reported flaky.
- **Using the installed ones fully:**
  - **Dynamic Delay:** on the game capture only, normally disabled, and enabled for a manual rewind.
  - **Freeze Filter:** toggled by the app at `game-end` over websocket.
  - **Source Clone:** one capture-card open, many looks.
  - **Source Copy:** export scene JSON as part of the fresh-install kit.
  - **Source Profiler:** run whenever render lag is flagged.
  - **Audio Monitor:** a caster headphone mix.
  - **DistroAV:** a clean feed to commentary or second PCs.
  - **Aitum Multistream:** keep. Retire obs-multi-rtmp.

### Gaps
- None of these choices were tested on the user's hardware. RAM, GPU and NVENC headroom on the stream PC are unknown.
