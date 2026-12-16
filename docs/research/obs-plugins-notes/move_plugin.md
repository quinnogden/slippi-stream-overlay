# Exeldro's "Move" plugin (obs-move-transition): full reference and Melee-stream uses (as of Nov 2026)

Primary sources: the GitHub source code (master), GitHub releases and issues, and the OBS forum resource page and updates tab. The README is minimal: it covers only install, build and donations ([README](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/README.md)). Most setting details below therefore come from reading the C source. Setting key names (the JSON keys that obs-websocket `SetSourceFilterSettings` writes) are given in `code` because they matter for external control.

## What does the current version ship, and what version and date is it?

### Takeaway
The current version is **3.2.2, released 14 Nov 2026**. It adds OBS 33's new plugin folder structure and fixes compiling for OBS 33; the 3.2.x line requires OBS 31.1 or newer. It ships 11 components: the Move transition, a transition-override filter, Move Source, Move Source Swap, Move Value (video and audio variants), Audio Move, Move Action (video and audio variants), and two Windows-only filters, NVIDIA AR Move and Move DirectShow. **This stream PC has 3.2.1 installed (64-bit DLL dated 10 Feb 2026), in the legacy `C:\Program Files\obs-studio\obs-plugins\64bit\` location.** That is one version behind, and it predates the OBS 33 folder-structure support.

