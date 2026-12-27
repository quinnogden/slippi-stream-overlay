# Running one to four Wiis

Main and up to three more Wiis can each run their own bracket sets: the app reads each one's games, keeps its score, reports its set and uploads its replays. Any of them can go on stream, by itself or two to four at once.

**Hundred Acres only.** With Bair Necessities on, there's Main and nothing else. With only Main added, the dock has no tabs or **On stream** keys. **Friendlies** and the player camera between games work with Main alone.

| You want to… | Go to |
|---|---|
| Add a Wii | [Adding a Wii](#adding-a-wii) |
| Have the sets named and reported by themselves | [HANDS-OFF.md](HANDS-OFF.md) |
| Use a Wii for friendlies | [Friendlies](#friendlies) |
| Put a Wii, or several, on stream | [Putting a Wii on stream](#putting-a-wii-on-stream) |
| Have the stream follow the sets being played | [What changes by itself](#what-changes-by-itself) |
| Fix something mid-event | [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md#more-than-one-wii) |
| Set up a Wii's network | [WII.md](WII.md) |

## How it fits together

- **The app connects to every Wii you use**, and [our own player](#with-our-own-wii-player) draws its games. The Slippi Launcher and its mirror can do both instead ([how to go back to them](WII.md#using-the-slippi-launcher-instead)).
- **Each Wii has a tab in the dock.** The open tab is the one the dock, the hotkeys and the Stream Deck change. It has nothing to do with what viewers see: that's the **On stream** keys under the tabs.
- **A Wii in the background costs little.** Its games and score are followed, and its set is reported and uploaded. Player stats, the stats popup and clips are only for a Wii that's on stream by itself.
- **A nickname is how everything tells Wiis apart**: the folder of games, the mirror window's title and what the Wii says on the network. No two Wiis can share one, and the dock refuses it.

## Adding a Wii

1. Give the Wii a nickname of its own (`side`, `side2`, `side3`) with slippi-wiiconf, and plug it into the switch.
2. Start Melee on it. Within 10 seconds it's listed under **Settings → Wii → Wiis**.
3. Turn on **Use** on its row. The app connects to it, now and every time it's on, and gives it a tab. The first Wii you turn on is Main. It scores from its next game, with hands-off on if Main's is.
4. To show it on stream, [set OBS up](#setting-obs-up) once more.

Each Wii in use has three keys there. One is lit:

| Key | What it does |
|---|---|
| **Hands-off** | Names, reports and clears this Wii's sets by itself ([HANDS-OFF.md](HANDS-OFF.md)). |
| **By hand** | Its games are scored on the set you load. |
| **Friendlies** | Ignores this Wii's games (below). |

**Turning Use off** takes its tab off the dock and lets the Wii go. Its game files stay, and its sets waiting for a name go to Main's list. It asks first when a set on it hasn't been reported. Put another Wii on stream first if this one is on.

**A Wii that isn't listed**: [WII.md](WII.md#a-wii-that-isnt-found).

**A start.gg station:** when the TOs put a set at a station, that set can be the first choice for the Wii there. It has no field in the dock: set `station` with `/api/setups/update` ([BRIDGE-API.md](BRIDGE-API.md)).

## Friendlies

Press **Friendlies** on a Wii's tab, or on its row in Settings → Wii. Main can be one too.

- Its games aren't scored, named, reported, clipped or uploaded.
- It can still go on stream. The overlays say "Friendlies" and show no names, characters or score.
- **Auto** never puts it on stream.
- A set on it that hasn't been reported is asked about first.
- **Back to sets** starts scoring again with its next game. The choice is kept over a restart.

## Putting a Wii on stream

### Setting OBS up

Do this once, with the Hundred Acres collection open, and again after adding a Wii.

1. In OBS, **Scene Collection → Export**. That's your way back.
2. List what the script would change:

   ```powershell
   node app/scripts/side-setup-obs.js --dry-run
   ```

3. Make the changes:

   ```powershell
   node app/scripts/side-setup-obs.js
   ```

4. Put each Wii on stream once and listen to it, Main included. Main's sound moves off its picture onto an item of its own, "Slippi · Sound", with the same volume and filters. **Check that copy's Audio Monitor filter:** it's what plays Main's game on the venue's TV, and it has to be off whenever the TV isn't plugged in, or OBS slowly fills up its memory ([OBS.md](OBS.md#what-has-gone-wrong)). The other Wiis don't get the filter.

The script takes nothing out, and running it again is safe. It remembers its names for each scene collection in `app/data/side-setup-obs.json`. In a collection it never ran on, only Main can be on stream.

### One Wii

Press its **On stream** key. The stats popup comes down, OBS changes to that Wii's picture and sound, every overlay changes to its set, its tab opens, and OBS cuts to `Game`.

- **If OBS refuses**, the Wii that was on stays on, whole.
- **If its mirror is closed**, it asks first: the game would be black.
- **No clip is saved for 15 seconds after a change**, because the buffer still holds the other game.

### A Wii in another room: No cam

**No cam**, beside a side's own key, shows it without the player camera. The side panel closes over the gap with taller cards, and the names bar goes. Any **On stream** key brings the camera back, that Wii's own included. Main always has the camera.

- In `Game`, the camera goes about 2.5s after the press, once the panel has covered it.
- A clip saved then has black where the cameras would be.
- **"OBS isn't set up to go without the camera yet"**: run the script again. It looks for `PlayerCamScene` and `PlayerTSH`; `--player`, `--camera` and `--players-bar` name others.

### Two to four at once: Several

<img src="images/several-wiis.png" alt="Three Wiis on stream: one big game with its names and score under it, and two smaller ones beside it, one of them a score card with no picture" width="100%">

1. Press **Several**, after the Wiis' keys. A line opens with every Wii on it.
2. Tap the ones to show, and press **Big** beside the main one.
3. Press **Show them**. OBS cuts to the scene `Multi`.

While it's up, each press on that line changes the stream straight away. An **On stream** key goes back to one Wii.

- **Only the big one is heard.**
- **A Wii with its mirror closed has a score card** in place of its game, so four sets can be shown while the PC draws one. So does one between games, whose mirror is black. The card waits up to 2 seconds for the mirror to catch up. With our own player (below) it goes by the picture: the card fades in over the game's last one, and goes once the next game has one.
- There's no player camera, stats popup, player stats or clips while several are on.
- **"OBS has no scene for several yet"**: run the script again.

### From the Stream Deck and hotkeys

With several on stream the deck goes to its **Several** page: each Wii's big and small key with its score, **All Wiis** / **Just** the big one, and **Auto overlay**. From any other page, **More ▸** puts one Wii on, or all of them. There are keys for no camera and for each tab too, to place yourself ([STREAM-DECK.md](STREAM-DECK.md#more-than-one-wii)). The hotkeys `airMain`, `airSide`, `airSide2` and `airSide3` have no keys until you set them in `HOTKEYS` (`app/config.local.js`).

## What changes by itself

The app's own scene switcher, which replaced the Advanced Scene Switcher plugin ([OBS.md](OBS.md)). Both switches are in **Settings → OBS → Scene switcher**. It only ever leaves `Game`, `Player` and `Multi`, so on a break or the bracket it does nothing.

### Player camera between games

On to start with. OBS goes from `Game` to `Player` about a second after a game is over, and back about a second after the next one starts.

- It goes by the picture, so it works for a friendlies setup too: black for 0.7s with no game on, or 2.5s during one.
- **With our own player, black is never seen**: it goes to `Player` as the game's picture ends, over the last one, and a Wii put on with no game on goes straight there.
- It needs one Wii on stream. One shown with **No cam** goes to `Player` too, still without the camera: that's where its stats popup is.
- **The transition is OBS's own** for that change: the Move into `Game`, a fade back. While one is running, nothing else is asked for.
- **While Advanced Scene Switcher is loaded in OBS, it does nothing.** Two switchers would race.

### Auto overlay

Off to start with: the **Auto** key, last of the On stream keys. The Wiis on stream are then the ones with a set being played: one by itself, or two to four together with Main the big one.

| | |
|---|---|
| **What counts** | A game that's been going 4 seconds, on a set not reported yet, on a Wii whose mirror is open. Main doesn't need names. |
| **What doesn't** | A friendlies setup, and a closed mirror. Opening a mirror is how you say you want that Wii shown. |
| **Between games** | A Wii stays for 30 seconds, or 10 once its set is won. |
| **How often** | At least 8 seconds between changes, and not over the stats popup, for up to a minute. |
| **With nobody playing** | Nothing changes for 3 minutes. Then it's Main's player camera. |
| **A side by itself** | Goes on with no camera, since the camera points at Main's players, unless you last put it on with one. |
| **After a break or the bracket** | Go back to `Game`: with several on, OBS then goes on to `Multi` by itself. |
| **Turning it off** | Press **Auto** again, or any Wii's key: what you pick stays. |

It comes before the player camera: when Main's game ends and another set is being played, that set goes on. It never changes the open tab. With several on there are no clips or player stats, as when you put them on yourself.

### With our own Wii player

Every Wii in use is drawn by our own player, whose picture doesn't judder, once it's set up on the PC ([how](WII.md#our-own-player-libconsoleplayersjs)). A Wii OBS has no source for yet is scored all the same, and the dock says it has no picture: [set OBS up](#setting-obs-up) again, then turn it off and on. In OBS its picture is a `wii_player` source in place of a window capture:

- There's no window, so there's no mirror to be closed. That Wii always counts as one that can be shown.
- Each Wii has two more sources, made by `side-setup-obs.js`: "Wii player side", its picture, and "Wii player side · Sound", which only the big one has on. The app points both at the Wii's nickname, and the mirror's stay off.
- A side is shown half a second behind its Wii, so late frames don't show ([why](WII.md#our-own-player-libconsoleplayersjs)). With the player camera on it, that's half a second behind the players too.
- A Wii that has just been turned over is black while its player catches up, up to 20 seconds late in a game, so the dock asks first when viewers would see that.

**What OBS refuses is tried again:** a cut after 5s, a change after 15s, and a change left half done every 3s until it's right.

## Limits

- **One start.gg event at a time, for every Wii.** Two Wiis can't run singles and doubles at once.
- **No set, and no player, is on two Wiis.** The dock says which Wii has it.
- **Four real Wiis at once hasn't been tried.** Two were, and four stand-ins with real mirrors (2026-12-24) and on the app's own link (2026-12-26). The Launcher's source shows no limit.
- **The PC's load on a real stream hasn't been measured.** With four mirrors playing, the clip buffer on and OBS recording, it held 60 fps with no frame lost: GPU 46%, CPU 20%. Score cards are the way out if it struggles.

## Before an event

```powershell
node app/scripts/preflight.js
```

It checks each Wii's folder and nickname, and that OBS still has everything the script made. Then follow [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md#before-doors).

## For whoever changes it

The rules are in [CLAUDE.md](../CLAUDE.md) ("The setups"), the routes and state in [BRIDGE-API.md](BRIDGE-API.md), and the reasons in [the design](superpowers/specs/2026-12-23-side-setup-design.md).

| File | What |
|---|---|
| `app/lib/setups/setups.js` | The list of Wiis; what's on air, what's beside it and the open tab |
| `app/lib/setups/create-setup.js`, `side-store.js` | One Wii's own half of the app, and its scoreboard |
| `app/lib/setups/manage.js` | The Use switch, adding, removing, friendlies, stations |
| `app/lib/setups/on-air.js` | The only way a Wii goes on stream |
| `app/lib/setups/multi.js`, `overlays/multi/` | Several at once. OBS and the page share the places in `geometry.js` |
| `app/lib/setups/scene-switcher.js` | What changes by itself |
| `app/lib/console/mirrors.js` | Which mirrors are open: their window titles, read every 5s and only with more than one Wii |
| `app/lib/console/players.js` | Our own player: starts one for each Wii that uses it |
| `app/scripts/side-setup-obs.js`, `side-setup-check.js` | The OBS script, and preflight's look at it |

`tests/setups.test.js` and `tests/on-air.test.js` cover it, the second against a stand-in OBS.
