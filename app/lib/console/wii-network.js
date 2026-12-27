/**
 * wii-network.js — the dock's Wii network: which setup the Wii is
 * on today (direct cable or through a switch), the address to give it there,
 * and the Wiis heard announcing themselves.
 *
 * Listening is passive: Slippi Nintendont broadcasts SLIP_READY (UDP 20582,
 * every 10s) only while nothing is connected to it, and the app never
 * connects from here. A Wii that goes quiet has a client (`connected` says which
 * have this app's own link; the Slippi Launcher's can't be told) or is off. The socket shares the port
 * (`reuseAddr`), as the Launcher's own scanner does.
 *
 * A scan reads the adapters and sweeps the setup's network (net-probe.js,
 * ~3s); it runs when the dock shows it and its last scan is over a
 * minute old, on Scan, on a switch of setup, and when a Wii turns up at a new
 * address. Everything else is worked out again from the last scan.
 *
 * Saved in app/data/wii-network.json (gitignored; atomic): the setup, the
 * adapter picked when there's more than one, the address picked on each
 * network, and the Wiis heard. Sent as `wii_network` (dock only, sticky).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const dgram = require("dgram");
const net = require("./net-plan");
const { writeFileAtomic } = require("../atomic-file");

const PORT = 20582;
const QUIET_MS = 25000;       // two and a half broadcasts missed
const GONE_MS = 12 * 3600_000; // a Wii not heard for this long was another night's
const STALE_SCAN_MS = 60000;
const MODES = ["direct", "switch"];

/**
 * SLIP_READY: "SLIP_READY", the Wii's hardware address (6 bytes), its
 * nickname (32, NUL-padded). Null for anything else on the port.
 */
function parseBeacon(buf) {
  if (buf.length < 16 || buf.toString("latin1", 0, 10) !== "SLIP_READY") return null;
  const mac = [...buf.subarray(10, 16)].map((b) => b.toString(16).padStart(2, "0")).join(":");
  const nick = buf.length > 16 ? buf.toString("utf8", 16, Math.min(buf.length, 48)).replace(/\0[\s\S]*$/, "").trim() : "";
  return { mac, nick };
}

/**
 * @param {{ file: string, emit: (event: string, payload: any) => void, probe: { adapters: Function, sweep: Function },
 *           launcherConsoles: () => { consoles: Array<{ ip: string }> },
 *           connected?: () => Array<{ mac: string|null, nick: string|null, ip: string }>, log?: Console, now?: () => number }} deps
 */
