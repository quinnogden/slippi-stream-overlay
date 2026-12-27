# The Wiis: the network card and the app's Wii link

Something has to connect to each Wii and save its games as live `.slp` files, which the app scores and [our own player](#our-own-player-libconsoleplayersjs) draws. Either of two can, and nothing else changes with the choice:

- **The app itself**, with **Settings → Wii → Wiis → Link** on. Every Wii is connected as soon as it's heard, with no Slippi Launcher. The picture has to come from our own player, because the Launcher's mirror needs the Launcher connected.
- **The Slippi Launcher's console mirror**, with Link off (as it starts out).

**A Wii takes one connection, so never both**: quit the Launcher before you turn Link on, and turn Link off before you go back to it.

**Settings → Wii → Wii network** is a third thing: it says which setup the stream Wii is on today and the fixed address to give it. It's how to troubleshoot a Wii that can't be reached, and it never connects to one.

The research behind both is [research/wii-networking-and-slippi-mirroring.md](research/wii-networking-and-slippi-mirroring.md): Nintendont's, slippi-js's and the Launcher's source, jmlee337's and sticks-stuff's tools, and Wii network homebrew.

## Facts that hold whichever program connects

- **Slippi Nintendont takes exactly one client per Wii** (confirmed from its source, 2026-12-09: one client slot, `listen(…, 1)`, no `accept()` while a client is connected, in `kernel/SlippiNetwork.c`). A second client gets as far as the TCP connect, then waits in a backlog of one with no handshake reply and times out. So the Launcher and the app's link never point at the same Wii, and a relay is the only way a second program hears one.
- **A Wii stops broadcasting `SLIP_READY` while it has a client.** The broadcast (UDP 20582, 48 bytes every 10s: the hardware address and the console's nickname) only says a Wii is free.
- **The broadcast's hardware address is the Wii's built-in Wi-Fi address, even on a USB adapter** (seen 2026-12-09: d8:6b:f7:… announced while the adapter answered the network as 8c:ae:4c:…). It's a stable name for the Wii, but a router reservation, or finding the Wii in an ARP table, needs the adapter's address.
- **The network.** The Wiis and the stream PC share a wired segment with one source of addresses: Windows ICS or static addresses, never a second DHCP server. For one Wii, the direct cable (ICS). For two to four, an unmanaged switch. Each Wii has a fixed address. The one-client limit and a Wii's address moving are the likeliest causes of the past failures through a switch (inferred from the server code, not reproduced). Wi-Fi works, but only as the fallback.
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
- **`wii-client.js`** is one connection to one Wii. It tells **refused** (Nintendont isn't listening: Melee not booted, Slippi Networking off, or its server gave up after 10 failed starts, so restart Melee), **unreachable**, **busy** (another program holds it: the connect succeeds but nothing greets) and **quiet** apart. Its health comes from the app's own timers, not `ConsoleConnection`'s status, which can stay on "Connecting" forever after a drop. **One connection per Wii for the app's whole run**, so a reconnect resumes from its cursor with no gap. A client the Wii doesn't know starts from the current game's beginning, so it gets a whole file while the game fits in the Wii's 3 MiB buffer. A client that falls further behind is jumped ahead, and the Wii's row says that game's replay has a gap.
- **`wii-link.js`** runs the Wiis, saved in `app/data/consoles.json`. A remembered Wii is tried when the app starts and whenever it's heard, by its broadcast's hardware address, so one whose IP moved is still found. **Disconnect sticks** until Connect, so the app never quietly retakes a Wii someone freed.
- **Each Wii's games go to the folder of the setup with its nickname** (`manage.setupOf()`: Main's `SLP_FOLDER`, a side's own folder), the very files the Launcher would write there. So the game source, the player and hands-off don't know which of the two is connected. A Wii that's no setup's is only recorded, in `<WII_FOLDER>/<its nickname>/` (`WII_FOLDER` defaults to "Slippi Wii" in the home folder; keep it off OneDrive). Its row has **Use for Main**, which makes that folder `SLP_FOLDER`, and **Add as a side**.
- **`wii-writer.js`** writes the files. **An app restarted mid-game goes on with the same file**: where the game began in the Wii's stream, and the Wii's token, are saved in `data/wii-link-live.json` as it starts, and a Wii gives a client that comes back with them everything since (Nintendont's `determineReadCursor()`; it holds 3 MiB, about two minutes of play). Our player stands still for as long as the app is away and goes on. After 100 seconds the old file is closed instead. The score of that game is lost, as it always was: a file that was there before the app started isn't scored.
- **A Wii gone for 45 seconds mid-game** has its file closed, so its picture goes black instead of standing still.
- **It's as steady as a program of its own** (measured 2026-12-26 with four stand-in Wiis, all scored): 99% of frames were in the file within 5.5 ms, the worst 58 ms as four games began at once.
- **`wii-relay.js`**, off by default (Settings → Wii → Wiis): for each connected Wii, a TCP server on 53741 + its index passes the console's bytes on, the way the Launcher's `console_relay.ts` does, so Clippi, slp-realtime or a TO's viewer read it unchanged: raw `.slp` bytes, the whole current game for a new listener then live bytes, cleared at each game end, `setNoDelay` and a 20s client timeout, bound to `127.0.0.1` unless "…and to other PCs" is on.
- **The dock**: Settings → Wii → Wiis (the link's switch, each Wii's row with the setup it is, Connect or Disconnect and Forget, add by address, the relay's two switches) and a **Wii** light in the header, shown only with the link on: red when a Wii on stream isn't connected, amber when another isn't.
- **Testing**: `app/scripts/fake-wii.js` plays a `.slp` out over Nintendont's protocol, one client at a time, with `SLIP_READY`. `tests/wii-link.test.js` runs the link against it. Not tried yet: a game on a real Wii with the app killed in the middle of it, and four real Wiis.
- **Preflight's "wii link" section** says whether the link is on, which Wiis, whether each setup has one, and whether the firewall lets the Wiis be heard.

## Our own player (`lib/console/players.js`)

A program that draws a Wii's games for OBS in place of the Launcher's mirror: no window, no screen's clock in between, so the picture doesn't judder. It's off until it's set up on a PC and turned on for a Wii. It reads the files that the app's link or the Launcher writes. With the Launcher, **Connect** is enough and **Mirror** isn't needed. [The design and its results](superpowers/specs/2026-12-24-wii-player-design.md).

**Setting it up**, once per PC (the program and its plugin aren't in this repository, and neither is the disc image):

1. Close OBS from the dock, and copy the plugin's folder to `C:\ProgramData\obs-studio\plugins\wii-player`. Start OBS.
2. In `app/config.local.js`: `WII_PLAYER: { folder, iso, volume }`, the folder `melee_source.exe` is in and a Melee 1.02 disc image. `volume` is what the stream's mirror plays at (25). Start the app again.
3. Export the scene collection, then run `node app/scripts/side-setup-obs.js --dry-run`, and without it. It works with Main alone, and is run once per collection.
4. **Settings → Wii → Side setups → New player**, for each Wii. Play a game and listen to it.

**Going back** is the same switch. Everything of the mirror's stays in OBS, off, so open the mirror first and nothing is lost. The mirror needs the Launcher connected, so turn **Link** off too.

- **One runs per Wii that uses it**, waits for a game and ends with it, and the app starts the next. One that dies in the middle of a game is replaced by itself. The new one has to play up to where the game is: about 2 seconds early in a game, about 18 three and a half minutes in. It's black until then.
- **An app restart doesn't touch the game that's on**: its player plays on, and the app finds it again (`data/wii-player/running.json`). With no game on, it ends when the app does.
- **One that can't stay up** is said on the dock's top lines with why, and a **Try again** key. It's tried by itself too, every 30 seconds at the longest.
- **Bair Necessities keeps the mirror**, so it needs the Launcher and Link off. No player runs with it on.
- **Each Wii's log** is `app/data/wii-player/<id>/log.txt`.

## More than one Wii

Adding them, putting them on stream and what changes by itself: [SEVERAL-WIIS.md](SEVERAL-WIIS.md). Either connection above does for all of them.

## Not confirmed yet

- How long a Wii holds a dead session after its cable drops, and whether a reconnect resumes or overflows (cable pulls of 5s, 30s and 90s mid-game).
- Whether streaming and the USB stick's replay writing together cost the Wii anything.
- The firewall rule on an ICS adapter (general Windows behaviour, not yet tried there).