### Cited Findings
- **Latest release.** 3.2.2 is marked Latest on GitHub, dated 14 Nov; the forum updates tab lists it with no year. Its notes:
  - Adds setting-group support to the Move Action filter and support for the new OBS 33 folder structure.
  - Fixes rendering of Move filters, compiling for OBS 33, and Audio Move updating its setting only on change.
  - Fixes start delay breaking fade transitions, a crash when enumerating the tree off the graphics thread, and the edge position of rotated sources.
  - Fixes HDR being converted to SDR while the Move transition is active.
  - Sources: [GitHub releases](https://github.com/exeldro/obs-move-transition/releases); [forum updates](https://obsproject.com/forum/resources/move.913/updates).
- **Version history:**
  - 3.2.1 (10 Feb 2026): fixes invalid "from" positions in Move Source, a Move Source crash when a scene is removed, a UDP server crash, and an NVIDIA Move crash on OpenGL.
  - 3.2.0 (22 Nov 2025): "Requires OBS 31.1 or higher". Adds Canvas support to Move Action, Audio Move and NVIDIA Move.
  - Source: [forum updates](https://obsproject.com/forum/resources/move.913/updates).
- **Feature history:**
  - 3.1.0 (28 Sep 2024) added the Move Action "setting" action, the Move Action UDP action, and UDP triggers on Move filters.
  - 3.1.1 (23 Oct 2024) added websocket requests and websocket events to Move Action.
  - 3.1.3 (16 May 2025) added sRGB-off support, an option for filters to transition, and better clone matching.
  - 3.1.5 (16 Jul 2025) fixed Move transitions between disabled filters.
  - Source: [forum updates](https://obsproject.com/forum/resources/move.913/updates).
- **First release:** 28 Mar 2020 ([forum resource](https://obsproject.com/forum/resources/move.913/)).
- **Components registered in `obs_module_load`** ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)):
  - On every platform: `move_transition`, `move_transition_override_filter`, `move_source_filter`, `move_source_swap_filter`, `move_value_filter`, `move_audio_value_filter`, `audio_move_filter`, `move_action_filter`, `move_audio_action_filter`.
  - Windows only: `nvidia_move_filter` (only if NVIDIA AR loads) and `move_directshow_filter`.
- **Websocket vendor.** The plugin registers the obs-websocket vendor name **`"move"`** in `obs_module_post_load`. No `vendor_register_request` calls were found in the source read; the vendor is used to *emit* events from Move Action ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c); [move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)).
- **Cost and licence.** The plugin is free and open source on GitHub. Donations are optional, through GitHub Sponsors, Ko-fi, Patreon and PayPal ([README](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/README.md); [forum resource](https://obsproject.com/forum/resources/move.913/)).
- **What each component does:**
  - **Move transition:** moves and resizes sources that match between two scenes; unmatched items appear or disappear ([forum resource](https://obsproject.com/forum/resources/move.913/)).
  - **Move Transition Override filter:** per-scene or per-item overrides of the transition ([override source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition-override-filter.c)).
  - **Move Source:** animates a scene item's transform within a scene ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)).
  - **Move Source Swap:** two items trade places ([swap source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-swap-filter.c)).
  - **Move Value / Move Audio Value:** animate any numeric, colour or text setting of a source or filter ([value source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c)).
  - **Audio Move:** drives a transform, setting, visibility or filter from an audio level ([audio-move.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/audio-move.c)).
  - **Move Action / Move Audio Action:** fire OBS actions at start and end ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)).
  - **Move DirectShow:** animates webcam UVC controls ([directshow source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-directshow-filter.cpp)).
  - **NVIDIA AR Move:** needs NVIDIA Broadcast AR installed; it uses face landmarks ([forum resource](https://obsproject.com/forum/resources/move.913/)).
- **Installed copies on this PC** (local file check, 2026-11-20):
  - `C:\Program Files\obs-studio\obs-plugins\64bit\move-transition.dll` is FileVersion **3.2.1**, dated 10 Feb 2026.
  - A leftover `obs-plugins\32bit\move-transition.dll` is 3.1.5.
  - Data is in `C:\Program Files\obs-studio\data\obs-plugins\move-transition`.

### Inferences
- Update to 3.2.2 with its installer or zip, which now targets OBS 33's folder layout. Then confirm in OBS 33's plugin manager that only one copy of Move loads, and that it isn't flagged "Legacy". The 3.2.2 notes and issue #291 (below) suggest that legacy-path plugins are flagged in OBS 33 and won't load in OBS 34.
- The 32-bit copy is dead weight on 64-bit OBS. It does no harm, but it is a stale artefact.

### Gaps
- Exactly where the 3.2.2 Windows installer puts files was not verified. Issue #291 was still open with no maintainer reply when read, even though the 3.2.2 notes say OBS 33 folder structure was added.
- No explicit licence statement was found on the README or the forum page.
- No vendor *requests* were found. The `move` vendor appears to be event-emit only, but not every source file (for example the nvidia files) was read.

---

## The Move transition: matching, easing, curve, zoom, overrides, and what breaks matching

### Takeaway
The transition pairs each item in scene A with one in scene B by running 8 match rules in order; the first hit wins. In order: an override filter, the same source or exact name, clones, name-part rules, the same type with *identical settings JSON*, and three nested-scene rules. Matched items tween their position, scale, rotation, bounds and crop. Unmatched items fly or zoom in and out, or use a per-item sub-transition. Easing defaults to cubic ease-in-out. The Move Transition Override filter tunes all of this per item.

### Cited Findings
- **Match order.** `match_functions` runs 8 functions, first hit wins ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)):
  1. `match_item_by_override`
  2. `match_item_by_name`: the same source pointer, or `strcmp` on the names
  3. `match_item_clone`: `source-clone`, and StreamFX source mirror
  4. `match_item_name_part`
  5. `match_item_by_type_and_settings`: the same source type and identical settings JSON; skips scenes and groups
  6. `match_item_scene_same`
  7. `match_item_nested`
  8. `match_item_scene_match`
- **Nested scenes.** Rules 6–8 run only when **Nested Scenes** (`nested_scenes`, default true) is on, and only visible items are considered. Only items not yet paired can match ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)).
- **Name rules** (`name_part_match`, `name_number_match`, `name_last_word_match`):
  - "Contains": "Camera" matches "Test Camera 1 [Filtered]".
  - "Numbers removed from the end": "Camera 1" matches "Camera (2)".
  - "Last word removed": "Camera one" matches "Camera two".
  - Sources: [forum resource](https://obsproject.com/forum/resources/move.913/); [move-transition.h](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.h).
- **Matching limits.** Matching sources must have the same bounding-box type and alignment, and matching doesn't work in Studio Mode with duplicate sources enabled ([forum resource](https://obsproject.com/forum/resources/move.913/)).
- **Property groups** ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)):
  - **MatchName:** the three name toggles.
  - **MoveAll:** Nested Scenes; Cache Transitions (`cache_transitions`, reuses sub-transition instances); Switch Point (`switch_percentage`, 0–100%, default 50).
  - **MoveMatch:** easing, easing function, Transition, TransitionScaleType, curve.
  - **MoveIn / MoveOut:** easing, easing function, Zoom (0–200%), Position, Transition, curve.
- **Defaults** ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)):
  - Easing: `EASE_IN_OUT` with `EASING_CUBIC` everywhere.
  - In comes from the left edge (`POS_EDGE|POS_LEFT`); Out goes to the right edge.
  - Zoom 0, curve 0.
