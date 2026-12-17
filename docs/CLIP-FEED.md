# The clip feed: clips from Source Record, not OBS's replay buffer

**Built 2026-11-28 on `bair`, on master since the Bair merge (tag `pre-bair` is the way back). Not yet tried in real OBS:** Source Record isn't installed on the stream PC yet (checked 2026-12-16, [OBS.md](OBS.md)), so step 1 of the order below is still to do. The decisions at the end were made by the owner the same day.

Before it, every clip was OBS's own replay buffer: the whole program output, so a clip was whatever scene was on air, page and all. **Source Record** (Exeldro's plugin) replaced it entirely: a replay buffer on one clean scene holding only the game and the two player cameras. Both series use the same clips: the Hundred Acres break scene and the auto-clipper's toast, and Bair's ZAINITH. Below is the plan as it was built; the names of what came of it are in [CLAUDE.md](../CLAUDE.md) (Combo clipper) and [BRIDGE-API.md](BRIDGE-API.md).

## What changes, in one paragraph

A new scene, **"Clip Feed"**, holds the game capture and both player cameras at a fixed layout, and nothing else. A Source Record filter on it keeps a 15s replay buffer running all the time, recording that scene whether it's on air or not (the plugin renders it through a view of its own). The app saves a clip by asking the plugin, hears the saved file's path from the plugin's event, and keeps **one clip library** that every consumer draws from. OBS's own replay buffer is switched off and nothing reads it. `auto_replays.py` is retired (decision 2).

## Source Record, as its source has it (0.5.0, 2026-11-07)

Read from `source-record.c` (github.com/exeldro/obs-source-record), not tried in OBS:

- **The filter's kind** is `source_record_filter`. Its settings: `replay_buffer` (on/off), `replay_duration` (seconds; **the default is 5**, so the script must set it), `path`, `replay_filename_formatting`, `rec_format`, `encoder`, `different_audio` with `audio_track` or `audio_source` (what audio goes in), `scale`/`resolution`.
- **obs-websocket vendor `source-record`**, through `CallVendorRequest`:
  - `replay_buffer_start`, `replay_buffer_stop`, `replay_buffer_save`, each with `{ source, filter? }` and answering `{ success, error? }`.
  - The save answers as soon as it's asked, as OBS's own does.
- **The vendor event `replay_buffer_saved`** carries `{ path, filter, source }` (a `VendorEvent`, in the `Vendors` subscription the app already gets with `All`). That's the path the app needs. It falls back to the output's last replay when the signal has none.
- **No status request.** Whether the buffer is running has to be read from the filter's settings (`GetSourceFilter`: enabled, `replay_buffer` true).

## The plan

### 1. OBS: the feed and its filter (a script, as Bair's)

