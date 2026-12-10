/**
 * The app's own Wii link (app/lib/console/wii-link.js, wii-client.js), against
 * a fake Wii (app/scripts/fake-wii.js) playing a real console game cut short
 * (tests/fixtures/slp/short-game.slp: Fox on port 1, Peach on port 3, who wins).
 *
 * Each of these shows only with a Wii on stream: a Wii heard but never
 * connected, a game written somewhere the scoreboard isn't reading, a cable
 * knocked mid-game leaving a replay with a hole (the scoreboard stuck on it for
 * the rest of the set), a Wii another program holds reported as "off", and
 * the link turned off still steering the scoreboard away from the Slippi folder.
 *
 * And the mirror that draws the on-air Wii's game (app/lib/console/mirror.js):
 * a port put on air before it has caught up, left up behind or long after
 * GAME!, the wrong half of the sound left on, or a crash that leaves the air
 * on a frozen window.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createWiiLink } = require("../app/lib/console/wii-link");
const { WiiClient } = require("../app/lib/console/wii-client");
const { createFolderSource } = require("../app/lib/game-source");
const { createFakeWii } = require("../app/scripts/fake-wii");
const { createMirror } = require("../app/lib/console/mirror");
const { NAMES } = require("../app/lib/console/mirror-plan");
const { EventEmitter } = require("events");

const FIXTURE = path.join(__dirname, "fixtures", "slp", "short-game.slp");
const PORT = 40000 + (process.pid % 9000);

let failed = 0;
const say = (s) => process.stdout.write(s + "\n");
async function test(name, fn) {
  try {
    await fn();
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The bytes of a .slp's replay stream, without its header or metadata. */
const rawOf = (file) => {
  const b = fs.readFileSync(file);
  return b.subarray(15, 15 + b.readUInt32BE(11));
};

class FastClient extends WiiClient {
  constructor(opts) {
    // connect: Windows takes ~2s to report a refusal on loopback.
    super({ ...opts, timers: { connect: 3000, greet: 400, quiet: 1500, retry: [60] } });
  }
}
const quiet = { log() {}, warn() {}, error() {} };

/** A link with everything it touches stubbed but the network and the files. */
function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wii-link-"));
  const slp = path.join(dir, "Spectate");
  fs.mkdirSync(slp);
  const source = createFolderSource({ SLP_FOLDER: slp });
  const ends = [];
  const starts = [];
  source.on("game-start", (players) => starts.push(players.map((p) => p.playerIndex)));
  source.on("game-end", (e) => ends.push(e));
  let beacon = null;
  const heard = [];
  const wiiNetwork = { onBeacon(fn) { beacon = fn; }, wiis: () => heard };
  const views = [];
  const link = createWiiLink({
    file: path.join(dir, "consoles.json"), root: path.join(dir, "Wii"), source, wiiNetwork,
    launcherConsoles: () => ({ consoles: [] }), emit: (ev, v) => views.push(v), log: quiet, Client: FastClient,
  });
  link.start();
  const announce = (w) => {
    heard.splice(0, heard.length, { ...w, heard: true, seenAt: Date.now() });
    beacon(w);
  };
  return { dir, slp, source, link, ends, starts, announce, view: () => link.snapshot() };
}

const WII = { mac: "02:00:00:00:00:01", nick: "Stream Wii", ip: "127.0.0.1" };

/**
 * The mirror (app/lib/console/mirror.js) with a fake port, a fake clock, a
 * stubbed Wii link and a stubbed OBS: the port is a child that prints the
 * fork's lines when told to; OBS only remembers what it was told.
 */
