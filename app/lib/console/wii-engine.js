/**
 * wii-engine.js — the half of the Wii link that carries the games: each Wii's
 * connection (wii-client.js), the files its games are written to
 * (wii-writer.js), the relay, and how late the frames come.
 *
 * It's told what to do and says what happened, in plain data, so it runs the
 * same in a program of its own (wii-keeper.js, how the app runs it) or inside
 * whoever made it (the tests, and the app when that program can't run). What
 * the Wiis are called, which are used and where their games go is wii-link.js's.
 *
 * Says, through `say`:
 *   { type: "handshake", key, nick }   a Wii answered. A name it didn't have is waited on for a
 *                                      moment (`named`): which folder the game goes to hangs on it
 *   { type: "status", key, status }    { state, reason, nick, version, game, overflow, late, relay }
 *   { type: "log", level, text }
 *
 *   - An engine started again mid-game goes on with the same file: the Wii holds about
 *     two minutes of play for a client that comes back with its token and place
 *     in the stream (saved in `liveFile` as each game starts).
 *   - A Wii gone for DARK_MS mid-game has its file closed, as the Launcher does,
 *     so its picture doesn't stand still all night.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { WiiClient, DEFAULT_PORT } = require("./wii-client");
const { createRelay } = require("./wii-relay");
const { createWriter } = require("./wii-writer");
const { createLateFrames } = require("./late-frames");
const { slippi } = require("../slippi");
const { writeFileAtomic } = require("../atomic-file");

/** A game cut off longer ago than this isn't picked up again: the Wii holds about two minutes of play. */
const RESUME_MS = 100_000;
/** A Wii gone this long mid-game has its file closed. */
const DARK_MS = 45_000;
/** How long a game waits to hear where a Wii with a new name writes. */
const NAMED_MS = 1000;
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

/**
 * @param {{ liveFile: string, say: (e: object) => void, Client?: typeof WiiClient, darkMs?: number }} o
 */