- **Easing** ([move-transition.h](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.h)):
  - Types: None (linear), In, Out, In-Out.
  - Functions: Quadratic, Cubic, Quartic, Quintic, Sine, Circular, Exponential, Elastic, Bounce, Back (from easings.net; see the [forum resource](https://obsproject.com/forum/resources/move.913/)).
  - Position flags: Center, Edge, Left, Right, Top, Bottom, Swipe.
- **Curve:** -2.0 to 2.0. 0 is a straight path; a positive value curves away from the canvas centre and a negative value toward it. It is implemented as a quadratic Bézier ([forum resource](https://obsproject.com/forum/resources/move.913/); [move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)).
- **Per-item Transition.** Each item can be given a regular transition, such as Fade. Without one, matched items switch at the Switch Point.
- **Scale types** ([forum resource](https://obsproject.com/forum/resources/move.913/)):
  - **Max only:** scales to the aspect ratio, up to the source's maximum size.
  - **Aspect:** always scales, keeping the aspect ratio.
  - **Stretch:** scales and stretches to the transition size.
- **Duration.** The transition uses OBS's own transition duration, `obs_frontend_get_transition_duration()` ([move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)).
- **Override filter placement.** The Move Transition Override filter can go on a **scene** (pick one of its items via `source`) or directly on a **source**. Its settings ([override source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition-override-filter.c)):
  - **MoveMatch group:**
    - `match_source`: an editable list, so you can type the name of the item to pair with, forcing a match across different names.
    - Start/end delay "from" and "to", as a % of the transition (-1 = no override).
    - Easing, easing function, Transition, scale type, and a curve override.
    - `start_move_match_from` / `_to`: the name of a Move filter to start when the match happens.
  - **MoveIn / MoveOut groups:** delays, easing, Zoom (NoOverride/No/Yes), Position, Transition, curve, and `start_move_match_in` / `_out` (start a Move filter).
  - **Lookup order:** the transition looks for the override on the parent scene first, then on the source.
- **Rename gotcha.** A rename handler updates the override filter's `source` on rename but **not** `match_source`, so a forced match silently breaks if the source is renamed ([override source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition-override-filter.c)).
- **Open matching and transition bugs:**
  - [#287](https://github.com/exeldro/obs-move-transition/issues) (Oct 2026): an override with fade plus start delay "still doesn't work". 3.2.2 lists "fix start delay breaking fade transitions", so it may be fixed.
  - #276: fading transitions fail intermittently.
  - #271: the Move Transition audio crossfade doesn't work.
  - #255: unexpected zoom with zoom at 0% in 3.x.
  - #267: a source's size changes mid-transition when using an alternate canvas resolution.
  - #292 (Oct 2026): a source shows in Preview but not in Program.
  - Source: [GitHub issues](https://github.com/exeldro/obs-move-transition/issues).
- **Older crash pattern.** Forum threads report crashes when removing Move filters with the filter window open (the developer suggested deleting with the Delete key instead) and when switching scene collections, plus conflicts with the StreamElements plugin ([forum thread](https://obsproject.com/forum/threads/move.117568/page-59)). Issue #252 (May 2025) is a crash with the StreamElements Multistream plugin ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)).

### Inferences
- **The surest way to make an overlay or camera glide between two scenes is to use the same source** (add the existing source, not a copy) in both scenes. Two browser sources with different URLs (for example `/o/scoreboard` and `/o/scoreboard/players`) won't match by settings. They match only by name rule or a `match_source` override; without one, one flies out while the other flies in.
- Two *separate* browser sources with byte-identical settings (the same URL, width, height and CSS) **will** match by rule 5 even if their names differ.
- Groups and nested scenes: with Nested Scenes on (the default), a nested scene that is in both scenes is matched as a unit. Items inside different nested scenes can also be matched through the nested rules.
- The Switch Point (50%) is when a matched item that has no per-item transition flips from A's version to B's. For a browser source that is the same source this doesn't matter. For two different sources that are matched, the content cut happens mid-move.

### Gaps
- What "Cache Transitions" costs or saves in practice wasn't measured or documented.
- Whether `start_move_*` names can point at filters on other sources wasn't fully traced. The code looks on the scene first, then on the source.

---

## Move Source filter (and Move Source Swap): settings, triggers, chaining, hotkeys

### Takeaway
Add Move Source to a **scene or group**, pick an item, and set a target transform. Use Get Transform, or type a transform line; each field can be absolute or relative (+ − × ÷). It then animates with its own duration, delays, easing, curve and visibility, order, media and audio actions. It starts on any of about 17 triggers: hotkey, Show/Hide/Activate/Enable, media start/end, a Move transition event, a UDP packet, and more. It can run other moves at the same time, chain to a next move, or reverse itself.

### Cited Findings
- **Properties** ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)):
  - **Source:** a scene item in the parent scene or group.
  - **General:** Start Delay and End Delay (ms); Custom Duration (default 300 ms, otherwise the OBS transition duration); Easing and Easing Function (default ease-in-out cubic).
- **Transform** ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)):
  - A one-line text field (`transform_text`, for example `pos: x 257.0 y 789.0 rot: 0.0 scale: …`) that is parsed with sscanf. A malformed line is rejected and regenerated.
  - **Get Transform** captures the item's current pos, rot, scale, bounds and crop as absolute values.
  - **Transform Relative** resets every field to neutral relative values.
  - Each field has a sign: blank = absolute, `+ - * /` = relative.
  - Crop has its own L/T/R/B fields. Curve is -2 to 2 (a Bézier path).
- **Visibility & order** ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)):
  - Change Visibility: Show, Hide or Toggle, each at Start, End, Start+End or Midpoint.
  - Change Order: relative or absolute, at Start, Midpoint or End; Order Position from -1000 to 1000.
- **Media and audio actions** ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c)):
  - **Media Action** (only for controllable media sources), at Start and at End: Play, Pause, Stop, Restart, Next, Previous, Play From, Pause At. The time is in ms, and a negative time counts back from the end.
  - **Mute Action:** mute or unmute at Start, Midpoint or End, or Mute/Unmute During.
  - **Audio Fade:** 0–100% target volume, interpolated over the move.
- **Triggers** ([move-source-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-filter.c); [move-transition.h](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.h)):
  - **Start Trigger options:**
    - None, which means start it by hotkey, by Next Move, or with the Start button.
    - Activate, Deactivate, Show, Hide, Enable: events on the *filter's parent*.
    - Source Activate, Source Deactivate, Source Show, Source Hide: events on the *target item*.
    - Media Started, Media Ended.
    - Load.
    - Move Match, Move In, Move Out: fired by the Move transition.
    - UDP.
  - **Stop Trigger:** the same list minus Load.
- **Chaining** ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)):
  - Simultaneous Move: start another Move filter on the same parent at the same time.
  - Next Move: None, **Reverse**, or any sibling Move filter.
  - Next Move On: **End** (runs automatically when this move finishes) or **Hotkey** (each press of this filter's hotkey steps through the chain).
  - Reverse plays the move back from the end state, so A → Reverse on Hotkey makes a toggle.
- **Hotkeys** ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)):
  - Every Move filter registers a source hotkey named after the filter, and a second one named `"<filter> Hold"`.
  - **Hold** starts the move on press. On release it jumps the elapsed time to the end, so the move completes.
  - The hotkeys appear under the parent source in Settings → Hotkeys.
