/**
 * wii-client.js — one connection to one Wii's Slippi Nintendont (TCP 51441):
 * the handshake, the replay stream, and getting back in after a drop.
 *
 * slippi-js's ConsoleConnection does this for the Launcher, but it can't be
 * steered: it retries forever on its own timer, prints a warning on each
 * retry, and can't tell a Wii that refused from one that is already serving
 * someone. This keeps the protocol's framing (slippi-js's ConsoleCommunication)
 * and owns the socket, so the dock can say which of these it is:
 *
 *   refused      nothing listening: Melee isn't running under Slippi Nintendont
 *   unreachable  no answer at the address: off, or on another network
 *   busy         connected but never greeted: Nintendont serves one client,
 *                and another program (the Launcher's mirror) has it
 *   quiet        greeted, then nothing for QUIET_MS: the link died
 *
 * The cursor (where in the Wii's stream the last byte read was) and the
 * Wii's client token survive a reconnect, so a drop mid-game picks up where
 * it left off and the file being written stays whole, as long as the Wii's
 * 3 MiB buffer still holds what was missed. When it doesn't, the Wii sends
 * `forcePos` and the game has a hole: `overflow` says so.
 *
 * Nintendont sends a keep-alive after 500ms with nothing else to send, so
 * a link that's working is never quiet for long.
 */
"use strict";

const net = require("net");
const { EventEmitter } = require("events");
const { slippi } = require("../slippi");

const DEFAULT_PORT = 51441;
const CONNECT_MS = 5000;      // TCP connect
const GREET_MS = 4000;        // the Wii's handshake after ours
const QUIET_MS = 6000;        // twelve keep-alives missed
const RETRY_MS = [2000, 3000, 5000, 8000, 10000];

/** A cursor as a number: how far into the Wii's stream since it booted. */
const placeOf = (cursor) => Number(Buffer.from(cursor).readBigUInt64BE(0));
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

class WiiClient extends EventEmitter {
  /**
   * @param {{ ip: string, port?: number, log?: Console, timers?: { connect?: number, greet?: number, quiet?: number, retry?: number[] } }} opts
   */
  constructor({ ip, port = DEFAULT_PORT, log = console, timers = {} }) {
    super();
    this.ip = ip;
    this.port = port;
    this.log = log;
    this.ms = { connect: CONNECT_MS, greet: GREET_MS, quiet: QUIET_MS, retry: RETRY_MS, ...timers };
    this.cursor = new Uint8Array(8);
    this.token = 0;
    this.nick = null;
    this.version = null;
    /** off | connecting | connected | waiting */
    this.state = "off";
    /** Why the last attempt ended; null while connected. */
    this.reason = null;
    this.lastHeard = 0;
    this.wanted = false;
    this.attempt = 0;
    this.socket = null;
    this.timer = null;
    this.retryTimer = null;
  }

  /** Starts connecting, and keeps at it until close(). A new address resets the backoff. */
  open(ip = this.ip, port = this.port) {
    const moved = ip !== this.ip || port !== this.port;
    this.ip = ip;
    this.port = port;
    if (this.wanted && !moved && this.state !== "waiting") return;
    this.wanted = true;
    if (moved) this._drop();
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    this._connect();
  }

  close() {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    this._drop();
    this._set("off", null);
  }

  /** A fresh start: the next connection asks for the Wii's live position, not where this one left off. */
  forgetCursor() {
    this.cursor = new Uint8Array(8);
    this.token = 0;
  }

  /** Picks up another connection's session: its place in the Wii's stream, and the token the Wii gave it. */
  resumeAt(at, token) {
    this.cursor = new Uint8Array(8);
    new DataView(this.cursor.buffer).setBigUint64(0, BigInt(at));
    this.token = token;
  }

  _set(state, reason) {
    if (this.state === state && this.reason === reason) return;
    this.state = state;
    this.reason = reason;
    this.emit("state", { state, reason });
  }

  _drop() {
    clearTimeout(this.timer);
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.on("error", () => {});
      this.socket.destroy();
      this.socket = null;
    }
  }

  _connect() {
    this._drop();
    this._set("connecting", this.reason);
    const comms = new (slippi().ConsoleCommunication)();
    const socket = net.connect({ host: this.ip, port: this.port });
    this.socket = socket;
    let greeted = false;
    let tcpUp = false;
    let ended = null;

    const fail = (reason) => {
      if (ended) return;
      ended = reason;
      this._drop();
      if (!this.wanted) return;
      if (greeted) this.emit("lost", reason);
      const wait = this.ms.retry[Math.min(this.attempt++, this.ms.retry.length - 1)];
      this._set("waiting", reason);
      this.retryTimer = setTimeout(() => this._connect(), wait);
    };
    const arm = (ms, reason) => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => fail(reason), ms);
    };

    arm(this.ms.connect, "unreachable");
    socket.setNoDelay(true);
    socket.on("connect", () => {
      tcpUp = true;
      arm(this.ms.greet, "busy");
      // Real-time, as the Launcher asks: without it the Wii holds each frame until Windows has confirmed the last one,
      // and they come two or three together, 42ms apart.
      socket.write(comms.genHandshakeOut(this.cursor, this.token, true));
    });
    socket.on("data", (chunk) => {
      try {
        comms.receive(chunk);
        for (const msg of comms.getMessages()) {
          if (!greeted && msg?.type !== 1) continue;
          this._message(msg, () => {
            greeted = true;
            this.attempt = 0;
            this._set("connected", null);
          });
        }
      } catch (err) {
        this.log.warn(`[wii-link] ${this.ip}: unreadable message from the Wii (${err.message}): reconnecting`);
        fail("garbled");
        return;
      }
      this.lastHeard = Date.now();
      if (greeted) arm(this.ms.quiet, "quiet");
    });
    socket.on("error", (err) => {
      if (err.code === "ECONNREFUSED") fail("refused");
      else if (["EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "EADDRNOTAVAIL"].includes(err.code)) fail("unreachable");
      else fail(greeted ? "quiet" : tcpUp ? "busy" : "unreachable");
    });
    socket.on("close", () => fail(greeted ? "quiet" : "busy"));
  }

  _message(msg, onGreet) {
    const p = msg?.payload ?? {};
    switch (msg?.type) {
      case 1: { // HANDSHAKE
        if (p.nick) this.nick = p.nick;
        if (p.nintendontVersion) this.version = p.nintendontVersion;
        if (p.clientToken) this.token = Buffer.from(p.clientToken).readUInt32BE(0);
        if (p.pos) this.cursor = Uint8Array.from(p.pos);
        onGreet();
        this.emit("handshake", { nick: this.nick, version: this.version, at: placeOf(this.cursor) });
        break;
      }
      case 2: { // REPLAY
        const pos = Uint8Array.from(p.pos ?? []);
        if (p.forcePos) this.emit("overflow");
        else if (!sameBytes(pos, this.cursor)) throw new Error("data out of order");
        this.cursor = Uint8Array.from(p.nextPos);
        this.emit("data", Buffer.from(p.data), placeOf(pos));
        break;
      }
      default: // KEEP_ALIVE (3): being heard is all it's for
        break;
    }
  }
}

module.exports = { WiiClient, DEFAULT_PORT };
