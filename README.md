<div align="center">

# slippi-stream-overlay

**One app that runs a Super Smash Bros. Melee tournament stream.**

It reads live Slippi games, runs the bracket from start.gg, keeps the scoreboard,<br>
serves every OBS overlay, and gives the stream operator one panel to drive it all from.

![Windows](https://img.shields.io/badge/platform-Windows-0078D6)
![Node 18+](https://img.shields.io/badge/node-18%2B-339933)
![OBS 33+](https://img.shields.io/badge/OBS-33.0.2%2B-302E31)
![start.gg](https://img.shields.io/badge/brackets-start.gg-E0393E)

<img src="docs/images/hero.png" alt="The scoreboard over the game capture, with the side panel's head-to-head card and win projection beside the webcam" width="100%">

<sub>The scoreboard and side panel on stream. The game capture and webcam are placeholders.</sub>

</div>

---

## Why use it

- 🎮 **Scores update by themselves.** Characters, costumes and the winner of each game come straight from Slippi as the game is played.
- 🏆 **The bracket comes from start.gg.** Load the next set in one tap, then press **Report** when it's done, or let the app report it. Nobody has to open the bracket page.
- 🤖 **Sets can run with nobody at the desk.** [Hands-off](#hands-off-sets) works out which set is being played from the characters, costumes and name tags, scores it, reports it, uploads the replays and waits for the next. When it isn't sure, it asks.
- 🕹️ **Up to four Wiis at once.** [Each runs its own sets](#more-than-one-wii), and any of them can go on stream, by itself or together.
- 🖥️ **One look for every overlay.** The scoreboard, players bar, side panel, bracket, casters, replay frame, stats popup and several-Wiis scene all share a theme pack you can swap.
- 📈 **Set stats after every game.** A popup puts the game just played beside the set so far, read from the replays, and wraps up the set once it's won.
- 📊 **Player stats on stream.** The side panel shows each player's recent results, their run through today's bracket and their head-to-head. Add a [luckystats.gg](https://luckystats.gg) key for rankings and a win projection.
- ⚔️ **Crew battles built in.** Stocks carry from game to game and are scored from Slippi, just like a normal set.
- 🚦 **OBS problems show before chat sees them.** Lights and a problems bar in the dock flag a set loaded while you're not live, game audio that's muted or silent mid-game, dropped frames, a missed recording and an overlay that didn't load (with a button to refresh it).
- 🎬 **Combos clip themselves.** When a big combo lands, the app saves a clip of the game and both players' cameras, and the clips play back on your break scene.
- 🎛️ **A Stream Deck that follows the stream.** Its keys change with the scene on air, and light up with what's on.
- 🧠 **It learns your players.** Pronouns and mains are kept in a player database, and mains are learned from what people actually play.

It replaced [Tournament Stream Helper (TSH)](https://github.com/joaorb64/TournamentStreamHelper), which this repo used to feed. Now there's only one thing to run.

---

## Contents

| Getting started | Using it | Reference |
|---|---|---|
| [Requirements](#requirements) | [The dock](#the-dock) | [The overlays](#the-overlays) |
| [Quick start](#quick-start) | [How scoring works](#how-scoring-works) | [Theme packs](#theme-packs) |
| [Adding it to OBS](#adding-it-to-obs) | [Reporting to start.gg](#reporting-to-startgg) | [Bair Necessities](#bair-necessities) |
| | [Hands-off sets](#hands-off-sets) | [Combo clipper](#combo-clipper) |
| | [More than one Wii](#more-than-one-wii) | [Troubleshooting](#troubleshooting) |
| | [Crew battles](#crew-battles) | [For developers](#for-developers) |

---

## Requirements

| You need | Why |
|---|---|
| [**Node.js 18+**](https://nodejs.org) | Runs the app. |
| **Slippi Desktop App** | Connected to the Wii (Console Mirror) or spectating, so it writes live `.slp` files to a folder. |
| **OBS 33.0.2+** | The overlays are built for its browser (Chromium 150), and its built-in obs-websocket feeds the OBS health lights, the [combo clipper](#combo-clipper) and Bair's channels. |
| The **Source Record** OBS plugin | For combo clips and the break scene's clips ([details](#combo-clipper)). Without it there are no clips; everything else works. |
| *Optional:* the **Move** OBS plugin | Bair Necessities' channel-change zoom. Without it each change is a fade. |
| *Optional:* a 15-key **Stream Deck** | For the [Slippi Dock plugin](docs/STREAM-DECK.md). |

What the stream PC's OBS has, and what to update, is [docs/OBS.md](docs/OBS.md).

---

## Quick start

> [!TIP]
> Setting up a **new machine** or a **fresh OBS profile**? Follow [docs/FRESH-INSTALL.md](docs/FRESH-INSTALL.md) instead. It's an ordered checklist with a verification pass at the end.

### 1 · Clone

```bash
git clone https://github.com/quinnogden/slippi-stream-overlay.git
```

### 2 · Add your settings

Copy `app/config.local.example.js` to **`app/config.local.js`** and fill in two values:

```js
module.exports = {
  STARTGG_TOKEN: "…",   // start.gg → Developer Settings
  SLP_FOLDER: "C:/Users/YourName/Documents/Slippi/Spectate/YourName",
};
```

- **`STARTGG_TOKEN`**: create one at [start.gg → Developer Settings](https://start.gg/admin/profile/developer). You can only view it once, and it expires after a year. Without it, brackets still load, but **Start**, **Report** and the side panel's player stats are turned off.
- **`SLP_FOLDER`**: the folder Slippi writes live games into. The app won't start if this folder doesn't exist.

Once the app runs, the token, the LuckyStats keys and the folders can also be set in the dock, under **Settings → Accounts**. What's set there wins over this file.

> [!WARNING]
> Put the token (and any other key) in `config.local.js` or the dock, never in `config.js`. `config.js` is committed; the other two are gitignored.

<details>
<summary><b>Other settings</b> (all optional, with working defaults)</summary>

<br>

| Setting | Where | What it does |
|---|---|---|
| `LUCKYSTATS_KEY` | `config.local.js` | A [luckystats.gg](https://luckystats.gg) API key (from your account settings there). Adds Lucky Rank, class, region and a win projection to the [side panel](#side-panel). |
| `LUCKYSTATS_UPLOAD_KEY` | `config.local.js` | A luckystats.gg **upload** key (`l7u_…`, Account → API → App uploads), or press **Log in** under Settings → Accounts instead. Sends each [stream set's replays](#stream-set-replays) to LuckyStats. |
| `REPLAY_ARCHIVE_FOLDER` | `config.local.js` | A folder to copy each stream set's replays into, one folder per set. |
| `BAIR_VIDEO_FOLDER` | `config.local.js` | The folder the Bair series' break videos are picked from (the dock's Soon blocks). |
| `BRACKETS` | `config.js` | Your series' start.gg short link, for the [Singles / Doubles buttons](#switching-brackets). |
| `PLAYERS_FILE` | `config.local.js` | Moves the player database. The default is `app/data/local_players.json`. |
| `HOTKEYS` | `config.local.js` | Changes the [global hotkeys](#hotkeys). |
| `SET_TEXT` | `config.local.js` | The Flex / Bo5 rule's starting values (the dock's Best-of rules change it live). |
| `CLIPPER` | `config.local.js` | Starting values for the [combo clipper](#combo-clipper). After that, tune it from the dock. |
| `BRIDGE_PORT` | `config.local.js` | The port everything is served on (default **5001**). |

Anything specific to one machine goes in `config.local.js`.

</details>

### 3 · Set up the player database *(optional)*

Players are kept in `app/data/local_players.json`, which records each player's tag, prefix, pronouns, twitter and mains. **You don't need this file to start.** Players are added from start.gg as their sets load, and their mains are learned as they play.

- **Coming from TSH?** Copy the old install's `user_data/local_players.json` here. The format works in both directions.
- **Want regulars correct from their first set?** Copy [`local_players.example.json`](app/data/local_players.example.json) to `local_players.json` and replace the sample players with your own.

Every field is described in [Starting from scratch](docs/FRESH-INSTALL.md#starting-from-scratch).

### 4 · Run it

Double-click **`start.bat`**. The first run installs the dependencies.

The console then shows the dock's address, addresses for a phone, the player file, the event it loaded and the hotkeys it bound. **Close the window to stop the app.** If it crashes it starts again by itself, and what it printed is kept in `app/data/logs/`. For the checks before doors and what to press when something breaks, see [Tournament day](docs/TOURNAMENT-DAY.md).

> [!NOTE]
> Want to check your setup? Run `cd app && node scripts/preflight.js`. It tests the config, the player file, the overlays, the theme, the hotkeys, the stats popup's art, start.gg, the luckystats.gg keys and OBS, and prints a fix for anything that fails.

---

## Adding it to OBS

### Browser sources

Add each overlay as a **Browser Source**. You don't need to type these: the dock's **Settings → This PC** lists every URL with a copy button.

| Source | URL | Size |
|---|---|---|
| Scoreboard | `http://localhost:5001/o/scoreboard` | 1920 × 1080 |
| Players bar | `http://localhost:5001/o/scoreboard/players` | 1920 × 1080 |
| Side panel | `http://localhost:5001/o/side-panel` | 611 × 1080 |
| Bracket | `http://localhost:5001/o/bracket` | 1920 × 1080 |
| Highlights | `http://localhost:5001/o/highlights` | 1920 × 1080 |
| Casters | `http://localhost:5001/o/casters` | any |
| Set stats | `http://localhost:5001/o/set-stats` | 1920 × 1080 (optional: the Players bar draws it too; as its own source, above the bar, with the bar on `?stats=0`) |

[More than one Wii](#more-than-one-wii) adds `/o/multi`, in a scene a script makes. [Bair Necessities](#bair-necessities)' scenes are made by a script too.

> [!IMPORTANT]
> On **every** browser source, uncheck **"Shutdown source when not visible"** and **"Refresh browser when scene becomes active"**.
>
> Start the app **before** OBS. If OBS was already open, refresh the sources once the app is up: the dock names any source that didn't load, with a **Refresh** button.

The side panel has a transparent 587 × 330 cutout for your webcam, so put the webcam source **behind** it.

### Custom dock

Go to **Docks → Custom Browser Docks** and add `http://localhost:5001/dock`.

---

## The dock

<img src="docs/images/dock.png" alt="The dock's Live page: the Scoreboard with both players, the score and its keys, what to do next, and Up next" width="300" align="right">

The dock is the operator's whole job in one narrow panel. It sits beside the OBS preview and **never appears on stream**.

It's made of **pages**, one for each part of the night, and each page holds **blocks** you can move. It works as an OBS dock, on a phone or tablet, and across a wide screen, where the blocks spread into columns. Use the address the console prints; the Tailscale address is listed first because it keeps working when the venue Wi-Fi changes.

| Page | What's on it |
|---|---|
| **Live** | A whole set without leaving it: the Scoreboard, **Up next** (tap a set to load it), the [stats popup](#set-stats) and Save clip |
| **Break** | Clip playback, the casters, the [bracket camera](#steering-it-from-the-dock) and what's next |
| **Bracket** | **Run the bracket** (call, start, report, reset and put sets on your start.gg stream), every set of the event, and the bracket camera |
| **Prep** | Before doors: tonight's event, OBS's health, the casters, the best-of rules, and everyone entered with their mains |
| **Wrap up** | Stream sets and their uploads, and closing OBS safely |

[Bair Necessities](#bair-necessities) has its own set of pages, with its channels on them and one more for the Starting Soon TV.

<br clear="right">

<img src="docs/images/dock-wide.png" alt="The same Live page on a wide screen, in three columns: the Scoreboard, ports and casters, then Up next, then the stats popup and clips" width="100%">

**New to it?** A line on the Scoreboard says what to do next, and the key to press turns bright green. **What's this?** lets you tap any key to read what it does without pressing it. **All blocks** lists everything the dock can do, on a page or not.

### Making it yours

Press **Edit pages**. Drag blocks where you want them, take them off, add others, choose which keys the Scoreboard shows, and add or reorder pages. Nothing changes for anyone else until you press **Save**; then every device has it. **Undo**, **Earlier saves** and **Go back to the original pages** are there for when it goes wrong.

Under **Pages** there are ready-made pages for a helper with one job: **Clips desk**, **Casters desk**, **Bracket desk** and **Crew battle**.

<img src="docs/images/dock-edit.png" alt="Editing the Live page: each block has a bar with a handle, arrows, options and a cross, the Scoreboard shows its keys to choose from, and Up next has its options open" width="100%">

**Settings → This device** is for the screen in front of you only: compact or roomy keys, pages that change by themselves when a game starts or a set is reported, and a switch that stops this device editing pages.

### The Scoreboard

- **Both players**: tag, prefix and character. Typing a tag suggests players from the loaded event. Tap a character to open a picker laid out like the character-select screen; hold or right-click it to choose a costume.
- **The score**, with **−** / **+** for each side.
- **The round, best-of and [L] marks**. Each can be overridden, and **Auto text** puts them back.

| Key | What it does |
|---|---|
| **Swap sides** | The players swap columns on the scoreboard. Use it to match where they actually sit. |
| **Swap ports** | Fixes ports that are the wrong way round, so points go to the right player. The scoreboard doesn't move. If games were already scored, the dock asks whether to swap those too. |
| **Detect ports** | Matches the ports to the players' characters again. |
| **Start** / **Report** | start.gg's "Start match" and the result report, for sets loaded from start.gg. See [Reporting](#reporting-to-startgg). |
| **Stats** | Puts the [stats popup](#set-stats) up, or takes it down. |
| **Save clip** | Saves the last 15 seconds. |
| **More keys** | The rest: Clear score, Doubles, Clear set, Reload overlays, [**Hands-off**](#hands-off-sets), and **Friendlies** (stops scoring this Wii's games). |

Loading over a set, clearing one, or unlinking it from start.gg leaves an **Undo** for 8 seconds.

### Hotkeys

The hotkeys are **global**, so they work in whichever window has focus (OBS, Dolphin, a browser).

| Action | Default |
|---|---|
| Swap ports | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> |
| Switch sides | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> |
| Game to left / right | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>1</kbd> / <kbd>2</kbd> |
| Take a game away | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>1</kbd> / <kbd>2</kbd> |
| Clear the score | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>0</kbd> |
| Stats popup up or down | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> |
| Save a clip | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> |
| Clips playing: back / next | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>,</kbd> / <kbd>.</kbd> |
| Clips playing: slower / faster / normal | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>-</kbd> / <kbd>=</kbd> / <kbd>/</kbd> |
| A Wii on stream | not set: `airMain`, `airSide`, `airSide2`, `airSide3` |
| [Bair](#bair-necessities) channels (Bair on) | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>3</kbd> <kbd>4</kbd> <kbd>5</kbd> <kbd>6</kbd> <kbd>1</kbd> <kbd>2</kbd> <kbd>0</kbd>, cameras <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>7</kbd> <kbd>8</kbd> <kbd>9</kbd>, room <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd> |

<details>
<summary>Changing hotkeys, and what happens if they can't load</summary>

<br>

- Change each action with `HOTKEYS` in `config.local.js`. Every chord needs Ctrl, Alt or Win, and `null` turns a hotkey off.
- Modifiers must match exactly, and holding a key down fires it once.
- If the `uiohook-napi` native module can't load, the app falls back to single keys typed into its own console window (`s` `x` `1` `2` `q` `w` `0` `g` `c`, `,` `.` `-` `=` `/` for the clips playing, plus `3` `4` `5` `6` `r` `b` `d` `7` `8` `9` `o` for Bair). **Settings → This PC → Hotkeys** tells you when this happens.

</details>

### Stream Deck

The **Slippi Dock** plugin puts the dock's keys on a 15-key Stream Deck, and the deck changes page with the scene on air. Building and installing it: [docs/STREAM-DECK.md](docs/STREAM-DECK.md).

---

## How scoring works

### The score is a list of games

Each time Slippi reports a game's end, the winning side gets a game. **−** and **+** remove or add one by hand. Because the score *is* that list:

- the report sent to start.gg always matches what's on screen, and
- **Swap sides** moves names, scores and games together.

### Which port is which player

At the start of every game, the app decides which side each Slippi port plays for:

1. **Same ports as last game?** They keep their sides, so a manual **Swap ports** fix lasts for the rest of the set.
2. **Match by character.** Each port's character is compared with the players' mains (game 1) or the characters from the last game. If both players are on the same character, the costume breaks the tie.
3. **Fall back to position.** The lower port goes on the left. The dock marks this in **amber** as a guess to check before game 1 ends.

The winner is read **at the end of the game**. So if you fix the ports or load the right set partway through a game, the point still goes to the right player.

### Mains are learned

When a set ends, the characters each player used are counted in the player database, so somebody who switches between two is known on both. Their next set opens on the one they play most, or the one you pinned in the Player list, and game 1's ports match the first time.

### Warm-ups and rage quits

- **Handwarmers don't count.** Each game is checked for warm-up signs: little damage dealt, both players still on more than one stock, a quit-out (LRAS), and a length under 60 seconds. With enough of them, the game is treated as a warm-up: the characters still update, but the score doesn't.
- **Rage quits do count.** If someone quits out of a real game, the point goes to the other player (in doubles, the other *team*).

### Doubles

Doubles is detected automatically when a game has four players on Slippi teams. Each side shows its team colour (red, blue or green), and the side panel skips the per-player cards. Clips and [set stats](#set-stats) are singles only, and a team's characters are learned only when it's clear which partner was on which.

---

## Reporting to start.gg

When a set loaded from start.gg is finished, press **Report**. The dock shows the winner and score and asks before sending anything. It sends every game's winner, so start.gg shows the real score.

**To have it done for you**, turn on **Auto-report** (Settings → The show). It starts a set after its first game, keeps the score on start.gg up to date, and reports it 5 seconds after a Slippi game wins it, with **Cancel** on the countdown. A score changed by hand never sets it off.

**Start** handles the other end: it presses start.gg's "Start match" for the set you just loaded. It only shows while start.gg still lists the set as not started or called.

<details>
<summary>Why is Report greyed out, or missing?</summary>

<br>

The dock always shows the reason. The usual causes are:

- No start.gg token.
- **The bracket hasn't been started on start.gg yet.** Until the TO starts it, every set is a `preview_…` placeholder. Load the set again once the bracket starts.
- The score is tied.

**Start** and **Report** only appear for a set loaded from start.gg. If you change a player's tag, the dock asks whether it's still the same player. **Different player** unlinks the set from start.gg, so they disappear; **Undo** or loading it again from **Up next** brings them back.

Before the set is won by its best-of, **Report** still works, but warns you that it isn't over.

</details>

### Switching brackets

If your stream switches between singles and doubles, **Singles** and **Doubles** in the dock's Tonight's event load the right event in one press, every week.

`BRACKETS` in `config.js` holds your series' **short link** (e.g. `start.gg/100-acres`, hyphenated exactly as it appears) and a few keywords per format. The TO points that short link at each new tournament, and the app follows it. If the keywords match two events, the app **refuses and names both** rather than guessing.

Switching never touches the scoreboard, so a set in progress is safe.

**For another tournament**, open **Your tournaments** (under **All blocks**) and press **Use it**. Singles and Doubles then load that one, until **Back to the short link**.

### Stream-set replays

Every set played on stream keeps its `.slp` files and a `context.json` in [Replay Reporter](https://github.com/jmlee337/replay-manager-for-slippi)'s format. With a LuckyStats login or upload key, a reported set uploads to LuckyStats.gg by itself; a set the TO reports on start.gg instead uploads once start.gg shows the same score. With `REPLAY_ARCHIVE_FOLDER` set, each set is also copied there. **Stream sets** (on Wrap up) lists them, says why one is waiting, and lets you fix a game (winner, characters on the wrong names, Zelda and Sheik, a missing file) and re-upload. Uploads are only *staged* until the tournament is finished, from the dock's **Finish tournament** or by LuckyStats 6 hours after the event goes quiet.

---

## Hands-off sets

With **Hands-off** on (on the Scoreboard, under **More keys**), sets run with nobody at the desk. The app works out which open set in the bracket is being played, puts it on the scoreboard, scores it, reports it, uploads its replays, clears the scoreboard and waits for the next.

**Press Start tournament when matches are called.** Until then nothing is scored by itself, so people can play friendlies on the stream setups. After it, every game is a match.

<img src="docs/images/dock-hands-off.png" alt="The dock asking Which set is this?, with Fox 1–0 Marth, two sets from the bracket to pick from, Another set and Friendlies" width="300" align="right">

To name a set it weighs the characters each player is known on, their usual costume, their name tag, and when start.gg says the set started. It looks up tonight's entrants on LuckyStats by itself, so it knows most of them before they've played.

- **It never reports on a guess.** When it isn't sure, it keeps scoring and asks **Which set is this?** One tap answers. Expect to tap about one set in seven, and up to half in the first rounds. A set nobody named waits under **Waiting for a name** with its games kept.
- **It holds the report when something's off**: a game that may be missing, a score changed by hand, new players on the ports. The dock says why, and the next pair doesn't have to wait for you.
- **A set you load yourself is left alone.**
- **Wrong set** takes a result, its upload and what it learned back.

How it decides, how it did on past nights, and how to try it before trusting it: [docs/HANDS-OFF.md](docs/HANDS-OFF.md).

<br clear="right">

---

## More than one Wii

<img src="docs/images/several-wiis.png" alt="Three Wiis on stream: one big game with its names and score under it, and two smaller ones beside it, one of them a score card with no picture" width="100%">

Up to four Wiis can each run their own sets. Connect each one from the dock (**Settings → Wii → Wiis**) or in the Slippi Launcher, and add it as a side setup. Each gets a tab with its own scoreboard, and its sets are scored, reported and uploaded whether or not it's on stream.

<img src="docs/images/dock-wiis.png" alt="The dock with three Wiis: a tab for each with its set and score, and the On stream keys under them" width="300" align="right">

| Key | What viewers see |
|---|---|
| A Wii's **On stream** key | That Wii's game, sound and set |
| **No cam** | The same without the player camera, for a Wii in another room |
| **Several** | Two to four at once: one big, the rest small. One between games, or with its mirror closed, shows a score card |
| **Auto** | Whichever Wiis have a set being played, changing by itself |

- **The tab is what you change; the On stream keys are what viewers see.** The Scoreboard says **OFF AIR** when the two differ.
- **Player stats, the stats popup and clips** follow the Wii on stream by itself.
- **Friendlies** on a Wii's tab stops scoring it. It can still go on stream, with no names.
- **The player camera** comes on between games by itself, and goes when the next one starts. No OBS plugin is needed.

Hundred Acres only. Adding a Wii, setting OBS up and what changes by itself: [docs/SEVERAL-WIIS.md](docs/SEVERAL-WIIS.md).

<br clear="right">

---

## Crew battles

<table>
<tr>
<td align="center"><img src="docs/images/dock-crew.png" alt="The dock's Crew battle block: each crew's roster with In buttons and stock counts" width="300"><br><sub>The dock's <b>Crew battle</b> block</sub></td>
<td align="center"><img src="docs/images/crew-panel.png" alt="The side panel's crew card: the crew's name, its stocks left, and each member with their character and stocks" width="300"><br><sub>The side panel's crew card</sub></td>
</tr>
</table>

Two crews of up to 10 players. Everyone starts on the same number of stocks (4 by default). The winner of each game stays in with the stocks they have left, and a crew is out when its stocks run out.

1. Build both crews in the dock's **Crew battle** block (under **All blocks**, or add its ready-made page). Pick tags from the suggestions to bring in pronouns and mains. **Save** keeps a crew for next time.
2. Press **Start crew battle**. It replaces whatever set is on the scoreboard.
3. Press **In** to send each crew's player in. The app never picks who plays next.

Slippi does the rest. When a game ends, the winner keeps the stocks they finished on, the loser is out, and that crew sends in someone new. Each side's score is its crew's stocks left. **−** / **+** and the score hotkeys fix the stocks of whoever is in.

On stream, the scoreboard shows the player who's in with their crew's name beneath, and the side panel rotates through each crew's roster instead of player stats. Crew battles aren't reported to start.gg, and mains aren't learned from them.

---

## The overlays

### Scoreboard

<img src="docs/images/scoreboard.png" alt="Scoreboard: TRAIL Thistle (Fox) 1, Bo5, 2 CAMP Bramble (Marth) with the L mark" width="100%">

The scoreboard shows names, prefixes, pronouns, the live character and costume, scores, the round and the best-of.

- **Best-of** is set automatically: **Flex** outside top 6 (a Bo3 that becomes a Bo5 at 1–1) and **Bo5** in top 6. Change it in the dock's **Best-of rules**: the format before the switch (Flex, Bo3 or Bo5), where it switches (top 3 to top 16, or never) and the format after. The stats popup's wrap-up follows the format: Bo3 at 2 wins, Bo5 at 3, Flex at 2–0, 3–1 or 3–2.
- **[L]** goes on the grand-finals player who came from losers.
- The Scoreboard can override any of this for one set.

### Players bar

<img src="docs/images/players-bar.png" alt="Players bar: names and scores along the bottom with the tournament logo in the centre" width="100%">

The same information in a bar along the bottom, with the tournament logo above the round. It's at `/o/scoreboard/players`.

### Set stats

<img src="docs/images/set-stats.png" alt="The stats popup after game 3: Fox on the left, Marth on the right, seven stats for the game beside the set so far, a line on how it went and three callouts" width="100%">

After each game, a popup puts the game just played beside the set so far: kills, damage, openings per kill, neutral wins, the biggest punish, a few callouts and a line on how it went. Once the set is won, it wraps up the whole set.

- **Up and down.** **Stats** on the Scoreboard, the Stats popup block or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>. With **After each game** on, it comes up a few seconds after each game, so the camera gets the players' reaction first, and goes down when the next game starts.
- **Eight layouts**, from a full window to a lower third and a Condensed one that leaves the middle clear for the cam. Pick one under **Settings → Stats popup**, or leave it on **Auto** to rotate through the ones you tick.
- **Character art** is downloaded from the dock's **Settings → This PC → Art packs** in one click. Without it, the popup has no portraits and nothing else changes.
- **Singles sets loaded from start.gg only.** Doubles, crew battles and typed-in names have no stats.

The Players bar draws the popup itself, so it needs no source of its own. To use `/o/set-stats` as a separate source, put it above the bar and add `?stats=0` to the bar's URL.

### Side panel

<table>
<tr>
<td align="center"><img src="docs/images/side-panel-player.png" alt="Side panel player card: tag, character, Lucky Rank, class and region, current run and recent results" width="250"><br><sub>Player card</sub></td>
<td align="center"><img src="docs/images/side-panel-h2h.png" alt="Side panel head-to-head card: the 6–5 record, a win projection bar, and the seven most recent sets between the two players" width="250"><br><sub>Head-to-head</sub></td>
<td align="center"><img src="docs/images/side-panel.png" alt="Side panel Just Finished card: the event's most recent results" width="250"><br><sub>Just finished</sub></td>
</tr>
</table>

A 611 × 1080 panel that sits beside the webcam. The header shows the tournament name. The bottom card rotates every 20 seconds (the stats cards 25) through:

- the tournament and sponsor logos
- each player's **current run** and **recent results**
- their **head-to-head** record and latest sets
- the event's **just-finished** sets
- after a game, **Last Game** (its numbers and callouts) and, from the second game, **Set Recap**. Neither shows while the [stats popup](#set-stats) is up.

Player stats come from start.gg and need the token. Each player's full set history is downloaded once and saved, so a regular's card appears seconds after their set loads.

**With a [luckystats.gg](https://luckystats.gg) key** (`LUCKYSTATS_KEY`), the player cards also show each player's Lucky Rank, class and region, and the head-to-head adds a win projection. Anything luckystats doesn't know is simply left off.

When the combo clipper saves a clip, a pill naming the player and the combo slides in over the bottom card.

Doubles skips the player cards, head-to-head and stats cards. A [crew battle](#crew-battles) shows each crew's roster instead.

### Bracket

<img src="docs/images/bracket.png" alt="Bracket overlay showing a Top 8 with seeds, scores and character icons" width="100%">

One source with six views: **Winners · Losers · Top 8 · Top 16 · Full · Up Next**. Switch between them from the dock, and the overlay crossfades. Add `?view=top8` to a source's URL to keep it on one view.

Sets show seeds, scores and character icons. The winners' paths light up in the theme's accent colour, and a player dropping into losers gets a small tag ("from W-R2") instead of a line across the screen.

#### Big brackets are shown as pages

<img src="docs/images/bracket-page.png" alt="A page of the full bracket: winners rounds 1 and 2, split into two side-by-side halves, with three page dots under the title" width="100%">

A view that fits on screen at a readable size is shown whole, like the Top 8 above. A bigger one is never shrunk to tiny names or panned across. Instead it's cut into **pages**:

- **A page is a group of rounds**, laid out on its own so there's no empty space where later rounds would be. A tall group of rounds is split down the middle and shown side by side, like the page above. A short winners group and a short losers group can share a page.
- **Nothing is cut off.** Every page fits at a readable size (names stay around 22px or bigger), and no line inside a page runs off the edge. A 51-player bracket comes out as 4 pages.
- **Empty rounds aren't drawn** further ahead than the next one anybody is in. Finished and live sets get the room instead.
- **Tour shows the pages in turn**, starting on the one with the set on stream (or the live round). Each page stays up for 10 seconds plus half a second per set, up to 30 seconds. The dots under the title show how many pages there are and fill up as each one plays.
- **Holding a page:** tap a page in the dock, ◀ ▶, or **Action** for the page with the set being played. It stays there until you press **Tour** again.

#### Up Next

<img src="docs/images/bracket-upnext.png" alt="Up Next: six sets in a grid, each with its round, an On Stream, Live or Ready chip, both players' seeds, characters and tags, and the on-stream set's score" width="100%">

**Up Next** lists every set that's being played or ready to play, across **every pool**, so people at the venue can see who's on next. The set on stream comes first with its live score, then the other sets in progress, then the ready ones in bracket order. Each card is the bracket's own card under its round (and pool) and an **On Stream** / **Live** / **Ready** chip. A few sets are shown big; a lot are paged like the bracket.

#### Steering it from the dock

<img src="docs/images/dock-bracket.png" alt="The dock's Bracket camera: the view keys, the phase group, Tour, the page keys and Action, then the Board's arrows, zoom, Overview and minimap" width="300" align="right">

The dock's **Bracket camera** has the controls (there are no hotkeys for them):

- **The view keys** and the **phase group** (or *Follow the set on air*).
- **Pages:** **Tour**, back and forward, a key for each page, and **Action**.
- **Board:** the classic connected bracket, for when you want to point at something. The arrows move a column or a card at a time and settle on clean edges. − / + zoom between readable sizes. **Overview** shows the whole bracket at once, with the live sets glowing. Tap the **minimap** to jump to a spot. Round names stay pinned to the top as you move. The Board only moves when you press something; **Tour** goes back to the pages.

The minimap is in the dock only, so the stream stays clean.

<br clear="right">

### Casters

<img src="docs/images/casters.png" alt="Two caster name tags with microphone icons and pronouns" width="480">

One name tag per caster, showing the mic icon, prefix, tag and pronouns. `/o/casters` shows them all in a row. Add `?i=0`, `?i=1`, … to show one caster per source, so each tag can sit under that caster's cam.

### Highlights (replay scene frame)

<img src="docs/images/highlights.png" alt="Highlights frame with guides showing the clip window and two cam windows, each labelled with its position and size" width="100%">

A frame for your replay scene: a title, a clip window and two player cams. It's **decoration only**. It doesn't know which clip is playing.

The frame has to line up with your OBS sources. Instead of editing CSS, copy the numbers from OBS's **Edit Transform** into the URL:

```text
?clip=x,y,w,h        the clip window
?cam=y,w,h           both cams (they share these; only x differs)
?camx=leftX,rightX   each cam's x position
?pad=clipPad,camPad  frame thickness
```

Add **`?guides=1`** to outline each window with its size, as in the screenshot above, and compare it with OBS. Add `?animate=false` to any overlay to switch off its animation.

---

## Theme packs

A theme is one self-contained folder, so moving to a different tournament's branding doesn't mean editing every overlay.

<table>
<tr>
<td align="center"><img src="docs/images/theme-hundred-acres-panel.png" alt="Hundred Acres theme" width="200"><br><code>hundred-acres</code><br><sub>on air · fireflies</sub></td>
<td align="center"><img src="docs/images/theme-salty-suite-panel.png" alt="Salty Suite theme" width="200"><br><code>salty-suite</code><br><sub>orbs and spotlights</sub></td>
</tr>
</table>

**To switch themes:** use the dock's **Series and theme**. Every overlay fades out and reloads in the new theme.

The choice is stored in `overlays/theme.css`, a one-line file that names the active pack:

```text
overlays/theme.css                  ← one @import line naming the active pack
overlays/themes/hundred-acres/
  theme.css                         colours, fonts, the two logo URLs
  flair.css                         animated background details (optional)
  logo.png                          tournament logo
  sponsor.png                       sponsor / venue logo
  fonts/                            the brand font, stored locally
```

**To make a new theme:** copy a pack folder, change its colours and artwork, then pick it in the dock.

> [!CAUTION]
> - **Switch back afterwards.** Nothing reminds you, and the wrong branding is only obvious once you're live.
> - **When copying a pack**, the two logo URLs inside its `theme.css` contain the folder name and must be updated. Preflight fails if they don't resolve.

---

## Bair Necessities

A second tournament series with overlays of its own, not a theme pack: a wall of old CRT TVs in a 70s den, where every scene is a different TV.

<img src="docs/images/bair-den.png" alt="The den: a wood-panelled wall of old TVs, one for each scene, around a console TV with the game on it" width="100%">

**Changing the channel** pulls the camera back to the wall and pushes it into the next TV, with the game and cameras still live on them. The channels are Gameplay, Player TV, Bracket, Casters, Replay, Starting Soon and the Den itself. Change them from the dock's **Channel** block, the [hotkeys](#hotkeys) or a [Stream Deck](#stream-deck).

<img src="docs/images/bair-gameplay.png" alt="The gameplay TV: a large screen for the game, and beside it a walnut panel with the logo, both names on label tape, two player cameras, and knobs that point to each score" width="100%">

The scores, names, bracket and stats are the same ones the other overlays use. The holes marked **Game** and **Camera** are where OBS shows through.

**To use it:** pick **Bair Necessities** under the dock's **Series and theme**. Its OBS scenes are built by a script and need the [Move](https://obsproject.com/forum/resources/move.913/) plugin. To see every TV without OBS, run `node app/scripts/bair-showcase/showcase.js` and open <http://localhost:5096/>.

It hasn't run at an event yet. How it works and the OBS checklist: [docs/BAIR.md](docs/BAIR.md).

---

## Combo clipper

The app spots notable combos **while the game is being played** and saves the last 15 seconds of the **clip feed**, so the clip exists by the time the stock is over. The clip feed is an OBS scene of the game and both players' cameras with the [Source Record](https://obsproject.com/forum/resources/source-record.1285/) plugin's buffer on it, so a clip is the same clean picture whatever was on air. The app then plays the clips back on your break scene, each with its own cameras. OBS's own replay buffer isn't used. [docs/CLIP-FEED.md](docs/CLIP-FEED.md) has the details.

> [!NOTE]
> **Clips are singles only.** Slippi's stats library only computes combos for 2-player games. That's upstream and can't be worked around, and the dock tells you so.

### Setup

1. Install the **Source Record** plugin and restart OBS. Turn OBS's own replay buffer off (**Settings → Output**).
2. **OBS → Tools → WebSocket Server Settings**: turn it on, and note the port (4455) and password.
3. In the dock's **Settings → OBS**, enter the WebSocket address and the password, then press **Save connection**.
4. Build the clip feed: `cd app && node scripts/clip-feed-obs.js --list` to see your inputs' names, then `node scripts/clip-feed-obs.js --game "<input>" --cam-left "<input>" --cam-right "<input>"`. With one camera that shows both players, use `--cam-split "<input>"` in place of the two. It keeps 15 seconds, with the game's sound only.
5. Turn the clipper **on** and press **Save clip** (or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>). A clip should appear in the recent list with its file name.

> [!TIP]
> Press **Save clip** before every bracket. It checks the whole chain in one press. The same key saves a moment by hand anytime.

<details>
<summary><b>Tuning the thresholds</b></summary>

<br>

Every setting can be changed live from **Settings → Clips**, without a restart. Your changes are saved to `app/clipper-settings.json`, which is gitignored because it holds the OBS password.

| Setting | What it does |
|---|---|
| **Clip combos from** | The combo score's bar: Solid (default), Decent, Cool, Sick, Hype. |
| **Use the old limits** | Judge by min hits, min damage, a kill and the window instead. |
| **Min moves** / **Min damage** | Old limits only: how big a combo has to be to count. |
| **Require kill** | Old limits only: only clip combos that take a stock. |
| **Combo window** | Old limits only: only judge the *last* N seconds of a combo (see below). |
| **Cooldown** | The minimum gap between saves, so one exchange doesn't make five near-identical clips. |
| **Max clips per game** | A cap for blowouts. `0` means no limit. |
| **Save delay** | How long to wait after a combo is spotted, so the kill animation is in the clip. |
| **Notify side panel** | Shows the "clip saved" pill on stream. |

With the old limits, **the combo window is the setting worth understanding.** Slippi treats a combo as one long event until the victim gets back to neutral or dies, so an offstage chase can count as a single 30-second combo that's mostly empty air. Judged as a whole, it qualifies on an opening burst that has already left the buffer by the time the clip is saved.

Set a window of **8–10 seconds** (comfortably shorter than your buffer), and only the final seconds are measured. The footage that qualifies is then the footage that gets saved.

</details>

### Playing clips back

1. In your break scene, add the scene **Clip Feed · Break** (the feed script made it) under the highlights frame. It's the clip's game and both players' cameras, cut to the frame's holes, with no sound (the clips play muted).
2. In the dock's **Settings → Clips**, set **Break scene** to that scene's name and press **Save settings**.

When the break scene comes on, it plays every clip saved since the last break, oldest first. With none new, it plays the last 20.

---

## Troubleshooting

> [!TIP]
> **Start with preflight:** `cd app && node scripts/preflight.js`. It checks almost everything below and prints the fix for each failure.

| Problem | Fix |
|---|---|
| **The app closes right after starting** | `SLP_FOLDER` doesn't exist on this machine. Set it in `config.local.js`. |
| **"Port already in use"** | Usually handled for you: an older copy of the app is stopped automatically. If a *different* program is on port 5001, the app refuses to start. Free the port (`netstat -ano \| findstr :5001`, then `taskkill /PID <pid> /F`) or change `BRIDGE_PORT`, and update every OBS source to match. |
| **An OBS source is blank** | It loaded while the app was off. Refresh the source. |
| **Points go to the wrong player** | Press **Swap ports** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>). If the *names* are on the wrong sides, use **Swap sides** instead. |
| **Players have no character or pronouns** | There's no player file; the console warns about this at startup. See [the player database](#3--set-up-the-player-database-optional). |
| **An overlay has no styling or is missing a logo** | `overlays/theme.css` names a theme pack that isn't there. Preflight tells you which. |
| **Report or Start is greyed out or missing** | The dock shows why. See [Why is Report greyed out, or missing?](#reporting-to-startgg) |
| **The side panel has no player cards** | They need `STARTGG_TOKEN`. A player's first set can take a minute while their history downloads. Lucky Rank and the win projection also need `LUCKYSTATS_KEY`. |
| **No clips are saved** | Most likely causes, in order: it's a doubles set, the clip feed isn't recording (What gets clipped says why), or the thresholds are too high. **Save clip** tells an OBS problem apart from a threshold problem. |
| **Clips start partway through the combo** | The clip feed's buffer is shorter than 15 seconds. Run the clip feed script again: it sets 15. |
| **The highlights frame doesn't line up** | Add `?guides=1` and compare the labels with OBS's Edit Transform values. |
| **OFF AIR on the Scoreboard** | You're on the tab of a Wii that isn't on stream. The tab marked **On air** is the one viewers see. |
| **"… is on the network and nothing is connected to it"** | Press **Connect** on that Wii in the Slippi Launcher's Console Mirror. |
| **Hands-off is on and nothing is scored** | Press **Start tournament** at the top of the dock. Before it, only a set you load yourself is scored. |
| **Hands-off didn't report a set** | The line under the Scoreboard says why. Check the score and press **Report**. |
| **A warm-up game was scored** | Take it back with **−** (or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>1</kbd>/<kbd>2</kbd>). The warm-up cutoff is at the top of `app/lib/handwarmer.js`. |

During an event, [docs/TOURNAMENT-DAY.md](docs/TOURNAMENT-DAY.md) has what to press for each fault.

---

## For developers

### How it fits together

```text
Slippi Desktop App ──► live .slp files, a folder per Wii
                              │  (checked every 500 ms)
                              ▼
          ┌────────────────── app/ ──────────────────┐     start.bat
          │  game reading · scoreboard · player DB   │
          │  start.gg (event, sets, report, stats)   │◄──► start.gg
          │  OBS (Wiis on stream, clips, health)     │◄──► OBS
          └──────────────┬──────────────┬────────────┘
                         ▼              ▼
              /o/…  OBS overlays    /dock  operator panel, Stream Deck
```

Everything is served from one port (**5001** by default).

### What's in the repo

| Path | What it is |
|---|---|
| [`app/`](app/) | The app: game reading, the scoreboard, start.gg, the player DB, OBS, and the dock (`public/dock/`). |
| [`overlays/`](overlays/) | Every OBS page, the theme packs, and the character icons. Served at `/o/`. |
| [`streamdeck/`](streamdeck/) | The Stream Deck plugin, Slippi Dock, and its two profiles. |
| [`tests/`](tests/) | `node tests/run.js`. No framework, nothing to install. See [tests/README.md](tests/README.md). |
| [`docs/`](docs/) | The longer guides, the designs and the research. |
| `start.bat` | Starts the app, and installs dependencies on the first run. |

### Further reading

- **Running a stream:** [Tournament day](docs/TOURNAMENT-DAY.md) (the checks before doors, and what to press for each fault), [Hands-off sets](docs/HANDS-OFF.md), [One to four Wiis](docs/SEVERAL-WIIS.md), [Stream Deck](docs/STREAM-DECK.md).
- **Setting up:** [Fresh install](docs/FRESH-INSTALL.md), [OBS and its plugins](docs/OBS.md), [a Wii's network](docs/WII.md).
- **Changing the code:** start with [CLAUDE.md](CLAUDE.md), the architecture and the rules that aren't obvious from the code, then [Testing](docs/TESTING.md).

**[docs/README.md](docs/README.md) lists every guide**, the designs behind the bigger features, and the research notes.
