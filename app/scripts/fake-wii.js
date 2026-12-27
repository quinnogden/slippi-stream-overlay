/**
 * fake-wii.js — a stand-in for a Wii running Slippi Nintendont, for trying
 * the app's Wii link with no Wii: it plays a replay out over Nintendont's
 * protocol (TCP 51441) at 60 frames a second, and announces itself with
 * SLIP_READY (UDP 20582) every 10s while it has no client, like the real one.
 *
 *   node app/scripts/fake-wii.js <replay.slp> [--port 51441] [--nick "Fake Wii"] [--mac 02:00:00:00:00:01] [--loop] [--speed 1]
 *
 * A second one at once needs its own --port and --mac: the app knows a Wii by the address it announces.
 *
 * As on a Wii, one client at a time; a client that comes back with the cursor
 * it left with picks up where it was. tests/wii-link.test.js uses it too.
 */
"use strict";

const fs = require("fs");
const net = require("net");
const dgram = require("dgram");
const path = require("path");

const APP = path.join(__dirname, "..");
const ubjson = require(require.resolve("@shelacek/ubjson", { paths: [require.resolve("@slippi/slippi-js", { paths: [APP] })] }));

/** A replay's raw stream cut into frames: everything up to and including each FRAME_BOOKEND (or the game end). */
function framesOf(file) {
  const buf = fs.readFileSync(file);
  const raw = buf.subarray(15, 15 + buf.readUInt32BE(11));
  const sizes = new Map();
  for (let i = 2; i < raw[1]; i += 3) sizes.set(raw[i], raw.readUInt16BE(i + 1));
  const frames = [];
  let from = 0;
  for (let at = raw[1] + 1; at < raw.length;) {
    const cmd = raw[at];
    at += sizes.get(cmd) + 1;
    if (cmd === 0x3c || cmd === 0x39 || at >= raw.length) {
      frames.push(raw.subarray(from, at));
      from = at;
    }
  }
  return frames;
}

function message(type, payload) {
  const body = Buffer.from(ubjson.encode({ type, payload }, { optimizeArrays: true }));
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

const pos8 = (n) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};

/**
 * @param {{ file: string, port?: number, nick?: string, mac?: string, fps?: number, loop?: boolean,
 *           beacon?: boolean, host?: string, waitForClient?: boolean, log?: (msg: string) => void }} opts
 *        waitForClient: hold the replay until a client is in, so it gets the game from its start
 */
