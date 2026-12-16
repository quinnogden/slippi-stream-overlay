# OBS plugin popularity, the FGC/Melee broadcast landscape, and OBS 31–33 platform changes (as of Nov 2026)

## 1. Top ~25 OBS plugins by popularity (2025–2026)

### Takeaway
The OBS forum's all-time download ranking (read 2026-11-20) is led by DistroAV (NDI, ~4.0M), Multiple RTMP outputs (~3.0M), Move (~2.7M), Background Removal (~1.7M) and Advanced Scene Switcher (~1.2M). The user already has most of the top 40. The most-downloaded plugins **not** installed are Aitum Vertical, win-capture-audio, Input Overlay, Source Record, Ashmanix Countdown Timer, Replay Source, Source Dock, Teleport, Media Controls, Source Switcher, PTZ Controls and Tuna. 2025–2026 "best plugins" listicles repeat the same core set: Advanced Scene Switcher, Move, StreamFX, Aitum Vertical/Multistream, Shaderfilter, Background Removal, Source Record, Audio Monitor, Tuna and VST.

### Cited Findings
All-time downloads, OBS forum resources sorted by download count, page 1 — [OBS forum, order=download_count](https://obsproject.com/forum/plugins/?order=download_count):

| # | Plugin | Downloads | Rating (n) | Last update | Installed? |
|---|---|---|---|---|---|
| 1 | DistroAV (NDI) 6.2.2 | 4,013,626 | 3.97 (65) | Oct 14, 2026 | yes |
| 2 | Multiple RTMP outputs (obs-multi-rtmp) | 3,013,477 | 4.07 (84) | listed version "2020-05-17" | yes |
| 3 | Move 3.2.2 | 2,668,988 | 4.65 (153) | Nov 2026 | yes |
| 4 | Background Removal v1.4.1 | 1,692,046 | 3.50 (44) | Aug 9, 2026 | yes |
| 5 | Advanced Scene Switcher 1.37.2 | 1,230,069 | 4.66 (108) | Nov 1, 2026 | yes |
| 6 | Bongobs Cat | 1,136,484 | 4.29 (14) | Jun 10, 2020 | no (novelty) |
| 7 | Aitum Vertical 1.6.7 | 1,129,432 | 4.20 (15) | Oct 27, 2026 | **no** |
| 8 | win-capture-audio v2.2.3-beta | 1,052,085 | 4.53 (57) | Jul 29, 2022 | **no** (superseded natively, see §3) |
| 9 | Input Overlay v5.0.5 | 1,051,953 | 4.17 (75) | May 7, 2024 | **no** |
| 10 | Source Record 0.5.0 | 940,619 | 3.62 (144) | Nov 7, 2026 | **no** |
| 11 | Audio Monitor 0.10.1 | 911,643 | 4.17 (89) | Apr 26, 2026 | yes |
| 12 | Composite Blur 1.6.1 | 695,711 | 4.52 (29) | Oct 24, 2026 | yes |
| 13 | DroidCam OBS 2.5.0 | 682,359 | 4.37 (19) | Jul 14, 2026 | yes |
| 14 | Advanced Masks 1.6.1 | 598,617 | 4.77 (26) | Oct 24, 2026 | yes |
| 15 | Source Clone 0.2.3 | 549,951 | 4.66 (41) | Mar 13, 2026 | yes |
| 16 | Aitum Multistream 1.0.8 | 477,206 | 2.92 (12) | May 18, 2026 | yes |
| 17 | spectralizer v1.3.4 | 454,695 | 4.19 (53) | Jan 28, 2021 | no |
| 18 | Downstream Keyer 0.4.5 | 454,510 | 4.80 (46) | Oct 28, 2026 | yes |
| 19 | Stroke Glow Shadow 1.6.1 | 431,216 | 5.00 (20) | Oct 28, 2026 | yes |
| 20 | Tuna v1.9.11 | 415,787 | 4.25 (67) | Sep 12, 2025 | **no** |

Page 2 of 17 — [OBS forum, page 2](https://obsproject.com/forum/plugins/?order=download_count&page=2):

| # | Plugin | Downloads | Rating (n) | Last update | Installed? |
|---|---|---|---|---|---|
| 21 | 3D Effect 0.1.5 | 392,640 | 4.83 (24) | Nov 2026 | yes |
| 22 | Ashmanix Countdown Timer 2.2.0 | 374,395 | 4.65 (26) | May 10, 2026 | **no** |
| 23 | Transition Table 0.3.1 | 346,364 | 4.71 (48) | Dec 16, 2025 | yes |
| 24 | Replay Source 1.8.2 | 343,717 | 4.09 (55) | Nov 2, 2026 | **no** |
| 25 | obs-shaderfilter 2.6.1 | 343,203 | 5.00 (40) | Oct 24, 2026 | yes |
| 26 | Freeze Filter 0.3.5 | 284,008 | 4.65 (26) | Jul 16, 2025 | yes |
| 27 | Waveform 1.9.1 | 280,533 | 4.76 (37) | Jul 14, 2026 | yes |
| 28 | Source Dock 0.5.1 | 269,223 | 4.50 (48) | Mar 7, 2026 | **no** |
| 29 | Teleport 0.8.0 | 267,843 | 4.71 (28) | Sep 21, 2026 | **no** |
| 30 | Source Copy 0.4.0 | 263,106 | 4.76 (46) | Nov 2026 | yes |
| 31 | OBS Virtualcam 2.1.2 | 260,021 | 4.00 (3) | Jul 18, 2024 | no (native since OBS 26) |
| 32 | Media Controls 0.5.0 | 238,357 | 4.59 (27) | Sep 23, 2025 | **no** |
| 33 | Gradient Source 0.3.2 | 237,182 | 5.00 (13) | Jun 22, 2023 | yes |
| 34 | Source Switcher 0.4.4 | 234,586 | 4.08 (25) | May 28, 2026 | **no** |
| 35 | PTZ Controls 0.19.2 | 226,351 | 4.21 (33) | Oct 24, 2026 | no |
| 36 | Virtual Cam Filter [Discontinued] | 206,482 | 4.21 (14) | Mar 10, 2022 | no |
| 37 | Face Tracker 0.9.1 | 192,098 | 4.33 (15) | Oct 28, 2025 | no |
| 38 | Image Reaction 1.4.1 | 184,856 | 4.80 (10) | Nov 2026 | no |
| 39 | FreeFX (StreamFX fork) 0.12.0b299 | 173,647 | 3.86 (14) | Jul 27, 2023 | no |
| 40 | Dynamic Delay 0.1.4 | 170,446 | 4.41 (17) | Nov 29, 2022 | yes |

One-line descriptions and price for the plugins not already installed (all free/open source on the OBS forum unless noted):
- Aitum Vertical: produce a vertical (9:16) output alongside the main canvas in one OBS session. Free. — [Search summary of eklipse / getvpe lists](https://getvpe.com/resources/blog/best-obs-plugins)
- Input Overlay: adds a source type that draws keyboard, mouse or gamepad input. You pick an overlay image plus a config file, then the gamepad. Free. — [OBS forum thread](https://obsproject.com/forum/threads/input-overlay.72759/post-699808)
- Source Record: records an individual source or scene to its own file (ISO recording). Free. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count); [nearstream list](https://www.nearstream.us/blog/best-obs-plugins)
- Replay Source: an instant-replay source that holds the last N seconds of a source. Free. — [OBS forum page 2](https://obsproject.com/forum/plugins/?order=download_count&page=2)
- Tuna: "now playing" song info for music players. Free. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count)
- LocalVocal: transcribes and translates speech locally in real time as an audio filter, with output to a text source or .txt/.srt files. 100 languages, v0.5.3, minimum OBS 30.2.0, Windows/macOS/Linux. Free. — [OBS forum resource](https://obsproject.com/forum/resources/localvocal-local-live-captions-translation-on-the-go.1769)
- Recurring picks on 2025–2026 "best plugins" lists: Advanced Scene Switcher (often ranked #1 for automation), StreamFX, obs-websocket (built in since OBS 28), Move, Aitum Vertical/Multistream, obs-shaderfilter, Background Removal, Source Record, Audio Monitor, Tuna, VST (TDR Nova often recommended). — [getvpe "Best OBS Plugins 2026"](https://getvpe.com/resources/blog/best-obs-plugins); [onestream 2026](https://onestream.live/blog/best-obs-plugins-every-streamer-should-use/); [eklipse 2025](https://blog.eklipse.gg/tools/obs-plugin.html); [nearstream 2025](https://www.nearstream.us/blog/best-obs-plugins)
- The most recent of these lists advises installing only plugins that are still updated for your OBS version. — [getvpe](https://getvpe.com/resources/blog/best-obs-plugins)

### Inferences
- The user's installed set already covers about 26 of the top 40 by downloads. Their list closely matches the Exeldro, FiniteSingularity and Aitum plugin "suites" that StreamUP bundles (Move, Composite Blur, Advanced Masks, Stroke Glow Shadow, Source Clone, Downstream Keyer, Transition Table, 3D Effect and others).
- Plugins with no update in years are risky on OBS 32+, because OBS 32 refuses plugins built for a newer OBS and dropped the Qt 5 workarounds, and OBS 33 moves plugin locations. That covers obs-multi-rtmp (listed version "2020-05-17", though its GitHub may be newer), win-capture-audio (2022), Dynamic Delay (Nov 2022), Gradient Source (2023), Input Overlay (May 2024), spectralizer (2021) and FreeFX (2023).
- StreamFX appears in listicles but not as an active forum download. Its fork FreeFX was last updated in 2023, so listicles recommending StreamFX are stale.

### Gaps
- GitHub star counts were not collected; the ranking uses forum all-time downloads only, which favours old plugins (e.g. Bongobs Cat, obs-multi-rtmp) over recent momentum.
- No EposVox, Nutty or Gaming Careers 2025–2026 lists were fetched. The listicles found are mostly SEO blogs.
- The "last update" dates for Move, 3D Effect and Source Copy appeared as relative dates on the page ("Saturday", "Sunday"), meaning November 2026.

## 2. What FGC / Melee tournament broadcasts use in and around OBS

### Takeaway
Grassroots FGC and Melee production centres on browser-source overlay tools outside OBS, not OBS plugins. TournamentStreamHelper (start.gg/Challonge-driven, now a React + FastAPI rewrite) is the main one, alongside Readek's Melee Stream Tool and its Slippi-driven fork Melee Ghost Streamer, plus newer tools (boofstream, stream.fgc, BracketFlow, TEC Match Recorder). For input display, the Melee-specific standard is **m-overlay** (bkacjios). It reads Dolphin's memory and is a separate app captured into OBS, not an OBS plugin. Inside OBS, the common pieces are game capture, NDI (DistroAV) for multi-PC, application audio capture for commentary, and obs-websocket for automation. I found no Melee- or Slippi-specific *OBS plugin*.

### Cited Findings
- TournamentStreamHelper: a scoreboard helper for fighting-game events that pulls set, player and bracket data from start.gg and Challonge and outputs it for OBS overlays. The current version rewrites the older Qt app in React + FastAPI and is a work in progress. — [TSH GitHub](https://github.com/TournamentStreamHelper/TournamentStreamHelper); [TSH wiki](https://git.naxdy.org/NaxdyOrg/TournamentStreamHelper/wiki); [StreamHelperAssets](https://joaorb64.github.io/StreamHelperAssets/)
- Melee Stream Tool (Readek): a Melee overlay and control panel. You add Game Scoreboard.html as a browser source. — [Readek/Melee-Stream-Tool](https://github.com/Readek/Melee-Stream-Tool)
- Melee Ghost Streamer: a fork that sets characters, skins and ports automatically from the Slippi file; its scoreboard was updated for OBS v28. — [Sheepolution/Melee-Ghost-Streamer](https://github.com/Sheepolution/Melee-Ghost-Streamer)
- boofstream: connects to a Slippi console relay and controls OBS scenes over obs-websocket. — [boofstream OBS integration docs](https://www.mintlify.com/viboof/boofstream/guides/obs-integration)
- Other FGC tools: stream.fgc is a local Go/Wails controller that feeds browser-source overlays; BracketFlow is a hosted, start.gg-synced bracket and overlay service; TEC Match Recorder is a one-button OBS VOD station that picks the set from start.gg and detects characters from HUD portraits. — [byuwur/stream.fgc](https://github.com/byuwur/stream.fgc); [BracketFlow](https://bracketflow.fr/); [tec-match-recorder](https://github.com/Jaggers-Git/tec-match-recorder)
- Slippi stats screens: slippi-stats-display builds a BTS-like stats screen from Melee Stream Tool and slippi-set-stats. — [Jshauk/slippi-stats-display](https://github.com/Jshauk/slippi-stats-display)
- Project Clippi turns .slp files into video by driving OBS over obs-websocket with a Dolphin window capture; the guide dates from the OBS 27 era. — [vinceau, Medium](https://vinceau.medium.com/how-to-turn-slp-files-into-video-using-obs-and-project-clippi-23fe0598de29)
- **Input display:** m-overlay is a GameCube controller input display for Dolphin that supports Slippi and reads inputs from game memory. Its window transparency is Windows-only; otherwise you chroma-key it in OBS. — [bkacjios/m-overlay](https://github.com/bkacjios/m-overlay); [speedrun.com input capture guide](https://www.speedrun.com/shadowreloaded/guides/cx3w5)
- The Intercollegiate Slippi guide points to m-overlay (v1.6.5) for input display, and Melee.tv recommends it for OBS input display. — [Intercollegiate Slippi guides](https://sites.google.com/view/intercollegiate-slippi/guidesresources); [Melee.tv](https://melee.tv/)
- Input Overlay (univrsal) is a generic OBS gamepad source. A forum user reported a gamepad-hook problem affecting GameCube and other presets. This is anecdotal and no fix was confirmed. — [Input Overlay forum thread](https://obsproject.com/forum/threads/input-overlay.72759/post-699808)
- Dolphin has a built-in input display (Movie → Show Input Display). — [speedrun.com guide](https://www.speedrun.com/shadowreloaded/guides/cx3w5)
- The NEST stream-setup guide recommends windowed games with game capture, an application audio capture plugin, and a Discord audio source for commentary. — [NEST stream setup](https://enpicie.github.io/nest/stream-setup)
- NDI's documentation describes using OBS as a commentary system with plugins such as OBS Mute Filter and OBS-ASIO; it is aimed at sports production. — [NDI docs: Using OBS Studio as a commentary system](https://docs.ndi.video/all/using-ndi/using-ndi-with-software/using-obs-studio-as-a-commentary-system)
- DistroAV (NDI) is the most-downloaded OBS plugin overall (4.0M), and is the usual multi-PC transport. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count)
- Background on capture: Melee can be streamed from PC (Dolphin), Wii or GameCube; legacy-console capture is the hard part. — [Dignitas, "The Struggle of Streaming Melee"](https://dignitas.gg/articles/the-struggle-of-streaming-melee-video-capture-for-legacy-games); [Smashboards capture-quality guide](https://smashboards.com/guides/maximizing-capture-quality-of-melee.521/)

### Inferences
- The FGC's investment goes into external overlay apps, which the user's Node app already replaces (scoreboard, bracket, stats). The OBS-side plugins that typically matter are transport (NDI), audio (commentary capture, filtering, monitoring) and capture or replay tooling.
- m-overlay is the de facto Melee input display, so a Melee stream that wants inputs would use it rather than Input Overlay. Slippi spectate in Dolphin captures the game feed and m-overlay reads Dolphin memory, which suits a single stream PC running Slippi spectate.

### Gaps
- No production write-ups from VGBootCamp, Beyond the Summit, The Big House or Smash Summit were found, so I can't say which OBS plugins major Melee productions run. Several of these use hardware switchers or vMix rather than OBS; that is unverified.
- No current r/SSBM or r/smashbros setup thread was found. Search results were mostly 2018–2022 material.
- StreamControl and Scoreboard Assistant usage in 2025–2026 was not confirmed.
- I found no evidence of FGC use of LocalVocal, Tuna, Scale to Sound or VST chains.

## 3. OBS 31 / 32 / 33 platform changes that affect plugins

### Takeaway
- **OBS 31.0** updated the browser source to CEF/Chromium 127 and added NVIDIA Blur and Background Blur filters.
- **OBS 31.1** added canvases for multitrack video, the base Aitum Vertical 1.6 builds on.
- **OBS 32.0** (Sept 2025) added a **basic native Plugin Manager**, refuses plugins built for a newer OBS, and removed the Qt 5 plugin workarounds.
- **OBS 32.1** (Mar 2026) gave obs-websocket partial Canvas support.
- **OBS 33.0** (Oct 23/24, 2026) reworked plugin loading:
  - First-party plugins moved to a `core` folder, and third-party plugins have one new location.
  - Old locations still load but are marked "Legacy" until OBS 34.0 (about Aug 2027).
  - The browser source jumped from CEF 127 to **150**.
  - Safe Mode no longer starts the WebSocket server.
  - Qt 6.4–6.9 support was dropped.
- **OBS 33.0.1** (Oct 29, 2026) fixed the Plugin Manager not prompting to save.

### Cited Findings
**OBS 31.0**
- "Updated the browser source/docks CEF (Chromium) to version 127 (6533) on all platforms." — [OBS 31.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/31.0.0)
- "Added NVIDIA Blur Filter and Background Blur" and "Split NVIDIA Audio Effects from Noise Suppression". NVIDIA users may need driver 551.76+ on Windows. — [OBS 31.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/31.0.0)
- 31.0 removed FTL, legacy YouTube chat and Kepler NVENC, and blocked the TikTok Virtual Camera. — [OBS 31.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/31.0.0)

**OBS 31.1 (canvases)**
- 31.1 added support for additional canvases for Multitrack Video output. Aitum Vertical 1.6.0 requires OBS 31.1+, and a later release reportedly converts existing vertical scenes to OBS's native canvas system. These are community and forum sources. — [OBS forum: canvas API over websocket](https://obsproject.com/forum/threads/plugin-development-canvas-api-over-obs-websocket-vendor-requests-and-iso-recording-plans.196332/); [Aitum Vertical thread](https://obsproject.com/forum/threads/aitum-vertical.166504/page-10); [31.1.0-beta2 tag mirror](https://gitlab.dsi.universite-paris-saclay.fr/khuon-viet.pham/obs-studio/-/tags/31.1.0-beta2)
- A forum poster reports that obs-websocket exposes a canvas list and canvas events but cannot create, modify or record a canvas. The OBS Stream Deck integration reportedly did not handle extra canvases, and Aitum updated its own Stream Suite and Nexus to cover that. — [OBS forum canvas thread](https://obsproject.com/forum/threads/plugin-development-canvas-api-over-obs-websocket-vendor-requests-and-iso-recording-plans.196332/); [Aitum Vertical w/ Stream Deck](https://obsproject.com/forum/threads/aitum-vertical-w-stream-deck.196118/post-708194)

**OBS 32.0 (native Plugin Manager)**
- "Added a basic plugin manager." "OBS Studio will no longer load plugins built for a newer release of OBS to prevent future compatibility issues." "Removed workarounds to prevent loading Qt 5 based plugins." — [OBS 32.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/32.0.0)
- 32.0 also added Voice Activity Detection to NVIDIA RTX Audio Effects and a chair-removal option to NVIDIA RTX Background Removal, and improved audio deduplication across nested scenes, groups and multiple canvases. — [OBS 32.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/32.0.0)
- The manager lets users add and remove plugins in the app, and the OBS team called the UI "very basic", with expansion planned. Credited to FiniteSingularity, PatTheMav and Warchamp7. — [linuxiac 32.0](https://linuxiac.com/obs-studio-32-0-released-with-plugin-manager-metal-renderer/); [9to5Linux](https://9to5linux.com/obs-studio-32-0-pipewire-video-capture-improvements-basic-plugin-manager); [VideoCardz](https://videocardz.com/newz/obs-studio-32-0-released-with-new-plugin-manager-and-rtx-updates)
- Release date: an aggregator gives September 22, 2025, and SteamDB lists the 32.0 update as 24 September 2025. — [obs-versions.com (third-party aggregator)](https://obs-versions.com/blog/obs-32-release-notes-2026); [SteamDB](https://steamdb.info/patchnotes/20085033/)
- 32.x browser sources stayed on CEF 127. 32.1.0 (March 11, 2026) added "partial Canvas support in obs-websocket". This comes from an aggregator, not primary notes. — [obs-versions.com](https://obs-versions.com/blog/obs-32-release-notes-2026); [OBS 32.1 release notes](https://obsproject.com/blog/obs-studio-32-1-release-notes)
- One forum user reports a noise-reduction VST2 crashing on OBS 32.0.4 on Windows. This is a single user report, not an official change. — [OBS forum: vst2 crashing on 32.0.4](https://obsproject.com/forum/threads/vst2-x-crashing-on-version-32-0-4.193534/)

**OBS 33.0 / 33.0.1**
- Plugin loading overhaul (#13594): "First-party plugins are now in a new folder named core." Third-party plugins get an updated location and folder structure. "Existing third-party plugins will continue to load from the legacy locations until OBS Studio 34.0." — [OBS 33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)
- Legacy-location plugins "will still work but will be flagged with a **Legacy** indicator in the plugin manager." They are supported "until at least OBS Studio 34.0, which would be scheduled to release around August 2027." Only official plugins load from `core`. OBS tries the new location first, and if a plugin loads from there it skips a copy of the same plugin in a legacy location. Users need do nothing yet. — [OBS KB: Legacy Plugin Locations](https://obsproject.com/kb/legacy-plugin-locations)
- **Windows paths** — [OBS KB: Legacy Plugin Developer Info](https://obsproject.com/kb/legacy-plugin-developer-info):
  - Legacy (Program Files): `C:\Program Files\obs-studio\obs-plugins\64bit\example-plugin.dll` and `C:\Program Files\obs-studio\data\obs-plugins\example-plugin\*`. Per the KB, these "will not be loaded in OBS Studio 34.0 onwards."
  - Legacy (ProgramData, old structure): `C:\ProgramData\obs-studio\plugins\example-plugin\bin\64bit\example-plugin.dll` plus `...\example-plugin\data\*`
  - New (the only supported structure going forward): `C:\ProgramData\obs-studio\plugins\example-plugin\example-plugin.dll` plus `C:\ProgramData\obs-studio\plugins\example-plugin\data\*`. The `bin\64bit` level is gone.
  - Portable: `<portable>\obs-studio\plugins\example-plugin\example-plugin.dll`. Plugins in an `obs-plugins` folder still load but are flagged legacy.
- CEF updated "from 127/6533 to 150/7871" (#13900), covering July 2024 to September 2026 Chromium. The change is described as backend-only, and users are asked to report browser-source problems. — [OBS 33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0); [linuxiac 33.0](https://linuxiac.com/obs-studio-33-0-released-with-updated-browser-engine-plugin-changes/)
- Safe Mode no longer starts the WebSocket server (#13984), and third-party plugins are not loaded at all in Safe Mode. — [OBS 33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)
- API and build changes:
  - Removed support for Qt 6.4–6.9 (#13969) and for FFmpeg 6.x/7.x.
  - Updated libnsgif to 1.0.0, a breaking change for plugins using `gs_image_file`.
  - Deprecated the audio source `monitoring_type` APIs in favour of a `monitoring_enabled` boolean (#13599).
  - Deprecated the hidden source API.
  - Added `obs_canvas_video_active()`; core signals are emitted only for public canvases (#13574).
  - Added support for the newest NVIDIA Broadcast SDKs (Audio and Video Effects).

  — [OBS 33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)
- 33.0 release date: linuxiac's article is dated October 24, 2026, while other reports say October 23. — [linuxiac 33.0](https://linuxiac.com/obs-studio-33-0-released-with-updated-browser-engine-plugin-changes/); [alternativeto](https://alternativeto.net/news/2026/10/obs-studio-33-0-arrives-with-a-two-year-browser-engine-jump-and-a-plugin-loading-rework/)
- 33.0.1 hotfix (Oct 29, 2026) fixed plugins failing to load on Flatpak and the Plugin Manager not prompting to save after a change. — [OBS 33.0.1 notes](https://obsproject.com/osx_update/notes_stable.html); [obs-versions 33.0.1](https://obs-versions.com/blog/obs-studio-33-release)
- obs-websocket has shipped with OBS as a built-in plugin since 28.0. — [OBS blog: obs-websocket joins forces](https://obsproject.com/blog/obs-studio-and-obs-websocket-join-forces); [obs-versions.com](https://obs-versions.com/blog/obs-32-release-notes-2026)

**Superseded by native features**
- NVIDIA effects: native NVIDIA filters (noise suppression/audio effects, background removal, blur) have grown through 31–33. This overlaps the third-party Background Removal plugin for NVIDIA RTX users. — [31.0.0](https://github.com/obsproject/obs-studio/releases/tag/31.0.0); [32.0.0](https://github.com/obsproject/obs-studio/releases/tag/32.0.0); [33.0.0](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)
- Virtual camera: the "OBS Virtualcam" plugin (forum #31, last updated 2024) is listed alongside OBS's built-in virtual camera. See the [ranking page](https://obsproject.com/forum/plugins/?order=download_count&page=2); OBS has had a built-in virtual camera since 26.0 (not re-verified here).
- Vertical and extra canvases: Aitum Vertical now builds on OBS's native canvases rather than its own private canvas. — [Aitum Vertical thread](https://obsproject.com/forum/threads/aitum-vertical.166504/page-10)

### Inferences
- **For the user (OBS 33.0.1, Windows), answering "are plugins in `C:\Program Files\obs-studio\obs-plugins\64bit` still loaded?":** Yes, for now. They load but show as **Legacy** in the Plugin Manager, and the KB says Program Files plugins won't load from OBS 34.0 (about Aug 2027). The old ProgramData `bin\64bit` layout is also legacy. The target is `C:\ProgramData\obs-studio\plugins\<name>\<name>.dll` with `data\` beside it.
  - Recommended action before about mid-2027: open Tools → Plugin Manager, note every Legacy entry, and update each plugin to a release that installs to the new layout, or ask its author.
  - Plugins abandoned upstream are the most likely to need manual relocation or replacement: obs-multi-rtmp's forum build, Dynamic Delay, Gradient Source and Freeze Filter.
- **Important for this repo:** CLAUDE.md says to build overlays for Chromium 103 (OBS 30). OBS 31 and 32 ship CEF 127, and OBS 33 ships CEF 150, so the OBS 33.0.1 stream PC renders the browser sources with Chromium 150. Keeping to 103 is a deliberate fallback policy and remains harmless. However, the CEF 127→150 jump is the most likely source of browser-source regressions after upgrading to OBS 33, such as autoplay, GPU or compositing, and font rendering differences. The 33.0 notes explicitly ask for reports.
- **Safe Mode no longer starts obs-websocket (33.0):** if OBS ever relaunches in Safe Mode after a crash, the app's replay-buffer saves, OBS-health lights and source refresh will all lose their connection. The dock should show this as "OBS unreachable", which the user's obs-health already flags.
- The OBS 33 deprecation of the audio `monitoring_type` APIs may affect plugins like Audio Monitor in a future release. OBS 33 marks them deprecated rather than removing them.

### Gaps
- The exact obs-websocket version bundled with OBS 32 and 33 was not found in the fetched notes.
- I found no primary-source statement about VST 2/3 support changes in 32 or 33; only one forum crash report.
- I could not confirm whether the 33.0 Plugin Manager can install plugins from a catalog, or only enable, disable and remove them. The 32.0 notes describe it as "basic".
- I could not determine which of the user's installed plugins already install to the new 33 layout.

## 4. Plugins NOT installed that could help this Melee stream

### Takeaway
The user's Node app already covers what FGC overlay tools do, and they have NDI, Move, ASS, DSK, Audio Monitor and Source Clone. Few candidates add anything. The highest-value additions are:
- **Source Record**: ISO recordings of the clean game feed or the cam, for VODs and highlight editing.
- **m-overlay**, if input display is wanted. It is an external app, not an OBS plugin; Input Overlay is not recommended for GameCube.
- **A VST chain for caster mics** (ReaPlugs or Airwindows through OBS's built-in VST 2 host), or the native NVIDIA audio effects.
- Optionally **Replay Source**, an in-OBS instant replay that complements the app's replay-buffer clipper.

Most other candidates duplicate the app, OBS-native features or plugins already installed.

### Cited Findings
- Source Record: about 941K downloads, rating 3.62 (144), updated Nov 7, 2026, so it is actively maintained for OBS 33. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count)
- Replay Source 1.8.2: about 344K downloads, updated Nov 2, 2026. — [OBS forum page 2](https://obsproject.com/forum/plugins/?order=download_count&page=2)
- Input Overlay was last updated May 7, 2024 (v5.0.5), and a user reported problems with the GameCube preset. m-overlay reads Dolphin memory directly. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count); [Input Overlay thread](https://obsproject.com/forum/threads/input-overlay.72759/post-699808); [m-overlay](https://github.com/bkacjios/m-overlay)
- LocalVocal v0.5.3 (min OBS 30.2) adds local captions and can send them on the 608/708 CC channel to YouTube/Twitch. Users report crashes on applying the filter, and the fix mentioned was installing the MSVC redistributables. CaptionFlow is a newer alternative. — [LocalVocal forum resource](https://obsproject.com/forum/resources/localvocal-local-live-captions-translation-on-the-go.1769); [LocalVocal thread p.10](https://obsproject.com/forum/threads/localvocal-local-live-captions-translation-on-the-go.168903/page-10); [CaptionFlow](https://obsproject.com/forum/resources/captionflow-%E2%80%94-on-device-streaming-asr-captions-for-obs.2501/reviews)
- Tuna v1.9.11 was last updated Sep 12, 2025, before OBS 33's plugin-layout change. — [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count)
- Ashmanix Countdown Timer 2.2.0 (about 374K downloads, May 2026), Source Dock 0.5.1 (about 269K, Mar 2026), Media Controls 0.5.0 (about 238K, Sep 2025) and Teleport 0.8.0 (about 268K, Sep 2026; NDI-like OBS-to-OBS transport). — [OBS forum page 2](https://obsproject.com/forum/plugins/?order=download_count&page=2)
- win-capture-audio (2022) is largely superseded by OBS's native Application Audio Capture. The NEST guide still names "an Application Audio Capture plugin" for commentary/Discord. — [NEST stream setup](https://enpicie.github.io/nest/stream-setup); [OBS forum ranking](https://obsproject.com/forum/plugins/?order=download_count)
- The VST 2.x/3.x host for OBS is a third-party forum resource, and one VST2 crash on 32.0.4 was reported. — [VST plugins resource](https://obsproject.com/forum/resources/vst-plugins.848/); [VST2 crash thread](https://obsproject.com/forum/threads/vst2-x-crashing-on-version-32-0-4.193534/)

### Inferences
Each candidate below is assessed against what the user already has: a Node app with replay-buffer combo clips, an obs-health dock, source refresh, and the `auto_replays.py` playlist.

| Candidate | Verdict for this stream | Why |
|---|---|---|
| **Source Record** | **Recommended** | ISO-record the clean Dolphin/Slippi feed (no overlays) and the cam per set. Useful for VOD re-edits, highlight reels and a backup if the main recording fails. Actively updated for OBS 33. The dock could later trigger it through the obs-websocket vendor requests it exposes (unverified). |
| **Replay Source** | Optional | An in-OBS instant replay (slow-motion, "replay the last 10s" on a hotkey). It overlaps the app's replay-buffer clipper and `auto_replays.py`, but would allow live on-air replays mid-set rather than break-scene playback. Actively maintained. |
| **Input Overlay** | Not recommended | Generic gamepad hook, not updated since 2024, with reported GameCube preset issues. Use **m-overlay** (Dolphin memory, Slippi-aware) as a window or game capture if input display is wanted. |
| **LocalVocal / CaptionFlow** | Optional (accessibility) | Local captions of the casters, either sent as 608/708 CC or drawn in a text source. Crash reports exist, so test before an event. It costs CPU or GPU on the single stream PC. |
| **Tuna** | Low value | Now-playing for break music. Only useful if break scenes play music with credits; it predates the OBS 33 layout. |
| **Scale to Sound** | Low value | Audio-reactive scaling for caster cams or logos is cosmetic, and Waveform is already installed. |
| **obs-text-pthread** | Not needed | All text is HTML browser sources from the app. |
| Scene Tree View / Scene Collection Manager / backup tools | Optional | Backing up the scene collection before upgrading OBS (e.g. to 34) is prudent; OBS's built-in Scene Collection → Export also works. |
| Hotkey Rotate / hotkey tools | Not needed | The app has global hotkeys (uiohook) and the Stream Deck plugin is installed. |
| **Media Controls** dock | Optional | Gives the operator control of the break-scene playlist's media source from a dock. Useful with `auto_replays.py`. |
| **Ashmanix Countdown Timer** | Optional | A "starting soon" or break countdown. Could instead be drawn by the app as an overlay, which keeps the theme consistent. |
| Aitum Vertical / vertical canvas | Optional | Only if posting TikTok/Shorts clips or running Twitch Dual Format. The app's overlays are 16:9. Aitum Multistream is already installed. |
| Closed Captions (native) | — | OBS can send captions (e.g. via obs-websocket `SendStreamCaption`). LocalVocal supplies the transcription. |
| **VST (ReaPlugs ReaEQ/ReaComp, Airwindows)** | **Recommended for caster mics** | OBS's built-in VST 2 host can run free ReaPlugs or Airwindows for EQ, compression and limiting on caster mics. The native NVIDIA Audio Effects (with VAD since 32.0) are an alternative on RTX cards. Test VST stability on 33 given the 32.0.4 crash report. |
| obs-color-monitor | Optional | Vectorscope, waveform and histogram docks for checking Melee capture levels (CRT/composite capture). Only relevant with console capture, not Dolphin. |
| Dir Watch Media | Low/optional | Could play the newest clip in a folder automatically, but `auto_replays.py` already does this. |
| Advanced Scene Switcher websocket features | Already installed | ASS can listen for websocket messages and could react to app events. |
| **Source Dock** | Optional | Puts a source (e.g. the Slippi feed or the cam) in a dock for the operator. |
| Scene Notes Dock / browser docks | Not needed | The app's dock is a custom browser dock. |
| Teleport | Optional | OBS-to-OBS transport; only relevant with a second PC, and DistroAV is already installed. |
| Slippi- or Melee-specific OBS plugins | None found | Melee tooling lives outside OBS: m-overlay, Melee Stream Tool, Project Clippi, boofstream. |

### Gaps
- No direct 2025–2026 OBS forum data was fetched for Scale to Sound, obs-text-pthread, Scene Tree View, Hotkey Rotate, obs-color-monitor, Dir Watch Media or Scene Notes Dock. Their OBS 33 compatibility and maintenance status are unverified, and the verdicts above rest on what each plugin does.
- No source confirms whether Source Record exposes obs-websocket vendor requests in its 0.5.0 release.
- m-overlay's compatibility with current Slippi Dolphin builds as of late 2026 was not checked.
- I did not verify whether OBS 33's built-in VST host is still VST 2 only.
