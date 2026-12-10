/**
 * wii-link.js — the app's own link to the Wiis (docs/MIRROR.md, phase 1): it
 * takes the Slippi Launcher's place as each Wii's one client and writes each
 * Wii's games into a folder of its own, and the game source watches the
 * on-air Wii's folder in place of SLP_FOLDER.
 *
 * Off until the operator turns it on (Setup → Wiis). Off, it connects to
 * nothing and the game source watches SLP_FOLDER as before, so the Launcher
 * works exactly as it did.
 *
 * On:
 *   - A remembered Wii is connected the moment it's heard announcing itself
 *     (SLIP_READY, through wii-network.js): a Wii announces only while it has
 *     no client, so an announcing Wii is free. A Wii not yet remembered is
 *     listed, and Connect remembers it. A Wii on another network, whose
 *     broadcasts can't reach this PC, is added by address.
 *   - Once connected, a Wii is kept connected (wii-client.js reconnects and
 *     resumes where it was) until the operator presses Disconnect, which
 *     sticks: it's not connected again until Connect.
 *   - One Wii is on air. The first one connected is, until the operator picks
 *     another. Switching mid-game: the game under way on the new Wii is
 *     ignored, scoring starts with its next one (game-source.js setFolder).
 *   - Each Wii's games go to <WII_FOLDER>/<its name>/, named as the Launcher
 *     names them.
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
const { slippi } = require("../slippi");

const REASONS = {
  refused: "Refused: Melee isn't running under Slippi Nintendont",
  unreachable: "No answer: the Wii is off, or on another network",
  busy: "Another program has it (the Slippi Launcher's mirror?)",
  quiet: "The link went quiet",
  garbled: "The Wii sent something unreadable",
};

/** A folder name from a Wii's name, safe on Windows. */
function folderName(name) {
  const s = String(name || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[. ]+$/, "").trim();
  return s.slice(0, 40) || "Wii";
}

/**
 * A file writer that closes the game it has open before starting another:
 * a Wii reset mid-game sends a new game with no end to the last, and slippi-js's
 * writer would leave that file open, its length never written.
 */
function makeWriter(folderPath, consoleNickname) {
  const { SlpFileWriter } = slippi();
  class Writer extends SlpFileWriter {
    _handleNewGame() {
      this._handleEndGame();
      super._handleNewGame();
    }
  }
  return new Writer({ folderPath, consoleNickname });
}

/**
 * @param {{ file: string, root?: string, source: { setFolder: (dir: string|null) => void },
 *           wiiNetwork: { onBeacon: Function, wiis: Function }, launcherConsoles: () => { consoles: Array<{ ip: string }> },
 *           emit: (event: string, payload: any) => void, log?: Console, Client?: typeof WiiClient }} deps
 */
