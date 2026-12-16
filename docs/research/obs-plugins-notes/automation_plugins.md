# OBS automation and production-control plugins: Advanced Scene Switcher, Transition Table, Downstream Keyer, StreamUP / Scene as Transition, Quick Access Utility / Source Dock, Stream Deck

Research date: 2026-11-20. Target: OBS 33.0.1 on Windows, a Melee tournament stream driven by a Node app over obs-websocket. Where a claim comes from reading plugin source on GitHub `master`, the source file is cited, and behaviour may differ from the user's installed build.

## Advanced Scene Switcher (ASS): version, OBS compatibility, modules, macro engine, conditions, actions, variables, performance, pitfalls

### Takeaway
ASS 1.37.2 (released 1 Nov 2026) is current. It needs OBS 31.1.1 or newer, and from 1.37.0 the Windows zip ships separately for OBS 33 and later, so install 1.37.2 with the installer.

Everything in ASS is a macro. Conditions are evaluated top to bottom, left-associative, every 300 ms by default. Actions run on one of four "trigger modes": always, only when the result changes, when any condition changes, or when any condition rises.

Its most useful pieces for this setup are:
- the vendor-request entry points: an external app can send a message, run a named macro directly, or set variables;
- the Video (OpenCV) condition;
- streaming, recording and replay-buffer state conditions;
- duration modifiers ("for at least N s");
- per-macro docks and pause hotkeys.

### Cited Findings

