/**
 * The app's own Wii link (app/lib/console/wii-link.js, wii-client.js), against
 * a fake Wii (app/scripts/fake-wii.js) playing a real console game cut short
 * (tests/fixtures/slp/short-game.slp: Fox on port 1, Peach on port 3, who wins).
 *
 * Each of these shows only with a Wii on stream: a Wii heard but never
 * connected, a game written somewhere its scoreboard isn't reading or on another
 * Wii's, a cable knocked or the app restarted mid-game leaving a replay with a
 * hole (and our own player with half a game), a Wii switched off holding its last
 * picture all night, a Wii another program holds reported as "off", and a
 * let-go Wii quietly taken back.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createWiiLink } = require("../app/lib/console/wii-link");
const { createLateFrames, FRAME_MS } = require("../app/lib/console/late-frames");
const { WiiClient } = require("../app/lib/console/wii-client");
const { createKeeperClient } = require("../app/lib/console/wii-keeper-client");
const { FILES, pipeOf, onLines, sendLine } = require("../app/lib/console/wii-keeper-build");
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

/**
 * A link with everything it touches stubbed but the network and the files. Main's
 * folder is Spectate/main and Side's Spectate2/side, as the Launcher makes them.
 */
function rig({ dir = fs.mkdtempSync(path.join(os.tmpdir(), "wii-link-")), darkMs, Client = FastClient, makeEngine } = {}) {
  const folders = { main: path.join(dir, "Spectate", "main"), side: path.join(dir, "Spectate2", "side") };
  const ends = { main: [], side: [] };
  for (const [id, folder] of Object.entries(folders)) {
    fs.mkdirSync(folder, { recursive: true });
    createFolderSource({ SLP_FOLDER: folder }).on("game-end", (e) => ends[id].push(e));
  }
  let beacon = null;
  const heard = [];
  const wiiNetwork = { onBeacon(fn) { beacon = fn; }, wiis: () => heard };
  const bair = { on: false };
  const link = createWiiLink({
    file: path.join(dir, "consoles.json"), root: path.join(dir, "Wii"), wiiNetwork, darkMs,
    setupOf: (nick) => (folders[nick] ? { id: nick, name: nick, folder: folders[nick] } : null), mirrorOnly: () => bair.on,
    emit() {}, log: quiet, Client, makeEngine,
  });
  link.start();
  const announce = (w) => {
    heard.splice(0, heard.length, { ...w, heard: true, seenAt: Date.now() });
    beacon(w);
  };
  return { dir, folders, link, ends, announce, bair, view: () => link.snapshot(), wii: (nick) => link.snapshot().wiis.find((w) => w.nick === nick) };
}
const slps = (folder) => fs.readdirSync(folder).filter((f) => f.endsWith(".slp")).map((f) => path.join(folder, f));
const isWhole = (file) => rawOf(file).equals(rawOf(FIXTURE));
let ports = PORT;
const fake = (nick, more = {}) => createFakeWii({ file: FIXTURE, port: ports++, nick, beacon: false, host: "127.0.0.1", fps: 600, waitForClient: true, ...more });

