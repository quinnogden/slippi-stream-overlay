/**
 * The control_status object has one shape, from the first push onward.
 *
 * A dock that connects before the first 2s tick gets the startup seed, and one
 * that connects later gets a rebuilt status. If the two disagree about which
 * fields exist, the dock reads `undefined` for a while after every restart and
 * nothing reports it. Both come from compose(); this pins that they stay that way.
 *
 * It also carries OBS's health (lib/obs-health.js), whose rules are pinned here
 * against facts gathered by the real ObsClient from OBS-shaped answers: the
 * stream, the audio and the overlays, each a problem nobody sees until it's
 * on stream.
 */

const assert = require("assert");

const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { createState } = require("../app/lib/state");
const { createControlStatus, HEARTBEAT_MS } = require("../app/lib/server/control-status");
const { ObsClient } = require("../app/lib/obs-client");
const { evaluate, GRACE } = require("../app/lib/obs-health");

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

/** Every key path in an object, e.g. "currentSet.canReport". */
function keyPaths(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) => {
    const p = prefix ? `${prefix}.${k}` : k;
    const nested = v && typeof v === "object" && !Array.isArray(v) && k !== "slippiDetail"
      && k !== "settings" && k !== "obs";
    return nested ? [p, ...keyPaths(v, p)] : [p];
  }).sort();
}

function ctxFor() {
  const store = new ScoreboardStore();
  store.setTournament({ name: "Hundred Acres #49", eventName: "Melee Singles", eventSlug: "tournament/x/event/y" });
  return {
    store,
    event:           { status: () => ({ state: "ok", error: null, updatedAt: 1 }) },
    startgg:         { enabled: false },
    clipperSettings: { get: () => ({ enabled: false }) },
    obs:             new ObsClient(() => ({ enabled: false, obsMonitor: true }), { port: 5001 }),
    io:              { emit() {} },
    state:           createState(),
  };
}

