/**
 * wii-keeper-client.js — the app's side of the Wii link's own program
 * (wii-keeper.js): the same calls as wii-engine.js, sent down a pipe.
 *
 *   - Started when there's a Wii to connect to and none is running; one that
 *     is still going from before the app was started again is gone on with.
 *   - One running other code than this app's (an update) is told to leave the
 *     games as they are, and a new one goes on with them.
 *   - It ended by itself: started again, and told everything again. After
 *     TRIES short lives in a row the engine runs in the app instead, as it did
 *     before there was a program: a Wii link that works beats a tidy one.
 */
"use strict";

const net = require("net");
const path = require("path");
const { spawn } = require("child_process");
const { createEngine } = require("./wii-engine");
const { buildOf, pipeOf, onLines, sendLine } = require("./wii-keeper-build");

const TRIES = 3;
const LOOK_MS = 100;      // between looks for the pipe of one that's starting
const START_MS = 10_000;  // for it to answer
const SOUND_MS = 60_000;  // up this long, and it wasn't a failed start
const ASIDE_MS = 5000;    // another copy of the app took over: this one is about to be closed (port-guard.js)

/**
 * @param {{ liveFile: string, say: (e: object) => void, log?: Console, script?: string, env?: object, startMs?: number }} o
 *        script, env, startMs: the tests'
 */
function createKeeperClient({ liveFile, say, log = console, script = path.join(__dirname, "wii-keeper.js"), env = {}, startMs = START_MS }) {
  const pipe = pipeOf(liveFile);
  const build = buildOf();
  const last = new Map(); // key → its last status
  const wiis = new Map(); // key → what it was opened with: what a program just connected to is told
  let sock = null;        // set once it has said hello and been told everything
  let trying = null;      // the connection being made
  let child = null;       // the program this run of the app started
  let again = null;
  let since = 0;          // looking for one since; 0: not
  let failed = 0;
  let inside = null;      // the engine, when it's run in here
  let pid = null;

  const send = (o) => sendLine(sock, o);
  const pass = (e) => {
    if (e.type === "status") last.set(e.key, e.status);
    say(e);
  };
  /** A Wii let go: said here, as the program may be gone before it can. */
  const off = (key) => { if (last.has(key)) pass({ type: "status", key, status: { ...last.get(key), state: "off", reason: null, game: null, relay: null } }); };
  const later = (ms) => { clearTimeout(again); again = setTimeout(reach, ms); };

  function start() {
    child = spawn(process.execPath, [script, liveFile], { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, ...env } });
    const mine = child;
    child.on("error", (err) => log.warn(`[wii-link] its own program couldn't be started: ${err.message}`));
    child.on("exit", (code) => {
      if (child !== mine) return;
      child = null;
      if (code && !sock && since) short(); // it never got as far as answering
    });
    child.unref();
  }

  function giveUp() {
    log.warn("[wii-link] Its own program keeps failing (data/logs says why): the app connects to the Wiis itself until it's started again");
    try { child?.kill(); } catch { /* gone */ }
    clearTimeout(again);
    inside = createEngine({ liveFile, say });
    for (const [key, wii] of wiis) inside.open(key, wii);
  }

  function short() {
    since = 0;
    if (++failed >= TRIES) return giveUp();
    later(LOOK_MS * failed);
  }

  /** Finds the program, or starts it, when there's a Wii for it. */
  function reach() {
    if (sock || trying || inside || !wiis.size) return;
    since ||= Date.now();
    const s = trying = net.connect(pipe);
    let at = 0; // said hello
    let old = false;
    let replaced = false;
    s.on("connect", () => clearTimeout(again));
    onLines(s, (m) => {
      if (m.type === "replaced") return void (replaced = true);
      if (m.type !== "hello") return void pass(m);
      if (!wiis.size) return void sendLine(s, { do: "stop" }); // turned off meanwhile
      if (m.build !== build) {
        old = true;
        log.log("[wii-link] The app was updated: starting the link's own program again");
        return void sendLine(s, { do: "leave" });
      }
      at = Date.now();
      since = 0;
      pid = m.pid;
      sock = s;
      trying = null;
      send({ do: "sync", wiis: Object.fromEntries(wiis) });
    });
    s.on("error", () => {});
    s.on("close", () => {
      const was = sock === s;
      if (was) sock = null;
      if (trying === s) trying = null;
      if (inside || !wiis.size) return;
      if (replaced) return void later(ASIDE_MS);
      if (was) {
        log.warn("[wii-link] Its own program ended: starting it again");
        if (Date.now() - at > SOUND_MS) failed = 0;
        return void short();
      }
      if (!since) return; // seen to already
      if (old) { since = 0; return void later(0); }
      if (Date.now() - since > startMs) return void short();
      if (!child) start();
      later(LOOK_MS);
    });
  }

  /** Every Wii let go: the program ends. */
  function finish(how) {
    const keys = [...wiis.keys()];
    wiis.clear();
    clearTimeout(again);
    since = failed = 0;
    if (inside) return void inside[how]();
    send({ do: how });
    sock = null; // it's ending: a Wii turned on now gets a new one
    keys.forEach(off);
  }

  return {
    open(key, wii) {
      wiis.set(key, wii);
      if (inside) return void inside.open(key, wii);
      if (sock) send({ do: "open", key, wii });
      else reach();
    },
    named(key, is) {
      if (wiis.has(key)) Object.assign(wiis.get(key), is);
      if (inside) return void inside.named(key, is);
      send({ do: "named", key, wii: is });
    },
    relay(key, relay) {
      if (!wiis.has(key)) return;
      wiis.get(key).relay = relay;
      if (inside) return void inside.relay(key, relay);
      send({ do: "relay", key, relay });
    },
    close(key) {
      wiis.delete(key);
      if (inside) return void inside.close(key);
      if (wiis.size) send({ do: "close", key });
      else finish("stop");
      off(key);
    },
    stop() { finish("stop"); },
    leave() { finish("leave"); },
    /** For the tests: as if the app had been killed; the program's process; whether the engine runs in here. */
    drop() { wiis.clear(); clearTimeout(again); sock?.destroy(); },
    pid: () => (sock ? pid : null),
    inside: () => !!inside,
  };
}

module.exports = { createKeeperClient };
