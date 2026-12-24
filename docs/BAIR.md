# Bair Necessities: the CRT overlay set

The Bair Necessities overlay set: the decisions and their reasons, each phase's working notes, and the checklist for [setting it up in OBS on the stream PC](#setting-up-obs-on-the-stream-pc). **The OBS collection was built on the stream PC on 2026-12-17** ([The collection, built](#the-collection-built-2026-12-17)): every scene draws there and the channel change runs; the cameras in their holes and a rehearsal are still to do.

## What it is

Bair Necessities is a new tournament series, and it gets its own overlay **set**, not a re-skin. The set is old CRT TVs stacked in a lived-in 70s den. Every scene is a different TV, and a scene change pulls back to the wall and pushes into the next set. It runs on the app's existing data (the store, the event service, the stats) and the shared overlay runtime. Only the pages are new.

**The designs** are on a Design canvas: <https://claude.ai/artifact/XkBu26xxurXTW3b26sMW8f> (private to the owner).

| Board | What it is |
|---|---|
| `Main` | Singles gameplay. The tube bleeds off three edges behind a thin dark lip. Beside it is a 611px walnut panel holding the screen card, the name tapes, one split cam screen, two score knobs and the round's channel window. |
| `Doubles-Walnut` | Doubles gameplay. Each team has a cam screen with a team-colour lip, the logo card sits in the middle, and the knobs flank the round. |
| `PlayerTV-Charcoal` | Both player cams full-size in a charcoal-silver 16:9 CRT. The chin has the tapes, the stickers, two seven-segment score readouts and the round. |
| `PlayerTV-Stats`, `PlayerTV-OneCam` | The player TV's channels: the stats screen, and one player's camera on the whole glass. |
| `CastersTV-Bruin` | TOSHIBAIR, the commentary TV: the graphite TV/DVD combo with the casters' camera on the glass and their names in tape on the band. |
| `Bracket-Kodiak` | The bracket as teal and gold phosphor inside a silver SAMUSUNG widescreen. |
| `TVWall` | The den: every scene is one set in the stack. |
| `Motion` | The agreed moves: knob, tapes, stickers and card change. |
| `Part-*` | Components: tape, sticker, knob, counter, channel window, badge, cam screen, screen card, the TV bodies. |

**The look, in the owner's words: no "AI slop".** Use real photographed textures, keep plastic subtly matte (an even fine grain, never marbled or scratched), and avoid glossy or neon highlights and big blooms. The canvas palette: forest `#1E481A`, charcoal `#211E15`, brass `#BE9F32`, teal `#116C6A`. On-screen phosphor is teal `#66DACB` and gold `#E9C964`.

## Decisions

Each decision with its reason. Items marked † are defaults filled in during planning and confirmed with the rest.

### Structure

1. **A new page family in `overlays/bair/`, not a theme pack and not a switch.** Pages go at `/o/bair/gameplay`, `/o/bair/player-tv` and `/o/bair/bracket`, then `/o/bair/den`, all added to `PAGES` in `lib/server/overlays.js`. A Bair OBS scene collection points at them. *Why:* every scene has its own layout, which a theme pack can't carry. A layout switch on the same URLs would be one more thing to forget after an event, and the OBS scenes differ anyway because the geometry does. The Hundred Acres pages stay as they are.
2. **The shared runtime, but no pack tokens.**† Bair pages load `/o/shared/overlay.css` and `overlay-client.js`, which give them the motion vocabulary, `Overlay.h()`/`swap()`/`fitText()`, the `.ready` reveal and the state mirror. Their colours and fonts are their own (`overlays/bair/bair.css`), so whichever pack is active changes nothing on them. A theme switch still reloads them, which is harmless.
3. **Gameplay is one full-frame page with holes, and it adapts to doubles.** The page is 1920×1080: the tube's lip and the walnut panel are drawn, and transparent holes are left for the game capture (at 8,12, 1285×1056, Melee's 73:60 frame) and the cams. A doubles set redraws the panel in its doubles layout. Each layout's cams are a nested scene in "Bair Gameplay" (references to the same camera sources), and **the app turns on the one the set needs** over obs-websocket (`lib/bair/gameplay-cams.js`), timed to the page's crossfade, so only one layout's cams draw. *Why:* one scene for every set, nothing for the operator to switch; and the page can't cover the layout that's off, because the bottom team's hole overlaps the singles split screen's.
4. **Static art is baked to images; live parts are DOM.** A repo script renders each scene's static layer (the tube bezel, the walnut panel in both layouts, the TV bodies, the chins, the SAMUSUNG frame, later the den) to one PNG or WebP with headless Edge, from source HTML kept in the repo. The page draws that plate, with only the live parts as DOM on top. *Why:* no blend modes, texture filters or layered gradients get redrawn every frame in OBS, and the result matches the mockups exactly. An art change means re-running the script.
   - **Stickers are baked too:**† a die-cut white sticker per stock icon (every character and costume in `overlays/assets/icons/`), rather than outline filters on live elements.
   - **The tape's laminate grain and the CRT glass** (scanlines, smudge, vignette) are small baked images, not live SVG turbulence.†
5. **The screen card shares an engine with the side panel.** The side panel's data views, card choice, empty-card skipping, LuckyStats credit and rotation timing move out of `side-panel.js` into a shared module (`overlays/shared/`). The Hundred Acres side panel and Bair's screen each supply their own markup, stylesheet and card-change motion (rows cascading for HA, a CRT channel flip for Bair). *Why:* the cards are the same set (logo, sponsor, player cards, head-to-head, last game, set recap, just finished), and their rules must not drift. `tests/side-panel.test.js` has to pass unchanged across the move.
6. **Bair has its own moves, run through the app's plumbing.** A tape or sticker goes on and comes off as a corner curl that shows the piece's back (650ms), pinned where the piece is stuck (nothing slides), each piece worked from its own seeded corner, lean and pace; the knob clicks through detents; every screen's change is one tuner change that keeps the picture where it is and tears it sideways ([The moves](#the-moves)). These are Bair's own keyframes. They run through `Overlay.motion.play()` and `ms()`, with timers rather than animation promises. Their durations are authored so that at today's `--motion-tempo` (3) they land on the study's timings (for example, a 520ms slap is written as 520/3), so they follow the tempo if it ever changes. Text that changes in place (the round, the card rows) goes through `swap()` with a phosphor variant. *Why:* the physical feel is the point of the set, but one speed knob for the broadcast stays true.

### Live parts

7. **Name tape.** The tag goes on black tape. The prefix goes on a small teal strip, the pronoun on green, [L] on gold. Impact Label has no square brackets, so [L] prints as (L). The tilt (the tag within ±3°) and the letter jitter are **seeded from the set id and the side**, so every source and every reload draw the same tape for the same set. A new set peels the old tapes off and lays new ones on, each piece by its own seeded corner and at its own moment. A name edit within the set reprints that tape in place, at the same tilt. A long tag steps down a tape size, then condenses (`fitText`'s rules).
8. **Stickers, singles only.** A side's stickers are what it has played this set: the recorded games' characters plus the live game's. The newest goes on top, up to 3 distinct. A switch slaps a new one on, and a new set peels them all. Doubles has no stickers; the team colour goes on the cam lip.
9. **Score.** The walnut knobs show games won on a 0–5 face, turning with a small overshoot, and stay at 5 above that. The player TV's readouts are one seven-segment digit, 0–9.
10. **The channel window** shows the round on line 1 and the best-of on line 2, hidden when the best-of is None. Both come from the scoreboard, overrides included.
11. **The maker's badge**, "BAIR NECESSITIES Nº 2": the number is fixed, since Bair is one event. **A live screen shows a channel number** ("CH 05") **only for a few seconds after it changes to that channel**: the player TV's cameras and stats, the room camera on the player TV, TOSHIBAIR and SHINEY. The screen card's rotation shows none (the operator's call, 2026-12-20): only each card's title. Nothing shows one for arriving on air, and nothing live has one baked on (TOSHIBAIR's readout reads AV; SAMUSUNG's chin has no BRACKET tape). The den's TVs keep theirs: they're the wall's art.

### Scenes

12. **Bracket: Bair's own renderer over `layout.js`.** `layout.js` stays the shared engine (placement, connectors, pages, camera maths). Bair draws its own DOM and motion in place of `bracket.js`. *Why:* the SAMUSUNG board should be free to look and move like a CRT, not like HA's cascade.
13. **The bracket uses the app's own pages, scaled into the glass.** The server cuts pages once for the 1824×912 viewport, and the dock's page strip, the tour and the Board camera all run on them. Bair scales them evenly into SAMUSUNG's glass (1772×930). The mockup's big TOP 8 block becomes a slim title line (or moves to the chin), so the board gets about 93% scale. *Why:* keeping the app's pages keeps the dock and the screen in agreement; cutting Bair's own would mean the app has to know which family is on air.
14. **All four bracket modes from the start:** tour, held page, the Board camera (gliding on `layout.js`'s transforms) and Up Next. A page or view switch is the CRT channel flip. *Why:* the dock can put any mode on air, and a mode the page doesn't draw would leave the SAMUSUNG screen blank.
15. **Doubles cams:** one camera per team, one hole per team screen, no divider. Which camera goes in which hole is set in OBS.

### The wall

16. **The zoom uses OBS's Move plugin with live TVs.** Every live scene is nested whole in its TV inside one Den scene, and each channel has a camera on the Den. Exeldro's Move transition animates between cameras, so the game and cams stay live during the move. A camera is used only while it travels: a channel comes to rest on its real scene ("Bair Gameplay" and so on). *Why:* the TVs keep playing while the camera travels, which is the concept, and a rest on the real scene can't be soft or off by a pixel.
17. **The app chains two hops through a wide Den camera.** Move alone would pan straight across the wall at full zoom, so one press asks the app, over obs-websocket, to move to the wide Den and then into the target set once that move ends. OBS's own scene buttons still work and give the direct pan. A press is up to four switches: a cut from the real scene to its camera, the move to the Den, the move to the target's camera, and the rest on its scene.
18. **The OBS collection is built by a script from one geometry file.** A geometry file in `overlays/bair/` holds each TV's rectangle and each camera. The den page draws from it, and a script in `app/scripts/` creates or updates the Bair scenes, nested sources, transforms and the Move transition over obs-websocket. It touches only scenes whose names start with "Bair". *Why:* a TV rectangle off by a pixel misaligns the edges and softens the live scene inside; one source of numbers can't drift, and a fresh stream PC is one command. Any OBS calls it needs are added to `obs-client.js`, which stays the only module that talks to OBS.
19. **Channel keys go in a block of the dock's, Channel, plus hotkeys.** There's one key per Bair scene (Gameplay, Player TV, Bracket, Den), and the one on air is lit. The row shows only when OBS has scenes named "Bair…". Global hotkeys follow the app's usual rules: Ctrl, Alt or Win chords, exact modifiers, and a held key fires once. *Why:* the block is on Live, Break and Soon, and the hotkeys work from anywhere.
20. **The Den is also an on-air scene (pre-show and breaks), live where a feed exists.** The wall shows every channel's whole scene on its set: the gameplay console, the player TV, SAMUSUNG, TOSHIBAIR (the casters' camera), ZAINITH (the clips) and SHINEY, the break TV, a channel of its own (CH 2) whose Auto mode switches from STARTING SOON to BE RIGHT BACK once the event's first set is under way. Test bars, static and the sponsor set are art. Off air, ZAINITH loops the last 20 clips from one media source the app drives, and never clears: on the wall it's background. Its clearing belongs to the full-screen replay TV on air. The mockup's caption card and the CH tapes on each set were visual aids and are left out.

### The pages the mockups don't cover

21. **The stats popup, caster cards and highlights frame are Bair's own TVs, from their own mockups.** *Why:* a Hundred Acres-styled popup or caster card on a CRT den would break the set. The commentary TV is **TOSHIBAIR** full screen: the casters' camera on the whole glass and their names in tape on the band, on whenever the Casters block has them. The highlights frame is **ZAINITH**, the replay TV. The stats aren't a TV of their own but **a channel on the player TV**, where Hundred Acres puts its popup (over the player cams): the glass flips from the cameras to one phosphor stat screen while the popup is up, and back. The player TV also has **camera channels**: both cameras split, or one player's on the whole glass, from the dock's row and Ctrl+Alt+7/8/9.
22. **No Bair scene includes the Hundred Acres caster cards, highlights frame or popup**: the player TV draws the stats itself, as a channel. Because no Bair scene shows the popup, **Bair's screen card ignores the "popup is up" check**† that hides the side panel's stats cards: pressing Stats (or Auto) must not empty the Bair card. The dock's Stats popup still drives the HA pages.

### Assets