function mirrorRig({ on = true, configured = true, card = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
  const file = path.join(dir, "mirror.json");
  fs.writeFileSync(file, JSON.stringify({ on, cut: false }));
  let t = 1e6;
  const kids = [];
  const spawn = () => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.stdin = new EventEmitter();
    c.say = (line) => c.stdout.emit("data", `${line}\n`);
    c.kill = () => setImmediate(() => c.emit("exit", null));
    kids.push(c);
    return c;
  };
  let onAir = null;
  let poke = () => {};
  const wiiLink = { onAirGame: () => onAir, watch: (fn) => { poke = () => fn({ type: "game" }); } };
  const told = { enabled: {}, muted: {} };
  const obs = {
    getStatus: () => ({ connected: true }),
    onConnected() {},
    sceneItems: async () => ({ ok: true, items: [...(card ? [{ sourceName: "Capture" }] : []), { sourceName: NAMES.port }, { sourceName: NAMES.still }] }),
    setSceneItemsEnabled: async (scene, items) => (Object.assign(told.enabled, items), { ok: true }),
    setInputMute: async (name, m) => ((told.muted[name] = m), { ok: true }),
  };
  const state = {};
  const config = configured ? { MIRROR_PORT: { exe: path.join(dir, "melee_source.exe"), iso: "x.iso", dir } } : {};
  const mirror = createMirror({ config, wiiLink, obs, emit() {}, file, root: dir, state, log: quiet, spawn, now: () => t, tickMs: 1e9 });
  // What "Game" shows, after the app's ticks have had their say.
  const air = async () => {
    for (let i = 0; i < 3; i++) { poke(); await sleep(2); }
    return told.enabled[NAMES.port] ? "port" : told.enabled[NAMES.still] ? "still" : "capture";
  };
  const game = { path: path.join(dir, "Game_1.slp"), frame: -123, stage: 31, end: null };
  return {
    mirror, kids, told, state, game, air, poke,
    comm: () => { try { return JSON.parse(fs.readFileSync(path.join(dir, "comm.json"), "utf8")); } catch { return null; } },
    // The Wii on air; its game null once the file closes at GAME!.
    onAir: (g) => { onAir = { key: "w1", nick: "Stream Wii", capture: true, game: g }; },
    at: (ms) => { t += ms; },
  };
}