- **"Enabled match moving"** (`enabled_match_moving`, default **true**) ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)):
  - The filter's enabled state mirrors whether it is moving: enabling it starts the move, and it disables itself when the move ends.
  - Separately, Start Trigger = Enable starts the move when the filter is enabled.
  - Starting a move by other means re-enables the filter if `enabled_match_moving` is set.
- **UDP trigger** ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)):
  - Port 1–65535, default **3000**. One listener thread per port, bound to `INADDR_ANY`.
  - A filter fires when the received packet string equals its `UdpPacket` exactly, or on any packet if that field is blank.
  - Start and stop each have their own port and packet.
- **Source-swap workflow (forum).** Put the item in the enlarged position and click Get Transform, then move it back. Set Next Move = Reverse and bind a hotkey; one key then zooms in and out ([forum post](https://obsproject.com/forum/threads/move.117568/post-616659)). A user reports that a relative zoom only behaved with "Next Move Reverse with Hotkey", and that a relative zoom can drift off-centre ([forum search results](https://obsproject.com/forum/threads/move.117568/page-56)).
- **Move Source Swap** ([swap source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-source-swap-filter.c)):
  - Scenes and groups only. It takes two items, and each animates to the other's position, rotation, scale and crop.
  - Stretch (also swaps bounds and size) and Curve options.
  - Visibility, Order and Mute swaps at Start, End or Midpoint, plus Audio Fade.
  - The same triggers and chaining as Move Source.
- **Open Move Source bugs** ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)):
  - #288 (Oct 2026): a visibility-only Move Source never disables itself on the program scene.
  - #254: OBS crashes with Move Source filters.
  - #253: the Move "Show transition" doesn't fire when a Move Source changes visibility.

