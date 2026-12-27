# The dock

The dock's reference, for changing it. [CLAUDE.md](../CLAUDE.md) keeps the rules that bite from anywhere else; read them there too. Why it's built this way, and what was turned down: [the design](superpowers/specs/2026-12-23-dock-workspaces-design.md).

The dock is **pages of movable blocks**. A page is a moment of the night (Live, Break, Bracket, Prep, Wrap up; Bair adds Soon), and a block is one job (Scoreboard, Up next, Casters…). Each series has its own set of pages, everyone shares them, and anyone can rearrange them from the dock.

| File (`app/public/dock/`) | What |
|---|---|
| `blocks.js` | Pure, and loaded by the page, the app and the tests: the catalogue of blocks, the Scoreboard's keys, the pages each series ships with, the ready-made ones, what a saved layout has to be, `columnsFor()`, `matches()` (the search) and `nextStep()` |
| `pages.js` | `DockPages`: putting blocks on pages, the page bar, the sheet, editing, Settings, Follow |
| `dock.js` | Draws every block and answers its keys, by id, wherever the block is |
| `index.html` | Every block once, in `#shelf`, as `<section data-block="<id>">` |

## Adding or changing a block

- **A block is one node.** A page takes it out of the shelf and puts it back, so ids and handlers stay. Never copy one, and never look for it under a page.
- **A new block** needs a line in `BLOCKS` (`blocks.js`: `group`, `name`, `what`, and `settings` for a group of the Settings page, `series` for one series only) and its `<section data-block>` in the shelf. It then shows in All blocks, and a saved layout marks it **New** until someone places it. Put it on the shipped pages too if everyone should have it. `tests/dock-static.test.js` checks the two lists against each other.
- **`data-more`** marks what a block leaves out when it's set to **Main keys**.
- **Work that's only needed while a block shows** (a fetch, a scan) goes in `onShown` in `dock.js`, by block id. `pages.isShown(id)` says whether it's up.
- **To send someone to a block**, use `pages.openBlock(id)`: the page's own if it has it, the Settings page if that's up, else a sheet over the page. In markup it's `data-open="<id>"`, in `dock.js` `openKey(label, id)`, and in an OBS problem's fix `action: "open-block"`.
- **A layout that depends on a box's width is a container query on it** (`@container strip` for the Scoreboard, `@container dock` for the whole dock). Only the number of columns is worked out in script.
- **A long list gets `finder()`**: a search bar only past 8 rows (or while it has text), the first 8 rows, then **Show all**. Every word has to match, in any order, accents and case aside. Main keys shows 3 rows and no search.

## Pages

