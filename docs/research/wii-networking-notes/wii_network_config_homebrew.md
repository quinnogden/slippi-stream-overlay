# Wii homebrew that changes the network settings without the System Menu or a Wiimote (GameCube-controller driven)

Researched 2026-12-09. Source code was read from GitHub clones (no binaries downloaded or run). The user's own SD card copy of slippi-wiiconf was inspected for strings only.

## 1. slippi-wiiconf: where its source is, what it does, and whether it can change the network

### Takeaway
The user's slippi-wiiconf v0.1 **cannot change the network at all**. In its source, the Network Settings screen reads `config.dat` and shows connection 1. But the SSID, Key, IP, mask, gateway and DNS entries do nothing when selected, and **nothing ever writes `config.dat` back** (there is no `IOS_Write` or ISFS write anywhere in master). Only the Nickname/RTC screen saves anything, to `sd:/slippi_console.dat`. GameCube pads do work throughout (libwiigui reads `PAD_*`).

A community pull request (#1, "Finish network settings", by sticks-stuff, draft since 2025-10-21, unmerged) makes it work: it adds a write to NAND, a network test and a set-time button. It still edits connection 1 only.

### Cited Findings
- The repo is `project-slippi/slippi-wiiconf`, "Program for changing Wii network settings". It was created 2018-08-05, and the **last push to master was 2019-03-05**. It has 6 commits, 0 stars, 4 forks and no releases. — [GitHub repo](https://github.com/project-slippi/slippi-wiiconf)
- The README describes it as a "Simple Wii app - used to prepare a console for use with the Project Slippi fork of Nintendont", "Based _very heavily_ on the template for libwiigui applications". It warns that changing network settings carries risk. — [README](https://github.com/project-slippi/slippi-wiiconf/blob/master/README.md)
- The commit history shows no separate "wii-netconf" upstream repo:
  - 2018-08-05 initial commit
  - 2018-10-12 "support static network configuration; add notes about wired connections"
  - 2019-03-04 "use libwiigui and template code"
  - 2019-03-05 "fix up Slippi.h (to-be-shared with Nintendont)"

  "wii-netconf" appears to be the app's own early name. A GitHub repo search for `wii-netconf` returns nothing. — [commits](https://github.com/project-slippi/slippi-wiiconf/commits/master)
- The repo's `meta.xml` says version 0.1 with release_date `20190304000000`. The user's SD-card copy says 0.1 with `20210603000000`. Its boot.dol contains master's strings ("Enabled?", "Use Wired?", "Network Settings") and none of the PR's strings (e.g. "Unsupported encryption type selected."). So it is very likely a 2021 repackage of the 2019 master build. — [meta.xml](https://github.com/project-slippi/slippi-wiiconf/blob/master/slippi-wiiconf/meta.xml); the user's `sd:/apps/slippi-wiiconf/meta.xml` and boot.dol (local inspection)
- **Input handling (master):**
  - `input.cpp` `UpdatePads()` calls both `WPAD_ScanPads()` and `PAD_ScanPads()`. For pads 0–3 it fills `PAD_ButtonsDown/Up/Held`, both sticks and both triggers.
  - `gui_trigger.cpp` maps the GC D-pad **and the GC main stick** (beyond `PADCAL`) to Up/Down/Left/Right, with auto-repeat.
  - Every button and option row uses `SetSimpleTrigger(-1, WPAD_BUTTON_A | WPAD_CLASSIC_BUTTON_A, PAD_BUTTON_A)`. Channel -1 means any controller.
  - `gui_window.cpp` treats `PAD_BUTTON_B` as back.
  - The Home/exit trigger is Wiimote-only: `SetButtonOnlyTrigger(-1, WPAD_BUTTON_HOME | WPAD_CLASSIC_BUTTON_HOME, 0)`. The Exit button can still be pressed with GC A.
  - The on-screen keyboard keys accept GC A (plus Wiimote 2).

  So a GC pad fully drives it. — [input.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/input.cpp), [gui_trigger.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/libwiigui/gui_trigger.cpp), [menu.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/menu.cpp)
- **Network menu (master):**
  - A comment says: "to minimize the chances of disaster, let's limit ourselves to supporting Connection Profile #1. Additionally, let's not support any proxy configuration".
  - It reads `/shared2/sys/net/02/config.dat` with `IOS_Open(..., IPC_OPEN_READ)` and `IOS_Read` of `0x1b5c` bytes.
  - It toggles Enabled, Wired, DHCP (IP) and DHCP (DNS) in memory and cycles the encryption type.
  - The `case OPT_SSID:`, `OPT_KEY`, `OPT_ADDR`, `OPT_MASK`, `OPT_GW`, `OPT_DNS1` and `OPT_DNS2` handlers are empty `break;` statements.
  - The Back button has the comment "// Flush settings back to disk before exiting", but no code follows it.
  - `grep` finds no `IOS_Write` or `ISFS_Write`, and no `IPC_OPEN_WRITE` in the repo. — [menu.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/menu.cpp)
- **MTU:** the struct has the field but the UI has no option for it. Proxy is explicitly disabled. There is no connection-slot chooser. — [netconf.h](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/netconf.h), [menu.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/menu.cpp)
- **Nickname:**
  - `sd:/slippi_console.dat` is `struct slippi_settings { u32 rtc_bias; char nickname[32]; }`. It is edited through the on-screen keyboard and written with `fopen/fwrite`.
  - At startup the app creates the file from `CONF_GetCounterBias` if it is missing.
  - `Slippi.h` "MUST match" Nintendont's copy. — [Slippi.h](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/Slippi.h), [main.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/main.cpp)
- **Draft PR #1**, "Finish network settings" by sticks-stuff ("sharlot"):
  - Opened 2025-10-21; last activity 2026-01-26; state DRAFT, unmerged.
  - The PR says it "Finally adds the previously non-functional network settings button", "Largely based off code from Bazmoc/Wii-Network-Config-Editor".
  - It bumps the version to 0.3 (meta.xml release 2025-11-11, coder "meta, sharlot").
  - It writes the whole buffer with `IOS_Open(NAND_PATH, IPC_OPEN_WRITE)` + `IOS_Write` (a direct file write, not NCD).
  - It edits SSID, key, IP, mask, gateway and both DNS servers through the on-screen keyboard, still only on `profile[0]`.
  - It adds a "Test Network Settings" button ("This will temporarily reload IOS and test the connection…"), a set-time-from-internet button (worldtimeapi), and Wii U GamePad (wiidrc) triggers. — [PR #1](https://github.com/project-slippi/slippi-wiiconf/pull/1), PR branch `sticks-stuff:feat/network-settings`
- **Known issues reported in the PR thread:**
  - The app "only edits one profile, which is fine as long as the user doesn't use another app to edit or change the selected profile".
  - The test button freezes the UI with no feedback.
  - It crashes in Dolphin.
  - The PR author said a few Wiis at a tournament showed colour test stripes on launch. A PAL Wii user hit the same. abdelali221 attributed it to a libogc issue; sticks-stuff then updated libwiigui to 1.07 (2025-12-20) and the tester reported "it loads just fine now".
  - abdelali221 (2026-01-26) pointed to libogc v3.0.0's new access-point scanning. — [PR #1 comments](https://github.com/project-slippi/slippi-wiiconf/pull/1)
- A PR tester who also lacked a Wiimote "used Bazmoc's tool, which worked fine for setting up the wifi (even though it showed the wifi tests as failing)". — [PR #1 comment, 2025-12-16](https://github.com/project-slippi/slippi-wiiconf/pull/1)
- In the Slippi wiki repo, the only Wii-network doc is a linked Google Doc, "Direct Connect Guide" ("using a computer in place of a router for the wii network connection"). No page mentions slippi-wiiconf. — [slippi-wiki README](https://github.com/project-slippi/slippi-wiki/blob/master/README.md)

### Inferences
- slippi-wiiconf does work today, with a GC pad, for one thing: setting the Slippi console nickname (and RTC bias) in `sd:/slippi_console.dat`. Its Network Settings screen is a viewer with toggles that are never saved.
- The PR build would cover "slot 1 only, typed SSID/key, DHCP or static". It is unmerged, unsigned-off and distributed only as zip attachments on PR comments, and its write path is a raw file write rather than NCD.

### Gaps
- I found no Slippi Discord FAQ or Reddit discussion of slippi-wiiconf. Discord isn't searchable, and web searches returned nothing.
- Why the 2021-06-03 repackage exists (e.g. bundled with a Slippi Nintendont release zip) is unconfirmed.

## 2. The config.dat format, how to write it safely, when changes take effect, and what Slippi Nintendont uses

### Takeaway
- `config.dat` is 7004 bytes: an 8-byte header plus three 0x91C-byte connections. Each connection has a flags byte: bit 7 "connection selected", bit 0 "wired".
- The safe way to write it is IOS's own **NCD** service (`/dev/net/ncd/manage` ioctls 5 read, 6 write, 4 set), which validates the data, as the System Menu does. A raw ISFS/IOS file write also works but nothing checks it.
- **Slippi Nintendont has no network settings of its own.** Its kernel starts IOS's stock network stack (NWC24 startup, then `SO_STARTUP`), which connects with whichever connection is marked selected. Its menu only has a "Slippi Networking" on/off toggle, whose help text says settings "must be configured in the Wii settings menu".

### Cited Findings
- **Layout:**
  - 8-byte header (version, a byte set to 1 when a valid connection exists, link timeout usually 7), then three 0x91C-byte connection entries at 0x08, 0x924 and 0x1240.
  - Per entry: flags at 0x00, ip 0x04, netmask 0x08, gateway 0x0C, dns1 0x10, dns2 0x14, mtu (u16) 0x1A, proxy 0x24, proxy copy 0x16C, ssid 0x7C4 (32 bytes), ssid_length 0x7E5, encryption 0x7E9, key_length 0x7ED, key 0x7F0 (64 bytes).
  - **Flags:** bit 7 connection selected, 6 PMTU recovery, 5 internet test passed, 4 proxy, 3 PPPoE, 2 IP from DHCP, 1 DNS from DHCP, 0 wired.
  - **Encryption values:** 0 open, 1 WEP64, 2 WEP128, 4 WPA-PSK (TKIP), 5 WPA2-PSK (AES), 6 WPA-PSK (AES).
  - MTU is 0 or 576–1500. A WEP key is stored four times.
  - The page says the paddings are guesses and "More research is needed". System Menu 1.0 used `/shared2/sys/net/config.dat`. — [WiiBrew: /shared2/sys/net/02/config.dat](https://wiibrew.org/wiki//shared2/sys/net/02/config.dat)
- slippi-wiiconf's own notes add:
  - Header byte 0x4 "seems to switch between Wi-Fi and Ethernet? (observed wifi=0x1, ethernet=0x2)".
  - Header byte 0x6 "is always set to 0x7".
  - The code says header byte 0x4 "must be set to 0x2 for wired connections".

  Its flag names (`IS_ACTIVE` = bit 7, `HAS_INTERNET` = bit 5) match WiiBrew. — [netconf.h](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/netconf.h), [menu.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/menu.cpp)
- **NCD ioctls:**
  - 1 LockWirelessDriver, 2 UnlockWirelessDriver
  - 3 GetIfConfig (7004-byte buffer out)
  - 4 SetIpConfig (7004 in)
  - 5 ReadConfig (reads config.dat, 7004 out)
  - 6 WriteConfig (7004 in)
  - 7 GetLinkStatus
  - 8 GetWirelessMacAddress

  The page doesn't say how changes take effect. — [WiiBrew: /dev/net/ncd/manage](https://wiibrew.org/wiki//dev/net/ncd/manage)
- loopj's Wii Network Tools uses the same numbers: `GET_CONFIG 3`, `SET_CONFIG 4`, `READ_CONFIG 5`, `WRITE_CONFIG 6`.
  - Save is WRITE (NCD "check the configuration and write it, like the System Menu") followed by SET ("Make the same copy the one in use").
  - Apply alone ("replace its working copy and rebuild its network list, leaving NAND alone") is SET.
  - It waits up to 5s for NCD to register after an IOS reload. — [netconfig.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/connections/netconfig.c)
- WNPV calls ioctl 3 `NCD_SetIpConfig`, which conflicts with WiiBrew's and loopj's naming (3 = GetIfConfig, 4 = SetIpConfig). It saves with ioctl 6. — [WNPV ncd.c](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/blob/main/source/ncd.c)
- **Applying changes:**
  - The slippi-wiiconf PR author believed "the IOS keeps the connection cached, so you'd need to restart the app".
  - abdelali221 replied: "You can perform an IOS reload which will load the new configuration". WNPV calls `IOS_ReloadIOS(IOS_GetVersion())` before testing.
  - Bazmoc's WNCE writes a temp file, exits and relaunches to run its test. — [PR #1 thread](https://github.com/project-slippi/slippi-wiiconf/pull/1), [WNPV main.c](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/blob/main/source/main.c), [WNCE main.cpp](https://github.com/Bazmoc/Wii-Network-Config-Editor/blob/main/source/main.cpp)
- **Write safety and brick risk:**
  - WNPV 1.6 (2026-03-23) notes: "Switched to NCD to avoid writing a corrupt configuration". — [WNPV releases](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/releases)
  - WNCE uses `ISFS_GetFile` and a raw `ISFS_WRITE_CONFIGDAT` at fixed offsets (SSID at 1996, password at 2040). It warns that it "makes permanent changes to the NAND… Please make a NAND Backup". — [WNCE README](https://github.com/Bazmoc/Wii-Network-Config-Editor), [Open Shop Channel listing](https://oscwii.org/library/app/WNCE)
- **Slippi Nintendont (v1.13.3, commit bea169e, 2026-10-05):**
  - `kernel/net.c` `NCDInit()` opens `/dev/net/kd/request` (`IOCTL_NWC24_STARTUP`), then `/dev/net/ip/top` (`IOCTL_SO_STARTUP`, `SO_GETHOSTID`).
  - It uses `/dev/net/ncd/manage` only for `GETMACADDRESS`. It never reads or chooses a profile itself.
  - The network starts only if the `NIN_CFG_NETWORK` config bit is set. — [kernel/net.c](https://github.com/project-slippi/Nintendont/blob/slippi/kernel/net.c), [kernel/main.c](https://github.com/project-slippi/Nintendont/blob/slippi/kernel/main.c)
- SLIPPI.md says: "Network initialization should succeed assuming that the user has a valid network connection profile, and that IOS is able to actually establish connectivity". It supports "streaming replay data over Wi-Fi or a USB Ethernet adapter". — [SLIPPI.md](https://github.com/project-slippi/Nintendont/blob/slippi/SLIPPI.md)
- In the Nintendont loader menu, the help text for "Slippi Networking" reads: "Enable Slippi networking. Network settings must be configured in the Wii settings menu in order to use this feature." The only network control in the menu is that toggle. — [loader/source/menu.c](https://github.com/project-slippi/Nintendont/blob/slippi/loader/source/menu.c)
- The loader reads `slippi_console.dat` into memory. If the nickname is empty it falls back to the SYSCONF console nickname, and then to "SlippiConsole". — [loader/source/main.c](https://github.com/project-slippi/Nintendont/blob/slippi/loader/source/main.c), [loader/source/global.c](https://github.com/project-slippi/Nintendont/blob/slippi/loader/source/global.c)

### Inferences
- Slippi Nintendont will use whichever connection has bit 7 set. A tool that edits slot 1 without making it the selected slot (slippi-wiiconf PR, WNCE) only helps if slot 1 is already the selected one. loopj's tool explicitly clears bit 7 on the other slots and sets it on the chosen one.
- Nintendont reloads IOS when it boots Melee, and IOS's NCD re-reads `config.dat` at that point. So a change saved to NAND by any of these tools should take effect on the next Slippi Nintendont launch with no full console reboot. That is a likely but unverified conclusion, based on the IOS-reload comments above.
- `/shared2/sys/net/02/config.dat` isn't a boot-critical file. A corrupt one plausibly breaks networking, not booting. I found no report of a brick from any of these tools, but I also found no authoritative statement that corruption is harmless. Writing through NCD (ioctl 6) is the lower-risk path because IOS validates the data first.

### Gaps
- I found no source confirming what the System Menu does with two "selected" bits, or with header byte 4 left inconsistent with the selected connection's wired bit.
- I found no first-hand report of a console bricked by `config.dat` edits, or of one that definitely wasn't.

## 3. Other homebrew that edits network settings, and GameCube-controller ways in

### Takeaway
Three maintained or usable apps edit `config.dat` with a GameCube controller:

- **loopj's Wii Network Tools** (Oct 2026) is the best fit. It edits all 3 slots (wired or wireless, SSID, security, key, DHCP or static IP and DNS, MTU), selects the connection in use, saves through NCD, runs the System Menu-style connection test, and has full GC-pad and stick navigation with a D-pad on-screen keyboard.
- **WNPV 1.6.1** (abdelali221, Sep 2026) offers all 3 slots, the selected flag, proxy, PPPoE, Wi-Fi scanning, NCD writes, and GC support since 1.6.
- **Bazmoc's WNCE 1.4** (Sep 2023, on Open Shop Channel) edits slot 1 only, with GC support.

The stock System Menu can't be driven with a GC pad. Priiloader can, but has no network settings.

### Cited Findings
- **Wii Network Tools (loopj)**:
  - The repo `loopj/wii-network-tools` was originally named `wii-network-settings`. It was created 2026-10-08, with releases v0.1.0 (2026-10-08) and v0.2.0 (2026-10-24); the last commit was 2026-10-28.
  - Its meta.xml says it "Edits the three connection profiles the System Menu keeps on NAND, wired or wireless, with the SSID, security type and key, DHCP or manual IP and DNS, and MTU… Works with the Wii Remote and the GameCube controller", with `<ahb_access/>`.
  - It also runs DNS/TCP/UDP/iperf3 tests and SO/WD IOS-module conformance suites.
  - The repo has **no license file** (GitHub `license: null`). — [repo](https://github.com/loopj/wii-network-tools), [meta.xml](https://github.com/loopj/wii-network-tools/blob/trunk/meta.xml), [release thread on BitBuilt, 2026-10-08](https://bitbuilt.net/forums/threads/wii-network-settings-homebrew.7502/)
- **Wii Network Tools input and features:**
  - GC mapping: D-pad **or main stick** = directions, A = A, B = B, **Z = Home**, Start = Start, Y = Shift.
  - The on-screen keyboard is cursor-driven ("A Type, B Delete, Start Done, Shift, Cancel"), with a numeric mode for IPs and MTU.
  - Per-connection actions are "Test / Change / Clear / Use". The field labels follow the System Menu's ("Connection Type, SSID, Security, Password, Auto-Obtain IP Address, IP Address, Subnet Mask, Gateway, Auto-Obtain DNS, Primary DNS, Secondary DNS, MTU Value, Save").
  - "Use" or "Test" sets the selected bit on that slot only.
  - Proxy and PMTU flags are preserved but not editable. There is no Wi-Fi scan.
  - On exit it can launch the System Menu or return to the loader (`SYS_RETURNTOMENU`). — [input.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/input.c), [keyboard.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/keyboard.c), [connections.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/connections/connections.c), [main.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/main.c)
- **WNPV (Wii Network Profiles Viewer), abdelali221**:
  - GPL-3.0. Releases: v1.5 (2026-02-15, "Press 2 to Scan for APs"), v1.6 (2026-03-23: "Added keyboard control with D-Pad. Added GC controller compatibility. Switched to NCD to avoid writing a corrupt configuration."), v1.6.1 (2026-09-26: proper WEP key handling).
  - It shows and edits all 3 profiles: connection selected, PMTU, proxy (server, port, user, password), PPPoE, DNS and IP source, interface wired or wireless, SSID, encryption, passkey.
  - It dumps `config.dat` to SD and tests after an IOS reload.
  - GC mapping in `Input.c`: D-pad, A, B, X = "1", Y = "2", R = minus, L = plus, Start = Home.
  - The guide still describes IR-pointer keyboards and calls WNPV the first homebrew with Wi-Fi scanning. — [repo](https://github.com/abdelali221/Wii-Network-Profiles-Viewer), [releases](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/releases), [guide](https://abdelali221.github.io/guides/WNPV.html), [Input.c](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/blob/main/source/Input.c)
- **Wii Network Config Editor (WNCE), Bazmoc**:
  - v1.4, released 2023-09-13. Open Shop Channel lists Wii Remote (1) and GameCube Controller support.
  - It "changes the Network type (Wireless/Wired), SSID, Password, and security type of the first network".
  - It writes raw ISFS and its source lists no static IP. A WolffTech fork was pushed 2026-10-19. — [Open Shop Channel](https://oscwii.org/library/app/WNCE), [GitHub](https://github.com/Bazmoc/Wii-Network-Config-Editor), [WiiBrew page](https://wiibrew.org/wiki/Wii_Network_Config_Editor), [WolffTech fork](https://github.com/WolffTech/Wii-Network-Config-Editor)
- **libogc v3.0.0** (released 25 Jan; the year is inferred as 2026 from a PR comment dated 2026-01-26 linking it) "Added Wi-Fi control implementations" (abdelali221, PR #247). It also adds BSD socket headers and the Tuxedo threading library. — [libogc v3.0.0 release](https://github.com/devkitPro/libogc/releases/tag/v3.0.0)
- **Priiloader** is listed on WiiBrew with GameCube Controller as a supported peripheral; guides tell you to confirm with GC A. — [WiiBrew: Priiloader](https://wiibrew.org/wiki/Priiloader), [wii.hacks.guide Priiloader](https://wii.hacks.guide/priiloader)
- An old GBAtemp thread (circa 2008–09) says no hack lets a GC controller navigate the stock Wii Menu, and suggests autobooting a GC-capable loader instead. This is dated and the only source found. — [GBAtemp: GameCube controller on Wii Menu](https://gbatemp.net/threads/gamecube-controller-on-wii-menu.332426/)
- A GBAtemp thread notes that the "Settings Editor" channel only offers a shortcut to the Internet settings page and doesn't change settings itself. — [GBAtemp: Change Internet settings with a homebrew app](https://gbatemp.net/threads/change-internet-settings-with-a-homebrew-app.318931/)
- RVLoader (Aurelio92) is a loader with GC-controller support that can boot Priiloader from its safe menu. — [RVLoader](https://github.com/Aurelio92/RVLoader)

### Inferences
- For the user's goal (switch networks with only a GC pad from the HBC or Priiloader), **Wii Network Tools already meets it**: pick a slot, Change, type the SSID and password on a D-pad keyboard, Save, Use or Test.
- WNPV is a close second with more options (proxy, Wi-Fi scan), but uses a terser text UI.
- WNCE works but is limited to slot 1 and doesn't set the selected bit.
- WiiXplorer and cMenu turned up nothing network-specific in the searches.
- Either app can sit in `sd:/apps/` and be launched from the HBC with a GC pad. Priiloader can also list it in its homebrew or installed-file options.

### Gaps
- Whether Wii Network Tools or WNPV is listed on the Open Shop Channel: the OSC API query failed.
- I didn't verify USB-keyboard support in the System Menu's Internet settings, or any current System Menu GC-pad patch. Only the dated GBAtemp claim was found.
- There are no field reports yet for Wii Network Tools (the BitBuilt thread has no replies).

## 4. Whether Slippi Nintendont's own menu can set the network

### Takeaway
No. Slippi Nintendont's GC-driven menu has only a "Slippi Networking" on/off toggle, and its help text sends the user to the Wii settings menu. No Slippi Nintendont fork with a network editor was found.

### Cited Findings
- `desc_networking`: "Enable Slippi networking. Network settings must be configured in the Wii settings menu in order to use this feature." The only network UI is the `NIN_CFG_NETWORK` toggle shown as "Slippi Networking : Yes/No". — [loader/source/menu.c](https://github.com/project-slippi/Nintendont/blob/slippi/loader/source/menu.c)
- The kernel uses the IOS stack with the system profile and has no static-IP code of its own. — [kernel/net.c](https://github.com/project-slippi/Nintendont/blob/slippi/kernel/net.c)

### Inferences
- A static IP has to be set in `config.dat` itself (manual IP flags and fields). Any of the editors in section 3 except WNCE can do that.

### Gaps
- I didn't survey every Nintendont fork (e.g. jmlee337's). The search surfaced only mirrors of the same SLIPPI.md.

## 5. How hard a custom libogc app would be (network + nickname + launching Slippi Nintendont)

### Takeaway
Feasible and small, because every piece already exists in open code:

- NCD read, write and apply (three ioctls)
- a GC-pad D-pad keyboard
- the `slippi_console.dat` struct (36 bytes)
- an IOS reload or test

A console-text app is roughly 2–4 days of work; a polished one about 1–2 weeks. Chain-loading Slippi Nintendont is the only part with no example among these repos. A custom app is mainly worth it for a one-screen flow: saved networks from an SD file, then nickname, then launch Melee. Otherwise, use Wii Network Tools for the network and slippi-wiiconf for the nickname.

### Cited Findings
- NCD access is about 100 lines: open `/dev/net/ncd/manage`, ioctlv 5 to read 7004 bytes, ioctlv 6 to write, ioctlv 4 to make it live, plus a 5s wait for NCD after an IOS reload. — [wii-network-tools netconfig.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/connections/netconfig.c), [WNPV ncd.c](https://github.com/abdelali221/Wii-Network-Profiles-Viewer/blob/main/source/ncd.c)
- GC input is `PAD_Init`/`PAD_ScanPads`/`PAD_ButtonsDown` plus stick thresholds; there is a working example. — [wii-network-tools input.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/input.c), [slippi-wiiconf input.cpp](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/input.cpp)
- There are struct definitions to copy: slippi-wiiconf `netconf.h` and WiiBrew's table. The nickname struct `{u32 rtc_bias; char nickname[32];}` is written to `sd:/slippi_console.dat`. — [netconf.h](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/netconf.h), [Slippi.h](https://github.com/project-slippi/slippi-wiiconf/blob/master/source/Slippi.h)
- Connection test: bring the link up with `net_init`, read `net_gethostip()`, then set the tested flag (bit 5). — [wii-network-tools connections.c](https://github.com/loopj/wii-network-tools/blob/trunk/src/connections/connections.c)
- libogc 3.0.0 adds Wi-Fi (WD) control, including the AP scanning that abdelali221 mentioned. — [libogc v3.0.0](https://github.com/devkitPro/libogc/releases/tag/v3.0.0), [PR #1 comment](https://github.com/project-slippi/slippi-wiiconf/pull/1)
- **Licensing:**
  - WNPV is GPL-3.0.
  - slippi-wiiconf is built on libwiigui, which its readme says is "Under GPL License".
  - loopj's repo has no license file, so its code can be read but not legally copied without permission. — [WNPV](https://github.com/abdelali221/Wii-Network-Profiles-Viewer), [slippi-wiiconf readme.txt](https://github.com/project-slippi/slippi-wiiconf/blob/master/readme.txt), [wii-network-tools](https://github.com/loopj/wii-network-tools)
- A Slippi forwarder already exists, `project-slippi/nintendont-autoboot-forwarder` ("a simple forwarder for wii vc to autoboot a included game", last updated 2019). — [repo list](https://github.com/project-slippi/nintendont-autoboot-forwarder)

### Inferences
These effort estimates are my judgement, not sourced:

| Piece | Estimate |
|---|---|
| devkitPro setup and a console-text UI | about 0.5 day |
| NCD read, edit, write and use for 3 slots | about 0.5–1 day |
| D-pad keyboard | about 0.5 day |
| Nickname file | about 1 hour |
| Connection test (IOS reload, `net_init`) | about 0.5 day |
| Launching Slippi Nintendont | about 0.5–1 day |
| Testing on real hardware | about 1 day |

- For the launch step, either load `sd:/apps/Slippi Nintendont/boot.dol` with a small dol loader and pass args, or simply exit to the HBC or Priiloader.
- Real-hardware testing matters because Dolphin's NCD emulation differs; the PR app crashed in Dolphin.
- The riskiest part is the write. Using NCD ioctl 6 rather than a raw ISFS write is the mitigation. Back up the NAND with BootMii first.

### Gaps
- No example was found of a homebrew app that chain-loads Slippi Nintendont's boot.dol with its arguments. Nintendont arg passing (`nincfg`) wasn't researched.
- Whether NCD ioctl 6 rejects bad input (e.g. a WPA key shorter than 8 characters) or stores it as-is wasn't verified.
