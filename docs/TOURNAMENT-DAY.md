# Tournament day

What to check before doors, and what to press when something breaks. For either series: what's only for one says so.

**When something looks wrong, look at the top of the dock first.** Most faults show there as a line that says what's wrong, many with a key that fixes it.

## Before doors

1. **Start the app, then OBS.** `start.bat`, wait for the dock's address, then open OBS. Leave the app's window open all night.
2. **Match OBS to the series.** In OBS, Scene Collection → **MeleeTournament(HundredAcres)** or **BairSceneCollection**. In the dock, press the series' name at the top left → On stream → the same one.
3. **Plug in every camera, start Melee on the Wii and check it's connected.** The app does that by itself: the dock's **Wii** light is green. Keep the Slippi Launcher closed, except for Bair, which shows its mirror: tick **Use the Slippi Launcher instead** (Settings → Wii), then press **Connect** and **Mirror** in it. Then run the check. It names anything missing:

   ```powershell
   node app/scripts/preflight.js
   ```

4. **On Prep:** press **Singles** or **Doubles** in Tonight's event, and check the **Best-of rules** are tonight's format.
5. **OBS health**, on the same page: **Watch** is on, and **Game audio** (Settings → OBS) names the input the game's sound comes from.
6. **Go through the stream once.** Bair: press every channel, Ctrl+Alt+3, 4, 5, 6, 1, 2, 0. Hundred Acres: click through the scenes in OBS.
7. **Play one game on the stream setup.** The score goes up by itself, you can hear the game, and the player cameras move. Hundred Acres: the player camera comes on after the game.
8. **Press Save clip** and see it listed under the key.
9. **Clear the dock's problem lines.** "Not streaming" is the only one that should be left.

**With more than one Wii** (Hundred Acres):

1. Check **Use** is on for every Wii you'll run (Settings → Wii), each on **Hands-off**, **By hand** or **Friendlies**, and the **Wii** light is green.
2. Play a game on each: its tab at the top of the dock shows the game live, then the score.
3. Put each one you'll show on stream once, listen to it, and put Main back.
4. Decide whether **Auto** picks what's on stream ([what it does](SEVERAL-WIIS.md#auto-overlay)). It's off until you press it.

**To leave it running by itself** ([HANDS-OFF.md](HANDS-OFF.md)): check you're logged in to LuckyStats, then turn **Hands-off** on for each Wii. **When matches are called, press Start tournament** at the top of the dock: until then no game is scored, and after it every game counts as a match. Make a Wii that's done with matches a **Friendlies** setup.

## If it breaks

### The picture

| What you see | Do this |
|---|---|
| **A camera is black, frozen or shows "No Video"** | Press **Restart** on its line. Still bad: check the camera is on and its HDMI and USB cables are in, then Restart again. |
| **The game is black or stuck** | Press **Restart** on its line. Still bad: check the Slippi Launcher's mirror window is open and connected to the Wii. |
| **"…'s player can't run"** | The line says why. Press **Try again**. Still bad: Settings → Wii, tick **Use the Slippi Launcher instead**, then press **Connect** and **Mirror** on every Wii in the Launcher. |
| **The game is black or stuck, with no mirror window** | Press **Restart its player** on its line: the game is back in up to 20 seconds. No line: check the Wii is connected (the **Wii** light). |
| **"No Video" bars where the game goes, between games** (Bair) | The capture card (`GameHDMI`) has no signal: check the console's HDMI cable into it. Games still show, off the mirror. |
| **The game or cameras show with no TV around them** | Press **Show it**: the overlay was switched off in OBS. |
| **An overlay is blank** | Wait a minute: the app refreshes it by itself, up to three times. Or press **Refresh** on its line. |
| **An overlay looks wrong or stuck** | OBS health → **Reload every overlay**. The one on air blinks off for a moment. |
| **Wrong cameras in the TVs** | **Reload every overlay** sets them again too. |

### The channels

| What you see | Do this |
|---|---|
| **The Player TV jumps to Gameplay by itself** | **Follow the game** is on at the end of the Channel block, and a game is live. Turn it off to keep the Player TV up. |
| **One channel key is grey** | OBS doesn't have that channel's scene. The others still work. Between sets, run `node app/scripts/bair-obs.js` to make it again. |
| **Every channel key is grey or gone** | The problem line says why: OBS isn't connected, the wrong scene collection is open, or the app is set to Hundred Acres (press **Switch to Bair**). |
| **The channel stopped halfway** | Press **Put … on air** or **Try again** on its line. |
| **Channels fade instead of zooming** | OBS has no **Bair Move** transition. Nothing is broken; leave it until after. |
| **Nothing in the dock works** | Click the scene in OBS yourself: **Bair Gameplay**, **Bair Bracket**, and so on. They work without the app. |

