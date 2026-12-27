/**
 * wii-link.js — the app's own link to the Wiis (docs/WII.md): it takes the
 * Slippi Launcher's place as each Wii's one client and writes each Wii's games
 * where the Launcher would. Everything else reads those files as it always
 * has, whichever of the two wrote them.
 *
 * This is what's decided about the Wiis: which there are, which are used, what
 * the dock shows of them and where their games go. The connections and the files
 * are wii-engine.js's, which the app runs in a program of its own (wii-keeper.js),
 * so a game goes on being written, and drawn, while the app is started again.
 *
 * Off until the operator turns it on (the dock's Wiis). Off, it connects to
 * nothing, and the Launcher works exactly as it did.
 *
 * On:
 *   - A remembered Wii is connected at once, and whenever it's heard announcing
 *     itself (SLIP_READY, through wii-network.js): a Wii announces only while it
 *     has no client. A Wii not yet remembered is listed, and turning it on (the
 *     dock's switch: setups/manage.js use()) remembers it. A Wii on another network, whose broadcasts can't reach this PC, is
 *     added by address.
 *   - Once connected, a Wii is kept connected (wii-client.js reconnects and
 *     resumes where it was) until the operator turns it off, which
 *     sticks: it's not connected again until it's turned on.
 *   - A Wii's games go to the folder of the setup with its nickname
 *     (`setupOf`: Main's SLP_FOLDER, a side's own), and to <WII_FOLDER>/<its
 *     nickname>/ while it has none, named as the Launcher names them.
 *   - Frames that come late are counted (late-frames.js): a line in the log for each
 *     game that had some, and a note on the dock from LATE_NOTE long enough to show.
 *   - With the relay on, each connected Wii is also served on 53741 + its
 *     place in the list (wii-relay.js), to this PC only unless LAN is on.
 *
 * Saved in app/data/consoles.json (gitignored; atomic). Sent as `wii_link`
 * (dock only, sticky).
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { DEFAULT_PORT } = require("./wii-client");
const { RELAY_START } = require("./wii-relay");
const { createEngine, REASONS, seconds } = require("./wii-engine");
const { writeFileAtomic } = require("../atomic-file");

/** Late enough to show this often in one game, and the dock says so. */
const LATE_NOTE = 3;

/** A folder name from a Wii's name, safe on Windows. */
function folderName(name) {
  const s = String(name || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[. ]+$/, "").trim();
  return s.slice(0, 40) || "Wii";
}

/**
 * @param {{ file: string, root?: string, setupOf?: (nick: string) => { id: string, name: string, folder: string }|null,
 *           mirrorOnly?: () => boolean, wiiNetwork: { onBeacon: Function, wiis: Function },
 *           emit: (event: string, payload: any) => void, log?: Console, makeEngine?: (o: { liveFile: string, say: Function }) => object,
 *           Client?: Function, darkMs?: number }} deps
 *        makeEngine: wii-keeper-client.js's in the app; without it the engine runs in here. Client, darkMs: the engine's (tests)
 *        setupOf: the setup a Wii with that nickname is; mirrorOnly: Bair is on, and has only the Launcher's mirror to show
 */
