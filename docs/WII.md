# The Wiis: the network card and the app's Wii link

**The stream's mirror is the Slippi Launcher's console mirror** (the owner, 2026-12-10). It connects to the stream Wii, writes the live `.slp` files into `SLP_FOLDER`, and its playback Dolphin (or a capture card) carries the game in OBS. The app reads those files, as it always has.

Two blocks under **Settings → Wii** deal with the Wiis themselves:

- **Wii network**: which setup the stream Wii is on today and the fixed address to give it. It's how to troubleshoot a Wii the Launcher can't reach. It never connects to a Wii.
- **Wiis** (the app's own Wii link): the app connects to the Wiis itself, writes each one's games into a folder of its own, and scores the one on air. **Off until it's turned on**, and off it changes nothing. It's kept for running two Wii streams at once later. While it's on, the Launcher can't reach a Wii the app holds.

The research behind both is [research/wii-networking-and-slippi-mirroring.md](research/wii-networking-and-slippi-mirroring.md): Nintendont's, slippi-js's and the Launcher's source, jmlee337's and sticks-stuff's tools, and Wii network homebrew.

## Facts that hold whichever program connects

- **Slippi Nintendont takes exactly one client per Wii** (confirmed from its source, 2026-12-09: one client slot, `listen(…, 1)`, no `accept()` while a client is connected, in `kernel/SlippiNetwork.c`). A second client gets as far as the TCP connect, then waits in a backlog of one with no handshake reply and times out. So the Launcher and the app's link never point at the same Wii, and a relay is the only way a second program hears one.
- **A Wii stops broadcasting `SLIP_READY` while it has a client.** The broadcast (UDP 20582, 48 bytes every 10s: the hardware address and the console's nickname) only says a Wii is free.
- **The broadcast's hardware address is the Wii's built-in Wi-Fi address, even on a USB adapter** (seen 2026-12-09: d8:6b:f7:… announced while the adapter answered the network as 8c:ae:4c:…). It's a stable name for the Wii, but a router reservation, or finding the Wii in an ARP table, needs the adapter's address.
- **The network.** The Wiis and the stream PC share a wired segment with one source of addresses: Windows ICS or static addresses, never a second DHCP server. For one Wii, the direct cable (ICS). For two or three, an unmanaged switch. Each Wii has a fixed address. The one-client limit and a Wii's address moving are the likeliest causes of the past failures through a switch (inferred from the server code, not reproduced). Wi-Fi works, but only as the fallback.
- **The firewall.** Hearing a Wii's broadcast needs Node.js allowed inbound on the profile the Wii's adapter has, and ICS or unidentified networks can come up Public. Allow Node.js on Private *and* Public; preflight checks it. Connecting to a Wii is outbound and needs no rule.

## Setting up a Wii with a GameCube controller only

- First a BootMii NAND backup, kept off the SD card.
- The network set with **Wii Network Tools** (loopj, v0.2.0), with "Use" pressed on the slot. It ran on the owner's Wii with only a GameCube controller (2026-12-09): a slot saved, Slippi Nintendont booted on it, and the PC connected and read live data at once. It edits all three System Menu connections from a GC pad and saves through IOS's own checked path. WNPV 1.6.1 is the fallback. slippi-wiiconf can't do this: its network screen never saves anything.
- A fixed address from **Settings → Wii → Wii network**: one connection slot for the direct cable (always 192.168.137.50) and one for the switch (the card's pick for that network), and "Use" on today's.
- The nickname set with slippi-wiiconf.
- "Slippi Networking: Yes" in Slippi Nintendont's settings. **Never run jmlee337's Auto Config over the card**: it writes its settings with networking off.
- An exFAT USB stick in the stream Wii keeps a second copy of every replay. Nintendont writes it from the same buffer while it streams.

## The Wii network card (`lib/console/wii-network.js`)

**Settings → Wii → Wii network** says which setup the stream Wii is on today, **Direct cable** (this PC shares its connection over the cable with Windows ICS, always 192.168.137.1) or **Through a switch** (the venue's router), and the static address to type into that setup's connection slot in Wii Network Tools. The cable's is always 192.168.137.50. The switch's is picked from a scan of that day's network and remembered per network (`app/data/wii-network.json`). It also warns when the Wii is somewhere this PC can't reach, when another device has taken its address, or when the Slippi Launcher's console mirror points at an old address.

- **It never connects to a Wii.** It only listens for Nintendont's `SLIP_READY` broadcast (UDP 20582, `reuseAddr`, like the Launcher's scanner). A Wii takes one client, and the Launcher is that client. A Wii that goes quiet has a client or is off.
- **`net-plan.js` is pure** (the pick, the network's key, the notes) and `tests/wii-network.test.js` pins it. `net-probe.js` reads the adapters through WMI (`Win32_NetworkAdapterConfiguration`, because Node has no router or DNS) and finds the addresses in use with an ARP sweep (a UDP datagram to each address, then `arp -a -N`). That catches devices that ignore pings.
- **A network is keyed by its subnet and its router's hardware address**, so two venues both on 192.168.1.x get their own addresses. **A pick needs that network's own sweep**: until it has finished, the card shows no address.
- **The Wii's address on the network is whatever answers at the address it announced from**: the broadcast names the built-in Wi-Fi hardware address, the wire the adapter's (see Facts above), so a router reservation needs the adapter's address.

## The Wii link (`lib/console/`)

Built 2026-12-09/10. On a real Wii (quinn, Nintendont 1.13.3, 2026-12-10) it connected, wrote each game whole and scored it.

- **slippi-js 9.1.3**, loaded through one module (`lib/slippi.js`, its Node entry): `ConsoleConnection` (port 51441) and `SlpFileWriter`, the pieces the Launcher uses.
- **`wii-client.js`** is one connection to one Wii. It tells **refused** (Nintendont isn't listening: Melee not booted, Slippi Networking off, or its server gave up after 10 failed starts, so restart Melee), **unreachable**, **busy** (another program holds it: the connect succeeds but nothing greets) and **quiet** apart. Its health comes from the app's own timers, not `ConsoleConnection`'s status, which can stay on "Connecting" forever after a drop. **One connection per Wii for the app's whole run**, so a reconnect resumes from its cursor with no gap. A new connection (an app restart) starts from the current game's beginning, so a restart mid-game still gives a whole file while the game fits in the Wii's 3 MiB buffer (roughly a minute at the worst; arithmetic, not measured). A client that falls further behind is jumped ahead, and the Wii's row says that game's replay has a gap.
- **`wii-link.js`** runs the Wiis, saved in `app/data/consoles.json`. A remembered Wii is found by its broadcast's hardware address, so one whose IP moved is still found, and connected when it's heard. **Disconnect sticks** until Connect, so the app never quietly retakes a Wii someone freed. Each Wii's games go to `<WII_FOLDER>/<its name>/` (`WII_FOLDER` defaults to "Slippi Wii" in the home folder; keep it off OneDrive). **One Wii is on air**: `game-source.js` follows its folder (`setFolder`), and files already there at a switch are ignored, so scoring starts with its next game. Off-air Wiis' games stay on disk, where nothing reads them. Link off, the game source goes back to `SLP_FOLDER`.
- **`wii-relay.js`**, off by default (Settings → Wii → Wiis): for each connected Wii, a TCP server on 53741 + its index passes the console's bytes on, the way the Launcher's `console_relay.ts` does, so Clippi, slp-realtime or a TO's viewer read it unchanged: raw `.slp` bytes, the whole current game for a new listener then live bytes, cleared at each game end, `setNoDelay` and a 20s client timeout, bound to `127.0.0.1` unless "…and to other PCs" is on.
- **The dock**: Settings → Wii → Wiis (the link's switch, each Wii's row with On air, Connect or Disconnect and Forget, add by address, the relay's two switches) and a **Wii** light in the header, shown only with the link on.
- **Testing**: `app/scripts/fake-wii.js` plays a `.slp` out over Nintendont's protocol, one client at a time, with `SLIP_READY`. `tests/wii-link.test.js` runs the link against it.
- **Preflight's "wii link" section** says whether the link is on, which Wiis, where their games go, and whether the firewall lets the Wiis be heard.

## More than one Wii (`lib/setups/`)

Main and up to three more, each running its own sets ([the design](superpowers/specs/2026-12-23-side-setup-design.md)). The Slippi Launcher connects to every one of them; the app's own link stays off.

**To add a Wii:**

1. Give it its own nickname (`side`, `side2`, `side3`) with slippi-wiiconf, and plug it into the switch.
2. Add it in the Slippi Launcher's Console Mirror and press **Connect**. That alone writes its games, to a folder named after the nickname. **Mirror** is only for a Wii you want to show on stream.
3. In the dock, **Settings → Wii → Side setups**: **Find it**, then **Add this Wii**. It scores from its next game.

- **A nickname is how everything tells Wiis apart**: the folder, the mirror's window title (`… | HLE | side`), and the broadcast. Two Wiis never share one, and the dock refuses it.
- **`mirrors.js`** reads the open mirror windows' titles with Windows' `tasklist`, every 5s and only with more than one Wii.
- **"On the network and nothing is connected"**: a Wii only broadcasts while it has no client, so hearing one that's set up means its games aren't being saved. Press Connect in the Launcher.
- **Friendlies on a Wii:** press **Friendlies** on its tab (or its switch in Settings → Wii → Side setups), Main included. The app stops reading its games, so nothing is named, scored, reported, clipped or uploaded, and it can still go on stream as just a picture: the overlays say "Friendlies" with no names or score. **Back to sets** starts scoring with its next game. It's kept over a restart.
- **Hands-off is per Wii too**, by the switch beside it: with it off, that Wii's games are still scored, on the set you load.

### Putting one on stream

**The dock's On stream keys** (`lib/setups/on-air.js`): one press takes the stats popup down, turns that Wii's picture and sound on in `GameScene` and the others' off, turns every overlay to its set, opens its tab, and cuts to `Game`. If OBS refuses, the Wii that was on stays up whole. A Wii whose mirror is closed asks first.

**Set OBS up once** (Hundred Acres' collection open, and again after adding a Wii):

1. OBS → **Scene Collection → Export**: the way back.
2. `node app/scripts/side-setup-obs.js --dry-run` lists every change; without `--dry-run` it makes them. Nothing is taken out, and running it again is safe.
3. Listen to each Wii once, and to Main again: its sound moves off its picture onto an item of its own, "Slippi · Sound", with the same volume and filters. The other Wiis' sounds have no **Audio Monitor** filter, so only Main plays on the venue's TV.

**No camera:** a side in another room has a **No cam** key beside its own. The app hides the player camera in `Game` and `Player` and the names bar in `Player`, the side panel closes over the gap with taller cards, and the stats popup plays from a source of its own ("Stats · No camera", which the script makes). Any On stream key puts the camera back, that Wii's own included. Main always has it.

- The camera in `Game` goes about 2.5s after the press, once the panel has closed over it.
- A clip saved then has black where the cameras would be, so the break scene shows it with black camera boxes.
- **"OBS isn't set up to go without the camera yet"**: run the script again. It looks for `PlayerCamScene` and `PlayerTSH`; `--player`, `--camera` and `--players-bar` name others.

**Several at once:** **Several**, the last On stream key, opens a line with every Wii on it. Tick the ones to show, press **Big** on the main one, then **Show them**: OBS cuts to the scene `Multi`, one big game with its sound and one to three small ones, each with its own names, characters, score and round (`/o/multi`). From then on a press on the line changes what's on stream there and then, behind a cover while the pictures move. An On stream key goes back to one Wii.

- **A Wii with its mirror closed has a score card** in place of its game, so four sets can be shown while the PC draws one.
- No player camera, no stats popup and no clips while several are on.
- The script makes that scene too. Run it again if it says **OBS has no scene for several yet**.

- **Each capture takes its own Wii's window only**: the one whose title ends in exactly that nickname (`side` never takes `side2`'s). Main's needs its nickname right too, once the script has run.
- **Names are kept per scene collection** in `app/data/side-setup-obs.json`; in a collection the script never ran on, only Main can be on stream.
- **Stats and clips are for the Wii on stream.** No clip is saved for 15s after a change: the buffer still holds the other game.
- **Turning on Bair Necessities puts Main on first**, and is refused if OBS won't.
- **From the Stream Deck:** On stream, no camera, big, small and Dock tab keys for each Wii ([STREAM-DECK.md](STREAM-DECK.md#more-than-one-wii)).
- **Before an event**, `node app/scripts/preflight.js` checks each Wii's folder and nickname, and that OBS still has everything the script made (`scripts/side-setup-check.js`).
- **Not confirmed:** the Launcher holding four real Wiis. Its source shows no limit; two were tried here.

### What changes by itself

`lib/setups/scene-switcher.js`, Hundred Acres only. It replaced Advanced Scene Switcher. Both switches are in Settings → OBS → **Scene switcher**, and it only ever leaves `Game`, `Player` and `Multi`: on a break or the bracket it does nothing.

- **Player camera between games** (on): `Game` to `Player` once the game's picture has been black for 0.7s (2.5s while a game is on, so a black moment in one isn't the end), and back when there's a picture. It goes by the picture, so it works for a friendlies setup too. Only with one Wii on stream, and its camera on. While Advanced Scene Switcher is loaded in OBS it stands down: two switchers would race.
- **Auto overlay** (off; the **Auto** key): the Wiis on stream are the ones with a set being played. One is shown by itself, two to four together, Main the big one.
  - **Counted**: a live game (4s in, so it's named and has a picture), on a set not reported yet, on a Wii whose mirror is open. Never a friendlies setup. Main needs no names. **A closed mirror isn't counted**: opening one is how you say you want it shown.
  - **Between games** a Wii stays for 30s, and a won set for 10s. Changes are at least 8s apart, and wait for the stats popup.
  - **It comes before the player camera**: with another set being played, that goes on, not Main's camera. With nobody playing, nothing changes for 3 minutes, then it's Main's player camera.
  - **A side by itself is shown without the camera** (it's pointed at Main's players), unless you last put that Wii on with it.
  - **A press on a Wii's key turns it off**, and so what you picked stays. The dock's tab is never changed.
  - With several on there are no clips and no stats lookups, as when you put them on yourself.
- **What OBS refuses is tried again**: a cut after 5s, a change after 15s, and a change it left half done every 3s until it's right.

## Not confirmed yet

- How long a Wii holds a dead session after its cable drops, and whether a reconnect resumes or overflows (cable pulls of 5s, 30s and 90s mid-game).
- Whether streaming and the USB stick's replay writing together cost the Wii anything.
- The firewall rule on an ICS adapter (general Windows behaviour, not yet tried there).