### The score

| What you see | Do this |
|---|---|
| **A game wasn't counted** | Press **+** on the winner's side. |
| **The point went to the wrong player** | Press **Swap ports**, then **Swap them** when it asks about the games already scored. |
| **Names are on the wrong sides** | Press **Swap sides**. The score moves with them. |
| **You loaded or cleared the wrong set** | **Undo**, at the bottom of the dock for 8 seconds. Too late for that: load the right set and put its score back with **+**. Neither one reports by itself: if the set was won, press **Report**. |
| **No game is ever counted** | The **Slippi** light is dark during a game: the mirror isn't running, or it saves to another folder than the one in the dock's Settings → Accounts. Score with **+** and **−** meanwhile. |

### Hands-off

**On a doubles night, set the best-of first** (Settings → Best-of rules, Doubles): from which sets on it's Bo5. Hands-off reports a set the moment it's won by that rule. If it says Bo3 for the winners and losers finals, those two wait for **Report** at 2–0 or 2–1, since about half of them have been Bo5.

| What you see | Do this |
|---|---|
| **"Which set is this?"** | Tap the set. Not there: **Another set…**. Not a set at all: **Friendlies**. It keeps scoring either way. |
| **"Who played Fox + Marth on port 1?"** | Doubles: tap the team that was on that port. |
| **"Is it still …?"** | **Yes, same set** if they just changed characters or ports, **No, a new one** if others sat down. |
| **"Couldn't take the score off …"** | The app put a score on a set that turned out to be the wrong one, and start.gg wouldn't let it take it back. Reset that set on start.gg. |
| **It named or reported the wrong set** | **Wrong set**, on the Scoreboard or in Stream sets, before the next round is played on that result. Then tap the right one. |
| **Hands-off is on and nothing is scored** | Press **Start tournament**, at the top. The game being played counts. |
| **It says friendlies, but it's a set** | **It's a set**. The games it skipped are scored too. |
| **Sets under Waiting for a name** | Tap the set each one was. It's reported then, not before. |
| **"Not reported by itself"** | The line says why. Check the score and press **Report**. |
| **"A long break between two games, so one may be missing"**, **"Nothing was connected to this Wii for a while"** | Ask the players the score. Add a missing game with **+**, then **Report**. |
| **"Not reported yet"** | start.gg didn't take it. It tries again every minute. |
| **Games aren't being scored at all** | Four people are playing on a singles night, or two on a doubles one: those are left alone. Load the event being played, or load the set by hand. |
| **You want it to stop** | Press **Hands-off**. The scoreboard stays as it is. |

### More than one Wii