(async () => {
  console.log("control-status-shape");

  await test("the startup seed and a rebuilt status have the same fields", async () => {
    const ctx  = ctxFor();
    const cs   = createControlStatus(ctx, () => ({ method: "positional", ports: [] }));
    const seed = keyPaths(ctx.state.lastControlStatus);
    const built = await cs.refresh();
    assert.deepStrictEqual(keyPaths(built), seed);
    assert.deepStrictEqual(built.tournament, { name: "Hundred Acres #49", eventName: "Melee Singles" });
    assert.strictEqual(built.startgg.ok, true);
  });

  await test("a failed rebuild resolves to the last status instead of rejecting", async () => {
    const ctx = ctxFor();
    const cs = createControlStatus(ctx, () => ({ method: "positional", ports: [] }));
    ctx.event.status = () => { throw new Error("boom"); };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const got = await cs.refresh();
      assert.strictEqual(got, ctx.state.lastControlStatus);
    } finally {
      console.warn = warn;
    }
  });

  await test("status goes out when it changes, and on the heartbeat — not every tick", async () => {
    const ctx = ctxFor();
    const sent = [];
    ctx.io = { emit: (ev, s) => sent.push(s) };
    const cs = createControlStatus(ctx, () => ({ method: "positional", ports: [] }));
    await cs.refresh();
    await cs.refresh();
    assert.strictEqual(sent.length, 1, "an unchanged rebuild isn't re-sent");
    ctx.store.setTournament({ name: "Hundred Acres #50", eventName: "Melee Singles" });
    await cs.refresh();
    assert.strictEqual(sent.length, 2, "a change is sent at once");
    const realNow = Date.now;
    Date.now = () => realNow() + HEARTBEAT_MS + 1;
    try {
      await cs.refresh();
    } finally {
      Date.now = realNow;
    }
    assert.strictEqual(sent.length, 3, "and an unchanged one goes out once the heartbeat is due");
  });

  // ── OBS's health ──────────────────────────────────────────────────────────
  // An ObsClient that thinks it's connected, fed what OBS would send.
  const T0 = 1_000_000;
  function obsAt(settings = {}) {
    const obs = new ObsClient(() => ({ obsMonitor: true, obsUrl: "ws://x", ...settings }), { port: 5001 });
    obs._connected = true;
    obs._health.connectedAt = T0;
    obs._health.targetFps = 60;
    return obs;
  }
  const streamAt = (bytes, sent, dropped, active = true) =>
    ({ outputActive: active, outputReconnecting: false, outputCongestion: 0, outputBytes: bytes, outputTotalFrames: sent, outputSkippedFrames: dropped });
  const RECORD_OFF = { outputActive: false, outputPaused: false };
  const STATS = { activeFps: 60, availableDiskSpace: 200000, renderSkippedFrames: 0, renderTotalFrames: 0, outputSkippedFrames: 0, outputTotalFrames: 0 };
  const meters = (obs, t, levels) => obs._onMeters(Object.entries(levels).map(([inputName, mul]) => ({ inputName, inputLevelsMul: [[mul, mul, mul]] })), t);
  const ids = (r) => r.issues.map((i) => `${i.level} ${i.id}`);

  await test("OBS's counters become the stream's bitrate and drop rate", async () => {
    const obs = obsAt();
    obs._sample(streamAt(0, 0, 0), RECORD_OFF, STATS, T0);
    obs._sample(streamAt(2_250_000, 180, 18), RECORD_OFF, STATS, T0 + 3000);
    const f = obs.health(T0 + 3000);
    assert.strictEqual(f.stream.kbps, 6000, "2.25 MB in 3s is 6000 kbps");
    assert.strictEqual(f.stream.dropPct, 10);
    assert.deepStrictEqual(ids(evaluate(f, {}, T0 + 3000)).filter((x) => x.includes("stream")), ["error stream-drops"]);
  });

  await test("not streaming: a warning with a set loaded, an error with a game on", async () => {
    const obs = obsAt();
    obs._sample(streamAt(0, 0, 0, false), RECORD_OFF, STATS, T0);
    const f = obs.health(T0 + 1000);
    assert.deepStrictEqual(ids(evaluate(f, {}, T0 + 1000)).filter((x) => x.includes("streaming")), [], "nothing loaded: nothing to say");
    const loaded = evaluate(f, { setLoaded: true }, T0 + 1000);
    assert.ok(ids(loaded).includes("warn not-streaming") && loaded.lights.live === "warn");
    const live = evaluate(f, { setLoaded: true, gameLive: true, gameSince: T0 }, T0 + 1000);
    assert.ok(ids(live).includes("error not-streaming") && live.lights.live === "down");
    // The clipper on and its feed not recording: every combo would be lost.
    const clipper = obsAt({ enabled: true });
    clipper._bufferActive = false;
    clipper._feed.problem = "its replay buffer is off";
    assert.ok(ids(evaluate(clipper.health(T0 + 1000), {}, T0 + 1000)).includes("error clip-feed"));
  });

  await test("the game's sound: silent through a game is an error once its grace is out; muted, at once", async () => {
    const obs = obsAt();
    obs._sample(streamAt(0, 0, 0), RECORD_OFF, STATS, T0);
    meters(obs, T0, { "Elgato Game Capture": 0.3, "Mic": 0.2 });
    for (let t = T0 + 500; t <= T0 + 30000; t += 500) meters(obs, t, { "Elgato Game Capture": 0, "Mic": 0.2 });
    const game = (now) => evaluate(obs.health(now), { setLoaded: true, gameLive: true, gameSince: T0 + 2000 }, now);
    assert.strictEqual(game(T0 + 30000).gameAudio, "Elgato Game Capture", "guessed by its name");
    assert.ok(!ids(game(T0 + 2000 + GRACE.silentGame - 500)).includes("error game-silent"), "a quiet moment isn't a problem");
    assert.ok(ids(game(T0 + 2000 + GRACE.silentGame)).includes("error game-silent"));
    obs._obs.emit("InputMuteStateChanged", { inputName: "Elgato Game Capture", inputMuted: true });
    const muted = game(T0 + 3000);
    assert.ok(ids(muted).includes("error game-muted") && muted.lights.audio === "down");
    assert.ok(ids(evaluate(obs.health(T0 + 3000), { setLoaded: true }, T0 + 3000)).includes("warn game-muted"), "between games, a warning");
  });

  await test("an overlay OBS shows that never connected is flagged, with a Refresh, once it's had time to load", async () => {
    const obs = obsAt();
    const settings = {
      "Side panel": { url: "http://localhost:5001/o/side-panel?panel=player-1" },
      "Scoreboard": { url: "http://192.168.0.5:5001/o/scoreboard/" },
      "Other site": { url: "https://example.com/o/x" },
      "Local file": { is_local_file: true, url: "http://localhost:5001/o/bracket" },
    };
    obs._obs.call = async (req, args) => {
      if (req === "GetInputList") return { inputs: Object.keys(settings).map((inputName) => ({ inputName })) };
      if (req === "GetInputSettings") return { inputSettings: settings[args.inputName] };
      throw new Error(`unexpected ${req}`);
    };
    const realNow = Date.now;
    Date.now = () => T0;
    try { await obs._listSources(); } finally { Date.now = realNow; }
    assert.deepStrictEqual(obs.health(T0).sources.map((x) => x.name), ["Side panel", "Scoreboard"], "only this app's overlays");
    const at = (now, pages) => evaluate(obs.health(now), { pages }, now).issues.filter((i) => i.id.startsWith("source:"));
    assert.deepStrictEqual(at(T0 + GRACE.source - 1000, []), [], "still loading");
    const missing = at(T0 + GRACE.source, ["/o/scoreboard"]);
    assert.deepStrictEqual(missing.map((i) => [i.id, i.fix.action, i.fix.input]), [["source:Side panel", "refresh-source", "Side panel"]]);
    assert.deepStrictEqual(at(T0 + GRACE.source, ["/o/scoreboard", "/o/side-panel?panel=player-1"]), []);
  });

  await test("a frozen OBS: a request gives up, the socket closing drops what's out, and the dock says it isn't answering", async () => {
    const obs = new ObsClient(() => ({ obsMonitor: true, obsUrl: "ws://x" }), { port: 5001, requestTimeoutMs: 30 });
    obs._connected = true;
    obs._health.connectedAt = T0;
    obs._obs.call = () => new Promise(() => {});
    const keep = setInterval(() => {}, 1000);   // its own timers never hold a process open
    try {
      const r = await obs.scenes();
      assert.match(r.error, /didn't answer GetSceneList/);
      const since = obs.health().unansweredSince;
      assert.ok(since, "unanswered since the first request, through the later ones");
      obs.scenes();
      assert.strictEqual(obs.health().unansweredSince, since);
      const j = evaluate(obs.health(), {}, since + GRACE.silent);
      assert.deepStrictEqual(ids(j), ["error obs-frozen"], "and nothing else: every other fact is stale");
      assert.strictEqual(j.lights.obs, "down");

      obs._timeoutMs = 60000;
      const waiting = obs.scenes();
      obs._closed = true;   // no reconnecting from a test
      obs._obs.emit("ConnectionClosed", {});
      assert.match((await waiting).error, /closed before it answered/);
    } finally {
      clearInterval(keep);
    }
  });

  await test("with more than one Wii, each picture is judged by its own game, and OBS out of step with what's on stream says so", () => {
    const t = T0 + 60000, facts = obsAt().health(T0);
    const black = (o) => ({ name: "Slippi side", role: "game", darkSince: t - 20000, stillSince: null, live: true, since: t - 20000, onAir: false, of: "Side", ...o });
    const of = (app) => evaluate(facts, app, t).issues.filter((i) => /^(black|on-air)/.test(i.id)).map((i) => [i.id, i.level, i.fix?.action]);
    assert.deepStrictEqual(of({ gameLive: false, pictures: [black()] }), [["black:Slippi side", "warn", "restart-input"]], "in the background, during its own game: a warning");
    assert.deepStrictEqual(of({ gameLive: true, gameSince: T0, pictures: [black({ live: false })] }), [], "no game on it: nothing says what it should show");
    assert.deepStrictEqual(of({ gameLive: true, gameSince: T0, pictures: [black({ onAir: true })] }), [["black:Slippi side", "error", "restart-input"]]);
    assert.deepStrictEqual(of({ gameLive: true, gameSince: T0, pictures: [black({ onAir: true, shut: true })] }), [["black:Slippi side", "error", undefined]], "its mirror was closed: nothing in OBS to restart");
    // A friendlies setup's games aren't followed, so only the closed mirror can be known.
    const quiet = { gameLive: false, gameSince: null };
    assert.deepStrictEqual(of({ ...quiet, pictures: [black({ onAir: true, live: false, friendlies: true, shut: true })] }).map((x) => x[0]), ["black:Slippi side"]);
    assert.deepStrictEqual(of({ ...quiet, pictures: [black({ onAir: true, live: false, friendlies: true })] }), []);
    assert.deepStrictEqual(evaluate(facts, { airProblem: "OBS isn't showing Side's game", air: "side" }, t).issues.find((i) => i.id === "on-air").fix, { label: "Try again", action: "on-air", input: "side" });
  });

  await test("a black or frozen picture: the game's only in a game, a camera's always, each with a Restart; nothing while hidden", async () => {
    const { createPictureWatch } = require("../app/lib/picture-watch");
    const looks = { Slippi: { showing: true, level: 90, print: "a" }, Cam: { showing: true, level: 80, print: "x" } };
    let t = T0, on = null;
    const watch = createPictureWatch({
      obs: { lookAt: async (n) => (looks[n] ? { ok: true, ...looks[n] } : { ok: false, error: "gone" }), sceneItems: async () => ({ ok: true, items: [{ source: "Bair · Gameplay page", enabled: false }] }) },
      inputs: () => [{ name: "Slippi", role: "game" }, { name: "Cam", role: "camera" }], program: () => on, now: () => t,
    });
    const facts = obsAt().health(T0);
    const judge = (app = {}) => ids(evaluate(facts, { pictures: watch.snapshot(), hiddenPage: watch.hiddenPage(), program: on, ...app }, t)).filter((x) => /black|frozen|hidden/.test(x));
    const game = { gameLive: true, gameSince: T0 };
    await watch.look();
    t += 5000; looks.Slippi.print = "b"; await watch.look();   // the camera's picture is the same twice
    t += GRACE.frozen; looks.Slippi.print = "c"; await watch.look();
    assert.deepStrictEqual(judge(game), ["warn frozen:Cam"]);
    looks.Cam = { showing: true, level: 0, print: null };      // unplugged: no picture at all
    looks.Slippi = { showing: true, level: 0, print: "black" };
    await watch.look(); t += GRACE.black; await watch.look();
    assert.deepStrictEqual(judge(), ["warn black:Cam"], "between games a black game is nothing");
    const j = evaluate(facts, { pictures: watch.snapshot(), ...game }, t);
    assert.deepStrictEqual(j.issues.find((x) => x.id === "black:Slippi").fix, { label: "Restart", action: "restart-input", input: "Slippi" });
    looks.Cam = looks.Slippi = { showing: false };
    on = "Bair Gameplay";
    await watch.look();
    assert.deepStrictEqual(judge({ ...game, bair: { on: true, connected: true, hasScenes: true, moves: true } }), ["error bair-hidden"], "hidden: not judged; the scene's own page switched off is");
  });

  await test("a Wii that isn't on stream has its picture looked at once in a while", async () => {
    const { createPictureWatch, SLOW } = require("../app/lib/picture-watch");
    const looked = { on: 0, off: 0 };
    let slow = true;
    const watch = createPictureWatch({ obs: { lookAt: async (n) => { looked[n]++; return { ok: true, showing: true, level: 90, print: String(looked[n]) }; } },
      inputs: () => [{ name: "on", role: "game" }, { name: "off", role: "game", wii: "side", slow }] });
    for (let i = 0; i < SLOW; i++) await watch.look();
    assert.deepStrictEqual([looked, watch.snapshot().length], [{ on: SLOW, off: 1 }, 2], "and what was seen of it is kept");
    slow = false;
    for (let i = 0; i < 2; i++) await watch.look();
    assert.strictEqual(looked.off, 3, "every round, once it's on");
  });

  await test("restarting: a game capture's overlay setting is flipped and put back, a camera gets an empty change", async () => {
    const obs = obsAt();
    const log = console.log;
    const sent = [];
    let kind = "game_capture";
    obs._obs.call = async (req, d) => {
      if (req === "GetInputSettings") return { inputKind: kind, inputSettings: { capture_overlays: true } };
      sent.push(d.inputSettings);
      return {};
    };
    console.log = () => {};
    try {
      assert.ok((await obs.restartInput("Slippi")).ok);
      kind = "dshow_input";
      assert.ok((await obs.restartInput("Cam")).ok);
    } finally { console.log = log; }
    assert.deepStrictEqual(sent, [{ capture_overlays: false }, { capture_overlays: true }, {}]);
  });

  await test("Bair against OBS: the wrong series, the wrong collection, a camera left between sets, another scene in a game", async () => {
    const f = obsAt().health(T0);
    const t = T0 + GRACE.scene;
    const say = (app) => evaluate(f, app, t).issues.filter((i) => i.id.startsWith("bair")).map((i) => [i.id, i.fix?.action ?? null, i.fix?.input ?? null].filter((x) => x).join(" "));
    const bair = { on: true, connected: true, hasScenes: true, moves: true, gaps: null, error: null, between: null };
    assert.deepStrictEqual(say({ program: "Bair Gameplay", bair: { ...bair, on: false } }), ["bair-off bair-on"]);
    assert.deepStrictEqual(say({ program: "Gameplay", bair: { ...bair, on: false } }), [], "a Hundred Acres night");
    assert.deepStrictEqual(say({ program: "Gameplay", bair: { ...bair, hasScenes: false } }), ["bair-no-scenes"]);
    assert.deepStrictEqual(say({ program: "Bair Den · Bracket camera", bair: { ...bair, between: { id: "bracket", label: "Bracket" } } }), ["bair-between bair-channel bracket"]);
    const game = { gameLive: true, gameSince: T0 };
    assert.deepStrictEqual(say({ program: "Phone", bair }), [], "between games any scene is fine");
    assert.deepStrictEqual(say({ program: "Phone", bair, ...game }), ["bair-other-scene bair-channel gameplay"]);
    assert.deepStrictEqual(say({ program: "Bair Gameplay", bair, ...game }), []);
  });

  await test("an overlay that didn't load is refreshed by itself, three times a minute apart, and again after it has loaded", async () => {
    const { createOverlayRescue } = require("../app/lib/overlay-rescue");
    const pressed = [];
    let t = T0;
    const rescue = createOverlayRescue({ obs: { refreshBrowserSource: async (n) => { pressed.push(n); return { ok: true }; } }, now: () => t, log: { log() {}, warn() {} } });
    const broken = [{ id: "source:Page", fix: { action: "refresh-source", input: "Page" } }];
    for (let i = 0; i < 200; i++) { rescue.look(broken); t += 2000; }
    assert.strictEqual(pressed.length, 3);
    rescue.look([]);
    rescue.look(broken);
    assert.strictEqual(pressed.length, 4);
  });

  await test("a refresh OBS wasn't ready for isn't one of the tries, and is asked again within seconds", async () => {
    const { createOverlayRescue } = require("../app/lib/overlay-rescue");
    let t = T0, ready = false, refused = 0;
    const pressed = [];
    const obs = { refreshBrowserSource: async () => {
      if (!ready) { refused++; return { ok: false, notReady: true, error: "OBS is not ready" }; }
      pressed.push(t);
      return { ok: true };
    } };
    const rescue = createOverlayRescue({ obs, now: () => t, log: { log() {}, warn() {} } });
    const broken = [{ id: "source:Page", fix: { action: "refresh-source", input: "Page" } }];
    const run = async (ms) => { for (const end = t + ms; t < end; t += 2000) { rescue.look(broken); await null; await null; } };
    await run(30000);
    assert.ok(refused > 3 && refused <= 8, `asked ${refused} times in 30s`);
    ready = true;
    const from = t;
    await run(400000);
    assert.ok(pressed[0] - from <= 4000, `first refresh ${pressed[0] - from}ms after OBS was ready`);
    assert.strictEqual(pressed.length, 3, "all three tries are still there");
  });

  console.log(failed === 0 ? "control-status-shape: all passed" : `control-status-shape: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
