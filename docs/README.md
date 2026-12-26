# Docs

The [main README](../README.md) covers what the app does and how to run a stream with it. This folder holds the longer guides.

## Pick a guide

### Running a stream

| | Guide | Read it when you're… |
|:-:|---|---|
| 🚨 | [**TOURNAMENT-DAY.md**](TOURNAMENT-DAY.md) | **Running the stream tonight**: the checks before doors, and what to press when something breaks. |
| 🤖 | [**HANDS-OFF.md**](HANDS-OFF.md) | **Letting sets run by themselves**: how the app names a set, what it asks, what holds a report, how it did on past nights, and how to try it first. |
| 🎮 | [**SEVERAL-WIIS.md**](SEVERAL-WIIS.md) | **Running one to four Wiis**: adding one, friendlies, putting one or several on stream, and what changes by itself. |

### Setting up

| | Guide | Read it when you're… |
|:-:|---|---|
| 🛠️ | [**FRESH-INSTALL.md**](FRESH-INSTALL.md) | **Setting up** a new machine or a fresh OBS profile. It works phase by phase, marks which steps you do and which Claude Code can do, and ends with a verification pass. |
| 🎥 | [**OBS.md**](OBS.md) | **Updating OBS or a plugin** on the stream PC: what the app needs, what's installed and where, the PC's load, faults seen before, and the move before OBS 34. |
| 🕹️ | [**WII.md**](WII.md) | **Setting up a Wii's network** at a venue, or working on the app's own Wii link. |
| ⌨️ | [**STREAM-DECK.md**](STREAM-DECK.md) | **Setting up the Stream Deck**, or changing its plugin and profiles: the keys, which page follows which scene, building and installing. |

### Changing the app

| | Guide | Read it when you're… |
|:-:|---|---|
| 🧪 | [**TESTING.md**](TESTING.md) | **Checking a change** without a live tournament: replaying `.slp` files faithfully, running the app against a past event, screenshotting the overlays, and the regression checklist. |
| 🔌 | [**BRIDGE-API.md**](BRIDGE-API.md) | **Changing anything a browser reads**: the state sections, event payloads and `/api/*` routes, with the traps in each. |
| 🎛️ | [**DOCK.md**](DOCK.md) | **Working on the dock**: pages, blocks and editing them, the rules every change keeps, and what each block does. |
| 🖼️ | [**OVERLAYS.md**](OVERLAYS.md) | **Working on an overlay page**: the side panel's rotation, the bracket's pages and camera, the scoreboard, the highlights frame, the motion helpers and the theme packs. |
| 📊 | [**STATS-POPUP.md**](STATS-POPUP.md) | **Working on the stats popup**: reading the replays, the art packs and portraits, the layouts and their motion, and the preview and stress rigs. |
| 📺 | [**BAIR.md**](BAIR.md) | **Working on the Bair Necessities CRT overlay set**: each decision and its reason, how each TV works, and the checklist for building it in OBS. |
| ✂️ | [**CLIP-FEED.md**](CLIP-FEED.md) | **Working on clips**: Source Record's clip feed, the clip library, the break scene's player and ZAINITH. |
| 📼 | [**REPLAYS.md**](REPLAYS.md) | **Working on stream-set replays**: Replay Reporter's `context.json` rules, the LuckyStats upload protocol and the dock's Stream sets. |

## Designs and research

Written before the thing they're about was built. **Where a guide above differs, the guide is right**: these are kept for the reasons.

| Design | Now |
|---|---|
| [Stream Deck profiles](superpowers/specs/2026-12-17-stream-deck-profiles-design.md) ([its plan](superpowers/plans/2026-12-17-stream-deck-profiles.md)) | Built: [STREAM-DECK.md](STREAM-DECK.md) |
| [Bair's Starting Soon page](superpowers/specs/2026-12-22-bair-soon-tab-design.md) | Built: [BAIR.md](BAIR.md#shiney-the-starting-soon-tv) |
| [The dock's pages and blocks](superpowers/specs/2026-12-23-dock-workspaces-design.md) | Built: [DOCK.md](DOCK.md) |
| [Hands-off sets](superpowers/specs/2026-12-23-hands-off-sets-design.md), then [better matching](superpowers/specs/2026-12-24-better-matching-design.md) | Built: [HANDS-OFF.md](HANDS-OFF.md) |
| [More than one Wii](superpowers/specs/2026-12-23-side-setup-design.md) | Built: [SEVERAL-WIIS.md](SEVERAL-WIIS.md) |
| [Our own Wii player](superpowers/specs/2026-12-24-wii-player-design.md), in place of Slippi's mirror | Built, off until it's set up: [WII.md](WII.md#our-own-player-libconsoleplayersjs) |

| Research | Read it before |
|---|---|
| [Melee stat accolades](research/melee-stat-accolades.md) | Adding an accolade or a summary line to the stats popup: what the community calls things, and what a replay can measure |
| [Combo detection](research/combo-detection.md) | Changing what gets clipped: how other tools decide, and the ratings the score was fitted to |
| [Wii networking and mirroring](research/wii-networking-and-slippi-mirroring.md) | Changing how games come from a Wii: Nintendont, the Launcher, and Wii network homebrew. Its source notes are in [wii-networking-notes/](research/wii-networking-notes/) |

## Elsewhere in the repo

| Where | What it's for |
|---|---|
| [`../README.md`](../README.md) | The operator's manual: every feature, how to set it up, and troubleshooting. |
| [`../CLAUDE.md`](../CLAUDE.md) | Architecture, module boundaries, and the non-obvious rules behind the code. **Read it before changing anything.** |
| [`../tests/README.md`](../tests/README.md) | What each automated check protects, and the test sandbox's gotchas. |
| `app/scripts/preflight.js` | Automates the mechanical half of the install checklist. Run `node scripts/preflight.js` from `app/`, and add `--offline` to skip the network checks. |

## Rules these docs assume

> [!NOTE]
> These four rules hold across the codebase. The guides lean on them without repeating them.

1. **`app/index.js` only wires things together.** Behaviour lives in `lib/`; `index.js` just builds the services and connects them (one Wii's own half is built in `lib/setups/create-setup.js`).
2. **The scoreboard store owns all live state.** Every change is a store command. The overlays, the dock and the save file all follow the store's `change` event.
3. **Client modules return `{ ok, error?, … }` instead of throwing.** Every caller is either an Express handler or a fire-and-forget game event, and an unreachable start.gg or OBS must never take the app down.
4. **Nothing may block scoring.** Clip saving, stats, bracket reads and status refreshes are all best-effort and kept apart from the code that awards a point.

The rules about file paths and secrets are in [CLAUDE.md → Known Gotchas](../CLAUDE.md#known-gotchas). They're kept in one place on purpose, because a copy is a copy that goes stale.
