/**
 * net-plan.js — the day's network → the address to give the Wii, and what's
 * wrong with the link. Pure: the PC's adapters, the addresses answering on the
 * network and the Wiis heard come in; what the dock's Wii network shows comes out.
 *
 * Two setups, one connection slot each on the Wii (Wii Network Tools keeps
 * three, and "Use" picks one):
 *
 * - **Direct cable**: the Wii's adapter plugged into this PC, which shares its
 *   connection (Windows ICS). ICS always puts the PC at 192.168.137.1, so the
 *   Wii's static address there is the same at every venue: typed once.
 * - **Through a switch**: the Wii and this PC on the venue's router. Its
 *   addresses change with the venue, so the dock suggests one that nothing is
 *   using today and remembers it for that network (its subnet and its router's
 *   hardware address), so a venue visited again gets the same one.
 *
 * Nobody outside the router knows its DHCP pool, so no static address is
 * guaranteed outside it. The pick is the middle of the widest free run near the
 * top of the range (TP-Link, D-Link and Linksys pools stop at .199 or below; a
 * router that leases the whole range still checks an address is unanswered
 * before handing it out), and every scan checks it's still free: a device that
 * took it while the Wii was off moves the suggestion, and the dock says so.
 *
 * The Wii announces itself (SLIP_READY) with its own Wi-Fi hardware address
 * even on a USB adapter, which answers the network with the adapter's: seen
 * 2026-12-09 (d8:6b:f7:… announced, 8c:ae:4c:… on the wire). So the Wii's own
 * address on the network is whatever answers at the address it announced from.
 */
"use strict";

const ICS_HOST = "192.168.137.1";
const ICS_WII = "192.168.137.50";
const DIRECT_KEY = "192.168.137.0/24 via no router"; // networkKey() of ICS's adapter

const ipToInt = (ip) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
const intToIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
const isIp = (s) => typeof s === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(s);

/** @returns {{ network: number, broadcast: number, prefix: number, mask: string }} */
function subnetOf(address, mask) {
  const m = ipToInt(mask);
  const network = (ipToInt(address) & m) >>> 0;
  return { network, broadcast: (network | (~m >>> 0)) >>> 0, prefix: m.toString(2).replace(/0+$/, "").length, mask };
}

const inSubnet = (net, ip) => isIp(ip) && ((ipToInt(ip) & ipToInt(net.mask)) >>> 0) === net.network;

/**
 * The addresses scanned and picked from: the subnet's hosts, or for a subnet
 * wider than /24 (a venue's /22 or /16) the /24 around this PC, where the Wii
 * is in reach of a sweep of 254 addresses.
 * @returns {[number, number]}
 */
function scanRange(adapter) {
  const net = subnetOf(adapter.address, adapter.mask);
  if (net.prefix >= 24) return [net.network + 1, net.broadcast - 1];
  const base = (ipToInt(adapter.address) & 0xffffff00) >>> 0;
  return [base + 1, base + 254];
}

/**
 * The middle of the widest run of free addresses near the top of the range
 * (78–94% of the way up: .199–.240 of a /24), else in the whole range.
 * @param {[number, number]} range
 * @param {(n: number) => boolean} isFree
 * @returns {number|null}
 */
function pickAddress([lo, hi], isFree) {
  const n = hi - lo + 1;
  for (const [a, b] of [[lo + Math.round(n * 0.78), lo + Math.round(n * 0.94)], [lo, hi]]) {
    let best = null;
    for (let i = a, start = null; i <= b + 1; i++) {
      if (i <= b && isFree(i)) { if (start == null) start = i; continue; }
      if (start != null && (!best || i - start > best[1] - best[0])) best = [start, i];
      start = null;
    }
    if (best) return best[0] + Math.floor((best[1] - best[0] - 1) / 2);
  }
  return null;
}

const VIRTUAL = /vEthernet|VirtualBox|VMware|Bluetooth|Loopback|Tailscale|ZeroTier|Hamachi/i;
const WIRELESS = /wi-?fi|wireless|wlan/i;