function createWiiLink({ file, root, source, wiiNetwork, launcherConsoles, emit, log = console, Client = WiiClient }) {
  const folderRoot = root || path.join(os.homedir(), "Slippi Wii");
  const saved = { enabled: false, onAir: null, relay: { on: false, lan: false }, wiis: {} };
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.enabled = s.enabled === true;
    if (typeof s.onAir === "string") saved.onAir = s.onAir;
    if (s.relay && typeof s.relay === "object") saved.relay = { on: s.relay.on === true, lan: s.relay.lan === true };
    if (s.wiis && typeof s.wiis === "object") saved.wiis = s.wiis;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[wii-link] couldn't read ${path.basename(file)} (${err.message}): starting fresh`);
  }

  /** key → { client, writer, relay, game, now, overflow } for each Wii worked with since boot. */
  const live = new Map();
  /** Who hears each Wii's game as it's written (lib/console/mirror.js): see watch(). */
  const watchers = [];
  const tell = (evt) => {
    for (const fn of watchers) {
      try { fn(evt); } catch (err) { log.error("[wii-link] a watcher threw:", err); }
    }
  };
  let publishTimer = null;
  let lastOffer = "[]"; // the heard-but-unknown Wiis the dock was last shown

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      log.warn(`[wii-link] couldn't save ${path.basename(file)}: ${err.message}`);
    }
  }

  const keys = () => Object.keys(saved.wiis);
  const folderOf = (key) => path.join(folderRoot, saved.wiis[key].folder);
  const relayPort = (key) => RELAY_START + Math.max(0, keys().indexOf(key));

  /** The game source follows the on-air Wii's folder while the link is on. */
  function follow() {
    const key = saved.enabled && saved.onAir && saved.wiis[saved.onAir] ? saved.onAir : null;
    if (key) fs.mkdirSync(folderOf(key), { recursive: true });
    source.setFolder(key ? folderOf(key) : null);
    tell({ type: "on-air", key });
  }

  function compose() {
    const heard = new Map(wiiNetwork.wiis().map((w) => [w.mac, w]));
    const launcher = new Set(launcherConsoles().consoles.map((c) => c.ip));
    const wiis = keys().map((key) => {
      const w = saved.wiis[key];
      const l = live.get(key);
      const c = l?.client;
      return {
        key, mac: w.mac ?? null, nick: c?.nick || w.nick || null, ip: w.ip, port: w.port ?? DEFAULT_PORT,
        autoConnect: w.autoConnect !== false, folder: folderOf(key), onAir: key === saved.onAir,
        capture: w.capture === true,
        heard: !!(w.mac && heard.get(w.mac)?.heard),
        state: saved.enabled && c ? c.state : "off",
        reason: saved.enabled && c?.reason ? REASONS[c.reason] ?? c.reason : null,
        version: c?.version ?? null,
        game: l?.game ?? null,
        overflow: l?.overflow ?? 0,
        relay: l?.relay ? l.relay.info() : null,
      };
    });
    // Heard but never connected: offered.
    const fresh = [...heard.values()]
      .filter((h) => h.heard && !keys().some((k) => saved.wiis[k].mac === h.mac))
      .map((h) => ({ mac: h.mac, nick: h.nick, ip: h.ip }));
    const notes = [];
    if (saved.enabled) {
      for (const w of wiis) {
        if (launcher.has(w.ip)) {
          notes.push({ level: "warn", text: `The Slippi Launcher's console mirror is set to ${w.nick || w.ip} (${w.ip}). Quit the Launcher or remove it there: a Wii takes one client.` });
        }
        if (w.overflow) notes.push({ level: "warn", text: `${w.nick || w.ip} fell too far behind and skipped data ${w.overflow}× this game: its replay has a gap.` });
      }
      if (!wiis.some((w) => w.onAir)) notes.push({ level: "info", text: "No Wii on air: games are read from the Slippi folder until one is." });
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
    const writer = makeWriter(folderOf(key), w.nick || "unknown");
    // `now`: the game being written, for the mirror: its full path, the newest
    // frame the Wii has sent, its stage, and how it ended (null until it has).
    l = { client, writer, relay: null, game: null, now: null, overflow: 0 };
    live.set(key, l);
    writer.on("error", (err) => log.warn(`[wii-link] ${w.nick || w.ip}: writing the replay failed: ${err.message}`));
    writer.on("new-file", (f) => {
      l.game = { file: path.basename(f), since: Date.now() };
      l.now = { path: f, frame: null, stage: null, end: null };
      l.overflow = 0;
      log.log(`[wii-link] ${w.nick || w.ip}: game started → ${path.basename(f)}`);
      publish();
      tell({ type: "game", key });
    });
    writer.on("file-complete", () => {
      l.game = null;
      l.now = null;
      publish();
      tell({ type: "closed", key });
    });
    const { SlpStreamEvent, Command } = slippi();
    writer.getProcessor().on(SlpStreamEvent.COMMAND, ({ command, payload }) => {
      if (!l.now) return;
      if (command === Command.FRAME_BOOKEND) {
        l.now.frame = payload.frame;
        tell({ type: "frame", key, frame: payload.frame });
      } else if (command === Command.GAME_START) {
        l.now.stage = payload.stageId ?? null;
      } else if (command === Command.GAME_END) {
        l.now.end = payload.gameEndMethod ?? 0;
        tell({ type: "end", key, method: l.now.end });
      }
    });
    writer.getProcessor().on(SlpStreamEvent.RAW, ({ command, payload }) => l.relay?.command(command, payload));
    client.on("data", (buf) => writer.write(buf));
    client.on("overflow", () => {
      l.overflow++;
      log.warn(`[wii-link] ${w.nick || w.ip}: the Wii skipped data it couldn't hold (its buffer overflowed): this game's replay has a gap`);
      publish();
    });
    client.on("handshake", ({ nick, version }) => {
      log.log(`[wii-link] Connected to ${nick || w.ip} (${w.ip}), Nintendont ${version || "?"}`);
      if (nick && nick !== w.nick) {
        w.nick = nick;
        writer.updateSettings({ consoleNickname: nick });
        save();
      }
      if (!saved.onAir || !saved.wiis[saved.onAir]) {
        saved.onAir = key;
        save();
        follow();
      }
      publish();
    });
    client.on("state", ({ state, reason }) => {
      if (state === "waiting") log.log(`[wii-link] ${w.nick || w.ip}: ${REASONS[reason] ?? reason}; trying again`);
      publish();
    });
    client.on("lost", (reason) => log.warn(`[wii-link] ${w.nick || w.ip}: lost the link (${REASONS[reason] ?? reason})`));
    openRelay(key, l);
    return l;
  }

  function connect(key) {
    if (!saved.enabled) return;
    const w = saved.wiis[key];
    fs.mkdirSync(folderOf(key), { recursive: true });
    const l = liveOf(key);
    if (!l.relay && saved.relay.on) openRelay(key, l);
    l.client.open(w.ip, w.port ?? DEFAULT_PORT);
  }

  function disconnect(key, { endGame = true } = {}) {
    const l = live.get(key);
    if (!l) return;
    l.client.close();
    if (endGame) l.writer.endCurrentFile();
    l.relay?.close();
    l.relay = null;
    l.game = null;
    if (l.now) { l.now = null; tell({ type: "closed", key }); }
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
      const taken = new Set(keys().map((k) => saved.wiis[k].folder.toLowerCase()));
      const base = folderName(nick || (mac ? `Wii ${mac.slice(-5).replace(":", "")}` : `Wii ${ip}`));
      let folder = base;
      for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${base} ${n}`;
      saved.wiis[key] = { mac, nick, ip, port, folder, autoConnect: true };
    }
    return key;
  }

  const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const fail = (error) => ({ ok: false, error });
  const done = () => { publish(); return { ok: true }; };

  return {
    start() {
      wiiNetwork.onBeacon(onBeacon);
      follow();
      publish();
    },
    stop() {
      for (const key of live.keys()) disconnect(key);
    },
    snapshot: compose,
    /** Who the game source is following: { key, folder } or null. */
    onAir: () => (saved.enabled && saved.onAir && saved.wiis[saved.onAir] ? { key: saved.onAir, folder: folderOf(saved.onAir) } : null),
    /**
     * The on-air Wii and the game it's writing, for the mirror:
     * { key, nick, capture, game: { path, frame, stage, end } | null }, or null
     * with the link off or no Wii on air. `capture`: the Wii is on the capture
     * card (the Wiis card's tick; on unless unticked).
     */
    onAirGame() {
      const key = saved.enabled && saved.onAir && saved.wiis[saved.onAir] ? saved.onAir : null;
      if (!key) return null;
      const w = saved.wiis[key];
      const l = live.get(key);
      return { key, nick: l?.client?.nick || w.nick || w.ip, capture: w.capture === true, game: l?.now ? { ...l.now } : null };
    },
    /**
     * Hear every Wii's game as it's written: { type: "game" | "closed", key },
     * { type: "frame", key, frame } (sixty a second), { type: "end", key, method },
     * and { type: "on-air", key } when the on-air Wii changes or the link goes
     * on or off. A watcher that throws is logged and skipped.
     */
    watch(fn) { watchers.push(fn); },

    setEnabled(on) {
      on = !!on;
      if (saved.enabled === on) return done();
      saved.enabled = on;
      save();
      if (on) {
        log.log("[wii-link] On: the app connects to the Wiis itself");
        const heard = new Map(wiiNetwork.wiis().filter((w) => w.heard).map((w) => [w.mac, w]));
        for (const key of keys()) {
          const w = saved.wiis[key];
          if (w.autoConnect !== false && (!w.mac || heard.has(w.mac))) connect(key);
        }
      } else {
        log.log("[wii-link] Off: games are read from the Slippi folder again");
        for (const key of live.keys()) disconnect(key);
      }
      follow();
      return done();
    },
    /** Connect to a Wii: one heard (`mac`), one remembered (`key`), or one by address (`ip`). Remembered, and sticks. */
    connect({ key, mac, ip, port }) {
      if (!saved.enabled) return fail("Turn the Wii link on first");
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
      return done();
    },
    /** Lets a Wii go, and keeps it let go: it isn't connected again until Connect. */
    disconnect(key) {
      if (!saved.wiis[key]) return fail("No such Wii");
      saved.wiis[key].autoConnect = false;
      save();
      disconnect(key);
      return done();
    },
    setOnAir(key) {
      if (!saved.wiis[key]) return fail("No such Wii");
      if (saved.onAir !== key) {
        saved.onAir = key;
        save();
        follow();
        log.log(`[wii-link] On air: ${saved.wiis[key].nick || saved.wiis[key].ip}`);
      }
      return done();
    },
    /** Whether this Wii is on the capture card (off by default: between games the mirror shows the still card for one that isn't). */
    setCapture(key, on) {
      if (!saved.wiis[key]) return fail("No such Wii");
      saved.wiis[key].capture = !!on;
      save();
      tell({ type: "on-air", key: saved.onAir });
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
    forget(key) {
      if (!saved.wiis[key]) return fail("No such Wii");
      disconnect(key);
      live.delete(key);
      delete saved.wiis[key];
      if (saved.onAir === key) saved.onAir = null;
      save();
      follow();
      return done();
    },
  };
}

module.exports = { createWiiLink, folderName, REASONS };