- **Columns:** one for each 350px of width, up to four. A block has a column (1–4), and a window with fewer puts it in its last one. A block marked **wide screens only** shows from three columns.
- **The page bar** is along the bottom, and across the top once the dock is 900px wide. **All blocks, What's this?, Edit pages** and **Settings** are under **More** in the narrow one. Number keys 1–9 change page when no field has the focus.
- **Always up, on every page:** the header (the series, whose key opens Series and theme; the event; In game; the health lights, which open OBS health) and, under it, a line per problem and every question the dock asks (Report, the Auto-report countdown, Doubles, Clear set, a changed name, games scored on the wrong ports, what hands-off needs to know). On a page without the Scoreboard a **score line** shows the score with a **Report** key.
- **With more than one Wii**, the header has **a tab for each**: its score, a dot while a game is on, On air, and whether its mirror is closed or sets wait for a name. A tab is what the dock, the hotkeys and the Stream Deck change; it never changes what's on stream. What another Wii asks (a set to name, a countdown, a won set nobody reported) shows on every tab with that Wii's name on it, and its answer goes to that Wii.
- **On stream**, under the tabs: a key per Wii, red for the one viewers see. A press changes OBS's picture and sound, every overlay, the open tab and the scene (`Game`); the keys wait while OBS is changing. A Wii whose mirror is closed asks first. **No cam**, beside each side's key, shows it with no player camera (the side panel fills the place); that Wii's own key brings the camera back. What OBS refused is a line with **Try again**. **Several** opens a line under them: a key per Wii to show it, **Big** for the main one, then **Show them**; while several are on, the line stays and each press changes the stream. "On air" is on every Wii viewers can see.
- **Auto**, the last of those keys (lit while it's on, off to start with), shows the Wiis with a set being played by itself ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#what-changes-by-itself)). What it's waiting for is a line under the keys. A press on any Wii's key turns it off. Its switch is also in Settings → OBS → **Scene switcher**, beside **Player camera between games**.
- **OFF AIR**, in blue, is on the Scoreboard and the score line when the open tab isn't the Wii on stream.
- **Friendlies** (a key on the Scoreboard, a switch per Wii in Settings; Hundred Acres only) makes the open Wii a friendlies setup: its games aren't scored, named, reported or uploaded, and it can still go on stream, where the overlays say "Friendlies" and draw no names, characters or score. A set on it that isn't reported yet is asked about first. **Back to sets**, on the blue line it leaves, undoes it: scoring starts with the next game.
- **A pushed layout never moves a block under someone typing**: it waits until the field is left. Pressing a page key doesn't wait; the field is sent first.
- **All blocks** lists every block of the series, on a page or not, and opens one over the page. Its search reads each block's `find` words too ("token", "music"), and Enter opens the only one left. Your tournaments, Player list and Crew battle are on no shipped page, so that's where they are.
- Each device remembers its page for each series (`dock.page.<series>`).

### Editing

**Edit pages** makes a draft on this device; nothing changes for anyone else until **Save**. Each block gets a bar: drag it (by touch too), ↑ ↓, **Options** (its column, Everything or Main keys, wide screens only, stay in view) and ✕. The Scoreboard's keys are chosen and ordered in its Options; the ones left out are under its **More keys**. **Pages** adds, renames, copies, reorders and deletes pages, adds a **ready-made** one (Clips desk, Casters desk, Bracket desk, Crew battle), picks which page opens by itself, and lists earlier saves and the original pages. The problems, the score and Report stay live throughout.

The layout is `app/data/dock-layout.json` (`lib/dock-layout.js`, [`/api/dock-layout`](BRIDGE-API.md)):

- Each series has its own `rev`. A save from an old one is refused, and the dock asks: **Save mine, Take theirs** or **Keep editing**. The last 20 layouts are kept as Earlier saves.
- A series nobody has changed isn't in the file, so it follows the shipped pages, later versions' included.
- A file that can't be used is moved to `dock-layout.json.bad` and the dock opens on the shipped pages. One that's busy (OneDrive) is tried again for a second; if it still can't be read it stays where it is, and a save is refused until it can.
- An id the dock doesn't know stays in the file and isn't drawn.

### Settings

**Settings** takes the page's place: This device, The show, Stats popup, Clips, OBS, Accounts, Wii, This PC (the catalogue's `settings` groups, at most two columns). It isn't part of the layout, but its blocks can be put on a page like any other.

**This device** is kept in the browser (`dock.device`), never shared:

- **Size:** Compact or Roomy (44px keys, bigger text). A touch screen starts roomy, everything else compact: by the pointer, not the width, because the OBS dock is as narrow as a phone but has a mouse. Roomy's rules sit in `:where(.roomy)`, so a box's own container rules still win.
- **Say what to do next:** a line above the two sides, with the key it means in **bright green** (`nextStep()`, a table of states in `tests/dock-static.test.js`). Green like that means "press this next" and nothing else, and it's the only key that glows; the accent means selected, on or on air; red is a problem or something that can't be taken back. Ports that are a guess get the sentence and no green key: whether they're wrong is the operator's to see.
- **Change pages by itself** (Follow, off by default): a game starting opens one page and a report another, as picked under Edit pages → Pages. It does nothing while someone is typing, editing, dragging, answering a question or partway through a form (`HALF_DONE` in `pages.js`: a new half-finished state belongs in it).
- **Stop this device editing pages.**

**What's this?** turns every press into an explanation, until Done or Escape. It reads the key's own `title`, so **every key needs one that says what it does**, and a key that's off should say why in it. Page keys still work.

## The rules every change keeps

