/**
 * wii-link.js — the app's own link to the Wiis (docs/WII.md): it takes the
 * Slippi Launcher's place as each Wii's one client and writes each Wii's games
 * where the Launcher would. Everything else reads those files as it always
 * has, whichever of the two wrote them.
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
 *   - An app restarted mid-game goes on with the same file: the Wii holds about
 *     two minutes of play for a client that comes back with its token and place
 *     in the stream (saved in data/wii-link-live.json as each game starts).
 *   - A Wii gone for DARK_MS mid-game has its file closed, as the Launcher does,
 *     so its picture doesn't stand still all night.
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
const { WiiClient, DEFAULT_PORT } = require("./wii-client");
const { createRelay, RELAY_START } = require("./wii-relay");
const { createWriter } = require("./wii-writer");
const { createLateFrames } = require("./late-frames");
const { slippi } = require("../slippi");
const { writeFileAtomic } = require("../atomic-file");

/** A game cut off longer ago than this isn't picked up again: the Wii holds about two minutes of play. */
const RESUME_MS = 100_000;
/** A Wii gone this long mid-game has its file closed. */
const DARK_MS = 45_000;
/** Late enough to show this often in one game, and the dock says so. */
const LATE_NOTE = 3;
/** The command that ends each frame: its number is the first thing in it. */
const FRAME_END = 0x3c;

const REASONS = {
  refused: "Refused: Melee isn't running under Slippi Nintendont",
  unreachable: "No answer: the Wii is off, or on another network",
  busy: "Another program has it: quit the Slippi Launcher",
  quiet: "The link went quiet",
  garbled: "The Wii sent something unreadable",
};