function createFakeWii({ file, port = 51441, nick = "Fake Wii", mac = "02:00:00:00:00:01", fps = 60, loop = false, beacon = true, host = "0.0.0.0", waitForClient = false, log = () => {} }) {
  const frames = framesOf(file);
  const sent = [];            // every chunk played out, with its position in the stream
  let total = 0;
  let next = 0;               // the next frame to play
  let client = null;
  let clientAt = 0;           // the stream position the client has been sent up to
  let gameAt = 0;             // where the game being played began
  let inGame = false;
  let realtime = false;       // the last client asked for real-time: a real Wii then sends each frame at once
  let token = 0;              // the last client's: one that comes back with it goes on from its cursor
  let quietSince = Date.now();
  let started = !waitForClient;
  let playFrom = Date.now();  // when frame 0 was due
  const RING = 3 * 1024 * 1024; // what a Wii holds for a client that fell behind

  const server = net.createServer((sock) => {
    if (client) { sock.destroy(); return; }
    client = sock;
    sock.setNoDelay(true);
    let greeted = false;
    let inbox = Buffer.alloc(0);
    sock.on("data", (d) => {
      inbox = Buffer.concat([inbox, d]);
      if (greeted || inbox.length < 4 || inbox.length < 4 + inbox.readUInt32BE(0)) return;
      const hello = ubjson.decode(inbox.buffer.slice(inbox.byteOffset + 4, inbox.byteOffset + 4 + inbox.readUInt32BE(0)));
      greeted = true;
      realtime = hello.payload.isRealtime === true;
      if (!started) playFrom = Date.now();
      started = true;
      // Nintendont's determineReadCursor(): a client it doesn't know gets the game that's on from its start.
      const cursor = Number(Buffer.from(hello.payload.cursor).readBigUInt64BE(0));
      const theirs = Buffer.from(hello.payload.clientToken).readUInt32BE(0);
      const known = theirs !== 0 && theirs === token;
      if (!known) token = 1 + Math.floor(Math.random() * 0xfffffffe);
      if (!known) clientAt = inGame ? gameAt : total;
      else if (inGame) clientAt = cursor >= gameAt && cursor <= total ? cursor : gameAt;
      else clientAt = cursor >= gameAt ? Math.min(cursor, total) : total;
      const t = Buffer.alloc(4);
      t.writeUInt32BE(token);
      sock.write(message(1, { nick, nintendontVersion: "1.13.3", clientToken: Uint8Array.from(t), pos: pos8(clientAt) }));
      log(`client in at ${clientAt}`);
      catchUp();
    });
    const gone = () => { if (client === sock) { client = null; quietSince = Date.now(); log("client gone"); } };
    sock.on("close", gone);
    sock.on("error", gone);
  });
  server.listen(port, host);

  /** Sends the client everything it hasn't had; past what the ring still holds, it skips ahead (`forcePos`), as a Wii does. */
  function catchUp() {
    if (!client) return;
    if (sent.length && clientAt < sent[0].at) {
      const c = sent[0];
      client.write(message(2, { pos: pos8(c.at), nextPos: pos8(c.at + c.data.length), data: c.data, forcePos: true }));
      clientAt = c.at + c.data.length;
    }
    for (const c of sent) {
      if (c.at + c.data.length <= clientAt) continue;
      const data = c.data.subarray(clientAt - c.at);
      client.write(message(2, { pos: pos8(clientAt), nextPos: pos8(clientAt + data.length), data, forcePos: false }));
      clientAt += data.length;
    }
  }

  // Paced by the clock, not the timer: Windows fires a 16ms interval every
  // 16–31ms, so each tick plays every frame that's due by now.
  let played = 0;
  const play = setInterval(() => {
    if (!started) return;
    const due = Math.floor(((Date.now() - playFrom) * fps) / 1000);
    while (played < due) {
      if (next >= frames.length) {
        if (!loop) break;
        next = 0;
      }
      const data = frames[next++];
      played++;
      if (data[0] === 0x35) { gameAt = total; inGame = true; }
      if (next === frames.length) inGame = false;
      sent.push({ at: total, data });
      total += data.length;
      while (sent.length > 1 && total - sent[0].at > RING) sent.shift();
    }
    catchUp();
  }, 4);
  const keepAlive = setInterval(() => client?.write(message(3, {})), 500);

  let udp = null;
  let beaconTimer = null;
  if (beacon) {
    udp = dgram.createSocket("udp4");
    udp.bind(() => udp.setBroadcast(true));
    const announce = () => {
      if (client) return;
      const b = Buffer.alloc(48);
      b.write("SLIP_READY", 0, "latin1");
      Buffer.from(mac.split(":").map((x) => parseInt(x, 16))).copy(b, 10);
      b.write(nick, 16, "utf8");
      udp.send(b, 20582, "255.255.255.255");
    };
    beaconTimer = setInterval(announce, 10000);
    setTimeout(announce, 200);
  }

  return {
    port,
    frames: frames.length,
    done: () => next >= frames.length,
    hasClient: () => !!client,
    realtime: () => realtime,
    quietFor: () => (client ? 0 : Date.now() - quietSince),
    /** Cuts the client off, as a cable pulled would. */
    drop: () => client?.destroy(),
    close() {
      clearInterval(play);
      clearInterval(keepAlive);
      clearInterval(beaconTimer);
      client?.destroy();
      server.close();
      udp?.close();
    },
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : dflt;
  };
  const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!file) {
    console.error('usage: node app/scripts/fake-wii.js <replay.slp> [--port 51441] [--nick "Fake Wii"] [--mac 02:00:00:00:00:01] [--loop] [--speed 1]');
    process.exit(2);
  }
  const wii = createFakeWii({
    file, port: Number(opt("port", 51441)), nick: opt("nick", "Fake Wii"), mac: opt("mac", "02:00:00:00:00:01"),
    fps: 60 * Number(opt("speed", 1)), loop: args.includes("--loop"), log: (m) => console.log(`[fake-wii] ${m}`),
  });
  console.log(`[fake-wii] ${path.basename(file)}: ${wii.frames} frames on TCP ${wii.port}, announcing on UDP 20582`);
}

module.exports = { createFakeWii, framesOf };