### Inferences
- Because Move Source lives on the *scene*, one scene can hold a whole library of named camera shots ("Zoom P1 cam", "Zoom P2 cam", "Game full", "Game corner"), each its own hotkey and each its own enable/UDP target.
- A Move Source captures its start state at the moment it starts, so moves from any current state work. Absolute targets are therefore safer than relative ones for repeated presses, because relative ones accumulate.

### Gaps
- Whether "Load" fires on scene-collection load or on filter creation wasn't confirmed; no handler was seen in move-filter.c.
- The UDP listener binds to every interface; no source states whether it can be restricted to localhost.

---

## Move Value, Move Audio Value, Audio Move, Move Action, Move DirectShow

### Takeaway
- **Move Value** tweens any int, float, colour, colour+alpha or text setting of its parent source, or of a sibling filter. Its modes are Single Setting, Settings (many at once), Random, Add, and **Typing** (a typewriter effect on text).
- **Audio Move** turns a live audio level into a transform, setting, visibility or filter-enable, through `output = factor × level + base`.
- **Move Action** fires OBS actions, including any obs-websocket request or a custom vendor event, at the start and end of a "move". That makes it a trigger and sequencing glue.
- **Move DirectShow** tweens a real webcam's UVC pan, tilt, zoom, focus, exposure and image settings.

### Cited Findings
- **Move Value target.** It acts on its parent, or on a named filter on the same parent (`filter`) ([value source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c)).
- **Move Value modes** (`move_value_type`) ([value source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c); [move-transition.h](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.h)):
  - **0 Single Setting:** the current value → the entered value.
  - **1 Settings:** many properties at once; "Get Values" fills them in.
  - **2 Random:** a random end value between a min and a max.
  - **3 Add:** start + offset; per channel for colours.
  - **4 Typing:** text only. It deletes back to the common prefix, then types the new text.
- **Move Value types and formats** ([value source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c)):
  - Supported types: int, float, colour, colour-alpha and text. A text setting holding a number can be tweened with a format: Decimals, a printf Float format, or strftime Time. Typing works on strings.
  - **Booleans are not supported.**
  - Volume and balance are special-cased for audio inputs.
  - "Get Value" reads the current value in.
- **Move Value bugs.** Open issue #256: Add mode keeps adding while the key is held ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)). 3.1.2 fixed "get value" not updating ([forum updates](https://obsproject.com/forum/resources/move.913/updates)).
- **Move Audio Value** is the same filter registered with the `OBS_SOURCE_AUDIO` flag, so it can sit on audio-only sources ([value source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-value-filter.c)).
- **Audio Move** ([audio-move.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/audio-move.c)):
  - **Input:** a volume meter on its own parent source, channel 0 only. Meter types: Magnitude, Peak Sample, Peak True, Input Peak Sample, Input Peak True. Easing (0–99.99) is exponential smoothing.
  - **Value actions:**
    - Transform: PosX/Y, Rotation, Scale/ScaleX/Y, BoundsX/Y, Crop L/T/R/B, Crop Horizontal/Vertical, on a `canvas`/`scene`/`sceneitem`.
    - Setting: any numeric property of a source or filter.
    - Source Visibility.
    - Filter Enable.
  - **Output:** `factor` (default 1000) × level + `base_value`. Threshold (0–100%) with Threshold Actions: Enable/Disable Over/Under, plus combinations.
- **Audio Move bugs** ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)):
  - #273: Move audio filters stop working after an OBS restart.
  - #278: Audio Move ignores the sync offset.
  - #283: a DShow cam targeted by Audio Move, with Advanced Masks applied, enters an endless settings loop and goes black.
  - #259: Audio Move causes a webcam problem after OBS 31.1.2.
  - #249: a negative factor doesn't reset to the base value.
- **Move Action actions** (`action` at start, `end_action` at end) ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)):
  - **FrontendAction:** start or stop streaming, recording or the virtual cam; pause or unpause recording; start, stop or **save the replay buffer**; turn Studio Mode on or off; take a screenshot.
  - **SourceVisibility:** show, hide or toggle an item, on a canvas and scene.
  - **SourceMute.**
  - **SourceAudioTrack.**
  - **SourceHotkey** and **FrontendHotkey:** press any hotkey.
  - **FilterEnable:** enable, disable or toggle.
  - **Setting:** set a source's or filter's property to a fixed value.
  - **UdpPacket:** send to a host and port; defaults 127.0.0.1:3000, packet `move-action`.
  - **WebsocketRequest:** call any obs-websocket request name with JSON `data`.
  - **WebsocketEvent:** emit a vendor event with JSON `data`.
