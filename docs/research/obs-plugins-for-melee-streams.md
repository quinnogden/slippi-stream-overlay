# Relocate 25 plugins, then add Source Record

> **2026-12-16:** written 2026-11-20 against OBS 33.0.1, with notes in [obs-plugins-notes/](obs-plugins-notes/). Since then Source Record was adopted for clips ([docs/CLIP-FEED.md](../CLIP-FEED.md)), so OBS's replay buffer and `auto_replays.py` are retired, and the stream PC is on OBS 33.0.2+ (Chromium 150), so the overlays' Chromium 103 floor is gone. The plugin relocation ahead of OBS 34 still stands.

The stream PC already runs most of OBS's most popular plugins: about 26 of the forum's top 40 by all-time downloads, including the top five (DistroAV, obs-multi-rtmp, Move, Background Removal, Advanced Scene Switcher). So the work now is **maintenance and wiring, not shopping**. The urgent fact is OBS 33's new plugin layout. **23 of the installed plugins sit in `C:\Program Files\obs-studio\obs-plugins\64bit`, and two more (obs-multi-rtmp and the Stream Deck plugin) use the old `bin\64bit` layout under ProgramData.** OBS 33 marks all 25 "Legacy", and OBS's own knowledge base says Program Files plugins "will not be loaded in OBS Studio 34.0 onwards", which is due around August 2027 ([OBS KB](https://obsproject.com/kb/legacy-plugin-locations), [developer KB](https://obsproject.com/kb/legacy-plugin-developer-info)). Every plugin covered here is free, except StreamFX (Patreon-only, with no OBS 32/33 build), Aitum Stream Suite (pricing disputed) and StreamUP's optional theme. Only one plugin that isn't installed earns a clear "install": **Source Record**, for an overlay-free ISO of the game feed and a clean combo buffer the Node app can save with one vendor request. Replay Source, LocalVocal, Media Controls and Aitum Vertical are situational. Melee's input-display standard, m-overlay, is an external app rather than a plugin. The bigger payoff is in using Move, Advanced Scene Switcher (ASS), Transition Table and Downstream Keyer (DSK) properly, with the app *announcing* game events over its existing obs-websocket connection and OBS-side plugins *reacting*. Recommendations below that the research notes mark as inferences are tagged **[inference]**.

## Do this first

| # | Action | Why | Basis |
|---|---|---|---|
| 1 | Open **Tools → Plugin Manager** and list every entry flagged **Legacy**. Locally, that is all 23 Program Files plugins plus `obs-multi-rtmp` and `StreamDeckPlugin`, which still use ProgramData's old `bin\64bit` layout. | From OBS 34.0 (about Aug 2027), Program Files plugins stop loading. The target layout is `C:\ProgramData\obs-studio\plugins\<name>\<name>.dll` with `data\` beside it. | [OBS KB](https://obsproject.com/kb/legacy-plugin-locations); local folder check 2026-11-20 |
| 2 | **Update Move 3.2.1 → 3.2.2** on a non-event day. Then re-test every Move filter and delete the stale `obs-plugins\32bit\move-transition.dll` (3.1.5). | 3.2.2 (14 Nov 2026) adds OBS 33's folder structure, fixes compiling for 33, and changes how Move filters render. | [Move updates](https://obsproject.com/forum/resources/move.913/updates) |
| 3 | Delete the stale `obs-plugins\64bit\adv-ss-plugins` folder (module DLLs dated June 2024) **[inference]**. | ASS 1.37.2, the current release, is installed in the new ProgramData layout. The old module folder has no main DLL beside it and is dead weight that could confuse a future install. | local check; [ASS releases](https://github.com/WarmUpTill/SceneSwitcher/releases) |
| 4 | **Retire obs-multi-rtmp** and keep Aitum Multistream **[inference]**. | Two multistream docks mean two places to start, or forget, a second output. multi-rtmp's stable builds target OBS 32.2.1, and its 0.8.0.0 pre-release warns it is mostly AI-written code. | [obs-multi-rtmp releases](https://github.com/sorayuki/obs-multi-rtmp/releases) |
| 5 | **Export ASS settings and back up the scene collection** before any plugin update. Turn on StreamUP's daily backups. | ASS macros live inside the scene collection. A failed plugin load once let OBS overwrite the collection and lose them. | [ASS FAQ](https://github.com/WarmUpTill/SceneSwitcher/wiki/FAQ); [StreamUP README](https://github.com/StreamUPTips/obs-streamup) |
| 6 | **Install Source Record 0.5.0**, and put the filter on the Melee capture source. | It gives a clean ISO and a per-source replay buffer. It is actively updated for OBS 33. | [Source Record](https://obsproject.com/forum/resources/source-record.1285/) |
| 7 | Re-screenshot every overlay on OBS 33.0.1. | OBS 33 jumped the browser source from CEF 127 to **150**. The overlays' Chromium 103 floor is now very conservative, but a two-year engine jump is the likeliest source of rendering regressions. | [OBS 33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0) |
| 8 | Stop building on Gradient Source (2023), Recursion Effect (Jan 2024), Pixel Art 0.0.4 and Dynamic Delay (Nov 2022). | None has an OBS 33-era update, so they are at risk when OBS 34 lands. | [Exeldro author page 2](https://obsproject.com/forum/resources/authors/exeldro.128836/?page=2); [Dynamic Delay](https://obsproject.com/forum/resources/dynamic-delay.1035/) |

The local check also settled one worry from the effects research. Composite Blur, Advanced Masks, Stroke Glow Shadow, Noise and Retro Effects each now ship as two separate downloads, one for OBS 33 and one for OBS 30–32, and a pre-upgrade install could be the wrong one ([Composite Blur updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)). On this PC all five already sit in the new flat ProgramData layout, which suggests they are the OBS 33 builds **[inference — confirm none shows Legacy in the Plugin Manager]**.

## The popularity and compatibility table

Ranks and downloads come from the OBS forum's all-time download ranking, read 2026-11-20 ([page 1](https://obsproject.com/forum/plugins/?order=download_count), [page 2](https://obsproject.com/forum/plugins/?order=download_count&page=2)). That ranking favours old plugins over recent momentum. The 2025–2026 "best plugins" lists repeat the same core set: ASS, Move, StreamFX, Aitum Vertical/Multistream, Shaderfilter, Background Removal, Source Record, Audio Monitor, Tuna and VST ([getvpe 2026](https://getvpe.com/resources/blog/best-obs-plugins), [onestream 2026](https://onestream.live/blog/best-obs-plugins-every-streamer-should-use/), [nearstream](https://www.nearstream.us/blog/best-obs-plugins)). In the Location column, **PF** means the legacy Program Files folder, **PD-new** the new ProgramData layout, and **PD-old** ProgramData's old `bin\64bit` layout.

| Plugin | Rank / downloads | Installed (location) | Cost | Latest & OBS 33 status |
|---|---|---|---|---|
| DistroAV (NDI) | #1 / 4.01M | yes (PD-new) | free; needs NDI Runtime 6.3+ | 6.2.2, Oct 2026; needs OBS 31.1.1+ ([GitHub](https://github.com/DistroAV/DistroAV)) |
| obs-multi-rtmp | #2 / 3.01M | yes (PD-old, **Legacy**) | free | 0.7.4.5 targets OBS 32.2.1; 33 not mentioned ([releases](https://github.com/sorayuki/obs-multi-rtmp/releases)) |
| Move | #3 / 2.67M | yes, 3.2.1 (PF, **Legacy**) | free | **3.2.2, 14 Nov 2026: OBS 33 folder structure**; 3.2.x needs 31.1+ ([updates](https://obsproject.com/forum/resources/move.913/updates)) |
| Background Removal | #4 / 1.69M | yes (PF, **Legacy**) | free | 1.4.1 stable; 1.5.0 is a pre-release needing OBS 32+; 1.4.0 flagged for "critical issues" ([releases](https://github.com/royshil/obs-backgroundremoval/releases)) |
| Advanced Scene Switcher | #5 / 1.23M | yes, 1.37.2 (PD-new) | free | 1.37.2, 1 Nov 2026; needs 31.1.1+; Windows zip split for OBS 33 ([releases](https://github.com/WarmUpTill/SceneSwitcher/releases)) |
| Aitum Vertical | #7 / 1.13M | no | free | 1.6.7 fixes the backtrack hotkey for OBS 33 ([forum](https://obsproject.com/forum/resources/aitum-vertical.1715/)) |
| win-capture-audio | #8 / 1.05M | no | free | 2022; superseded by native Application Audio Capture |
| Input Overlay | #9 / 1.05M | no | free | 5.0.5, May 2024; GameCube preset problem reported ([thread](https://obsproject.com/forum/threads/input-overlay.72759/post-699808)) |
| **Source Record** | #10 / 941K | **no** | free | **0.5.0, 7 Nov 2026**, adds a save-replay hotkey for OBS 33 ([forum](https://obsproject.com/forum/resources/source-record.1285/)) |
| Audio Monitor | #11 / 912K | yes (PF, **Legacy**) | free | 0.10.1, Apr 2026; OBS 33 deprecates the monitoring APIs it likely uses ([OBS 33.0.0](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)) |
| Composite Blur | #12 / 696K | yes (PD-new) | free | 1.6.1, Oct 2026, separate OBS 33 build ([updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)) |
| DroidCam | #13 / 682K | yes (PF, **Legacy**) | free | 2.5.0, Jul 2026; no OBS 33 statement found |
| Advanced Masks | #14 / 599K | yes (PD-new) | free (FontAwesome masks need a FontAwesome account) | 1.6.1, Oct 2026, OBS 33 build ([updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)) |
| Source Clone | #15 / 550K | yes (PF, **Legacy**) | free | 0.2.3, Mar 2026 ([forum](https://obsproject.com/forum/resources/source-clone.1632/)) |
| Aitum Multistream | #16 / 477K | yes (PF, **Legacy**) | free | 1.0.8, May 2026 |
| Downstream Keyer | #18 / 455K | yes (PF, **Legacy**) | free | 0.4.5, 28 Oct 2026 ([forum](https://obsproject.com/forum/resources/downstream-keyer.1254/)) |
| Stroke Glow Shadow | #19 / 431K | yes (PD-new) | free | 1.6.1, Oct 2026, "OBS 33 Support" ([updates](https://obsproject.com/forum/resources/stroke-glow-shadow.1800/updates)) |
| Tuna | #20 / 416K | no | free | 1.9.11, Sep 2025, predates the OBS 33 layout |
| 3D Effect | #21 / 393K | yes (PF, **Legacy**) | free | 0.1.5, Nov 2026, OBS 33 folder structure ([forum](https://obsproject.com/forum/resources/3d-effect.1692/)) |
| Ashmanix Countdown Timer | #22 / 374K | no | free | 2.2.0, May 2026 |
| Transition Table | #23 / 346K | yes (PF, **Legacy**) | free | 0.3.1, Dec 2025, needs 31.1+; OBS 33 unconfirmed ([forum](https://obsproject.com/forum/resources/transition-table.1174/)) |
| Replay Source | #24 / 344K | no | free | 1.8.2, 2 Nov 2026, fixes an OBS 32+ crash ([forum](https://obsproject.com/forum/resources/replay-source.686/)) |
| obs-shaderfilter | #25 / 343K | yes (PF, **Legacy**) | free (GPL) | 2.6.1, 24 Oct 2026, "Added OBS 33 support" ([updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)) |
| Freeze Filter | #26 / 284K | yes (PF, **Legacy**) | free | 0.3.5, Jul 2025 ([forum](https://obsproject.com/forum/resources/freeze-filter.950/)) |
| Waveform | #27 / 281K | yes (PF, **Legacy**) | free | 1.9.1, targets OBS 32.1.2 ([forum](https://obsproject.com/forum/resources/waveform.1423/)) |
| Source Dock | #28 / 269K | no | free | 0.5.1, Mar 2026; reviewers report the preview is resource-heavy ([forum](https://obsproject.com/forum/resources/source-dock.1317/)) |
| Teleport | #29 / 268K | no | free | 0.8.0, Sep 2026 |
| Source Copy | #30 / 263K | yes (PF, **Legacy**) | free | 0.4.0, Nov 2026 per the ranking |
| Media Controls | #32 / 238K | no | free | 0.5.0, Sep 2025 |
| Gradient Source | #33 / 237K | yes (PF, **Legacy**) | free | 0.3.2, **Jun 2023: at risk** |
| Source Switcher / PTZ Controls | #34 / #35 | no | free | 0.4.4, May 2026 / 0.19.2, Oct 2026 |
| FreeFX (StreamFX fork) | #39 / 174K | no | free | 2023; reported not working on OBS 30.2 ([reviews](https://obsproject.com/forum/resources/freefx-streamfx-fork.1754/reviews?rating=2)) |
| Dynamic Delay | #40 / 170K | yes (PF, **Legacy**) | free | 0.1.4, **Nov 2022: at risk** |
| Quick Access Utility | — | yes (PF, **Legacy**) | free | 1.1.1, Oct 2026, "OBS 33 support" ([forum](https://obsproject.com/forum/resources/quick-access-utility-qau.2002/)) |
| StreamUP | — | yes (PF, **Legacy**) | free; the theme is for monthly supporters | 2.4.1, Oct 2026, "Ready for OBS 33 and 34" ([README](https://github.com/StreamUPTips/obs-streamup)) |
| StreamUP Scene as Transition | — | yes (PF, **Legacy**) | free | v1.3.1; OBS 33 unconfirmed ([forum](https://obsproject.com/forum/resources/streamup-scene-as-transition.1704/)) |
| Retro Effects / Noise | — | yes (PD-new) | free | 1.1.1 each, OBS 33 builds ([Retro](https://obsproject.com/forum/resources/retro-effects.1972/), [Noise](https://obsproject.com/forum/resources/noise.1916)) |
| Time Warp Scan | — | yes (PF, **Legacy**) | free | 0.1.8, 24 Oct 2026 ([author page](https://obsproject.com/forum/resources/authors/exeldro.128836/)) |
| Recursion Effect / Pixel Art | — | yes (PF, **Legacy**) | free | 0.1.0, Jan 2024 / 0.0.4: **at risk** |
| Source Profiler | — | yes (PF, **Legacy**) | free (GPL-2.0) | no version documented ([GitHub](https://github.com/exeldro/obs-source-profiler)) |
| Stream Deck (Elgato) | — | yes (PD-old, **Legacy**) | free; needs Stream Deck app 6.9+ | "failed to load" reports on OBS 32 ([forum](https://obsproject.com/forum/threads/stream-deck-plugin-issue.192540/)) |
| Aitum Stream Suite | — | no | **disputed: $5.49/mo with a 14-day trial, or free** | 1.2.5, needs 31.1+ ([forum](https://obsproject.com/forum/resources/aitum-stream-suite.2368/), [Aitum](https://aitum.tv/)) |
| StreamFX | — | no | **Patreon, paid-only** | last confirmed build is for OBS 31.0.1 (Mar 2025) ([wiki](https://github.com/Vhonowslend/StreamFX-Public/wiki/About-StreamFX)) |
| LocalVocal | — | no | free | 0.5.3, needs OBS 30.2; crash reports ([forum](https://obsproject.com/forum/resources/localvocal-local-live-captions-translation-on-the-go.1769)) |

JRDockie is installed but none of the research covered it. Check it in the Plugin Manager along with the rest.

## OBS 33 changed the rules plugins live by

Four platform changes since OBS 31 shape everything else. **OBS 32.0 (Sept 2025)** added a basic native Plugin Manager. It also stopped loading plugins built for a newer OBS and removed the Qt 5 workarounds ([32.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/32.0.0)). **OBS 33.0 (23–24 Oct 2026)** moved first-party plugins into a `core` folder and gave third-party plugins one supported location. It also updated CEF from 127 to 150, stopped Safe Mode from starting the WebSocket server, and dropped Qt 6.4–6.9 and FFmpeg 6/7 ([33.0.0 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)). That last change is why the FiniteSingularity plugins now ship separate OBS 33 builds. OBS tries the new location first and skips a legacy copy of the same plugin, so a plugin that has been updated and relocated won't double-load ([OBS KB](https://obsproject.com/kb/legacy-plugin-locations)).

Two consequences reach the Node app. If OBS ever relaunches in Safe Mode after a crash, obs-websocket is off. Replay-buffer saves, the OBS health lights and source refresh all go dark, and the dock's existing "OBS unreachable" flag is the only signal **[inference]**. OBS 33 also deprecates the audio `monitoring_type` APIs in favour of a `monitoring_enabled` boolean ([33.0.0](https://github.com/obsproject/obs-studio/releases/tag/33.0.0)). Audio Monitor, which the caster headphone mix would depend on, is the installed plugin most likely to need a future update. Separately, OBS 33 added native per-source monitoring hotkeys ([Elgato](https://www.elgato.com/cn/en/explorer/news/streaming/obs-studio-33-0-update-whats-new/)).

## Move owns the frame, while the overlays own their content

Move 3.2.2 is eleven tools in one plugin, and the README barely documents them. The working reference is the C source and Exeldro's 70-page forum thread ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c), [thread](https://obsproject.com/forum/threads/move.117568/page-68)). Every platform gets the Move transition, the Transition Override filter, Move Source, Move Source Swap, Move Value (video and audio), Audio Move and Move Action (video and audio). Windows also gets NVIDIA AR Move and Move DirectShow.

### The transition pairs sources by eight rules, and the first hit wins

When the Move transition runs, it pairs each item in scene A with one in scene B. It tries eight rules in order:

1. a Transition Override filter;
2. the same source, or an exact name match;
3. a Source Clone of the same source;
4. the "name part" rules;
5. the same source type with **byte-identical settings JSON**;
6–8. three nested-scene rules, active while Nested Scenes is on (the default).

Matched items tween their position, scale, rotation, bounds and crop. Unmatched items fly in from the left edge and out to the right by default, with cubic ease-in-out ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)). There are three name-part rules: "contains" ("Camera" matches "Test Camera 1"), "numbers removed from the end" ("Camera 1" matches "Camera (2)") and "last word removed" ([forum resource](https://obsproject.com/forum/resources/move.913/)). Matched sources need the same bounding-box type and alignment, and matching breaks in Studio Mode when duplicate sources are enabled.

For this stream, `/o/scoreboard` and `/o/scoreboard/players` are different URLs, so they will never match on settings. Pair them with an override's `match_source`, or the old one flies out while the new one flies in **[inference]**. One trap: renaming a source updates the override's `source` field but not its `match_source`, so a forced match silently breaks after a rename ([override source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition-override-filter.c)).

The rest of the transition's settings:

- **Switch Point** (default 50%): when a matched pair without its own sub-transition flips from A's content to B's.
- **Curve** (−2 to 2): bends the path as a quadratic Bézier.
- **Scale types**: Max only, Aspect or Stretch.
- **Duration**: always OBS's own transition duration.
- **Override filter**: per-item start and end delays, easing, Zoom, Position, a per-item sub-transition, and `start_move_match_*` names that fire a Move filter when the match happens.

### Move Source is a shot library with four ways in

A Move Source filter sits on a **scene or group**, targets one item, and animates it to a stored transform:

- **Transform**: captured with Get Transform. Each field can be absolute, or relative with `+ - * /`.
- **Timing**: its own duration (default 300 ms), start and end delays, easing and curve.
- **Side effects**: visibility and order changes, media actions (Play From, Pause At) and audio fades ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)).
- **Start triggers** (about 17): Activate, Show, Hide and Enable on the parent or the target, Media Started and Ended, Move Match/In/Out from the transition, Load, and **UDP**.
- **Chaining**: Simultaneous Move, plus a Next Move that can be any sibling filter or **Reverse**. Next Move runs on End or on Hotkey, so "A → Reverse on Hotkey" makes a one-key toggle ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)).
- **Hotkeys**: every Move filter registers a hotkey named after itself, plus a "Hold" variant.

The default `enabled_match_moving` is the most useful detail for external control. With it on, enabling the filter starts the move and the filter disables itself at the end, ready to fire again. Move Source Swap trades two items' transforms, with Stretch and Curve options.

**The trap that shapes every recipe is issue #269.** Writing a new `transform_text` with `SetSourceFilterSettings` and then enabling the filter does nothing until someone opens the filter in the OBS UI. The issue is open, with no maintainer reply ([issue #269](https://github.com/exeldro/obs-move-transition/issues/269)). The rule is to pre-build fixed filters and only *start* them from outside. Absolute targets are also safer than relative ones, because repeated relative presses accumulate **[inference]**.

### Move Value, Audio Move, Action and DirectShow

**Move Value** tweens any int, float, colour or text setting on its own source or on a sibling filter. Its modes are Single Setting, Settings (many at once), Random, Add, and Typing, a typewriter effect. It can't tween booleans ([move-value-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c)). It is how you animate a Composite Blur radius, a Color Correction saturation, an Advanced Masks rectangle, or a Shaderfilter uniform.

**Audio Move** maps a live level to a transform, setting, visibility or filter-enable, using `factor × level + base` with a threshold. It has open bugs: it stops working after a restart (#273), ignores the sync offset (#278), and loops endlessly on a DirectShow camera that has Advanced Masks (#283) ([issues](https://github.com/exeldro/obs-move-transition/issues)).

**Move Action** is the sequencing glue. At start and end it can fire a frontend action, including **save the replay buffer**, as well as visibility, mute, hotkey, filter-enable, setting, UDP packet, **any obs-websocket request**, or a **vendor event on vendor `move`** ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)). That last one lets OBS tell the app that a move happened.

**Move DirectShow** drives a UVC webcam's real pan, tilt, zoom, focus and exposure ([directshow source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-directshow-filter.cpp)). Capture cards expose none of these.

Known weak spots on 3.2.x:

- a total system crash on enabling Studio Mode (#274);
- a source showing in Preview but not in Program (#292);
- a visibility-only Move Source that never disables itself (#288);
- fade sub-transitions with start delays, which 3.2.2 says it fixed ([issues](https://github.com/exeldro/obs-move-transition/issues)).

## Advanced Scene Switcher should react, not decide

### The macro engine ticks every 300 ms

Everything in ASS 1.37.2 is a macro, and the main loop evaluates all of them every **300 ms** by default ([switcher-data.hpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/switcher-data.hpp)). Conditions combine left to right, so Scene OR File AND Audio means `((Scene or File) and Audio)` ([Macros wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macros)). Actions fire in one of four trigger modes ([macro.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro.cpp)):

- **always**: every tick while the result holds;
- **only when the result changes**;
- **when any condition changes**;
- **when any condition rises**.

Else-actions run when the result is false, under the same mode. **Use "only when result changes" on every scene-switching macro.** "Always" re-switches every tick and fights the operator's manual cuts **[inference]**. A macro still running its last actions skips the new run unless "stop actions if not done" is set. "Run in parallel" keeps long Wait or Sequence actions from blocking other macros.

Duration modifiers make timed safety rules easy: "for at least X", "for exactly X", "for at most X" and "within the last X". Because conditions are sampled once per tick, a blip between ticks can be missed ([duration modifiers](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-duration-modifiers)).

Macros can be paused by checkbox, per-macro hotkey or the Macro action. A paused macro isn't evaluated at all, which is how to keep the expensive Video condition idle ([Pausing](https://github.com/WarmUpTill/SceneSwitcher/wiki/Pausing-macros)). A macro can also get its own dock, or share a grouped dock, with Run and Pause buttons ([Macro docks](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-docks)).

Variables persist according to a per-variable shutdown rule. They work in selectors, as `${name}` in text fields, and as inputs to a macro run ([Variables](https://github.com/WarmUpTill/SceneSwitcher/wiki/Variables)).

### The modules and the Video condition

The installed modules add conditions and actions for HTTP, MIDI, MQTT, Now Playing, OpenVR, Python/Lua scripting, Speech (whisper.cpp), Stream Deck, Twitch, USB, the Video condition, and a Macro Schedule tab ([plugins tree](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins)).

The **Video condition** checks a source's frames. It can test for an exact match, a difference, change or no change, no output, a pattern match with a similarity threshold and alpha mask, Haar-cascade objects, brightness, English OCR, or colour. Pattern matching and object detection cost the most, and the cost grows with resolution, so limit the area and throttle the checks ([Video condition](https://github.com/WarmUpTill/SceneSwitcher/wiki/Video-condition)). Turn on "Keep source active" (since 1.34) for a source that isn't in the scene on air.

For Melee, **"has not changed" is the wrong detector**. Character select and menus animate, while a paused game is still, so it would fire on exactly the wrong frames **[inference]**.

The **HTTP server binds 0.0.0.0** ([http-server.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/http/http-server.cpp)). That exposes it on venue Wi-Fi and Tailscale, so the authenticated obs-websocket route is safer **[inference]**.

### Three vendor requests let the app drive it

On the app's existing obs-websocket v5 connection, `CallVendorRequest` with `vendorName: "AdvancedSceneSwitcher"` accepts three request types ([Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)):

- **`AdvancedSceneSwitcherMessage {message}`** makes a matching Websocket (Request) condition true **for one interval**. Matching is exact or regex, and the text is available as the `message` temp var.
- **`AdvancedSceneSwitcherRunMacro {name, variables?, runElseActions?}`** runs a macro's actions immediately, **skipping its conditions**.
- **`AdvancedSceneSwitcherSetVariables`** sets variables.

An unknown macro or variable name is logged and dropped, not returned as an error ([macro-websocket-trigger.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro-websocket-trigger.cpp)). The app should therefore log every request it sends.

In the other direction, ASS's Websocket action emits a `VendorEvent` with vendor `AdvancedSceneSwitcher` and event type `AdvancedSceneSwitcherEvent`. ASS **ignores generic `BroadcastCustomEvent`s** ([websocket-helpers.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/base/utils/websocket-helpers.cpp)).

Choose between the two triggers by whether gating matters **[inference]**:

- Use Message with conditions when the reaction needs gating, for example "only if the current scene is Break and auto-switch is on".
- Use RunMacro when the reaction must happen exactly once, now.
- Pair a Message condition with the "any condition rises" or "result changes" trigger mode, never with "for at least".

## Transition Table, DSK and StreamUP settle how a switch looks, not which scene

**Transition Table 0.3.1** keeps a From → To table of transitions and durations, with an "Any" wildcard. It looks up exact→exact, then exact→Any, then Any→exact, then Any→Any. It works by writing each scene's built-in transition override. Any transition is allowed, including Move, a Stinger, Scene as Transition, Fade or Cut. It has enable and disable hotkeys and a `transition-table` vendor (`get_transition`, `set_transition`, `get_table`) ([transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)).

Switches made by ASS or the app go through OBS's normal path, so the table governs automated switches too. Let automation pick *which* scene and the table pick *how*. Don't hand-set per-scene overrides while the table is on, because it overwrites them. Bind its Disable hotkey as an "everything cuts" panic key **[inference]**.

**Downstream Keyer 0.4.5** adds a dock whose tabs are keyers. Each keyer lays one scene **over the program output** on its own output channel: channel 7 for the first tab, plus the tab index for each after it. Each keyer has:

- its own show, hide and match transitions (match transitions consult Transition Table first);
- an exclude-scene list;
- "Hide after" (an auto-hide in ms);
- "Tie", which applies the change with the main transition;
- per-scene enable and disable hotkeys;
- a `downstream-keyer` vendor that includes `dsk_select_scene` ([downstream-keyer.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer.cpp), [dock source](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer-dock.cpp)).

Reordering tabs reassigns channels. Good keyers here are the event bug and a Tech Difficulties / BRB slate. Bad ones are the scoreboard and side panel, whose show and hide are already state-driven. **A DSK-hosted source isn't in the program scene**, so the app's "in the scene on air" health rule and `GetSourceScreenshot` may judge it differently **[inference — verify before moving a monitored source]**.

**StreamUP 2.4.1** is free, apart from a supporter-only theme. It bundles a plugin update checker, a Scene Organiser, a Multi-Dock, automatic daily backups (the last 10 kept), an Adjustment Layer source, browser-source and audio-monitoring refresh, toolbar buttons that can call any vendor request, and 30+ `streamup` vendor requests ([README](https://github.com/StreamUPTips/obs-streamup), [releases](https://github.com/StreamUPTips/obs-streamup/releases)).

**Scene as Transition** turns any scene into a transition. Its settings are a transition point, an audio fade style, and a "Filter To Trigger" that is enabled at the start and disabled at the end. v1.3.1 repaired that trigger, which had broken on OBS 32.1. Users report transition audio not reaching the stream until one transition has run after launch, so cycle it once at show start ([forum](https://obsproject.com/forum/resources/streamup-scene-as-transition.1704/), [README](https://github.com/andilippi/obs-scene-as-transition)). It is the natural way to build an animated break-in from a full-screen `/o/...` page instead of a rendered stinger video **[inference]**.

**Quick Access Utility 1.1.1** (OBS 33 support) offers manual, dynamic and search docks plus a Quick Search hotkey. Each entry gives one-click Properties, Filters, Interact and **Refresh** for browser sources ([QAU](https://obsproject.com/forum/resources/quick-access-utility-qau.2002/)). A search dock for `localhost:5001` lists every app overlay, which makes a manual fallback beside the dock's own Refresh **[inference]**.

The Elgato **Stream Deck** plugin gives live-state keys for:

- Stream, Record, Replay Buffer and **Save Replay**;
- Scenes, Sources and Filters;
- Mute and Media.

([Elgato](https://www.elgato.com/us/en/explorer/products/marketplace/streamline-your-production-with-the-obs-studio-plugin-for-stream-deck/)) ASS's own Stream Deck plugin can fire any macro from a key ([stream-deck condition](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/stream-deck/macro-condition-stream-deck.cpp)).

## The FiniteSingularity and Exeldro effects replace StreamFX feature for feature

**StreamFX is now paid-only through Patreon** ([wiki](https://github.com/Vhonowslend/StreamFX-Public/wiki/About-StreamFX)). The last build confirmed in the notes targets OBS 31.0.1 (Mar 2025), and the free FreeFX fork is reported broken on OBS 30.2 ([FreeFX reviews](https://obsproject.com/forum/resources/freefx-streamfx-fork.1754/reviews?rating=2)). The installed free plugins already cover it:

| StreamFX feature | Free replacement already installed |
|---|---|
| 3D Transform | 3D Effect 0.1.5 (shear, Move support), or Shaderfilter `perspective` / `cube_rotating` |
| Blur | Composite Blur, a superset: adds tilt-shift, motion, pixelate shapes, temporal blur, and source/image masks |
| Shaders (filter, source, transition) | obs-shaderfilter 2.6.1 |
| SDF Effects | Stroke Glow Shadow |
| Dynamic Mask | Advanced Masks source/image masks with custom channel mixes |
| Source Mirror | Source Clone |
| Displacement Mapping | Shaderfilter displacement-map example, or Noise's displacement filter |
| NVIDIA Virtual Greenscreen | OBS's native NVIDIA Background Removal (RTX 2060+), or royshil Background Removal |
| NVIDIA Auto-Framing | Move's NVIDIA AR Move |

Sources: [3D Effect](https://obsproject.com/forum/resources/3d-effect.1692/), [Composite Blur](https://github.com/FiniteSingularity/obs-composite-blur), [Shaderfilter](https://github.com/exeldro/obs-shaderfilter), [SGS](https://github.com/FiniteSingularity/obs-stroke-glow-shadow), [Advanced Masks](https://github.com/FiniteSingularity/obs-advanced-masks), [Streamlabs NVIDIA guide](https://streamlabs.com/content-hub/post/how-to-use-nvidia-background-remover). The notes found no free equivalent of NVIDIA Upscaling.

### Shaderfilter

**Shaderfilter** turns any HLSL pixel shader into a filter. Annotated uniforms become UI fields (`label`, `widget_type`, `minimum`, `maximum`, `step`, `group`). It also supplies built-ins: time uniforms, including `elapsed_time_show`, which restarts each time the source appears; previous-frame textures; random values; and since 2.6.0, `audio_peak` and `audio_magnitude`. There is a Shadertoy convert button.

**A syntax error shows no OBS error. The source just renders nothing**, and the reason is only in Help → Log Files ([README](https://github.com/exeldro/obs-shaderfilter)).

Cost varies widely between the bundled shaders. `drop_shadow` is O(N²) in blur size. `rectangular_drop_shadow` costs the same at any size but only works on opaque rectangles, and `rainbow` is expensive.

### Composite Blur

**Composite Blur**'s algorithms are Gaussian (heavy at large radii), Box (2 passes come close to Gaussian), **Dual Kawase (cheap at large radii)**, Pixelate, and since 1.5, Temporal. Its effects are Area, Directional, Motion, Zoom and Tilt-Shift. Its masks are Crop (with corner radius), Rectangle, Circle, Source and Image.

The **Background Source** setting removes the dark halos around a masked blur. Both sources must cover the canvas 1:1 ([README](https://github.com/FiniteSingularity/obs-composite-blur)).

This matters for the overlays: **CSS `backdrop-filter` in a browser source only blurs that page's own content, never the game underneath** ([forum](https://obsproject.com/forum/threads/ios-like-frosted-glass-background-behind-transparent-browser-source.95814)). Frosted glass behind the stats popup or side-panel cards therefore has to be built in OBS from three parts **[inference]**:

1. a Source Clone of the game feed under the overlay;
2. a Dual Kawase blur at a radius of about 20–40;
3. a Source mask driven by the overlay's alpha, with the unblurred feed as the Background Source.

A dedicated `?mask=1` page that draws only the panel shapes would give a cleaner mask than the whole overlay. That would be a new app feature.

### Advanced Masks, Stroke Glow Shadow and Retro Effects

**Advanced Masks** offers these masks ([README](https://github.com/FiniteSingularity/obs-advanced-masks), [updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)):

- rectangles with **independent corner radii**, plus circle, ellipse, polygon, star, heart, squircle, superellipse and superformula shapes;
- source, image and gradient masks, SVG masks, and FontAwesome masks;
- chroma-key masks;
- a **Feather** mask that softens another mask's edge.

Shapes animate with Move Value. Don't combine its Scene View Transformation with OBS's own transform on the same source.

**Stroke Glow Shadow** comes as both a filter and a source. Its Dual Kawase blur is "significantly more efficient" than Triangular ([README](https://github.com/FiniteSingularity/obs-stroke-glow-shadow)). Version 1.5.0 halved the default glow and shadow intensity, so older settings now look weaker.

**Retro Effects** includes:

- CRT, with 24 phosphor masks;
- NTSC, VHS and Scanlines;
- Digital and Analog Glitch;
- **Cathode Boot**, a CRT power-on/off with an animatable progress slider;
- Chromatic Aberration, Posterize and Dither.

([forum](https://obsproject.com/forum/resources/retro-effects.1972/)) These suit a GameCube-era break scene or the highlights clip. Keep them off the live game and the live bracket's text **[inference]**.

### Performance on a single PC

Dolphin, every browser source and these filters share one GPU. The notes' never-on-the-game-scene list is:

- Gaussian blur above radius 30;
- a large `drop_shadow`;
- `rainbow`;
- Super Chroma Key;
- Temporal blur;
- Recursion Effect;
- two AI background removers at once.

Disable filters in scenes where they aren't visible. When the dock flags render lag, use **Source Profiler** to name the culprit. It reports per-source CPU and GPU render time over 5 s, and its `render_sum` doubles for a source drawn twice ([OBS docs](https://docs.obsproject.com/reference-libobs-util-source-profiler)).

## Recording and replay: Source Record fills the one real gap

### Source Record

**Source Record** is a filter that gives a source or scene its own recording, replay buffer and even RTMP stream. Each output has its own encoder (x264, NVENC H.264/HEVC/AV1, QSV, AMF, or custom FFmpeg including ProRes 4444 with alpha), plus scaling, a frame-rate divisor, and audio from a chosen track or source ([source-record.c](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c)).

Its record mode can be Always, Streaming, Recording, or either. **Enabling the filter starts its configured outputs and disabling it stops them**, so filter-enable is a trigger.

The `source-record` vendor offers `record_start`, `record_stop`, `record_pause`, `record_split`, `record_add_chapter`, `replay_buffer_start`, `replay_buffer_save`, `stream_start` and `stream_stop`. An empty `source` acts on every filter instance.

The forum reports real costs ([forum](https://obsproject.com/forum/resources/source-record.1285/), [thread](https://obsproject.com/forum/threads/source-record.143697/)):

- each output is one more encode;
- odd resolutions error out;
- audio crackles in some setups;
- one user saw +7 ms render time just from installing it.

### Replay Source

**Replay Source** keeps raw frames in RAM. Playback is instant and file-less, with slow motion, reverse, trimming, End-action Hide or Loop, and a "Next scene" after playback ([forum](https://obsproject.com/forum/resources/replay-source.686/)). The cost is memory: one reviewer saw about 15 GB for 15 s. Even Exeldro points users to Source Record's encoded buffer instead. A 1080p60 NV12 frame is about 3 MB, so 10 s is about 1.9 GB for each stored replay **[inference — arithmetic, not measured]**.

### Dynamic Delay and Freeze Filter

**Dynamic Delay** (0.1.4, 2022) buffers a live source so you can rewind it in slow motion, then ease back to live. Audio doesn't follow, which suits commentary. RAM use reaches 4.5–8 GB, and disabling the filter frees it ([forum](https://obsproject.com/forum/resources/dynamic-delay.1035/)). While it is rewinding, the scoreboard runs ahead of the picture **[inference]**.

**Freeze Filter** (0.3.5) freezes a source's current frame while the filter is enabled ([forum](https://obsproject.com/forum/resources/freeze-filter.950/)). Its full settings list was not retrieved.

### Plumbing: Clone, Copy, Aitum, NDI and Audio Monitor

**Source Clone** opens a capture card once and gives it many filter looks ([forum](https://obsproject.com/forum/resources/source-clone.1632/)). **Source Copy** is JSON export and import of scenes and filters, which makes it a backup tool rather than a duplicator ([thread](https://obsproject.com/forum/threads/source-copy.142574/)).

**Aitum Vertical** adds a second, 9:16 canvas with a "backtrack" clip buffer ([Aitum](https://aitum-tv.com/vertical/index.html)). It is only worth adding if someone will post vertical clips.

**DistroAV** sends a clean NDI feed through its filter. Use it for casters' low-latency monitors or a second setup's capture PC, over wired gigabit and never venue Wi-Fi.

**Audio Monitor** builds a caster headphone foldback without touching OBS's global monitoring device ([forum](https://obsproject.com/forum/resources/audio-monitor.1186)).

**Extra outputs from Aitum or multi-rtmp aren't reported by `GetStreamStatus`**, so the dock's Live light only covers the main output **[inference]**.

## Recipes: the app announces, OBS reacts

The rule across every recipe is that **the app owns game and set semantics, and OBS plugins own the frame and the fallbacks**. The app reads the `.slp` and knows game start, game end, handwarmers, set won and stats timing. ASS, Move and DSK react, so the operator can retune the reactions at the venue without a code change. **Never let the app and ASS both switch scenes on the same event, or they will race** **[inference]**.

All the calls below fit `app/lib/obs-client.js`'s existing `this._obs.call(...)` connection:

```js
// Move: start a pre-built filter (enabled_match_moving resets it at the end)
await obs.call("SetSourceFilterEnabled", { sourceName: "Gameplay", filterName: "Cams swap", filterEnabled: true });
// Move without websocket: a UDP packet that equals the filter's UdpPacket
require("dgram").createSocket("udp4").send("zoom-p1", 3000, "127.0.0.1");
// ASS: announce a game event; macros decide what to do
await obs.call("CallVendorRequest", { vendorName: "AdvancedSceneSwitcher",
  requestType: "AdvancedSceneSwitcherMessage", requestData: { message: "game:start" } });
// Source Record: save the clean, overlay-free combo buffer
await obs.call("CallVendorRequest", { vendorName: "source-record",
  requestType: "replay_buffer_save", requestData: { source: "Melee capture" } });
// DSK: throw the slate (view_name "" for the main dock is an assumption)
await obs.call("CallVendorRequest", { vendorName: "downstream-keyer",
  requestType: "dsk_select_scene", requestData: { view_name: "", dsk_name: "Slate", scene: "Tech Difficulties" } });
```

The calls are sourced from [move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c), the [ASS Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets), [source-record.c](https://raw.githubusercontent.com/exeldro/obs-source-record/master/source-record.c) and the [DSK dock source](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer-dock.cpp). To hear back from Move Action or ASS, the app has to add the **Vendors** event subscription (`1 << 9`) to the one it already ORs `InputVolumeMeters` into.

| Recipe | App trigger | OBS side | Trap |
|---|---|---|---|
| **Auto-start the replay buffer with the stream** | none | An ASS macro: Streaming active (result changes) → Replay buffer Start. A second macro restarts the buffer if it has been stopped for at least 5 s while live. | The app starts the buffer lazily, on the first save, so that first combo is lost (`obs-client.js` lines 258–270) |
| **Back to Gameplay on game start** | `game:start` message | Websocket(Request) `game:start` AND scene is Break/Replays/Bracket AND variable `autoSwitch` on → switch to Gameplay. The transition is left to the Transition Table. | A message is true for one tick, so use the "any condition rises" trigger mode |
| **To Break after N seconds with no game** | `game:end`, `game:start` | A helper macro sets `lastGameEvent`. The main macro fires when it has been `end` for at least 45 s on Gameplay. | ASS doesn't know the stats popup's dwell, so time N past it |
| **Cams swap with Switch Sides** | store `sides-switched` | Move Source Swap on the player cams, curve about 0.3 | Pre-build the filter; don't push transforms (#269) |
| **Room for the stats popup** | `statsShot` up/down | A Move Source pushes the game aside, and a Move Value dims a Color Correction filter. Each has its Reverse. | Move Value settings changed over websocket are probably affected by #269 too (untested) |
| **GAME! freeze** | `game-end` | Enable a Freeze filter on the capture, plus a Move Source zoom. Disable both on the next `game-start`. | `game-end` arrives after GAME!, so the frozen frame is the moment the app learned of it, not the killing blow |
| **Clean combo clips** | combo detected | Source Record replay buffer (about 30 s) on the capture → `replay_buffer_save` | Probably doesn't fire `REPLAY_BUFFER_SAVED`, so `auto_replays.py` won't see the clip (unverified). Pick it up with Dir Watch Media, the script's folder polling, or the app. |
| **Highlights scene polish** | none | On the media source, Move Source filters triggered by Media Started and Media Ended. A Move Action can emit a vendor event when a clip ends. | Keep "Shutdown when not visible" off on overlays the Move transition carries |
| **Branding and slate** | `dsk_select_scene` | DSK keyers "Bug" (excluded on Replays) and "Slate" | DSK sources sit outside the program scene, so the app's health checks may misjudge them |
| **Transitions by scene pair** | none | Transition Table: Any→Replays stinger or Scene as Transition; Replays→Gameplay stinger; Gameplay↔variant Move; Any→Any Fade 300 ms | Overlapping "Any" rules can pick an unwanted transition ([reviews](https://obsproject.com/forum/resources/transition-table.1174/)) |
| **Operator override** | none | One ASS dock group "Automation" with a global `autoSwitch` toggle, also on a Stream Deck key | Auto-switching on a live show must be overridable in one press |

The replay-buffer gap is in the app's local `app/lib/obs-client.js`. Every recipe in the table is marked **[inference]** in the notes: the vendor calls and filter behaviour are sourced, but none of these combinations has been tested on this machine.

## What isn't installed, and whether it earns a slot

| Candidate | Verdict | Reason |
|---|---|---|
| **Source Record** | **Install** | A clean ISO per set, matching the `.slp` archive, plus a clean combo buffer. Maintained for OBS 33. |
| **VST chain on caster mics** (ReaPlugs, Airwindows via OBS's VST host) | **Recommended** | EQ, compression and limiting. Or use native NVIDIA Audio Effects (VAD since 32.0). One VST2 crash was reported on 32.0.4, so test first ([thread](https://obsproject.com/forum/threads/vst2-x-crashing-on-version-32-0-4.193534/)). |
| **m-overlay** (an external app) | If input display is wanted | It reads Dolphin memory, is Slippi-aware, and is the Melee standard ([m-overlay](https://github.com/bkacjios/m-overlay)). Prefer it over Input Overlay. |
| Replay Source | Optional | On-air slow-motion replays between games, only with 32 GB+ RAM and short buffers |
| Media Controls | Optional | A dock to drive `auto_replays.py`'s playlist source |
| LocalVocal / CaptionFlow | Optional (accessibility) | Local captions sent as 608/708 CC. Crash reports exist; test before an event. |
| Aitum Vertical | Only with a clips plan | A 9:16 canvas plus a backtrack buffer |
| Color Monitor | Console capture only | Scopes for matching cams and CRT capture ([forum](https://obsproject.com/forum/resources/color-monitor.1277/)) |
| Dir Watch Media | Fallback | Shows the newest Source Record clip without the script ([forum](https://obsproject.com/forum/resources/directory-watch-media.801/)) |
| Ashmanix Countdown, Tuna, Teleport, Source Dock, Media Playlist Source, win-capture-audio | Skip | Either the app already does it, a native feature covers it, or it is reported flaky |

The FGC landscape explains why the list is short. Grassroots Melee production lives in external tools, not OBS plugins: TournamentStreamHelper, Melee Stream Tool, Melee Ghost Streamer, boofstream and Project Clippi ([TSH](https://github.com/TournamentStreamHelper/TournamentStreamHelper), [Melee Ghost Streamer](https://github.com/Sheepolution/Melee-Ghost-Streamer), [boofstream](https://www.mintlify.com/viboof/boofstream/guides/obs-integration)). The research found **no Melee- or Slippi-specific OBS plugin**, and this app already replaces the overlay tools.

## What remains unverified

- **OBS 33 compatibility.** No source confirms that Transition Table 0.3.1, Scene as Transition 1.3.1, Source Dock 0.5.1, Audio Monitor or the Stream Deck plugin are OBS 33-ready. Check Help → Log Files for "failed to load". JRDockie wasn't researched at all.
- **Install locations.** Where Move 3.2.2's Windows installer actually puts its files is unverified, and its OBS 33 issue (#291) had no maintainer reply when read.
- **Vendor responses.** Whether obs-websocket returns a meaningful response to ASS vendor requests is unknown, and no ASS request that lists macros was found. The DSK `view_name` for the main dock is assumed to be empty.
- **Source Record saves.** Whether a Source Record replay save emits any OBS event was inferred from not finding one in the code.
- **Native features.** Whether OBS 33 has a built-in "start the replay buffer with the stream" option, which would retire the first recipe, wasn't checked. Whether OBS 33's VST host is still VST 2 only also wasn't checked.
- **Costs and pricing.** No GPU, RAM or latency figures were measured on this PC: Source Record's NVENC load, Replay Source's RAM, the Video condition's CPU cost, and the latency from a vendor request to a scene switch. Aitum Stream Suite's price remains disputed, and no source confirms a paid StreamFX build for OBS 32/33.
- **Big productions.** No production write-ups from VGBootCamp, Beyond the Summit or the majors were found, so what top Melee broadcasts run inside OBS is unknown.

## Conclusion

This setup doesn't need more plugins. It needs a different relationship with the ones it has. The app has quietly become the show's brain, and the highest-value plugin work is giving it hands: Move filters it can start, ASS macros it can announce to, a DSK slate and a clean Source Record buffer it can call by name. Those hands must be pre-built in OBS, because Move ignores settings pushed over websocket and ASS drops unknown names silently. The resulting split matches the app's existing design rule, *judgement in code, reaction where the operator can reach it*. It also means the automation keeps working, slate and replay buffer included, when the app restarts.

The OBS 34 deadline turns plugin hygiene into a scheduled chore rather than an emergency. About ten months remain to move 25 legacy-located plugins. The Exeldro and FiniteSingularity plugins are already shipping OBS 33-structured builds. The real exposure is the handful that may never get one: Dynamic Delay, Gradient Source, Recursion Effect, Pixel Art and obs-multi-rtmp's forum build. Each has a maintained replacement, so the risk is in forgetting them, not in losing a capability.