/**
 * The adapter facing the Wii in this setup.
 * - direct: the one ICS gave 192.168.137.1.
 * - switch: one with a router, not ICS's: the one the Wii was heard on, else the
 *   operator's pick, else a wired one before Wi-Fi.
 * @param {"direct"|"switch"} mode
 * @param {Array<{ name: string, address: string, mask: string, gateway: string|null }>} adapters
 * @param {Array<{ ip: string }>} wiis — heard, newest first
 * @param {string|null} preferred — an adapter's name
 */
function chooseAdapter(mode, adapters, wiis, preferred) {
  const usable = adapters.filter((a) => !VIRTUAL.test(a.name) && !a.address.startsWith("169.254."));
  if (mode === "direct") return { adapter: usable.find((a) => a.address === ICS_HOST) ?? null, choices: [] };
  const choices = usable.filter((a) => a.gateway && a.address !== ICS_HOST);
  const heardOn = choices.find((a) => wiis.some((w) => inSubnet(subnetOf(a.address, a.mask), w.ip)));
  const adapter = heardOn ?? choices.find((a) => a.name === preferred)
    ?? [...choices].sort((a, b) => Number(WIRELESS.test(a.name)) - Number(WIRELESS.test(b.name)))[0] ?? null;
  return { adapter, choices: choices.map((a) => a.name) };
}

/** The network's name in the saved suggestions: its subnet and its router. */
function networkKey(adapter, neighbours) {
  const net = subnetOf(adapter.address, adapter.mask);
  const router = adapter.gateway ? (neighbours.get(adapter.gateway) ?? adapter.gateway) : "no router";
  return `${intToIp(net.network)}/${net.prefix} via ${router}`;
}

/**
 * @param {object} input
 * @param {"direct"|"switch"} input.mode
 * @param {object|null} input.adapter — chooseAdapter()'s
 * @param {Array<object>} input.adapters — every adapter, for "the Wii is on another network"
 * @param {Map<string, string>} input.neighbours — ip → hardware address, from the sweep of this adapter's network
 * @param {Array<{ mac: string, nick: string, ip: string, heard: boolean }>} input.wiis — newest first
 * @param {Record<string, string>} input.remembered — network key → the Wii's address there
 * @param {string|null} [input.reject] — the address "Another address" turned down
 * @param {Array<{ ip: string }>} input.launcher — the Slippi Launcher's console addresses
 * @returns {{ key: string|null, settings: object|null, remember: string|null, notes: Array<{ level: "error"|"warn"|"info"|"ok", text: string }> }}
 */
