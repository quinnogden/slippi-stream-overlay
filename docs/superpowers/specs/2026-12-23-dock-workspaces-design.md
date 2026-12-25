# Dock workspaces: design

Status: **built**, approved 2026-12-23. How it works now is [DOCK.md](../../DOCK.md). Prototype: `.scratch/dock-workspaces/` (gitignored, throwaway; `node .scratch/dock-workspaces/serve.js`, then http://localhost:5066/).

## Why

The dock is organised by feature (Set, Stats, Clips, Setup…), but a night is run by moment. Measured on the current dock: a set makes the operator change tabs mid-game, Setup is 5.5 screens tall at 420×900, keys pressed every set sit beside settings touched once a year, and at 1600×900 one tab shows with about two thirds of the desk empty.

**It worked if** a normal set, from load to report, never leaves the Live page, and the operator can change what any page holds in under a minute, mid-event, without risk to the show.

## Goals

- Pages arranged by moment, made of blocks the operator can move, add, remove and shorten.
- The same dock in an OBS dock (420 wide), on a tablet both ways up, and on a widescreen.
- Every control the dock has today is still there and can always be found.
- One look, tinted by series; a page set for each series.

## Non-goals

- A link per page, and a "find anything" search across the whole dock (offered, not picked). Each long list has its own search instead.
- Free-form window docking. Changes to the overlays, the API's existing routes or the Stream Deck plugin.
- Keeping the old dock beside the new one.

**Failure even if it works:** a hidden scoreboard that hides a warning or a Report; a layout change that interrupts someone typing; a helper's tablet rearranging the operator's pages by accident.

## Approaches

| | What | Why / why not |
|---|---|---|
| **Workspaces (picked)** | Tabs become pages of movable blocks, with shipped defaults | Full control, and useful before anyone customises it. Works in one column |
| Show phases | Fixed pages for each phase of the night | Simplest, but the operator can't rearrange it |
| Free docking (`dockview-core`) | Panels dragged and split like an editor | Great on a monitor, poor at 420 wide and by touch; adds a library |

## How it works

### Pages

| Page | Hundred Acres | Bair adds |
|---|---|---|
| **Live** | Scoreboard (stays in view), Up next, Stats popup, Ports. When there's room: Casters, Bracket camera, Save a clip, Clip playback | Channel (its Live page leaves out Bracket camera) |
| **Break** | Clip playback, Casters, Bracket camera, Up next | Channel and Soon: on the TV, in place of Bracket camera |
| **Soon** | none | Channel, on the TV, main screen, lower third, credits, video |
| **Bracket** | Run the bracket, Every set, Bracket camera | |
| **Prep** | Tonight's event, OBS health, Casters, Best-of rules, Event roster | |
| **Wrap up** | Stream sets, LuckyStats uploads, Close OBS | |

Ready-made pages to add for a helper: Clips desk, Casters desk, Bracket desk, Crew battle.

### Blocks

- A block can be on several pages. On each it has: a column (1–4), **Everything** or **Main keys**, **On every screen** or **Only on a wide one** (3+ columns), and for the Scoreboard, stay in view or scroll.
- The list order is the one-column order. A window shows `floor(width / 350)` columns, up to 4; a block whose column doesn't exist goes in the last one.
- The scoreboard's key row is the operator's: which keys, in which order.
- A block folds to its title on one device only. Today's folded cards with proxy keys go away: "Main keys" shows the real keys, so there is no copy to drift.

### Search in long lists

One rule for every list, so nobody has to learn which ones have it:

- **A search bar shows only when the whole list is longer than 8.** At 8 or fewer there's nothing to search, so there's no bar. It stays while it has text in it, even if the list shrinks, so a filter is never on without showing.
- Under it, the first 8 rows, then **Show all 31**. Typing searches the whole list, not just the rows showing.
- Every word typed must match, in any order: "rook losers" finds Rook's losers sets. Capitals and accents don't matter: "cafe" finds Café.
- A clear key and Escape empty it. Nothing found says so: No set matches "zzz".
- What's typed, and the cursor, survive a push from the app.

| Searched by | Lists |
|---|---|
| Player or round | Up next, Every set, Run the bracket |
| Player | Event roster, Player list |
| Name | All blocks, Your tournaments, Stream sets, clips, saved crews, break videos |

Up next set to **Main keys** never has one: it's there to show the next few sets. Player list asks the app, as today, because the list only grows; it opens on the players on the scoreboard, and Show all lists everyone A to Z.

Five of these have a filter box today (Up next, Every set, Run the bracket, roster, player list). Three hide at 8 or fewer, two always show, and none ignores accents. This replaces all five.

### Always there, on every page

1. The header: series (press it to switch), event, lights (press for OBS health), In game.
2. Problem lines with their fix key, the Report question, the Auto-report countdown, the clear question.
3. A one-line score whenever the Scoreboard isn't on the page, and all through editing. It carries Report when the set is won.
4. **More** (or the keys on the right of a wide bar): All blocks, What's this?, Edit, Settings.

**All blocks** lists every block with what it's for and which pages it's on, and opens any of them over the current page. Taking a block off every page therefore never loses it.

### Editing

- **Edit** makes a draft on that device: drag by the title (touch too) or use the up and down keys, add, remove, options, undo. The show keeps running, and the score line stays.
- **Save** puts it on every device. **Cancel** drops it. Both can be undone.
- The last 20 saves are kept and any can be brought back from any device.
- If another device saved meanwhile, Save says so and offers theirs or mine. It never overwrites silently.
- **This device** settings, saved only there: compact or roomy, Follow (off), say what to do next (on), stop this device editing.

**Follow** (off by default): a page can open when a game starts or when a set is reported. It never moves a device that is editing, typing, answering a question or has a sheet open.

### Every card's new home

| Today | Block | Kind |
|---|---|---|
| Strip | Scoreboard; the Bair Channel and Glass rows become **Channel** | live |
| Set: Up next, Ports | same names | live |
| Set: Best-of (with Auto-report) | Best-of rules, Auto-report | setting |
| Bracket: camera, event, tournaments, Every set, Run the bracket | five blocks; "Our stream" becomes a setting | live |
| Stats: popup | Stats popup; timing and looks become settings | both |
| Stats: Layouts | Stats layouts (Hundred Acres only) | setting |
| Casters | Casters | live |
| Soon: five cards | five blocks (Bair only) | live |
| Players: roster, list | Event roster, Player list | live |
| Clips: OBS | OBS health, Close OBS, OBS connection | both |
| Clips: queue, clipper, recent | Clip playback, Save a clip; What gets clipped, Clip playback settings | both |
| Crew: drafts, live rosters, end | Crew battle, one block that changes with the battle | live |
| Replays | Stream sets, LuckyStats uploads | live |
| Setup: accounts, theme, art, LAN, Wii ×2, sources, hotkeys, machine | one settings block each | setting |
| Setup: tab bar | gone: pages replace it | |

Settings live on one Settings page in groups (This device, The show, Stats popup, Clips, OBS, Accounts, Wii, This PC). They are blocks too, so any can go on a page.

**Not drawn in the prototype, and must be carried over:** the [L] toggle, Auto text, the stream mark, seeds, doubles partners and team colours, autocomplete, the queue's full list, Bair room cameras, crew rosters. The build checks today's ids off one by one.

### Look

Today's console look, fonts and keys. The accent is the series': the pack's gold for Hundred Acres, teal (`rgb(96 205 196)`) for Bair, with a faint matching wash behind the header. Three meanings, three looks: **accent** is on or selected, **bright green** is what to press next, **red** is a problem or can't be taken back lightly. Icons are one drawn SVG set, replacing the glyphs.

## What three people found

Walked by hand in the prototype, one person's view at a time, plus the design detector. All by Claude, not by three real people. First version: **24/40** on the usual ten usability checks (weakest: help 1, plain language 2, consistency 2, error prevention 2, recognition 2). The revision isn't re-scored, since the scorer also made it.

| Who | Found | Changed |
|---|---|---|
| **Expert** | Selected, on air and "press this" all looked the same | Bright green is only ever the next press |
| | Editing hid the score mid-set | The score line stays while editing |
| | Live repeated Save clip and pushed Stats down at 420 wide | Clips show on Live only when there's room |
| | Half the widescreen was empty | "Only on a wide one" blocks |
| | Mouse only | 1–9 change page |
| **Occasional helper** | "Before" and "After" what? | Prep and Wrap up |
| | Put on stream was always green, sent or not | Lit only with something to send |
| | "Follow: never", and + meaning copy | "Opened by hand", a copy icon |
| | Could press Call on the set already on stream | Marked "On scoreboard" |
| **First-timer** | Seven equal keys, no idea which | A line on the Scoreboard says what to do next |
| | "Ports", "Detect" unexplained, no hover on a tablet | **What's this?**: tap a key to read it, nothing is pressed |
| | Settings behind faint dots | A key that says More |
| | Taking Report off the scoreboard stranded the set | The next-step line carries the key when it isn't there |

The walk also caught a real bug to avoid: dragging must listen on the window, because moving a block in the page drops the browser's pointer capture and the drop is lost.

## Build notes

- **`app/lib/dock-layout.js`** owns `app/data/dock-layout.json` (gitignored, atomic, like `saved-crews.js`): `{ version, series: { "hundred-acres": { rev, at, keys, pages, history }, bair: {…} } }`. Each series has its own `rev` and its own 20 earlier saves, so editing one never blocks or crowds out the other. A series nobody has saved isn't in the file and gets the shipped pages; an unreadable one is moved to `.bad`. Not in `ScoreboardStore`: no overlay reads it.
- **`GET` / `POST /api/dock-layout`**. A post carries its series and the `rev` it started from; a stale one is a 409 with the current layout. A save is relayed to `/dock` only, never to `/overlay`.
- An id the app doesn't know is skipped when drawing and kept in the file. A block added by an update is on no saved page, so All blocks marks it New.
- **Blocks are today's card nodes, moved, not rebuilt.** Each keeps its ids, so the renderers in `dock.js` don't change; a block on no visible page waits in a hidden shelf. `fitLayout()` already moves Up next this way.
- What `showTab()` fetches when a tab opens becomes each block's own "shown" hook.
- A layout from another device waits while a field is focused, so nobody loses a half-typed name.
- `dock.tabbar` and `dock.folds` in each browser are dropped.
- **One `finder()` helper** draws every search bar, with the matching in one function; the player search in `player-db.js` ignores accents the same way. `#set-filter`, `#browse-filter`, `#ops-filter`, `#roster-search` and `#player-search` keep their ids.
- The dock's rules hold: no `innerHTML`, `guard()`, container queries, input survives pushes.

## Stages

Each on branch `dock-workspaces`, each leaving a working dock.

1. The layout file, its route and its tests. Nothing visible.
2. Cards become blocks; pages with the shipped defaults replace the tabs; header lines and the score line; search in long lists.
3. The edit mode, All blocks, page management, earlier saves.
4. The Settings page, and live keys split from settings.
5. Next-step line, What's this?, density, Follow, device lock, helper pages, icons and tint.
6. Docs (DOCK, BRIDGE-API, TOURNAMENT-DAY, FRESH-INSTALL, CLAUDE.md), README pictures, then a replayed set at all three sizes in both series, and once in real OBS on the stream PC.

**Tests** (extending `dock.test.js` and `dock-static.test.js`): every block in the catalogue has a node, and every card is in the catalogue; Report and problem lines show with the Scoreboard on no page; a stale save is refused; a pushed layout waits for a focused field; a bad layout file still gives a working dock; a list of 8 has no search bar, one of 9 does, and one with text in it keeps it. The tests that drive tabs and proxies are rewritten for pages.

## My calls, to check

- Up next, not Channel, is second on Live in Hundred Acres; Channel is second in Bair.
- The search bar's cut-off is more than 8 rows, the number three of today's filters already use.
- 20 earlier saves. Columns start at 350 px.
- The next-step line is on until switched off on a device.
- Close OBS sits on Wrap up only.
- Switching series is one press from any page, followed by a choice.