function createEngine({ liveFile, say, Client = WiiClient, darkMs = DARK_MS }) {
  const line = (level) => (text) => say({ type: "log", level, text });
  const log = { log: line("log"), warn: line("warn"), error: line("error") };
  /** key → { client, writer, relay, nick, folder, game, overflow, … } for each Wii worked with. */
  const live = new Map();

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

  const statusOf = (l) => ({
    state: l.client.state, reason: l.client.reason ?? null, nick: l.client.nick ?? null, version: l.client.version ?? null,
    game: l.game, overflow: l.overflow, late: l.late.read(), relay: l.relay ? l.relay.info() : null,
  });
  const tell = (key, l) => say({ type: "status", key, status: statusOf(l) });

  function setRelay(l, relay) {
    const json = JSON.stringify(relay ?? null);
    if (json === l.relayIs) return; // it has programs on it
    l.relayIs = json;
    l.relay?.close();
    l.relay = relay ? createRelay({ ...relay, log }) : null;
  }

  /** What came while the Wii's name was being settled. */
  function release(l) {
    clearTimeout(l.naming);
    const { held } = l;
    l.held = null;
    for (const [buf, at] of held ?? []) take(l, buf, at);
  }
  function take(l, buf, at) {
    l.at = at;
    l.writer.write(buf);
  }

  /** The client and writer for a Wii, made once and kept. */
  function liveOf(key, { ip, port, nick, folder }) {
    let l = live.get(key);
    if (l) return l;
    const client = new Client({ ip, port: port ?? DEFAULT_PORT, log });
    // base: where the game being written began in the Wii's stream; null once some of it was skipped.
    l = { client, writer: null, relay: null, relayIs: "null", ip, nick, folder, game: null, overflow: 0, path: null, base: null, resuming: null, at: 0, dark: null, held: null, naming: null, late: createLateFrames() };
    const writer = l.writer = createWriter({ folder: () => l.folder, nick: nick || "unknown" });
    live.set(key, l);
    const name = () => l.nick || l.ip;
    writer.on("error", (err) => log.warn(`[wii-link] ${name()}: writing the replay failed: ${err.message}`));
    writer.on("new-file", (f) => {
      Object.assign(l, { game: { file: path.basename(f), since: Date.now() }, overflow: 0, path: f, base: l.at });
      l.late.reset();
      saveLive();
      log.log(`[wii-link] ${name()}: game started → ${path.basename(f)}`);
      tell(key, l);
    });
    writer.on("file-complete", (f) => {
      const late = l.path === f ? l.late.read() : null;
      if (late?.count) log.warn(`[wii-link] ${name()}: frames came late ${late.count} time${late.count === 1 ? "" : "s"} in ${path.basename(f)}, ${seconds(late.worst)} at worst (${clock(late.first)}${late.count === 1 ? "" : ` to ${clock(late.last)}`})${late.seen ? `, ${late.seen} long enough to show: ${late.long.map((x) => `${clock(x.at)} ${seconds(x.late)}`).join(", ")}${late.seen > late.long.length ? ", …" : ""}` : ""}`);
      if (l.path !== f) return; // the next one has started
      Object.assign(l, { game: null, path: null, base: null });
      saveLive();
      tell(key, l);
    });
    const { SlpStreamEvent } = slippi();
    writer.getProcessor().on(SlpStreamEvent.RAW, ({ command, payload }) => {
      l.relay?.command(command, payload);
      if (command === FRAME_END && l.late.frame(new DataView(payload.buffer, payload.byteOffset).getInt32(1), Date.now())) tell(key, l);
    });
    client.on("data", (buf, at) => (l.held ? l.held.push([buf, at]) : take(l, buf, at)));
    client.on("overflow", () => {
      l.overflow++;
      if (l.base != null) { l.base = null; saveLive(); }
      log.warn(`[wii-link] ${name()}: the Wii skipped data it couldn't hold (its buffer overflowed): this game's replay has a gap`);
      tell(key, l);
    });
    client.on("handshake", ({ nick: said, version, at }) => {
      clearTimeout(l.dark);
      l.dark = null;
      if (l.resuming != null) {
        if (at === l.resuming) log.log(`[wii-link] ${name()}: going on with ${l.game.file}, where it was left`);
        else writer.endCurrentFile(); // another session: the Wii was started again meanwhile
        l.resuming = null;
      }
      log.log(`[wii-link] Connected to ${said || l.ip} (${l.ip}), Nintendont ${version || "?"}`);
      release(l);
      if (said && said !== l.nick) {
        l.held = [];
        l.naming = setTimeout(() => release(l), NAMED_MS);
      }
      say({ type: "handshake", key, nick: said ?? null });
      if (l.game) saveLive(); // the Wii gives out a new token to a session it doesn't know
      tell(key, l);
    });
    client.on("state", ({ state, reason }) => {
      if (state === "connected") l.said = null;
      if (state === "waiting" && reason !== l.said) {
        l.said = reason;
        log.log(`[wii-link] ${name()}: ${REASONS[reason] ?? reason}; trying again`);
      }
      if (state === "waiting" && l.game && !l.dark) {
        l.dark = setTimeout(() => {
          log.warn(`[wii-link] ${name()}: gone in the middle of a game: ${l.game?.file ?? "its file"} is closed`);
          writer.endCurrentFile();
        }, darkMs);
        l.dark.unref?.();
      }
      tell(key, l);
    });
    client.on("lost", (reason) => log.warn(`[wii-link] ${name()}: lost the link (${REASONS[reason] ?? reason})`));
    pickUp(key, l);
    return l;
  }

  function named(key, { nick, folder }) {
    const l = live.get(key);
    if (!l) return;
    if (nick && nick !== l.nick) l.writer.updateSettings({ consoleNickname: nick });
    Object.assign(l, { nick: nick || l.nick, folder });
    release(l);
  }

  function close(key, { endGame = true } = {}) {
    const l = live.get(key);
    if (!l) return;
    clearTimeout(l.dark);
    l.dark = null;
    release(l);
    l.client.close();
    if (endGame) l.writer.endCurrentFile();
    setRelay(l, null);
    l.game = null;
    tell(key, l);
  }

  return {
    /** Connect to a Wii, or try it again at once: { ip, port, nick, folder, relay: { port, lan }|null }. */
    open(key, wii) {
      const l = liveOf(key, wii);
      l.ip = wii.ip;
      named(key, wii);
      setRelay(l, wii.relay);
      l.client.open(wii.ip, wii.port ?? DEFAULT_PORT);
    },
    /** Its name, and where its next game goes. */
    named,
    relay(key, relay) {
      const l = live.get(key);
      if (!l?.client.wanted) return;
      setRelay(l, relay);
      tell(key, l);
    },
    close,
    /** Every Wii let go, and the games closed. */
    stop() { for (const key of live.keys()) close(key); },
    /** …and the games left as they are, for the next run to go on with. */
    leave() { for (const key of live.keys()) close(key, { endGame: false }); },
    /** Every Wii's status by key, and whether one has a game on. */
    status: () => Object.fromEntries([...live].map(([key, l]) => [key, statusOf(l)])),
    playing: () => [...live.values()].some((l) => l.game),
  };
}

module.exports = { createEngine, REASONS, seconds };