const clock = (t) => new Date(t).toLocaleTimeString("en-GB");
const seconds = (ms) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)}s`;

/** A folder name from a Wii's name, safe on Windows. */
function folderName(name) {
  const s = String(name || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[. ]+$/, "").trim();
  return s.slice(0, 40) || "Wii";
}

/**
 * @param {{ file: string, root?: string, setupOf?: (nick: string) => { id: string, name: string, folder: string }|null,
 *           mirrorOnly?: () => boolean, wiiNetwork: { onBeacon: Function, wiis: Function },
 *           emit: (event: string, payload: any) => void, log?: Console, Client?: typeof WiiClient, darkMs?: number }} deps
 *        setupOf: the setup a Wii with that nickname is; mirrorOnly: only the Launcher's mirror can be shown (Bair)
 */
function createWiiLink({ file, root, setupOf = () => null, mirrorOnly = () => false, wiiNetwork, emit, log = console, Client = WiiClient, darkMs = DARK_MS }) {
  const folderRoot = root || path.join(os.homedir(), "Slippi Wii");
  const liveFile = path.join(path.dirname(file), "wii-link-live.json");
  const saved = { enabled: false, relay: { on: false, lan: false }, wiis: {} };
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.enabled = s.enabled === true;
    if (s.relay && typeof s.relay === "object") saved.relay = { on: s.relay.on === true, lan: s.relay.lan === true };
    if (s.wiis && typeof s.wiis === "object") saved.wiis = s.wiis;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[wii-link] couldn't read ${path.basename(file)} (${err.message}): starting fresh`);
  }

  /** key → { client, writer, relay, game, overflow, … } for each Wii worked with since boot. */
  const live = new Map();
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

  // ── A game across an app restart ──────────────────────────────────────────

  let left = {}; // key → { file, base, token }: the games the last run was writing
  try { left = JSON.parse(fs.readFileSync(liveFile, "utf8")) ?? {}; } catch { /* none */ }

  /** The games being written, for the next run: where each began in its Wii's stream, and the Wii's token. */
  function saveLive() {
    const now = {};
    for (const [key, l] of live) if (l.game && l.base != null) now[key] = { file: l.path, base: l.base, token: l.client.token };
    try {
      writeFileAtomic(liveFile, JSON.stringify(now));
    } catch (err) {
      log.warn(`[wii-link] couldn't save ${path.basename(liveFile)}: ${err.message}`);
    }
  }

  /** Goes on with the game the last run was writing, when the Wii still holds the rest; closes its file when it can't. */
  function pickUp(key, l) {
    const was = left[key];
    delete left[key];
    if (!was?.file) return;
    let age;
    try { age = Date.now() - fs.statSync(was.file).mtimeMs; } catch { return; }
    const got = l.writer.resume(was.file);
    if (!got) return;
    if (age > RESUME_MS || !Number.isInteger(was.base) || !Number.isInteger(was.token)) return l.writer.endCurrentFile();
    l.late.reset(); // what was read again came all at once
    l.resuming = was.base + got.bytes;
    l.client.resumeAt(l.resuming, was.token);
    Object.assign(l, { path: was.file, base: was.base, game: { file: path.basename(was.file), since: got.since } });
  }

  function compose() {
    const heard = new Map(wiiNetwork.wiis().map((w) => [w.mac, w]));
    const wiis = keys().map((key) => {
      const w = saved.wiis[key];
      const l = live.get(key);
      const c = l?.client;
      return {
        key, mac: w.mac ?? null, nick: c?.nick || w.nick || null, ip: w.ip, port: w.port ?? DEFAULT_PORT,
        inUse: w.autoConnect !== false, folder: folderOf(key), setup: setupOf(nickOf(key))?.id ?? null,
        heard: !!(w.mac && heard.get(w.mac)?.heard),
        // On the network, as far as anyone can tell: a Wii let go on another night isn't listed.
        here: w.autoConnect !== false || !!l || !!(w.mac && heard.get(w.mac)?.heard),
        state: saved.enabled && c ? c.state : "off",
        reason: saved.enabled && c?.reason ? REASONS[c.reason] ?? c.reason : null,
        version: c?.version ?? null,
        game: l?.game ?? null,
        overflow: l?.overflow ?? 0,
        late: l?.late.read() ?? null,
        relay: l?.relay ? l.relay.info() : null,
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
      if (mirrorOnly()) notes.push({ level: "warn", text: "Bair Necessities shows the Slippi mirror, and that needs the Slippi Launcher: turn it on below." });
      if (/onedrive/i.test(folderRoot)) notes.push({ level: "warn", text: `${folderRoot} is under OneDrive: a live replay synced mid-game can stall the scoreboard. Set WII_FOLDER outside it.` });
    }
    return { enabled: saved.enabled, folder: folderRoot, relay: saved.relay, wiis, fresh, notes };
  }

  function publish() {
    clearTimeout(publishTimer);
    publishTimer = null;
    const v = compose();
    emit("wii_link", v);
    return v;
  }
  /** Data arrives sixty times a second: the dock hears about it at most once a second. */
  function publishSoon() {
    if (!publishTimer) publishTimer = setTimeout(publish, 1000);
  }

  function openRelay(key, l) {
    l.relay?.close();
    l.relay = saved.enabled && saved.relay.on ? createRelay({ port: relayPort(key), lan: saved.relay.lan, log }) : null;
  }

  /** The client, writer and relay for a Wii, made once and kept. */
  function liveOf(key) {
    let l = live.get(key);
    if (l) return l;
    const w = saved.wiis[key];
    const client = new Client({ ip: w.ip, port: w.port ?? DEFAULT_PORT, log });
    const writer = createWriter({ folder: () => folderOf(key), nick: w.nick || "unknown" });
    // base: where the game being written began in the Wii's stream; null once some of it was skipped.
    l = { client, writer, relay: null, game: null, overflow: 0, path: null, base: null, resuming: null, at: 0, dark: null, late: createLateFrames() };
    live.set(key, l);
    writer.on("error", (err) => log.warn(`[wii-link] ${w.nick || w.ip}: writing the replay failed: ${err.message}`));
    writer.on("new-file", (f) => {
      Object.assign(l, { game: { file: path.basename(f), since: Date.now() }, overflow: 0, path: f, base: l.at });
      l.late.reset();
      saveLive();
      log.log(`[wii-link] ${w.nick || w.ip}: game started → ${path.basename(f)}`);
      publish();
    });
    writer.on("file-complete", (f) => {
      const late = l.path === f ? l.late.read() : null;
      if (late?.count) log.warn(`[wii-link] ${w.nick || w.ip}: frames came late ${late.count} time${late.count === 1 ? "" : "s"} in ${path.basename(f)}, ${seconds(late.worst)} at worst (${clock(late.first)}${late.count === 1 ? "" : ` to ${clock(late.last)}`})${late.seen ? `, ${late.seen} long enough to show: ${late.long.map((x) => `${clock(x.at)} ${seconds(x.late)}`).join(", ")}${late.seen > late.long.length ? ", …" : ""}` : ""}`);
      if (l.path !== f) return; // the next one has started
      Object.assign(l, { game: null, path: null, base: null });
      saveLive();
      publish();
    });
    const { SlpStreamEvent } = slippi();
    writer.getProcessor().on(SlpStreamEvent.RAW, ({ command, payload }) => {
      l.relay?.command(command, payload);
      if (command === FRAME_END) l.late.frame(new DataView(payload.buffer, payload.byteOffset).getInt32(1), Date.now());
    });
    client.on("data", (buf, at) => {
      l.at = at;
      writer.write(buf);
    });
    client.on("overflow", () => {
      l.overflow++;
      if (l.base != null) { l.base = null; saveLive(); }
      log.warn(`[wii-link] ${w.nick || w.ip}: the Wii skipped data it couldn't hold (its buffer overflowed): this game's replay has a gap`);
      publish();
    });
    client.on("handshake", ({ nick, version, at }) => {
      clearTimeout(l.dark);
      l.dark = null;
      if (l.resuming != null) {
        if (at === l.resuming) log.log(`[wii-link] ${w.nick || w.ip}: going on with ${l.game.file}, where it was left`);
        else writer.endCurrentFile(); // another session: the Wii was started again meanwhile
        l.resuming = null;
      }
      log.log(`[wii-link] Connected to ${nick || w.ip} (${w.ip}), Nintendont ${version || "?"}`);
      if (nick && nick !== w.nick) {
        w.nick = nick;
        w.folder = freeFolder(nick, key); // a Wii is known by its nickname everywhere else
        writer.updateSettings({ consoleNickname: nick });
        save();
      }
      fs.mkdirSync(folderOf(key), { recursive: true });
      if (l.game) saveLive(); // the Wii gives out a new token to a session it doesn't know
      publish();
    });
    client.on("state", ({ state, reason }) => {
      if (state === "connected") l.said = null;
      if (state === "waiting" && reason !== l.said) {
        l.said = reason;
        log.log(`[wii-link] ${w.nick || w.ip}: ${REASONS[reason] ?? reason}; trying again`);
      }
      if (state === "waiting" && l.game && !l.dark) {
        l.dark = setTimeout(() => {
          log.warn(`[wii-link] ${w.nick || w.ip}: gone in the middle of a game: ${l.game?.file ?? "its file"} is closed`);
          writer.endCurrentFile();
        }, darkMs);
        l.dark.unref?.();
      }
      publish();
    });
    client.on("lost", (reason) => log.warn(`[wii-link] ${w.nick || w.ip}: lost the link (${REASONS[reason] ?? reason})`));
    openRelay(key, l);
    pickUp(key, l);
    return l;
  }

  function connect(key) {
    if (!saved.enabled) return;
    const w = saved.wiis[key];
    const l = liveOf(key);
    if (!l.relay && saved.relay.on) openRelay(key, l);
    l.client.open(w.ip, w.port ?? DEFAULT_PORT);
  }

  function disconnect(key, { endGame = true } = {}) {
    const l = live.get(key);
    if (!l) return;
    clearTimeout(l.dark);
    l.dark = null;
    l.client.close();
    if (endGame) l.writer.endCurrentFile();
    l.relay?.close();
    l.relay = null;
    l.game = null;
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
    stop() {
      for (const key of live.keys()) disconnect(key);
    },
    /** The app's own end, mid-game: the Wiis let go and the files left for the next run (tests; a killed app needs nothing). */
    leave() {
      for (const key of live.keys()) disconnect(key, { endGame: false });
    },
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
        for (const key of live.keys()) disconnect(key);
      }
      return done();
    },
    /** A Wii, known or only heard, by its key or its hardware address: { key?, mac, nick }, or null. */
    find({ key, mac }) {
      key ||= mac && keys().find((k) => saved.wiis[k].mac === mac);
      if (key) return saved.wiis[key] ? { key, mac: saved.wiis[key].mac ?? null, nick: live.get(key)?.client.nick || saved.wiis[key].nick || null } : null;
      const h = wiiNetwork.wiis().find((w) => w.mac === mac);
      return h ? { mac, nick: h.nick } : null;
    },
    /** Whether a Wii in use is Main. */
    hasMain: () => keys().some((k) => saved.wiis[k].autoConnect !== false && setupOf(nickOf(k))?.id === "main"),
    /** The Wiis this app is connected to now, for the network page: a Wii with a client doesn't announce itself. */
    connected: () => (saved.enabled ? keys().filter((k) => live.get(k)?.client.state === "connected").map((k) => ({ mac: saved.wiis[k].mac ?? null, nick: nickOf(k), ip: saved.wiis[k].ip })) : []),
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
      disconnect(key);
      return done();
    },
    setRelay({ on, lan }) {
      if (on != null) saved.relay.on = !!on;
      if (lan != null) saved.relay.lan = !!lan;
      save();
      for (const [key, l] of live) {
        if (l.client.wanted) openRelay(key, l);
      }
      return done();
    },
  };
}

module.exports = { createWiiLink, folderName, REASONS };
