# The clip feed: clips from Source Record, not OBS's replay buffer

**On master since the Bair merge (tag `pre-bair` is the way back). Not yet tried in real OBS:** Source Record isn't installed on the stream PC yet (checked 2026-12-16, [OBS.md](OBS.md)), so the To do on the stream PC below is still open. The decisions at the end were made by the owner on 2026-11-28.

A clip is a replay buffer on one clean scene holding only the game and the two player cameras, kept by **Source Record** (Exeldro's plugin), so it's the same picture in either series: the Hundred Acres break scene and the auto-clipper's toast, and Bair's ZAINITH. OBS's own replay buffer and `auto_replays.py` are retired. The names in the code are in [CLAUDE.md](../CLAUDE.md) (Combo clipper) and [BRIDGE-API.md](BRIDGE-API.md).

## The feed, in one paragraph

A scene, **"Clip Feed"**, holds the game capture and both player cameras at a fixed layout, and nothing else. A Source Record filter on it keeps a 30s replay buffer running all the time, recording that scene whether it's on air or not (the plugin renders it through a view of its own). The app saves a clip by asking the plugin, hears the saved file's path from the plugin's event, and keeps **one clip library** that every consumer draws from. OBS's own replay buffer is switched off and nothing reads it.

## Source Record, as its source has it (0.5.0, 2026-11-07)

Read from `source-record.c` (github.com/exeldro/obs-source-record), not tried in OBS:

- **The filter's kind** is `source_record_filter`. Its settings: `replay_buffer` (on/off), `replay_duration` (seconds; **the default is 5**, so the script must set it), `path`, `replay_filename_formatting`, `rec_format`, `encoder`, `different_audio` with `audio_track` or `audio_source` (what audio goes in), `scale`/`resolution`.
- **obs-websocket vendor `source-record`**, through `CallVendorRequest`:
  - `replay_buffer_start`, `replay_buffer_stop`, `replay_buffer_save`, each with `{ source, filter? }` and answering `{ success, error? }`.
  - The save answers as soon as it's asked, as OBS's own does.
- **The vendor event `replay_buffer_saved`** carries `{ path, filter, source }` (a `VendorEvent`, in the `Vendors` subscription the app already gets with `All`). That's the path the app needs. It falls back to the output's last replay when the signal has none.
- **No status request.** Whether the buffer is running has to be read from the filter's settings (`GetSourceFilter`: enabled, `replay_buffer` true).

## How it's built

### OBS: the feed and its filter (a script, as Bair's)

- **"Clip Feed"**, 1920×1080: the game at full height on the left (Melee's 73:60, 1314×1080, with the capture card's crop borrowed like `--crop-from`), and the two player cameras stacked on the right (each 606×341, 16:9). One layout in one geometry file, read by the OBS script and by everything that crops it.
- **The Source Record filter** on it: replay buffer on, 30s, its own folder, NVENC (or whatever the stream's encoder is), the game's sound only (decision 2).
- **`app/scripts/clip-feed-obs.js`** builds it. It touches only names starting "Clip Feed", uses the same input names `bair-obs.js` keeps, and refuses to run if the plugin isn't there (a vendor request with no vendor fails). `bair-obs.js` then builds ZAINITH from the feed.
- **The main replay buffer is switched off** by hand (the checklist says so). The app never starts it again: `autoStartBuffer` starts the feed's buffer instead.

### The app: saving, and the library

- **`obs-client.js`**: `saveClip()` sends `replay_buffer_save` and waits for the vendor event's path. `clipFeedStatus()` reads the filter's settings; `_startFeed()` turns the filter and its buffer on at connect when Start the feed's buffer is on.
- **One clip library**, `app/lib/clips/` (`app/data/clips.json`). Each clip records:
  - its file and when it was saved;
  - who saved it (the clipper, or by hand);
  - the set on the scoreboard;
  - both sides' names and characters;
  - the combo's side, when the clipper saved it.

  The library emits `clip-saved`, which the side panel's toast, the HA break bank and ZAINITH's bank listen for. A file gone from disk drops out of the library.
- **Saving by hand:** **Ctrl+Shift+C** ("Save clip") and the Clips tab's **Save clip** key. OBS's own "Save replay" hotkey feeds nothing. Source Record's own hotkey would bypass the app, and forum reports say it resets on restart.

### Playback, one engine for both series

- **The clips play back through one media source**, "Clip Feed · Clip" (`lib/clips/clip-tv.js`): the last 20 loop off air, and every clip saved since they were last shown is **banked**. Shown (Bair: ZAINITH's camera at rest on it; Hundred Acres: the program scene is the Clips tab's **Break scene**, which nests "Clip Feed · Break" under the highlights frame), it plays the bank oldest first; leaving dumps what started playing. Only one series is on at a time, so one engine serves both.

### Hundred Acres: the break scene

- **The app plays the break scene's clips**, with the same engine as ZAINITH.
  - The Clips tab picks the break scene and its media source.
  - The app plays what was banked since the last break, one by one.
  - When the break scene is left, it clears what was shown.
- **What a clip shows:** the feed's game, cropped from the recording. The highlights frame's game hole is unchanged; its two camera holes get the clip's own cameras, cropped from the feed (decision 1), so the reactions are the moment's.

### Bair: ZAINITH from the feed

- "Bair Replay" crops the feed: the game and each camera, **clean**, whatever was on air when the clip was saved, doubles included.
- The bank (`clip-tv.js`) fills from the library's `clip-saved`. The bank, the dump and the page are in [BAIR.md](BAIR.md).

### The dock, health and preflight

- **Clips tab:** the OBS card says whether the clip feed is recording (the plugin is there, the filter is on, its buffer is running and is 20s or longer). There's no replay-folder field: the path comes with each save.
- **OBS health:** a problem in the bar when the clipper is on and the feed's buffer isn't running.
- **Preflight:** the plugin, the filter and its length.

## What clips

- **One of two rule sets** (`lib/combo-score.js`, [research/combo-detection.md](research/combo-detection.md) §8), the Clips tab's **Use the old limits** toggle (`clipRule`: `score` or `limits`). **The combo score** (default): one number per finished **kill**, against the bar of **Clip combos from** (`clipGrade`: Solid 10.5 (default), Decent 12, Cool 13, Sick 14, Hype 16, fitted 2026-12-17 to the operator's 104 tournament ratings, leaning to Solid). **The old limits**: min hits, min damage, a kill, the window and the max length (`minMoves`, `minDamage`, `requireKill`, `comboWindowSec`, `maxComboDurationSec`), the rule before 2026-12-16.
  - **Both judge the combo after the same clauses** (`judgeMoves`): a pause of over 1.5s between two hits ends it; a chain grab's regrabs (a throw after a throw with no real hit between) count nothing, damage included; a jab string and back-to-back shines are one hit; pummels, throws and lasers aren't hits; under 3 real hits clips nothing, and an **edgeguard** (the first real hit finds the victim already offstage) needs 4. `why` names the rule that stopped one.
  - **What counts as the combo is slp_combo_finder's rule** (`lib/combo-finder.js`, the one rwing's Find Combos runs, at Solid): read back from the death, broken where the victim had 35 free frames in a row; under 20% in that run, under 3 attacks started, or 6 grabs in a row and it isn't a combo (score 0). Only that run's moves are scored, so the clip starts on its first hit.
  - **The score** is H + D + K + E: hits discounted for repeats (throw ½, laser ¼), damage weighed against the victim's usual kill % (the term that best tells a good clip from a bad one), a kill fading from full to a third as the last hit gets 2–5s before the death, and an early kill. Offstage hits earned nothing in the ratings and aren't scored.
  - Measured on the stream PC's tournament replays (`Documents\Slippi\slp files`, ~2,100 real games, the test set for any change here), through the live detector: Solid clips about 0.2 a game, and so do the old limits at their defaults (4 hits, 30%, a kill).
