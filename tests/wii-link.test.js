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
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createWiiLink } = require("../app/lib/console/wii-link");
const { WiiClient } = require("../app/lib/console/wii-client");
const { createFolderSource } = require("../app/lib/game-source");
const { createFakeWii } = require("../app/scripts/fake-wii");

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

  say(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