(async () => {
  await test("a Wii heard is connected, its game lands in its own folder, and the scoreboard scores it", async () => {
    const wii = createFakeWii({ file: FIXTURE, port: PORT, nick: WII.nick, beacon: false, host: "127.0.0.1", fps: 600, waitForClient: true });
    const r = rig();
    try {
      r.link.setEnabled(true);
      r.announce(WII);
      // Unknown until Connect: offered, not taken.
      assert.strictEqual(r.view().wiis.length, 0);
      assert.deepStrictEqual(r.view().fresh.map((w) => w.mac), [WII.mac]);
      assert.ok(r.link.connect({ mac: WII.mac, port: PORT }).ok);
      r.link.connect({ key: WII.mac }); // a second press is harmless
      await until("the handshake", () => r.view().wiis[0]?.state === "connected");
      const w = r.view().wiis[0];
      assert.strictEqual(w.onAir, true, "the first Wii connected goes on air");
      assert.strictEqual(r.source.folder(), w.folder);
      const ends = await until("the game end", () => r.ends.length && r.ends);
      assert.deepStrictEqual(r.starts, [[0, 2]]);
      assert.strictEqual(ends[0].winnerPlayerIndex, 2, "Peach (port 3) won");
      const files = fs.readdirSync(w.folder).filter((f) => f.endsWith(".slp"));
      assert.strictEqual(files.length, 1);
      assert.ok(rawOf(path.join(w.folder, files[0])).equals(rawOf(FIXTURE)), "the replay is the Wii's game byte for byte");
      // Remembered with the address it was heard at.
      const saved = JSON.parse(fs.readFileSync(path.join(r.dir, "consoles.json"), "utf8"));
      assert.strictEqual(saved.wiis[WII.mac].ip, "127.0.0.1");
      assert.strictEqual(saved.onAir, WII.mac);
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  await test("a cable knocked mid-game picks up where it left off: the replay is whole", async () => {
    const wii = createFakeWii({ file: FIXTURE, port: PORT + 1, nick: WII.nick, beacon: false, host: "127.0.0.1", fps: 240, waitForClient: true });
    const r = rig();
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: PORT + 1 });
      await until("the handshake", () => r.view().wiis[0]?.state === "connected");
      await sleep(250);
      assert.ok(!wii.done(), "dropped mid-game");
      wii.drop();
      await until("the reconnect", () => r.view().wiis[0]?.state === "waiting" || r.view().wiis[0]?.state === "connecting", 2000).catch(() => {});
      await until("the game end", () => r.ends.length);
      const folder = r.view().wiis[0].folder;
      const files = fs.readdirSync(folder).filter((f) => f.endsWith(".slp"));
      assert.strictEqual(files.length, 1, "one game, one file");
      assert.ok(rawOf(path.join(folder, files[0])).equals(rawOf(FIXTURE)), "nothing lost or doubled across the drop");
      assert.strictEqual(r.ends[0].winnerPlayerIndex, 2);
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  await test("a Wii another program holds is reported busy, not off; nothing listening is refused", async () => {
    const wii = createFakeWii({ file: FIXTURE, port: PORT + 2, beacon: false, host: "127.0.0.1", fps: 60 });
    const other = new FastClient({ ip: "127.0.0.1", port: PORT + 2, log: quiet });
    const r = rig();
    try {
      other.open();
      await until("the other program's handshake", () => other.state === "connected");
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: PORT + 2 });
      await until("busy", () => /Another program has it/.test(r.view().wiis[0]?.reason ?? ""));
      r.link.connect({ ip: "127.0.0.1", port: PORT + 3 });
      await until("refused", () => /Refused/.test(r.view().wiis[1]?.reason ?? ""));
      assert.strictEqual(r.view().wiis[0].onAir, false, "a Wii never connected doesn't take the air");
    } finally {
      other.close();
      r.link.stop();
      wii.close();
    }
  });

  await test("Disconnect sticks, and the link off goes back to the Slippi folder", async () => {
    const wii = createFakeWii({ file: FIXTURE, port: PORT + 4, nick: WII.nick, beacon: false, host: "127.0.0.1", fps: 60 });
    const r = rig();
    try {
      const saved = path.join(r.dir, "consoles.json");
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: PORT + 4 });
      const key = r.view().wiis[0].key;
      await until("the handshake", () => r.view().wiis[0].state === "connected");
      assert.ok(r.link.disconnect(key).ok);
      assert.strictEqual(r.view().wiis[0].state, "off");
      await until("the fake to see its client go", () => !wii.hasClient(), 2000);
      assert.strictEqual(JSON.parse(fs.readFileSync(saved, "utf8")).wiis[key].autoConnect, false);
      // Still on air, still followed: Disconnect lets the Wii go, not the air.
      assert.strictEqual(r.source.folder(), r.view().wiis[0].folder);
      r.link.setEnabled(false);
      assert.strictEqual(r.source.folder(), r.slp, "off: the Slippi folder");
      assert.deepStrictEqual(r.view().notes, [], "nothing to say while off");
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  await test("mirror: cued at −100, on air from −60 once caught up, off behind or 700ms after GAME!, then the next port", async () => {
    const r = mirrorRig();
    r.mirror.start();
    assert.strictEqual(r.kids.length, 1, "on, the port is started at once");
    r.kids[0].say("[MIRROR_WAITING]");
    r.onAir(r.game);
    assert.strictEqual(await r.air(), "capture");
    assert.strictEqual(r.told.muted.Capture, false, "no game in the port: the capture card's sound");
    assert.strictEqual(r.comm(), null, "before −100 the code list may not be on disk");
    r.game.frame = -100;
    await r.air();
    assert.strictEqual(r.comm().replay, r.game.path);
    assert.deepStrictEqual(r.told.muted, { [NAMES.port]: true, Capture: true }, "the port has the game: neither until it shows");
    assert.strictEqual(r.state.mirrorAudio.live, null);
    r.kids[0].say("[MIRROR_LOADED] x");
    assert.strictEqual(r.comm(), null, "taken down once opened: the next port mustn't open it");
    r.game.frame = -78; r.kids[0].say("[CURRENT_FRAME] -80");
    assert.strictEqual(await r.air(), "capture", "before −60");
    r.game.frame = -59; r.kids[0].say("[CURRENT_FRAME] -60");
    assert.strictEqual(await r.air(), "port");
    assert.deepStrictEqual(r.told.muted, { [NAMES.port]: false, Capture: true }, "the sound goes with the picture");
    assert.strictEqual(r.state.mirrorAudio.live, NAMES.port, "obs-health judges the port's sound");
    r.mirror.setCut(true);
    assert.strictEqual(await r.air(), "capture", "the cut");
    assert.deepStrictEqual(r.told.muted, { [NAMES.port]: true, Capture: false }, "the cut: the capture card's sound with its picture");
    r.mirror.setCut(false);
    assert.strictEqual(await r.air(), "port");
    r.game.frame = 140; r.kids[0].say("[CURRENT_FRAME] 100");
    assert.strictEqual(await r.air(), "capture", "40 frames behind");
    r.game.frame = 141; r.kids[0].say("[CURRENT_FRAME] 140");
    assert.strictEqual(await r.air(), "port", "caught up");
    r.kids[0].say("[GAME_END_FRAME] 500");
    r.kids[0].say("[CURRENT_FRAME] 501");
    assert.strictEqual(r.mirror.snapshot().state, "ended", "frames drawn past GAME! don't make it playing again");
    r.onAir(null); // the console closed its file
    assert.strictEqual(await r.air(), "port", "held on GAME!");
    r.at(701);
    assert.strictEqual(await r.air(), "capture");
    assert.strictEqual(r.told.muted.Capture, false, "the results screen: the capture card's sound again");
    r.kids[0].emit("exit", 0);
    assert.strictEqual(r.kids.length, 2, "the next game's port starts as this one exits");
    assert.strictEqual(r.mirror.snapshot().problem, null, "an exit at the end isn't a crash");
    r.mirror.stop();
  });

  await test("mirror: a crash cuts to the capture card at once and the new port catches up with the same game", async () => {
    const r = mirrorRig();
    r.mirror.start();
    r.kids[0].say("[MIRROR_WAITING]");
    r.game.frame = 200;
    r.onAir(r.game);
    await r.air();
    r.kids[0].say("[MIRROR_LOADED] x");
    r.game.frame = 201; r.kids[0].say("[CURRENT_FRAME] 200");
    assert.strictEqual(await r.air(), "port");
    r.kids[0].emit("exit", 3);
    assert.strictEqual(await r.air(), "capture");
    assert.match(r.mirror.snapshot().problem, /again in 1s/);
    r.at(500);
    await r.air();
    assert.strictEqual(r.kids.length, 1, "it waits out the backoff");
    r.at(600);
    await r.air();
    assert.strictEqual(r.kids.length, 2);
    r.kids[1].say("[MIRROR_WAITING]");
    r.game.frame = 900;
    await r.air();
    assert.strictEqual(r.comm().replay, r.game.path, "the game under way, from its start");
    r.mirror.stop();
  });

  await test("mirror: with no capture card under Game, the still card shows between games, never nothing", async () => {
    const r = mirrorRig({ card: false });
    r.mirror.start();
    r.kids[0].say("[MIRROR_WAITING]");
    r.onAir(r.game); // a Wii marked as on the capture card, which "Game" hasn't got
    assert.strictEqual(await r.air(), "still");
    r.game.frame = -100;
    await r.air();
    r.kids[0].say("[MIRROR_LOADED] x");
    r.game.frame = -59; r.kids[0].say("[CURRENT_FRAME] -60");
    assert.strictEqual(await r.air(), "port");
    assert.deepStrictEqual(r.state.mirrorAudio.pair, [NAMES.port], "no capture card's sound to judge");
    r.kids[0].emit("exit", 3);
    assert.strictEqual(await r.air(), "still", "a crash");
    r.mirror.stop();
  });

  await test("mirror: on needs MIRROR_PORT", async () => {
    const bare = mirrorRig({ on: false, configured: false });
    bare.mirror.start();
    assert.strictEqual(bare.mirror.setOn(true).ok, false);
    assert.strictEqual(bare.kids.length, 0);
    bare.mirror.stop();
  });

  say(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