23. **Commit the plates, fonts, logo and web-sized textures; never the placeholders.** The repo is public, so all of these become public.
    - **Committed:** the baked plates and stickers; the fonts with their licence files; the Bair logo; and web-sized copies of the textures the bake reads, so any checkout can re-bake. The textures are ambientCG CC0 maps plus the owner's own walnut and GameCube photos.
    - **Fonts:** VT323 (the phosphor text), Oswald (the badge, knob and readout captions), Archivo (the SAMUSUNG chin, italic; the den's small print, upright), Permanent Marker (the wall's labels), all OFL or Apache, and **Impact Label Reversed** (the tape). Impact Label is free to embed, and any copy must carry its licence text: copy the Reversed `.ttf` with `info.txt`. The loose `overlays/assets/impact-label-font/` folder is left as it is. Every font is self-hosted, because venue Wi-Fi is unreliable.
    - **Never committed:** the full-resolution maps (`overlays/assets/textures/` stays gitignored), and the mockups' placeholder gameplay grab and camera photos of people.

### Testing†

24. **Lean, as everywhere in this repo.** Tests cover only failures that are invisible until they're on stream, extending the existing files: `overlays-static` resolves the new pages, plates and fonts; `side-panel` pins the extracted engine; `dock-static` covers the channel row's ids and route. Pure rules that could silently go wrong (the tape seed, the sticker stack drawn from the games) get a check in the file that covers that area. The visual check is a gitignored `.scratch/` rig that boots the app on a past event and replays `.slp` files ([TESTING.md](TESTING.md)), with headless screenshots of each Bair page set beside its mockup. Every phase gets a pass in real OBS on the stream PC before it goes live: render time in OBS's stats. **The stream PC runs the latest OBS** (33.0.2 or newer, whose browser is Chromium 150), so the Bair pages are built for that.

## Build order

Built in seven phases, each with its working notes below: singles gameplay, the player TV, the bracket, doubles, the wall, the TVs after the wall (stats channel, TOSHIBAIR, ZAINITH), and the den remade with SHINEY.

## Phase 1: working notes