(async () => {
  await test("frames that come late are told from a pause, and counted for each game", async () => {
    const late = createLateFrames();
    let frame = -123, t = 1e6;
    /** `n` frames with the Wii's clock and a little jitter; the last `held` of them come together, at the end. */
    const go = (n, held = 0) => {
      const from = t;
      for (let i = 1; i <= n; i++) late.frame(frame++, i > n - held ? from + n * FRAME_MS + 3 : from + i * FRAME_MS + (i % 5) * 2);
      t = from + n * FRAME_MS;
    };
    go(600);
    go(3, 2); go(60);
    assert.strictEqual(late.read().count, 0, "two frames together is within what the picture has in hand");
    t += 5000; go(600); // paused for five seconds
    t += 200; go(600);  // and for a moment
    assert.strictEqual(late.read().count, 0, "a pause isn't the network's");
    const at = t;
    go(12, 12); go(300);
    assert.deepStrictEqual([late.read().count, late.read().first === late.read().last, Math.abs(late.read().first - at - 200) < 20], [1, true, true]);
    assert.ok(Math.abs(late.read().worst - 185) < 15, String(late.read().worst));
    go(24, 24); go(20); go(24, 24); go(60 * 60 * 8);
    assert.deepStrictEqual([late.read().count, late.read().worst > 350], [3, true]);
    // Only the ones too long for a side's picture to hide are the dock's, each with its time.
    assert.deepStrictEqual([late.read().seen, late.read().long.length, late.read().long[0].at === late.read().first], [3, 3, true]);
    late.reset();
    go(600); for (let i = 0; i < 9; i++) { go(5, 5); go(60); }
    assert.deepStrictEqual([late.read().count, late.read().seen, late.read().long], [9, 0, []], "short ones are counted, and nothing shows");
    late.reset();
    assert.strictEqual(late.read().count, 0);

    // A real game's frames through the link, held up once for 0.3s.
    let held = null, seen = 0;
    class Late extends FastClient {
      emit(event, ...a) {
        if (event !== "data" || held === false) return super.emit(event, ...a);
        if (!held && ++seen < 90) return super.emit(event, ...a);
        if (!held) {
          held = [];
          setTimeout(() => { const all = held; held = false; for (const x of all) super.emit("data", ...x); }, 300);
        }
        return held.push(a);
      }
    }
    const wii = fake("main", { fps: 60 });
    const r = rig({ Client: Late });
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      const w = await until("the late frames to be counted", () => r.view().wiis.find((x) => x.late?.count));
      assert.ok(w.late.count === 1 && w.late.worst > 200 && w.late.worst < 450, JSON.stringify(w.late));
    } finally {
      r.link.stop();
      wii.close();
    }
  });


  // Each has its own folders, ports and Wiis, and is mostly waiting: they run side by side.
  const running = [];
  const side = (name, fn) => running.push(test(name, fn));

  side("every Wii at once: each one's game goes to its own setup's folder, whole, and is scored there", async () => {
    const [a, b, c] = [fake("main"), fake("side"), fake("spare")];
    const r = rig();
    try {
      r.link.setEnabled(true);
      r.announce({ mac: "02:00:00:00:00:01", nick: "main", ip: "127.0.0.1" });
      // Unknown until it's turned on: offered, not taken.
      assert.strictEqual(r.view().wiis.length, 0);
      assert.deepStrictEqual(r.view().fresh.map((w) => w.nick), ["main"]);
      assert.deepStrictEqual(r.link.find({ mac: "02:00:00:00:00:01" }), { mac: "02:00:00:00:00:01", nick: "main" });
      assert.strictEqual(r.link.hasMain(), false);
      assert.strictEqual(r.link.connect({ mac: "02:00:00:00:00:01", port: a.port }).key, "02:00:00:00:00:01");
      r.link.connect({ key: "02:00:00:00:00:01" }); // a second press is harmless
      for (const x of [b, c]) assert.ok(r.link.connect({ ip: "127.0.0.1", port: x.port }).ok);
      await until("both games to end", () => r.ends.main.length && r.ends.side.length);
      assert.deepStrictEqual([r.ends.main, r.ends.side].map((e) => [e.length, e[0].winnerPlayerIndex]), [[1, 2], [1, 2]], "Peach (port 3) won each");
      assert.ok([a, b, c].every((x) => x.realtime()), "asked for real-time: without it a Wii sends its frames in clumps");
      // Known by its nickname from the handshake on, however it was added.
      assert.deepStrictEqual(r.view().wiis.map((w) => [w.nick, w.setup, w.folder]), [
        ["main", "main", r.folders.main], ["side", "side", r.folders.side], ["spare", null, path.join(r.dir, "Wii", "spare")]]);
      await until("the files to be closed", () => r.view().wiis.every((w) => !w.game));
      for (const w of r.view().wiis) {
        assert.strictEqual(slps(w.folder).length, 1, w.nick);
        assert.ok(isWhole(slps(w.folder)[0]), `${w.nick}'s replay is the Wii's game byte for byte`);
      }
      assert.deepStrictEqual([r.link.hasMain(), r.link.connected().map((w) => w.nick), r.view().notes], [true, ["main", "side", "spare"], []]);
      r.bair.on = true;
      assert.match(r.view().notes.map((n) => n.text).join(), /Bair Necessities shows the Slippi mirror/, "nothing could draw it");
      // Remembered with the address it was heard at.
      assert.strictEqual(JSON.parse(fs.readFileSync(path.join(r.dir, "consoles.json"), "utf8")).wiis["02:00:00:00:00:01"].ip, "127.0.0.1");
    } finally {
      r.link.stop();
      for (const x of [a, b, c]) x.close();
    }
  });

  side("the app restarted mid-game goes on with the same file, and it ends up whole", async () => {
    const wii = fake("main", { fps: 240 });
    const r = rig();
    let again = null;
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await until("some of the game", () => slps(r.folders.main).length && fs.statSync(slps(r.folders.main)[0]).size > 30_000);
      r.link.leave();
      const [file] = slps(r.folders.main);
      assert.ok(!wii.done(), "left mid-game");
      // Both apps are one process here: a write the first still had on its way would land in the second one's file.
      for (let was = -1, size; (size = fs.statSync(file).size) !== was; was = size) await sleep(150);
      fs.appendFileSync(file, Buffer.from([0x38, 1, 2, 3])); // killed halfway through a write
      again = rig({ dir: r.dir }); // connects by itself
      await until("the game's end", () => again.wii("main")?.state === "connected" && wii.done() && !again.wii("main").game);
      assert.deepStrictEqual(slps(r.folders.main), [file], "one game, one file");
      assert.ok(isWhole(file), "nothing lost or doubled across the restart");
      const { SlippiGame } = require("../app/lib/slippi").slippi();
      const { lastFrame, consoleNick, players } = new SlippiGame(file).getMetadata();
      const frames = Object.values(players).map((p) => Object.values(p.characters)[0]);
      assert.deepStrictEqual([lastFrame, consoleNick, frames], [60, "main", [184, 184]], "the frames before the restart are counted too");
    } finally {
      r.link.stop();
      again?.link.stop();
      wii.close();
    }
  });

  side("a Wii started again while the app was off: the old game's file is closed, the new game has its own", async () => {
    const old = fake("main", { fps: 240 });
    const r = rig();
    let wii = null;
    let again = null;
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: old.port });
      await until("some of the game", () => slps(r.folders.main).length && fs.statSync(slps(r.folders.main)[0]).size > 30_000);
      r.link.leave();
      const [file] = slps(r.folders.main);
      old.close();
      await sleep(1100); // files are named to the second
      wii = fake("main", { port: old.port });
      again = rig({ dir: r.dir });
      await until("the new game", () => again.ends.main.length);
      await until("both files closed", () => slps(r.folders.main).every((f) => fs.readFileSync(f).readUInt32BE(11) > 0));
      const files = slps(r.folders.main).sort();
      assert.strictEqual(files.length, 2);
      assert.strictEqual(files[0], file);
      assert.ok(isWhole(files[1]) && !isWhole(files[0]));
    } finally {
      r.link.stop();
      again?.link.stop();
      wii?.close();
    }
  });

  side("a Wii that goes and stays away mid-game has its file closed, and its next game is scored", async () => {
    const wii = fake("main", { fps: 240 });
    const r = rig({ darkMs: 300 });
    let back = null;
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await until("some of the game", () => slps(r.folders.main).length && fs.statSync(slps(r.folders.main)[0]).size > 30_000);
      wii.close();
      await until("its file to be closed", () => fs.readFileSync(slps(r.folders.main)[0]).readUInt32BE(11) > 0);
      assert.strictEqual(r.wii("main").game, null);
      await sleep(1100);
      back = fake("main", { port: wii.port });
      await until("its next game", () => r.ends.main.length, 12_000);
      assert.ok(isWhole(slps(r.folders.main).sort()[1]));
    } finally {
      r.link.stop();
      back?.close();
    }
  });

  side("a cable knocked mid-game picks up where it left off: the replay is whole", async () => {
    const wii = fake("side", { fps: 240 });
    const r = rig();
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await until("the handshake", () => r.view().wiis[0]?.state === "connected");
      await sleep(250);
      assert.ok(!wii.done(), "dropped mid-game");
      wii.drop();
      await until("the game end", () => r.ends.side.length);
      await until("the file to be closed", () => !r.wii("side").game);
      const files = slps(r.folders.side);
      assert.strictEqual(files.length, 1, "one game, one file");
      assert.ok(isWhole(files[0]), "nothing lost or doubled across the drop");
      assert.strictEqual(r.ends.side[0].winnerPlayerIndex, 2);
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  side("a Wii another program holds is reported busy, not off; nothing listening is refused", async () => {
    const wii = fake("main", { fps: 60 });
    const other = new FastClient({ ip: "127.0.0.1", port: wii.port, log: quiet });
    const r = rig();
    try {
      other.open();
      await until("the other program's handshake", () => other.state === "connected");
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await until("busy", () => /Another program has it/.test(r.view().wiis[0]?.reason ?? ""));
      r.link.connect({ ip: "127.0.0.1", port: ports++ });
      await until("refused", () => /Refused/.test(r.view().wiis[1]?.reason ?? ""));
    } finally {
      other.close();
      r.link.stop();
      wii.close();
    }
  });

  side("a Wii turned off stays off through a restart, and the link off lets every Wii go", async () => {
    const [a, b] = [fake("main", { fps: 60 }), fake("side", { fps: 60 })];
    const r = rig();
    let again = null;
    try {
      r.link.setEnabled(true);
      for (const x of [a, b]) r.link.connect({ ip: "127.0.0.1", port: x.port });
      await until("the handshakes", () => r.view().wiis.every((w) => w.state === "connected"));
      assert.ok(r.link.disconnect(r.wii("side").key).ok);
      await until("Side let go", () => !b.hasClient(), 2000);
      r.link.leave();
      again = rig({ dir: r.dir });
      await until("Main back by itself", () => a.hasClient(), 3000);
      await sleep(300);
      assert.deepStrictEqual([again.wii("side").state, b.hasClient()], ["off", false]);
      // Let go, and not heard since: another night's Wii isn't listed.
      assert.deepStrictEqual([again.wii("main").here, again.wii("side").here, again.wii("side").inUse], [true, false, false]);
      again.link.setEnabled(false);
      await until("Main let go", () => !a.hasClient(), 2000);
      assert.deepStrictEqual(again.view().notes, [], "nothing to say while off");
    } finally {
      r.link.stop();
      again?.link.stop();
      for (const x of [a, b]) x.close();
    }
  });

  // From here on as the app has it: the engine in a program of its own (wii-keeper.js).
  const keeper = (more = {}) => {
    const k = {};
    k.makeEngine = (o) => (k.engine = createKeeperClient({ ...o, log: quiet, env: { WII_KEEPER_ALONE_MS: "300" }, ...more }));
    return k;
  };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const begun = (r) => until("some of the game", () => slps(r.folders.main).length && fs.statSync(slps(r.folders.main)[0]).size > 30_000);

  side("the app killed mid-game: the game goes on being written, and the next app scores it from the same program", async () => {
    const wii = fake("main", { fps: 100 });
    const [k, k2] = [keeper(), keeper()];
    const r = rig(k);
    let again = null;
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await begun(r);
      const pid = k.engine.pid();
      assert.ok(pid && pid !== process.pid);
      k.engine.drop();
      const [file] = slps(r.folders.main);
      const was = fs.statSync(file).size;
      await sleep(250);
      assert.ok(fs.statSync(file).size > was && !wii.done(), "with no app, still written");
      again = rig({ dir: r.dir, makeEngine: k2.makeEngine });
      await until("the next app to have it", () => again.wii("main")?.state === "connected");
      assert.strictEqual(k2.engine.pid(), pid);
      await until("the game to be scored", () => again.ends.main.length);
      await until("the file to be closed", () => !again.wii("main").game);
      assert.ok(isWhole(file) && slps(r.folders.main).length === 1);
      assert.strictEqual(again.ends.main[0].winnerPlayerIndex, 2);
      again.link.setEnabled(false);
      assert.strictEqual(again.wii("main").state, "off");
      await until("the program to end with the link", () => !alive(pid) && !wii.hasClient(), 3000);
    } finally {
      r.link.stop();
      again?.link.stop();
      wii.close();
    }
  });

  side("the link's program killed mid-game, or an older app's found: a new one goes on with the same file", async () => {
    const wii = fake("main", { fps: 60 });
    const k = keeper();
    const r = rig(k);
    // The older app's: it says another build, and goes when it's told to.
    let told = null;
    const old = require("net").createServer((s) => {
      s.on("error", () => {});
      sendLine(s, { type: "hello", build: "old", pid: 1 });
      onLines(s, (m) => { told = m.do; old.close(); s.end(); });
    }).listen(pipeOf(path.join(r.dir, "wii-link-live.json")));
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await begun(r);
      assert.strictEqual(told, "leave");
      const pid = k.engine.pid();
      process.kill(pid);
      await until("another", () => k.engine.pid() && k.engine.pid() !== pid);
      await until("the game to be over", () => wii.done() && r.ends.main.length && !r.wii("main").game);
      assert.ok(isWhole(slps(r.folders.main)[0]) && slps(r.folders.main).length === 1, "nothing lost or doubled");
      const last = k.engine.pid();
      k.engine.drop();
      await until("the program to end by itself, with no app and no game", () => !alive(last), 4000);
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  side("a program that can't run leaves the link to the app itself", async () => {
    const wii = fake("main");
    const k = keeper({ script: path.join(__dirname, "no-such-keeper.js") });
    const r = rig(k);
    try {
      r.link.setEnabled(true);
      r.link.connect({ ip: "127.0.0.1", port: wii.port });
      await until("the game", () => r.ends.main.length);
      assert.ok(k.engine.inside());
    } finally {
      r.link.stop();
      wii.close();
    }
  });

  side("the build the app and the link's program compare covers every file the program loads", async () => {
    const dir = path.join(__dirname, "..", "app", "lib", "console");
    const seen = new Set();
    (function load(file) {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, to] of fs.readFileSync(file, "utf8").matchAll(/require\("(\.[^"]+)"\)/g)) load(path.join(path.dirname(file), `${to}.js`));
    })(path.join(dir, "wii-keeper.js"));
    assert.deepStrictEqual([...seen].sort(), FILES.map((f) => path.join(dir, f)).sort(), "one left out, and an updated app goes on with its old code");
  });

  await Promise.all(running);
  say(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
