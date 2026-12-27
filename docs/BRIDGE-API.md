# App API Contract

Everything the app exposes on `BRIDGE_PORT` (default 5001): the HTTP routes the operator's dock drives, the Socket.io namespaces the dock and the OBS sources listen on, and the pages themselves.

This is the contract between `app/` and its clients — the dock ([public/dock/](../app/public/dock/)) and the overlays under [overlays/](../overlays/). Change a payload shape here and something in a browser stops updating **silently**, because nothing on either side validates. Keep this file in step with the code.

---

## Overlay channel — `/overlay` and `/dock`

Every overlay — `/o/scoreboard`, `/o/scoreboard/players`, `/o/casters`, `/o/side-panel`, `/o/bracket`, `/o/highlights`, `/o/set-stats`, `/o/multi`, `/o/bair/*` — uses the `/overlay` namespace (highlights only for `theme`) through [overlays/shared/overlay-client.js](../overlays/shared/overlay-client.js); the dock uses `/dock` through the same client. Built in [lib/overlay/channel.js](../app/lib/overlay/channel.js).

| Event | Direction | Payload |
|---|---|---|
| `state:full` | app → page | The store's snapshot: `{ v, rev, tournament, scoreboard, casters, view, bracket, bracketShot, statsConfig, setStats, statsShot, setRules }`. Sent on connect and on request. On `/overlay` also `camera: false` while the Wii on stream has no player camera (absent otherwise; a patch sets it to `true` or `false`): `setups.camera`, no scoreboard's |
| `state:patch` | app → page | `{ from, rev, ops: [{ path, value }] }` — whole top-level sections. One per tick, however many store commands ran in it |
| `state:resync` | page → app | No payload. Asks for `state:full` |
| `game:start` / `game:end` | app → both | The `slippi_game_start` / `slippi_game_end` payloads below |
| `clip:saved` | app → both | The `slippi_clip_saved` payload |
| `stats` | app → overlay | The `player_stats` payload |
| `status` / `clip:error` | app → dock | The `control_status` / `slippi_clip_error` payloads |
| `crew:notice` | app → dock | The `crew_notice` payload: a crew game that changed no stocks, or started with a side nobody was sent in for. Never on the broadcast |
| `replays` | app → dock | The `replays_state` payload: Stream sets and the uploads. Sticky |
| `bracket-ops` | app → dock | The `bracket_ops` payload: Run the bracket and the Scoreboard's stream chip. Sticky |
| `auto-report` | app → dock | The `auto_report` payload (`lib/server/auto-report.js`): `{ pending: { setId, winner, score, ms } \| null, last: { ok, text, at } \| null }` — the countdown at the top of the dock (`ms` left when sent) and the last outcome, which the dock toasts when `at` changes. Sticky |
| `hands-off` | app → dock | The `hands_off` payload below: whether hands-off sets are on, what they're doing, the question to answer and the sets waiting for a name. Sticky |
| `setups` | app → dock | The `setups` payload below (from `setups_state`): every Wii, for the tabs and the Wiis block. Sticky |
| `tab` | app → dock | `{ id }`: whose set this page's state is, the open tab. Sent before anything else on connect (but `build`), and just before the patch when the tab changes. A press sends it back as `X-Tab` |
| `build` | app → dock | The version of the dock the app serves (a string, `lib/server/dock-build.js`), first on every connect. One that differs from the page's first reloads it |
| `asks` | app → dock | `[{ id, name, handsOff?, autoReport? }]` (their `hands_off` and `auto_report` payloads): what each Wii that isn't the open tab is asking or counting down, so it shows whichever tab is open. Sent only with more than one Wii |
| `players-fill` | app → dock | `{ running, step, result, at }` (from `players_fill`, `lib/players/fill-mains.js`): Fill in characters' progress, then `result: { ok, error, asked, filled: [{ tag, codename, name }], noMain, notFound, shared, unknown }` (the last four are tags). Sticky |
| `bair-channel` | app → page, dock | The `bair_channel` payload: the Channel block; ZAINITH's page plays its bank and shows PLAY when a push in lands on it. Sticky |
| `bair-auto` | app → dock | `{ on }` (from `bair_auto`, `lib/bair/auto-channel.js`): the Channel block's Follow the game switch, Player TV to Gameplay and back with the game. Sticky |
| `bair-tv` | app → page, dock | The `bair_tv` payload: the player TV's cameras or the room. Sticky |
| `bair-casters` | app → page, dock | The `bair_casters` payload: TOSHIBAIR's casters' camera or the room. Sticky |
| `bair-replay` | app → page, dock | The `bair_replay` payload: ZAINITH's clip; the dock counts the bank. Sticky |
| `clip-tv` | app → dock | The `clip_tv` payload, either series: the same snapshot as `bair_replay`, for Clip playback. Sticky |
| `bair-soon` | app → page, dock | The `bair_soon` payload: SHINEY's lists, what's up in each, its glass and its video; the dock's Soon blocks. Sticky |
| `series` | app → dock | `{ series: "hundred-acres" \| "bair" }` (from `series_changed`, `lib/series.js`): the dock hides the other series' controls (`body.series-bair`, `.ha-only` / `.bair-only`). Sticky |
| `obs-scene` | app → dock | The `obs_scene` payload: the scene on OBS's program. Only the Stream Deck plugin reads it (`streamdeck/`, [STREAM-DECK.md](STREAM-DECK.md)); the dock ignores it. Sticky |
| `dock-layout` | app → dock | `{ layouts: { "hundred-acres": { rev, added, keys, pages }, bair: {…} } }` (from `dock_layout`): each series' pages, blocks and Scoreboard keys (`public/dock/blocks.js` has the shape); `rev` 0 is the shipped layout, and `added` the blocks the app gained since the last save. Sticky |
| `set-reported` | app → dock | `{ setId }` (from `set_reported`): this app has just reported that set. A device with Follow on opens the page for it. Not sticky |
| `sets:changed` | app → dock | `event_sets` `{ at }`: the set picker changed (a report's next set, a read that caught up). The dock fetches `/api/sets` again. Not sticky — a dock that connects fetches anyway |
| `settings` | app → dock | `settings_state`: Accounts and folders and the LuckyStats login (`account`). Each secret only as set or not, where from and its last four, never the value. Sticky |
| `wii-network` | app → dock | `wii_network`: the Wii network block's setup, the address it suggests and a note for each Wii; the same view `/api/wii-network` answers. Sticky |
| `wii-link` | app → dock | The `wii_link` payload below. Sticky |
| `theme` | app → both | `{ pack }` (from `theme_changed`), after `POST /api/theme` changed the pack. **An overlay fades out and reloads** — `connect()` and `followTheme()` both listen; the dock only updates its select. Not sticky: a page that loads later reads the new `theme.css` anyway |

- **With more than one setup** (`lib/setups/`), `/overlay` carries the one on air and `/dock` the open tab's, each namespace with its own `rev`. Changing either is one patch of `scoreboard`, `setStats`, `statsShot` and whatever changed with them, then that setup's own sticky events (`game:start`, `stats`, `auto-report`, `hands-off`), or `game:end {}` when it has no game on. A page needs no code for it.
- **`from` is what keeps a source honest.** A page applies a patch only when `from` ≤ its own rev. A larger `from` means it missed one, and it must send `state:resync` rather than apply it: every later patch carries only the sections that changed, so a source that missed one would otherwise show the old score indefinitely while looking healthy. A patch whose `rev` it already has (it connected mid-burst, and its `state:full` was newer) is ignored. `state:full` is always taken, even at a lower rev — the app may have restarted. `tests/overlay-patch.test.js` pins all three.
- **Selectors run on change only.** `ov.select(path, fn)` compares the JSON at `path`, so a casters edit doesn't re-run, and re-animate, the scoreboard.
- **A page says which it is.** `Overlay.connect()` and `followTheme()` connect with `auth: { page: location.pathname + location.search }`; the channel counts the `/overlay` sockets per page (`pages()`, the Referer when a page sends none), and OBS's health check flags a browser source whose page has none.
- **Sticky events.** A page that connects mid-game gets `game:start` (dropped at `game:end`, a handwarmer's included) and the last `stats`; the dock also gets the last `status`.
- **The feature modules don't know about the channel.** They emit the event names below through `ctx.io`, which is the channel's `emit()`; its `RELAY` table maps each to the names above, per namespace, and an event with no entry goes nowhere. Nothing is sent on the default namespace.
- **Overlay urls are absolute** (`/o/shared/overlay.css`), so a source works with or without a trailing slash. Every stylesheet sits one level under `/o/`, because a theme pack's `--logo-url` resolves against the stylesheet that uses it. The theme switch is `overlays/theme.css` (`/o/theme.css`) and the packs are `overlays/themes/<pack>/`. `tests/overlays-static.test.js` resolves every page's urls through the server's own tables.

### The `scoreboard` section

```js
{
  setId: "92837465",               // start.gg set id; null for a manual set; "preview_…" before the bracket starts
  phaseGroupId, identifier: "C",
  round: "Winners Semi-Final",     // the override if set, else start.gg's round name
  bestOfLabel: "Flex",             // derived from lPlacement (set-text.js) unless overridden; "" = override "None"
  isWon: false,                    // by that best-of (set-text.js setIsWon); always false with no rule to go by, or in a crew battle
  firstTo: 2,                      // the games that win it from here (set-text.js firstTo): Flex is 2 until both sides have one, then 3; null with no rule to go by
  isGrandFinal, isReset, isPreview,
  isDoubles,                       // the set's shape on load; the dock's toggle; a doubles game with no set
  sides: [                         // [left, right] — switchSides() reverses the array
    { score: 2,                    // derived: the games this side has won
      losers: false,               // the [L] mark, derived in grand finals unless overridden
      color: null,                 // doubles: the team colour — Slippi's at each game start, or the dock's pick
      teamName: "", entrantId: "1234567", seed: 3, fromLosers: false,
      players: [ { playerId, tag, prefix, pronoun,
                   character: { codename: "fox", name: "Fox", skin: 2 } | null,  // what's shown
                   main } ] },     // what the port map matches game 1 against
    { … },
  ],
  games: [ { winnerSide: 0, characters: [[…], […]] | null, manual: false,       // the score IS this list
             replay: null | { file, startMs, lastFrame, stageId,                  // Slippi's game (lib/replays/)
                              players: [[{ port, characterId, costume }…], […]], // per side, by slot; port 0-based
                              teamIds: [id|null, id|null] } } ],
  reported: null | [2, 1],         // the result start.gg took from this app, [left, right]; the score can have moved since. Saved; null again for a set loaded afresh or given a new id
  byApp: false,                    // hands-off sets named it (lib/hands-off/), nobody loaded it
  overrides: { round: null, bestOf: null, losers: [null, null] },              // null = derived
  crew: null,                      // a crew battle — see below
}
```

Built by `scoreboard()` in [lib/scoreboard/store.js](../app/lib/scoreboard/store.js); every write is a store command.

**A crew battle is a set with `crew`** ([lib/crew/crew-model.js](../app/lib/crew/crew-model.js)). Starting one replaces the set on the scoreboard (`set-closing`, then `set-loaded`), and a set load or Clear set ends it. While it's on, everything a reader already uses is derived from it, so the scoreboard overlay, the port map and the dock's names need no crew branch:

- `sides[i].score` is the crew's **stocks left**; `games` stays empty (a crew game moves stocks, it isn't recorded).
- `sides[i].players[0]` is the player in, with their own sponsor `prefix` and pronoun, `main` = what they last played else their DB main, the live `character`, and `playerId: null` (no stats are fetched). With nobody in, it's `{ tag: <crew name>, prefix: "" }` — in the tag, because the scoreboard hides a name with no tag. `teamName` is the crew's name; the scoreboard overlay draws it from `crew` in a chip under the player in (none with nobody in — the name card is the crew's name then).
- `round` is `"Crew Battle"` unless overridden; `bestOfLabel` is `""`; `isDoubles` is `false`; `losers` are both `false`; `setId` is `null`.

```js
crew: {
  stocksEach: 4,                   // 1–9
  active: [memberId | null, …],    // who's in, per column; nobody goes in by themselves
  teams: [                         // [left, right] — switchSides() reverses it with the sides
    { name: "ACRES", total: 6,
      members: [ { id: 1, tag: "Zodd", prefix: "", pronoun: "",
                   icon: { codename, name, skin } | null,   // last played, else the DB main
                   stocks: 2, played: true,
                   status: "active" | "in" | "out" } ] },  // in now / stocks left / none left
    { … },
  ],
}
```

At game end the winner keeps their last-frame stocks, capped at what they carried in (a forgotten SD can't gain one) and at least one; the loser goes to 0 and their column's `active` to `null`. A handwarmer, a winner the port map can't place, or a column with nobody in applies nothing and sends `crew_notice`. `POST /api/score` ± (and the score hotkeys) is one stock for the player in. The other sections: `tournament` `{ name, slug, eventName, eventSlug, kind, venueName, city, addrState, online, startAt, timezone, picked }` (`picked`: the tournament slug Singles / Doubles look in, chosen in Your tournaments, or "" for the series' short link; `startAt` unix seconds, the event's own else the tournament's, or null; `timezone` an IANA name or ""; a tournament saved before these were read has them empty until it's loaded again), `casters` `[{ tag, prefix, pronoun, twitter }]`, `view` `{ bracketView, bracketPhaseGroupId }`.

### The `bracket` section

What the bracket overlay draws, published by [lib/event/bracket-feed.js](../app/lib/event/bracket-feed.js) from the event service's reads. `null` with no event loaded. **Not saved** with the rest of the state — it is re-read from start.gg on boot — so a bracket refresh never writes `live-state.json`.

```js
{
  phaseGroupId: "3441449",         // the group shown: view.bracketPhaseGroupId if set, else the
  label: "Bracket",                //   on-air set's, else the furthest running one
  phaseName, bracketType, eventName, tournamentName,
  groups: [ { id, label } ],       // every group of the event, for the dock's picker
  preview: false,                  // the event hasn't started: sets are preview_… placeholders
  sets: { [id]: { … } },           // bracket-model.buildBracket's set nodes (side, round, name, state,
                                   //   completedAt, winner, conditional, slots[{ entrantId, seed,
                                   //   score, dq, from }]) — the on-air set carries its LIVE score
  entrants: { [id]: { name, seed, players: [{ playerId, tag, prefix }],
                      character } },   // singles only: Slippi's for the two on air, else the DB main
  rounds: [ … ],
  views: { winners, losers, top8, top16, full },  // each { rounds, setIds, fedFromOutside }
  pages: {                         // what each view is shown on (layout.js paginate / paginateList)
    [view]: [ { key: "WW1-W2x2",   //   stable across score changes: a refresh mid-hold doesn't jump
                label: "Winners · Rounds 1–2",  // a readable name for the page ("" for a one-page view)
                short: "W R1–R2",  //   the dock's page key
                setIds: [ … ],     //   the sets on it, in round order
                wrap: { W: 2 } } ] //   k-up per side, as layoutPage lays it out
  },                               //   — upnext included: { key: "U1", … }, a screenful of rows each
  upNext: [ { setId, status: "onstream" | "live" | "ready", state, round, group,  // every live or
              winner: null, slots: [ { entrantId, seed, score, dq, from } ] } ],   //   ready set in the
  upNextEntrants: { [id]: { … } }, // EVENT (all pools), the set on air first with its live score;
}                                  //   entrants as above, from whichever group
```

The layout (card positions, connectors) is computed by [overlays/bracket/layout.js](../overlays/bracket/layout.js), which is pure and loads in the page, the dock and Node alike: the feed cuts the pages with it so the dock's page strip and every source agree, and the page lays each one out. **Every page fits the viewport at or above the legibility floor**; a view that fits whole is one page keyed `"all"`. A view that doesn't is first pruned (rounds past the next one with anybody in it are dropped), so a set id in `views[v]` may be on no page. Which view a source shows is `view.bracketView` (`POST /api/bracket-view`), unless its url pins one with `?view=` — and a pinned source tours its own view's pages, ignoring `bracketShot`.

### The `bracketShot` section

What the bracket overlay is showing right now, owned by [lib/event/bracket-director.js](../app/lib/event/bracket-director.js) (which runs the tour's clock). **Not saved**: the tour ticks every few seconds, and a restart opening on the tour is right.

```js
{
  mode: "tour" | "page" | "board",  // turning the pages · held on one until Auto · the classic board, steered
  view: "full", group: "3441449",   // what it was set for: a switch of either opens the new view's
                                    //   action page — touring if it was, held otherwise
  page: "WW1-W2x2",                 // a key from bracket.pages[view] (kept in board mode: ◀ ▶ go on from it)
  since: 1790000000000, holdMs: 14750,  // tour only: when the page went up and its hold — the dots fill over it
  camera: null                      // board only: { x, y, zoom } (board pixels at the top-left, scale)
}                                   //   or { overview: true }; the page clamps it to the board it draws
```

A page that disappears (the pages were cut again — a round got somebody in it) gives way to the page with the action, in the same mode. Up Next has no Board.

### The stats popup: `statsConfig`, `setStats`, `statsShot`

The set stats popup (`/o/set-stats`), built in [lib/set-stats/](../app/lib/set-stats/). Three sections:

```js
statsConfig: {               // saved with the scoreboard; the dock's Stats blocks (POST /api/set-stats/config)
  layout: "spotlight",       // "spotlight" | "players" | "margins" | "rangerlog" | "tape" | "polaroids" | "lowerthird" | "condensed"  (lib/set-stats/catalog.js),
                             // or "auto": one from `pools` at each show (never the same twice running) — statsShot.layout says which. An old save's "random" reads as "auto"
  pools: { mid: [ids], over: [ids] },  // the layouts "auto" draws from while the set is on / once it's won; each at least one, every layout by default.
                             // POST one phase and the other keeps its list. The dock's Stats layouts (Mid-set / Over ticks)
  style: "auto",             // a picture style id, "auto" = the layout's best fit, or "random" = one per show, drawn from statsShot.seed
  pack: "auto",              // the portrait pack that draws the characters, or "auto" = the layout's best fit (any id; one not downloaded falls back to one that is),
                             // or "random": a pack per side at each show from statsShot.seed — full-body renders only, both from one family (layouts.js randomPair)
  combos: {},                // the operator's saved best fit per layout, { [layout]: { style, pack } } (never "auto"; either may be "random"): what "auto" draws for it instead of
                             // the layout's own pick (catalog.js LAYOUTS[].style / .packs, best first). The dock's Save / Forget and Stats layouts; replaced whole
  auto: true, delaySec: 8,   // up delaySec after each counted game
  holdSec: 0,                // an automatic show comes down after this long; 0 = when the next game starts
  mode: "auto"               // "auto" (the wrap-up once the set is won) | "game" | "set" | "random" (either, picked at each show; the game with one game counted)
}                            // no stage setting: the stage pictures are the first installed set's (a source can pin one with ?stages=, or "none"); an old save's `stages` is dropped
statsShot: {                 // not saved: a restart starts with it down (lib/set-stats/director.js)
  shown: false, mode: "game" | "set", since: 1790000000000,
  pendingAt: 1790000008000 | null,  // when an automatic show is due — the dock's countdown
  auto: false,                      // whether the one up went up by itself
  layout: "tape" | null,            // the layout it draws: the config's, or the one director.js picked for this show under "auto" (again if the set is won while it's up)
  seed: 123456789 | null            // new at each show: pack and style "random" pick from it, so every source draws the same ones
}
setStats: {                  // derived from the set's replays (lib/set-stats/set-view.js); not saved
  available: true, reason: null,    // false + a reason: doubles, a crew battle, a set not loaded from start.gg (typed names, or unlinked by a tag edit), no Slippi game yet
  key, round, bestOf: 5,             // the number in the label; null for Flex
  format: "Bo5",                      // the best-of label on the scoreboard ("Flex", "Bo3", …)
  score: [2, 1], over: false,         // over: set-text.js setIsWon — Bo3 at 2, Bo5 at 3, Flex at 2–0 or 3
  counted: 3, total: 3, pending: 0, unreadable: 0,   // games with stats / games on the scoreboard
  sides: [{ tag, character: { codename, skin }, portraits: { [packId]: { url, w, h, eye: [x, y], k, faces } } | null }, …],  // every installed pack's, by id
  games: [{ n, winner, stage: { id, name, icon, pics: { [stageSetId]: url } | null }, len: "4:12", seconds, stocks }],
  stats: { kills: { label, dp: [game, set], better: "hi" | "lo", agg, unit?, hint?, setWord? }, … },
  rows: { kills: { g: [l, r], s: [l, r], pg: [[…], […]], lead: { g: 0 | 1 | null, s } }, … },
  insights: { game: [{ id, kind?: "accolade", tag, big, unit?, text, long: [segments] | null, who, side: 0 | 1 | -1, row?, note?, span?: "set" }, …], set: […] },  // callouts and accolades, best first, ≤ 12; span "set": a game callout about the set (a streak), which the side panel's Last Game leaves to Set Recap
  stories: { game: [[{ t: "text" } | { em: "lit" } | { t: "Name", name: true }, …], …], set: […] },  // name: a player's name, drawn in the callouts' "whose" voice (insights' long segments too)
  facts: { game: [{ lab, val }, …], set: […] }
}
```

- **A side's numbers are its ports'.** Each game's `replay.players` says which port played in each column, and Switch Sides reverses it, so the stats follow the players without being re-read.
- **A ± game counts in the score, not the stats** (`counted < total`); the dock says so.
- **Stories are segments, not markup**: a name from start.gg is never parsed. The overlay builds its markup with `html```, which escapes every value.
- **The page never goes up without stats**, whatever `statsShot` says.
- **`setRules`** (saved) is the best-of rules, one per kind, and the auto-report switch: `{ singles: { topN: 6, defaultLabel: "Flex", topLabel: "Bo5" }, doubles: { topN: 2, defaultLabel: "Bo3", topLabel: "Bo5" }, autoReport: false }`. `scoreboard.isDoubles` picks the kind. `config.SET_TEXT` only seeds it (a flat `{ topN, … }` there, or in a save from before the split, is the singles rule). Changing it re-derives `scoreboard.bestOfLabel`, and with it `setStats.over`.
- **The players bar draws it and reads it**: `/o/scoreboard/players` frames `/o/set-stats` itself (`?stats=0` leaves it out), so the popup is the same page either way, and tucks its logo into the round card while `statsShot.shown && setStats.available` (the popup's window lands where the logo stands). Change that condition on one page and not the other and the logo hides with no popup, or the window comes down over it.
- **So does the side panel**: its Last Game and Set Recap cards draw `setStats` (`game` and `set` readings: `rows`, `insights`, `stories`, `facts`, and `games[].stage.pics` for the stage picture), and stand down under the same condition, so the same numbers are never on screen twice.

---

## Event payloads

The names the feature modules emit; pages receive them under the channel's names above.

### `slippi_game_start`

The whole `currentGameState`. Emitted on game start, on a port swap or re-detect, on Switch Sides during a game, and (as a sticky `game:start`) to each newly-connected page.

```js
{
  players: {                    // keyed by Slippi port index (0-based), as a string key
    "0": {
      playerIndex: 0,           // Slippi port, 0-based
      side: 1,                  // scoreboard side, 0 = left — the scoring authority is the port map
      slot: 0,                  // which player of that side (doubles)
      teamNum: 2,               // side + 1, the payload's long-standing name for it
      costumeIndex: 2,          // player.characterColor
      codename: "fox",          // icon codename
      display: "Fox",
    },
    // …
  },
  isDoubles: false,
}
```

- A player whose character id doesn't resolve is **omitted** from `players` — don't assume two entries.
- There is deliberately **no icon path**. Build it browser-side with `Overlay.icon({ codename, skin })`.
- `players` is an object, not an array, and its keys are port indices. `Object.values()` is the safe iteration.
- The scoreboard's characters are already in the state (`sides[i].players[j].character`); this event is for what only a live game has (which ports are playing).

### `slippi_game_end`

```js
{ winner: 1 }                   // side + 1 (1 = left), or null
{ winner: null, handwarmer: true }
```

`winner: null` is normal — a handwarmer, an LRA-start with no winner, or a port the map can't place.

### `crew_notice`

```js
{ ok: false, text: "No one sent in for SALTY — no stocks changed" }
```

Dock only (`crew:notice`), shown as a toast. Sent during a crew battle when a game starts with a column nobody was sent in for, and when a game ends without moving any stocks (a handwarmer, no winner, an unmapped winner, a column with nobody in) — the operator then fixes the stocks by hand in the Crew battle block.

### `replays_state`

Dock only (`replays`), sticky, debounced; sent on every change to the stream-set history or an upload (`lib/replays/index.js` `snapshot()`):

```js
{
  archive: "D:/Replays/Stream" | null,            // REPLAY_ARCHIVE_FOLDER
  upload: { enabled, connection: null | { ok, appId, scopes, limits } | { ok: false, error } },
  collection: null | { id, status, collectionVersion, totalUploadedSets, inFlightUploads, … },  // LuckyStats' GET /tournaments/:id, as it answered
  sets: [{                                        // newest first, up to 60
    setId, round, tournament, capturedAt, reported, edited, onScoreboard,
    sides: [{ name }, { name }], score: [a, b],
    games: [{ winnerSide, manual, file /* basename */ | null, characters, players }],
    problem: null | "Game 2 has no replay file" | …,   // why there's no context.json yet
    startgg: null | { verdict: "waiting"|"match"|"mismatch"|"dq", scores: { [entrantId]: n }, error },  // not reported here: start.gg's result
    entrantIds: [id, id],                                 // the sides' start.gg entrants, to read `scores`
    meta: boolean, metaError, archive: null | { digest, dir, at, error },
    upload: null | { state: "queued"|"uploading"|"staged"|"retry"|"failed"|"blocked"|"cancelled",
                     error, revision, stagedAt, sentBytes, totalBytes, nextTryAt, remote },
  }],
}
```

- **`staged` is not imported.** LuckyStats holds every set until the tournament is finished (`POST /api/replays/collection { action: "complete" }`, or its own auto-finish). `remote` is `GET /uploads/:id` cut down (handoff, import, analytics), read only on Status.
- **A set reported on start.gg instead** (`startgg`, sets not reported here only): `waiting` until start.gg shows it completed; `match` queues the upload by itself; `mismatch` (a different score) and `dq` never do.
- **`blocked`** is a set that can't be bundled until it's fixed (`problem`); **`retry`** waits for `nextTryAt` (a file still being written, start.gg's details still loading, a 429 or a 5xx).

### `setups`

Dock only, sticky; sent when it reads differently (`lib/setups/manage.js` `view()`):

```js
{
  onAir: "main", open: "side",      // what the overlays show; what the dock, the hotkeys and the deck change
  beside: ["side2"],                // on stream with it, small (several at once): only /o/multi shows them
  camera: true,                     // false: the one on air is shown with no player camera
  tournament: { loaded, started, running }, // an event is loaded; Start tournament has been pressed for it; start.gg shows a set live or done
  room: 2,                          // how many more can be added
  blocked: null | "…",              // why no other Wii can run now (Bair)
  aside: ["side"],                  // set aside while Bair is on
  auto: { playerCam, overlay, plugin, note }, // the scene switcher: its two switches, Advanced Scene Switcher loaded in OBS, what the auto overlay waits for (or null)
  air: { changing, problem, clipHold }, // the Wii OBS is changing to (or null), what OBS isn't showing right, no clips yet after a change
  setups: [{                        // Main first
    id: "side", name, folder, nick, // nick: the folder's name, which is the Wii's nickname
    station: 2 | null, tracking,    // tracking false: a friendlies setup, its games aren't read
    missing,                        // its folder can't be read
    live,                           // a game is on
    mirror: true | false | null,    // its mirror window is open on this PC (lib/console/mirrors.js); null: not known
    player: { on, up, why },        // our own player (lib/console/players.js): chosen; running now; why it can't stay up, or null. Absent where none is set up
    unconnected,                    // calling out on the network, so nothing is connected to it
    handsOff, waiting,              // hands-off on; how many sets wait for a name
    set: null | { setId, round, names: [a, b], score: [n, n], crew, won, reported, reportable },
  }],
}
```

### `multi`

Overlay only, sticky (from `multi_state`, `lib/setups/multi.js`); sent when several Wiis are on stream and something `/o/multi` draws has changed:

```js
{
  covered: false,                   // true: hide every picture, OBS is about to move them
  cells: [{                         // the big one first, in the places of overlays/multi/geometry.js
    id: "side", card: false,        // card: its mirror is closed or it's between games, so draw a score card (our own player has no mirror to close)
    scoreboard: { round, bestOfLabel, isDoubles, friendlies?, sides: [{ score, losers, teamName, color, players: [{ tag, prefix, character }] }] },
  }],
}
```

- **Every cell is in one message**, so no page can pair one Wii's names with another's score. The cells keep their last Wiis once one is on stream alone: OBS may still be fading out.

### `bracket_ops`

Dock only (`bracket-ops`), sticky; sent on every event change, press and set load (`lib/event/bracket-ops.js` `snapshot()`, also `GET /api/bracket-ops`):

```js
{
  enabled: true,                                   // a start.gg token: false = the card is read-only
  event: { name, tournamentName } | null,
  rebuilding: false,                               // start.gg reads the bracket as empty (it's starting) — the last list is shown
  streams: [{ id: "1443274", name: "rvamelee", source: "TWITCH" }],   // the tournament's, enabled ones
  stream: { id, name, source } | null,             // ours: settings.streamName, else the only one
  settings: { markOnStream: true, streamName: "" },// data/bracket-ops.json
  lastMark: null | { setId, ok, queued, error, stream, at },   // the last stream mark of a loaded set
  queue: [{ kind: "stream" | "call", label, at }], // presses on preview sets, sent once the bracket has real ids
  sets: [{ setId, phaseGroupId, group, round, identifier,
           status: "live" | "called" | "ready" | "waiting",  // live first, then called, ready (in call order), waiting
           preview, lPlacement, startedAt, completedAt,       // start.gg seconds
           station, streamId, onStream, onAir,
           winner: 0 | 1 | null, callOrder: 1 | null,        // ready sets only: earliest in the bracket, closest seeds, better seed
           slots: [{ entrantId, name, seed, score, dq }, …] }],
  recent: [ … ],                                   // the last 12 finished, newest first (same shape, status "done")
}
```

- **Every press shows at once.** A press is laid over start.gg's lists until they agree (or 2 min), so a reported set leaves `sets` the moment start.gg accepts it, not at the next read.
- **`on: { id, name }`** instead, on a set that's on another setup's scoreboard (another Wii's, `lib/setups/`). It isn't reported from here either: the refusal names the Wii.
- **`onAir`'s set is never reported from here** — the Scoreboard's Report sends its games in order and queues its replays.

### `hands_off`

Dock only (`hands-off`), sticky; sent when it reads differently (`lib/hands-off/index.js` `snapshot()`):

```js
{
  on: false,
  blocked: null,        // why it can't be turned on (no start.gg token, not a singles or doubles event), else null
  down: null,           // on, but standing down: a crew battle, the scoreboard on doubles in a singles event
  state: "off",         // off | down | before (Start tournament) | idle | naming | unsure | named | yours | asking | done | friendly
  question: null        // unsure:  { kind: "which", why, early, score: [l, r], over, chars: [l, r], options: [{ setId, round, names, done }] }
                        // asking:  { kind: "still", names, score }
  named: false,         // the set on the scoreboard was named by the app or a tap, and isn't reported: Wrong set works
  because: null,        // why the app gave it that name, in words
  hold: null,           // why a won set waits for Report
  retrying: null,       // { error, tries }: start.gg didn't take the report; goes again every minute
  skipped: 0,           // the operator's friendlies not scored so far
  noUpload: false,      // no LuckyStats key: sets are reported, not uploaded
  waiting: [{ id, at, setId, names, score, chars, ready, error, elsewhere, options }],  // ready: named, only its report is left; elsewhere: another event's
  undo: ["92837465"],   // sets it reported that Wrong set can still take back
  said: { ok, text, at } | null,   // toasted when `at` changes
}
```

- **In doubles** each of `chars` is a list of the team's two, a name is `"A / B"`, and `named: true` with `hold` is also a winners or losers final won 2–x as a Bo3.
- **`early`**: the games started before the bracket did on start.gg. The sets they could be are worked out again once it has.
- **`yours` is a set loaded or typed by hand**, which it never renames, questions or clears until it's reported.
- **`scoreboard.byApp`** is true only for a set the app named itself; `named` covers one named by a tap too.

### `bair_channel`

The dock and the pages (`bair-channel`; `/o/bair/casters`, `/o/bair/replay` and `/o/bair/soon` read `onAir` and `moving`, every Bair page `show` and `selected`), sticky; sent when any of it changes (`lib/bair/channels.js` `snapshot()`): on connect to OBS, a program scene change, a scene or transition added, removed or renamed, and each step of a change.

```js
{
  show: true,              // connected to OBS, and it has a scene named "Bair…": the row shows
  ready: true,             // connected, and at least one channel's scene is there: the keys work, but for the ones in `missing`
  moves: true,             // "Bair Move" is there: false = each change is one fade straight to the scene
  problem: null | "…",     // not connected, or OBS isn't answering; else the scenes and cameras OBS lacks; else the last change's failure; else no "Bair Move"
  onAir: "gameplay" | "playerTv" | "bracket" | "casters" | "replay" | "soon" | "den" | null,   // the program scene, when it's a channel's real scene
  target: null | "bracket",// the channel the camera is heading for
  next: null | "den",      // pressed while it was already pushing in: where it goes from there
  moving: false,
  selected: "gameplay" | … | "den" | null,   // whose labels show on the wall: the channel on air (a camera counts); "den" from the press until the camera has landed on the next (then it, before the rest cut), but the target throughout a tilt between the stacked sets; null with no Bair scene on air. Every Bair page reads it (live.js picked(), which counts the selected set's `tilt` as picked too)
  channels: [{ id, label, ch, action, tilt }],   // the row's keys in order: ch is the wall's tape number, action the hotkey's, tilt the set stacked on it ("playerTv" for "gameplay" and back, else null): between those two the camera tilts, no wide shot
  missing: ["bracket"],    // the channels whose own scene OBS lacks: those keys are off, the rest work
}
```

- **A camera scene on air isn't `onAir`**: it's only ever on air mid-change (or by hand in OBS).
- **`problem` with `ready: true`** stops nothing but the channels in `missing`. A camera missing costs only the zoom: that change is a fade straight to the channel.

### `bair_tv`

Overlay and dock (`bair-tv`), sticky; sent on each change and at the start (`lib/bair/player-tv-cams.js`).

```js
{ view: "both" | "left" | "right" | "room", seq: 3, error: null }   // seq: one more each change
```

- **A page that hears it first draws the view at once**; a later one with a new `seq` is a change, the channel flip. The cameras switch in OBS `TV_FLIP.switchAtMs` after it (`overlays/bair/geometry.js`).
- **Left and right are the cameras**, the scoreboard's columns: no player id.
- **`room` covers the cameras**, which stay as they were under it; `error` is why the room isn't showing (no "Bair Room camera" in OBS, OBS away), for the dock, and clears when the room comes down.

### `bair_casters`

Overlay and dock (`bair-casters`), sticky; sent on each change and at the start (`lib/bair/casters-cam.js`).

```js
{ room: false, seq: 1, error: null }   // as bair_tv: a new seq is a flip, error why the room isn't showing
```

- TOSHIBAIR's page peels the casters' names off while `room` is true and slaps them back after it.

### `bair_replay`

Overlay and dock (`bair-replay`), sticky; sent on each change (`lib/clips/clip-tv.js` `snapshot()`): a clip banked, the next clip given to OBS, the bank dumped, a speed change. Nothing while Hundred Acres is on (the same engine plays its break scene, which reads no state). The same snapshot goes to the dock as **`clip-tv`** (`clip_tv`) whichever series is on.

```js
{
  playing: "recent" | "bank" | null,   // which list the clip playing is from; null: nothing to play
  index: 2, count: 5,                  // which clip of how many in that list; index 0: a dumped clip finishing
  clip: null | {
    id, savedAt,                       // savedAt: ms
    combo: 0 | 1 | null,               // the side whose combo it was (the clipper's saves; a hand save has none)
    file: "2026-12-16 18-19-10.mkv",   // the file's name, for the dock
    sides: [{ tag, prefix, pronoun,    // as they were at the save, not the scoreboard's now (the clip library's:
                                       // lib/clips/library.js; a doubles side is its team, no character)
              character: { codename, name, skin } | null,
              portraits: { [packId]: { url, w, h, eye, k, faces } } | null }],   // set-stats portraits.js, as setStats' sides
  },
  banked: 3,                           // clips in the bank not shown yet (the dock's count)
  queued: 5,                           // the whole bank: what plays when it's next shown
  recent: 20,                          // clips in the last 20 (since they were last cleared), playing or not
  loop: true,                          // the last 20 play off air (this series; Hundred Acres starts off)
  dumpOnSave: false,                   // shown since the last clip: the next one saved clears what was shown
  shown: false,                        // the clips are on air (ZAINITH at rest, or the break scene on program)
  speed: 100,                          // the clip playing's speed, percent: 25 50 75 100 150 200
  ready: true,                         // OBS has "Clip Feed · Clip" (and "Clip Feed · Clip B" to cut between)
}
```

- **The names are the clip's**, kept at the save: a clip from an earlier set names that set's players. Every clip is banked, whatever was on air: it's the clip feed's picture, not the program's.
- **`portraits` are looked up when it's sent**, so a pack installed later draws in.

### `bair_soon`

Overlay and dock (`bair-soon`), sticky; sent at the start and on each change (`lib/bair/soon.js` `snapshot()`). Sent whatever the series: only the page and the dock read it.

```js
{
  mode: "auto" | "soon" | "brb" | "thanks" | "credits",   // auto: STARTING SOON until the event's first set has started, then BE RIGHT BACK
  title: "auto" | "soon" | "brb" | "thanks",              // what the title card says; mode comes back to it from the credits
  glass: "cards" | "video" | "room",  // what's asked for; never saved
  shown: false,                       // OBS said it showed the glass's source: the page clears its cards on this, not on glass
  error: null,                        // why it isn't shown ("OBS isn't connected", no such source in the scene), for the dock
  seq: 3,                             // bumps on each change of glass: the page flips on a new one, not on the replay
  screen: {                           // the main screen
    auto: true, seconds: 10,
    at: "title",                      // the row that's up; null: nothing to show (the page draws the title card)
    items: [{ id: "title", seconds: null, skip: false },
      { id: "a1b2c3d4e5f6", heading: "The Park", body: ["Open late"], image: { file, name, url } | null, seconds: 20, skip: false }],   // seconds null: the list's
  },
  lines: { auto: true, seconds: 7, at: "…" | null, items: [{ id, text, seconds, skip }] },   // the lower third; at null: BAIR NECESSITIES Nº 2
  credits: { auto: true, jump: { id: null, seq: 0 }, items: [{ id, role, names: ["…"], skip }] },   // a new jump.seq: roll from that row; auto false: hold
  video: { file: "Trailer.mp4" | null, loop: true },   // null: the file set in OBS
}
```

- **The glass clears on `shown`, never on `glass`.** Asked for and refused (OBS down, the source missing), the cards stay up rather than going black over nothing; the dock's key turns amber with `error`. A reconnect to OBS asks again.
- **The app runs the clock, the page draws `at`.** Only the credits' position is the page's: `jump` says where to go, never where it is.
- **The page reads the rest from state:** the tournament's `timezone` for the clock, and the bracket and scoreboard for Auto.

### `obs_scene`

Dock only (`obs-scene`), sticky; sent only when it changes (`lib/obs-scene.js`): on connect to OBS, every `CurrentProgramSceneChanged` (a scene collection switch included), OBS going away, and a save of the dock's clip settings. Whatever the series. The Stream Deck plugin turns it into a page; nothing in the dock reads it.

```js
{
  program: "Game" | null,      // the program scene's name; null while OBS isn't connected
  breakScene: "ReplayScene",   // the dock's Break scene, "ReplayScene" when none is picked:
                               // the scene Hundred Acres' Replay page follows
}
```

- **`null` also means Watch OBS and the clipper are both off**: the app only holds OBS's connection while one of them is on.
- In studio mode this is the **program**, so the deck flips when a scene is taken to air, not when it's picked into preview.

### `wii_link` (Settings → Wii → Wiis)

Dock only (`wii-link`), sticky; sent on each change, and the same object is every answer from `/api/wii-link/*` (plus `ok`).

```js
// wii_link (lib/console/wii-link.js compose())
{
  enabled: true,                      // the link: off, the Slippi Launcher connects to the Wiis
  folder: "C:/Slippi Wii",            // WII_FOLDER: for the Wiis that are no setup's
  relay: { on: false, lan: false },
  wiis: [{
    key: "d8:6b:f7:…",                // the MAC it announced, else "ip:port": the id every route takes
    mac, nick: "quinn", ip: "192.168.137.50", port: 51441,
    inUse: true,                      // false once it's let go, until it's turned on
    here: true,                       // in use, tried since the app started, or announcing now: the rest aren't listed
    folder,                           // where its games go: its setup's folder, or its own under WII_FOLDER
    setup: "main",                    // the setup with its nickname; null: only recorded
    heard: true,                      // announcing now (so free)
    state: "connected",               // off | connecting | waiting | connected
    reason: null,                     // why it isn't: refused, unreachable, busy, quiet (words for the dock)
    version: "1.13.3", game: { file: "Game_….slp", since: 1765… } | null,
    overflow: 0,                      // times this game the Wii's buffer was outrun: the replay has a gap
    late: { count: 0, worst: 0, first: null, last: null } | null, // this game's (or the last one's) late frames: times, ms at worst, when
    relay: { port: 53741, lan: false, clients: 0, error: null } | null,
  }],
  fresh: [{ mac, nick, ip }],         // heard, never used: offered
  notes: [{ level: "warn" | "info", text }],
}
```

- **A Wii's `key` is what the routes take**, never its index: the list's order can change.
- **`state: "connected"` with `reason: "busy"` can't happen**: busy is a Wii that took the TCP connect and never greeted, so it's `waiting`.

### `slippi_clip_saved` / `slippi_clip_error`

Same payload, split by outcome. **Only `slippi_clip_saved` reaches the broadcast overlay** — clip failures go to the operator's dock, never on stream. `slippi_clip_saved` is sent for the clipper's saves only (a hand save has no one to name), and not at all when `notifySidePanel` is off.

```js
{
  ts: 1753800000000,        // Date.now() at save time
  playerName: "PlayerTag",  // the ATTACKER (see the gotcha below)
  teamNum: 1,               // the attacker's side + 1
  moveCount: 7,
  damage: 84.3,
  didKill: true,
  path: "C:/…/Clip Feed 2026-07-29 14-02-11.mp4",  // null if Source Record reported none
  file: "Replay 2026-07-29 14-02-11.mkv",       // basename, or null
  ok: true,
  error: null,              // set instead of path/file when ok is false
}
```

> `playerName` is the attacker. slippi-js's `conversion.playerIndex` is the player who got **hit** — the attacker is `lastHitBy`. Getting this backwards credits the victim on the broadcast.

`ok: true` with `path: null` is a real case: Source Record accepted the save but never sent its `replay_buffer_saved` vendor event within the timeout. The clip is almost certainly on disk; only the path is unknown, so it isn't in the clip library and never plays back.

### `player_stats`

The side panel's player cards, head-to-head and Just Finished, from start.gg and luckystats.gg (`lib/stats/`). Emitted on every change and on connect; always the whole snapshot. Same object as `GET /api/player-stats`.

```js
{
  enabled: true,                   // false = no start.gg token: no players / h2h. completedSets
                                   // still comes through — it is the event service's own reads
  event: { id: "1700988", slug: "tournament/…/event/…", name: "Melee Singles", singles: true },  // or null
  players: {                       // keyed by start.gg PLAYER id (string) — never by column
    "1097": {
      playerId: "1097", name: "ZODD-01",
      state: "done",               // "loading" | "done" | "error" (+ error)
      history: [ { tournament, event, placement, entrants, startAt, online } ],  // singles, final, newest first
      run:     [ { id, opponent, round, myScore, oppScore, won, completedAt } ], // this event, newest first
    },
  },
  h2h: {                           // null unless two singles players with start.gg ids are loaded
    players: ["1097", "1069"],     // which pair this is FOR — check it (see below)
    state: "done",                 // "loading" | "done" | "error" (+ error)
    wins: { "1097": 22, "1069": 8 },   // the whole record
    total: 30,
    recent: [                      // newest seven only
      { id, tournament, event, round, online, completedAt,
        winner: "1097",            // player id
        scores: { "1097": 3, "1069": 1 } },  // null/null for a set reported as a bare winner
    ],
    rivalry: {                     // from the same sets as wins (normalize.rivalry), so it can't disagree
      streak: { player: "1097", n: 4 } | null,   // the run still going: the newest sets' winner
      longest: { "1097": 9, "1069": 3 },         // each one's longest run
      events: 27,                  // events they've met at (distinct entrant ids)
      firstAt, lastAt,             // seconds; the oldest and newest set
    },
  },
  lucky: {                         // luckystats.gg; null with no LUCKYSTATS_KEY, or no singles pair
    players: ["1097", "1069"],     // which pair this is FOR — check it, as for h2h
    state: "done",                 // "loading" | "done" | "error" (+ error) | "none" (no start.gg user ids)
    ratings: {                     // keyed by start.gg PLAYER id; a player luckystats doesn't know is absent
      "1097": { rank: 167,                          // Lucky Rank; null when unranked
                className: "Regional Threat", classKey: "regional-threat",   // null when unranked
                badge: "/assets/luckystats/class-regional-threat.svg" | null,   // the app's copy; null if it couldn't be saved
                region: "MD/VA Melee",               // their public Region, else their calculated primaryRegion — never a crew
                regionIcon: "/assets/luckystats/region-306be3064a1e1bdd.jpg" | null,  // the Region's artwork (app's copy)
                regionRank: 2 | null,                // their place in the shown Region's crew ranking (regions[].ranking.rank); null for a calculated region
                elo: 2514 | null,                    // luckystats' Elo (its Glicko μ), rounded
                plus: { neu: 125, opk: 140, def: 152, ovr: 265, games: 84 } | null },
                  // advancedStats (luckystats.gg/opk), 100 = the average player, rounded: NEU+ share of
                  // openings won, OPK+ kills per opening, DEF+ openings an opponent needs per stock, OVR+
                  // stocks taken per stock lost. null under 60 analysed games (luckystats hides them too)
    },
    matchup: {                     // null unless both players were found
      winProbability: { "1097": 0.958, "1069": 0.042 },   // glickoOnly — never blended
    } | null,
  },
  completedSets: {
    state: "done",                 // "none" (no event loaded) | "done" | "error"
    sets: [ { id, round, names: ["ZODD-01", "Redd"], scores: [3, 1], winner: 0, completedAt } ],
  },
  updatedAt: 1789701909000,
}
```

Consumer rules — each is a way to put a healthy-looking wrong number on stream:

- **Orient by id, every render.** Match `players` / `h2h.players` against the start.gg ids the scoreboard shows in each column *now* (`scoreboard.sides[i].players[0].playerId`). Never cache a left/right orientation: Switch Sides moves the players, not the snapshot.
- **An `h2h` for any other pair is not this pair's.** The stats answer seconds after a set loads, so a snapshot for the *previous* pair is routinely current while the new names are already up. Show nothing until `h2h.players` contains both column ids.
- **There is no second source.** A pair still `loading` shows nothing.
- **`scores` can be null** for a winner-only report. Derive W/L from `winner`.
- **`completedSets`** is the loaded event's finished sets, newest first (12), from the event service's timed reads — not a query of its own.
- **A `lucky.matchup` for any other pair is not this pair's** — the same rule as `h2h`: show the projection only when `lucky.players` contains both column ids. `ratings` are per player, so a player carried over from the last set keeps theirs.
- **Credit luckystats.** Any card drawing from `lucky` says "Powered by LuckyStats.gg" (with the clover); that was the condition of the endpoint.
- **Any `ratings` field can be null** (unranked, no class, no region, an image that couldn't be saved): show nothing for it and leave no room for it.
- **Images are the app's.** `badge` and `regionIcon` are paths the app serves; luckystats' own urls never reach a source (venue Wi-Fi).
- **Never show a rating's name.** `plus` is told in plain words ("52% harder to kill than the average player"), and only above average.
- **Where both sources answer, show start.gg's** — the head-to-head is start.gg's (luckystats' undercounts); `lucky` carries only what start.gg has no answer for.

#### Where it comes from

`lib/stats/` builds it, driven by the store: a new pair is acted on at once (a set load is one command, so no half-loaded pair).

- **The order:** one request for both cards (the start.gg user id rides on it, `player { user { id } }`, for luckystats), then both histories and the seven recent pills; luckystats' own request per pair goes alongside the histories rather than after them. Either part failing reloads the pair after 60s.
- **The histories** (`set-history.js`, `stats-cache/player-<id>.json`) are newest first, so a **top-up** stops at the first page it already holds unchanged (normally one request); a copy older than 30 days is fully re-crawled (start.gg edits old sets). A refused page is re-read at half size (60 → 30 → 15). Syncs per player are deduped.
- **The head-to-head rules** (`normalize.js`) were each checked against a hand-verified record: NAV 69–25, Yung John 29–3, Redd 22–8. Luckystats' own head-to-head for the first is 60–23, which is why start.gg's is shown.
- **`completedSets`** (Just Finished) comes from the event service's reads: no request, no token needed. While idle, the players in a **singles** event's next playable sets are pre-fetched; a doubles event's never are.
- **Which region and place show** (a public Region, never a crew) is `normalize.luckyFromResponse`'s comment.
- **Costs, measured:** a pair with neither history saved is ~57 requests / ~70s for two long-time regulars; after that, 2 requests / ~1.5s. Plus one luckystats request (~0.7s) per pair.

### `control_status`

The dock's status snapshot. Identical shape to `GET /api/status`. Rebuilt every 2 seconds, **sent only when it changed, and every 5 seconds regardless** — the heartbeat the dock uses to tell a quiet app from a stalled one (no status for 12s dims its health lights). The scoreboard itself reaches the dock as state, not through here.

```js
{
  startgg: { ok: true, state: "ok", error: null },  // the event service's last read
  slippi: true,                    // SLP_FOLDER readable
  slippiDetail: { connected: true, detail: "C:/…/Spectate/quinn" },
  portMapping: {
    method: "character",           // "character" | "positional" | "manual"
    ports: [ { port: 0, side: 1, slot: 0, name: "PlayerTag" }, … ],
    earlier: [],                   // the games (indexes) scored the other way before the ports were put right, until /api/earlier-games answers
  },
  currentSet: {
    setId: "12345678",             // or null for a manual set
    canReport: true,
    reason: "",                    // why reporting is blocked, when canReport is false
    canStart: false,               // start.gg still has this set as not-started/called
    startReason: "",               // why not, when it isn't
  },
  tournament: { name: "Hundred Acres #51", eventName: "Melee Singles (Flex Bo5)" },  // "" when none
  startggEnabled: true,            // a token is configured
  clipper: {
    settings: { /* full clipper settings — see clipper-settings.js */ },
    obs: { enabled, connected, url, bufferActive, feedProblem, lastError },   // bufferActive: the clip feed's (Source Record's);
                                                                              // feedProblem: what's wrong with it, or null
    recentClips: [ /* newest first, max 10, same shape as slippi_clip_saved */ ],
    clipsThisGame: 0,
  },
  obsHealth: {                     // lib/obs-health.js over obs.health(), every tick
    monitor: true,                 // Watch OBS (clipper settings' obsMonitor)
    connected: true,
    error: null,                   // why OBS can't be reached
    lights: { obs: "up", live: "up", rec: "off", audio: "warn" },  // up | warn | down | idle (grey) | off (hidden)
    issues: [                      // errors first
      { id: "source:Side panel", light: "obs", level: "warn",     // error | warn | note (OBS health only)
        text: "The overlay \"Side panel\" didn't load",
        fix: { label: "Refresh", action: "refresh-source", input: "Side panel" } },  // fix: optional
      // action: "refresh-source" | "restart-input" | "restart-player" (input: the Wii's id) | "show-source" (with `scene`) | "bair-channel" (input: the channel) | "bair-on"
      //   | "open-block" (input: a block's id in public/dock/blocks.js: the dock goes to it)
    ],
    stream: { active: true, kbps: 6000, dropPct: 0.3 },
    record: { active: false, paused: false },
    fps: { now: 60, target: 60 },
    expectRecording: false,
    gameAudio: "Elgato Game Capture",  // the input judged as the game's sound, or null
    gameAudioAuto: true,           // guessed by name (no pick)
    gameAudioGuess: "Elgato Game Capture",  // the guess, picked or not
    inputs: [ { name, db, muted, silenced, inMix, game } ],  // db in 3 dB steps; silenced = volume 0
    sources: 2,                    // OBS browser sources showing this app's overlays
  },
  ts: 1753800000000,
}
```

**`issues[].id` is stable while the problem lasts** (the dock's ✕ hides one until it clears). The texts are fixed apart from a drop or lag figure, so the status isn't re-sent for nothing; the level bars do change it most ticks.

**`clipper.settings.obsPassword` is included in this payload.** It goes to same-origin dock clients, which is the design, but it does mean the OBS WebSocket password is readable by anything that can reach `/api/status` — including a phone on the venue LAN. Don't widen that exposure further — no proxying it outward.

---

## HTTP routes

All under `http://localhost:5001`. Responses are `{ ok, error?, … }` — the same convention as `lib/startgg-client.js` — except `/api/status`, `/api/state` and `/api/player-stats`, which return their object directly. The routes live in `lib/server/api/` by what they act on (`status`, `scoreboard`, `setups`, `hands-off`, `crew`, `event`, `players`, `casters`, `clipper`, `replays`, `set-stats`, `setup`, `dock-layout`, `bair-soon`, `settings`, `wii-network`, `wii-link`), and there is **no CORS**: the dock and every overlay are served from the app's own origin.

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/dock` | The operator's dock (`public/dock/`). `/` and `/control` redirect here |
| `GET` | `/api/identity` | `{ app: "slippi-bridge", pid }` — how a starting app recognises a stale copy of itself before killing it (see Port reclaim in [CLAUDE.md](../CLAUDE.md)) |
| `GET` | `/api/status` | The `control_status` object above |
| `GET` | `/api/setups` | The `setups` payload above. **A press on a set says whose it is** (`lib/server/which-setup.js`): `X-Tab: <id>` is the tab it was drawn for, refused (409) when another is open now; `X-Wii: <id>` answers that Wii's own question whichever tab is open; neither means the open tab. Reads answer for the open tab |
| `POST` | `/api/setups/open` | `{ id }`: open that Wii's tab. Never changes what's on stream |
| `POST` | `/api/setups/on-air` | `{ id, beside?, camera?, sure? }`: show viewers that Wii, in OBS and the overlays, and open its tab (`lib/setups/on-air.js`); with `beside` (ids), it's the big one and those are small beside it, in OBS's `Multi` scene; `camera: false` shows one without the player camera (ignored for Main and with `beside`). `{ ok: false, confirm: true, error }` when its mirror is closed, until `sure`. A refusal by OBS changes nothing, except of the scene cut alone: that's a `warning`, and the same request again makes the cut. `warning` says what else didn't follow. Presses run one at a time |
| `POST` | `/api/setups/auto` | `{ playerCam?, overlay? }` (booleans): the scene switcher's two switches (`lib/setups/scene-switcher.js`), saved in `data/scene-switcher.json`. A 409 with Bair on. An `/api/setups/on-air` that goes through turns `overlay` off |
| `POST` | `/api/setups/add` | `{ folder, name?, station? }`: another Wii, by the folder its games go to. The dock does it through `/api/wii-link/use`; `name` and `station` have no field there. Refused when another has that folder, nickname, name or station, with Bair on, or with four already. `{ ok, id }` |
| `POST` | `/api/setups/update` | `{ id, name?, folder?, station?: number \| null, tracking?, player?, sure? }`. `player: true` has our own player draw its games, `false` the Launcher's mirror; both ask (`confirm`) when viewers would see a black picture. `tracking: false` makes it a **friendlies setup** (Main too, on stream or not): its games aren't read, its scoreboard is cleared, and `scoreboard.friendlies` is `true` (the key is absent otherwise) while nobody types a name or score on it. `{ ok: false, confirm: true, error }` when a set not reported yet would come off, until `sure`; one already won is still reported by hands-off. Refused with Bair on |
| `POST` | `/api/setups/player/restart` | `{ id }`: that Wii's own player ended, and another started. A 409 when it isn't using one |
| `POST` | `/api/setups/remove` | `{ id, sure? }`. `{ ok: false, confirm: true, error }` when an unreported set is on its scoreboard, until `sure`. Never Main, nor the one on stream. Its replays stay |
| `GET` | `/api/state` | The overlays' state — the same object `state:full` sends |
| `GET` | `/api/player-stats` | The `player_stats` snapshot above — for checking what the side panel is being fed |
| `GET` | `/api/event` | The loaded event, its phase groups and the last read's status |
| `GET` | `/api/sets[?finished=1][&refresh=1]` | The set picker, playable sets first: `{ ok, data: [{ setId, status, roundName, identifier, names, seeds, scores, preview, streamId, … }], status }` (`streamId`: the start.gg stream it's on — the dock leads with ours). Answered from the last read; `refresh=1` re-reads start.gg first (the dock's Refresh) |
| `POST` | `/api/load-set` | `{ setId }` → re-read that set from start.gg, fill pronouns and mains from the player DB, put it on the scoreboard. The outgoing set's mains are learned first. Then (not awaited) the set goes on our start.gg stream while `markOnStream` is on — a preview set once the bracket starts (`bracket_ops.lastMark`) |
| `GET` | `/api/bracket-ops` | The `bracket_ops` snapshot above |
| `POST` | `/api/bracket-ops/action` | `{ action, setId }` on any set of the loaded event: `call` (markSetCalled), `start` (markSetInProgress — **on a preview set it starts the whole bracket**), `stream` (assignStream to ours), `report` (`scores: { [entrantId]: 0–9 }`, the winner higher; the games go loser's first, ending on the winner's — or `dq: entrantId`), `reset` (resetSet, refused by start.gg if a later set depends on it). Refused: no token, a set not in the event, `report` on the set on the scoreboard, a tie. `call`/`stream` on a preview set while start.gg rebuilds the bracket are queued (`queued: true`) |
| `POST` | `/api/bracket-ops/settings` | `{ markOnStream?, streamName? }` → `data/bracket-ops.json`. `streamName` "" = the tournament's only stream |
| `POST` | `/api/bracket` | `{ kind: "singles" \| "doubles" }` → load this week's event of that kind |
| `POST` | `/api/bracket-url` | `{ url }` → load the event a pasted start.gg URL names. Same reply as `/api/bracket` |
| `GET` | `/api/tournaments` | Your tournaments: `{ ok, via: "token" \| "luckystats", picked, shortLink, tournaments: [{ slug, name, startAt, endAt, online, city, upcoming }] }`, upcoming soonest first, then the last 30 days. `slug` is bare (no `tournament/`). Without a token or a LuckyStats login: `{ ok: false, signIn: true, error }` |
| `GET` | `/api/tournaments/:slug/events` | `{ ok, name, slug, events: [{ id, name, slug, numEntrants, startAt, kind }] }`: `kind` is the button (`singles` / `doubles`) whose keywords pick that event alone, else null |
| `POST` | `/api/tournament` | `{ slug, eventSlug? }` → Singles / Doubles look in that tournament from now on, and its event loads; `{ slug: null }` → back to the short link. Same reply as `/api/bracket`, plus `choose: true` and `events` when no event could be picked |
| `GET` | `/api/settings` | Accounts and folders (`lib/server/api/settings.js`): `SLP_FOLDER`, `REPLAY_ARCHIVE_FOLDER`, `BAIR_VIDEO_FOLDER` and the three keys, each secret only as `{ set, source, last4 }`, and the LuckyStats login |
| `POST` | `/api/settings` | `{ values: { KEY: "value" \| null } }` → saved into `data/settings.json` and applied live; `null` goes back to `config.local.js`'s. `{ ok, changed, … }` with the card's view; 400 for a bad value, 409 for a new upload key while a set uploads with the current one |
| `GET` | `/api/settings/launcher` | The Slippi Launcher's replay folders on this PC, the likeliest first (to offer as `SLP_FOLDER`): `{ ok, folders: [{ path, label, newestMs }] }` |
| `POST` | `/api/replays/pause` | `{ paused: boolean }`. Sets keep queuing; nothing is sent while paused. The dock has no key for it |
| `GET` | `/api/dock-layout[?history=1]` | `{ ok, layouts, history? }`: the `dock-layout` payload, and with `history=1` each series' last 20 replaced layouts, newest first: `[{ rev, at, keys, pages }]` |
| `POST` | `/api/dock-layout` | `{ series, rev, keys, pages }`: save one series' whole layout, edited from `rev`. `{ ok, layouts }`, and every dock gets `dock-layout`. **409** when another device saved since, carrying the current `layouts` (send again with the new `rev` to save over it; the one replaced stays in the history); 400 for a layout `layoutError()` refuses; 500 while the file can't be read or written. A block id the app doesn't know is kept |
| `POST` | `/api/luckystats/login` | Start the LuckyStats browser login (`lib/luckystats-account.js`): opens luckystats.gg in this PC's browser and waits on 127.0.0.1 for the answer. `{ ok, url }`; 409 while a set uploads with the current key. Progress is the `settings` event's `account.login` |
| `POST` | `/api/luckystats/login/cancel` | Stop waiting for the login |
| `POST` | `/api/luckystats/logout` | Forget the login's key. 409 while a set uploads with it |
| `POST` | `/api/luckystats/startgg` | Ask LuckyStats again whether start.gg is linked to the login: `{ ok, startgg: { connected, handle, checkedAt, error? } }` |
| `POST` | `/api/bracket-view` | `{ view?, phaseGroupId? }` — what every bracket source not pinned with `?view=` shows: `winners`, `losers`, `top8`, `top16`, `full` or `upnext`. `phaseGroupId: null` goes back to following the set on air. 400 for an unknown view or a group not in the loaded event |
| `POST` | `/api/bracket-camera` | What the bracket overlay is pointed at (`bracketShot`): `{ action: "auto" }` (tour from the action page), `"next"` / `"prev"` / `"live"` (hold a page), `{ action: "page", page }`, and the Board: `{ action: "pan", dir: "up"\|"down"\|"left"\|"right" }`, `{ action: "zoom", dir: "in"\|"out" }`, `{ action: "overview" }` (again: back to a readable zoom at the action), `{ action: "goto", cx, cy }` (board pixels — the dock's minimap). The first Board press frames the page that was up rather than moving. `{ ok, shot }`; 400 for a bad action, page or direction, 409 with no bracket or for the Board in Up Next |
| `GET` | `/api/set-stats` | The stats popup's layouts, styles and modes (`lib/set-stats/catalog.js`), its `config` and `shot`, `packs` — the installed portrait packs, `[{ id, name, credits, cut? }]` (`cut`: a bust pack, which Random poses never draws) — and `stagePacks`, the installed stage picture sets (`[{ id, name, credits }]`; the first one draws) |
| `POST` | `/api/set-stats/config` | Any of `{ layout, style, pack, auto, delaySec, holdSec, mode, combos, pools }` → `statsConfig` (`combos` replaced whole; `pools` per phase given). Applies live, the popup up or not. `{ ok, config }`; 400 for an unknown id or a value out of range |
| `POST` | `/api/set-stats/show` | `{ action: "show" \| "hide" \| "toggle" }` (the dock's Show / Hide, the Scoreboard's Stats key; the hotkey is `toggle`). Hide also cancels an automatic show that's counting down. `{ ok, shot }`; 409 with `setStats.reason` when there is nothing to show (show, or toggle while down); 400 for an unknown action |
| `POST` | `/api/set-stats/refresh` | Read every game's replay again |
| `POST` | `/api/set-rules` | Any of `{ singles, doubles, autoReport }`; each kind any of `{ topN, defaultLabel, topLabel }`: `defaultLabel` until the set's loser is guaranteed top `topN` (one of 0 = never, 2 = grand finals, 3, 4, 6, 8, 12, 16), `topLabel` from there; each `Flex`, `Bo3` or `Bo5`. `autoReport` a boolean. Saved (`setRules`), merged per kind; the Scoreboard's override still wins. `{ ok, rules }`; 400 for anything else |
| `POST` | `/api/auto-report/cancel` | Call the auto-report's countdown off. `{ ok: false }` when nothing is counting down |
| `POST` | `/api/auto-report/now` | Report now, without waiting out the countdown. The `/api/report` answer |
| `POST` | `/api/hands-off` | `{ on }`: hands-off sets on or off. Refused with the reason when `hands_off.blocked` |
| `POST` | `/api/hands-off/tournament` | `{ started }`: Start tournament, for every Wii at once, or taking it back. Until it's started hands-off scores and names nothing but a set loaded by hand. Kept with the tournament's slug in `data/setups.json`, so another tournament hasn't been started. `{ ok: false }` with no event loaded |
| `POST` | `/api/hands-off/name` | `{ setId, id?, left? }`: which set the scoreboard's nameless games are, or a waiting one's (`id`). `{ ok: false, need: "left", ask: { port, character, players } }` when the characters don't say who was who (`character` is `"Fox + Marth"` for a team, `port` its lower one): send it again with `left`, the entrant on the left |
| `POST` | `/api/hands-off/friendlies` | `{ id? }`: not a set. The scoreboard's nameless games, or a waiting one's, are dropped, and so are the next ones from the same two |
| `POST` | `/api/hands-off/its-a-set` | Those friendlies are a set after all: the games it skipped are scored |
| `POST` | `/api/hands-off/still` | `{ yes }`: two others started before the set was won. Yes keeps the games since; no sends the set to the waiting list, unreported |
| `POST` | `/api/hands-off/wrong-set` | `{ setId }`: before it's reported, the name comes off and the games stay. A score already sent to start.gg comes off by itself (`lib/server/live-score.js`). After, the set is reset on start.gg, its upload canceled and what was learned put back; refused once a later set was played on that result |
| `POST` | `/api/start-set` | Mark the loaded set in progress on start.gg (`markSetInProgress`). No body |
| `POST` | `/api/report` | `{ setId? }`: refused when that isn't the set on this scoreboard any more. Report the loaded set to start.gg: winner plus every game's winner. By hand (Auto-report sends the same report through `/api/auto-report/now` or its countdown; a press here calls that countdown off). A success also learns the players' mains, keeps the set in the stream-set history and queues its LuckyStats upload, and reloads the stats and the bracket |
| `GET` | `/api/replays` | The `replays_state` picture above |
| `GET` | `/api/replays/files[?setId=]` | The newest `.slp` files of the Wii that kept set was played on (Main's without one; every Wii's, each with `wii` and `on`, while it has no file to tell by): `{ files: [{ name, mtimeMs, size, usedBy, wii?, on? }] }` — `usedBy` names the kept set and game a file already belongs to |
| `POST` | `/api/replays/upload` | `{ setId }` → queue the set's upload. Same contents as its last upload: the same upload (same idempotency key); changed contents: a new revision |
| `POST` | `/api/replays/cancel` | `{ setId }` → `DELETE /uploads/:id` on LuckyStats (before the tournament is finished); a later Upload starts afresh |
| `POST` | `/api/replays/refresh` | `{ setId }` → read the upload's import and analytics state from LuckyStats |
| `POST` | `/api/replays/game` | `{ setId, index, op }` — correct one game of a set that's **off the scoreboard** (409-style `ok: false` while it's on): `winner`, `ports` (the sides swap ports and characters; the winner stays), `remove`, `zelda-sheik` (`side`, `slot`), `attach` (`file`: a name in SLP_FOLDER, read and placed on the sides the set's other games had its ports). Marks the set `edited`, so a later capture can't undo it |
| `POST` | `/api/replays/forget` | `{ setId }` → drop a kept set (its files stay). Not the set on the scoreboard, not mid-upload |
| `POST` | `/api/replays/collection` | `{ action: "status" \| "complete" \| "reopen" }` on the tournament collection the latest upload went to. `complete`/`reopen` read a fresh `collectionVersion` first; `uploads_in_progress` comes back as a readable refusal |
| `POST` | `/api/replays/connection` | Re-check the upload key (`GET /connection`) |
| `POST` | `/api/swap` | The ports are the wrong way round: flip which side each port plays for. The scoreboard doesn't move. Same as the swap-ports hotkey |
| `POST` | `/api/earlier-games` | `{ move: boolean }` — the answer to `portMapping.earlier`: give those games to the other player, or leave them. `{ ok, undo }` |
| `POST` | `/api/undo` | `{ id }` — the `undo` a load, a clear, a crew battle's start or end, an unlinking name or `/api/earlier-games` answered with (`null` when it changed nothing): the set goes back as it was, but for what Slippi has said about the characters, and what was set by hand (best-of, round, [L], a pronoun), since. Only the last one is kept, and it's refused once anything else has happened on the scoreboard. `{ ok, replaced, setId }` or `{ ok: false, error }`. A set brought back goes on our start.gg stream again; the one it replaced isn't taken off there |
| `POST` | `/api/swap-sides` | The two sides trade columns — names, scores, entrant ids and the game list together. Same as the switch-sides hotkey |
| `POST` | `/api/reresolve` | Throw the port map away and re-derive it from the players' mains. No body. Needs a live game |
| `GET` | `/api/characters` | The picker's 26 characters in Melee's select-screen order: `[{ id, codename, name, skins }]`, `skins` counted from the icons on disk |
| `POST` | `/api/score` | `{ side, delta: 1 \| -1 }` adds or removes one game; `{ side, score }` (0–9) sets it. The score is the game list, so ± is a game, not a number. **In a crew battle** ± is one stock for that column's player in; `score`, or ± with nobody in, is a 409 |
| `POST` | `/api/player` | `{ side, index, tag?, prefix?, pronoun?, keepLink? }` — the names shown. **A changed tag or prefix unlinks the scoreboard from its start.gg set** (`store.detachSet()`: set id, entrants, seeds and team name go; names, score and round stay; nothing to report) and a changed tag clears that slot's `playerId`. Capitalisation alone is a correction and changes neither, and nor does anything with `keepLink: true` (the operator says it's the same player). Replies `{ ok, detached, undo }`. 409 during a crew battle (as are `/api/doubles` and `/api/players/assign`): its names are the roster's |
| `POST` | `/api/character` | `{ side, index, codename, skin }`, or `codename: null` for none. Also becomes the player's `main` for the set, which the port map matches the next game's Slippi characters against |
| `POST` | `/api/set-text` | `{ round?, bestOf?, losers?: [bool\|null, bool\|null] }` — overrides; `null` goes back to derived. `bestOf: "None"` makes `bestOfLabel` `""`: the scoreboard hides its best-of pill. Send **both** `losers` entries: JSON turns a missing one into `null`, which clears that side's override |
| `POST` | `/api/clear-set` | An empty scoreboard, for a set that isn't on start.gg. Always singles. The outgoing set's mains are learned first (as on any load) |
| `POST` | `/api/clear-score` | Back to 0–0 on the loaded set: the game list is emptied, names and entrants stay. Same as the clear-score hotkey. 409 during a crew battle (the hotkey does nothing) |
| `POST` | `/api/doubles` | `{ on: boolean }` — singles or doubles by hand. On gives each side a second player; off **drops** the second player (the dock asks first when one has a name). A doubles game with no start.gg set loaded turns it on by itself |
| `POST` | `/api/side-color` | `{ side, color: "red" \| "blue" \| "green" \| null }` — a doubles side's team colour (Melee's three, stored as the hex Slippi's would be). The next doubles game start sets it again from Slippi's teams |
| `POST` | `/api/crew/start` | `{ stocksEach?: 1–9 (4), teams: [{ name, members: [member…] } ×2] }`, `teams[0]` the left column, 1–10 members each. A member is `{ tag, prefix?, pronoun?, ref? }`: the DB record is the one at `ref` while its tag matches, else a lookup by tag; a blank prefix or pronoun and the main come from it. Replaces the set on the scoreboard (the dock asks first over one with games) |
| `POST` | `/api/crew/end` | Takes the crew battle off; the scoreboard is left blank. 409 with none on |
| `POST` | `/api/crew/pick` | `{ side, id }` sends that member in, `id: null` nobody. 409 for a member who is out. Mid-game the column keeps Slippi's character |
| `POST` | `/api/crew/stock` | `{ side, id, delta: 1 \| -1 }` — one stock for any member, 0 to `stocksEach`. 0 takes them out (and off `active`); above 0 brings them back |
| `POST` | `/api/crew/roster` | `{ side, name, members: [{ id?, …member }] }` — the crew's name and its members in their new order. With an `id` it's that member (stocks kept); without, a new one on full stocks; left out, taken off — **409 for anyone who has played, lost a stock or is in** |
| `GET` | `/api/crews` | The saved crews, A–Z: `{ crews: [{ name, members: [{ tag, prefix, pronoun }] }] }` (`app/data/crews.json`) |
| `POST` | `/api/crews/save` | `{ name, members }` — replaces a saved crew of the same name, in any case. Only the typed fields are kept; mains are looked up at start. `{ ok, replaced, crews }` |
| `POST` | `/api/crews/delete` | `{ name }` → `{ ok, removed, crews }` |
| `GET` / `POST` | `/api/casters` | `{ casters: [{ tag, prefix, pronoun, twitter }] }`, up to 4. An empty tag hides that caster's card |
| `GET` | `/api/players[?q=]` | The player DB: tags starting with `q`, then containing it; no `q` = the scoreboard's players. Each `{ ref, tag, prefix, pronoun, twitter, startggPlayerId, main, characters, onAir }`; `main` is what their sets open on (pinned, else most played, else the first listed) as `{ codename, name, skin }`, and `characters` every one they're known on, `main` first, each with `sets` (0 = only listed) and `pinned` |
| `POST` | `/api/players/update` | `{ ref, tag, prefix?, pronoun?, twitter? }`. **`tag` must match the record at `ref`** (409 otherwise — a stale search can't edit someone else). A player on the scoreboard shows a prefix/pronoun change at once |
| `POST` | `/api/players/fill` | Fill in characters (`lib/players/fill-mains.js`): LuckyStats' main for everyone on the list with none, and the loaded event's entrants added first. Answers at once; `players-fill` says how it goes. 409 while it runs, or with no `LUCKYSTATS_KEY` |
| `POST` | `/api/players/character` | `{ ref, tag, op, codename, skin }`: `pin` (their sets open on it whatever they play; TSH's `mains.ssbm`, first entry), `unpin`, `add` (they play it too) or `remove` (its count goes as well). `{ playerId, … }` for an entrant of the loaded event (the roster) instead of `ref, tag` — upserted into the DB if new, 404 if not an entrant. Doesn't change the set on air |
| `GET` | `/api/players/event` | The Event roster: every entrant of the loaded event, by seed. `{ event, players }` — `event` is the event's name (`null` with none loaded), each player as `/api/players/suggest`'s plus `characters`; `ref` is `null` for an entrant not in the DB. An entrant with no start.gg id is matched by tag and carries the record's tag, so `{ ref, tag }` finds it |
| `GET` | `/api/players/suggest[?q=][&scope=list]` | The name fields' autocomplete. **While an event is loaded, only its entrants** (from the bracket graphs — everyone in a set read so far), filled in from the DB; with none, or `scope=list` (the casters), the DB (`playerDb.search`). `{ scope: "event"\|"list", total, players }`, each as `/api/players` plus `team` (doubles) and `seed`; `ref` is `null` for an entrant not in the DB. No `q` (the field was just clicked): every entrant by seed, or the DB A–Z capped at 150 — `total` is the uncapped count |
| `POST` | `/api/players/assign` | Puts a suggested player in one slot, like a set load: tag, prefix, pronoun, `playerId` and the preferred main. `{ side, index, playerId }` for an entrant of the loaded event (upserted into the DB), `{ side, index, ref, tag }` for a DB record (409 rules as `update`). `playerId` is overwritten — `null` for a record with no start.gg id — so the side panel can't show the previous player's stats under the new name. A different player in the slot unlinks the start.gg set, as `/api/player` does; `{ ok, tag, detached }`. The main also becomes the shown character **unless a game is running**; a player with no main leaves the character alone |
| `GET` | `/api/players/values` | `{ prefixes, pronouns }`: each distinct value in the DB, most used first — the prefix and pronoun suggestions |
| `GET` | `/api/setup` | What the dock's Settings → This PC and Series and theme draw: `{ overlays: [{ name, path, size, note? }], base, lan: [{ url, name, tailscale }], hotkeys: { mode, bindings, errors }, players: { file, count }, slippiFolder, startgg: { token, shortLink }, theme, themes }` — `theme` is the pack `overlays/theme.css` imports (null if unreadable), `themes` every folder under `overlays/themes/` with a `theme.css` |
| `GET` | `/api/art-packs` | The stats popup's art packs: `{ folder, source, packs: [{ id, kind: "portraits" or "stages", name, description, credits, size, latest, installed: { version, at } or null, current }], manifestError, job }`. Reads the release's pack list from GitHub (cached 10 min, 8s timeout — offline, `latest` and `size` are null and `manifestError` says why). `job` is the download running or last run: `{ running, ids, done, failed: [{ id, error }], pack, step: "downloading" or "unpacking", received, total }` |
| `POST` | `/api/art-packs/download` | Downloads every pack that's missing or behind the release, in the background; answers at once with the same shape (plus `upToDate: true` when there was nothing to do). A press while one runs returns that job. 502 when GitHub's pack list can't be read |
| `POST` | `/api/theme` | `{ pack }` — rewrites the `@import` line in `overlays/theme.css` (atomic; the header comment is kept) and sends `theme`, and switches the series to Hundred Acres. **`pack: "bair"`** is the Bair Necessities series instead: `theme.css` is left alone and no `theme` goes out. 400 for a pack not in `themes` or a `theme.css` with no `@import` line to repoint. `{ ok, pack, series, changed, warning? }` (`warning`: the series couldn't be saved, but is on for this session). The file is git-tracked, so a non-default pack shows as a local change |
| `GET` | `/api/clipper` | `{ settings, obs, recentClips, clipsThisGame }` |
| `POST` | `/api/clipper/settings` | Validate, clamp, persist to `clipper-settings.json`, apply live. Partial: only the keys sent change. Also OBS's: `obsUrl`, `obsPassword`, `obsMonitor`, `obsExpectRecording`, `obsGameAudio` |
| `POST` | `/api/clipper/toggle` | `{ enabled }` — master switch, applied immediately |
| `POST` | `/api/clipper/save` | Save a clip of the clip feed's buffer (15s) now (the dock's Save clip); also proves the OBS chain |
| `POST` | `/api/clips/step` | `{ by: 1 \| -1 }` — the next or previous clip in the list playing, looping. `{ ok, …snapshot }` or `{ ok: false, error }` (no media source, no clips, or off air with the last 20 switched off) |
| `POST` | `/api/clips/speed` | `{ speed: "slower" \| "faster" \| "normal" \| 25 \| 50 \| 75 \| 100 \| 150 \| 200 }` — the clip playing's speed: the clip at the new speed loads in the other source, is sent to the keyframe before where this one is, and is cut to. Answers once the cut is done (~0.3s). `{ ok, …snapshot, already? }` or `{ ok: false, error }` |
| `POST` | `/api/clips/clear` | `{ list?: "queue" \| "recent" }` — empty the queue (the bank, the default) or the last 20. `{ ok, cleared, …snapshot }` |
| `POST` | `/api/clips/clear/undo` | `{ list?: "queue" \| "recent" }` — put back what the last clear of that list took, once; clips saved since stay after it. `{ ok, …snapshot }` or `{ ok: false, error }` (nothing to undo) |
| `POST` | `/api/clips/loop` | `{ on: true \| false }` — whether the last 20 play off air, for the series that's on. `{ ok, …snapshot }` |
| `POST` | `/api/bair/channel` | `{ channel: "gameplay" \| "playerTv" \| "bracket" \| "casters" \| "replay" \| "soon" \| "den" }` — change the Bair channel (the pull back to the wall and the push in; Gameplay ↔ Player TV, a tilt between the two). Answers at once: `{ ok }`, `{ ok, retargeted }` (pressed while the camera pulls back: it goes here instead), `{ ok, already }`, `{ ok, queued }` (pressed while it pushes in: it goes on from there; only the last such press), or `{ ok: false, error }` (not connected, or that channel's own scene missing). The change itself is followed on `bair_channel` |
| `POST` | `/api/bair/auto` | `{ on: true \| false }` — the Channel block's Follow the game switch. `{ ok, on, warning? }` (`warning`: not saved to disk), or `{ ok: false, error }` without a boolean or while Hundred Acres is on. Followed on `bair-auto` |
| `POST` | `/api/bair/tv` | `{ view: "both" \| "left" \| "right" \| "room" }` — the player TV's cameras: both split, one on the whole glass, or the room camera over them. `{ ok, view }`, `{ ok, already }`, or `{ ok: false, error }` for an unknown view. The switch is followed on `bair_tv` |
| `POST` | `/api/bair/casters-tv` | `{ room: true \| false }` — TOSHIBAIR's room camera up or down. `{ ok, room }`, `{ ok, already }`, or `{ ok: false, error }` while Hundred Acres is on. Followed on `bair_casters` |
| `POST` | `/api/bair/soon` | `{ mode?, glass? }` — SHINEY: each one sent changes, and a title's mode puts the title card up. Every route here answers `{ ok, …snapshot, warning? }` (`warning`: not saved to disk) or `{ ok: false, error }`; the video and the room are refused while Hundred Acres is on |
| `POST` | `/api/bair/soon/item` | `{ list, id?, …fields }` — adds a row (no `id`; its id comes back) or replaces one's fields. `list`: `screen` (`heading`, `body`, `image`, `seconds`), `lines` (`text`, `seconds`) or `credits` (`role`, `names`). Over a limit (40 items, 30 lines, 30 credits, 3–300 s, a heading of 80 characters, 6 lines of 120) it's refused, never cut |
| `POST` | `/api/bair/soon/item/skip` | `{ list, id, skip }` — in or out of auto-scroll |
| `POST` | `/api/bair/soon/item/show` | `{ list, id }` — that row now, skipped or not; brings the cards or the credits back for it |
| `POST` | `/api/bair/soon/item/remove` | `{ list, id }` — and its picture's file, once no row uses it. The title card is refused |
| `POST` | `/api/bair/soon/order` | `{ list, ids }` — every row's id, each once (else refused: the list changed) |
| `POST` | `/api/bair/soon/list` | `{ list, auto?, seconds? }` |
| `POST` | `/api/bair/soon/picture` | The picture's bytes as the body (any content type), its file name URI-encoded in `X-File-Name`. PNG, JPEG, GIF or WebP by its bytes, up to 15 MB. `{ ok, picture }`: send it as an item's `image`; one never saved with an item is deleted at the next start. Over the size limit, a **413 with no JSON** (express's own) |
| `GET` | `/api/bair/soon/videos` | The videos in `BAIR_VIDEO_FOLDER`: `{ ok, folder, files }`; `folder: null` when it isn't set, `{ ok: false, error }` when it can't be read |
| `POST` | `/api/bair/soon/video` | `{ file?, loop?, show? }` — the pick (a name from that list, nothing else), Loop, and the video on the glass from its start |
| `GET` | `/api/wii-network` | The Wii network block's view (the setup, this PC's network, the address, the notes). Every `/api/wii-network/*` answer is the same view; 503 when the card isn't running |
| `POST` | `/api/wii-network/mode` | `{ mode: "direct" \| "switch" }`: the stream Wii's setup today, direct cable or through a switch |
| `POST` | `/api/wii-network/adapter` | `{ name }`: the network adapter to plan for |
| `POST` | `/api/wii-network/another` | Another address, when the one suggested won't do |
| `POST` | `/api/wii-network/scan` | Sweep today's network again now |
| `GET` | `/api/wii-link` | The `wii_link` object above |
| `POST` | `/api/wii-link/use` | `{ key \| mac \| id \| folder, on, sure? }`: a Wii used on stream, or not (`manage.js` `use()`). `key`: one it knows; `mac`: one it only heard; `id`: a setup whose Wii isn't there; `folder`: one of the Launcher's, while it has the Wiis. On: connected, a tab (`id` in the answer; `main` when no Wii in use is Main), our own player's picture, with a `warning` when that can't be had. Off: its side setup removed and the Wii let go. A 409 with `{ ok: false, confirm: true, error }` for what would be lost, until `sure` |
| `POST` | `/api/wii-link/enabled` | `{ on, sure? }`: off, every Wii is let go for the Slippi Launcher to have, and every setup is on its mirror; on, the link and our own player are back. Asks (`confirm`) when a picture on stream would go black |
| `POST` | `/api/wii-link/connect` | `{ ip, port? }`: a Wii by its address, for one whose announcements don't reach this PC. Remembered and connected, and not used until its switch is on; refused with the link off |
| `POST` | `/api/wii-link/relay` | `{ on?, lan? }` — the relay (53741 + each Wii's place), and whether it answers other PCs. It has no key in the dock |
| `POST` | `/api/obs/refresh-source` | `{ inputName }` — press that browser source's "Refresh cache of current page" in OBS (an overlay that failed to load never retries) |
| `POST` | `/api/obs/close` | Closes OBS on this PC, the clip buffer stopped first (`lib/obs-close.js`; why: [OBS.md](OBS.md)). Answers once OBS has gone (up to ~20s): `{ ok }`, or `{ ok: false, error }` while streaming, recording or on the virtual camera, with OBS on another PC, or if it stayed open. Never kills it |
| `POST` | `/api/obs/reload-overlays` | Refreshes every overlay of this app in OBS, and with Bair on sets its cameras and asks for its scenes again |
| `POST` | `/api/obs/restart-input` | `{ inputName }` — starts a black or stuck camera or capture again: a camera reopens its device, a game capture hooks the game again |
| `POST` | `/api/obs/show-source` | `{ scene, source }` — switches a source back on in a scene |
| `GET` | `/o/scoreboard`, `/o/scoreboard/players`, `/o/casters[?i=N]` | OBS browser sources. `?animate=false` skips the entrances. `/o/scoreboard/players` draws the stats popup too; `?stats=0` leaves it out |
| `GET` | `/o/side-panel[?panel=<id>]` | The 611×1080 panel beside the cam. `?panel=` holds one panel (for styling); `&look=story\|reel\|box` with `?panel=last-game` holds one Last Game look |
| `GET` | `/o/bracket[?view=…]` | The bracket (and Up Next). Follows the dock's view and shot unless `?view=` pins a view, which then tours its own pages |
| `GET` | `/o/highlights` | The replay-scene frame. `?clip= ?cam= ?camx= ?pad= ?guides=1` |
| `GET` | `/o/set-stats[?layout=][&style=][&pack=][&stages=][&show=1]` | The stats popup as its own 1920×1080 source. Each parameter pins what the dock would pick (`?stages=none` drops the stage pictures); `?show=1` keeps it up |
| `GET` | `/o/multi` | Several Wiis at once: each one's frame, names and score, or its score card. Draws nothing until `multi` has cells |
| `GET` | `/o/bair/gameplay`, `player-tv`, `bracket`, `casters`, `replay`, `soon`, `den` | The Bair Necessities pages, one per TV and the wall ([BAIR.md](BAIR.md)) |
| `GET` | `/assets/icons/chara_2_<codename>_<NN>.png` | The stock character icons |
| `GET` | `/assets/packs/<pack>/<file>.png` | The stats popup's portraits and stage pictures, from the art packs downloaded into `overlays/assets/packs/` |
| `GET` | `/assets/bair-slides/<file>` | SHINEY's uploaded pictures, from `app/data/bair-slides/` (the urls in `bair_soon`'s items) |
| `GET` | `/assets/luckystats/<file>` | luckystats.gg's class badges and Region artwork, saved once into `stats-cache/luckystats/` (the urls in `lucky.ratings`' `badge` and `regionIcon`) |

### The two swaps are not interchangeable

- **`/api/swap`** (swap ports) changes only which Slippi port plays for which side. Nothing moves on the scoreboard. Use it when the scoreboard is right and the live characters (and so the next point) are on the wrong side. The correction sticks for the rest of the set.
- **`/api/swap-sides`** (switch sides) moves the two sides across the scoreboard — to match where the players actually sit. Each side carries its start.gg entrant id and its games, so a report afterwards still names the right winner; there is no swap state to read and nothing to invert. The port map flips with it, so the live characters follow.

### `/api/reresolve` — Re-detect

For a set loaded after its game 1 had started, or ports the operator suspects. Loading a set already re-detects on its own when a game is live; this is the manual press.

```js
// success
{ ok: true,
  mode: "singles",              // or "doubles"
  method: "character",          // how it landed: character | positional
  ports: [ { port: 3, side: 0, slot: 0, name: "AVERY" }, { port: 1, side: 1, slot: 0, name: "BLAKE" } ],
  summary: "P4→L AVERY, P2→R BLAKE" }   // the toast text

// refusal
{ ok: false, error: "No game in progress — the next game start will re-derive on its own" }
```

- It matches each port's character against the players' mains (the pin, then the most played, then listed, then what the set opened on), so it is only as good as the player DB.
- `method: "positional"` means no character matched — a coin flip, and the dock says so.
- `port` is 0-based; `summary` prints it 1-based, the way the players and Slippi count.

### `/api/bracket` — Singles / Doubles

`kind` indexes `config.BRACKETS.events`, so the two shipped values are `singles` and `doubles`. The app resolves the series' short link through start.gg's **web redirect** (the GraphQL API returns `null` for a short slug), reads that tournament's event list, matches by keyword ([lib/event/event-target.js](../app/lib/event/event-target.js)), and loads the event.

- **`ok: true` means the event is loaded** — phase groups, sets and brackets read. `refreshed: true` means it was already the loaded event and was re-read instead.
- **Ambiguity is refused**: a tournament with both "Melee Singles" and "Melee Singles Amateur" errors and names the candidates.
- **`warning`** means the event list couldn't be read and the configured `fallbackSlug` was used — unverified. Surface it.
- **Concurrent calls are refused, not queued** (`"Still switching brackets…"`): the dock can be open in OBS and on a phone at once.
- **Switching doesn't touch the scoreboard.** The set on air, its score and its set id survive, so a pending report still targets the right set. That is why the dock asks for no confirmation.

**`/api/tournament`** (Your tournaments) replaces the short link with a tournament the operator picked: `picked` is saved with the tournament, so Singles and Doubles keep looking there across a restart until `{ slug: null }`. Without `eventSlug` it loads the event of the kind on the buttons now, else singles, else doubles, else the tournament's only event, each by the same keyword rule (ambiguity still refused); with none it loads nothing and answers `choose: true` with the events. `/api/bracket-url` clears `picked`.

**`/api/bracket-url`** (`{ url }`, Tonight's event's URL box) loads any event by a pasted start.gg link, with the same reply and the same rules (concurrent calls refused, the scoreboard untouched). An event URL in any shape `normalizeEventUrl` accepts (`/events/` plural, `/overview`, a query string) loads directly; a tournament URL or short link loads its event only if it has exactly one, and otherwise errors with the event names. It clears the tournament's `kind`, since it isn't this week's Singles or Doubles.

### `/api/start-set` and `currentSet.canStart`

`canStart` is true only while start.gg reports the loaded set as state **1** (created) or **6** (called). It is **not** part of the 2s tick's round-trips: `lib/server/start-set.js` caches the state per set id and fetches it once, in the background, the first time a set id appears. Polling it would spend 30 of start.gg's 80-requests-per-60s on a value that changes twice a set, and the first casualty would be reporting.

- **`canStart: false` is the normal first tick** after a set loads ("Checking start.gg…"). The real answer lands a tick or two later.
- A **preview set id** (`preview_3400584_1_5`) is never startable or reportable from the Scoreboard — start.gg hasn't created the set because the bracket hasn't been started. When the bracket starts, the set on the scoreboard follows its match (same letter, same two entrants) to its real id by itself, games kept (`event-service.js` `_followNewId`, on every setup's scoreboard; `set-relinked`); no reload.
- The route re-checks server-side, so a stale dock can't start a finished set.

### `/api/sets` is cheap; `?refresh=1` is not

The picker is answered from the event service's last read. A timer polls every 15s through the bracket's lane of the background budget — one request asking every phase group only for the sets changed since its newest one, a group read whole when that can't be trusted (and every 5 minutes) — and polls again 4s and 12s after every press from the dock. A report moves its winner and loser into their next sets at once, before any read. The dock hears `sets:changed` whenever the list changes and fetches it then; don't poll it from anywhere else. `refresh=1` re-reads every phase group of the event from start.gg on the operator's (unbudgeted) path — fine for a press, never for a loop. An empty list is **normal** for a finished bracket; `finished=1` adds the done sets.

What a poll reads (`event-service.js` `_pollOnce`), verified 2026-11-19 on live brackets, both endpoints:

- **One request for every group's changes**: each group's sets updated after its newest held change less 60s (`queries.changedSetsQuery`, start.gg's `updatedAfter`: strictly after, on start.gg's clock, never the PC's), and the event itself once a minute. It counts every set a whole read does, and a set a result moved a player into counts as changed.
- **A group is read whole when that can't be the whole story**: never read, preview sets (no update time), rebuilding, just completed, a change it doesn't hold (renumbered), more changes than a page (a bracket that just started: every set changed at once), a finished GF with an empty reset still there (a deletion isn't a change), and every 5 min (the stalest group, one a poll).
- **The operator's Refresh (`refresh=1`) always reads whole.** The same timer keeps retrying a saved event start.gg couldn't be reached for at boot.

---

## Adding to this surface

- **A new event** — emit it from the feature module through `ctx.io`, add it to `RELAY` in `lib/overlay/channel.js` for the namespaces that want it (an event with no entry goes nowhere), and document the payload here. Every consumer may already be connected: send enough to be useful standalone rather than a delta, or make it sticky.
- **New state** — a store command in `lib/scoreboard/store.js`, never a direct write; the channel and persistence follow from its `change` event.
- **A new route** — keep handlers thin; it goes in the matching `lib/server/api/<group>.js`. `tests/dock-static.test.js` fails if the dock calls a route (or a method) that doesn't exist.
- **A new `control_status` field** — add it to `compose()` in `lib/server/control-status.js`. That one function builds both the startup seed and every rebuild, so the two can't drift; `tests/control-status-shape.test.js` pins that their key sets match.
- **Anything reached from `obs.getStatus()` or `obs.health()`** must stay synchronous — it runs every 2 seconds.