What phase 1 built, and the rules settled while building it. `/o/bair/gameplay` is the singles gameplay frame.

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` | Every position on the page, in page pixels. The bake, the page and the OBS script all read it. |
| `overlays/bair/parts.js` | The parts' rules, with no DOM: the tube outline, the seeds, the tape look and sizes, the sticker stack, the knob's angles, the best-of line. Loaded by the page, the bake and the tests. |
| `overlays/bair/live.js` | The live parts: `Tapes`, `Stickers`, `Knob`, `Readout` (phase 2), `Channel`, `Badge`. |
| `overlays/bair/screen-card.js` | The screen card on the shared engine (`overlays/shared/side-cards.js`). |
| `overlays/bair/gameplay.html`, `gameplay.js` | The page: the plate, then the screen card, stickers, tapes and controls, in that order. |
| `overlays/bair/bair.css` | The fonts and the live parts' styles. |
| `overlays/bair/bake/` | The bake's sources: `kit.js` (each part's static half), `gameplay-singles.html` (the plate), `part.html` (the small layers), `textures.html` (canvas-made images). Never an OBS source. |
| `overlays/bair/plates/`, `stickers/` | What the bake writes. Committed. |
| `overlays/bair/fonts/`, `textures/` | The fonts with their licences, and the web-sized textures the bake reads. |
| `app/scripts/bair-bake.js`, `bair-obs.js` | The bake and the OBS script. |

### The bake

`node scripts/bair-bake.js` (from `app/`; `textures` or `plates` for half) opens each source in headless Edge (or Chrome; `BAIR_BROWSER` picks) from a small server of its own, so the sources use the page's urls, and captures each plate over the DevTools protocol (Edge 158's `--screenshot` flag stopped writing the file, and the last bake's plate passed for a new one). It takes about 5 seconds.

- **Plates** are screenshots on a transparent background. `gameplay-singles.png` is the frame: the bezel with the rim's shade falling onto the game, the walnut panel, the card's and camera screen's plastic, the knob bodies and the channel frame. The game hole and the camera glass are cut out; the screen card's glass shows wood, because the page's glass covers it.
- **Layers over live parts** are small images drawn at (0, 0): `card-glass-dark.png` and `card-glass-bright.png` (scanlines, vignette, dust and the rim's shade, over the card's text; the bright one is the logo's lit channel) and `knob-top.png` (the light that stays still while a knob turns).
- **Canvas-made images** come back from `textures.html` as data urls in the page's text (`--dump-dom`):
  - **A die-cut sticker for every stock icon**, ported from the canvas's sticker maker: 8× nearest-neighbour, a 13px white border from an exact distance transform, a shaded cut edge and a faint gloss.
  - **The glass dust**, as white whose alpha is the smudge's brightness × 8%. The canvas screen-blended the smudge at 8%, which is exactly this over a camera, and OBS blends it normally.
  - **The tapes' grain tile** (`tape-grain.png`) and **the static** (`static.png`): off-air snow, fine grain streaked along the scanlines. `bair.css` runs it as a CRT's: a new noise frame about every 33ms (the tile jumping in 24 steps), the brightness flickering, and a soft bright band drifting down the glass.
- **The badge's grain** (`badge-grain.png`) is the canvas's own noise, screenshotted unblended as a seamless tile (`part.html?part=badge-grain`).
- **Re-bake when** a look changes in `bake/` or a position changes in `geometry.js`. Re-bake too when an icon is added: `overlays-static` fails on a character or costume with no sticker.

**Where it differs from the canvas:** the canvas laid its grain on with blend modes (soft-light, overlay) and live SVG turbulence. A live part can't cheaply blend with a baked image, so the tapes' grain is light and dark specks with alpha, laid on normally. It's only a faint tooth (9%, 7% on gold): the tapes are a smooth plastic laminate, not vinyl. The plastic's grain blends exactly as before, inside the plate, and so does the knob's: it's baked onto the knob's rim, dial and hub, under the turning numbers and bar. The badge's blends live, exactly as the canvas did (soft-light, 40%): the badge is its own layer (its transform), so the only thing under the grain is its own brass. **Never bake a blend-mode layer on its own:** on a transparent image soft-light has nothing to blend with and comes out flat grey. The knob's grain did, and laid a grey film over the whole knob.

### The live parts

- **Tapes.** Each tag is anchored at its outer edge (P1's left at panel x 70, P2's right at 541), so the two mirror about the panel's centre.
  - **Size:** a tag wider than 226px steps down from the tag size to the small one, then condenses as far as it takes to fit (a squeezed name beats one cut off; a 20-character tag, start.gg's limit, is about 85%). A tag a size down is centred on the line. Widths are worked out from the font's 0.6em advance, never measured, so every source agrees: each character prints in a slot of exactly that, and an emoji or a CJK character, which come from a fallback font, in two (`parts.js` `glyphs`).
  - **The small strips sit clear of the tag, spread out.** The prefix (teal) sits above the outer end. [L] (gold) sits above the inner end, or the outer one when there's no prefix; on a tag short enough that it would meet the prefix, it goes on just past it. The pronoun (green, mini) sits under the inner end. None laps the tag: each is set in 0–10px from its end and 3–7px off the tag, seeded per piece, and stays on the panel (`bounds`) and on its own side of the middle (`limit`): two long tags never meet.
  - **Tilts:** ±3° for the tag and ±7° for the strips. Each is seeded from the set id, the side and the piece, never the text.
  - **Changes:** whatever changed (a new set, a name, a strip that moved, Switch Sides) peels off first, and its new piece is laid on once it's off: the relay, 1088ms after the change (the slowest peel, the last piece's stagger and a beat; `live.js` `LabelClock`). What didn't change stays on. A change that lands while pieces are coming off waits, and the relay lays on the latest. The tapes and the stickers keep the same clock, so Switch Sides takes both sides' tapes and stickers off together and lays them all back on together.
- **Peeling** (`live.js` `curl`) is a pinned curl, for tapes and stickers alike: **nothing slides**, the piece stays where it's stuck and only the fold moves. A fold line at a lean crosses the piece; behind it the piece is down (a `clip-path` half-plane), past it is the flap, turned up about the fold and drawn foreshortened (scaled along the fold's normal by the angle's cosine): its front under 90°, its back once folded over (a tape's dull adhesive in its own colour, a sticker's white die-cut back, masked to its outline), with a crease shading along the fold, cut to the piece's own shape (a strip across the whole half-plane showed, with its shadow, far outside the piece).
  - **On** (600ms × pace, a little quicker than the peel): **carried in, then smoothed down.** The piece arrives held by its corner, turned up and a few px off, its shadow loose, until the edge opposite the corner touches down (the first 27.5%); then the fold rolls across to the corner, smoothing it flat, and the shadow tightens to rest with it, so the piece is still the moment it's down. **No press and no sheen** (removed 2026-12-20): the lay used to end with a press (the shadow snapping tighter than rest, a squash to 98%, then 100.4%) and a bar of light across the piece, and with up to ten pieces going on within a second, that motion and light after each one was down read as flashing, even with the sheen faint. The carry and the smoothing kept their speed: the lay is 750ms less the press.
  - **The blink after it's down** (fixed 2026-12-20): pieces still blinked out and back now and then after they were laid. Three causes, each measured in the showcase (a frame probe, and a check that holds every piece on its last frame and diffs it against the piece at rest), and each now pinned to zero:
    - **The end was spread over nine timers**, one per animation and then the flap's removal, and a frame could fall between them (2 pieces in 58). It showed the flap half taken down, its clip off while its back or its crease was still drawn over the piece. `curl` now ends everything in one task.
    - **Stickers shifted when they came to rest.** While its clip and shadow animate, the picture is on its own GPU layer, and Chrome filters a turned picture differently there than painted into the page: up to 31 levels across the whole sticker the moment it was down. `.bair-sticker > img` stays on a layer at rest (`will-change: transform`). Tapes come out pixel-identical either way.
    - **A strip of shadow at one end** was cut off while the move held its last frame, then grew back: the fold jumped from 4px short of the corner to 40px past it, and the stuck part's clip, only the diagonal + 40 deep, then stopped short of the far end's shadow. The fold now rolls to 16px past the corner (`LAID_PAST`), clear of the shadow at both ends.
  - **The blink as it's laid** (fixed 2026-12-20, the fourth cause, and the one behind most of the flicker): about one show in three, on every scene, a piece blinked for a frame as its lay ended, to a slanted sliver of its far end (MOSSBACK down to its K) and back. **Chrome composites a `clip-path` animation**, painting its mask off the main thread, and as the animation ends it can draw a frame of that mask at an early keyframe. Recorded in the showcase (CDP screencast at about 60fps, every piece's box diffed frame by frame against the piece at rest, each blink matched to its own piece's animations): 3 shows in 10 on Replay, each blink within a frame or two of the end of that piece's clip. With the clips on the main thread, 0 in 10. **Every Bair `clip-path` animation runs on the main thread** (`live.js` `onMain`: a custom property in the keyframes, which Chrome never composites, so the trace shows `compositeFailed` 8192). The lay's fold goes with them, all of it (the turn and the crease too), so a busy frame can't open a seam between the clip and the flap; the piece's carry stays on the compositor, since it moves the whole piece. The TV's channel-change black (`GlassFlip`) is a held clip too and goes the same way. `tests/bair.test.js` fails if a clip or a part of the fold is left to the compositor. The stats popup's wipes are composited clip-paths too, left as they are: they need the compositor while the popup builds, and nobody has seen them blink.
  - **A tape's flap is drawn beside its tilt, turned as the tilt is, not inside it**: inside, the stuck part's clip cut away every flap still on the corner's side of the fold, which is all of one being laid on, so until 2026-12-20 a tape only wiped in while a sticker curled.
  - **Off:** the corner comes up just past upright (95–106°) and is held there while the fold rolls across the piece (a flatter fold read as a slab sliding off), then it leaves a few px the way the fold went, fading.
  - **Seeded:** each piece's corner, lean (tapes 5–15°, stickers 28–56°), angles and pace (0.9–1.12 of the base time) come from its seed, so no two pieces of a set move alike and every source moves them the same.
  - The keyframes are sampled (16 points off, 31 on, for the carry and the smoothing; linear between), so the clip, the flap and the crease move as one and every clip and transform list keeps its shape. The half-planes are sized to the piece's diagonal: clips thousands of px wide under the drop-shadow filter cost 150–990ms frames.
- **Stickers.** `stickerStack()` is what the side has played: each recorded game's character, then the live game's.
  - **The stack:** newest on top, three different characters at most. A character played again goes back on top, and a costume change peels that sticker and lays the new one on.
  - **Spots:** each sticker keeps one of three spots while it's on, so nothing slides, and a new sticker takes a free spot.
  - **Order:** stickers come off top first (one under another can't lift until it's clear), and the new ones go on bottom first, on the tapes' relay, once the ones coming off are off, so one is never laid under a sticker still on its way off.
  - **Whose stack it is:** the side's entrant (a typed name's tag), so Switch Sides peels both stacks and lays them back on the other sides.
  - **They come off and go on with the tapes, every time:** the layout change, the room camera on the player TV, and another channel picked (Labels on the wall).
  - **Timing:** the page waits a moment after `game:start` (300ms) and `game:end` (1.5s) before redrawing, because the event can land before the state patch that carries the characters or the recorded game. Drawing in between would peel a sticker and stick it on again.
  - **No stickers** in doubles or a crew battle.
- **Knobs** turn the numbers and the grip bar together, **clicking through every detent they pass**: up to just past each (2.5°), then dropped into it. One step takes 420ms, each further one 210ms more, never past 1300ms. A number lights as the dial drops into its last detent.
- **The channel window** prints the round and the best-of line ("Bo5" → "BEST OF 5", none for None). Its font sizes are worked out from the text's length, like the canvas's, and a change is `swap()`'s new `phosphor` motion: the text dims out and blooms back in where it stands.
- **The badge** reads "BAIR NECESSITIES Nº 2", fixed (`parts.js` `EDITION`): Bair is one event, so the loaded tournament's name doesn't set it (the operator's call, 2026-12-20).
- **A doubles set** gets the doubles layout (phase 4). The player TV has none: there a doubles set shows each team's name (or its players' tags) on its tape, and no stickers.

### The screen card

The screen card shows the side panel's cards, through the same engine and by the same rules: the logo, the sponsor, each player, the head-to-head, Last Game, Set Recap and Just Finished.
- **No crew cards.** Crew battles aren't Bair's.
- **The popup check is off** (`respectPopup: false`, decision 22). `tests/bair.test.js` pins that raising the popup leaves Last Game in the rotation.
- **Titles:** each card's title sits top right, with no channel number. The logo is a lit, near-white screen; the rest are dark glass in teal (left player) and gold (right player).
- **A card change is the tuner change** (`live.js` `Tuner`, which SAMUSUNG and the player TV use too). **The picture stays where it is**: it loses horizontal hold, snapping a few px side to side and skewed like a torn line, and dims out (300ms) under a black roll bar; static comes up in one hard step and fades (420ms); at 330ms the next comes up in place, tearing less each time, and locks with a small lift of brightness (460ms), as a second bar runs down the glass. Nothing travels up or down but the bar. New data for the card on screen gets a shorter change.
- **The luckystats credit** sits on the player and head-to-head cards whenever their numbers show.
- **Long text:** names, tournaments and stages shrink to their floor (`fitText`/`fitGroup`), then end in an ellipsis, never cut mid-letter. A round prints abbreviated (WQF, R2); one the screen doesn't know prints as it is, capped at a third of its row (Current Run) or in a 96px badge (Just Finished). A region too long for its box gives way before its place.

### The moves

Durations are the Motion board's, written as its time ÷ 3, so at today's `--motion-tempo` (3) they land on the board's timing and follow the tempo if it changes (`BairLive.at3`). Every wait is a timer.

| Move | Board time | Curve |
|---|---|---|
| Tape or sticker laid on (tapes 0/190/340/480, stickers 260/370/480 bottom first, + up to 80 each, seeded; the right side 150 after the left, and each caster 150 after the one before) | 600ms × the piece's pace (0.9–1.12) | carried in by the corner (the first 27.5%), then the fold rolls in-out to 16px past the corner and the shadow settles with it; it ends in one task, and nothing moves or changes once it's down |
| Tape or sticker peel (tapes 80ms apart, stickers 90) | 650ms × pace | pinned curl: corner held at 95–106°, fold rolls in-out to 80%, then leaves |
| A label changed: off, then its new one on | the relay, 1088ms after the change | |
| Channel change: pull back / push in | 900 / 1150ms (OBS's clock, not the tempo) | Move's quartic in-out / quintic in-out, set by the app on each hop |
| Channel change between the stacked sets (Gameplay ↔ Player TV): the tilt | 700ms (OBS's clock) | Move's cubic in-out |
| Knob turn | 420ms + 210ms a further detent, at most 1300ms | per detent: `(0.45, 0, 0.6, 1)` to just past, `(0.2, 0.9, 0.3, 1)` into it |
| Tuner change: out / in / static | 300 / 460 / 420ms | sideways tears, each a snap `(0.6, 0, 0.4, 1)`; in locks with a brightness lift; the static one hard step up, then fading; silent |
| Readout segment on / off | 240 / 170ms | on strikes (dim, full, dip, full); off fades its fill |

### The static's sound

None: every static is silent (the operator's call, 2026-12-20; the hiss it had is gone). No Bair page makes a sound, so `bair-obs.js` sets **Control audio via OBS** off on every page's source.

### The visual check

`.scratch/bair-rig/` (gitignored) is `app/scripts/screenshots/screenshots.js` with a Bair scene: the Grand Final of the scrubbed `hundred-acres-51` capture, its score cleared, three games played (P1 Marth then Sheik, P2 Fox), a fourth live and the stats popup's numbers built from stand-in reads. Run it with `python .scratch/bair-rig/make.py`, then `node .scratch/bair-rig/shots.js [names]`.
- **Shots:** every screen card held, the rotation, a flip mid-way and a knob turning.
- **Composition:** `compose.html` puts the mockup's stand-in game grab and camera photos in the page's holes, as OBS does.
- **Errors:** the page's errors and warnings are printed as they happen.

**The showcase** (`node scripts/bair-showcase/showcase.js` from `app/`, then http://localhost:5096/; `bair-showcase` in the browser pane) is every Bair page played by hand, committed. It's the same offline app (`scripts/screenshots/stand-ins.js`, shared with the README shots) plus the real Bair modules talking to a stand-in OBS that keeps OBS's timing, so a channel change is the app's own sequence. The monitor is the wall with each scene nested on it, framed by the camera on the program; each move is a numbered button (G gameplay, T player TV, K SAMUSUNG, B TOSHIBAIR, U ZAINITH, S SHINEY, C the channel changes by tape number), with a loop. The game and camera pictures are the mockups', in the gitignored `scripts/bair-showcase/pictures/` (`gameplay-clean.jpg`, `cam-left.jpg`, `cam-right.jpg`, `cams-both.jpg`); without them each hole shows its name.

### Still to check for phase 1

- **The OBS script**, run against the real collection on the stream PC, then a screenshot with the game and cameras in place.
- **OBS on the stream PC:** render time in OBS's stats, the flip and the knob in motion, and the page's fonts loading.

## Phase 2: working notes

`/o/bair/player-tv` is both player cameras full size in the charcoal-silver set (the `PlayerTV-Charcoal` board), with the chin under them. It runs on phase 1's parts, at the player TV's places and finishes, plus one new part: the score readout.

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `playerTv` | The bevel, the camera glass (1620×911 at 150, 28, split down the middle), the grilles, the trim, and the chin's tapes, stickers, readouts, channel window, badge and power light. |
| `overlays/bair/player-tv.html`, `player-tv.js` | The page: the plate, then the stickers, tapes and controls. No screen card and no popup (decision 22). `window.BairPlayerTv` in devtools. |
| `overlays/bair/bake/player-tv.html` | The plate's source: `kit.js`'s `tvBody`, `camScreen` (no lip), `readoutBody`, `channelBody(…, "chrome")` and `powerLed`. |
| `overlays/bair/plates/player-tv.png` | The plate. The camera glass is the one hole. |

### What's the same, and what isn't

- **Tapes** print a size up: the tag at xl (42px), the strips and the pronoun at small. A tag condenses to 88% at xl before it steps down to the tag size, then the small size, so a 7-letter tag still prints at the board's size and a 15-letter one prints small but whole; past that, phase 1's rules. Each tape is anchored at its outer edge beside the stickers, and its anchor's `limit` keeps the corner strips and the pronoun off the readout's buttons.
- **Stickers** are phase 1's stack and spots, scaled to the anchor's size (70px here): `SPOTS` are written for a 66px top sticker.
- **The channel window** has a chrome frame and teal phosphor (`Channel(…, "teal")`); **the badge** is chrome (`Badge(…, "chrome")`). Both are phase 1's parts.
- **The readout** (`Readout`, `parts.js` `readoutGeom`, `segmentPoints`, `SEGMENTS`) is the `Part-Counter` board's: one seven-segment digit, 0–9 (a score past 9 shows 9), slanted 6°, unlit segments at 7% so they stay faintly visible, and a short bloom. The plate has its ▲/▼ buttons, the window, the smoked glass and its mesh, and GAMES; the page draws only the seven segments over them. A segment that comes on strikes like a cold tube (dim, full, a dip, full: 240ms on the board's clock); one that goes off fades to its unlit 7% (170ms).
- **The plate's grain** is soft-light, baked onto the body it blends with (the case and the bevel), as phase 1's.

### Still to check for phase 2

- **The OBS script** on the stream PC, then a screenshot with the cameras in place: whether 808×911 crops the players well, or wants an operator's framing (a crop at the hole's shape survives a re-run).
- **OBS on the stream PC:** render time, the readout's flicker, the fonts.

## Phase 3: working notes

`/o/bair/bracket` is the bracket as teal and gold phosphor on the SAMUSUNG set's glass (the `Bracket-Kodiak` board). `overlays/bracket/layout.js` stays the engine: it places the cards and connectors, cuts the pages and does the Board camera's maths, for this page exactly as for the Hundred Acres one. Only the drawing and the motion are Bair's.

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `bracket` | The tube (1796×954 at 62, 28), the surround, the lip, the glass (1772×930 at 74, 40), and in the glass's own pixels the channel, the title line, the page bars and the board box. |
| `overlays/bair/bracket.html`, `bracket.js` | The page: the plate, then the glass (the picture, the channel, the static, the glass's top layer). `window.BairBracket` in devtools. |
| `overlays/bair/bake/bracket.html` | The plate's source: `kit.js`'s `samusungBody` (the body, the surround, the tube, the dark glass and the chin). |
| `overlays/bair/plates/bracket.png`, `samusung-glass.png` | The plate (no holes: the bracket is all page), and the scanlines, dust and dark edge over the picture (`part.html?part=samusung-glass`). |

`node scripts/bair-bake.js plates bracket samusung` re-bakes just these two: `plates` now takes names to filter by.

### The board on the glass

- **The app's pages, scaled.** The page holds the app's board viewport (`layout.VIEWPORT`, 1824×912) at `board.w / 1824` (0.864) in the glass, under the title line. Inside it everything is at `layout.js`'s sizes, so a page is drawn, fitted and centred exactly as the dock cut it, and the Board's camera transforms apply unchanged. **A small page is drawn larger**: up to 1.19 where the dock stops at 1 (`bracket.js PAGE_MAX`), so Top 8 fills the glass. The cut and the Board camera aren't changed by it.
- **The slim title line** replaces the mockup's big TOP 8 block: the view in gold, then the tournament · event in teal, both fitted to the line, with no channel number (decision 11), and a bar per page sits top right, the one up filling over its hold.
- **Cards:** the mockup's, at `layout.js`'s card size (320×88): seed, stock icon, prefix and tag, the drop-in chip and the score well. A finished row's winner has a gold well; the loser dims. A set being played has a gold border, and an empty slot says TBD, or WINNER OF / LOSER OF its feeder. Round headers are pills, solid behind the text, so on the Board they can ride over the cards.
- **All four modes:** the tour and a held page, the Board (the whole pruned view under the dock's camera, its headers pinned while their side is on screen) and Up Next (a grid, each card under its round · pool and an ON STREAM / LIVE / READY chip).
- **Text:** everything prints in capitals, as on the screen card. Names shrink as a group, then alone to 60%, then end in "…". A prefix longer than 8 characters is cut to 7 and "…", because a team name spelled out pushed the tag off its card. The small labels (the drop-in chip, a prefix, IF NEEDED) never print under 12px on screen: on a dense page they grow to stay readable (`--s`, the board's scale on screen).

### The moves

- **A page, view or mode change is the tuner change**, the screen card's own: the picture (the title line, the bars and the board) stays put, tears sideways and dims under the black bar in a pulse of static, and the next comes up in place and locks. The channel number and the glass stay put. Anything that arrives mid-flip is drawn at the swap.
- **A data change** (a score, a reported set) **redraws in place**, with no motion.
- **The Board's camera glides** (1200ms on the board's clock); a jump of more than a screen, or in or out of the Overview, is a channel flip instead.

### Where it differs from the mockup

- **Smaller type:** the board runs at the app's card size (320 wide, names at 30px), and the glass holds it at 86%. On a Top 8, the names print about 26px on screen against the mockup's 32px. That's the cost of keeping the dock's pages (decision 13).
- **The chin** says NTSC 1.02 on the left where the mockup said 16:9 WIDE. Its SAMUSUNG wordmark is `kit.js wordmark.samusung` (see The makers' names, phase 7).

### Still to check for phase 3

- **OBS on the stream PC:** render time with the flip and a Board glide, and the fonts.

## Phase 4: working notes

`/o/bair/gameplay` now has two layouts, singles and doubles (the `Doubles-Walnut` board), and the set on the scoreboard (`isDoubles`) picks one. Doubles keeps the tube and lays the panel out again: a camera screen per team, top and bottom, with the team's colour on its lip; each team's tapes; a smaller screen card in the middle with the round's channel window and the badge beside it, flanked by the two knobs. No stickers.

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `gameplayDoubles` | The two team screens (547×294 glass each, at panel 32, 26 and 32, 760), the card (340×232, the canvas's compact one: lip 9), the team tapes' rows, the knobs (92), the channel window (195×80) and the badge (12px). `LAYOUT_SWAP` is the change's clock, read by the page and the app. |
| `overlays/bair/gameplay.html`, `gameplay.js` | Both layouts, each its plate with its live parts in a `.bair-layout` of its own. `window.BairGameplay` has the showing layout's parts at the top level, both under `layouts`. |
| `overlays/bair/bake/gameplay-doubles.html` | The plate's source: `kit.js`'s `bezel`, `walnut` (two holes, the board's plainer shading, no screws), `camScreen` per team (`divider: 0`), `cardBody`, `knobBody`, `channelBody`. |
| `overlays/bair/plates/gameplay-doubles.png`, `card-glass-*-doubles.png` | The plate, and the small card's glass layers (rim shade 18, as the canvas's compact card). |
| `app/lib/bair/gameplay-cams.js` | Which layout's cams "Bair Gameplay" draws. |

### The doubles panel

- **Team tapes** (`live.js` `teamTapePlan`): each player's tag on its own black tape, the first ending in a slash ("ALDER /"), in a row, the second slapped over the end of the first (10px) and set a little off its line; the team's (L) on gold above the first tag's outer end. No prefixes or pronouns: four players' worth buried the panel. Both tags step down a size together, then condense together, to keep the row clear of the knob (a pair of 20-character tags condenses hard, but whole). A team with no tags prints its name.
- **The lip's colour** (`TeamLip`) is the side's `color`, which Slippi gives at a game start: a stripe round the glass, the screen's dark edge run up to it. A new set has none, so the lip is plain until the first game, and the stripe fades in.
- **The screen card** is a second card on the shared engine, `mount(…, { compact: true })`: the logo, the sponsor and Just Finished only (what doubles leaves of the rotation), the channel line on Just Finished alone, and Just Finished as three sets, each two lines (the winner over the loser, the scores beside them).

### The change between layouts

On the page's clock (`LAYOUT_SWAP`, at tempo 3): the old layout's tapes and stickers peel (970ms: the 650ms curl at its slowest pace, 728ms, and the last of four pieces' 80ms stagger), then the old layout fades off the new one (520ms, `--ease-out`), which sits whole underneath, so the bezel the two share never dims. The new tapes and stickers go on as the fade ends. A set loaded mid-change is drawn when it ends; a change back mid-way runs again after it.

The app turns OBS's cams on the same clock, assuming the page's tempo of 3: the incoming layout's cams on as the fade starts, the outgoing off as it ends. On every connect to OBS it says the layout at once. With no "Bair Gameplay" scene in OBS (a Hundred Acres setup) it does nothing and says nothing. It talks to OBS through `obs-client.js` (`setSceneItemsEnabled`, `onConnected`), which stays the only module that does. Like the clipper, it needs the OBS connection, which is open while **Watch OBS** or the clipper is on.

### Still to check for phase 4

- **The OBS script** on the stream PC, then a doubles set loaded with the scene on air: the cams turning over with the crossfade, and each team camera's crop in its 547×294 hole.
- **OBS on the stream PC:** render time with two screen cards running (one hidden), and the crossfade.
- **The tempo:** the app's camera timing assumes `--motion-tempo` 3. If the tempo changes, the cams turn over at the wrong moment of the fade.

## Phase 5: working notes

The wall. `/o/bair/den` is the 70s den's TV wall as one baked plate, the OBS script builds the Den around it, and the app changes the channel: the camera pulls back to the wall and pushes into the next set.

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `den` | Every set's 16:9 front (`faces`, phase 7's table), what OBS nests where (`nested`: the front and the scene's scale there) and each channel's camera (`cameras`: the wall's scale and position in that camera's scene). |
| `overlays/bair/den.html`, `den.js` | The wall's plate; since phase 7 the page connects and nothing else (the sign is SHINEY's, `BairParts.soonSign`). |
| `overlays/bair/bake/den.html`, `bake/den-holes.js` | The plate's source, first generated from the canvas's TVWall board (`.scratch/bair-rig/gen-den.js`), without the caption card and the CH tapes. `den-holes.js` checks every front against `geometry.js` (over 0.5px off fails the bake) and draws the VHS spine's tape (phase 7). `?probe` prints the rects. **It's edited by hand** (the GameCube and controllers on the floor, below, the notebook, the fronts' cases): re-running the generator would undo that. |
| `overlays/bair/plates/den.png`, `textures/` | The plate, and the textures its bake reads (pine panelling, the wood grains, paper, shag, and the GameCube and its two controllers, `gc-cube.png` and `gc-pad-black.png`, cut from the owner's photo `gc-set.png`, which is kept as their source; `gc-pad-indigo.png` is the black pad's photo with its shell recoloured indigo, buttons and grey caps kept, and the cord stubs along its top edge cut off but for the one the cable goes into, which stays black, because the black pad's lie on the floor is the one that reads, and it's laid at the black pad's size, turned 16° so the two aren't twins). The cube sits down and right on the rug, away from the TV. On the floor each sits in the room: a soft contact shadow under it, a darker one where it touches the shag, and the cords lying on the carpet into the console. |
| `app/lib/bair/scenes.js` | Every Bair scene's and source's name, and the channels (id, label, tape number, real scene, camera, hotkey action). |
| `app/lib/bair/channels.js` | The channel change (below). `plan()` is the pure part. |
| `app/lib/obs-client.js` | New calls: OBS's events (`onObsEvent`), the scene list and program, the transitions, `switchScene`, `setTransition`, input settings, `ensureInput`, `setInputMute`. Still the only module that talks to OBS. |
| `app/lib/bair/game-switch.js` | The game's source: the mirror during a game, the capture card between them, picture and sound. |
| `app/lib/bair/auto-channel.js` | The Channel block's **Follow the game** switch. Its setting is `app/data/bair-auto.json` (gitignored). |
| `app/public/dock/` `#bair-row` | The Channel block. |