- **No `innerHTML`**: nodes are built with `Overlay.h()`. **Every renderer is wrapped in `guard()`**, so one that throws is logged instead of freezing the dock. `tests/dock-static.test.js` checks that every id the scripts look up exists, and every route they call exists with that method.
- **Input survives pushes.** A name being typed isn't overwritten mid-word (it commits on change; Escape sends nothing). The casters are a **draft until Put on stream**. The clip and OBS forms latch dirty.
- **A copied key is a proxy** (`data-proxy="<id>"`): it presses the real key, and `syncProxies()` copies its state once per push (`afterRender()`), so there's one handler and one set of rules. The score line's Report and the Scoreboard's Save clip, Gameplay, Player TV and Reload overlays are proxies.
- **A press says which Wii it was drawn for.** `api()` sends the open tab (`X-Tab`), and one that crosses a change of tab is refused, not done to another Wii's set. The answer to another Wii's question passes its id as the last argument (`act(…, wii)`, sent as `X-Wii`). A change of tab closes any question and half-typed field of the last one (`turnTo()`).
- **What can be put back isn't asked about twice.** A load, a clear, a crew battle's start or end and an unlinked name answer with an `undo` id, and `act()` puts an **Undo** in a toast for 8s (`POST /api/undo`; refused once anything has happened on the scoreboard since). It has a place of its own (`#toast-undo`), so no later message takes it away.
- **Whether a set was reported is the set's own** (`scoreboard.reported`, saved with it), never this page's memory: a dock opened since has to know. start.gg's own list wins over it.
- **A question takes the keyboard and gives it back** (`confirmIn()`): Escape is its No, and the focus returns to the key that asked, found by `data-key` if its list was redrawn (`redraw()` keeps the focus the same way). The character picker does too, with the dock behind it `inert`.
- **A lit key says so out loud:** `light(el, on)`, never `classList.toggle("lit")`, so `aria-pressed` follows. A field with only a placeholder has an `aria-label`.
- **Sizes:** nothing to press is under 24px with a mouse or 44px in Roomy; [L], the stream chip and the name fields are smaller and have a wider reach on touch, or a line of their own.
- **Every block folds to its header** (`foldable()`), remembered in this browser (`dock.folds`). Folded, it keeps its label, a one-line `.fold-sum` its renderer keeps current, and its badges; `.open-only` parts go. `confirmIn()` opens a folded block before asking in it.
- **Tooltips are the dock's own** (`tooltips()`, `#tip`): OBS's dock browser cuts native ones off. A hovered element's `title` moves to `data-tip` and back, so a renderer sets one with `setTitle()`. A field too narrow for its text shows the text instead, and nothing shows under a pointer that hasn't moved since it pressed.
- **A field's own keydown handler goes after `autocomplete()`** and skips a `defaultPrevented` key, or Enter on a suggestion also commits the typed text. The menu is one shared `#ac-menu`, not a `<datalist>`.
- **Icons are drawn** (`.ico-*` in `dock.css`), never typed glyphs: a phone draws those as emoji. An icon-only key has an `aria-label` and a title (`iconKey()`).
- **It has to run in a phone's browser as well as OBS's**: no CSS nesting, no `rgb(from …)`. `:has()`, `:where()`, container queries and `popover` are fine.
- Fonts (Saira, Martian Mono) are self-hosted, one variable file each; `@font-face` pins each family's width. `localStorage` goes through `store()`, because it can throw.
- **Text fits its box on the font's width axis** (`.fit`, `fitNames()`): too long, it narrows before anything is cut; with room to spare, it widens. `FIT_RANGE` holds each family's range and a box can set its own (`--fit-min`, `--fit-max`; `--fit-max: 0` never widens). It runs once per push after the renderers, and on a resize, a block placed or folded, and typing; it skips a box whose width and text haven't changed, and measures with `.fit-measure`, because a box's `scrollWidth` is never less than the box. A name still cut shows whole in its tooltip.

## The blocks

### Score

