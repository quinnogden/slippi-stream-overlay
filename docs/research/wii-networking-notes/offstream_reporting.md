# Off-stream Wii replay capture and start.gg reporting

Research date: 2026-12-09. Scope: read docs and pages only; no binaries downloaded or run. Search coverage of Reddit, Discord and TO write-ups was thin (Reddit fetch was blocked; Slippi Launcher's GitHub release notes page for mirroring was partly readable; the Medium mirroring beta post returned 403). Treat the "Gaps" entries as the main limits of this survey.

## Q1. Which tools capture per-setup replays and report sets?

### Takeaway
The one open tool found that maps per-game replays to start.gg sets is jmlee337's Replay Reporter for Slippi, which the README frames around USB hotswap on Wii Slippi Nintendont setups. Its README says nothing about stations, console nicknames, context.json, or which start.gg fields it sends. Official Slippi Launcher mirroring is per-connection with a per-connection target folder, and I found no documented multi-console mirror-to-set mapping.

### Cited Findings
- Replay Reporter for Slippi "groups Slippi replays by set instead of by individual game", adds player names, scores and set info, and "reports results to start.gg"; its output is called "Per-Set Replays" for Auto Streaming and Auto VODs — [replay-manager-for-slippi README](https://github.com/jmlee337/replay-manager-for-slippi)
- Its README says "USB hotswap in Slippi Nintendont makes it practical to collect replays per-set", with features "Auto-detect USB drive", "'Safely Remove' USB drive on replay folder deletion", "Mark set started", "Report winner or DQ maually" [sic], "Batch set players", "Can use a manually entered list of names if not using a bracket website", and "Re-time replays according to your PC clock (so you don't have to keep your Wii clocks in sync)" — [README](https://github.com/jmlee337/replay-manager-for-slippi); the raw README was also read and matched these points — [raw README](https://raw.githubusercontent.com/jmlee337/replay-manager-for-slippi/main/README.md)
- The same README does not mention a start.gg token requirement, which fields a report sends, the context.json format, station or console handling, or Challonge; it lists "repo clone, npm install (Node 20 recommended)" as setup — [README](https://raw.githubusercontent.com/jmlee337/replay-manager-for-slippi/main/README.md)
- Repo status from the GitHub page: MIT license, 809 commits on main, 17 open issues, 5 PRs, 23 stars, 12 forks, no releases listed, last-commit date not visible — [repo page](https://github.com/jmlee337/replay-manager-for-slippi)
- Slippi Launcher's mirroring feature: a v2.15.1 entry (released 31 Aug, year not shown on the page) includes "Show filename of replay when mirroring"; v2.15.2 is dated 19 Oct 2026 per the asset timestamps — [Slippi Launcher releases](https://github.com/project-slippi/slippi-launcher/releases). Its release notes do not mention Wii, Nintendont, console nickname or multi-console mapping.
- Older Launcher notes (from search snippets, not fetched) say: "Add option to append console nickname to target folder path (#236)" in 2.1.3, and that connection settings have a target folder selectable by browse dialog (1.4.6). These version numbers (2.1.x) conflict with the 2.15.x numbering on the current releases page, so the snippets are dated or mis-indexed; check the repo's CHANGELOG before relying on either — [search snippet source](https://newreleases.io/project/github/project-slippi/slippi-launcher/release/v2.1.3)
- A Medium "Mirroring Beta for Patrons" post suggests the replay folder or a sub-folder as the connection target — search snippet only; the page returned 403 — [post](https://medium.com/project-slippi/mirroring-beta-for-patrons-33c679dd73bd)
- Melee Ghost Streamer can cut VODs per set from an ongoing recording — [Melee Ghost Streamer](https://github.com/Sheepolution/Melee-Ghost-Streamer) (search snippet only, not fetched)
- A community proposal for Wii-based setups (snippet only, no fetchable source) suggested collecting USB sticks per station into a folder per station and running an upload script, with networking as an option for instant upload. Treat as an unconfirmed proposal.
- The Gang Steals The Script was described (search snippet, year not confirmed) as a North American event where setups automatically saved replays and slippi.gg hosted nearly every replay — [search snippet source](https://www.smashladder.com/guides/view/27dd/melee/project-slippi-r18-guide). Not verified against a primary source.

### Inferences
- Replay Reporter is the only found tool that does what the user's app does for the stream set (per-set folders, context.json, start.gg report), and its own README suggests its target is Wii USB hotswap: one USB per console, collected per set. It is a single-console-at-a-time, USB-first workflow, not a live network mirror.
- The most likely venue pattern for off-stream Wiis is USB-per-station with post-set collection, with network mirroring for on-stream or instant-upload setups. This is an inference from the README and snippets, not from a documented event workflow.

### Gaps
- No primary source found describing how Replay Reporter's context.json, its start.gg fields, or station-to-set mapping work. Source code was not read.
- Slippi Launcher's multi-console mirror connection model (IP, per-console folders, nicknames) is not documented in a fetched page. The Slippi `ConsoleConnection` API in slippi-js is not documented on the fetched package page (the npm/GitHub README covers only SlpFileWriter and realtime reads) — [slippi-js](https://github.com/project-slippi/slippi-js).
- Discord bots, the Slippi Discord, r/SSBM TO threads and Big House / major-event setup write-ups were not reachable.
- Luckystats.gg's whole-event ingestion was not researched in this pass.

## Q2. How do tools map a game to the right start.gg set?

### Takeaway
Replay Reporter maps by set using its own operator input (manual names, batch set players, Mark set started, report winner), not by station or connect codes in any documented way. start.gg exposes a station-to-set link (assignStation) but no documented station-to-console or station-to-Slippi-folder link; a station mapping would need to be the app's own table.

### Cited Findings
- start.gg mutations relevant here (from the schema reference mirror): `assignStation(setId: ID!, stationId: ID!): Set` ("Assign a station to a set"; if a stream is attached to the station, the set is also assigned to that stream); `assignStream(setId: ID!, streamId: ID!): Set`; `upsertStation(stationId: ID, tournamentId: ID, fields: StationUpsertInput!): Stations`; `deleteStation(stationId: ID!): Boolean`; `markSetInProgress(setId: ID!): Set`; `reportBracketSet(setId: ID!, winnerId: ID, isDQ: Boolean, gameData: [BracketSetGameDataInput], entrant1Score: Int, entrant2Score: Int): [Set]` — [schema mirror](https://smashgg-schema.netlify.app/reference/mutation.doc). The official dev.start.gg host redirects to this mirror; the mirror is third-party, so confirm against the live schema before building on it.
- No `setStation` or `setStream` mutation appears in that reference. `setStation` and `assignStation` are not the same name; the user's brief used `setStation`, which does not exist.
- start.gg's help article (last updated 5 May 2026) describes manual assignment from the bracket or match dashboard (TV icon, or Edit Match → Station/Stream), and auto-assign only for Swiss events. Stations can have a stream; a station with a stream is ineligible for Swiss auto-assign. No numeric limits are stated — [help.start.gg, Assigning Stations](https://help.start.gg/en/articles/13766148-assigning-stations)
- `reportBracketSet` takes `gameData` as an array of game inputs, and `markSetInProgress` takes only `setId` — [schema mirror](https://smashgg-schema.netlify.app/reference/mutation.doc)

### Inferences
- A Wii (console nickname) can be tied to a set on start.gg only by a station (or stream) the TO sets up, and the app must keep its own console-to-station table. start.gg does not know about consoles.
- `assignStation` is a write the app could make (the app already holds the operator's token for start/report), but it is a mutation that changes the public bracket's station display. That is a change that needs operator confirmation under the user's own rules for shared state.

### Gaps
- Station limits, rate limits for station mutations, and whether `assignStation` is allowed with a token scope the app has were not verified. The app's existing BACKGROUND_BUDGET / rate notes apply.
- The start.gg station help article's "Stations vs streams" definition was not stated by the article.

## Q3. Practical failure modes (what the tools and sources say)

### Takeaway
The sources found name a few failure modes directly (clock drift on Wiis, USB removal, bracket-name entry); the rest (handwarmers, port swaps, doubles, network drops) are known from the user's app and not from these sources.

### Cited Findings
- Wii clock drift is addressed by Replay Reporter re-timing replays from the PC clock — [README](https://github.com/jmlee337/replay-manager-for-slippi)
- USB removal is handled by an auto-detect and "Safely Remove" feature on folder deletion — [README](https://github.com/jmlee337/replay-manager-for-slippi)
- Manually entered names are the fallback when there is no bracket website — [README](https://github.com/jmlee337/replay-manager-for-slippi)
- start.gg's auto-assign applies to Swiss only; stations with streams are excluded from it — [help.start.gg](https://help.start.gg/en/articles/13766148-assigning-stations)

### Inferences
- The known hazards for this app (handwarmers, swapped ports, doubles, a wrong set reported) apply to off-stream Wiis the same way they do on stream; the user's app already handles them for the stream set (see docs/MIRROR.md and CLAUDE.md). Off-stream capture adds: console clock skew, a USB or folder that is not the one for the set, and a set reported from a console that was never on that set.

### Gaps
- No source found on staff workflow at a setup (who confirms a report) for Wii setups, or on real failure rates.

## Q4. What would it take for this app to handle 2-3 extra Wiis?

### Takeaway
Cheapest option: keep the USB-per-console Replay Reporter workflow, run off-stream Wiis as "record only", and add the reporting and station mapping in the app's own dock. A live multi-console network mirror for off-stream Wiis would need the mirror plan's console-connection code to run per console, a station table for consoles, and a rule for which console's game is the set's. Nothing sourced shows that Slippi's mirror is designed for this.

### Inferences
- The stream set's flow is one console to one set. Off-stream would need a console-to-set table (set on the dock from the start.gg station the set was assigned to), and the app would need to attach each game to the set via that table, not via the stream console.
- Replay Reporter already produces the per-set folder and context.json shape the user's app also writes; reusing that folder shape for off-stream sets would let the existing archive and luckystats upload path work unchanged. Verify the context.json format against the Replay Reporter source before relying on it.
- Four consoles at once on one PC means four connection sessions. The mirror plan's network needs (Wii direct cable, ICS) would have to be repeated per console; this is unverified.

### Gaps
- Whether Slippi's ConsoleConnection supports several concurrent consoles, the port, and nicknames: not verified from docs.
- No sourced evidence that TOs run networked off-stream mirroring at scale. The only venue pattern found is USB collection.
- Luckystats whole-event ingestion, Discord bots, Big House / major-event workflows: not covered.

## Next steps to close the gaps (for the user to decide)
1. Read Replay Reporter's source (not run) for its context.json writer and any start.gg station or player-code logic.
2. Read the slippi-launcher source for the connection and target-folder code, and the slippi-js ConsoleConnection source.
3. Ask one or two TOs who ran Wii setups in the last year how they collected and reported off-stream sets.