### The Den in OBS

The wall, bottom to top (each camera scene holds these pieces itself; there is no wall scene since 2026-12-17, below):

1. **"Bair Den · Screen black"**, a black colour source the size of the frame.
2. **"Bair · Den page"**, the plate.
3. **Every channel's scene nested whole** on its set's front (`geometry.js` `den.faces`, `den.nested`; see [The wall nests whole scenes](#the-wall-nests-whole-scenes), phase 7).

**"Bair Den"** is the wall at 1:1, and each **camera** ("Bair Den · Gameplay camera", "· Player TV camera", "· Bracket camera", "· Commentary camera", "· Replay camera", "· Starting Soon camera") is the wall scaled until its set fills the frame. **A camera holds the wall's pieces, each at its place composed with the camera's** (`denScenes` in `scripts/bair-obs.js`), never the wall nested as a scene of its own. **OBS draws every nested scene into a texture the canvas's size first** (`item_texture_enabled` in libobs' `obs-scene.c`: true for any scene item that is a scene), so until 2026-12-17, when each camera held one "Bair Den · Wall", the zoom was the wall at 1920×1080 blown up 2.5–6×: the push-in ended on a soft, pixelated TV, and the rest jumped to the sharp real scene. Now each channel's scene is its own canvas-sized texture drawn at the camera's scale, so at full zoom it is 1:1, the same picture as the rest (checked on the stream PC: every camera's frame against its real scene, no pixel different). Only the plate (the den page, a 1920×1080 browser source) is still blown up on the way in, round the set.

Move matches items by name and moves each on its own path, from one camera's place to the other's. With every piece on a straight line and the same easing, that is the whole wall zooming as one; **a curve would bend a near piece's path more than a far one's and warp the wall mid-move**, so the script sets **"Bair Move"**'s `curve_match` to 0, turns off part-of-name matching and leaves nested scenes whole (`MOVE_PATH`; the easing and duration are the app's, set on each hop: The channel change, below). obs-websocket only reaches the current transition's settings, so the script makes "Bair Move" current for that and puts the operator's back. A re-run takes the old "Bair Den · Wall" out of each camera and removes the scene.

### The channel change

- **A press** (the dock's row, Ctrl+Alt+3/4/5/6/1/2/0, `POST /api/bair/channel`) is up to four switches, each waited out: a cut from the real scene to its camera (the same picture), a move ("Bair Move") to "Bair Den", a move to the target's camera, and the rest on the target's real scene, a cut. The Den's own channel stops at the wide shot.
- **Gameplay ↔ Player TV tilts** (since 2026-12-20, the operator's call): it's most of the stream, between games that can be 5–10s apart, and the full pull back and push in was too much for it. The player TV sits straight above the gameplay console on the wall, so the change is the cut to the camera, **one 700ms Move from camera to camera** (cubic in-out) with no wide shot, and the rest: the camera tilts up or down the stack. **Both sets keep their labels throughout** (the operator's call, the same day): the pair are picked together, so going back and forth peels nothing, and only a change to another channel takes them off (Labels on the wall). The pairs are `channels.js` `TILTS`; every other change still goes through the wall. A press for the stacked set made while the camera is still on its way out tilts there without going on to the wall (each step is planned afresh).
- **Every switch, a cut too, is over when OBS says its own transition ended**: the `SceneTransitionEnded` after the `SceneTransitionStarted` it caused, never on a timer of its own; the timer (the move plus 4s, a cut 600ms) only stops a lost event from hanging the change. **Until 2026-12-17 a cut waited only for `CurrentProgramSceneChanged`**, which comes ~15ms before the cut ends: the next switch swapped the transition mid-cut, the cut's late end was taken for the move's, and on the stream PC every change after the first cut short its moves and ran a step behind (the rest went out as a 1.2s move). The stand-in OBS in `tests/bair.test.js` and the showcase now send the events in OBS's order, and the test fails a switch sent while a transition is still running.
- **A press while the camera pulls back** changes where it goes. **One while it pushes in waits** and goes on from there (`next`, since 2026-12-23; it was refused before). Only the last press is kept, so a burst is never a queue of moves.
- **The operator's transition and its duration are put back** when the change ends. From a scene that isn't Bair's, the change is one cut.
- **Quick out, soft landing:** the pull back is 900ms on a quartic in-out, the push in 1150ms on a quintic in-out, which leaves the camera easing onto the set. The app sets Move's easing (`easing_match` in-out, `easing_function_match` quartic or quintic) and duration on each hop (`channels.js` `HOPS`, through `SetCurrentSceneTransitionSettings`), so whatever the transition was left on in OBS doesn't matter. `config.BAIR_MOVE_MS` overrides the lengths: one number for the pull back and the push in, or `{ out, in, tilt }`. **OBS answers `SetCurrentSceneTransition` before it has switched** (its UI thread does it a moment later; found on the stream PC, 2026-12-22), and settings sent in between go to the transition before: a Fade refuses them, which failed the change partway, and any other would have taken the easing as its own. So `obs-client.js` waits until OBS reports the transition as current before it sends them.
- **Without "Bair Move"** (the plugin missing, or broken by an OBS update) a press is one 300ms fade straight to the target's real scene (a cut if OBS has no Fade), and the cameras aren't needed. The keys stay on; the row's tip says the zoom is off, so a plugin can't take the channels off air.
- **The dock's row** shows only when OBS has scenes named "Bair…". The key on air is lit, and the one the camera ends up on (`next`, else `target`) pulses while it travels. **One missing scene costs only its own key** (since 2026-12-22): a channel whose scene OBS lacks is off and the tip names it; a camera missing on the way makes that change a fade. A change that fails partway ends on a plain cut to the channel asked for, so the air is never left on a camera. The app tells the dock as the sticky `bair_channel` event ([BRIDGE-API.md](BRIDGE-API.md)).

### The game's source, and the Auto channel

Since 2026-12-22, Bair only (Hundred Acres has no capture card, and `lib/setups/scene-switcher.js` does its player camera).

- **The mirror during a game, the capture card between games**, picture and sound together, whatever channel is on air. The mirror's window stays up and black between games, so the card can't just sit under it: it lies over the mirror in "Bair Gameplay" and "Clip Feed", and the app turns it on and off, with its sound (`--card-audio`) in "Bair Audio".
- **The mirror itself is never hidden**: OBS unhooks a game capture that shows nowhere, and hooking it again takes seconds. "Bair Audio" holds it too, off the frame's right edge, so its sound is on every channel; it's silent with no game on. OBS mixes a source once however many scenes hold it (33.0.3's `audio_is_duplicated`).
- **Items are switched, never mutes**, so a mute in the mixer stays the operator's.
- **On:** a game has started and the mirror has a picture. **Off:** the game is over and the mirror has gone black, 4s after the end at the latest (measured on a real game: it held its last frame, then went black 1.8s after the end). A mirror black for 2s mid-game gives way to the card. A `.slp` that hasn't grown for 20s (a pause, a Wii reset, which writes no end) counts as no game until it grows.
- **Follow the game** (the switch at the end of the Channel block, on by default): with the Player TV on air a game's start puts Gameplay on, and its end brings the Player TV back, as the source changes. **No other channel is ever left**, the Den included; going to the Player TV with a game live sends the camera on to Gameplay. So the Player TV can't be held during a game with it on. A pause changes the source, never the channel.
- **OBS's health** checks the sound that's on now (`gameInput`), not the input picked under Settings → OBS.

### Still to check for phase 5

These are all on the stream PC: the checklist below has the steps.

- **GPU with the Den on air.** Every nested scene renders whole, even small: the wall draws the gameplay, the player TV and the bracket at once.
- **The cameras against the real scenes.** At the end of a push the camera and the real scene should be the same picture; a jump at the rest means a transform is off.
- **Move's behaviour with nested scenes.** The forums report Move being flaky with them. The design doesn't rely on Move matching anything inside the wall, only the wall itself.
- **SHINEY's Auto sign** on a real event day: STARTING SOON before the first set, BE RIGHT BACK after.
- **The fonts:** Permanent Marker (`fonts/PermanentMarker-Regular.ttf`, Apache 2.0, with `LICENSE-PermanentMarker.txt`: the VHS labels) and upright Archivo (`fonts/Archivo-Variable.ttf`, OFL, the same `OFL-Archivo.txt` as the italic: the den's small print) came from Google Fonts' repository on 2026-11-27, and the plate is baked with them. Only the bake uses them; `bair.css` declares them, and no live page downloads them.

## Phase 6: working notes

The player TV's channels, from the canvas's `PlayerTV-Stats` and `PlayerTV-OneCam` boards. The player TV now changes channel: **both cameras** split down the middle (as before), **one player's camera on the whole glass**, and **the stats channel** while the stats popup is up. Each picture has its own channel number, never one of the wall's (0–6): both cameras CH 07, left CH 08, right CH 09 (their hotkeys' numbers), stats CH 10, the room CH 11 (the operator's call, 2026-12-20).

### Where things live

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `TV_FLIP`, `tvViews()` | The channel change's clock (the app's too) and the holes each camera view fills: both are the split halves, left and right the whole 1620×911 glass, which a 16:9 camera fills uncropped. |
| `overlays/bair/player-tv.html`, `player-tv.js` | Under the plate, on the glass (clipped to its bowed outline): the divider between the two cameras, the stats channel, the channel's number after a change, and the black and static of the change. The divider moved from the plate to the page, so one camera on the whole glass has none. `BairPlayerTv.state()` in devtools. |
| `overlays/bair/tv-stats.js` | The stats screen, built from `setStats` (below). |
| `app/lib/bair/player-tv-cams.js` | Which cameras OBS's "Bair Player TV" shows. `setView()`, the sticky `bair_tv` event, the switch on the page's clock. |
| `app/public/dock/` `#bair-tv-row` | The Channel block's **Glass** row: Both, each side's tag, then Room. |

### The camera channels

- **A press** (the Glass row, Ctrl+Alt+7 both, 8 left, 9 right, `POST /api/bair/tv`) sends `bair_tv` at once. The page rolls black down over the glass behind the roll bar (60ms), with the tuner's one 420ms pulse of static, SAMUSUNG's (`staticSteps`, `Tuner.STATIC_MS`, one length for every screen); the app switches the cameras in OBS 110ms in, under the black; and the page rolls the black off downwards from 260ms, inside the static, done by 480ms, the picture locking with a small lift (the cameras are under the page, so only what's drawn over them moves), and brings the next channel up with its number on screen ("CH 08" and the player's tag) for a few seconds. A second press while the glass is black waits out the switch again.
- **In OBS** each view is a nested scene of "Bair Player TV": "… · Both cams", "… · Left cam", "… · Right cam". The app turns on the one asked for and the others off; the script leaves Both on.
- **Left and right are the cameras**, not the players: the left camera is the scoreboard's left column. The keys and the screen name whoever is in that column now.
- **A new set goes back to both cameras.** The row shows while the player TV is on air or the camera is heading for it; the hotkeys work any time.

### The stats channel

- **Up while the popup is** (`statsShot.shown`, with `setStats.available`), whatever the popup's layout: the dock's Show / Hide / Auto, the Scoreboard's Stats key and Ctrl+Shift+G drive it as they drive the Hundred Acres popup. The reading is the popup's (`statsShot.mode`): the game just played, the set so far, or once won, the set.
- **It covers the cameras**, which stay on under it: a camera view asked for while it's up switches under it, and that view is what comes back.
- **The screen** (laid out at 1540×866, `tv-stats.js` `DESIGN`, and scaled evenly to the 1620×911 glass): the channel number and the title (GAME n, THE SET SO FAR, THE SET), the stage, the game's length and the set's score line; both tags over eight rows (kills, damage, openings per kill, damage per opening, neutral wins, counter hits, highest punish, L-cancel; a missing one topped up from the side panel's fallbacks), each with a bar of blocks out from the middle and the side ahead lit; the two best callouts; and the summaries as a RECAP ticker that runs when it's longer than its box. Each character stands at its edge as a teal duotone (an SVG colour matrix over the VS screen render, the committed `full` pack, else whichever pack is installed), faded toward the middle.
- **Not the popup's picks:** its layout, style and pack choices are the Hundred Acres popup's. A doubles set has no stats, so no stats channel.

### The casters' TV (TOSHIBAIR)

From the canvas's `CastersTV-Bruin` board: the wall's graphite TV/DVD combo, pushed in. Channel 6, "Casters" on the Channel block, Ctrl+Alt+6.

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `casters` | The smoked frame, the glass (1572×884 at 174, 22: 16:9, so the casters' camera fills it uncropped), the band's parts and the names' anchors. `den.nested.casters` nests the glass into TOSHIBAIR. |
| `overlays/bair/bake/casters-tv.html`, `kit.js toshibairBody` | The plate, `plates/casters-tv.png`: everything but the camera, with the glass cut out and its scanlines, dust and shade over the hole. |
| `overlays/bair/casters.html`, `casters.js` | `/o/bair/casters`: the names, and the room camera's channel change on the glass. `BairCasters.state()` in devtools. |

- **"Bair Commentary"** is the casters' camera (`--cam-casters`) in the glass, under the page. The wall nests the whole scene as its TOSHIBAIR.
- **The names are on whenever the Casters block has them.** On the wall, only while TOSHIBAIR is the channel picked (Labels on the wall, below). Arriving on air shows no channel number: only the room camera's change does (below).
- **The names** are the Casters block's: the tag, the prefix above it and the pronouns under it, as on the player TV. One or two casters, one each side of the speaker; three or four, two a side, a size down. A caster with no tag has none. An edit while TOSHIBAIR is on air reprints the name in place.

### The replay TV (ZAINITH)

From the canvas's `ReplayTV-Ursa` board: the wall's pearl set with speaker strips, pushed in. Channel 1, "Replay" on the Channel block, Ctrl+Alt+1 (`r` in the app's terminal: 1 adds a game there).

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `replay` | The set (the glass 1580×858 at 170, 34), the split on the glass (the game 1044×858 in the middle, each camera 252×297 in its band, the characters under them), the chin's parts and the names' anchors. `den.nested.replay` nests the glass into ZAINITH. |
| `app/lib/clips/feed.js` | The clip feed's layout (the game 1314×1080 on the left, the cameras 606×341 stacked on the right) and `cropsInto`: which part of a clip goes in each of ZAINITH's holes ([CLIP-FEED.md](CLIP-FEED.md)). |
| `overlays/bair/bake/replay-tv.html`, `kit.js zainithBody` | The plate, `plates/replay-tv.png`: everything but the clip and the bands, with the glass cut out and its scanlines, dust and shade over the hole. |
| `overlays/bair/replay.html`, `replay.js` | `/o/bair/replay`: the bands, the characters, the OSD, the counter's digits and the names. `BairReplay.state()` in devtools. |
| `app/lib/clips/clip-tv.js` | Which clip the clip feed's media source plays: the bank, the last 20, the dump. Shared with Hundred Acres' break scene. Sends `bair_replay` ([BRIDGE-API.md](BRIDGE-API.md)). |
| `app/data/clips.json`, `clip-tv.json` | The clip library (each clip's file, names and characters, the combo's side) and the bank (gitignored: this machine's). Deleting `clip-tv.json` empties the bank, brings back a cleared last 20 and resets **Play last 20 off air**. |

- **One clip, three crops.** A clip is the **clip feed** ([CLIP-FEED.md](CLIP-FEED.md)): the game and the two cameras, clean, at a fixed layout, recorded by Source Record whatever is on air. "Bair Replay" shows it three times: the game in the middle at the glass's full height (the feed's game is the glass's shape exactly), and each player's camera, its middle cropped to its band's hole. No stickers, bezel or page are in a clip any more. In OBS each crop is a scene of its own ("Bair Replay · Game", "· Left cam", "· Right cam"), each holding **"Clip Feed · Playback"**: the media source "Clip Feed · Clip" (muted) stretched to the frame, so a clip saved at a smaller output size crops the same.
- **What's banked:** every clip saved from the feed, by the clipper or by hand (Ctrl+Shift+C, the dock's Save clip), whatever is on air. A clip keeps both sides' names and characters as they were at the save, and when the clipper saved it, the side whose combo it was. A hand-saved clip has no combo. In doubles each side is its team's name, with no character.
- **Two lists:** the **last 20** (the wall's) and the **bank**, the clips since the last showing (the newest 60 if it never is). Both survive a restart.
- **Off air** (with Clip playback's **Play last 20 off air** on, as it is for Bair until turned off) the source loops the last 20, oldest first, from where it was. The wall's ZAINITH is that picture, characters included, with no names.
- **Once the camera has come to rest on "Bair Replay"** (the app's `bair-channel`: it's the program scene and nothing is moving), the source cuts to the bank's first clip and plays the bank oldest first, looping. No channel number on arrival (decision 11). An empty bank: the last 20 go on as they were.
- **The next clip dumps only what was shown** (since 2026-12-16; before, leaving did): leaving keeps the bank, so ZAINITH shown again with nothing new plays it again, and the first clip saved off air after a showing drops the bank's clips that started playing (OBS's `MediaInputPlaybackStarted`). The clip playing finishes on the wall, then the last 20 take over again. Clip playback and its hotkeys step through the clips and change their speed here too ([CLIP-FEED.md](CLIP-FEED.md)).
- **On the wall the names and the counter are off** unless ZAINITH is the channel picked (Labels on the wall, below); PLAY waits for the rest.
- **The page, on air only:** each player's name in tape under their camera (the tag, the prefix above it, the pronouns under it), the combo's player with a gold **COMBO** strip above the tag where the [L] goes elsewhere, peeled and slapped on again for each clip, and "▶ PLAY" top right for a few seconds. The counter ("2 OF 5") is which clip of how many in the list playing. With no word from OBS the names just stay on.
- **The dock:** the Channel block's Replay key counts the bank in its corner.

### Hundred Acres or Bair: the series switch

The two sets are kept apart by one setting, the **series** (`app/lib/series.js`), picked in the dock's **Series and theme** dropdown: the Hundred Acres packs, then **Bair Necessities**. It's saved in `app/data/series.json` (gitignored: this machine's), and no file is Hundred Acres.

- **Hundred Acres on:** nothing of Bair's runs. The app asks OBS nothing about the Bair scenes (the gameplay and player TV cameras, the channel change, ZAINITH's clips), the dock's Bair blocks are gone, and the Bair hotkeys (Ctrl+Alt+3/4/5/6/1/2/0/7/8/9/R) answer only with a log line saying Bair is off. The global hook never swallows a key, so the chords still reach whatever window has focus.
- **Bair on:** all of that runs, and switching to it tells OBS the cameras the set needs at once. The dock hides what only the Hundred Acres popup reads: Stats look and Stats layouts. Show, Hide, Auto, Reads, Wait and Hold stay: they drive the player TV's stats channel.
- **`overlays/theme.css` isn't touched by Bair**: the Hundred Acres pages keep their pack, and picking that same pack again only switches the series back (no overlay reloads).
- **OBS isn't switched** (the owner's choice): you pick the scenes in OBS. Both sets of scenes could live in one scene collection, but on the stream PC each event has its own (2026-12-16): Bair's is **BairSceneCollection**. How the two differ in OBS is [OBS.md → The two events](OBS.md#the-two-events-in-obs).
- Every page is still served either way; the switch is about the app and the dock.

### Still to check for phase 6

- **The switch under the black, in OBS.** The cameras switch 110ms after the press, the glass comes back at 260ms (since 2026-12-20, for quick swapping; it was 260 / 520ms). If a switch shows (the old camera for a frame, or the new one before the black), lengthen `TV_FLIP` in `geometry.js`, which both sides read.
- **The cameras on the whole glass:** a 16:9 camera fills it uncropped. Check each player's framing at full size.
- **The stats channel's text** with real tags and real callouts, and the ticker's speed.
- **TOSHIBAIR's rest:** the cut from the Commentary camera onto "Bair Commentary", with the names on. The casters' camera on the glass: a 16:9 camera loses about 2% top and bottom.
- **ZAINITH with real clips:**
  - The crops against a real clip feed recording: the game edge to edge, and each camera's middle in its band (frame the cameras for it).
  - The cut to the bank's first clip at the rest, and the clip changes: OBS's media source may show a frame of black between two clips.
  - That `MediaInputPlaybackStarted` and `…Ended` arrive for a source that's only on the wall, nested three deep. If a clip that never played is dumped, or the wall's loop stalls off air, that's where to look.

## Phase 7: working notes

The den remade so every channel's whole scene sits on its set, and a sixth TV, **SHINEY**, the break TV, made from the black tape deck at top right.

### The wall nests whole scenes

Until phase 6, SAMUSUNG, TOSHIBAIR and ZAINITH showed their scene's glass, cropped, in a hole in the den's plate, so their cameras showed the wall's art round the glass and the rest needed a fade. Now every set on the wall is a 16:9 front (`geometry.js den.faces`), and the wall nests the channel's whole scene there, as it did the gameplay console and the player TV. A camera at full zoom is the real scene pixel for pixel, so **every rest is a cut** (`fadeRest` is gone) and what's on the wall is what goes on air, but for the labels, which only the picked set wears (Labels on the wall, below).

| Set | Front (x, y, w×h) |
|---|---|
| Gameplay | 584, 444, 756×425 |
| Player TV | 584, 100, 512×288 |
| SAMUSUNG (bracket) | 188, 778, 336×189 |
| TOSHIBAIR (casters) | 204, 345, 304×171 |
| ZAINITH (replay) | 1400, 593, 320×180 |
| SHINEY (starting soon) | 1400, 187, 320×180 |

- **The plate draws only depth** round the four new fronts (`bake/den.html` `case()`): a rounded case in the set's colour (SAMUSUNG silver, TOSHIBAIR graphite, ZAINITH pearl, SHINEY warm black), its matte texture, feet and shadow, and the front dark under the nested scene. `#glass` and the holes are gone.
- **The stacks were re-fitted** so each set's feet land on the one below: THE PARK moved down to 528 and its tape now reads **CH 7** (CH 2 is SHINEY's), the test-bars set moved to 181 with its VHS tapes, and the red set to 379. These three stay art.
- **`bake/den-holes.js`** now only checks each `data-face` against `den.faces` (over 0.5px off, or a set missing, fails the bake) and draws the VHS spine's tape. It no longer cuts anything.
- **`den.js` connects and nothing else:** the deck's sign moved to SHINEY's own page.

### SHINEY, the Starting Soon TV

CH 2, "Soon" on the Channel block, Ctrl+Alt+2. The black tape deck made widescreen: a grille each side of a 1556×875 glass, and in the chin a long display window with the clock at its right end.

| Path | What it is |
|---|---|
| `overlays/bair/geometry.js` `soon` | The glass (1556×875 at 182, 18), the grilles, the chin's window (`strip`) and its clock, the keys, badge and meter. `den.nested.soon` puts the whole scene on the wall. |
| `overlays/bair/bake/soon-tv.html`, `kit.js soonBody` | The plate, `plates/soon-tv.png`, with the glass cut out (`soonGlassPath`) and its scanlines, dust and shade over the hole. |
| `overlays/bair/soon.html`, `soon.js` | `/o/bair/soon`: draws the row the app says is up, the credits' roll and the clock. `BairSoon` in devtools. |
| `overlays/bair/soon-fit.js` | The size an item's text goes on at, and whether it fits. VT323 is monospace, so it's arithmetic, and the dock warns with the same answer. |
| `app/lib/bair/soon.js` | The lists (main screen, lower third, credits), the glass (the cards, the break video or the room), the video's pick and the pictures. Sends `bair_soon` ([BRIDGE-API.md](BRIDGE-API.md)). |
| `app/lib/bair/soon-rotation.js` | Which row of a list is up and when the next is due (pure; one each for the main screen and the lower third). |
| `app/data/bair-soon.json`, `app/data/bair-slides/` | What the dock set and the uploaded pictures (gitignored: this machine's). Served at `/assets/bair-slides/`. A first start seeds the pictures with `overlays/bair/logo.png` and `sponsor.png`. An unreadable file is moved to `bair-soon.json.bad`. A file from before the lists is converted (each picture, line and credit becomes a row), the original kept as `bair-soon.v1.json`. |
| `app/public/dock/` `soontv` … `soonvideo` | The five **Soon** blocks ([DOCK.md](DOCK.md)). |

- **The glass:**
  - **Auto** is the old den rule: STARTING SOON over BAIR NECESSITIES Nº 2 (`parts.js EVENT`, fixed, like the badge) until the event's first set is under way or a game is on the scoreboard, then BE RIGHT BACK (`parts.js soonSign`). The dock can pin STARTING SOON, BE RIGHT BACK, THANKS FOR WATCHING or the credits.
  - **The main screen is a list** the app runs: the title card (a row that can be skipped and moved, not deleted), and items with a heading, up to 6 lines of text, a picture, or both side by side. Each has the list's seconds (10) or its own. **Skip** leaves a row out of auto-scroll; **Show** puts any row up for its time, then the rotation carries on from there; auto-scroll off holds what's up. Every row skipped: the title card.
  - **The title card is dark ink on cream glass** (`.sb-screen.lit`), the bear at the left and the message in one large size at the right, sized to read on a phone held upright (2026-12-22). Text items stay light on dark. A picture item goes on cream only when the picture is see-through and mostly dark ink (`soon-fit.js litFor`): the bear logo does, and The Park's white logo stays on dark.
  - **A picture shows only once it has decoded** (no half-drawn frame on the glass); one that won't decode leaves its item's text, or the title card.
  - **The credits** roll up the glass at 60px a second, one row a role and its names. Show on a row jumps the roll to it, mid-glass; auto-scroll off stops the roll there. Where the roll is belongs to the page, so a refreshed source starts it over.
- **The break video** is OBS's: **"Bair Starting Soon · Video"**, a media source fitted inside the glass under the page, off until Soon: on the TV picks **Video**. One glass at a time (Cards, Video or Room, below): picking one turns the others off. The page clears its glass only once OBS says it showed the item; if OBS refuses (not connected, the source missing), the cards stay up and the dock's key turns amber with the reason. The file is picked on the Soon page from `BAIR_VIDEO_FOLDER` (Settings → Accounts; mp4, mov, mkv, webm, m4v, top level only); until one is, the file set in OBS plays. The OBS script sets the source to restart when shown and close when hidden. The app sets the source's file and Loop only where they differ, so a reconnect doesn't restart a video that's playing. With **Loop** off, the video's end (`MediaInputPlaybackEnded`) brings the cards back. The file and Loop are saved; that the video was up isn't, so a restart of the app puts the cards back.
- **The chin's window** runs the lower third's lines, uppercase, with the phosphor swap: a list like the main screen's, 7s a line. A line written "Sponsor: The Park" prints its lead in gold. No lines, or every one skipped: BAIR NECESSITIES Nº 2. The clock at the right end reads in the tournament's timezone when start.gg gives one, else the PC's. **Nothing is filled in by itself**: the venue, start time and casters lines went on 2026-12-22 (the operator's call), so type them as rows.
- **The tournament grew** `venueName`, `city`, `addrState`, `online`, `startAt` (unix seconds) and `timezone` (`queries.js`, `event-service.js`, `store.js`). A tournament saved before phase 7 has them blank until the next read.
- **With Hundred Acres on**, the video and the room are refused and OBS is asked nothing. The rest is only the page's.

### The room camera

One camera on the room (the crowd, the venue), a channel of its own on three TVs: the player TV, TOSHIBAIR and SHINEY. Each switches on its own.

| Path | What it is |
|---|---|
| `app/lib/bair/scenes.js` `ROOM_CAM` | **"Bair Room camera"**: the room camera filling the frame, nested in each TV's glass over everything else there, off. |
| `app/lib/bair/player-tv-cams.js` | The player TV's `room` view, over the cameras, which stay as they were under it. `bair_tv`. |
| `app/lib/bair/casters-cam.js` | TOSHIBAIR's room, over the casters' camera. `bair_casters`, `POST /api/bair/casters-tv`. |
| `app/lib/bair/soon.js` | SHINEY's `glass`: cards, video or room. `bair_soon`. |
| `app/lib/bair/obs-items.js` | `showOnly`: the one item on first, then each of the others off on its own, so one missing item can't stop the rest. |
| `overlays/bair/live.js` `GlassFlip` | The player TV's channel change, shared: black rolls down, OBS switches under it, the picture locks. |

- **A press** (the Channel block's **Glass** row while one of the three is on air or the camera is heading for it, the Soon page, or **Ctrl+Alt+R**) changes the channel the player TV's way: the app tells the page at once and switches OBS `switchAtMs` in, under the black. Once the picture locks, the number for a few seconds: "CH 11 · ROOM", "CH 06 · ROOM" or "CH 06 · COMMENTARY", "CH 02 · ROOM" or "CH 02 · VIDEO".
- **Ctrl+Alt+R** (`o` in the app's terminal) toggles the room on whichever of the three is on air, and goes back to what it showed before (the player TV's camera view, the casters, SHINEY's cards). On any other channel it does nothing but log.
- **The labels peel off while the room is up**: the player TV's tapes and stickers together, TOSHIBAIR's names. They go back on, in the labels' rhythm, once the cameras are back. A name edit under the room waits for them. SHINEY's chin strip stays.
- **Under the room:** the player TV's cameras stay as they were (a new set puts both back under it, with no flip); TOSHIBAIR's camera stays on. SHINEY's room is one glass of three, so the video goes off.
- **No room camera in OBS** (or OBS away): the glass stays as it was, and the dock's key turns amber with the reason. Leaving the room clears it.
- **The script:** `--cam-room "<input>"` names the camera (remembered like the others). Without it the room scene is empty and the script says so.

### Labels on the wall

The wide shot shows no labels. Every set's labels are off but the one picked and the set stacked on it (the gameplay console and the player TV, picked together), and they come and go with the camera.

| What | Where | How |
|---|---|---|
| Name tapes (players, teams, casters, ZAINITH's names and COMBO strip) | gameplay, player TV, TOSHIBAIR, ZAINITH | peeled and slapped (live.js Tapes) |
| Character stickers | gameplay, player TV | peeled and stuck (live.js Stickers) |
| The round's channel window, the maker's badge | gameplay, player TV | fade |
| SHINEY's chin line and clock, ZAINITH's counter, a channel's number | SHINEY, ZAINITH, the TVs' glass | fade |

- **Which set is picked** is the app's: `bair_channel` `selected` (`lib/bair/channels.js`). The channel on air; `"den"` from the press until the camera has landed on the next set (its camera, before the rest cut), so the set being left peels as the camera pulls back and the next one's labels go on only once the camera rests on it, every piece played at full size. Until 2026-12-20 they went on as the push began and were done before the camera got there. During a tilt between the stacked sets it's the set it tilts to, never `"den"`. Each page asks through `live.js picked()`, which also counts the set stacked on the one selected (`channels[].tilt`) and sets `body.away` for the fades (`bair.css`).
- **Not knowing counts as picked**: no word from the app yet, OBS away, Hundred Acres on, or a scene that isn't Bair's on air. A page on air never loses its labels to a lost connection, at the cost of the wall showing them all while OBS is away.
- **The player TV and TOSHIBAIR** keep their labels off for the room camera as before (the player TV's stickers too): they're on only with the room down *and* the channel picked.

### The makers' names and the room's wear

Every set's maker is a Melee pun on a real CRT-era brand, printed the way that brand's logo looked so the joke reads, and the Den's props carry small, deliberate wear.

| Set | Name | Printed as | Small print |
|---|---|---|---|
| Bracket | SAMUSUNG | small wide spaced silver print with a dark edge, as on the owner's photo of a Samsung CRT (no oval) | NTSC 1.02 |
| Casters | TOSHIBAIR | Toshiba's wide caps in silver print, as on the owner's photo of a Toshiba TV/DVD | SERIAL 20XX, TV · DVD · GALE01 |
| Replay | ZAINITH | Zenith's mark in silver, after the owner's reference: the Z a lightning bolt whose foot sweeps into a tail under the heavy italic name (`wordmark.zainith(h)`, an SVG; `h` is the whole mark's height) | MODEL DOL-001, WOMBO · COMBO |
| Starting Soon | SHINEY, model line TIPPERTRON (Marth's tipper, for Trinitron) | Sony's slab serif, Roboto Slab (`fonts/RobotoSlab-Variable.ttf`, Apache 2.0) | |
| The wall's silver portable (THE PARK, after the owner's silver Sanyo: the bezel stepped in round the tube, perforated speaker either side of the chin, six square keys, the remote's eye, front A/V jacks, a swivel stand) | SANYONS | Sanyo's badge: pale heavy capitals on a black slab, the first N's stems slanted and ribbed, one dropping under the slab and one standing over it | |
| The wall's red set | Puznasonic | Panasonic's navy mixed case on a brushed plate | |

- **One function per mark**: `kit.js wordmark.<name>(px, ink?)`, which every chin calls; the silver ones share `silverText` (a silver gradient, a dark edge and a lift under it). On the pale chins (SAMUSUNG, ZAINITH) the silver is nearly flat (`SILVER_SOFT`) with a heavier dark edge and a shade under it rather than a light: the banded gradient and the pale lift broke the letters up against the grey. TOSHIBAIR, on graphite, keeps the full gradient. The Den's sets aren't drawn by `kit.js`, so `bake/den.html` marks the spot (`data-wordmark="sanyons"`, `data-wordmark-px`, `data-wordmark-ink`) and its inline script fills it in before `den-holes.js` runs. All of it is baked: Archivo, Roboto Slab and Permanent Marker never load in a live page.
- **The Den's props**: the dials read UCF and VHS (were UHF and VHF), the hi-fi's band reads A.M/FM; a shelf over SHINEY on iron scroll brackets with the Smash Doc box set, nine VHS sleeves numbered #1 to #9, held in by Melee's Crate and Barrel as bookends; the toys left about the room (SVG, drawn here): a Bob-omb leaning on the tape stack on the walnut set, Mr. Saturn (the round peach head, the big nose low on it, tall dot eyes, whiskers, one hair with a red bow) on the JV4, a Poké Ball on the shag at the foot of the left stack; the left poster is Hundred Acres' travel poster, Melee at the Park (`textures/hundred-acres-poster.webp`, the series' own art); and the tape stack on the walnut set: 5 GODS · VOL. 2, MULTISHINE PRACTICE (4 HRS), BAIR NEC. 1 and WOMBO COMBO - DON'T TAPE OVER, on the set itself. On the lid right of the player TV, a JV4: a charcoal studio monitor drawn after the owner's JVC (the funnel bezel, the six knobs, the input pair, the four test buttons, power and its light, the speaker grille; no labels on the controls, like the other sets), with the Bair Necessities logo on its screen. The walnut set at the top left has a brushed silver side panel after another of the owner's photos: a slotted speaker, the channel dial (a numbered ring with UCF where the U was, a chrome knob with a bar across it, VHS beside it) and POWER, VOL + and VOL −. The red set is the orange-red portable from the owner's photo of a Sampo: a deep dark-green bezel, a dark-green side panel with two dials (channel and UHF, each a chrome knob with a green bar), the Puznasonic plate over a perforated speaker, and the on/volume knob. An SVG `<pattern>` drew nothing in the bake, so the JV4's grille is a CSS dot grid.
- **Wear is seeded, so a re-bake draws the same scratches**: `kit.js wear(w, h, seed, opts)` (a few fine scratches, a ding or two, a rubbed edge; nothing inside `avoid`, so it never crosses a screen) and `spineWear` (the records' pale tops, scuffs and the odd split). In the Den an element opts in with `data-wear="seed,scratches,dings"` (plus `data-wear-tone` pale or wood and `data-wear-avoid`), and the record rack with `data-records`. Keep it small: it's there to make the room lived in, not to tell a story.
- **The bracket set's surround** is one smooth shade round the bowed corners (dark at the top, catching the light at the bottom), not four mitred facets with the plastic texture over them, which read as noise on the curves. The page's glass overlay (`.kd-glass`) fills the screen box, and the title line is centred on it rather than placed for the glass's old size.
- **The console's drawers** are each their own board: every drawer front and the centre panel is clipped, with its own piece of the grain at its own offset (the left drawer's flipped), a dark reveal around it and an inset shade, so the grain no longer runs across from the frame.

### Still to check for phase 7

- **The labels on the wall:** press each channel from the Den and back. The set being left peels as the camera pulls back, the next one's labels go on as it pushes in and are all on at the rest, and nothing is left on any other set on the wall but the stacked pair's. Go Gameplay → Player TV → Gameplay: nothing peels on either set.
- **GPU with the Den on air:** six whole scenes now render inside the wall, including ZAINITH's three crops of the clip feed and SHINEY's video.
- **Each rest is a cut:** at the end of every push the camera and the real scene should be the same picture. A jump means a front or a camera is off.
- **SHINEY's video** in OBS: that it fills the glass with no gap at the bowed edges, starts from the top each time it's shown, and that hiding it while it plays leaves no frozen frame. Picking another file while one plays, one ending with Loop off, and whether changing Loop mid-play starts the video over: only tried against a stand-in OBS.
- **The clock** in the event's timezone against the stream PC's.
- **The credits** with a real crew list: the roll's speed, and where it starts over.

## The OBS script

`app/scripts/bair-obs.js` makes or updates every Bair scene from `geometry.js`, through `obs-client.js` at the dock's OBS connection. **First run on the stream PC on 2026-12-17** ([The collection, built](#the-collection-built-2026-12-17)).

```powershell
node scripts/bair-obs.js --list
```

```powershell
node scripts/bair-obs.js --game "<capture>" --cam-left "<cam>" --cam-right "<cam>" --cam-casters "<casters cam>" --cam-room "<room cam>" --audio "<input>,<input>" --crop-from "<a Hundred Acres scene>" --dry-run
```

- **`--list`** shows OBS's canvas, scenes and inputs, to find the names. It changes nothing.
- **The full command** makes or updates every scene below; `--dry-run` prints the plan without changing anything. `--cam-top` and `--cam-bottom` pick the doubles team cameras (they default to `--cam-left` and `--cam-right`; either can be swapped in OBS afterwards, decision 15). Without `--cam-casters` TOSHIBAIR's glass stays black; without `--cam-room` there's no room scene and the dock's Room keys say so. `--game-card` names a capture card with the game on it, placed over `--game` (the mirror) in the same hole, and `--card-audio` the input its sound comes in on; the app turns the two on and off with the game ([The game's source](#the-games-source-and-the-auto-channel)). `--audio` names the stream's sound (the game's and the mics; the clip feed's game sound alone if not given). The script's header has the full usage.
- **Holes:** each source goes into its hole from `geometry.js`, cropped evenly from the middle to the hole's shape and stretched to it. A camera that overflowed its hole would show in the other camera's.
- **Crops:** an item's own crop is kept when it's already the hole's shape, so an operator's framing survives a re-run. `--crop-from` borrows the game's crop (the capture card's bars) from a scene that has it, read only.
- **Names:** it touches only names starting with "Bair", and adds the game and camera inputs by reference. The inputs given are kept in `app/data/bair-obs.json`, per OBS scene collection (`scripts/obs-saved.js`), so a re-run needs none; a first run takes the game and cameras the clip feed's script was given.
- **Refusals:** a canvas that isn't 1920×1080, and no "Clip Feed · Playback" (run `node scripts/clip-feed-obs.js` first, [CLIP-FEED.md](CLIP-FEED.md)). An input with no picture yet (a camera that isn't active) is left where it is, with a warning.
- **It never removes anything** (but the old "Bair Den · Wall", above): a re-run adds what's new, and whatever is left over is deleted by hand.
- **At the end it checks for "Bair Move"**, which only OBS's own UI can add, and says what to do when it's missing.

What it builds, each scene bottom to top:

| Scene | What's in it |
|---|---|
| "Bair Audio" | The inputs `--audio` names, nested at the bottom of every channel's scene below. |
| "Bair Gameplay" | The game; **"Bair Gameplay · Singles cams"** (the left and right cameras in the split screen) and **"· Doubles cams"** (a camera per team screen), nested whole, singles on (the app sets the right one when it connects); "Bair · Gameplay page". |
| "Bair Player TV" | **"Bair Player TV · Both cams"**, **"· Left cam"**, **"· Right cam"**, nested whole, Both on; the room camera, off; "Bair · Player TV page". Both's holes are 808×911 each, so a 16:9 camera loses its sides; Left and Right fill the whole 1620×911 glass uncropped. |
| "Bair Bracket" | Only "Bair · Bracket page". |
| "Bair Commentary" | The casters' camera in the glass; the room camera, off; "Bair · Commentary page". |
| "Bair Replay" | **"Bair Replay · Game"**, **"· Left cam"**, **"· Right cam"**, each "Clip Feed · Playback" cropped into one of ZAINITH's holes; "Bair · Replay page". |
| "Bair Starting Soon" | Black; **"Bair Starting Soon · Video"** fitted inside the glass, off (made to loop, restart when shown and close when hidden; pick its file in OBS); the room camera, off; "Bair · Starting Soon page". |
| "Bair Room camera" | The room camera filling the frame (only with `--cam-room`). |
| "Bair Den" and each channel's camera | The wall's pieces ("Bair Den · Screen black", "Bair · Den page", every channel's scene nested whole on its set's front), at 1:1 or scaled until that set fills the frame (`den.cameras`), never cropped ([The Den in OBS](#the-den-in-obs)). |

## The collection, built (2026-12-17)

**BairSceneCollection** on the stream PC was the TSH-era collection (Game, Player1/2, MultiView, Commentators, Bracket, Starting Soon Stages, BRB, Sponsor, Trailer, a meme overlay scene). The owner asked for it remade from scratch, using it only as a reference, so it now holds only what the scripts build. The old file is in the gitignored `.scratch/obs-backup/`.

- **What it holds:** every "Bair …" scene from `bair-obs.js`, and "Clip Feed" and "Clip Feed · Playback" from `clip-feed-obs.js --no-break` (no break scenes: ZAINITH is Bair's break). Nothing else. OBS freed the old scenes' inputs with them, so what's left are the eight real ones (below) and the scripts' own.
- **The inputs kept from the old collection:**

  | Input | What it is | Where it goes |
  |---|---|---|
  | `Slippi` | The Launcher's Dolphin mirror (game capture, now matched by **Slippi Dolphin.exe**: the title carries Dolphin's version and renderer, and a 3.5.1 → 3.7.0 update had unhooked it) | the gameplay's tube, cropped L306 R299; the clip feed |
  | `GameHDMI` | HDPro 3: the game off a capture card (added 2026-12-22) | over `Slippi` in the gameplay's tube and the clip feed, on between games (`--game-card`). It has no sound of its own (OBS's log: "Audio configuration failed") |
  | `Player1Cam`, `Player2Cam` | HDPro 1 and 2 (capture-card inputs; 2 and 3 until 2026-12-22) | the gameplay's cams (both layouts), the player TV, the clip feed |
  | `CommentatorCam` | Anker PowerConf C200 | TOSHIBAIR's glass |
  | `PlayerRoomCam` | OBSBOT Tail Air | "Bair Room camera" |
  | `MeleeAudio`, `CommentaryMic`, `Yeti` | the capture card's sound (**HDPro Audio 3**, the same card as `GameHDMI`; HDPro Audio 1 until 2026-12-22) and the two mics | "Bair Audio", with `Slippi` for the mirror's sound (its Capture Audio). `Slippi` is also the clip feed's sound: clips are of games |

- **"Bair Audio"** (new, `bair-obs.js --audio`): the stream's sound, nested at the bottom of every channel's scene. The wall nests the channels, so the Den and every camera move carry it too, and OBS mixes each source once however many scenes on air hold it. Before, no Bair scene had any sound.
- **SHINEY's break video** is the series trailer, `C:\Stream Stuff\Bair\BAIRNECESSITIESVIDEO.mp4` (the old Trailer scene's).
- **Left out on purpose:** the old collection's mirrored cameras (each camera was flipped; the Bair holes show them unflipped, and a flip made in OBS survives a re-run of the script); the music playlist (a VLC folder on the old Starting Soon and BRB) — the wall is in every move, so music there would play for a moment in every channel change; the meme overlays; the sponsor slide (CavClash, January's) — SHINEY's main screen, on the Soon page, takes a sponsor's.
- **Checked:** a screenshot of every channel's scene and the Den from OBS itself, each drawing its page, plate and holes. The cameras showed the capture card's "No Video" bars (nothing plugged in), the game was black (no game on the mirror) and the casters' camera wasn't connected, so the script left it unsized ("run again once it shows").
- **The channel change, run on the stream PC** (2026-12-17, after adding **Bair Move**; the old **WebcamMove** is still there, unused): every channel to every next one, each change two 1.2s moves through the wide Den and a cut onto the real scene (2.6s; to and from the Den 1.3s), the operator's transition put back. Each camera's last frame against its real scene: the same picture, the only differences the clip moving between the two captures and transparent areas.
- **Still to do:** part F below, the steps that need people, cameras and a game ([Where the checklist stands](#where-the-checklist-stands-2026-12-22)).

## Setting up OBS on the stream PC

The dev PC isn't the stream PC: everything Bair needs in OBS is listed here, in order, to work through there. Every step that changes OBS is yours or a script's; the app only switches scenes and items and plays the clips. **Locked 2026-12-04** with the owner:

- **Build day comes before any event of either series.** Master carries Bair and the clip feed, so Hundred Acres moves onto the clip feed the same day, and both series leave the day working.
- **The stream PC runs master**, with Bair in it.
- **The build ends in a live rehearsal set and a go/no-go** (part F). A no-go means the next event runs on the Hundred Acres scenes.
- **Without the Move plugin, Bair still runs**: each channel change is a fade, without the wall's zoom ([The channel change](#the-channel-change)).

Each step ends with what to check. Don't start a part until the one before it checks out.

### Where the checklist stands (2026-12-22)

**Steps 4 to 17 are done on the stream PC**, and the parts of F that need nobody at the setup were run against the real OBS (33.0.3, Move 3.2.2, Source Record 0.5.0) by script:

- **Backup:** both collections and the profile, in the gitignored `.scratch/obs-backup/2026-12-22/` (without `service.json`, which holds the stream key).
- **Every channel to every other** (42 changes): each ended on the right scene, none overlapped, 2.2s through the wall, 0.9s for the tilt, 1.0s to the Den and 1.3s from it.
- **Render time (step 20):** at most 1.03ms average a frame over those changes, 60fps, no frame skipped in rendering. A 21s recording during moves, with the clip feed's buffer running: 0 of 1,284 frames skipped by encoding. With no game and no camera picture, so look again in the rehearsal.
- **The player TV's views**, the room camera over them and the stats channel; **Show it** (flagged 2s after the eye went off); a camera's **Restart** request; a clip saved, playing alone on ZAINITH and on the Hundred Acres break.
- **SHINEY's video:** plays from its start, carries on across a trip to the wall, and with Loop off its end brings the cards back. **Changing Loop while it plays doesn't start it over.**
- **OBS closed and reopened** (the app reconnects by itself), **the app killed and restarted** (the score kept), and both series switched with their collections.

**Left, all needing hands or people:** step 18 (the hotkeys, by hand), the framing and crops with real pictures in 19 and 21 to 24, SHINEY's texts and credits (25), pulling a camera's cable and closing the mirror (26), the rehearsal (27) and the go/no-go (28). The casters' camera is the Anker again: `CommentatorCam` had been on HDPro 2, `Player1Cam`'s card then, since the evening of 2026-12-17, and the owner had it put back on 2026-12-22.

### A. Before build day (dev PC)

Bair is merged into master and tagged `pre-bair` (done 2026-12-04), so steps 1 to 3 are done.

### B. The morning of build day

4. **[you]** On the stream PC, **back up OBS first**: Scene Collection → Export, and Profile → Export, into a dated folder. Note OBS's version (Help → About). Importing these two undoes everything below in OBS.

### C. OBS and its plugins

What the stream PC's OBS had on 2026-12-16 (OBS 33.0.1, Move 3.2.1, no Source Record), every other plugin's version and the clean-up before OBS 34 are in [OBS.md](OBS.md).

5. **Update OBS to 33.0.2 or newer.** 33.0 moved the browser to Chromium 150 (from 127 in 31 and 32); 33.0.2 fixed a browser-source crash on Windows at startup. Check: Help → About.
6. **Install the plugins** (obsproject.com forums → Resources):
   - **Move 3.2.2 or newer**, from its installer. 3.2.2 (2026-11-14) is the first built for OBS 33's plugin folders.
   - **Source Record 0.5.0 or newer**: a zip. Merge its folders into OBS's as its page says, and install the VC++ 2019 redistributable if OBS says a DLL is missing.
   - Restart OBS. Check: **Move** is in Scene Transitions → +, and **Source Record** in a scene's Filters → +. OBS 33 marks a plugin in an old folder as Legacy: that still loads until OBS 34, so it's fine for now.
   - **If Move won't load**, carry on: the channels change by a fade and the dock's Channel block says the zoom is off. Skip step 10.
7. **Settings → Advanced → Sources:** *Enable Browser Source Hardware Acceleration* on (it usually is). Restart OBS if it changed.
8. **Tools → Scripts:** remove `auto_replays.py` (the file is gone from the repo). **Settings → Output → Replay Buffer: off**, since nothing uses OBS's own buffer now.

### D. The app

9. **Get the code:** `git pull` on master, then `start.bat` (it installs what's new). With OBS still closed, `node app/scripts/preflight.js`: everything but the live probes should pass.
10. **Add the transition:** Scene Transitions → + → **Move**, named exactly **`Bair Move`**. Its easing and duration don't matter: the app sets both on each move. Keep the stock **Cut** and **Fade** transitions: the change's other steps are cuts, and the no-Move fallback is a fade.
11. **Start the app first, then OBS**, with **Watch OBS** on (OBS health). Then **Series and theme → Bair Necessities**: with Hundred Acres on, the app leaves the Bair scenes alone and the Bair keys and hotkeys do nothing. It's remembered on this machine.

### E. The clip feed and the scenes

12. **The clip feed** (both series; the Bair script stops without it), from `app/`, with **BairSceneCollection** loaded (each event's collection gets its own feed: [OBS.md](OBS.md#the-two-events-in-obs)):
    - `node scripts/clip-feed-obs.js --list` for the capture's and the cameras' input names.
    - `node scripts/clip-feed-obs.js --game "<input>" --cam-left "<input>" --cam-right "<input>" --no-break --dry-run` (add `--crop-from "<scene>"` to borrow the capture's crop, `--audio "<input>"` if the game's sound is another input; `--no-break` leaves out Hundred Acres' break scenes). Read the plan, then the same without `--dry-run`. The names are kept for this collection.
    - In the "Clip Feed · Buffer" filter's properties, pick the stream's encoder.
    - Check: press **Save clip** on Live, and the list under Save a clip shows the clip's file name. [CLIP-FEED.md](CLIP-FEED.md) has the rest.
13. **Hundred Acres' break** ([FRESH-INSTALL.md](FRESH-INSTALL.md) Phase 6): in the break scene, replace the old playlist source (and any live cameras in the frame's holes) with **"Clip Feed · Break"**, nested whole, under the highlights page; the dock's **Break scene** names that scene. Check: put the break scene on air, and the clip from step 12 plays with its own cameras.
14. **Run the Bair script**, from `app/`:
    - `node scripts/bair-obs.js --list`, then the full command with `--dry-run`, and read the plan. The game and the two cameras default to the ones the clip feed was given; name the rest: `--cam-top`/`--cam-bottom` for doubles, `--cam-casters`, `--cam-room`, and `--audio "<input>,<input>,…"` for the stream's sound (the game's and the mics; the clip feed's game sound alone if not given).
    - The same without `--dry-run`. The names are kept, so a later re-run is `node scripts/bair-obs.js`.
    - Check what it printed: no "no picture size" warnings (start any camera that wasn't active, then run it again), and "Bair Move: there." (or its warning, with the fade fallback).
    - **A re-run after an app update** adds what a new phase needs and never removes anything: delete whatever its output says is left over.
15. **Browser sources:** leave **Shutdown source when not visible** off on every "Bair ·" page, or the pages reload on every channel change. The script turns **Control audio via OBS** off on every page (no page makes a sound), so no "Bair ·" page is a fader in the Audio Mixer.
16. **SHINEY's video:** put the break videos in one folder, and set it as **Bair video folder** on Settings → Accounts. On the Soon page (Bair on), pick the video in Soon: video; its Loop switch sets OBS's Loop.
17. **Preflight again**, with the app and OBS up: `node app/scripts/preflight.js`. Every live section passes, the clip feed's included.

### F. Check each TV, then rehearse

18. **Hotkeys:** press Ctrl+Alt+3, 4, 5, 6, 1, 2 and 0 by hand with each scene on air, Ctrl+Alt+7, 8 and 9 with the player TV on air, and Ctrl+Alt+R with the player TV, TOSHIBAIR and SHINEY each on air (twice: the room, then back). Check nothing in OBS or the focused window also takes them.
19. **Look at each Bair scene:** the game and the cameras in their holes; the Den with every set live; each camera at the end of a push the same picture as its real scene (a jump at the rest means a front or a camera is off).
20. **Render time and encoding:** OBS's Stats dock with the Den on air, then during a move. Note it here. The clip feed's buffer is an encode of its own, running all the time beside the stream and the recording: if the Stats dock shows frames skipped by encoding lag, lower the "Clip Feed · Buffer" filter's output size (ZAINITH and the break stretch the clip to the frame, so the crops still line up).
21. **The tempo:** the gameplay cameras' timing assumes the pages' `--motion-tempo` 3. Watch a doubles set load with "Bair Gameplay" on air.
22. **The player TV's channels:** with "Bair Player TV" on air, press each Glass key (Room too) and watch for the old camera showing after the black lifts (phase 6's notes). Then put the stats up with the Stats key and take them down.
23. **TOSHIBAIR:** fill in the Casters block, then press 6 on the Channel block from another channel. The wall's TOSHIBAIR shows the casters' camera with their names. Press Room on the Glass row: the names peel off and the room comes up with "CH 06 · ROOM"; press Casters to go back. Frame the casters' camera and the room camera for the glass.
24. **ZAINITH:** save two or three clips (the clipper, Ctrl+Shift+C, or the dock's Save clip), any channel on air. The Channel block's Replay key counts them, and the wall's ZAINITH plays them with the characters under the cameras. Press 1: once the camera comes to rest the bank plays from its first clip with the names on the chin. Leave and come back: the same bank plays again. Leave, save another clip, come back: only the new one plays. Check the crops (phase 6's notes).
25. **SHINEY:** press 2. On the Soon page, fill in the main screen, the lower third and the credits; the rows take turns, and Show, Skip and auto-scroll off do what they say. **Show** a video: it plays on the glass from the start, and on the wall too. Turn **Loop** off and let one end: the cards come back. Change Loop while one plays and see whether it starts over. **Room** puts the room camera there instead, **Cards** the screen again. Then the credits: Show on a row, and auto-scroll off to hold it.
26. **Break it on purpose**, with [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md) open, watching the dock's problem lines. None of this has run against the real OBS and cameras yet, only a stand-in:
    - Pull one camera's HDMI. Within 25s its line comes up; plug it back in and press **Restart**. Note which cameras need the press.
    - During a game, close and reopen the mirror's window: if the game stays black, **Restart** should bring it back.
    - Click the eye off "Bair · Gameplay page" in OBS with that scene on air, then press **Show it**.
    - Close OBS and open it again: the dock's lights come back by themselves, and the channel keys work.
    - End the app's **node.exe** in Task Manager: that's a stop, so the window waits. Run `start.bat` again: the score is still there and the overlays reconnect.
    - Look at OBS's Stats dock with **Watch OBS** on: the check of each camera every 5s shouldn't show in the render time.
27. **The live rehearsal:** two people play a Bo3 on the real setup, **recording, not streaming**. Load the set from start.gg (a test tournament you own, so Report can go through; on a real bracket, stop at Report's confirm). Over the set: Bair Gameplay with the game and both cameras; after game 1, the stats channel on the player TV; a clip saved and played on ZAINITH; every channel at least once; the set reported. Then **Series and theme → Hundred Acres**: its scenes still draw, and the break plays a clip. Switch back to Bair.
28. **Go/no-go.** Bair is ready when all of these hold through the rehearsal:
    - no frames skipped or lagged in the Stats dock with the Den on air or a move running;
    - every rest is a clean cut, with no jump;
    - the clips save, and play on ZAINITH and on the Hundred Acres break;
    - the score, names and stickers followed the set, and the report went through;
    - the dock's lights are green, and its problems bar shows nothing but not streaming.

    **No-go:** the next event runs on the Hundred Acres scenes (Series and theme → Hundred Acres). If the clip feed itself is what fails, the way back for both series is `git checkout pre-bair`, OBS's replay buffer on, `auto_replays.py` loaded again, and the step 4 backup imported.

## Out of scope

- **Crew battles.** Bair isn't designed for them. If one is run, use the Hundred Acres scenes: a crew's stocks run past the knob's 5.
- **A `bair` theme pack.** Bair styles its own pages. The pages it doesn't cover wait for their TVs (decision 21).
- **Any change to the Hundred Acres pages** beyond moving the side panel's card engine into the shared module.

## Verify before relying on it

- **The Move plugin on the stream PC.** It isn't installed on the dev machine, which has only StreamUP. The stream PC had 3.2.1 on 2026-12-16 (in Program Files, Legacy under OBS 33); 3.2.2's release notes say it's built for OBS 33; without it the channels fall back to a fade ([Setting up OBS](#setting-up-obs-on-the-stream-pc), steps 6 and 10).
- **GPU with the Den on air.** Every nested scene renders whole, even when small. Measure render time in OBS before the Den goes live.
- **Crisp nested scenes.** A set should be pixel-exact at full zoom. `tests/bair.test.js` checks the script's transforms compose to 1:1; check a screenshot too.
- **The second hop's timing:** checked against the real OBS on 2026-12-22, every channel to every other.