- **Tuning the score:** `node app/scripts/clip-score.js <replay folder>` ranks a folder with it (`--csv` / `--labels` check it against good/bad labels). The labels come from `node app/scripts/clip-rate.js <replay folder>`: a local page that plays each kill in Slippi's playback Dolphin (one window, reused), takes Good / Bad / Skip (G B S, U to undo), shows the score only after the rating, and saves every rating at once to `app/data/clip-labels.csv`, near-the-bar kills first. `limitsInGame()` scores the old limits, which `--labels` reports beside the grades.

## To do on the stream PC

**Prove the plugin** ([BAIR.md](BAIR.md) steps 12–13 on build day). Install Source Record 0.5.0 and run `app/scripts/clip-feed-obs.js`; preflight then checks the filter, its length and its sound. Press the Clips tab's **Save clip**: the recent list naming the clip's file proves the vendor save and its event. If the save works but no name comes back, the event's shape differs from what `obs-client.js` reads (`VendorEvent`, `eventData.path`).

## Decisions (2026-11-28)

1. **What the HA break scene shows from a clip:** the game in the clip hole, and the clip's own cameras, cropped from the feed, in the frame's two camera holes.
2. **The clips' sound:** the game's sound only (the input the Clips tab already names as the game audio).
3. **Where it's built:** on `bair`, on top of ZAINITH. Hundred Acres got it when `bair` merged to master.
4. **The break plays the clips muted** (decided after the build, the same day). One media source, "Clip Feed · Clip", plays both ZAINITH's clips and the break's, and OBS mutes a source everywhere or nowhere, so the break is silent like ZAINITH. The clips keep the game's sound on disk.

## Before relying on it

- **Master has no OBS replay buffer path any more**, for either series: the Hundred Acres clipper and break need the clip feed and "Clip Feed · Break" set up ([BAIR.md](BAIR.md) steps 12–13). Going back: `git checkout pre-bair`, turn OBS's replay buffer on again and load `obs-scripts/auto_replays.py`.
- **The clip files are never deleted.** The library forgets clips past its 200, but the files stay in the feed's folder (`Videos\Clip Feed` by default), each a few tens of MB. Empty it now and then.
- **The buffer is an encode of its own**, always running: see BAIR.md's checklist step 20.