function plan({ mode, adapter, adapters, neighbours, wiis, remembered, reject = null, launcher }) {
  const notes = [];
  if (!adapter) {
    notes.push(mode === "direct"
      ? { level: "error", text: "No adapter here is at 192.168.137.1, so this PC isn't sharing its connection over the cable (or the cable's out, or the Wii's off). In Network Connections, open the adapter with the internet → Properties → Sharing, tick \"Allow other network users to connect\", and pick the adapter the Wii's cable is in." }
      : { level: "error", text: "This PC isn't on a network with a router. Plug it into the venue's router or switch (or join its Wi-Fi), then Scan." });
    for (const wii of wiis) notes.push(wiiWhere(wii, adapters, null));
    // The cable's address doesn't depend on today's network: the slot can be
    // typed before sharing is on.
    const settings = mode === "direct"
      ? { address: remembered[DIRECT_KEY] ?? ICS_WII, mask: "255.255.255.0", gateway: ICS_HOST, dns1: ICS_HOST, dns2: "" }
      : null;
    return { key: null, settings, remember: null, notes };
  }

  const net = subnetOf(adapter.address, adapter.mask);
  const range = scanRange(adapter);
  const key = networkKey(adapter, neighbours);
  const wiiWire = new Set(wiis.map((w) => neighbours.get(w.ip)).filter(Boolean));
  const own = new Set([adapter.address, adapter.gateway, adapter.dhcpServer, ...(adapter.dns ?? [])].filter(isIp));
  const holder = (ip) => (own.has(ip) ? "this network's own" : wiiWire.has(neighbours.get(ip)) ? null : neighbours.get(ip) ?? null);
  const inRange = (ip) => isIp(ip) && ipToInt(ip) >= range[0] && ipToInt(ip) <= range[1];

  let address = remembered[key] ?? (mode === "direct" ? ICS_WII : null);
  if (address === reject) address = null;
  if (address && (!inRange(address) || holder(address))) {
    if (remembered[key]) notes.push({ level: "warn", text: `${address} was the Wii's address on this network, but another device (${holder(address) ?? "outside the range"}) has it now. Set the Wii's slot to the address below instead.` });
    address = null;
  }
  if (!address) {
    const picked = pickAddress(range, (n) => !holder(intToIp(n)) && !wiis.some((w) => w.ip === intToIp(n)) && intToIp(n) !== reject && intToIp(n) !== adapter.address);
    address = picked == null ? null : intToIp(picked);
  }
  if (!address) notes.push({ level: "error", text: `Every address from ${intToIp(range[0])} to ${intToIp(range[1])} answered the scan. Use the slot's automatic setting here.` });

  const dns = (adapter.dns ?? []).filter(isIp);
  const settings = address && {
    address,
    mask: adapter.mask,
    gateway: adapter.gateway ?? adapter.address,
    dns1: dns[0] ?? adapter.gateway ?? adapter.address,
    dns2: dns[1] ?? "",
  };

  for (const wii of wiis) notes.push(wiiWhere(wii, adapters, adapter));
  if (!wiis.length) notes.push({ level: "info", text: launcher.length ? "No Wii is looking for a connection. One the Slippi Launcher is connected to doesn't show here." : "No Wii found yet. Start Melee on it in Slippi Nintendont: it's found within 10 seconds. If it isn't, look at its cable and its address, and check that Windows Firewall lets Node receive on this network." });

  // Where the Launcher should point: a Wii where it is now, if one's in reach. An address on
  // this network that nothing is heard at may well be right: a Wii with a client is silent.
  const near = wiis.filter((w) => inSubnet(net, w.ip)).map((w) => w.ip);
  const target = near[0] ?? address;
  for (const c of launcher) {
    const lost = !inSubnet(net, c.ip) || (near.length === 1 && launcher.length === 1);
    if (target && lost && c.ip !== target && !near.includes(c.ip)) notes.push({ level: "warn", text: `The Slippi Launcher's console mirror points at ${c.ip}. Change it to ${target} (Launcher → Console Mirror → the connection's Edit).` });
  }
  return { key, settings, remember: address, notes };
}

/** One note on where a Wii is, against this setup's network. */
function wiiWhere(wii, adapters, adapter) {
  const name = wii.nick || "A Wii";
  if (wii.connected) return { level: "ok", text: `${name}: connected, at ${wii.ip}` };
  if (adapter && inSubnet(subnetOf(adapter.address, adapter.mask), wii.ip)) {
    return { level: "ok", text: wii.heard ? `${name}: ready to connect, at ${wii.ip}` : `${name}: quiet now, last at ${wii.ip}. It's off, or another program is connected to it` };
  }
  const other = adapters.find((a) => inSubnet(subnetOf(a.address, a.mask), wii.ip));
  if (other) return { level: "warn", text: `${name} is on ${other.name}'s network (${wii.ip}), not this setup's. Pick the other setup above, or press Use on the right slot in Wii Network Tools.` };
  return { level: "warn", text: `${name} is at ${wii.ip}, which isn't on any of this PC's networks, so nothing here can reach it. Its slot is still set for another network: type the address below into the slot this setup uses.` };
}

/**
 * `arp -a -N <address>` → ip → hardware address (aa:bb:…), the network's
 * broadcast and multicast entries left out. The words between are Windows'
 * language; only the two columns are read.
 */
function parseArp(text) {
  const found = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5})\s/i.exec(line);
    if (!m) continue;
    const mac = m[2].toLowerCase().replace(/-/g, ":");
    if (mac === "ff:ff:ff:ff:ff:ff" || mac === "00:00:00:00:00:00" || mac.startsWith("01:00:5e")) continue;
    found.set(m[1], mac);
  }
  return found;
}

module.exports = { plan, chooseAdapter, networkKey, scanRange, pickAddress, parseArp, subnetOf, ipToInt, intToIp, ICS_HOST };
