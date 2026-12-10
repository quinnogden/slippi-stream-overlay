# Wii networking options for Slippi console mirroring (Nintendont, Windows stream PC)

Research date: 2026-12-09. Scope: how a Nintendont-running Wii (Slippi Nintendont 1.13.3) can reach a Windows stream PC, for one Wii and for 2-3 Wiis. Dates on sources are as found; most Slippi-specific material is undated.

Search and fetch limits: the Medium mirroring post and slippi-js `consoleConnection.ts` on GitHub returned 403/404/410 and were not read directly; the slippi-js lines below come from the unpkg copy of 7.1.0 (2024-era package). Nothing was found in project-slippi issue trackers, Discord, or r/SSBM (no reachable results). Several user-reported problems could not be traced to any sourced cause, so they are listed as hypotheses.

## Protocol facts (what the client and console actually do)

### Takeaway
The client is a plain TCP client that is given an IP and port. The sources found do not show UDP discovery in slippi-js at all. Port 51441 is the default. Reconnects are automatic and unlimited, and the console's replay stream is cursor-checked, so a reconnect resyncs from the console's current position rather than resending from game start. Whether Nintendont accepts several simultaneous TCP clients is not answered by any source found.

### Cited Findings
- Default console port is 51441 (`Ports.DEFAULT`); also `LEGACY = 666` and `RELAY_START = 53741` — [slippi-js 7.1.0 types.esm.js](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/types.esm.js).
- A third-party doc gives the default Slippi port as 53742 and says a relay must be running; this conflicts with slippi-js's `RELAY_START = 53741` and is not corroborated — [boofstream troubleshooting (search excerpt; page returned 410 on fetch)](https://www.mintlify.com/viboof/boofstream/troubleshooting/slippi-connection). Treat 53742 as unverified.
- slippi-js `ConsoleConnection` takes `connect(ip, port, isRealtime, timeout)` and opens a Node `net` socket to exactly that address. It does not find the console itself; the caller supplies the IP — [slippi-js 7.1.0 consoleConnection.esm.js](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/consoleConnection.esm.js).
- Connect timeout default is 20000 ms; retries use `reconnect-core` with fibonacci backoff, `initialDelay: 2000`, `maxDelay: 10000`, `failAfter: Infinity` (retries never stop) — same file.
- A socket `timeout` event destroys the client, which then reconnects — same file.
- Keep-alive is application-level: the client feeds a fake `"HELO\0"` message into its read handler; the code comment says this is a hack used to keep relay connections alive — same file.
- Handshake: on connect the client sends `genHandshakeOut(gameDataCursor, clientToken, isRealtime)`. The console's `HANDSHAKE` reply sets the nickname, the Nintendont version and `gameDataCursor = payload.pos`. Each `REPLAY` message must start at `gameDataCursor`; a mismatch throws, the socket is destroyed, and a new handshake happens on reconnect. After a valid message the cursor advances to `nextPos` — same file.
- Overflow: with `forcePos`, the client accepts a skipped position and logs "Overflow occured in Nintendont, data has likely been skipped and replay corrupted" — same file.
- Data under 13 bytes or a non-UBJSON opening is treated as LEGACY raw replay data — same file.
- Nintendont fork (Slippi): "Inject a Slippi server thread for communicating with remote clients over TCP/IP"; a `SlippiNetworkBroadcast` thread "has also been used successfully" to send debug data to a client — [jmlee337/Nintendont slippi branch, SLIPPI.md (via mirror; raw fetch returned 404)](https://github-users.yhajoa.workers.dev/jmlee337/Nintendont/blob/slippi/SLIPPI.md). The file names no client limit and no port.
- The same file: streaming works "over Wi-Fi or a USB Ethernet adapter"; Melee freezes or crashes at boot unless network init is delayed "a few seconds"; network init "should succeed assuming that the user has a valid network connection profile" — same file.
- Slippi's Nintendont guide: turn on "Slippi Networking" in the Slippi Nintendont app, read the Wii's IP, enter it in the desktop app — [Medium/Project Slippi via search summary (page 403 on fetch)](https://medium.com/project-slippi/mirroring-beta-for-patrons-33c679dd73bd). The guide also says the fork supports only NTSC 1.02 Melee (search summary, undated).
- The Slippi Launcher's console UI exposes the console by IP; no discovery UI was found in any source.

### Inferences
- The user's premise that a `SLIP_READY` UDP broadcast on 20582 drives the Launcher or slippi-js is not supported by anything found here. The SLIPPI.md `SlippiNetworkBroadcast` reference is the only broadcast mention, and it is described as debug output. Verify the broadcast with a packet capture (Wireshark, filter `udp.port == 20582`) before the app depends on it. The app should not rely on discovery: store each Wii's IP and MAC, and treat UDP as optional.
- Reconnect behaviour: a dropped TCP session reconnects to the same `ip:port` and resumes at the console's current cursor (the handshake sets it). A Melee game in progress therefore resumes mid-game, not from the start, with a possible gap from skipped data (`forcePos`). This is a read of the code, not a measured test.
- Repeated `connection refused` after a drop is consistent with the console not listening yet (booting, or a previous session still holding the server); the client then backs off up to 10 s between tries, so a refused connection is not fatal.
- Because retries never stop and the timeout is 20 s, a dead Wii shows as "Connecting" indefinitely in a client that never gives up. The app needs its own give-up or status logic.

### Gaps
- Whether Nintendont accepts more than one TCP client at once, and what a second client does to the first. No source found; the SLIPPI.md text does not say. Needs the project-slippi/Nintendont source (`kernel/net.c` and the slippi server thread) or a live test with two clients.
- Exact UDP discovery port, packet format and `SLIP_READY` string: unverified; no source found.
- Whether the console keeps an old session after a client disappears without a FIN (a half-open socket), and how long: unknown.
- Whether the relay feature (53741+) is involved in a direct console connection: unknown.

## Wired: Wii LAN adapter and USB Ethernet adapters

### Takeaway
The official Nintendo LAN adapter (RVL-015) is the only adapter with a sourced claim of working on a stock Wii. The AX88772-based adapters (Plugable USB2-E100) are marketed for Wii use, but no independent test was found. The Wii Mini needs a homebrew patch; a stock Wii does not.

### Cited Findings
- Nintendo's support page: the Wii LAN adapter plugs into the Wii's USB port and connects a wired router to the console — [Nintendo support, how to install a Wii LAN adapter](https://en-americas-support.nintendo.com/app/answers/detail/a_id/2449/%7E/how-to-install-a-wii-lan-adapter) (undated).
- WiiBrew's Wii-Linux compatibility list (undated): Nintendo Wii LAN Adapter, Datel LAN Adapter and Linksys USB200M rev 2 listed compatible; ASIX AX88172 (USB ID 0b95:1720) listed compatible; Linksys USB10T and Eminent EM4090 listed incompatible — [WiiBrew, Wii-Linux Hardware Compatibility](https://wiibrew.org/wiki/Wii-Linux/Hardware_Compatibility). This list is for Wii-Linux, not Slippi, so it is weak evidence for Nintendont.
- Plugable USB2-E100 (10/100, USB 2.0 interface, ASIX AX88772 chipset) is sold as "for Wii and Wii U"; the listings say no driver is needed on Wii — [Staples listing](https://staples.com/plugable-usb2-e100-usb-2-0-to-10-100base-tx-fast-ethernet-lan-wired-network-adapter-for-wii-and-wii-u-consoles/product_IM11N4654); [Plugable support thread, 10/100 adapter needed a Wii network-settings change](https://support.plugable.com/t/does-plugable-usb-2-0-to-gigabit-ethernet-adapter-work-with-wii/2716). These are vendor pages; no Wii user test found.
- Plugable support says its gigabit USB 2.0 adapter does not work on a Wii; a Linksys 200M EtherFast USB adapter was not recognised — [Plugable support threads](https://support.plugable.com/t/usb-2-0-fast-ethernet-adapter-wont-work-on-wii/7854) (undated).
- Wii Mini only: Ethernet Enabler (Fullmetal5) is needed so a Wii Mini can use wired Ethernet; it "makes permanent changes to the Wii's NAND" and advises a NAND backup first — [WiiBrew, Ethernet Enabler](https://wiibrew.org/wiki/Ethernet_Enabler) (undated). A stock Wii does not need it.
- SlippWii (unofficial, not affiliated with Slippi) says the Wii's Wi-Fi is too slow for online play and a wired USB LAN adapter is needed — [SlippWii releases](https://github.com/2gifts/SlippWii/releases) (undated; unofficial; not a source for Slippi's own guidance).
- Speed: a forum thread speculates the Wii's USB adapter may be USB 1.1 (12 Mbit/s) and another source says the official adapter uses USB 2.0; the two conflict and neither is verified — [NintendoLife forum excerpt](https://www.nintendolife.com/forums/wii/connecting_through_usb) and [GBAtemp Nintendont thread](https://gbatemp.net/threads/nintendont.349258/post-9239529) (search summaries only). Mirror bandwidth is small compared with 12 Mbit/s, so speed is probably not the limit, but this is unmeasured.

### Inferences
- Pick the Nintendo RVL-015 (or a Datel adapter) first. It is the only option whose compatibility is stated by the vendor or the community list. Buy a second one for each extra Wii.
- Pick an AX88772 adapter only as a tested fallback; it is cheap and marketed for Wii, but no field test was found.
- Avoid gigabit USB 2.0 adapters and any adapter without a Wii claim (Plugable support says gigabit does not work).
- Auto-negotiation: the Wii LAN adapter is 10/100. A switch port set to a forced duplex mode can fail to link; leave ports on auto. (General networking knowledge, not sourced here.)

### Gaps
- No Nintendont-specific test of any adapter, and no Slippi/Launcher guidance on adapter choice was found.
- No measured throughput or latency for a Wii USB adapter during mirroring.

## Wireless: Wii Wi-Fi

### Takeaway
Slippi mirroring can run over Wi-Fi (the fork's notes say so), but sources consistently say wired is more stable. No Slippi-specific Wi-Fi limits or measurements were found.

### Cited Findings
- Slippi Nintendont README: streaming works "over Wi-Fi or a USB Ethernet adapter" — [SLIPPI.md mirror](https://github-users.yhajoa.workers.dev/jmlee337/Nintendont/blob/slippi/SLIPPI.md).
- SmashWiki lag guide: wireless is more susceptible to noise, causing lag spikes; a Wii needs an adapter to go wired — [SSBWiki, User:P.i./Lag Guide](https://ssbwiki.com/User:P.i./Lag_Guide) (undated; about online play, not mirroring).
- Smashboards user: wired link removes a small amount of ping time — [Smashboards, Wii online lag thread](https://smashboards.com/threads/wii-online-lag.399624) (undated, anecdotal).

### Inferences
- Use Wi-Fi only as a last-resort test path. A venue's 2.4 GHz channels are usually congested, and Wi-Fi drops would show up as reconnect cycles in the app (the cursor check handles it, but the stream stalls).
- Wii Wi-Fi is 802.11b/g with WEP/WPA/WPA2 support on the console side; the 2.4 GHz-only and AES limits come from general Wii documentation that was not fetched here. Treat as unverified until sourced.

### Gaps
- Wii Wi-Fi standard, encryption and channel limits: not sourced in this session.
- Slippi's own guidance on Wi-Fi versus wired for mirroring: none found.

## Direct cable to the PC: Windows ICS, static IP, link-local

### Takeaway
The user's known-good setup (Wii adapter straight to a second adapter on the stream PC, ICS sharing) is not documented by any Slippi source found. The only sourced ICS mention is about Nintendo's own Wi-Fi USB Connector, which uses ICS as its router. The rest is general Windows behaviour and is labelled as inference.

### Cited Findings
- Nintendo's Wi-Fi USB Connector relies on Windows ICS, which "allows a Windows computer to act as a router and automatically configure client devices" — [Wikipedia, Nintendo Wi-Fi USB Connector](https://en.wikipedia.org/wiki/Nintendo_Wi-Fi_USB_Connector) (undated).
- Wii network settings can be set to a static IP and DNS on the console — [Nintendo support, enter network IP and DNS settings on Wii](https://en-americas-support.nintendo.com/app/answers/detail/a_id/3865/p/604/c/871) (undated).
- One GBAtemp user reported Nintendont could not see other consoles unless connections were made "in a specific order" — [GBAtemp Nintendont thread](https://gbatemp.net/threads/nintendont.349258/post-8976752) (anecdotal, unverified).

### Inferences
- ICS on the stream PC's adapter that faces the Wii gives DHCP on 192.168.137.0/24 (Windows default). Each Wii on that segment gets its own lease. Confirm the IP with the Wii's Settings page before each session.
- A dedicated link to one Wii is the simplest form; a switch behind the ICS adapter should carry several Wiis on the same subnet, since ICS's DHCP serves the whole segment. Not sourced; test it.
- ICS is known to reset its shared adapter's address after some sleep or driver events; check that 192.168.137.1 is still set after a reboot. (General Windows knowledge; not sourced.)
- A static address on the stream PC's adapter (e.g. 192.168.137.1/24, no ICS) with static Wii addresses (e.g. .10, .11, .12) avoids DHCP entirely and is the most predictable option for 2-3 Wiis. This is the recommended fallback if ICS drops out.
- Link-local (169.254.x.x / APIPA) on the Wii side is a failure mode, not a design: if a Wii shows an APIPA address, DHCP did not answer and the console is not on the network.

### Gaps
- No Slippi or Nintendont guidance on ICS. No confirmed ICS behaviour with a Wii over a switch.
- Windows firewall and network-profile (Public vs Private) effects on the app's TCP connection: not sourced in this session.

## Through a switch or travel router: why "connection refused" and timeouts appear

### Takeaway
No source found explains the user's switch failures. The sourced points are: refusals and timeouts are often attributed to the port setting or the relay not running, and a connect timeout is 20 s in slippi-js. The rest below is a hypothesis list for testing, not a finding.

### Cited Findings
- Third-party troubleshooting attributes refused or timed-out connections to a wrong port or a relay that is not running; it also says a firewall can block the local connection — [boofstream](https://www.mintlify.com/viboof/boofstream/troubleshooting/slippi-connection) (search excerpt; undated; third party).
- slippi-js logs a warning when a connection to a Wii or relay times out, with a 20 s default — [slippi-js 7.1.0 consoleConnection.esm.js](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/consoleConnection.esm.js).

### Inferences (hypotheses to test, in order of likelihood)
1. Wrong or changed IP: the Wii took a new DHCP lease (or the switch's DHCP is absent and the Wii has no address). Check the Wii's network settings screen and ping it from the PC.
2. Console not yet listening: Melee boot delay (the fork needs a few seconds before network init) or the Nintendont app not started, so the TCP port is closed and the client gets "refused".
3. Stale session on the console: a previous client's socket still held. Test by restarting the Nintendont app on the Wii.
4. Windows firewall or profile: the Node process or Launcher is blocked, or the network is Public. Check with `Test-NetConnection <wii-ip> -Port 51441`.
5. Switch behaviour: an unmanaged switch should pass everything; a managed or energy-efficient switch with EEE or IGMP snooping can delay or drop packets. Forced duplex mismatch on the Wii adapter link.
6. Broadcast discovery (if used) does not cross a switch segment the same way a unicast TCP connection does; do not rely on it.

### Gaps
- No GitHub issue, Discord or Reddit report found that ties these causes to Slippi. The hypotheses need a repro with a packet capture.

## Multiple Wiis (2-3) at once

### Takeaway
Each Wii is a separate device with its own IP; the app can hold one TCP connection per Wii and keep one on air. Whether several clients can read one Wii at once is unknown. The safe design is one connection per Wii, with the on-air choice made in the app.

### Cited Findings
- The Nintendont fork runs a server thread for "remote clients" (plural) — [SLIPPI.md mirror](https://github-users.yhajoa.workers.dev/jmlee337/Nintendont/blob/slippi/SLIPPI.md). No limit is stated.
- The slippi-js client is one socket per `ConsoleConnection` instance with its own reconnect loop — [slippi-js 7.1.0](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/consoleConnection.esm.js).

### Inferences
- Use one `ConsoleConnection` per Wii, keyed by MAC, each with its own IP and reconnect state. Do not share one connection between Wiis.
- For the network: one switch on the ICS (or static) subnet, one Wii adapter per Wii, all on that switch. ICS shares to one subnet, so this scales to 2-3 Wiis without a second ICS setup. Test the DHCP lease behaviour with all three plugged in.
- A travel router (e.g. GL.iNet) acting as the DHCP server on a dedicated LAN gives the same result and survives a PC restart better than ICS; the stream PC then needs only one NIC on that LAN. Not sourced in this session; a TO-guide check is still needed.

### Gaps
- Whether Nintendont serves several TCP clients from one console: unknown. Also unknown: whether a second client on the same Wii kicks the first.
- No measured bandwidth or CPU cost for 3 Wiis streaming at once.

## Latency and measured mirror delay

### Cited Findings
- No published measurement of Slippi mirror delay over Ethernet versus Wi-Fi was found. Search returned only general wired-vs-Wi-Fi commentary ([SSBWiki lag guide](https://ssbwiki.com/User:P.i./Lag_Guide), [RTINGS router latency](https://www.rtings.com/router/learn/research/router-latency)). Both are about online play or routers, not console mirroring.

### Gaps
- Any measured mirror delay (Ethernet or Wi-Fi) for a Wii running Nintendont. This needs a test: time a visible on-screen event on the Wii against the mirrored frame on the stream PC, over each path.

## Synthesis: recommendations

### For one Wii
1. Nintendo RVL-015 (or Datel) LAN adapter plugged straight into a second NIC on the stream PC, with ICS (or a static 192.168.137.1/24 on the PC and a fixed IP on the Wii). This matches the user's known-good setup and has the fewest moving parts.
2. Keep the Wii's IP fixed (static on the Wii), so the app's stored IP never goes stale.
3. Use Wi-Fi only as a fallback test.

### For 2-3 Wiis
1. One dedicated unmanaged switch (no EEE or IGMP features to disable, or disable them), one RVL-015 per Wii, the stream PC on the same switch via its own NIC, ICS or static subnet, fixed IPs for each Wii.
2. Store each Wii's IP and MAC in the app; one TCP connection per Wii; only the on-air one feeds the scoreboard.
3. Verify with a test: plug all three in, confirm each Wii answers on TCP 51441 (`Test-NetConnection`), then run the mirror for each in turn.

### Setup and check steps (for the app's preflight)
- Wii (menu path from memory, not sourced; confirm on the console): Settings → Internet → Connection Settings → set a fixed IP, mask 255.255.255.0, gateway = PC's adapter address (e.g. 192.168.137.1), DNS as needed.
- PC: confirm the adapter that faces the Wii has the expected address and that ICS (if used) is on; allow Node and the Launcher through Windows Firewall on the Private profile.
- Test: `Test-NetConnection <wii-ip> -Port 51441` from PowerShell; if refused, the Nintendont app on the Wii is not listening.

## Sources
- [slippi-js 7.1.0 types.esm.js](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/types.esm.js)
- [slippi-js 7.1.0 consoleConnection.esm.js](https://unpkg.com/@slippi/slippi-js@7.1.0/dist/console/consoleConnection.esm.js)
- [Nintendont slippi branch, SLIPPI.md (mirror)](https://github-users.yhajoa.workers.dev/jmlee337/Nintendont/blob/slippi/SLIPPI.md)
- [Project Slippi Medium, Mirroring Beta for Patrons](https://medium.com/project-slippi/mirroring-beta-for-patrons-33c679dd73bd) (not fetched; 403)
- [boofstream troubleshooting](https://www.mintlify.com/viboof/boofstream/troubleshooting/slippi-connection) (third party)
- [WiiBrew, Wii-Linux Hardware Compatibility](https://wiibrew.org/wiki/Wii-Linux/Hardware_Compatibility)
- [WiiBrew, Ethernet Enabler](https://wiibrew.org/wiki/Ethernet_Enabler)
- [Nintendo support, Wii LAN adapter](https://en-americas-support.nintendo.com/app/answers/detail/a_id/2449/%7E/how-to-install-a-wii-lan-adapter)
- [Plugable support, Wii threads](https://support.plugable.com/t/does-plugable-usb-2-0-to-gigabit-ethernet-adapter-work-with-wii/2716)
- [SSBWiki Lag Guide](https://ssbwiki.com/User:P.i./Lag_Guide)
- [Wikipedia, Nintendo Wi-Fi USB Connector](https://en.wikipedia.org/wiki/Nintendo_Wi-Fi_USB_Connector)