function createWiiLink({ file, root, setupOf = () => null, mirrorOnly = () => false, wiiNetwork, emit, log = console, Client, darkMs, makeEngine = (o) => createEngine({ ...o, Client, darkMs }) }) {
  const folderRoot = root || path.join(os.homedir(), "Slippi Wii");
  const saved = { enabled: false, relay: { on: false, lan: false }, wiis: {} };
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.enabled = s.enabled === true;
    if (s.relay && typeof s.relay === "object") saved.relay = { on: s.relay.on === true, lan: s.relay.lan === true };
    if (s.wiis && typeof s.wiis === "object") saved.wiis = s.wiis;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[wii-link] couldn't read ${path.basename(file)} (${err.message}): starting fresh`);
  }

  /** key → its status, as the engine last said it (wii-engine.js), for each Wii worked with since boot. */
  const live = new Map();
  const told = new Map(); // key → the name and folder the engine has for it
  const engine = makeEngine({ liveFile: path.join(path.dirname(file), "wii-link-live.json"), say: hear });
  let publishTimer = null;
  let lastOffer = "[]"; // the heard-but-unknown Wiis the dock was last shown

  function save() {
    try {
      writeFileAtomic(file, JSON.stringify(saved, null, 2));
    } catch (err) {
      log.warn(`[wii-link] couldn't save ${path.basename(file)}: ${err.message}`);
    }
  }

  const keys = () => Object.keys(saved.wiis);
  const nickOf = (key) => saved.wiis[key].nick || saved.wiis[key].folder;
  const folderOf = (key) => setupOf(nickOf(key))?.folder ?? path.join(folderRoot, saved.wiis[key].folder);
  const relayPort = (key) => RELAY_START + Math.max(0, keys().indexOf(key));

  /** A name for a Wii's own folder that no other remembered Wii has. */
  function freeFolder(name, but = null) {
    const taken = new Set(keys().filter((k) => k !== but).map((k) => saved.wiis[k].folder.toLowerCase()));
    const base = folderName(name);
    let folder = base;
    for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${base} ${n}`;
    return folder;
  }

  function compose() {
    const heard = new Map(wiiNetwork.wiis().map((w) => [w.mac, w]));
    const wiis = keys().map((key) => {
      const w = saved.wiis[key];
      const l = live.get(key);
      return {
        key, mac: w.mac ?? null, nick: l?.nick || w.nick || null, ip: w.ip, port: w.port ?? DEFAULT_PORT,
        inUse: w.autoConnect !== false, folder: folderOf(key), setup: setupOf(nickOf(key))?.id ?? null,
        heard: !!(w.mac && heard.get(w.mac)?.heard),
        // On the network, as far as anyone can tell: a Wii let go on another night isn't listed.
        here: w.autoConnect !== false || !!l || !!(w.mac && heard.get(w.mac)?.heard),
        state: saved.enabled && l ? l.state : "off",
        reason: saved.enabled && l?.reason ? REASONS[l.reason] ?? l.reason : null,
        version: l?.version ?? null,
        game: l?.game ?? null,
        overflow: l?.overflow ?? 0,
        late: l?.late ?? null,
        relay: l?.relay ?? null,
      };
    });
    // Heard but never connected: offered.
    const fresh = [...heard.values()]
      .filter((h) => h.heard && !keys().some((k) => saved.wiis[k].mac === h.mac))
      .map((h) => ({ mac: h.mac, nick: h.nick, ip: h.ip }));
    const notes = [];
    if (saved.enabled) {
      for (const w of wiis) if (w.overflow) notes.push({ level: "warn", text: `${w.nick || w.ip} fell too far behind and skipped part of this game: its replay has a gap.` });
      for (const w of wiis) if (w.inUse && w.late?.seen >= LATE_NOTE) notes.push({ level: "warn", text: `${w.nick || w.ip}'s ${w.game ? "" : "last "}game reached this PC late ${w.late.seen} times, ${seconds(w.late.worst)} at worst: check its network cable, adapter and switch.` });
      if (wiis.length && !wiis.some((w) => w.inUse && w.setup === "main")) notes.push({ level: "warn", text: "No Wii is Main now: the next one you turn on is." });
      if (mirrorOnly()) notes.push({ level: "warn", text: "Bair Necessities shows the Slippi mirror here, and that needs the Slippi Launcher: turn it on below. For our own player instead, run app/scripts/bair-obs.js with Bair's scenes open in OBS." });
      if (/onedrive/i.test(folderRoot)) notes.push({ level: "warn", text: `${folderRoot} is under OneDrive: a live replay synced mid-game can stall the scoreboard. Set WII_FOLDER outside it.` });
    }
    return { enabled: saved.enabled, folder: folderRoot, relay: saved.relay, wiis, fresh, notes };
  }

  function publish() {
    clearTimeout(publishTimer);
    publishTimer = null;
    tellFolders();
    const v = compose();
    emit("wii_link", v);
    return v;
  }
  /** Data arrives sixty times a second: the dock hears about it at most once a second. */
  function publishSoon() {
    if (!publishTimer) publishTimer = setTimeout(publish, 1000);
  }

  const relayOf = (key) => (saved.enabled && saved.relay.on ? { port: relayPort(key), lan: saved.relay.lan } : null);

  /** A Wii's name and folder, to the engine, when either has changed: a setup added, renamed or taken off changes which Wii feeds which. */
  function tellFolder(key) {
    const is = { nick: saved.wiis[key].nick, folder: folderOf(key) };
    const json = JSON.stringify(is);
    if (told.get(key) === json) return;
    told.set(key, json);
    engine.named(key, is);
  }
  function tellFolders() {
    for (const key of told.keys()) tellFolder(key);
  }

  /** What the engine says. */
  function hear(e) {
    if (e.type === "log") return void log[e.level](e.text);
    const w = saved.wiis[e.key];
    if (!w) return;
    if (e.type === "status") {
      live.set(e.key, e.status);
      return void publish();
    }
    if (e.type !== "handshake") return;
    if (e.nick && e.nick !== w.nick) {
      w.nick = e.nick;
      w.folder = freeFolder(e.nick, e.key); // a Wii is known by its nickname everywhere else
      save();
    }
    fs.mkdirSync(folderOf(e.key), { recursive: true });
    tellFolder(e.key);
  }

  function connect(key) {
    if (!saved.enabled) return;
    const w = saved.wiis[key];
    const is = { nick: w.nick, folder: folderOf(key) };
    told.set(key, JSON.stringify(is));
    engine.open(key, { ip: w.ip, port: w.port ?? DEFAULT_PORT, ...is, relay: relayOf(key) });
  }

  function onBeacon({ mac, nick, ip }) {
    const key = keys().find((k) => saved.wiis[k].mac === mac);
    if (!key) {
      // A Wii it doesn't know is offered on the card, on or off: tell the
      // dock when the offer changes, not on every beacon.
      const offer = JSON.stringify(compose().fresh);
      if (offer !== lastOffer) { lastOffer = offer; publishSoon(); }
      return;
    }
    const w = saved.wiis[key];
    if (w.ip !== ip) {
      log.log(`[wii-link] ${nick || mac} is now at ${ip} (was ${w.ip})`);
      w.ip = ip;
      save();
    }
    // Announcing means no client: whatever this side thought, it isn't connected.
    if (saved.enabled && w.autoConnect !== false) connect(key);
  }

  function add({ mac = null, nick = "", ip, port = DEFAULT_PORT }) {
    const at = (w) => w.ip === ip && (w.port ?? DEFAULT_PORT) === port && !w.mac;
    let key = mac ? keys().find((k) => saved.wiis[k].mac === mac) : keys().find((k) => at(saved.wiis[k]));
    if (!key) {
      key = mac || `ip:${ip}${port === DEFAULT_PORT ? "" : `:${port}`}`;
      const folder = freeFolder(nick || (mac ? `Wii ${mac.slice(-5).replace(":", "")}` : `Wii ${ip}`));
      saved.wiis[key] = { mac, nick, ip, port, folder, autoConnect: true };
    }
    return key;
  }

  const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const fail = (error) => ({ ok: false, error });
  const done = () => { publish(); return { ok: true }; };

  /** Every Wii that isn't let go. One that's off is tried now and then, and at once when it's heard. */
  function connectAll() {
    for (const key of keys()) if (saved.wiis[key].autoConnect !== false) connect(key);
  }

  return {
    start() {
      wiiNetwork.onBeacon(onBeacon);
      if (saved.enabled) connectAll();
      publish();
    },
    stop() { engine.stop(); },
    /** The app's own end, mid-game: the Wiis let go and the files left for the next run (tests; a killed app needs nothing). */
    leave() { engine.leave(); },
    snapshot: compose,
    enabled: () => saved.enabled,
    /** Where a Wii's games go, made if it isn't there; null: no such Wii. */
    folder(key) {
      if (!saved.wiis[key]) return null;
      fs.mkdirSync(folderOf(key), { recursive: true });
      return folderOf(key);
    },
    /** A setup was added, renamed or taken off: which Wii feeds which. */
    publish,

    setEnabled(on) {
      on = !!on;
      if (saved.enabled === on) return done();
      saved.enabled = on;
      save();
      if (on) {
        log.log("[wii-link] On: the app connects to the Wiis itself");
        connectAll();
      } else {
        log.log("[wii-link] Off: the Slippi Launcher has the Wiis");
        engine.stop();
      }
      return done();
    },
    /** A Wii, known or only heard, by its key or its hardware address: { key?, mac, nick }, or null. */
    find({ key, mac }) {
      key ||= mac && keys().find((k) => saved.wiis[k].mac === mac);
      if (key) return saved.wiis[key] ? { key, mac: saved.wiis[key].mac ?? null, nick: live.get(key)?.nick || saved.wiis[key].nick || null } : null;
      const h = wiiNetwork.wiis().find((w) => w.mac === mac);
      return h ? { mac, nick: h.nick } : null;
    },
    /** Whether a Wii in use is Main. */
    hasMain: () => keys().some((k) => saved.wiis[k].autoConnect !== false && setupOf(nickOf(k))?.id === "main"),
    /** The Wiis this app is connected to now, for the network page: a Wii with a client doesn't announce itself. */
    connected: () => (saved.enabled ? keys().filter((k) => live.get(k)?.state === "connected").map((k) => ({ mac: saved.wiis[k].mac ?? null, nick: nickOf(k), ip: saved.wiis[k].ip })) : []),
    /** Connect to a Wii: one heard (`mac`), one remembered (`key`), or one by address (`ip`). Remembered, and sticks. */
    connect({ key, mac, ip, port }) {
      if (!saved.enabled) return fail("The Slippi Launcher has the Wiis: turn that off first");
      const p = port == null || port === "" ? DEFAULT_PORT : Number(port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) return fail("The port must be 1–65535");
      if (!key) {
        if (mac) {
          const h = wiiNetwork.wiis().find((w) => w.mac === mac);
          if (!h) return fail("That Wii hasn't been heard");
          key = add({ mac, nick: h.nick, ip: h.ip, port: p });
        } else if (ip) {
          if (!IPV4.test(String(ip))) return fail(`"${ip}" isn't an IPv4 address`);
          key = add({ ip: String(ip), port: p });
        }
      }
      if (!key || !saved.wiis[key]) return fail("No such Wii");
      saved.wiis[key].autoConnect = true;
      save();
      connect(key);
      return { ...done(), key };
    },
    /** Lets a Wii go, and keeps it let go: it isn't connected again until it's turned on. */
    disconnect(key) {
      if (!saved.wiis[key]) return fail("No such Wii");
      saved.wiis[key].autoConnect = false;
      save();
      engine.close(key);
      return done();
    },
    setRelay({ on, lan }) {
      if (on != null) saved.relay.on = !!on;
      if (lan != null) saved.relay.lan = !!lan;
      save();
      for (const key of live.keys()) engine.relay(key, relayOf(key));
      return done();
    },
  };
}

module.exports = { createWiiLink, folderName, REASONS };