**Version, compatibility, packaging**
- Latest release is **1.37.2 (01 Nov 2026)**, a hotfix: Arabic translation, plus fixes for "plugin loading after OBS auto-updates", crashes during OBS shutdown and settings import, and locale mistakes. — [ASS releases](https://github.com/WarmUpTill/SceneSwitcher/releases)
- **1.37.0 (28 Oct 2026)** added:
  - undo/redo for macros (can be disabled on the General tab);
  - prompting for input on macro import, with "replaceable" values on export;
  - a "Now Playing" condition (Windows only);
  - a "Create source" action;
  - nested macro groups;
  - new Variable action options (current/previous/preview scene, date/time, Unix timestamp, JSON array length);
  - an Audio condition check for a source on a specific audio track;
  - a "Mono" option for Play audio.

  — [ASS releases](https://github.com/WarmUpTill/SceneSwitcher/releases)
- **Packaging change for OBS 33:** "the `windows-x64.zip` is for OBS 33 and newer, while OBS 32 and older need the `-obs32` zip archives. The installer supports both OBS 32 and 33." — [ASS releases](https://github.com/WarmUpTill/SceneSwitcher/releases)
- Minimum OBS for 1.33 through 1.37.2 is **OBS 31.1.1**. — [ASS releases](https://github.com/WarmUpTill/SceneSwitcher/releases), [releases page 2](https://github.com/WarmUpTill/SceneSwitcher/releases?page=2)
- Feature timeline, useful for checking what a given install supports:
  - **1.32.8**: obs-websocket vendor requests to run macros and set variables remotely; Stream Deck key-down detection fixed.
  - **1.32.9**: replaced "Perform actions only on condition change" with a "Perform actions → only when result changes" mode family; added a setup wizard.
  - **1.33.0/1.33.1**: HTTP *condition* (HTTP requests into ASS trigger macros), Source interaction action, Play audio file action, recording chapters, T-Bar control, "Get macro info" action.
  - **1.34.0/1.34.1 (May)**: Macro Schedule tab; a "Run macro" option in the Macro action that evaluates the target's conditions; macro properties mapped directly to variables; a "Keep source active" option for Game Capture and Video conditions; export selection of variables and action queues.
  - **1.35.1 (Jul)**: Scene item visibility can wait for its transition to finish; Wait action can wait for a variable to change; colour support in the Video condition; JSON value extraction.
  - **1.36.1 (Aug)**: Speech Recognition condition (whisper.cpp, bundled "tiny" model); Loop action; "Clone variable context" for action queues; pause/unpause in the macro context menu.

  — [releases](https://github.com/WarmUpTill/SceneSwitcher/releases), [releases page 2](https://github.com/WarmUpTill/SceneSwitcher/releases?page=2)
- Linux Flatpak id: `com.obsproject.Studio.Plugin.SceneSwitcher`. Windows and macOS should use the installers. — [ASS README](https://github.com/WarmUpTill/SceneSwitcher)

**Module layout (from the repo tree)**
Each optional module is a separate plugin directory under `plugins/`:

| Module | Conditions | Actions | Other |
|---|---|---|---|
| `base` | most of the core list | most of the core list | |
| `http` | `macro-condition-http` | `macro-action-http` | `http-server` |
| `midi` | condition | action | |
| `mqtt` | condition | action | MQTT tab, topic selection |
| `now-playing` | condition | | |
| `openvr` | condition | | |
| `schedule` | | | Macro Schedule tab |
| `scripting` | script condition, inline script condition | script action, inline script action | |
| `speech` | condition | | |
| `stream-deck` | condition | | |
| `twitch` | condition | action | chat connection |
| `usb` | condition | | |
| `video` | OpenCV video condition | | |

Macro, Variable, Queue and Temp-var conditions, and the Macro, Loop, Queue and Variable actions, live in `lib/macro/`. — [repo tree](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins), [lib/macro](https://github.com/WarmUpTill/SceneSwitcher/tree/master/lib/macro)

**Condition types**
From `plugins/base` and the module files: Audio, Clipboard, Cursor, Date, Display, File, Filter, Folder (watch), Game capture, Hotkey, Idle, Media, OBS stats, Plugin state, Process, Profile, Recording, Replay buffer, Run, Scene order, Scene transform, Scene visibility, Scene, Screenshot, Slideshow, Source, Streaming, Studio mode, Timer, Transition, Virtual cam, Websocket, Window.

Modules add HTTP, MIDI, MQTT, Now Playing, OpenVR, Script / Inline script, Speech, Stream Deck, Twitch, USB and Video. `lib/macro` adds Macro, Queue, Temp var and Variable. — [plugins/base listing](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins/base); wiki list of 39 conditions on [Macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macros)

**Action types**
From `plugins/base`: Audio, Clipboard, Create source, File, Filter, Hotkey, HTTP (legacy), Log, Media, OBS settings, OSC (Open Sound Control), Play audio, Plugin state, Profile, Projector, Random, Recording, Replay buffer, Run (program), Scene collection, Scene lock, Scene order, Scene switch, Scene transform, Scene visibility, Screenshot, Sequence, Source interaction, Source, Streaming, Studio mode, System tray notification, Timer, Transition, Virtual cam, Wait, Websocket, Window.

Modules and `lib/macro` add HTTP, MIDI, MQTT, Script, Twitch, Loop, Macro, Queue and Variable (basic, group, input, JSON, macro, math, scene, string and time variants). — [plugins/base listing](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins/base), [lib/macro](https://github.com/WarmUpTill/SceneSwitcher/tree/master/lib/macro)

**Evaluation model**
- Default check interval is **300 ms**: `constexpr auto default_interval = 300;`. Startup behaviour defaults to `PERSIST`, and cooldown is off by default (`enableCooldown = false`). — [lib/switcher-data.hpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/switcher-data.hpp)
- The main thread sleeps `interval + linger − time the last iteration took`, waking early on a scene change or stop. If the computed sleep is under 1 ms it logs (verbose only) "detected busy loop - refusing to sleep less than 1ms" and sleeps 10 ms. Paused switching skips the iteration. — [lib/advanced-scene-switcher.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/advanced-scene-switcher.cpp)
- The General tab says a lower check interval is more responsive but costs more resources. Match behaviour (cooldown, idle switching) and Priority are mainly for the legacy non-macro tabs and should be left at their defaults when you use macros. Thread priority is for scheduling problems only. — [General tab overview](https://github.com/WarmUpTill/SceneSwitcher/wiki/General-tab-overview)
- Macros run "from the top to the bottom of the macro list". Conditions are checked top to bottom: Scene, File, Audio evaluates as `(((Scene) or File) and Audio)`. — [FAQ](https://github.com/WarmUpTill/SceneSwitcher/wiki/FAQ), [Macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macros)
- Per-macro "short-circuit evaluation" and "check conditions in parallel" flags exist (`useShortCircuitEvaluation`, `checkConditionsInParallel`), with defaults for new macros set globally. — [lib/macro/macro.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro.cpp)
- **Action trigger modes** (`ActionTriggerMode` in `macro.cpp`):
  - `ALWAYS`: actions run every interval while the result holds.
  - `MACRO_RESULT_CHANGED`: run only when the overall result flips. This is the old "only on change"; an old setting loads into this mode.
  - `ANY_CONDITION_CHANGED`
  - `ANY_CONDITION_TRIGGERED`: a rising edge on any condition.

  The else-actions run when the result is false, under the same mode. — [lib/macro/macro.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro.cpp)
- Wiki rationale for "only on change": actions don't immediately re-apply, so the operator can manually override. The example mutes and unmutes a mic only when switching to or from a BRB scene. — [Macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macros)
- **Re-entrancy:** if a macro's previous actions are still running, the new run is skipped ("Macro %s already running"). The exception is the `stopActionsIfNotDone` option, which stops the old run and restarts. "Run in parallel" runs actions on an async thread, so long Wait or Sequence actions don't block other macros. — [lib/macro/macro.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro.cpp), [Macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macros)
- "Skip execution on startup" is honoured on the first interval (`IsFirstInterval() && m->SkipExecOnStart()`). — [lib/macro/macro.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro.cpp)

**Duration modifiers** (the clock icon on a condition)
- **For at least X**: true only after the state has held continuously for X.
- **For exactly X**: true at the single moment X is reached.
- **For at most X**: true for the first X after the state starts.
- **Within the last X**: stays true for X after the state ends.
- Caveat: conditions are sampled once per interval, so blips between ticks can be missed.

— [Macro duration modifiers](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-duration-modifiers)

**Pausing**
- A paused macro's conditions are not evaluated. The wiki recommends pausing heavy conditions such as Video when they aren't needed.
- Three ways to pause:
  - the checkbox next to the macro's name;
  - per-macro pause/unpause/toggle hotkeys, enabled in the macro's settings and bound in OBS Hotkeys;
  - the Macro action (pause/unpause/toggle other macros, or the macro itself).

— [Pausing macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Pausing-macros)

**Docks**
- A macro can register a dock to "control the state of a given macro or run it manually". Unticking "Is standalone dock" and naming a dock window groups several macros into one dock. Grouped macro docks arrived in 1.32.2. — [Macro docks](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-docks), [releases page 2](https://github.com/WarmUpTill/SceneSwitcher/releases?page=2)
- 1.32.3 added a dockable Variables tab with search. — [releases page 2](https://github.com/WarmUpTill/SceneSwitcher/releases?page=2)

**Variables**
- Each variable has a name, a starting value, and a shutdown behaviour: discard, save and restore, or reset to a set value.
- Variables can be used:
  - in scene, scene item and source selectors;
  - in text fields as `${variable name here}`;
  - in most numeric fields (a non-number reads as 0.0);
  - as declared input variables of a macro run through the Macro action.
- The Variable condition checks equals, empty, number equals, less/greater, has changed, and more.
- Operations include set, append, append another variable, increment and decrement, plus the math, string, JSON, time and scene sub-actions.

— [Variables](https://github.com/WarmUpTill/SceneSwitcher/wiki/Variables), [lib/macro listing](https://github.com/WarmUpTill/SceneSwitcher/tree/master/lib/macro)
- **Macro properties (temp vars)** are "temporary values available in the context of a macro depending on what types of conditions and actions are being used", for example Current scene, Previous scene, and HTTP status code. — [Macro properties](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-properties)

**Video (OpenCV) condition**
- Check types (enum in source): `MATCH`, `DIFFER`, `HAS_CHANGED`, `HAS_NOT_CHANGED`, `NO_IMAGE`, `PATTERN`, `OBJECT_CASCADE`, `BRIGHTNESS`, `OCR`, `COLOR`. Brightness sets a `brightness` temp var. Colour sets `color` (average) and `dominantColor` temp vars. A throttle option (`throttleEnabled`, `throttleCount`) skips checks, and `keepActive` keeps the source rendering. — [plugins/video/macro-condition-video.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/video/macro-condition-video.cpp)
- Wiki semantics:
  - Exact match needs every pixel to match, and a resolution mismatch is always false.
  - "Has not changed" can drive a switch after a period with no change.
  - "Has no output" means 0×0; black does not count. The Source condition is cheaper for dimension checks.
  - "Matches pattern" uses a similarity threshold slider and a "Show match" preview; "use alpha as mask" allows non-rectangular patterns.
  - "Contains object" uses Haar cascades.
  - "Contains text" (OCR) bundles English only.
  - Area selection limits checks to part of the frame and cuts cost.

  — [Video condition](https://github.com/WarmUpTill/SceneSwitcher/wiki/Video-condition)
- Performance: "Pattern matching and object detection are the most resource-intensive", and the cost grows with pattern size and source resolution. Reduce frequency, limit the area, raise min size. Checks "might not work as you would expect" if the source is not being rendered; a windowed projector of the source works around this, and 1.34's "Keep source active" is the newer fix. — [Video condition](https://github.com/WarmUpTill/SceneSwitcher/wiki/Video-condition), [releases](https://github.com/WarmUpTill/SceneSwitcher/releases)

**HTTP condition and server (http module)**
- An HTTP server is defined in ASS with a name and a port (1–65535). It **binds `0.0.0.0`**, so it is reachable on all interfaces, and logs `HTTP server "<name>" listening on port <n>`.
- The HTTP condition matches the method (ANY, GET, POST, PUT, PATCH, DELETE), the path (exact or regex) and the body (exact or regex), and exposes `method`, `path` and `body` temp vars.

— [plugins/http/http-server.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/http/http-server.cpp), [plugins/http/macro-condition-http.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/http/macro-condition-http.cpp)

**Scripting module**
- Script and Inline-script conditions and actions run OBS Python or Lua with a `run()` entry point. A condition's boolean return is the result; an action's return is ignored.
- Scripts can register custom segments with `advss_register_condition(name, callback, get_properties, default_settings)` and `advss_register_action(...)`, deregistered in `script_unload`.
- Variables are reached through the `advss_get_variable_value` and `advss_set_variable_value` procs.
- Pitfall: if a script is unloaded while its segments are in use, they save as `Unknown` and their settings are lost.

— [Scripting](https://github.com/WarmUpTill/SceneSwitcher/wiki/Scripting)

**Stream Deck module**
- The Stream Deck condition consumes messages from the companion "Advanced Scene Switcher" Stream Deck plugin (github.com/WarmUpTill/advanced-scene-switcher-streamdeck-plugin). Each message carries `isKeyDownEvent`, `coordinates.row/column` (multi-actions report 0,0) and a `settings.data` string. The condition matches on key-down/up, on position (optional, "Check key position") and on data (exact or regex). — [plugins/stream-deck/macro-condition-stream-deck.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/stream-deck/macro-condition-stream-deck.cpp)
- Setup: enable the OBS WebSocket server, then click "Configure OBS connection" in the Stream Deck plugin's settings. — [OBS forum ASS thread](https://obsproject.com/forum/threads/advanced-scene-switcher.48264/post-672171) (user walkthrough, via search summary)

**Pitfalls**
- ASS settings are stored **in the scene collection**. When an incompatible build failed to load (the OBS 28 era), OBS overwrote the collection on close and the macros were lost. Keep exported settings or scene-collection backups. — [FAQ](https://github.com/WarmUpTill/SceneSwitcher/wiki/FAQ), [Saving and loading](https://github.com/WarmUpTill/SceneSwitcher/wiki/General-tab-overview)
- An import of settings **replaces** the current settings. — [General tab overview](https://github.com/WarmUpTill/SceneSwitcher/wiki/General-tab-overview)
- If macros aren't triggering, first check that the plugin is started, then use the visual indicators described in Troubleshooting. — [FAQ](https://github.com/WarmUpTill/SceneSwitcher/wiki/FAQ)

### Inferences
- With a 300 ms tick, any condition-driven reaction carries up to about 300 ms of latency plus action time. That is fine for scene switching between games; don't lower the interval for this setup.
- **Use "only when result changes" (`MACRO_RESULT_CHANGED`) on every scene-switching macro.** `ALWAYS` re-switches every tick and fights the operator's manual cuts. This is the single most common way an ASS setup goes wrong on a live show.
- Every timed safety rule should use a duration modifier ("for at least N s") rather than Wait actions. That is the same "grace" idea the app's `obs-health.js` uses.
- Put the Video condition in its own macro, and keep it paused unless it is needed. If its source is only in a hidden or nested scene, turn on "Keep source active".
- Because ASS lives in the scene collection, export the ASS settings to the repo (or next to it) after building the macros. A broken plugin load after an OBS update could otherwise lose them. 1.37.2's "fixes plugin loading after OBS auto-updates" suggests that risk was real on 1.37.0.

### Gaps
- The wiki has no page detailing every option of each condition and action. Streaming, Replay buffer, Audio and Media options were inferred from the names and the code list, not documented semantics.
- Whether `AdvancedSceneSwitcherRunMacro` runs actions synchronously on the websocket thread or queues them was not verified.
- Whether ASS's "Switch scene" action, when given an explicit transition, overrides Transition Table's per-scene override was not verified.
- The MQTT, Twitch, MIDI and USB conditions were not researched in detail; they are less relevant here.
- Actual CPU cost figures for Video pattern matching on a 1080p Dolphin capture were not found.

## How ASS interoperates with obs-websocket (can an external app trigger macros, and exactly how)

### Takeaway
Yes. An external obs-websocket v5 client, such as the Node app on its existing connection, can trigger ASS in three ways, all through `CallVendorRequest` with `vendorName: "AdvancedSceneSwitcher"`:
1. **`AdvancedSceneSwitcherMessage`** `{ message }` makes a Websocket condition of type "Request" true for one interval. It supports exact or regex matching and exposes the text as the `message` temp var.
2. **`AdvancedSceneSwitcherRunMacro`** `{ name, variables?, runElseActions? }` runs a named macro's actions immediately, without evaluating its conditions.
3. **`AdvancedSceneSwitcherSetVariables`** `{ variables: [{ name, value }] }` sets variables.

In the other direction, ASS's Websocket action emits a `VendorEvent` (`AdvancedSceneSwitcherEvent`, `{ message }`) that the app can listen for. ASS does **not** react to the generic obs-websocket `BroadcastCustomEvent` / `CustomEvent`.

### Cited Findings
- External tools send `CallVendorRequest` (opcode 6) with `vendorName: "AdvancedSceneSwitcher"`, `requestType: "AdvancedSceneSwitcherMessage"` and `requestData.message`. The wiki's raw-protocol example:
  ```json
  {"op":6,"d":{"requestType":"CallVendorRequest","requestId":"someUniqueIdHere",
   "requestData":{"vendorName":"AdvancedSceneSwitcher","requestType":"AdvancedSceneSwitcherMessage",
   "requestData":{"message":"testing"}}}}
  ```
  — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- Run a macro: `requestType: "AdvancedSceneSwitcherRunMacro"`, `requestData: { "name": "Macro 3", "variables": [{ "name": "My Variable", "value": "Text (GDI+)" }] }`. Set variables only: `"AdvancedSceneSwitcherSetVariables"` with a `variables` array. — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- Behaviour from the source:
  - RunMacro looks the macro up by name, sets any `variables` first, then calls `RunMacroActions`. If `runElseActions` is true it calls `RunMacroElseActions` instead. The `runElseActions` field is in the source but not documented on the wiki.
  - An unknown macro or variable name is logged ("ignoring invalid … websocket message") and dropped. The request does not fail visibly.

  — [lib/macro/macro-websocket-trigger.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/lib/macro/macro-websocket-trigger.cpp)
- The Websocket condition has two types, `REQUEST` and `EVENT`:
  - `REQUEST` reads messages delivered by the local vendor request.
  - `EVENT` reads events from a **configured ASS connection** (another OBS, with address, port, password, auto-connect and auto-reconnect).
  - Matching is regex or exact string. There is a `clearBufferOnMatch` option, and pausing the macro clears the buffer.
  - On a match it sets temp var `message` and the linked variable.

  — [plugins/base/macro-condition-websocket.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/base/macro-condition-websocket.cpp), [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- The condition "returns true for the interval during which a matching message was received". — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- ASS's own websocket client identifies with `eventSubscriptions: 1 << 9` (Vendors only). It accepts an event only when `vendorName` is AdvancedSceneSwitcher **and** `eventType` is `AdvancedSceneSwitcherEvent`, then reads `eventData.message`. **Generic `CustomEvent`s are not consumed.** — [plugins/base/utils/websocket-helpers.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/base/utils/websocket-helpers.cpp)
- The ASS → external direction is a `VendorEvent` (op 5) with `eventIntent: 512` and `eventData: { vendorName: "AdvancedSceneSwitcher", eventType: "AdvancedSceneSwitcherEvent", eventData: { message } }`. — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- The Websocket action can also send arbitrary raw obs-websocket requests (an `op`/`d` body) to a connection. — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
- obs-websocket protocol references:
  - `CallVendorRequest` (added in v5.0.0): `vendorName`, `requestType`, optional `requestData` (default `{}`).
  - `VendorEvent` fields: `vendorName`, `eventType`, `eventData`.
  - `BroadcastCustomEvent` broadcasts `CustomEvent { eventData }` to identified, subscribed clients.
  - `TriggerHotkeyByName` carries the note: "In 9/10 usages of hotkey requests, there exists a better, more reliable method via other requests."

  — [obs-websocket protocol.md](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md)
- Alternative entry points: the HTTP condition (see above), the Stream Deck condition, MQTT, MIDI, and the Hotkey condition. A maintainer suggested the Hotkey condition as an alternative to the Stream Deck condition. — [repo tree](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins), [forum search summary](https://obsproject.com/forum/threads/advanced-scene-switcher.48264/post-672171)
- Relevant app fact: `app/lib/obs-client.js` already holds an obs-websocket v5 connection (`this._obs.call(...)`). It calls `GetReplayBufferStatus`, `StartReplayBuffer`, `SaveReplayBuffer`, `PressInputPropertiesButton` (refreshnocache), `GetStreamStatus`, `GetRecordStatus`, `GetStats`, `GetInputMute`, `GetInputVolume`, `GetInputList` and `GetSourceActive`. — local file `C:\Stream Stuff\slippi-stream-overlay\app\lib\obs-client.js` (lines 258–557)

### Inferences
- **Lowest-coupling pattern for the app:** call `this._obs.call("CallVendorRequest", { vendorName: "AdvancedSceneSwitcher", requestType: "AdvancedSceneSwitcherMessage", requestData: { message: "game:start" } })` on the existing connection. Matching Websocket(Request) conditions then decide what to do.
  - The app stays scene-name-agnostic, and the operator can pause or re-target the reaction in ASS without a code change.
  - Use a message vocabulary such as `game:start`, `game:end`, `set:won`, `set:loaded`, `stats:up`. A regex such as `^game:` lets one macro catch a family.
- **Prefer `RunMacro` when the reaction must happen exactly once and immediately.** RunMacro skips conditions, so it can't be gated, for example on "not when the operator is on the Break scene". Prefer `AdvancedSceneSwitcherMessage` plus a macro with extra conditions when gating matters, such as "game:start AND current scene is Break AND NOT Paused-auto".
- Because an unknown macro or variable name is silently logged, the app should log the vendor request it sent. Preflight could also check that the expected macro names exist, though no ASS vendor request lists macros; this is a gap.
- **Request type versus timing:** a REQUEST message is true for one interval, so pair it with `ANY_CONDITION_TRIGGERED` or `MACRO_RESULT_CHANGED`, never "for at least". A message that arrives while the macro is paused is cleared.
- Do not rely on `BroadcastCustomEvent` to reach ASS. It works app → browser sources and app → other clients, but ASS ignores it.
- The HTTP condition is an alternative that needs no obs-websocket (`POST http://127.0.0.1:<port>/game/start`). It binds 0.0.0.0, though, which exposes it on venue Wi-Fi or Tailscale. The websocket route reuses the authenticated obs-websocket server and is safer.

### Gaps
- Whether obs-websocket returns a meaningful `responseData` for these ASS vendor requests (success or failure) was not verified in source.
- No ASS vendor request to list macros or read variables was found. One may exist in `websocket-api.cpp`, which was not read.

## Transition Table: per scene-pair transitions; combining with Move and stingers

### Takeaway
Transition Table 0.3.1 (16 Dec 2025, requires OBS 31.1+, canvas-aware) is a Tools-menu table of From scene → To scene → transition + duration. "Any" is a wildcard. Lookup order is exact→exact, exact→Any, Any→exact, Any→Any.

It works by writing each scene's built-in "transition override" (private settings). Any transition OBS knows can be a table entry: Move, Stinger, Scene as Transition, Fade, Cut. Its pairs also drive Downstream Keyer scene changes. It is the cleanest way to get "Stinger into Break, Move from Gameplay to Stats, Cut back from Replay".

### Cited Findings
- Latest **0.3.1 (16 Dec 2025)** fixed a deadlock when switching transitions. **0.3.0** requires OBS 31.1+ and added canvas support. **0.2.7** added vendor requests. Use 0.2.3 or lower for OBS 27. The forum's listed minimum is 26.0.0, which is stale. — [Transition Table forum page](https://obsproject.com/forum/resources/transition-table.1174/), [GitHub releases API](https://github.com/exeldro/obs-transition-table/releases)
- Lookup order, per canvas: (1) exact `from_scene` + exact `to_scene`; (2) exact from + `"Any"`; (3) `"Any"` + exact to; (4) `"Any"` + `"Any"`. A later step applies only if the earlier one yields an empty transition. — [transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)
- Mechanism:
  - Overrides are written into each scene's private settings (`"transition"`, `"transition_duration"`), and scenes with no match have `"transition"` erased.
  - They are re-applied on `transition_start` of the channel-0 transition, on `OBS_FRONTEND_EVENT_SCENE_CHANGED` for the main canvas, after Set, Delete or Import in the dialog, and after load.
  - On first load it imports legacy obs-transition-matrix data, and imports each scene's existing override as an `Any`-source entry.
  - Disabling clears `"transition"` but not `"transition_duration"`.

  — [transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)
- Durations: the dialog spinner runs 50–20000 ms, step 50, default 500. No match returns duration 0. — [transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)
- Hotkeys: `transition-table.enable` and `transition-table.disable`, which turn the whole table's overrides on or off. — [transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)
- Vendor `"transition-table"` has three requests:
  - `get_transition {canvas, from_scene, to_scene}` returns `transition` and `duration`.
  - `set_transition {canvas, from_scene, to_scene, transition, duration}`; an empty `transition` deletes the entry.
  - `get_table` returns all entries.

  — [transition-table.cpp](https://github.com/exeldro/obs-transition-table/blob/master/transition-table.cpp)
- Users have requested wildcard name patterns and rule priority; overlapping "Any" rules can pick an unwanted transition. A 0.2.7 user reported overrides changing from 500 ms to 50 ms. The "Matrix" view is preview-only. — [forum page reviews](https://obsproject.com/forum/resources/transition-table.1174/)
- Downstream Keyer calls the proc `get_transition_table_transition` with `from_scene` / `to_scene` when its own keyer scene changes, so table entries also drive DSK keyer-scene transitions. — [downstream-keyer.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer.cpp)

### Inferences
- Example table for this show:
  - `Any → Break/Replays`: Stinger.
  - `Break → Gameplay`: Stinger, or Scene as Transition with the event logo.
  - `Gameplay → Gameplay (stats)`, or between layout variants: Move, so matching sources glide.
  - `Any → Any`: Fade 300 ms as the fallback.
- Since ASS or the app switching scenes goes through OBS's normal path, the table applies to automated switches too. That is a reason to let ASS or the app pick only *which* scene, and leave *how* to the table.
- Don't hand-set per-scene overrides in OBS while the table is enabled; the table overwrites them on every change. The disable hotkey is a quick "everything cuts" panic switch.
- OBS 33 compatibility of 0.3.1 (released before OBS 33) was **not confirmed**. Check the OBS log for `transition-table` loading on 33.0.1.

### Gaps
- No official statement of OBS 32 or 33 support for 0.3.1 was found.
- Interaction with Studio Mode (preview → program) and with a transition chosen explicitly by an ASS action was not verified.

## Downstream Keyer (DSK): what it is, multiple keyers, transitions, hotkeys, exclusions, websocket control; vs adding a source to every scene

### Takeaway
DSK 0.4.5 (28 Oct 2026) adds a dock in which each tab is a keyer. A keyer shows one chosen scene (or nothing) **on top of the program output**, on its own output channel (channel 7 by default, then +1 per tab), whatever the main scene is.

Per keyer it offers:
- separate show, hide and match transitions with durations;
- an exclude-scene list, which hides the keyer while those scenes are on program;
- "Hide after" (auto-hide in ms);
- Tie;
- per-scene enable/disable hotkeys, plus disable-keyer and tie hotkeys;
- obs-websocket vendor requests (`downstream-keyer`) to select scenes, set transitions, tie and exclusions.

It differs from pasting a source into every scene: one place to toggle, it survives scene transitions without re-animating (it stays visible over stingers), and it can be excluded per scene.

### Cited Findings
- Latest **0.4.5, released 2026-10-28**, fixed a crash on closing, a canvas reference leak, and a crash in the output source while switching scenes. 0.4.4 (2025-12-14) fixed switching scene collections and output source canvas support. 0.4.3 (2025-09-30) fixed a crash when switching scene collections. The listed minimum is OBS 26.0.0 (stale metadata). Rated 4.80 from 46 ratings. — [DSK forum page](https://obsproject.com/forum/resources/downstream-keyer.1254/), [GitHub releases API](https://github.com/exeldro/obs-downstream-keyer/releases)
- Reviewers use it to keep items "in one scene that appear on all other scenes". Globalized scenes stay visible over stinger transitions. Users have asked for "only show on" and per-source transitions. — [DSK forum page](https://obsproject.com/forum/resources/downstream-keyer.1254/)
- Keyer features (source):
  - three transition types: match, show and hide, each with its own duration (default 300 ms);
  - "Hide after" in ms, max 1000000;
  - "ExcludeScene" list;
  - Tie;
  - docks per view or canvas as well as the main one.

  The main dock defaults to output **channel 7**, and each keyer's channel is the dock channel plus its tab index, so reordering tabs reassigns channels. — [downstream-keyer-dock.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer-dock.cpp)
- Hotkeys (source):
  - per keyer: "DisableDSK <keyer>" (null), and an "EnableTie / DisableTie <keyer>" pair;
  - per scene in a keyer: an "EnableDSK <keyer>" / "DisableDSK <keyer>" hotkey pair registered on the scene source.

  — [downstream-keyer.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer.cpp)
- Transition selection on a keyer change:
  - nothing → scene uses the show transition;
  - scene → nothing uses the hide transition;
  - otherwise it asks Transition Table (`get_transition_table_transition`), then falls back to the keyer's own transition;
  - with no transition it sets the output channel directly (a cut).

  With Tie ticked, the keyer change is applied in step with the main transition (`if (!tie->isChecked()) return; apply_selected_source();`). — [downstream-keyer.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer.cpp)
- Vendor `"downstream-keyer"` requests:
  - `get_downstream_keyers {view_name}`
  - `get_downstream_keyer {view_name, dsk_name}`
  - `add_downstream_keyer`
  - `remove_downstream_keyer`
  - `dsk_get_scene`
  - `dsk_select_scene {view_name, dsk_name, scene}`
  - `dsk_add_scene {…, scene, insertBeforeRow?}`
  - `dsk_remove_scene`
  - `dsk_set_tie {…, tie: bool}`
  - `dsk_set_transition {…, transition, transition_type: "show"|"hide"|other = match, transition_duration}`
  - `dsk_add_exclude_scene`
  - `dsk_remove_exclude_scene`

  It emits no vendor events. — [downstream-keyer-dock.cpp](https://github.com/exeldro/obs-downstream-keyer/blob/master/downstream-keyer-dock.cpp)

### Inferences
- **Good DSK candidates in this show:**
  - the event bug / logo and a sponsor ticker, excluded on Break or Replays if those scenes carry their own branding;
  - a "Technical difficulties" or "Starting soon" slate keyer that can be thrown over anything with one hotkey;
  - possibly `/o/casters`.

  The app can drive the slate with `CallVendorRequest {vendorName: "downstream-keyer", requestType: "dsk_select_scene", requestData: {view_name: "", dsk_name: "Slate", scene: "Tech Difficulties"}}`. The empty `view_name` for the main dock is an assumption.
- **Bad DSK candidates:** the scoreboard and side panel. Their show/hide is already state-driven by the overlay runtime (`presence()`, the stats popup's players-bar coordination), and they are per-layout.
- **Caution for the app's OBS-health checks:** DSK content lives on output channel 7+, not in the program scene. Code that checks whether a browser source or the game audio is "in the scene on air" (the app's `obs-health.js` "not in the scene on air" rule, `GetSourceActive`) may judge DSK-hosted sources differently. Verify before moving a monitored source into a DSK.
- Scene screenshots and `GetSourceScreenshot` of the program scene will not include DSK layers. The stream, recordings and replay buffer do include them, because channels mix into the output. This is a widely known property of output channels, not verified here.

### Gaps
- No README or wiki documents DSK's UI semantics. Tie and Hide-after behaviour were read from source; "Tie" is interpreted as "change with the main transition".
- The exact `view_name` for the main dock in vendor requests was not verified.
- An explicit OBS 33 support statement for 0.4.5 was not found. It released 28 Oct 2026, the same day as QAU's "OBS 33 support" release.

## StreamUP plugin and StreamUP Scene as Transition: what they do now; free vs paid

### Takeaway
The StreamUP plugin (StreamUPTips/obs-streamup, latest **2.4.1, 10 Oct 2026**, OBS 31.1+, "Ready for OBS 33 and 34") is now a broad free toolkit:
- a plugin update checker and a `.streamup` product installer;
- a Scene Organiser dock (folders, tabs, colours, undo), a Multi-Dock, and a toolbar with custom and WebSocket buttons;
- automatic daily backups;
- an Adjustment Layer source;
- source utilities (lock, refresh browser sources, refresh audio monitoring, capture-device control);
- 30+ vendor requests under `streamup`.

Only the StreamUP OBS theme is supporter-gated. Scene as Transition is a separate free plugin that turns any scene into a transition, with a transition point, audio fade style and a "filter to trigger".

### Cited Findings
- Requires OBS 31.1 or newer, and some mixer styling needs 32.1+. It is "free and always will be". The optional StreamUP OBS theme is "available to monthly supporters".
- Features:
  - plugin update checker (also at launch) with download links;
  - `.streamup` installer (Shift forces a reinstall) and a product requirements check;
  - Scene Organiser (folders, tabs, colours, icons, undo/redo, Vertical Canvas);
  - Multi-Dock (a lockable container of docks);
  - StreamUP Dock and Toolbar;
  - daily automatic backups (keeps the last 10), manual backup and selective restore;
  - Adjustment Layer source;
  - lock/unlock sources, refresh audio monitoring and browser sources, video capture device control, copy/paste show/hide transitions;
  - hotkeys for nearly everything;
  - "Over 30 vendor commands under the `streamup` namespace", deliberately with no restore request;
  - tray notifications, auto-muted while live;
  - font checker.

  — [obs-streamup README](https://github.com/StreamUPTips/obs-streamup)
- Releases:
  - **2.4.1 (10 Oct 2026)**: Overlay Controls panel, Scene Organiser layouts that follow collections; "Ready for OBS 33 and 34".
  - **2.4.0 (17 Sep 2026)**: Scene Organiser tabs (Favourites, Recent, custom), undo/redo, multi-select, custom icons.
  - **2.3.0 (13 Aug 2026)**: whole-setup backup and restore; toolbar WebSocket buttons that can call standard requests, StreamUP's own, or another plugin's vendor request; `CreateBackup` / `GetBackupInfo` requests; a Scene Organiser transition override.
  - None of the latest three mentions paid-only features.

  — [obs-streamup releases](https://github.com/StreamUPTips/obs-streamup/releases)
- **Scene as Transition** settings:
  - Scene;
  - Duration (ms);
  - Transition Point (% or ms);
  - Audio Fade Style ("Fade Out/Fade In" around the point, or "Cross-fade");
  - Audio Volume of the transition scene;
  - Filter To Trigger (enabled at start, disabled at end, "Useful for triggering animations timed to the transition").

  Media on the transition scene plays through the whole transition. It detects a legacy `scene-as-transition.dll` conflict. It pairs with Exeldro's Move Transition. — [obs-scene-as-transition README](https://github.com/andilippi/obs-scene-as-transition)
- SAT **v1.3.1** fixed a lockup when no scene was selected and repaired "Filter to Trigger", which had broken in OBS 32.1.0. Users reported audio not reaching the stream or recording until a transition fires after OBS starts; the workaround is to cycle the transition once after launch. The listed minimum is OBS 28. Free, with optional membership support. — [SAT forum page](https://obsproject.com/forum/resources/streamup-scene-as-transition.1704/), [SAT thread](https://obsproject.com/forum/threads/streamup-scene-as-transition.165584/latest), [update 5394](https://obsproject.com/forum/resources/scene-as-transition.1704/update/5394/)

### Inferences
- Most useful StreamUP pieces for this show:
  - the **plugin update checker**, run before each event because several plugins here pin OBS versions;
  - **automatic backups**, which also protect ASS macros since they live in the scene collection;
  - **Refresh browser sources** as a manual fallback (the app already has its own per-source Refresh).
- Toolbar WebSocket buttons can call ASS's or DSK's vendor requests, which gives no-code operator buttons in OBS itself.
- Scene as Transition is the best way to make an animated break-in that reuses overlay pages (a full-screen `/o/...` browser source with an in/out animation) instead of rendering a stinger video. Because Filter To Trigger fires at start, a Move filter or a source-visibility filter can kick off the browser page's own animation.
- Do the "cycle the transition once after launch" step at show start, or add an ASS macro on OBS start that does it. Otherwise SAT's audio quirk can bite.

### Gaps
- The full list of `streamup` vendor request names was not retrieved.
- The exact current version number of SAT was not visible on the GitHub page. The forum shows v1.3.1; OBS 33 status is not confirmed.

## Quick Access Utility (QAU) and Source Dock: what each provides

### Takeaway
QAU (FiniteSingularity) **1.1.1, Oct 2026, adds OBS 33 support**. It provides Manual, Dynamic and Search docks plus a Quick Search popup hotkey for jumping to any source's properties, filters, parent scenes or interact, or refreshing it. Exeldro's Source Dock (0.5.1, Mar 2026, requires OBS 31.1+) gives a single source its own dock, with a preview, audio meter and volume, media controls and interaction.

### Cited Findings
- QAU:
  - **Manual** docks hold hand-picked sources, scenes or groups.
  - **Dynamic** docks show sources in the current scene, including nested scenes.
  - **Search** docks match on name, type, file path, URL and filters.
  - **Quick Search** is a popup bound in Settings → Hotkeys → "Opens Quick Search"; the author uses Ctrl+Space.
  - Buttons: Properties, Filters, Parent Scenes (show/hide the item in each scene, plus transform), and Clickable Scenes.
  - Context menu: Add to current scene, Add clone (needs Source Clone), Rename (global), **Interact and Refresh (browser sources only)**, Activate/Deactivate (video capture devices), projectors.
  - Releases: 1.1.1 adds OBS 33 support; 1.0.4 fixed a crash on OBS 32 when renaming a scene collection; 1.0.3 fixed icons on OBS 31.
  - Minimum OBS 30.0.0, Windows, macOS and Linux.

  — [QAU forum page](https://obsproject.com/forum/resources/quick-access-utility-qau.2002/), [GitHub releases API](https://github.com/FiniteSingularity/obs-quick-access-utility/releases)
- Source Dock: "allowing you to create a Dock for a source, which lets you interact, see audio levels, change volume and control media". Docks are added under Tools → Source Dock.
  - Latest 0.5.1 (Mar 7, 2026), a crash fix. 0.5.0 required OBS 31.1+ and added OBS 32 support.
  - Reviewers report crashes on 0.5.0, and that the preview is resource-heavy.

  — [Source Dock forum page](https://obsproject.com/forum/resources/source-dock.1317/)

### Inferences
- QAU's **Search dock** with the query `localhost:5001` (or `/o/`) lists every app overlay browser source. Each one has Interact and Refresh, which is a fast manual fix for a stuck overlay that complements the app's automatic flagging.
- A Source Dock on the Slippi/Dolphin capture gives a small confidence monitor of the game feed in OBS, and Source Docks on `/o/scoreboard` let the operator interact with a page. The preview cost argues for one or two at most.
- Source Dock's OBS 33 compatibility is unconfirmed: the last release was March 2026, and the user has QAU, not necessarily Source Dock.

### Gaps
- No official confirmation that Source Dock 0.5.1 loads on OBS 33.

## Stream Deck OBS plugin: what it provides

### Takeaway
Elgato's free "OBS Studio" Stream Deck plugin needs Stream Deck app 6.9+, on Windows or macOS. It provides:
- Stream, Record, Record Pause, Virtual Camera, Replay Buffer and **Save Replay**;
- Studio Mode and Preview Scene;
- Chapter Marker and Screenshot;
- Scene, Scene Collection and Profile;
- Source show/hide, Filter toggle and Transition;
- Mute, Media and dial volume.

Keys show live state. On Windows it historically relies on an OBS-side `StreamDeckPlugin.dll` (the "Stream Deck plugin" listed in OBS), with a changed file layout for OBS 32+. Separately, ASS's Stream Deck condition plus its own Stream Deck plugin lets a key fire any ASS macro.

### Cited Findings
- The action list above, plus: keys update in real time; Multi Actions chain commands; dial volume works on Stream Deck + and GALLEON 100 SD. Free on the Elgato Marketplace. — [Elgato marketplace article](https://www.elgato.com/us/en/explorer/products/marketplace/streamline-your-production-with-the-obs-studio-plugin-for-stream-deck/)
- Elgato's portable-mode guide places `StreamDeckPlugin.dll` and `.pdb` in `obs-plugins/64bit`. For **OBS 32 or newer** it also places the `StreamDeckPluginOBS32` files with Qt6 files and the locale folder under `data/obs-plugins/StreamDeckPlugin`. A copied DLL does not auto-update. Forum reports show "StreamDeckPlugin failed to load" on OBS 32; removing the DLL clears the warning but removes the integration. — [Elgato help article (via search summary)](https://help.elgato.com/hc/en-us/articles/15525011385229), [OBS forum thread](https://obsproject.com/forum/threads/stream-deck-plugin-issue.192540/)
- The ASS Stream Deck condition matches key down/up, position and a data string (see the ASS section). Its companion plugin is at github.com/WarmUpTill/advanced-scene-switcher-streamdeck-plugin. — [macro-condition-stream-deck.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/stream-deck/macro-condition-stream-deck.cpp)

### Inferences
- Stream Deck keys worth binding:
  - **Save Replay**, as a manual highlight beside the app's combo clipper;
  - the Break and Gameplay scenes;
  - a DSK slate (via its hotkey, or an ASS macro);
  - "Pause auto-switching", an ASS macro that pauses the auto-switch macros.
- The app's global hotkeys (`Ctrl+Shift+…` via uiohook) can be put on Stream Deck as Hotkey actions too. Elgato's System → Hotkey action sends keystrokes, which the app's hook sees.

### Gaps
- Elgato's article doesn't state whether the current OBS plugin uses obs-websocket or only the OBS-side DLL, and gives no version number or OBS 33 statement. The help article returned 403 to direct fetch.
- The OBS 33 file layout change, which affects ASS zips, may affect manual installs of `StreamDeckPlugin`; this was not verified.

## Recipes for this Melee setup, and which jobs belong in the Node app vs ASS

### Takeaway
The app is the authority on *game and set state*. It reads the `.slp` and knows game start and end, handwarmers, set won and stats-popup timing to the frame. ASS is the authority on *OBS-internal reactions*: switching, replay buffer and outputs, timed safety fallbacks, and things that must still work if the app is down.

The best split is that the app **announces** events to ASS via `AdvancedSceneSwitcherMessage` and ASS **reacts** with scene choices, under operator-pausable macros. Use the Video condition only as a fallback detector, because Melee menus animate.

### Cited Findings
- Facts these recipes depend on:
  - **Message API.** ASS macros can be triggered by app messages (`AdvancedSceneSwitcherMessage`, regex-matchable, true for one interval) and run directly (`AdvancedSceneSwitcherRunMacro`). — [Websockets wiki](https://github.com/WarmUpTill/SceneSwitcher/wiki/Websockets)
  - **Condition list.** Conditions exist for Streaming, Recording, Replay buffer, Audio, OBS stats, Scene, Video, Game capture, Process, Timer and Variable. — [plugins/base listing](https://github.com/WarmUpTill/SceneSwitcher/tree/master/plugins/base)
  - **Duration modifiers** give "for at least N s". — [duration modifiers](https://github.com/WarmUpTill/SceneSwitcher/wiki/Macro-duration-modifiers)
  - **Pause controls.** Macros can be paused by hotkey, dock or Macro action. — [Pausing macros](https://github.com/WarmUpTill/SceneSwitcher/wiki/Pausing-macros)
  - **Video condition** offers "Has not changed", pattern match with threshold and alpha mask, area limit, throttle and keep-active. It is costly at high resolution. — [Video condition](https://github.com/WarmUpTill/SceneSwitcher/wiki/Video-condition), [macro-condition-video.cpp](https://github.com/WarmUpTill/SceneSwitcher/blob/master/plugins/video/macro-condition-video.cpp)
  - **The wiki's own examples** include "Automatically switch scene if a game capture's target window no longer exists", "Performing actions only when transitioning from A to B", "Refresh browser sources with hotkey", "Media playlist with commercial interruptions" and "Looping a set of media sources". — [ASS wiki index](https://github.com/WarmUpTill/SceneSwitcher/wiki)
- Replay-buffer gap in the app: `app/lib/obs-client.js` starts the replay buffer only lazily, on the first save attempt when Auto-start buffer is on. It then returns "Replay buffer was off — started it now. This combo wasn't captured; the next one will be." So the first combo after the buffer was off is lost. The app also only warns at connect that the buffer isn't running. — local `C:\Stream Stuff\slippi-stream-overlay\app\lib\obs-client.js` lines 258–270, 345–349
- The app already detects and flags OBS problems in the dock: not streaming with a set loaded, dropped frames, game audio muted or silent, overlays that didn't load. It detects only and doesn't act. — `CLAUDE.md` "OBS health" section, `app/lib/obs-health.js` (local repo)

### Inferences (concrete recipes)

**1. Auto-start the replay buffer with the stream** (ASS; closes the app's lazy-start gap)
- Condition: Streaming → "Stream starting/active". Trigger mode: only when result changes.
- Action: Replay buffer → Start.
- Optional second macro: Replay buffer "stopped" for at least 5 s AND Streaming active → Start replay buffer, plus a System tray notification.

**2. Return to gameplay when a game starts** (app → ASS)
- App: on `game-start`, `CallVendorRequest AdvancedSceneSwitcherMessage {message:"game:start"}`.
- ASS macro "Auto: to Gameplay":
  - Websocket(Request) `game:start`
  - AND Scene is one of Break / Replays / Bracket (a scene group, or a regex on the scene name)
  - AND Variable `autoSwitch` = on.
- Action: Switch scene → Gameplay, with the transition left to Transition Table. Trigger mode: any condition triggered.
- Why the app is the source: it knows game start from the `.slp` within about 500 ms. Handwarmers are only decided at game end, so returning on start is safe.

**3. Go to break or replays when there is no game for N seconds** (app → ASS, timer in ASS)
- App: on `game-end`, send `game:end`. If the app knows the set was just won (`setIsWon`), also send `set:won`.
- ASS macro "Auto: to Break":
  - Variable `lastGameEvent` = `end`, set by a helper macro from the message, for at least 45 s (duration modifier)
  - AND Scene = Gameplay
  - AND `autoSwitch` = on.
- Action: Switch scene → Break/Replays (where `auto_replays.py`'s playlist runs). Trigger mode: only when result changes.
- A helper macro on `game:start` sets `lastGameEvent` = `start`, which cancels the timer.
- Alternative: let `set:won` switch after the stats-popup dwell. Coordinate with the app's `statsShot` timing so the switch doesn't cut the popup off; ASS has no knowledge of the popup.

**4. Fallback detector with no app** (Video condition, paused by default)
- Video condition on the Dolphin capture, area-limited to a static CSS element (for example the "READY TO FIGHT" banner region or a CSS frame corner), "Matches pattern" with a moderate threshold and throttle, for at least 10 s → Break.
- **Don't use "Has not changed"**: Melee's character-select and menu screens animate, so it would rarely be true. A paused-game frame would be true, which is the wrong signal.
- Unpause this macro only when the app is down. An ASS "Process" condition on `node.exe` is crude; a better check is the HTTP action polling `/api/identity` with a status-code check.

**5. Safety macros** (ASS acts; the app keeps its dock warnings)
- Streaming stopped unexpectedly (Streaming → stopped, result changed) while Variable `showLive` = on → tray notification and Play audio file (an alert in the operator's headphones). Auto-restarting a stream should be a deliberate choice; OBS already has its own auto-reconnect.
- Game audio input silent for at least 20 s while Scene = Gameplay → notification. This duplicates the app's check; keep it only if alerts are wanted while the app is down.
- OBS stats (dropped or skipped frames, render lag) over a threshold for at least 10 s → notification.

**6. DSK for persistent branding**
- Keyer "Bug": scene with the event logo and sponsor ticker, excluded on Replays (the highlights frame has its own branding).
- Keyer "Slate": Tech Difficulties / BRB, driven by a hotkey, a Stream Deck key or the app (`dsk_select_scene`).
- Keep the scoreboard and side panel as normal scene sources; they are state-driven per layout.

**7. Transition Table**
- `Any → Replays`: stinger or Scene as Transition with an overlay page.
- `Replays → Gameplay`: stinger.
- `Gameplay ↔ Gameplay-variant`: Move.
- `Any → Any`: Fade 300 ms.
- Bind the table's Disable hotkey as "all cuts".

**8. Operator override**
- One ASS macro dock group "Automation" with Run and Pause buttons for each auto-switch macro, plus a global "autoSwitch" toggle (Variable action), also on Stream Deck.
- This matters because auto-switching on a live show must be overridable in one press.

**Better in the Node app:**
- anything that needs game or set semantics (handwarmer, set won, port map, crew battles);
- clip saving tied to combos;
- overlay state and animations;
- start.gg;
- health *judgement* with its grace rules, already built and tested;
- deciding *when* the stats popup or break should happen.

**Better in ASS:**
- reactions that should survive an app crash (replay buffer start, stream-drop alert, slate);
- scene-choice policy the operator may want to change at the venue without code;
- transition-aware switching;
- timed fallbacks with duration modifiers;
- binding physical controls (Stream Deck, MIDI) to OBS actions.

**Avoid doing the same job in both places** (for example, both the app and ASS switching scenes on `game-end`): they will race. Pick ASS as the switcher and have the app only announce.

### Gaps
- Neither the latency from `CallVendorRequest` to the scene switch nor ASS's CPU cost was measured on this machine. Measure with the app's logs and the ASS log.
- Whether OBS 33.0.1 has a built-in "start replay buffer when streaming" option, which would make recipe 1 unnecessary, was not verified.
- How these plugins interact with the app's `GetSourceActive`-based overlay health checks (DSK-hosted sources) was not tested.
