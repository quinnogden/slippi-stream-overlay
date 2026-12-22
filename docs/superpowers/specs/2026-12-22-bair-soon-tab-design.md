# Bair Starting Soon tab: design

2026-12-22. Status: approved and built 2026-12-22 (its video checked in the stream PC's OBS the same day). **You** = decided by the owner in the interview; **Call** = proposed here, open to correction.

## Why

The operator wants to run the Starting Soon screen (SHINEY, CH 2) from the dock: write what it says, put it in order, show any item on demand, leave some out for now, and pick the video. Today's card on the Casters tab has pictures that move up one step at a time, two text boxes, and a video chosen inside OBS.

It worked if, during an event and without opening OBS, the operator can add an announcement, show it at once, skip a sponsor who isn't there this week, and play a chosen video.

## What it does

A **Soon** tab, only there while Bair is on (You). It replaces the Casters tab's Starting Soon TV card. Four cards:

```
[ On the TV ]  Cards | Video | Room      Title says: Auto | Starting soon | Be right back | Thanks      Roll credits

[ Main screen ]     Auto-scroll [on]  every [10] s      [ Lower third ]   Auto-scroll [on]  every [7] s
  ⠿ ▶ Title card           ON NOW                         ⠿ ▶ Sponsor: The Park        ON NOW
  ⠿   [img] Friendlies open   20 s   Show  Skip  Edit     ⠿   Follow us: @bair         Show  Skip  Edit
  ⠿   [img] Sponsor        skipped   Show  Skip  Edit     + Add line
  + Add item

[ Credits ]         Auto-scroll [on]                    [ Video ]         Loop [on]
  ⠿   Bracket: June, Moss            Show  Skip  Edit     (•) trailer.mp4                  Show
  + Add credit                                            ( ) recap.mp4                    Show
```

### All three lists

- **Reorder** by dragging the handle, or with up and down keys on the row for touch and keyboard (Call).
- **Show** puts the row up now, for its normal time; auto-scroll then carries on from there (You). It works on a skipped row too (Call).
- **Skip** leaves the row out of auto-scroll and keeps it in the list (You). Skipping the row that's up lets it finish its turn (Call).
- **Auto-scroll** is one switch per list. Off holds what's up (You). A held row survives a restart of the app (Call).
- **Edit** opens the row in place with Save and Cancel. Nothing half-typed reaches the stream (Call). Delete is in there and asks first.
- One set of lists, saved on the machine (You).

### Main screen

- An item is a heading, body lines and a picture, any of them left out (You). With text, the picture sits **beside** it (You). A picture alone fills the glass, as today. Text alone is centred.
- Text shrinks to fit, down to a floor that reads on stream. The dock says when an item is too long, rather than cutting it on air (Call).
- **The title card is one row** (You). It can be moved and skipped, not deleted (Call).
- Its wording stays today's choice: Auto, Starting soon, Be right back or Thanks. Picking one shows the title card now, as today (Call).
- Showing a row while the video, the room or the credits are up brings the cards back (Call).

### Lower third

- A list of typed lines. "Sponsor: The Park" still puts the part before the colon in gold.
- **The automatic venue and start time are removed** (You). The clock at the right stays (Call).
- With no lines, or every line skipped, it reads BAIR NECESSITIES Nº 2, as it does when empty today (Call).

### Credits

- A row is a role and its names; a row with no role stands alone. **The automatic casters entry is removed** (You). The BAIR NECESSITIES Nº 2 heading stays (Call).
- Roll credits takes over the glass, as today (You: it isn't a turn in the main loop).
- **Show** jumps the roll to that row and it carries on. Auto-scroll off stops the roll there (You). Show on a row also brings the credits up if they aren't (Call).

### Video

- **Setup → Accounts & folders** gets a **Bair video folder**. The card lists its videos: mp4, mov, mkv, webm and m4v, top level only (You: a folder; Call: the rest).
- **Show** loads that file into OBS's "Bair Starting Soon · Video" and plays it from the start. The pick is remembered, so the Video key here and on the Stream Deck plays the last one picked (Call).
- **Loop**, on by default. Off: it plays once and the cards come back (You).
- Until a video is picked, the file already set in OBS plays, so nothing changes on the stream PC until someone uses this (Call).
- A missing folder, file or OBS says so on the card and the cards stay up, as today.

### Timing

Seconds per list, and any main-screen or lower-third row can have its own (You). 3 to 300 s. Defaults: main screen 10, lower third 7 (Call). Credits have a switch and no seconds: they roll at today's speed.

## Approaches

1. **The app runs the rotation; the page draws what it's told. Picked (Call).** The dock can mark what's on now, Show and hold are exact, and every open copy of the page agrees. The bracket tour already works this way (`bracket-director.js`). The page's own cycle has to be taken out.
2. **The page keeps the rotation and reports back.** Less change to the page, but it needs a new channel from page to app, a second open copy would disagree with the first, and an OBS source that isn't painting would report late.
3. **OBS's image slideshow and text sources.** No page work, but it loses the CRT look, the per-item times and the skip.

The exception is the credits' roll: the page owns its position, because only the page knows how tall the names are. The app sends "jump to this row" and "roll or hold".

## How it's built

- **`app/lib/bair/soon.js`** keeps the glass, the uploads and the saving. The rotation is a small pure module beside it, `soon-rotation.js`: given rows, times and the auto switch, which row is up and when the next is due. Used once for the main screen and once for the lower third.
- **Saved** in `app/data/bair-soon.json` with a version. An old file is converted: the title card, then each picture as a picture-only item, then the lines and credits as rows. Nothing typed or uploaded is lost.
- **`bair_soon`** carries the three lists, what's up in each, and the video's pick and loop. The folder's list is read by `GET /api/bair/soon/videos` when the tab opens and on Refresh. `mode` and `glass` keep their names and values, so the Stream Deck plugin works without a rebuild.
- **Routes** under `/api/bair/soon`: add, edit, remove, order and show for a list; the list's switch and seconds; the video's pick and loop. An order that doesn't name every row once is refused, as today.
- **A picture's file** is deleted when no item uses it.
- **Video end** is OBS's `MediaInputPlaybackEnded` for that source, ignored while Loop is on or the glass has since changed.
- **With Hundred Acres on**, OBS is asked nothing and the timers stop. If the Soon tab is open when the series changes, the dock goes to Set.
- **`overlays/bair/soon.js`** loses its cycle and timers, and gains the text and picture layout and the credits' jump and hold. Every change still goes through the phosphor swap; a picture goes up only once it's decoded.

## Constraints

- The stream PC runs OBS 33.0.2+ (Chromium 150). The dock also opens on phones and tablets.
- No re-bake and no re-run of `bair-obs.js`: the glass, the lower third's window and the video source stay where they are.
- The dock's rules hold: no `innerHTML`, renderers in `guard()`, layouts by container query, input survives pushes.

## Left out

Video or credits as a turn in the loop; named sets; video uploads; Stream Deck keys for single rows; scheduled items; the same card for Hundred Acres.

## Checking it

- `tests/bair.test.js`, extended: converting an old file, the rotation (skip, show, hold, a row's own time, every row skipped), the video's end with Loop on and off, and Hundred Acres asking OBS nothing.
- The Bair showcase in the browser pane, for each layout with short and long text, and the Soon tab wide and at phone width.
- On the stream PC, added to BAIR.md's checklist: set the folder, Show a video, let one end with Loop off, and check it on the wall too.
- Docs: BAIR.md, DOCK.md, BRIDGE-API.md (its `bair_soon` entry is already out of date) and CLAUDE.md's tab list.