- **Scoreboard:** both sides' names, characters (a select-screen picker: a tap sets, a hold or right-click opens costumes, **None** clears), score ±, round, best-of and [L] with **Auto text**, and the key row. **Start and Report exist only for a set loaded from start.gg**, and say why when they're off. Before the set is won, Report warns ("Not over yet: … first to 3") and **Report anyway** sends it. **A changed tag or prefix asks "Is X still Y?"**: Same player keeps the link (`keepLink`), Different player unlinks the set (`store.detachSet()`), Cancel puts the name back. Capitalisation alone doesn't ask, nor does an edit in the Player list.
  - **Pinned**, it scrolls up as far as the two sides (`--away`, measured in `dock.js`), so the names, score and keys stay in view and its header doesn't.
  - **Doubles** gives each side two players (tags only: the overlay shows no prefixes in doubles) and swaps the characters for a red, blue or green **team colour**. The side bars are violet and yellow, none of Melee's team colours.
  - **The stream chip** beside the set's name: **On stream** while start.gg has it on ours, **Stream: waits** for a preview set, **Not on stream** otherwise; a tap puts it there.
  - **In a crew battle** each side is the crew's name over the player in, with the crew's stocks; Doubles, best-of, [L] and the clear keys go, and a lit **Crew** key opens the rosters.
- **Ports:** which port is whose and how that was decided: **Matched**, **Set by hand**, or an amber **Guess** by port order. **Swap ports** after a game or more was scored asks whether those winners swap too (`portMapping.earlier`, `POST /api/earlier-games`).
- **Up next:** sets that can be played now, ours on start.gg's stream first. A tap loads one. Over a set with games it asks first, unless start.gg already has exactly that result. It follows `sets:changed`; the 90s poll is a fallback. **Hide waiting** and **Show finished** are filters, and the set on air is never hidden.
- **Hands-off** (a key on the Scoreboard, under More keys as shipped, and a tick in Settings with Auto-report): for when nobody is at the desk ([HANDS-OFF.md](HANDS-OFF.md) has how it decides). The app works out which set is being played from the characters, costumes and name tags (singles or doubles, whichever event is loaded), says why, reports it with Auto-report's countdown, uploads it, clears after the stats and waits for the next. A set loaded by hand is left alone.
  - **Start tournament** is a line on every page while hands-off is on for any Wii and the tournament hasn't been started: no game is scored or named until it's pressed (`setups.tournament`, one for every Wii). It's plainer until start.gg shows the bracket running. The tick **Tournament started**, with Auto-report, takes it back.
  - **What it can't settle it asks**, in the lines on every page, and scores the games without names meanwhile: **Which set is this?** (tap one, **Another set…**, or **Friendlies**), who had which port when both played the same character, **Is it still …?** when two others start before a set is won. Nobody has to answer: a set that ends unnamed goes to **Waiting for a name** and is never reported on a guess.
  - The line under the Scoreboard says who named the set, why a won one isn't being reported, and has **Wrong set**: before the report the name comes off and the games stay; after it, it asks, then takes the result, the upload and the learned characters back. Stream sets has it too.
- **Waiting for a name** (Live and Wrap up): sets that ended before they had one, sets still waiting for Report when the next pair started, and sets start.gg wouldn't take. A tap on a set names and reports it; **Drop it** asks first.

### On stream and clips