- **"Clip Feed"**, 1920×1080: the game at full height on the left (Melee's 73:60, 1314×1080, with the capture card's crop borrowed like `--crop-from`), and the two player cameras stacked on the right (each 606×341, 16:9). One layout in one geometry file, read by the OBS script and by everything that crops it.
- **The Source Record filter** on it: replay buffer on, 15s (30s until 2026-12-16), a keyframe every second (for the speed change's seek, step 3), its own folder (the stream PC's: `C:\Stream Stuff\Videos\Clip Feed`), NVENC (or whatever the stream's encoder is), the game's sound only (decision 3).
- **A new script**, `app/scripts/clip-feed-obs.js`. It touches only names starting "Clip Feed", uses the same input names `bair-obs.js` keeps (each script's names are kept per OBS scene collection, `scripts/obs-saved.js`), leaves out Hundred Acres' break scenes with `--no-break` (Bair's collection), and refuses to run if the plugin isn't there (a vendor request with no vendor fails). `bair-obs.js` then builds ZAINITH from the feed (step 4).
- **The main replay buffer is switched off** by hand (the checklist says so). The app never starts it again: `autoStartBuffer` starts the feed's buffer instead.

### 2. The app: saving, and the library

- **`obs-client.js`**: `saveClip()` sends `replay_buffer_save` and waits for the vendor event's path, the way `saveReplayBuffer()` waited for `ReplayBufferSaved` before. It also gets `clipFeedStatus()` (the filter's settings) and `startClipFeed()`. `saveReplayBuffer()` and every `ReplayBuffer*` call go.
- **One clip library**, `app/lib/clips/` (`app/data/clips.json`). Each clip records:
  - its file and when it was saved;
  - who saved it (the clipper, or by hand);
  - the set on the scoreboard;
  - both sides' names and characters;
  - the combo's side, when the clipper saved it.

  The library emits `clip-saved`, and everything that used to listen for OBS's `ReplayBufferSaved` listens for that instead: the side panel's toast, the HA break bank and ZAINITH's bank. A file gone from disk drops out of the library.
- **Saving by hand:** a new hotkey, **Ctrl+Shift+C** ("Save clip"), and the dock's Test clip key becomes **Save clip**. OBS's own "Save replay" hotkey no longer feeds anything. Source Record's own hotkey would bypass the app, and forum reports say it resets on restart.
- **What's lost:** nothing the clipper does. It's singles-only upstream either way.

### 3. Hundred Acres: the break scene

- **The app plays the break scene's clips** (decision 2), with the same engine as ZAINITH (built as `app/lib/clips/clip-tv.js`).
  - The Clips tab picks the break scene and its media source, as `auto_replays.py`'s settings did.
  - The app plays the queue (the clips since the last break), one by one, looping.
  - Leaving the break scene keeps the queue: shown again with nothing new, it plays again. **The next clip saved clears what was shown** and starts a new queue; a clip that never came up stays (the operator's rule, 2026-12-16; before, leaving cleared it at once, so a break shown between saves left only the last clip).
  - A clip saved while the break is on air joins the queue and plays in its turn; with an empty queue (the last 20 filling in) it cuts in at once.
  - The Clips tab's **Clip queue** card: what's playing (which list, which clip of how many, its speed), ◀ Back / Next ▶ through the list playing, **Slower / 1× / Faster** (25, 50, 75, 100, 150, 200%), and **Clear queue**. The same as hotkeys for a Stream Deck: `Ctrl+Shift+,` / `.` back and next, `Ctrl+Shift+-` / `=` slower and faster, `Ctrl+Shift+/` normal speed. Each new clip plays at 100%.
  - **Two media sources take turns, so nothing blanks** (2026-12-16). OBS rebuilds a media source whenever its settings change, a new file or a new speed, and shows nothing for 60–90ms (measured: 2–5 frames, the game and the cameras flashing off). So "Clip Feed · Playback" holds "Clip Feed · Clip" and "Clip Feed · Clip B": every change loads in the hidden one, waits for its first frame (an 8×8 screenshot of it that isn't black), then shows it and hides the other, in that order, a cut. The one taken off is emptied, so only one decodes. Measured the same day: no blank frame across a cut. Restart and seek don't blank, but a restart does nothing on a hidden source, so the hidden one is emptied before each load.
  - **A speed change picks up from the keyframe before.** OBS's media source seeks only to keyframes (`AVSEEK_FLAG_BACKWARD`, no decoding forward), and the speed is a setting, so the clip at the new speed starts in the hidden source and is sent to where the showing one is, landing on the keyframe before. The filter puts a keyframe every second (`keyint_sec: 1`, `feed.js KEYFRAME_SEC`), so the jump back is under a second; clips saved before that have one every ~4.2s (the encoder's default 250 frames). The setting takes only when the buffer restarts (Source Record leaves a running encoder alone), which `clip-feed-obs.js` does when it changes it. Nearer the start than 1.5s it just starts the clip over.
  - Considered: the VLC source (no blank, exact seeks, but OBS's VLC source has no speed setting), and a mix of the two. The operator chose the two media sources to keep slow-mo.
  - `auto_replays.py` and its Python setup are deleted.
- **What a clip shows:** the feed's game, cropped from the recording. The highlights frame's game hole is unchanged; its two camera holes get the clip's own cameras, cropped from the feed (decision 1), so the reactions are the moment's.
- **The camera holes are 466×504** (since 2026-12-16; 400×504 before, with a 66px open strip of background between each and the game's frame). Hundred Acres' one camera is split in two (`--cam-split`), and a 960×1080 half is narrower than 466×504, so **each half reaches about 50px past the middle** into the other's (1011 of the 1920, the outer edge kept): the two share a strip at the middle of the shot, and each fills its hole with two feed pixels to spare. Clips saved before the change have the old halves and show a thin dark edge on their outer side.

### 4. Bair: ZAINITH from the feed

- "Bair Replay" crops the feed instead of the recorded "Bair Gameplay" frame: the game and each camera, **clean**. There are no stickers or bezel any more, so the bands' bezel mask (`replayGameMask`) and the corner trim go.
- **The rule that only clips saved while "Bair Gameplay" is on air are banked goes away**, and so does skipping doubles: the feed is the same whatever is on air.
- The bank (`clip-tv.js`) fills from the library's `clip-saved`, not `ReplayBufferSaved`. Everything else about the bank, the dump and the page stays as built.

### 5. The dock, health and preflight

- **Clips tab:** the OBS card says whether the clip feed is recording (the plugin is there, the filter is on, its buffer is running and is 15s or longer, `feed.js` `MIN_SECONDS`). The replay-folder field goes: the path comes with each save.
- **OBS health:** a problem in the bar when the clipper is on and the feed's buffer isn't running.
- **Preflight:** the plugin, the filter and its length, replacing the replay buffer checks.

### 6. Docs and tests

- **Docs:**
  - FRESH-INSTALL's replay buffer phase is rewritten: install Source Record, run the feed script, switch OBS's buffer off.
  - CLAUDE.md's combo clipper section.
  - BRIDGE-API (`clip-saved` and the library's shape).
  - OVERLAYS (highlights).
  - BAIR.md (ZAINITH, checklist step 24).
- **Tests**, extending what's there:
  - the vendor save and its path (`combo-detector.test.js` holds the clipper's);
  - the library and the shared bank rules (`bair.test.js`'s ZAINITH test, moved where the shared engine lives);
  - the dock's static check for the new key.

## Order

Steps 2–4 below were built first, against a stand-in OBS; step 1 is what's left, and it's [BAIR.md](BAIR.md) step 12 on build day.

1. **Prove the plugin on the stream PC.** Install Source Record 0.5.0 and run `app/scripts/clip-feed-obs.js`; preflight then checks the filter, its length and its sound. Press the Clips tab's **Save clip**: the recent list naming the clip's file proves the vendor save and its event. If the save works but no name comes back, the event's shape differs from what `obs-client.js` reads (`VendorEvent`, `eventData.path`). **Still to do.**
2. The library and `obs-client.js` (steps 2), with the clipper on the new save. Done.
3. The break scene's player (step 3) and ZAINITH from the feed (step 4). Done.
4. The dock, health and preflight (step 5), then the docs and tests. Done.

## Decisions (2026-11-28)

1. **What the HA break scene shows from a clip:** the game in the clip hole, and the clip's own cameras, cropped from the feed, in the frame's two camera holes.
2. **The HA break playlist:** the app plays it, and `auto_replays.py` is retired.
3. **The clips' sound:** the game's sound only (the input the Clips tab already names as the game audio).
4. **Where it's built:** on `bair`, on top of ZAINITH. Hundred Acres got it when `bair` merged to master.
5. **The break plays the clips muted** (decided after the build, the same day). The same media sources ("Clip Feed · Clip" and "Clip Feed · Clip B", taking turns) play both ZAINITH's clips and the break's, and OBS mutes a source everywhere or nowhere, so the break is silent like ZAINITH. The clips keep the game's sound on disk.

## Before relying on it

- **Master has no OBS replay buffer path any more**, for either series: the Hundred Acres clipper and break need the clip feed and "Clip Feed · Break" set up ([BAIR.md](BAIR.md) steps 12–13). Going back: `git checkout pre-bair`, turn OBS's replay buffer on again and load `obs-scripts/auto_replays.py`.
- **The clip files are never deleted** (Clear queue only empties the app's list). The library forgets clips past its 200, but the files stay in the feed's folder (`Videos\Clip Feed` by default), each a few tens of MB. Empty it now and then.
- **The buffer is an encode of its own**, always running: see BAIR.md's checklist step 20.