function createWiiNetwork({ file, emit, probe, launcherConsoles, connected = () => [], log = console, now = Date.now }) {
  const saved = { mode: "switch", adapter: null, networks: {}, wiis: {} };
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    if (MODES.includes(s.mode)) saved.mode = s.mode;
    if (typeof s.adapter === "string") saved.adapter = s.adapter;
    if (s.networks && typeof s.networks === "object") saved.networks = s.networks;
    if (s.wiis && typeof s.wiis === "object") saved.wiis = s.wiis;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[wii-net] couldn't read ${path.basename(file)} (${err.message}): starting fresh`);
  }

  let scan = null;            // { adapters, adapterError, adapter, neighbours, at }
  let scanning = null;        // the scan in flight
  let reject = null;          // { key, address }: "Another address" on that network
  let listen = { ok: false, error: "Not listening yet" };
  let view = null;
  let shown = "";             // the Wiis as the view has them
  let socket = null;
  const beaconListeners = new Set();

  function save() {
    try {
      writeFileAtomic(file, JSON.stringify(saved, null, 2));
    } catch (err) {
      log.warn(`[wii-net] couldn't save ${path.basename(file)}: ${err.message}`);
    }
  }

  /** Newest first. */
  const heardWiis = () => Object.entries(saved.wiis)
    .map(([mac, w]) => ({ mac, nick: w.nick, ip: w.ip, since: w.since ?? w.seenAt, seenAt: w.seenAt, heard: now() - w.seenAt < QUIET_MS }))
    .sort((a, b) => b.seenAt - a.seenAt);

  /** Tonight's Wiis: the ones this app is connected to, then the ones heard, newest first. */
  function wiisNow() {
    const mine = connected().map((w) => ({ ...w, connected: true, heard: false }));
    return [...mine, ...heardWiis().filter((w) => now() - w.seenAt < GONE_MS && !mine.some((m) => m.mac === w.mac || m.ip === w.ip)).map((w) => ({ ...w, connected: false }))];
  }

  function compose() {
    const wiis = wiisNow();
    const launcher = launcherConsoles().consoles;
    const unscanned = { mode: saved.mode, scanning: !!scanning, scannedAt: null, network: null, choices: [], settings: null, notes: [] };
    if (!scan) return unscanned;
    const { adapter, choices } = net.chooseAdapter(saved.mode, scan.adapters, wiis, saved.adapter);
    // A pick needs this network's own sweep. Between a switch of setup (or of
    // the network the Wii is heard on) and its scan finishing, the last sweep
    // was of another network, where every address here would look free.
    if (adapter && adapter.name !== scan.adapter?.name) return { ...unscanned, choices };
    const neighbours = adapter ? scan.neighbours : new Map();
    const p = net.plan({
      mode: saved.mode, adapter, adapters: scan.adapters, neighbours, wiis, launcher,
      remembered: saved.networks,
      reject: reject && adapter && reject.key === net.networkKey(adapter, neighbours) ? reject.address : null,
    });
    if (p.key && p.remember && saved.networks[p.key] !== p.remember) {
      saved.networks[p.key] = p.remember;
      save();
    }
    const notes = scan.adapterError ? [{ level: "warn", text: scan.adapterError }, ...p.notes] : p.notes;
    if (!listen.ok) notes.unshift({ level: "warn", text: `Not listening for Wiis: ${listen.error}` });
    return {
      mode: saved.mode, scanning: !!scanning, scannedAt: scan.at,
      network: adapter && { name: adapter.name, address: adapter.address, gateway: adapter.gateway, key: p.key },
      choices, settings: p.settings, notes,
    };
  }

  function publish() {
    view = compose();
    shown = JSON.stringify(wiisNow().map((w) => [w.nick, w.ip, w.connected, w.heard]));
    emit("wii_network", view);
    return view;
  }

  /** Reads the adapters and sweeps the setup's network; one at a time. */
  function rescan() {
    if (scanning) return scanning;
    scanning = (async () => {
      publish();
      const { adapters, error } = await probe.adapters();
      const wiis = wiisNow();
      const { adapter } = net.chooseAdapter(saved.mode, adapters, wiis, saved.adapter);
      let neighbours = new Map();
      let adapterError = error;
      if (adapter) {
        try {
          neighbours = await probe.sweep(adapter, net.scanRange(adapter));
        } catch (err) {
          adapterError = `Couldn't scan ${adapter.name}'s network: ${err.message}`;
        }
      }
      scan = { adapters, adapterError, adapter, neighbours, at: now() };
    })().catch((err) => {
      log.error("[wii-net] scan failed:", err);
    }).finally(() => {
      scanning = null;
      publish();
    });
    return scanning;
  }

  function onBeacon(buf, rinfo) {
    const b = parseBeacon(buf);
    if (!b) return;
    const prev = saved.wiis[b.mac];
    const moved = !prev || prev.ip !== rinfo.address || prev.nick !== b.nick;
    const wasQuiet = !prev || now() - prev.seenAt >= QUIET_MS;
    saved.wiis[b.mac] = { nick: b.nick, ip: rinfo.address, since: wasQuiet ? now() : prev.since ?? prev.seenAt, seenAt: now() };
    for (const fn of beaconListeners) {
      try { fn({ mac: b.mac, nick: b.nick, ip: rinfo.address }); } catch (err) { log.error("[wii-net] beacon listener failed:", err); }
    }
    if (moved) {
      log.log(`[wii-net] Wii "${b.nick}" (${b.mac}) at ${rinfo.address}`);
      save();
      rescan();
    } else if (wasQuiet) {
      publish();
    }
  }

  function start() {
    socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    socket.on("message", onBeacon);
    socket.on("error", (err) => {
      listen = { ok: false, error: err.code === "EADDRINUSE" ? `UDP ${PORT} is held by another program that won't share it` : err.message };
      log.warn(`[wii-net] listening on UDP ${PORT} failed: ${err.message}`);
      publish();
    });
    socket.bind(PORT, () => {
      listen = { ok: true, error: null };
      publish();
    });
    // A Wii that stops broadcasting turns quiet without a packet to say so.
    const quietTimer = setInterval(() => {
      const said = JSON.stringify(wiisNow().map((w) => [w.nick, w.ip, w.connected, w.heard]));
      if (view && said !== shown) publish();
    }, 5000);
    quietTimer.unref();
  }

  function stop() {
    socket?.close();
  }

  return {
    start,
    stop,
    snapshot() {
      if (!scanning && (!scan || now() - scan.at > STALE_SCAN_MS)) rescan();
      return view ?? publish();
    },
    rescan,
    /** The Wiis heard, newest first (`heard`: announcing now, so free for a client; `since`: when it began, if it never stopped). */
    wiis: heardWiis,
    /** Every SLIP_READY, as { mac, nick, ip }: the Wii link connects on these. */
    onBeacon(fn) {
      beaconListeners.add(fn);
      return () => beaconListeners.delete(fn);
    },
    /** @returns {{ ok: boolean, error?: string }} */
    setMode(mode) {
      if (!MODES.includes(mode)) return { ok: false, error: `No setup "${mode}" (${MODES.join(", ")})` };
      if (saved.mode !== mode) {
        saved.mode = mode;
        save();
        rescan();
      }
      return { ok: true };
    },
    /** The operator's pick when the PC is on more than one network. */
    setAdapter(name) {
      if (!scan?.adapters.some((a) => a.name === name)) return { ok: false, error: `No adapter "${name}" in the last scan` };
      saved.adapter = name;
      save();
      rescan();
      return { ok: true };
    },
    /** Another address on today's network: the one suggested is turned down. */
    another() {
      const v = view ?? compose();
      if (!v.network?.key || !v.settings) return { ok: false, error: "No address to replace: Scan first" };
      reject = { key: v.network.key, address: v.settings.address };
      delete saved.networks[v.network.key];
      save();
      publish();
      return { ok: true };
    },
  };
}

module.exports = { createWiiNetwork, parseBeacon };
