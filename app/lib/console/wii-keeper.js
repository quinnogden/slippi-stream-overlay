/**
 * wii-keeper.js — the program the app's Wii link runs in: wii-engine.js, and a
 * pipe to the app (wii-keeper-client.js starts it and is the other end).
 *
 * It's a process of its own so that nothing the app does holds up a frame, and
 * so that a game goes on being written, and drawn by our own player, while the
 * app is started again or has crashed. Started again, the app finds it by its pipe.
 *
 *   - Which Wiis, their names and folders are the app's to say: the whole list
 *     each time it connects, and each change after.
 *   - With no app it finishes the game that's on, waits ALONE_MS between games,
 *     and ends. It never outlives the app by more than LONGEST_MS.
 *   - What it has to say goes to the app, which prints it; with no app, to the
 *     same day's log file.
 *
 * node wii-keeper.js <data/wii-link-live.json>
 */
"use strict";

const net = require("net");
const os = require("os");
const path = require("path");
const { createEngine } = require("./wii-engine");
const { buildOf, pipeOf, onLines, sendLine } = require("./wii-keeper-build");
const { keepLog } = require("../log-file");

const [liveFile] = process.argv.slice(2);
const ALONE_MS = Number(process.env.WII_KEEPER_ALONE_MS) || 20_000; // set by the tests
const LONGEST_MS = 15 * 60_000;

const own = { log() {}, info() {}, warn() {}, error() {} };
keepLog(path.join(path.dirname(liveFile), "logs"), { target: own });

// Ahead of ordinary programs: a frame written late is a picture that's late.
try { os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* as it is */ }

const build = buildOf(); // what this run is, whatever the files become
let app = null; // the app's end of the pipe
let aloneAt = Date.now();
const wanted = new Set(); // the Wiis the app has on

const engine = createEngine({
  liveFile,
  say(e) {
    if (app) sendLine(app, e);
    else if (e.type === "log") own[e.level](e.text);
  },
});

function end(code = 0) {
  server.close();
  if (app) app.end(() => process.exit(code));
  else process.exit(code);
  setTimeout(() => process.exit(code), 500);
}

const DO = {
  /** All of it, as the app has it: on every connection. */
  sync({ wiis }) {
    const now = engine.status();
    for (const key of Object.keys(now)) if (!wiis[key] && wanted.has(key)) DO.close({ key });
    for (const [key, wii] of Object.entries(wiis)) {
      DO.open({ key, wii }); // one that's connected stays as it is
      engine.relay(key, wii.relay);
    }
    for (const [key, status] of Object.entries(engine.status())) sendLine(app, { type: "status", key, status });
  },
  open({ key, wii }) { wanted.add(key); engine.open(key, wii); },
  named({ key, wii }) { engine.named(key, wii); },
  relay({ key, relay }) { engine.relay(key, relay); },
  close({ key }) { wanted.delete(key); engine.close(key); },
  stop() { engine.stop(); end(); },
  leave() { engine.leave(); end(); },
};

const server = net.createServer((sock) => {
  if (app) { // the app was started again, and the last one is on its way out
    sendLine(app, { type: "replaced" });
    app.end();
  }
  app = sock;
  sock.on("error", () => {});
  sock.on("close", () => {
    if (app !== sock) return;
    app = null;
    aloneAt = Date.now();
  });
  onLines(sock, (m) => { if (app === sock) DO[m.do]?.(m); });
  sendLine(sock, { type: "hello", build, pid: process.pid });
});


// The one before may still be on its way out; one that stays is the app's, and this isn't needed.
let tries = 0;
server.on("error", (err) => {
  if (err.code === "EADDRINUSE" && ++tries < 20) return void setTimeout(() => server.listen(pipeOf(liveFile)), 100);
  if (err.code !== "EADDRINUSE") own.error(`[wii-link] its own program couldn't start: ${err.message}`);
  process.exit(err.code === "EADDRINUSE" ? 0 : 1);
});
server.listen(pipeOf(liveFile));

setInterval(() => {
  if (app) return;
  const alone = Date.now() - aloneAt;
  if (alone < ALONE_MS || (engine.playing() && alone < LONGEST_MS)) return;
  own.log("[wii-link] The app is gone: the Wiis are let go");
  engine.stop();
  end();
}, 1000);

process.on("uncaughtException", (err) => {
  own.error(`[wii-link] its own program failed: ${err?.stack ?? err}`);
  process.exit(70); // the app starts it again, and it goes on with the game's file
});