- **Move Action duration and triggers.** Duration is Custom, Transition, or Infinite. Triggers and chaining are the same as the other Move filters. The audio variant is `move_audio_action_filter` ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)).
- **There is no separate "switch scene" action**, but WebsocketRequest can call `SetCurrentProgramScene` ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c)).
- **Move DirectShow** ([directshow source](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-directshow-filter.cpp)):
  - Windows only. Picks a video device and drives `IAMCameraControl` (Pan, Tilt, Roll, **Zoom**, Exposure, Iris, **Focus**) and `IAMVideoProcAmp` (Brightness, Contrast, Hue, Saturation, Sharpness, Gamma, White Balance, Backlight Compensation, Gain).
  - Modes: Single, Settings, Random, Add.
  - Runs on a worker thread and only calls Set when a value changes.

### Inferences
- Move Value on a filter's setting is how to animate effects: Color Correction's opacity, saturation or gamma, a blur, a crop, a sharpen, or a Composite Blur radius. A text source's number can count up.
- Move Action with `WebsocketEvent` is how OBS can *tell an external app* that a Move happened. A client subscribed to Vendors events receives `VendorEvent{vendorName:"move", eventType:<your name>, eventData}`.
- Move DirectShow only helps with a USB camera that exposes UVC zoom and pan. Most fixed webcams expose only digital or no zoom, and a capture card exposes none.

### Gaps
- Move Action's `WebsocketRequest` runs the request inside OBS; how it reports a request's response or failure wasn't found.
- No benchmark was found for the per-frame cost of Move Value, Move Source or Audio Move. The NVIDIA AR Move issues (#262, #264) concern GPU-heavy AR effects, not the plain filters ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)).

---

## External control: hotkeys, obs-websocket, UDP, Advanced Scene Switcher

### Takeaway
There are four ways in:
1. **The filter's own hotkey.** obs-websocket's `TriggerHotkeyByName` reaches it too.
2. **Enabling the filter.** With the default `enabled_match_moving`, or Start Trigger = Enable, `SetSourceFilterEnabled(true)` starts the move.
3. **A UDP packet** to the filter's port (default 3000). This needs no websocket at all.
4. **A Move transition or another Move filter** (Next or Simultaneous Move, Move Match/In/Out triggers).

**Avoid rewriting a Move Source's transform over websocket and then starting it.** Issue #269 shows the new settings don't take until the filter is opened in the UI. Pre-build fixed filters and only start them.

### Cited Findings
- **Enabling starts a move** ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)):
  - In `move_filter_tick`, when a filter goes from disabled to enabled and either `start_trigger == Enable` or `enabled_match_moving` is set, `move_filter_start` runs.
  - With `enabled_match_moving`, disabling it stops the move, and the filter disables itself when the move ends.