- **Stats popup:** Show, Hide, what it reads and **After each game** (up by itself). Its look (**Best fit**, or a style and portraits by hand, with **Save** making them the drawn layout's best fit), its layouts (**Stats layouts**: a row per layout with its look, and ticks for Mid-set and Over that Auto draws from) and its timing are under Settings → Stats popup (**Stats look**, **Stats layouts**, **Stats timing**). Only downloaded art packs are offered. [STATS-POPUP.md](STATS-POPUP.md).
- **Casters:** a draft until **Put on stream**.
- **Bracket camera:** the view (five of the bracket, and Up Next) and group, then **Tour**, back and forward, a key per page and **Action** (the page with the set being played); then the Board, with a D-pad, zoom and a minimap drawn with the overlay's own `layout.js`, so a tap lands where the overlay will look.
- **Save a clip** lists each clip with its grade and score. **Clip playback** (`clip-tv`): which list is playing, which clip of how many, Back, Next, Slower, 1×, Faster; **Clear** acts at once and leaves an **Undo** for 8 seconds. [CLIP-FEED.md](CLIP-FEED.md).
- **What gets clipped** (Settings → Clips): **Use the old limits** switches between the combo score's bar and the older fields; then cooldown, save delay and the cap per game. Whether the last 20 play off air is **Clip playback settings**, kept for each series.

### Bracket and players

- **Tonight's event:** Singles, Doubles, or any event by URL.
- **Your tournaments** (`GET /api/tournaments`): the start.gg token's account, else the LuckyStats login's. **Use it** points Singles and Doubles at that tournament instead of the short link, until **Back to the short link**. The URL box clears a pick.
- **Every set** (`/api/sets?finished=1`): the event pool by pool, ready sets first, with a search. Its rows are for reading, so only a row's **Load** key loads the set, with the same question as Up next.
- **Run the bracket** (`bracket-ops`): sets in progress, called and ready, in a suggested call order. A tap opens a set's keys: **Call, Start** (on a preview set it asks first: it starts the whole bracket), **On stream, Report** (± per player and a DQ each; games go loser's first, ending on the winner's), **Load**, and **Reset** on a result. The set on the scoreboard has no Report here: the Scoreboard's sends its games in order. **Rebuilding** shows while start.gg reads the bracket as empty.
- **Event roster:** the entrants by seed with their characters, the first the one their sets open on (the pinned one, else the most played), the rest with how many sets. A tap opens them in the character picker: **Pin**, **Unpin**, ✕, and a tap on the grid pins one, or only adds it with **Pin it** off. It counts from the next load. **Player list** has the same, and edits the player DB, addressed by `ref` plus tag. Its **Fill in characters** looks up everyone with no character on LuckyStats (by saved start.gg id, else exact tag among the entrants of the loaded tournament and its owner's last 20) and adds the one they main; nobody who has a character is touched, a tag two people share is skipped and named, and it isn't a pin: the first set counted goes before it. It takes about half a minute.
- **Crew battle:** two drafts (kept in this browser, with saved crews to load), then the live rosters: **In** sends a player in, −/+ is a stock, edits go straight to `/api/crew/roster`. Rows are rebuilt only when the member ids change, so a push can't take the focus.

### Bair's TVs

Hidden, and out of All blocks, with Hundred Acres on. [BAIR.md](BAIR.md).

- **Channel:** a key per TV, **Follow the game** (with the Player TV on air a game's start goes to Gameplay and its end comes back; it never leaves another channel) and, for a TV with a choice, **TV shows** (not for the Soon TV while **Soon: on the TV** is on the page).
- **Soon** (five blocks): **on the TV** (Cards, Credits, Video or Room, one at a time; one asked for and refused turns amber and says why), **main screen**, **lower third** and **credits** (lists with a drag handle, Show, Skip and Edit; **Rotate** moves the first two on by themselves and **Roll** the credits; a push never moves or rebuilds an open form) and **video**. **Add pictures** makes an item of each file; one over 1920×1080 is shrunk in the dock first, except a GIF.

### OBS and the app

- **The lights:** start.gg, Slippi, **Wii** (unless the Slippi Launcher has the Wiis), **OBS, Streaming, Rec** (once recording, or with **Expect a recording** on) and **Audio**. `control_status` is sent on change plus a **5s heartbeat**; none for ~12s dims them. A hollow light is off with nothing wrong.
- **After an update an open dock reloads itself.** Each one is told which version the app serves as it connects (`build`, `lib/server/dock-build.js`): one that's older reloads at once, or, with something half typed or half answered on it (`pages.unsaved()`), says so in a line with **Refresh** and goes when that's done.
- **Problems** (`lib/obs-health.js`): a line each, errors first, with its fix (`OBS_FIXES` in `dock.js`) and ✕, which hides it until it clears and comes back. The lines are rebuilt only when they say something else, so a key isn't swapped out under a press. **What's flagged:**
  - OBS unreachable, or connected and answering nothing (frozen).
  - Not streaming with a set loaded (warning) or a game on (error); reconnecting, sending nothing, dropping frames (over 1% warns, over 5% is an error, across 60s), congestion.
  - Not recording with Expect a recording on; paused; low disk; render or encoder lag; low fps.
  - The game's sound muted, at volume 0, silent through a game or not in the scene on air; the stream silent; an input clipping.
  - An overlay that didn't load (`lib/overlay-rescue.js` presses its Refresh first, three times a minute apart).
  - A camera, or during a game its capture, black for 6s or on one picture for 15s (`lib/picture-watch.js`).
  - Bair: the series against the scenes in OBS, a scene or camera missing, a channel change that failed or stopped partway, the page of the scene on air switched off, a game on with another scene on air.

  What to do about each: [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md).
- **OBS health:** **Watch**, every check that's failing, a level bar per audio input (the game's in gold) and **Reload every overlay**, which sets Bair's cameras again too. **OBS connection** (Settings → OBS) has **Game audio** (Auto names its guess), **Expect a recording**, and the address and password.
- **Close OBS** asks first, stops the clip buffer, then closes it: OBS's own X can freeze it ([OBS.md](OBS.md)).
- **Stream sets** and **LuckyStats uploads:** [REPLAYS.md](REPLAYS.md).

### Accounts, Wii and this PC

- **Accounts and folders** (`settings` event): the keys and folders of `data/settings.json`, a secret only as its last four. **LuckyStats login** (`lib/luckystats-account.js`): **Log in** opens luckystats.gg in the app PC's browser (Lucky Stats Live's PKCE login, S256 with a random `state`; the answer comes back to a one-shot server on 127.0.0.1, port 0, `/lucky-stats/callback`, and `/api/integrations/desktop/token` trades the code for an `l7u_` key, used with `X-App-Id: lucky-stats-companion`). So a phone's dock can start it, but the approving happens on the stream PC. The login uploads stream sets without an upload key and fills Your tournaments without a token. Login and logout are refused while a set uploads with the current key.
- **Wiis** ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#adding-a-wii), `manage.js` `use()`): a row for every Wii on the network or in use, with one switch, **Use**: on, the app connects to it, gives it a tab (the first is Main) and has our own player draw it; off, its tab goes and the app lets it go. It asks first when a set or a picture on stream would be lost, and is refused for a side that's on stream. In use, a row also has **Hands-off**, **By hand** and **Friendlies**, one lit. **Use the Slippi Launcher instead** is the way back: the app lets every Wii go, and each one's picture is the mirror. The rows are then the tabs, and the folders the Launcher made.
- **Wii network** ([WII.md](WII.md)): for a Wii that isn't found. **Direct cable** or **Router or switch**, this PC's own connection, and a line for each Wii: connected, ready, quiet, or on another network. **Scan again** reads the network again (~3s); showing the block rescans when the last scan is over a minute old. **A Wii isn't found** opens the address to type into Wii Network Tools, in large type, and a field to connect to one by its address.
- **Series and theme** switches Hundred Acres and Bair and picks the pack. **Art packs** downloads the stats popup's art.
- **Our stream on start.gg:** which of the tournament's streams is ours. Each set loaded is marked on it, unless this is off.
- **OBS browser sources** lists every overlay's address with a copy key. **Hotkeys** lists what's bound and what couldn't be, or says the keys only work in the app's own window. **This machine** has the files and versions in use.
- **Open on another device** (`lan-urls.js`) lists **Tailscale (`100.64/10`) first**: it survives a venue network change and guest Wi-Fi client isolation. Hyper-V switches and `169.254` adapters are left out.
- **Best-of rules** (`setRules`) has a row for singles and one for doubles: the format before the switch, where it switches, and the format after. A best-of picked on the Scoreboard still wins. **Auto-report** (`lib/server/auto-report.js`) starts a start.gg set after its first Slippi game, sends the score there after each game (`lib/server/live-score.js`; [HANDS-OFF.md](HANDS-OFF.md#the-score-during-the-set)) and reports it 5 seconds after a Slippi game wins it, with **Report now** and **Cancel** at the top of every page. A ± never sets it off, anything that changes the result calls it off, and a set is auto-reported once.