| What you see | Do this |
|---|---|
| **"… is on the network and nothing is connected to it"** | The app is connecting to it: give it a few seconds. With the Slippi Launcher, press **Connect** on it there. |
| **"Another program has …'s Wii"** | Quit the Slippi Launcher: a Wii takes one connection. The app connects by itself a few seconds later. |
| **A game freezes for a moment, then hurries**, or **"… reached this PC late"** under the Wiis | That Wii's network, not the PC: push its cable in at both ends, then change the cable, then its USB network adapter. Both Wiis at once: the switch they share. |
| **A Wii isn't listed in Settings → Wii** | Look at **Wii network** under it: [A Wii that isn't found](WII.md#a-wii-that-isnt-found). |
| **The Wii light is red or amber** | Its tooltip says which Wii and why. "Refused": start Melee again on it. "No answer": check it's on and its network cable. It connects by itself. |
| **OFF AIR on the Scoreboard** | You're changing a Wii that isn't on stream. Tap the tab marked **On air** to change the one that is. |
| **"… mirror isn't open, so its game would be black on stream"** | Slippi Launcher → Console Mirror → **Mirror** on that Wii, then press its On stream key again. |
| **"OBS stopped partway to …"**, **"OBS isn't showing … right"** | It tries again by itself every few seconds. In a hurry: **Try again** on its line. Still bad: in OBS's `GameScene`, show that Wii's picture and sound and hide the others'. |
| **"… isn't ready to go on stream"** | That Wii's picture is black or frozen while it's playing: close its mirror and open it again before you put it on. |
| **"OBS didn't cut to …"** | The Wii is on, but OBS stayed on the scene it had. Press the same key again, or pick the scene in OBS. |
| **You want the overlay to follow the games** | **Auto**, at the end of the On stream keys: every Wii with a set being played is shown, one by itself or up to four together. Friendlies setups and closed mirrors are left out. Pressing a Wii's own key turns it off. |
| **A score card where a small game was** | That Wii is between games, or its mirror is closed. The picture comes back with its next game. |
| **Auto is on and a set isn't shown** | The line under the keys says why. Nothing there: its mirror is closed, it has no set on its scoreboard, or it started under 10 seconds ago. |
| **The player camera doesn't come on between games** | Settings → OBS → **Scene switcher**: **Player camera between games** is on, and the line under it names nothing in its way. It only moves between `Game` and `Player`, with one Wii on stream. |
| **The player camera is gone**, and the side panel is tall | That Wii is on with **No cam**. Press its own On stream key. |
| **"OBS has no picture of it"**, **"no scene for several yet"**, **"isn't set up to go without the camera yet"**, **"isn't set up for it"** | Between sets: `node app/scripts/side-setup-obs.js` with the Hundred Acres collection open. |
| **A Stream Deck key says "No mirror. Sure?"** | That Wii's mirror is closed, so its game would be black. Open the mirror first, or press again within 3 seconds to put it on anyway. |
| **"The dock is on … now, so nothing was changed"** | Somebody changed the tab as you pressed. Check which tab is open and press again. |
| **A question with another Wii's name on it** | Answer it there: it goes to that Wii, and your tab stays. |
| **Friendlies are about to be played on a Wii** | Its tab → **Friendlies** (under More keys). Nothing is scored or reported, and it can still go on stream, with no names. **Back to sets** before its next set. |
| **"That set is on side"** | It's already on that Wii's scoreboard. Clear it there first if it's the wrong one. |

### OBS and the app

| What you see | Do this |
|---|---|
| **"OBS isn't answering"** | Look at OBS. If it's stuck, end it in Task Manager and open it again, then **start the stream again**. The app reconnects by itself. |
| **OBS freezes as you close it** | Is [Close guard](OBS.md#close-guard) installed? Without it, close OBS from the dock: **Close OBS** (its own block, on Wrap up). If it's frozen already, end it in Task Manager (its scenes are saved) and pick **Normal Mode** next time. |
| **OBS crashed** | Open it again and start the stream. |
| **OBS gets slower through the night, its memory climbing** | An Audio Monitor filter is set to a device that isn't plugged in. Turn that filter off, and restart OBS between sets ([why](OBS.md#what-has-gone-wrong)). |
| **The app crashed** | Nothing: it starts again by itself in a few seconds, with the score kept. |
| **The app's window was closed** | Run `start.bat`. The score is kept and the overlays reconnect. |
| **The app says it stopped** | Its window says why. Fix that and run `start.bat`. |
| **The PC restarted** | App first, then OBS, then start the stream. |

### The dock

| What you see | Do this |
|---|---|
| **You don't know what a key does** | **What's this?**, then tap it. It explains instead of pressing, until **Done**. |
| **Something isn't on the page** | **All blocks** has every block and opens it over the page. |
| **The pages are a mess** | **Edit pages → Pages → Earlier saves** brings back an older set, and **Go back to the original pages** the ones it came with. |
| **"Another device saved these pages"** | Someone else changed them while you were editing. **Take theirs** if you're not sure. |
| **It changes page by itself** | Follow is on for this device: turn it off in **Settings → This device**. |
| **Keys are too small, or too big** | **Settings → This device → Size**. |
| **Striped red bar, or the lights are dim** | The dock has lost the app. Look at the app's window; it reconnects by itself. |

### Sound and internet

| What you see | Do this |
|---|---|
| **The game is silent or muted** | The line names the input. Unmute it in OBS's mixer, or check the capture card's cable. |
| **Dropping frames** | Lower the bitrate in OBS → Settings → Output. OBS may need the stream stopped to change it, so do it between sets. |
| **The internet is out** | The score, overlays and recording keep working. Type the names in on the Scoreboard. Report the sets once it's back. |
| **start.gg is down, or Report fails** | Report the set on start.gg from a phone. Nothing on stream depends on it. |

### Clips

| What you see | Do this |
|---|---|
| **No clips are saving** | What gets clipped says why. The usual cause is the clip feed's buffer being off. |
| **A clip is stuck** | Wait about 10 seconds: the app skips a clip that won't play. Or press next (Ctrl+Shift+.). |

## If Bair itself is the problem

Go back to the Hundred Acres scenes. It takes the stream off Bair for the night, but everything else carries on:

1. OBS → Scene Collection → **MeleeTournament(HundredAcres)**. Do this off air if you can: the picture cuts while it loads.
2. In the dock, press the series' name at the top left → On stream → **Hundred Acres**.

## Afterwards

Close OBS with **Close OBS** (on Wrap up), before the app's window. OBS's own X can freeze it where [Close guard](OBS.md#close-guard) isn't installed.

Everything the app printed is in `app/data/logs/`, one file a day, the last 14 days. A line marked `!!` is an error. That's the first place to look for why a game wasn't counted or the app went down.