- **Issue #269** (25 Feb 2026, open, on 3.2.1 and OBS 32.0.4) ([issue #269](https://github.com/exeldro/obs-move-transition/issues/269)):
  - `SetSourceFilterSettings` on a Move Source's `transform_text`, followed by enabling it over websocket, does nothing until the filter is viewed in the OBS filter UI.
  - With two filters modified, only the one selected in the UI fired.
  - There is no maintainer response and no workaround besides opening the UI.
  - Older forum reports describe the same behaviour ([forum thread](https://obsproject.com/forum/threads/move.117568/page-68)).
- **Hotkey names.** Each Move filter's hotkeys are source hotkeys named after the filter (plus `"<filter> Hold"`) ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c)).
- **UDP triggers** (since 3.1.0) listen on a configurable port, default 3000. The packet text selects which filter starts or stops; one port can serve many filters with different packet strings ([move-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-filter.c); [forum updates](https://obsproject.com/forum/resources/move.913/updates)).
- **Move Action's websocket hooks.** Move Action can itself call obs-websocket requests and emit vendor events on vendor `move` (since 3.1.1) ([move-action-filter.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-action-filter.c); [move-transition.c](https://raw.githubusercontent.com/exeldro/obs-move-transition/master/move-transition.c)).
- **Stopping loops.** To stop a chained loop, disable the filter that is currently active, or all the filters in the loop ([forum search summary](https://obsproject.com/forum/threads/move.117568/page-68)).

### Inferences
- From the Node app, either of these is the simplest reliable trigger:
  - **obs-websocket:** `SetSourceFilterEnabled { sourceName: "<scene>", filterName: "<move filter>", filterEnabled: true }`. Leave `enabled_match_moving` on, so the filter disables itself at the end and is ready to fire again.
  - **UDP:** `dgram.createSocket('udp4').send('zoom-p1', 3000, '127.0.0.1')`.
- `TriggerHotkeyByName` also works, but hotkey names are global, and a renamed filter changes its hotkey name.
- Advanced Scene Switcher can toggle filters or press hotkeys, so it can start Move filters the same way. Its exact Move integration wasn't researched here.
- To send data the other way, add a Move Action with a `WebsocketEvent` at start or end (or chain one with Simultaneous Move). The app then knows when a camera move started or finished, and can time an overlay's CSS entrance to it.

### Gaps
- Advanced Scene Switcher's specific Move integration (if any beyond filter toggles and hotkeys) was not checked.
- Whether issue #269 also affects Move Value's `setting_*` keys changed over websocket is untested. Assume yes, and avoid it.

---

## Compatibility with OBS 33.0.1 on Windows, limitations, and performance

### Takeaway
3.2.2 is the build that targets OBS 33: it compiles against it and supports the new plugin folder layout. 3.2.1 (installed here) predates both. Issues #290 and #291 (Oct 2026) say OBS 33 flags legacy-path plugins and OBS 34 won't load them.

Known weak spots:
- Audio Move filters, especially combined with DShow cameras and masks.
- Studio Mode.
- Websocket-edited settings.
- Fade sub-transitions with start delays (fixed in 3.2.2 per its notes).

### Cited Findings
- **OBS 33 path issues** ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues); [issue #291](https://github.com/exeldro/obs-move-transition/issues/291)):
  - #291 (24 Oct 2026): OBS 33's plugin manager flags plugins in old paths as "Legacy", and "plugins in legacy locations will not be loaded at all" from OBS 34.0.
  - The new Windows layout is `C:\ProgramData\obs-studio\plugins\<plugin>\<plugin>.dll` + `data\`.
  - #290 says the same about OBS 34.
  - The obsproject.com KB article "legacy-plugin-locations" is cited.
- **Fixes and requirements.** 3.2.2 adds "new folder structure for OBS 33" and fixes compiling for OBS 33 ([forum updates](https://obsproject.com/forum/resources/move.913/updates)). 3.2.0+ requires OBS 31.1+ ([GitHub releases](https://github.com/exeldro/obs-move-transition/releases)).
- **Studio Mode.** Issue #274 (Apr 2026): a total system crash when turning Studio Mode on ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)). Matching doesn't work in Studio Mode with duplicate sources ([forum resource](https://obsproject.com/forum/resources/move.913/)).
- **HDR.** Before 3.2.2, HDR content was converted to SDR while the Move transition was active ([GitHub releases](https://github.com/exeldro/obs-move-transition/releases)).
- **Clipper and Audio Move webcam bugs.** #260: a webm Media Source flickers when Audio Move changes its speed. #259: a webcam breaks after OBS 31.1.2 with Audio Move ([GitHub issues](https://github.com/exeldro/obs-move-transition/issues)).

### Inferences
- Updating from 3.2.1 to 3.2.2 is worthwhile on OBS 33. Do it on a non-event day and re-check every scene's Move filters afterwards; 3.2.2 also changes Move filter rendering ("fix rendering of move filters").
- The Move transition renders both scenes' items at once, as plain OBS transitions do. Every browser source in both scenes is active during it, so a browser source set to shut down when not visible restarts on scenes it enters. The app's OBS health check (an overlay that never connected after 15s) is unaffected, but a reload mid-transition shows a blank frame. Keep "Shutdown source when not visible" **off** on overlays that Move into a scene.

### Gaps
- No published performance numbers. Whether 3.2.1 loads normally (just flagged) on OBS 33.0.1 wasn't confirmed from a source; it is installed and presumably loading.

---

## Tutorials and creative examples

### Takeaway
There is no official manual beyond the forum page. The best references are the forum resource page (with its linked videos), the forum's main "Move" thread (70+ pages of worked answers from Exeldro), and the source code. Common creative patterns:
- "Stingers" made from Move transitions alone, with matched layout pieces sliding.
- A hotkey Move Source zoom on the cam, with Next Move = Reverse.
- Chained Move Source loops.
- Text "typing" with Move Value.
- Audio-reactive sources (bouncing avatars) with Audio Move.

### Cited Findings
- **Zoom recipe.** Get Transform in the zoomed position, move back, set Next Move = Reverse, bind a hotkey ([forum post](https://obsproject.com/forum/threads/move.117568/post-616659)).
- **Moving without switching scenes.** The forum resource page links a video for moving sources without changing scene, and lists Move Source's trigger options ([forum resource](https://obsproject.com/forum/resources/move.913/)).
- **Discussion thread.** The main thread is [obsproject.com/forum/threads/move.117568](https://obsproject.com/forum/threads/move.117568/page-68). The developer asks for an OBS log and crash dump on crash reports ([forum thread](https://obsproject.com/forum/threads/move.117568/page-59)).
- **Review.** One forum review calls it "one of the best plugins you can get for OBS, allows for much more dynamic activities" ([review](https://obsproject.com/forum/resources/move.913/review/3417)).

### Inferences — ideas for this Melee stream (complementing the app's own CSS/JS motion)

The guiding rule: the app's overlays already animate *their own content*, so Move should own **the frame**. That means where sources sit, cameras, the game capture, and what happens between scenes. Each idea's trigger below fits the app's existing obs-websocket connection: `SetSourceFilterEnabled` on pre-built filters, or a UDP packet to 127.0.0.1:3000.

1. **Make Move the default scene transition between Gameplay, Break, Bracket, Casters and Highlights.**
   - Use the *same* game-capture, player-cam and caster-cam sources in every scene, so they glide and resize between layouts instead of cutting. For example, the game shrinks into the Break scene's corner and the cams grow into the Casters scene.
   - Give each browser overlay that exists in only one scene a per-item **Fade** transition, or Position = none with zoom off, via a Move Transition Override on that scene. The overlay's own CSS entrance then plays undisturbed instead of the overlay flying in from the left edge, the default.
   - Use `match_source` to pair layout plates that differ between scenes, for example the gameplay frame and the break-scene frame.
2. **Player-cam "zoom to player" shots.**
   - Put Move Source filters on the Gameplay scene: "P1 cam big", "P2 cam big", and "cams reset". Use absolute transforms from Get Transform, with Next Move = Reverse on Hotkey for toggles.
   - Fire them from the dock: the app sends `SetSourceFilterEnabled`, or a UDP packet, at a game end, during the handshake, or on a "hype" key.
   - Don't push new transforms over websocket (issue #269).
3. **Switch Sides moves the cams too.** A Move Source Swap filter on the scene with the left and right player-cam items, with a curve of about 0.3 for an arc. The app fires it when the store's `sides-switched` fires, so the cams physically trade places in step with the scoreboard flip.
4. **The stats popup gets room to breathe.**
   - When `statsShot` goes up, enable a Move Source that pushes or scales the game capture aside, plus a Move Value on a Color Correction filter on the game capture that dims or desaturates it.
   - When it comes down, enable their Reverse.
   - Today the popup draws over the game; this frames it instead.
5. **The Highlights scene.**
   - On the VLC/ffmpeg media source, add Move Source filters with Start Trigger = **Media Started**, which scales the clip in, and **Media Ended**, which pulls it out.
   - Optionally use Move Action's FrontendAction or `WebsocketEvent` on Media Ended, so the app knows a clip finished.
   - This complements `auto_replays.py` without code.
6. **Hands-free break transitions.** Use a Move Action (Duration Infinite or Custom) with Start Trigger = Activate on the Break scene to emit `WebsocketEvent` "break-on". The dock and app then learn that the operator went to break. Subscribe the app's obs client to Vendors events.
7. **Speaking indicators for casters.** Put Audio Move on each caster mic, driving a SourceVisibility threshold on a "speaking" highlight image, or a slight Scale on that caster's cam. This is for things the browser overlay can't hear. Caveats: issue #273 (Move audio filters stop after a restart, so check after boot) and issue #283 (don't target a DShow cam that has Advanced Masks).
8. **Physical camera moves.** If the player cams are UVC cameras with optical zoom or pan, use Move DirectShow for a slow push-in on the winner at game end. A capture-card cam can't do this.
9. **Safety for the operator.**
   - Keep `enabled_match_moving` on, so filters reset themselves.
   - Don't use Studio Mode with duplicate sources while relying on Move matching.
   - Re-test after updating to 3.2.2. It is the OBS 33-structured build, and OBS 34 is expected to drop legacy-path plugins.
