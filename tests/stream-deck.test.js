/**
 * stream-deck.test.js
 *
 * The Stream Deck (streamdeck/, docs/STREAM-DECK.md). The deck follows OBS's
 * program scene from the app's `obs-scene` event and drives the dock's routes,
 * so a mistake here is a deck on the wrong page mid-set, or a key that sends
 * the wrong thing on air:
 *
 *   - the app says which scene is on air (app/lib/obs-scene.js), on connect,
 *     on every change and null when OBS goes, relayed sticky on /dock;
 *   - the page table (streamdeck/src/pages.js): each scene to its profile and
 *     page, Bair's channel by where the camera is going, the break scene the
 *     Clips tab picked, and no flip for a scene with no page;
 *   - the key catalogue (streamdeck/src/commands.js): what each key sends,
 *     which need a second press, and that Bair's keys do nothing in Hundred Acres.
 *
 * Usage: node tests/stream-deck.test.js
 */

const assert = require("assert");

let failed = 0;
const pending = [];
function test(name, fn) {
  const run = async () => {
    try {
      await fn();
      console.log(`  ok   ${name}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL ${name}\n       ${err.message}`);
    }
  };
  pending.push(run);
}

// ── The app: obs-scene ────────────────────────────────────────────────────────

const { createObsScene } = require("../app/lib/obs-scene");
const { RELAY } = require("../app/lib/overlay/channel");

function fakeObs(program) {
  const handlers = {};
  const connected = [];
  return {
    onObsEvent: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
    onConnected: (fn) => connected.push(fn),
    scenes: async () => (program === undefined ? { ok: false, error: "Not connected" } : { ok: true, scenes: [program], program }),
    fire: (ev, data) => (handlers[ev] || []).forEach((fn) => fn(data)),
    connect: async () => { for (const fn of connected) fn({ collection: false }); await new Promise((r) => setImmediate(r)); },
  };
}
function fakeIo() {
  const sent = [];
  return { sent, emit: (event, payload) => sent.push([event, payload]), last: () => sent.filter(([e]) => e === "obs_scene").pop() };
}

test("obs-scene: program on connect", async () => {
  const obs = fakeObs("Game"); const io = fakeIo();
  const s = createObsScene({ obs, io, breakScene: () => "" });
  s.start();
  await obs.connect();
  assert.deepStrictEqual(io.last(), ["obs_scene", { program: "Game", breakScene: "ReplayScene" }]);
});

test("obs-scene: follows CurrentProgramSceneChanged, with the break scene picked", async () => {
  const obs = fakeObs("Game"); const io = fakeIo();
  createObsScene({ obs, io, breakScene: () => "Clips Break" }).start();
  obs.fire("CurrentProgramSceneChanged", { sceneName: "Bracket" });
  assert.deepStrictEqual(io.last(), ["obs_scene", { program: "Bracket", breakScene: "Clips Break" }]);
});

test("obs-scene: null on ConnectionClosed", async () => {
  const obs = fakeObs("Game"); const io = fakeIo();
  createObsScene({ obs, io, breakScene: () => "" }).start();
  obs.fire("CurrentProgramSceneChanged", { sceneName: "Game" });
  obs.fire("ConnectionClosed", {});
  assert.deepStrictEqual(io.last(), ["obs_scene", { program: null, breakScene: "ReplayScene" }]);
});

test("obs-scene: the same scene twice is sent once", async () => {
  const obs = fakeObs("Game"); const io = fakeIo();
  createObsScene({ obs, io, breakScene: () => "" }).start();
  obs.fire("CurrentProgramSceneChanged", { sceneName: "Game" });
  obs.fire("CurrentProgramSceneChanged", { sceneName: "Game" });
  assert.strictEqual(io.sent.filter(([e, p]) => e === "obs_scene" && p.program === "Game").length, 1);
});

test("obs-scene: a break scene picked on the Clips tab is sent again (publish)", async () => {
  const obs = fakeObs("Game"); const io = fakeIo();
  let pick = "";
  const s = createObsScene({ obs, io, breakScene: () => pick });
  s.start();
  obs.fire("CurrentProgramSceneChanged", { sceneName: "Game" });
  pick = "Clips Break";
  s.publish();
  assert.deepStrictEqual(io.last(), ["obs_scene", { program: "Game", breakScene: "Clips Break" }]);
});

test("obs-scene: relayed sticky on /dock only", () => {
  assert.deepStrictEqual(RELAY.obs_scene, { dock: "obs-scene", sticky: true });
});

// ── The plugin: the page table ────────────────────────────────────────────────

const { wanted, DEFAULT_PAGES } = require("../streamdeck/src/pages.js");
const HA = "Hundred Acres", BAIR = "Bair Necessities";
const ha = (program, breakScene = "ReplayScene") => wanted({ series: "hundred-acres", scene: { program, breakScene } });

test("pages: Hundred Acres scenes", () => {
  assert.deepStrictEqual(ha("Player"), { profile: HA, page: 0 });
  assert.deepStrictEqual(ha("Game"), { profile: HA, page: 0 });
  assert.deepStrictEqual(ha("PlayerRoom"), { profile: HA, page: 0 });
  assert.deepStrictEqual(ha("Multi"), { profile: HA, page: 4 }, "several Wiis have a page of their own, last: the others keep their numbers");
  assert.deepStrictEqual(ha("ReplayScene"), { profile: HA, page: 1 });
  assert.deepStrictEqual(ha("Bracket"), { profile: HA, page: 2 });
  assert.deepStrictEqual(ha("Sponsor"), { profile: HA, page: 3 });
  assert.deepStrictEqual(ha("Commentators"), { profile: HA, page: 3 });
  assert.deepStrictEqual(ha("Starting Soon Stages"), { profile: HA, page: 3 });
});

test("pages: the replay page follows the Clips tab's break scene", () => {
  assert.deepStrictEqual(ha("Clips Break", "Clips Break"), { profile: HA, page: 1 });
  assert.strictEqual(ha("ReplayScene", "Clips Break"), null);
  assert.deepStrictEqual(ha("ReplayScene", ""), { profile: HA, page: 1 });
});

test("pages: a scene with no page, or no OBS, leaves the deck alone", () => {
  assert.strictEqual(ha("DesktopView"), null);
  assert.strictEqual(ha("GameScene"), null);
  assert.strictEqual(ha(null), null);
  assert.strictEqual(wanted({ series: "hundred-acres" }), null);
  assert.strictEqual(wanted(), null);
});

test("pages: Bair goes where the camera is going", () => {
  assert.deepStrictEqual(wanted({ series: "bair", bair: { onAir: "gameplay", moving: true, target: "casters" } }), { profile: BAIR, page: 3 });
  assert.deepStrictEqual(wanted({ series: "bair", bair: { onAir: "gameplay", moving: false, target: null } }), { profile: BAIR, page: 0 });
  assert.deepStrictEqual(wanted({ series: "bair", bair: { onAir: "den", moving: false } }), { profile: BAIR, page: 6 });
  assert.strictEqual(wanted({ series: "bair", bair: { onAir: null, moving: false } }), null);
  assert.strictEqual(wanted({ series: "bair" }), null);
});

test("pages: a series switch changes the profile", () => {
  const scene = { program: "Game", breakScene: "ReplayScene" };
  const bair = { onAir: "replay", moving: false };
  assert.strictEqual(wanted({ series: "hundred-acres", scene, bair }).profile, HA);
  assert.deepStrictEqual(wanted({ series: "bair", scene, bair }), { profile: BAIR, page: 4 });
});

test("pages: the operator's page table wins, the default fills the gaps", () => {
  const pages = { bair: { den: 9 }, hundredAcres: { replay: "x" } };
  assert.strictEqual(wanted({ series: "bair", bair: { onAir: "den" } }, pages).page, 9);
  assert.strictEqual(wanted({ series: "bair", bair: { onAir: "soon" } }, pages).page, DEFAULT_PAGES.bair.soon);
  assert.strictEqual(wanted({ series: "hundred-acres", scene: { program: "ReplayScene" } }, pages).page, 1);
});

test("pages: the deck is pulled on every change of what's on air, not only of the page", () => {
  const { follower } = require("../streamdeck/src/pages.js");
  const f = follower();
  const haOn = (program) => f.next({ series: "hundred-acres", scene: { program, breakScene: "ReplayScene" } });
  assert.deepStrictEqual(haOn("Game"), { profile: HA, page: 0 }, "the first scene pulls");
  assert.strictEqual(haOn("Game"), null, "an update with the same scene doesn't");
  // Room pressed from the More folder: same Game page, but the deck must come out of the folder.
  assert.deepStrictEqual(haOn("PlayerRoom"), { profile: HA, page: 0 }, "a new scene on the same page pulls");
  assert.strictEqual(haOn("DesktopView"), null, "a scene with no page leaves the deck");
  assert.deepStrictEqual(haOn("PlayerRoom"), { profile: HA, page: 0 }, "back from a scene with no page pulls again");
  // Bair: the move and its arrival on the same channel are one pull.
  const bairOn = (bair) => f.next({ series: "bair", bair });
  assert.deepStrictEqual(bairOn({ onAir: "den", moving: true, target: "replay" }), { profile: BAIR, page: 4 });
  assert.strictEqual(bairOn({ onAir: "replay", moving: false }), null, "arriving where it was heading doesn't pull twice");
  f.reset();
  assert.deepStrictEqual(bairOn({ onAir: "replay", moving: false }), { profile: BAIR, page: 4 }, "a reset pulls again");
});

test("app link: a key waits longer than the app's own slowest answer", () => {
  // A key that gives up first shows the alert for a report that went through,
  // and a second press would report the set again. The app's waits: start.gg's
  // report (10s, startgg-client.js) and a saved clip's path (obs-client.js).
  const { POST_TIMEOUT_MS } = require("../streamdeck/src/app-link.js");
  const obsSrc = require("fs").readFileSync(require.resolve("../app/lib/obs-client.js"), "utf8");
  const savedWait = Number(/SAVED_EVENT_TIMEOUT_MS = (\d+)/.exec(obsSrc)[1]);
  assert.ok(POST_TIMEOUT_MS > savedWait + 2000, `${POST_TIMEOUT_MS} vs the clip's ${savedWait}`);
  assert.ok(POST_TIMEOUT_MS > 10000 + 2000, "start.gg's report");
});

test("app link: the plugin hears of the Wiis and the open tab, and a press names that tab", async () => {
  const fs = require("fs");
  const path = require("path");
  if (!fs.existsSync(path.join(__dirname, "..", "streamdeck", "node_modules", "socket.io-client"))) return console.log("       (skipped: streamdeck/node_modules not installed)");
  const { createAppLink } = require("../streamdeck/src/app-link.js");
  const { Server } = require("../app/node_modules/socket.io");
  const pressed = [];
  const http = require("http").createServer((req, res) => { pressed.push([req.url, req.headers["x-tab"]]); res.end("{}"); });
  const io = new Server(http);
  io.of("/dock").on("connection", (c) => {
    c.emit("state:full", { rev: 1, scoreboard: {} });
    c.emit("tab", { id: "side" });
    c.emit("setups", { onAir: "main", open: "side", setups: [] });
  });
  await new Promise((ok) => http.listen(0, "127.0.0.1", ok));
  const link = createAppLink({ port: http.address().port, log: { info() {}, warn() {}, error() {} } });
  try {
    const end = Date.now() + 2000;
    while (!link.state.setups && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
    assert.deepStrictEqual(link.state.setups, { onAir: "main", open: "side", setups: [] });
    await link.post("/api/score", {});
    assert.deepStrictEqual(pressed.filter(([u]) => u === "/api/score"), [["/api/score", "side"]]);
  } finally {
    io.close();
    http.closeAllConnections();
  }
});

test("dock key: every call on a Stream Deck action is one the SDK's actions have", () => {
  // A method the SDK doesn't have throws in the plugin process and kills it:
  // sendToPropertyInspector is streamDeck.ui's, not the action's, and opening a
  // key's settings took the deck down (2026-12-17). Skipped without the plugin's
  // node_modules (npm install in streamdeck/).
  const fs = require("fs");
  const path = require("path");
  const sdk = path.join(__dirname, "..", "streamdeck", "node_modules", "@elgato", "streamdeck", "dist", "actions");
  if (!fs.existsSync(sdk)) return console.log("       (skipped: streamdeck/node_modules not installed)");
  const declared = new Set();
  for (const f of ["action-base.d.ts", "action.d.ts", "key.d.ts"]) {
    for (const m of fs.readFileSync(path.join(sdk, f), "utf8").matchAll(/^\s*([a-zA-Z]+)\s*(?:<[^>]*>)?\(/gm)) declared.add(m[1]);
  }
  const src = fs.readFileSync(path.join(__dirname, "..", "streamdeck", "src", "dock-key.js"), "utf8");
  const called = [...new Set([...src.matchAll(/\baction\.([a-zA-Z]+)\(/g)].map((m) => m[1]))];
  assert.ok(called.length > 3, "found the calls");
  for (const m of called) assert.ok(declared.has(m), `action.${m}() isn't an SDK action method`);
});

// ── The plugin: the key catalogue ─────────────────────────────────────────────

const { COMMANDS, GROUPS, byId, look } = require("../streamdeck/src/commands.js");
const state = (over = {}) => ({
  series: "hundred-acres",
  scoreboard: { sides: [{ score: 2, players: [{ tag: "ZODD" }] }, { score: 0, players: [{ tag: "NAV" }] }] },
  status: { currentSet: { canStart: false, canReport: true } },
  ...over,
});

test("commands: ids unique, every group known", () => {
  assert.strictEqual(new Set(COMMANDS.map((c) => c.id)).size, COMMANDS.length);
  for (const c of COMMANDS) assert.ok(GROUPS.includes(c.group), `${c.id}: ${c.group}`);
});

test("commands: the score keys send the side and show the tag and score", () => {
  assert.deepStrictEqual(byId("leftPlus").send(state()), { path: "/api/score", body: { side: 0, delta: 1 } });
  assert.deepStrictEqual(byId("rightMinus").send(state()), { path: "/api/score", body: { side: 1, delta: -1 } });
  const t = look(byId("leftPlus"), state()).title;
  assert.ok(t.includes("ZODD") && t.includes("2"), t);
  assert.strictEqual(look(byId("rightMinus"), state()).enabled, false);   // NAV is on 0
});

test("commands: only Report, Clear score, Clear queue and Start tournament need a second press", () => {
  assert.deepStrictEqual(COMMANDS.filter((c) => c.confirm === true).map((c) => c.id).sort(), ["clearScore", "clipsClear", "report", "startTournament"]);
});

test("commands: Start tournament is off with no event loaded, and once it's pressed", () => {
  const at = (tournament) => look(byId("startTournament"), state({ setups: { onAir: "main", open: "main", setups: [], tournament } }));
  assert.deepStrictEqual([at({ loaded: false, started: false }), at({ loaded: true, started: false }), at({ loaded: true, started: true })].map((l) => [l.enabled, l.lit]),
    [[false, false], [true, false], [false, true]]);
  assert.deepStrictEqual(byId("startTournament").send(state()), { path: "/api/hands-off/tournament", body: { started: true } });
});

test("commands: Bair keys do nothing in Hundred Acres", () => {
  const bairKeys = COMMANDS.filter((c) => c.series === "bair");
  assert.ok(bairKeys.length >= 7 + 4 + 2 + 3 + 5);
  for (const c of bairKeys) {
    const l = look(c, state());
    assert.strictEqual(l.enabled, false, c.id);
    assert.strictEqual(l.title, "Bair\noff", c.id);
  }
});

test("commands: the Bair channel on air is lit, not while the camera moves", () => {
  const on = (bair) => look(byId("bairGameplay"), state({ series: "bair", bair: { ready: true, ...bair } })).lit;
  assert.strictEqual(on({ onAir: "gameplay", moving: false }), true);
  assert.strictEqual(on({ onAir: "gameplay", moving: true, target: "den" }), false);
  assert.deepStrictEqual(byId("bairPlayerTv").send(state()), { path: "/api/bair/channel", body: { channel: "playerTv" } });
});

test("commands: the Bair channel keys show names only, no channel numbers", () => {
  // The operator's call, 2026-12-17: "I just need the names". The replay key's banked count stays.
  const bair = state({ series: "bair", bair: { ready: true, onAir: "den" } });
  for (const c of COMMANDS.filter((x) => x.group === "Bair channel")) {
    assert.ok(!/\d/.test(look(c, bair).title), `${c.id}: ${JSON.stringify(look(c, bair).title)}`);
    assert.ok(!/\d/.test(c.label), `${c.id}'s label: ${c.label}`);
  }
  assert.strictEqual(look(byId("bairPlayerTv"), bair).title, "Player\nTV");
});

// ── The Wiis' keys. What they do to the app is on-air.test.js's; here, what's sent. ──

const wii = (id, over = {}) => ({ id, name: id === "main" ? "Main" : "Back room", mirror: true, set: { names: ["ZODD", "NAV"], score: [2, 1] }, ...over });
const wiis = (onAir, beside = [], over = {}, sides = {}) => state({ setups: { onAir, beside, camera: true, open: "main", setups: ["main", "side", "side2"].map((id) => wii(id, sides[id])), ...over } });
const sent = (id, s) => { const { path, body } = byId(id).send(s); assert.strictEqual(path, "/api/setups/on-air"); return body; };

test("wiis: a key says whose it is by the Wii's own name, and one that isn't set up does nothing", () => {
  assert.strictEqual(look(byId("airSide"), wiis("main")).title, "Back room\n2–1");
  assert.strictEqual(look(byId("airSide"), wiis("main", [], {}, { side: { set: null } })).title, "Back room\nno set");
  for (const what of ["air", "bare", "big", "small", "tab"]) {
    const l = look(byId(`${what}Side3`), wiis("main"));
    assert.deepStrictEqual([l.enabled, l.title], [false, "Side 3\nnot set up"], what);
    // An app from before there were several, or one that hasn't said yet.
    assert.strictEqual(look(byId(`${what}Side`), state()).enabled, false, what);
  }
  assert.strictEqual(byId("bareMain"), null, "Main always has the camera");
});

test("wiis: lit is what viewers have, and which tab is open", () => {
  const lit = (s) => COMMANDS.filter((c) => c.group === "Wiis" && look(c, s).lit).map((c) => c.id);
  assert.deepStrictEqual(lit(wiis("main")), ["airMain", "tabMain"]);
  assert.deepStrictEqual(lit(wiis("side", [], { camera: false, open: "side2" })), ["bareSide", "tabSide2"]);
  assert.deepStrictEqual(lit(wiis("side", ["main"])), ["smallMain", "tabMain", "bigSide"]);
});

test("wiis: big and small change who is on stream and leave the rest there", () => {
  assert.deepStrictEqual(sent("bigSide", wiis("main")), { id: "side", beside: ["main"] });
  assert.deepStrictEqual(sent("bigSide2", wiis("main", ["side", "side2"])), { id: "side2", beside: ["main", "side"] });
  assert.deepStrictEqual(sent("smallSide2", wiis("main", ["side"])), { id: "main", beside: ["side", "side2"], camera: true });
  assert.deepStrictEqual(sent("smallSide", wiis("side2", ["side"], { camera: false })), { id: "side2", beside: [], camera: false }, "the camera as it was");
  assert.strictEqual(look(byId("bigMain"), wiis("main")).enabled, false, "alone it's already big");
  assert.strictEqual(look(byId("smallMain"), wiis("main", ["side"])).enabled, false, "the big one can't go small: another goes big");
});

test("wiis: one key puts every set being kept on stream together, and takes all but the big one off again", () => {
  const all = (s) => look(byId("several"), s);
  assert.deepStrictEqual(sent("several", wiis("side")), { id: "side", beside: ["main", "side2"], camera: true }, "the one on stream stays the big one");
  assert.deepStrictEqual([all(wiis("side")).lit, all(wiis("side")).title], [false, "All\nWiis"]);
  // A friendlies setup, or one with no set, is nothing to show unasked.
  const some = wiis("main", [], {}, { side: { tracking: false }, side2: { set: { names: ["", ""], score: [0, 0] } } });
  assert.strictEqual(all(some).enabled, false, "nothing to add");
  assert.deepStrictEqual(sent("several", wiis("main", [], {}, { side: { tracking: false } })).beside, ["side2"]);
  const on = wiis("side", ["main"], { camera: false });
  assert.deepStrictEqual([all(on).lit, all(on).title], [false, "Just\nBack room"], "what a press does, not what's on");
  assert.deepStrictEqual(sent("several", on), { id: "side", beside: [], camera: false }, "the camera as it was");
  const { question } = require("../streamdeck/src/commands.js");
  assert.match(question(byId("several"), wiis("side", ["main"], {}, { side: { mirror: false } })), /Sure\?/, "alone it would be a black picture");
  assert.strictEqual(question(byId("several"), wiis("main")), null);
  assert.strictEqual(all(state()).enabled, false, "an app that hasn't said yet");
});

test("wiis: what the app changes by itself has its own two keys, lit while on", () => {
  const auto = (a, over) => wiis("main", [], { auto: { playerCam: true, overlay: false, plugin: false, note: null, ...a }, ...over });
  assert.deepStrictEqual(byId("autoOverlay").send(auto()), { path: "/api/setups/auto", body: { overlay: true } });
  assert.deepStrictEqual(byId("autoOverlay").send(auto({ overlay: true })), { path: "/api/setups/auto", body: { overlay: false } });
  assert.deepStrictEqual(byId("autoCam").send(auto()), { path: "/api/setups/auto", body: { playerCam: false } });
  assert.deepStrictEqual([look(byId("autoOverlay"), auto()).lit, look(byId("autoCam"), auto()).lit], [false, true]);
  assert.strictEqual(look(byId("autoCam"), auto({ plugin: true })).lit, false, "left to the OBS plugin while that's loaded");
  for (const id of ["autoOverlay", "autoCam"]) {
    assert.strictEqual(look(byId(id), wiis("main")).enabled, false, `${id}: no answer from the app yet`);
    assert.strictEqual(look(byId(id), { ...auto(), series: "bair" }).enabled, false, `${id}: Bair has its own switch`);
  }
});

test("wiis: the big and small keys carry the score, so several sets can be followed from the deck", () => {
  const s = wiis("main", ["side"], {}, { side2: { set: null } });
  assert.strictEqual(look(byId("bigMain"), s).title, "Main\nbig\n2–1");
  assert.strictEqual(look(byId("smallSide"), s).title, "Back room\nsmall\n2–1");
  assert.strictEqual(look(byId("smallSide2"), s).title, "Back room\nsmall");
});

test("wiis: a closed mirror asks before it's a black picture on stream, and only then", () => {
  const { question } = require("../streamdeck/src/commands.js");
  const shut = { side: { mirror: false } };
  for (const id of ["airSide", "bareSide"]) {
    assert.match(question(byId(id), wiis("main", [], {}, shut)), /Sure\?/, id);
    assert.strictEqual(sent(id, wiis("main", [], {}, shut)).sure, true);
    assert.strictEqual(question(byId(id), wiis("main")), null, id);
    assert.strictEqual(sent(id, wiis("main")).sure, undefined);
    assert.strictEqual(question(byId(id), wiis("side", [], {}, shut)), null, "on stream already");
  }
  assert.strictEqual(question(byId("bigSide"), wiis("main", [], {}, shut)), null, "several: it has a score card");
  const big = wiis("side", ["main"], {}, shut);
  assert.deepStrictEqual([question(byId("smallSide2"), big), sent("smallSide2", big).sure], [null, undefined], "one more beside a score card");
  assert.match(question(byId("smallMain"), wiis("side", ["main"], {}, shut)), /Sure\?/, "taking the last small one off leaves it alone");
  assert.strictEqual(question(byId("airSide"), wiis("main", [], {}, { side: { mirror: null } })), null, "not known isn't closed");
  assert.strictEqual(question(byId("report"), state()), "Sure?");
});

test("dock key: a first press asks, the second sends, and a key that doesn't ask sends at once", async () => {
  const fs = require("fs");
  const path = require("path");
  if (!fs.existsSync(path.join(__dirname, "..", "streamdeck", "node_modules", "@elgato", "streamdeck"))) return console.log("       (skipped: streamdeck/node_modules not installed)");
  const { DockKey } = await import("../streamdeck/src/dock-key.js");
  const posted = [];
  const link = { connected: true, state: wiis("main", [], {}, { side: { mirror: false } }), onChange() {}, post: async (p, body) => { posted.push(body); return { ok: true }; } };
  const key = new DockKey({ link, log: console });
  const images = [];
  const done = async () => {};
  const action = { id: "k", isKey: () => true, setState: done, setTitle: done, showAlert: done, showOk: done, setImage: async (i) => { images.push(decodeURIComponent(i)); } };
  const press = () => key.onKeyDown({ action, payload: {} });
  key.onWillAppear({ action, payload: { settings: { command: "airSide" } } });
  await press();
  assert.deepStrictEqual(posted, []);
  assert.ok(images.at(-1).includes("Sure?") && images.at(-1).includes("mirror"), "it says why it asks");
  await press();
  assert.deepStrictEqual(posted, [{ id: "side", beside: [], sure: true }]);
  key.onDidReceiveSettings({ action, payload: { settings: { command: "airMain" } } });
  await press();
  assert.strictEqual(posted.length, 2, "Main's mirror is open");
  key.onWillDisappear({ action });
});

// ── The plugin: drawing a key ─────────────────────────────────────────────────

const { keyArt, TONES, fitLines } = require("../streamdeck/src/key-art.js");

test("key art: every command has a tone, one per kind of key", () => {
  for (const c of COMMANDS) assert.ok(c.tone in TONES, `${c.id}: tone ${c.tone}`);
  const tone = (id) => byId(id).tone;
  // Paired: what does the same kind of thing looks the same.
  assert.strictEqual(tone("leftPlus"), tone("rightMinus"));
  assert.strictEqual(tone("leftPlus"), tone("clearScore"));
  assert.strictEqual(tone("start"), tone("report"));
  assert.strictEqual(tone("saveClip"), tone("clipsNext"));
  assert.strictEqual(tone("camAuto"), tone("viewTop8"));
  assert.strictEqual(tone("statsToggle"), tone("statsAuto"));
  assert.strictEqual(tone("bairGameplay"), "scene");
  // …and different kinds don't.
  const kinds = ["leftPlus", "swapSides", "start", "statsToggle", "saveClip", "camAuto", "airSide", "tvBoth", "soonModeBrb"].map(tone);
  assert.strictEqual(new Set(kinds).size, kinds.length, kinds.join(" "));
  const colours = Object.values(TONES).filter(Boolean);
  assert.strictEqual(new Set(colours).size, colours.length, "two tones share a colour");
});

test("key art: the text is bigger than the old 12 pt titles (24 px on a 144 px key)", () => {
  const one = fitLines(["Clip"], { width: 124, height: 124 });
  assert.ok(one[0].size >= 40, `one word: ${one[0].size}px`);
  const three = fitLines(["Lucky", "2", "+1"], { width: 124, height: 124 });
  for (const l of three) assert.ok(l.size >= 30, `${l.text}: ${l.size}px`);
  // An icon line is drawn bigger than the words with it.
  const icon = fitLines(["⇆", "Sides"], { width: 124, height: 124 });
  assert.ok(icon[0].size > icon[1].size, `${icon[0].size} vs ${icon[1].size}`);
  // A long two-word tag wraps rather than shrinking to nothing.
  const long = fitLines(["Captain Crunch", "2", "+1"], { width: 124, height: 124 });
  assert.deepStrictEqual(long.map((l) => l.text), ["Captain", "Crunch", "2", "+1"]);
  for (const l of long) assert.ok(l.size >= 24, `${l.text}: ${l.size}px`);
  // One long word squeezes a little before it shrinks, and never past 82%.
  const word = fitLines(["Gameplay"], { width: 120, height: 82 });
  assert.ok(word[0].size >= 30 && word[0].squeeze >= 0.82 && word[0].squeeze < 1, JSON.stringify(word[0]));
  assert.strictEqual(fitLines(["Room"], { width: 120, height: 82 })[0].squeeze, 1);
});

test("key art: text keeps clear of the key's sides", () => {
  // The operator's call, 2026-12-17: a little smaller, and never right against the edge.
  const { PAD } = require("../streamdeck/src/key-art.js");
  assert.ok(PAD >= 16, `padding ${PAD}px`);
  for (const title of ["Gameplay", "Clip", "Captain Crunch\n1\n+1", "Report\n2–1", "Winners", "Starting\nSoon", "Desktop"]) {
    const svg = decodeURIComponent(keyArt({ tone: "scene", title, scene: { idle: "i", live: "l" } })) + decodeURIComponent(keyArt({ tone: "set", title }));
    for (const m of svg.matchAll(/font-size="(\d+)"[^>]*>([^<]+)</g)) {
      const scale = /scale\(([\d.]+) 1\)/.exec(svg.slice(svg.lastIndexOf("<text", m.index), m.index));
      const wide = fitLines.ems(m[2]) * Number(m[1]) * (scale ? Number(scale[1]) : 1);
      assert.ok(wide <= 144 - 2 * PAD + 1, `${JSON.stringify(m[2])} is ${Math.round(wide)}px of ${144 - 2 * PAD}`);
    }
  }
  assert.ok(fitLines(["Clip"])[0].size <= 42, "a little smaller than before (46)");
});

test("key art: a scene key is drawn on the operator's scene picture, the live one when on air", () => {
  const pics = { idle: "data:image/png;base64,SURMRQ==", live: "data:image/png;base64,TElWRQ==" };
  const idle = decodeURIComponent(keyArt({ tone: "scene", title: "Gameplay", lit: false, scene: pics }));
  const live = decodeURIComponent(keyArt({ tone: "scene", title: "Gameplay", lit: true, scene: pics }));
  assert.ok(idle.includes(pics.idle) && !idle.includes(pics.live));
  assert.ok(live.includes(pics.live) && !live.includes(pics.idle));
  assert.ok(idle.includes(">Gameplay</text>"));
});

test("key art: lit, dim and offline keys differ; text is escaped", () => {
  const art = (o) => decodeURIComponent(keyArt({ tone: "set", title: "Report\n2–1", ...o }));
  const idle = art({});
  assert.ok(idle.startsWith("data:image/svg+xml"));
  assert.notStrictEqual(art({ lit: true }), idle);
  assert.notStrictEqual(art({ off: "disabled" }), idle);
  assert.notStrictEqual(art({ off: "offline" }), art({ off: "disabled" }));
  assert.ok(idle.includes(TONES.set), "the border is the set tone");
  const odd = decodeURIComponent(keyArt({ tone: "score", title: "<A&B>" }));
  assert.ok(odd.includes("&lt;A&amp;B&gt;") && !odd.includes("<A&B>"));
  // liveTitle off: the operator's own title goes over a key drawn with no text.
  assert.ok(!decodeURIComponent(keyArt({ tone: "set", title: null })).includes("<text"));
});

test("commands: Start and Report follow the app's gating; offline draws offline", () => {
  assert.strictEqual(look(byId("start"), state()).enabled, false);
  assert.strictEqual(look(byId("report"), state()).enabled, true);
  assert.strictEqual(look(byId("report"), state(), false).off, "offline");
  assert.strictEqual(look(null, state()).off, "unset");
});

test("profiles: every Dock key in the layouts is a real command, and every page has its page number", () => {
  const { LAYOUTS, FOLDERS } = require("../streamdeck/scripts/profiles.cjs");
  const specs = [...Object.values(LAYOUTS).flatMap((ps) => ps.flatMap((p) => p.keys.flat())), ...Object.values(FOLDERS).flat(2)];
  for (const s of specs.filter((x) => x.startsWith("d:"))) assert.ok(byId(s.slice(2)), s);
  for (const p of LAYOUTS["Hundred Acres"]) for (const row of p.keys) assert.strictEqual(row.length, 5, p.name);
  for (const p of LAYOUTS["Bair Necessities"]) for (const row of p.keys) assert.strictEqual(row.length, 5, p.name);
  assert.strictEqual(LAYOUTS["Hundred Acres"].length, Object.keys(DEFAULT_PAGES.hundredAcres).length);
  assert.strictEqual(LAYOUTS["Bair Necessities"].length, Object.keys(DEFAULT_PAGES.bair).length);
});

// ── Adding the Wiis' keys to a deck that's already laid out ───────────────────

/** A profile folder as Stream Deck keeps it: four pages laid out by hand, and a More folder. */
function deckOnDisk() {
  const fs = require("fs"), path = require("path"), os = require("os");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deck-"));
  const dir = path.join(root, "AAAA.sdProfile");
  const write = (id, Actions, Name = "") => {
    fs.mkdirSync(path.join(dir, "Profiles", id), { recursive: true });
    fs.writeFileSync(path.join(dir, "Profiles", id, "manifest.json"), JSON.stringify({ Controllers: [{ Actions, Type: "Keypad" }], Icon: "", Name }));
  };
  const scene = (s) => ({ UUID: "com.elgato.obsstudio.scene", Settings: { scene: s } });
  const pages = ["P1", "P2", "P3", "P4"];
  write("P1", { "0,0": scene("Game"), "1,1": { mine: "a key moved by hand" }, "4,0": { UUID: "com.elgato.streamdeck.profile.openchild", Settings: { ProfileUUID: "more" } } }, "Game");
  for (const id of pages.slice(1)) write(id, { "0,0": scene("Game") });
  write("PINNED", {});
  write("MORE", { "0,0": { UUID: "com.elgato.streamdeck.profile.backtoparent" }, "4,0": scene("PlayerRoom"), "0,1": scene("DesktopView"), "3,1": { mine: "put here by hand" } });
  write("VIDEOS", { "0,0": { UUID: "com.elgato.streamdeck.profile.backtoparent" } });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ Name: "Hundred Acres", Pages: { Current: "p1", Default: "pinned", Pages: pages.map((p) => p.toLowerCase()) } }));
  const page = (id) => JSON.parse(fs.readFileSync(path.join(dir, "Profiles", id.toUpperCase(), "manifest.json"), "utf8"));
  return { root, page, keys: (id) => page(id).Controllers[0].Actions, manifest: () => JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("profiles: the Wiis' page and keys go onto a deck laid out by hand without touching a key on it", () => {
  const { addWiis } = require("../streamdeck/scripts/profiles.cjs");
  const deck = deckOnDisk();
  try {
    const before = Object.fromEntries(["P1", "P2", "P3", "P4", "PINNED", "VIDEOS", "MORE"].map((id) => [id, deck.keys(id)]));
    assert.strictEqual(addWiis("Hundred Acres", deck.root).pages, 5);
    for (const id of ["P1", "P2", "P3", "P4", "PINNED", "VIDEOS"]) assert.deepStrictEqual(deck.keys(id), before[id], id);
    const more = deck.keys("MORE");
    for (const [at, key] of Object.entries(before.MORE)) assert.deepStrictEqual(more[at], key, `More's own key at ${at}`);
    const command = (keys, at) => keys[at] && keys[at].Settings && keys[at].Settings.command;
    assert.strictEqual(command(more, "0,2"), "airMain");
    assert.strictEqual(command(more, "4,1"), "autoOverlay");
    const { Pages, Current, Default } = deck.manifest().Pages;
    assert.deepStrictEqual([Pages.length, Pages.slice(0, 4), Current, Default], [5, ["p1", "p2", "p3", "p4"], "p1", "pinned"]);
    const last = deck.page(Pages[DEFAULT_PAGES.hundredAcres.multi]);
    assert.strictEqual(last.Name, "Several");
    assert.strictEqual(command(last.Controllers[0].Actions, "0,1"), "bigMain");
    // Run again: nothing is added twice.
    const once = JSON.stringify([deck.manifest(), deck.keys("MORE")]);
    assert.strictEqual(addWiis("Hundred Acres", deck.root).already, true);
    assert.strictEqual(JSON.stringify([deck.manifest(), deck.keys("MORE")]), once);
  } finally { deck.done(); }
});

test("profiles: a deck whose pages aren't the four it knows is left alone", () => {
  // The new page has to be the fifth, or the page table sends the deck to the wrong one.
  const { addWiis } = require("../streamdeck/scripts/profiles.cjs");
  const fs = require("fs"), path = require("path");
  const deck = deckOnDisk();
  try {
    const file = path.join(deck.root, "AAAA.sdProfile", "manifest.json");
    const m = deck.manifest();
    m.Pages.Pages.push("mine");
    fs.writeFileSync(file, JSON.stringify(m));
    assert.throws(() => addWiis("Hundred Acres", deck.root), /5 pages/);
    assert.deepStrictEqual(deck.manifest(), m);
  } finally { deck.done(); }
});

test("profiles: Hundred Acres' Game page has Reset score and Player info where the −1 keys were", () => {
  // The operator's call, 2026-12-17: MeleeTournament's two keys instead of −1. Reset is the
  // app's Clear score (press twice; MeleeTournament's sent TSH's Ctrl+F7, which nothing hears
  // now); Player info shows and hides the Player scene's PlayerTSH source, like theirs.
  const { LAYOUTS } = require("../streamdeck/scripts/profiles.cjs");
  const game = LAYOUTS["Hundred Acres"].find((p) => p.name === "Game").keys;
  assert.ok(!game.flat().some((k) => /Minus$/.test(k)), "no −1 keys");
  assert.strictEqual(game[2][0], "d:clearScore");
  assert.strictEqual(game[2][4], "source:Player|PlayerTSH|Player\nInfo");
  assert.ok(game[1].includes("d:leftPlus") && game[1].includes("d:rightPlus"), "the +1 keys stay");
});

test("profiles: every folder key opens a folder of its own", () => {
  // Stream Deck keeps a folder's key on the first page that links to it and
  // drops the rest on install: one shared More folder left Replay, Bracket and
  // Talk without one (seen 2026-12-17). Built into a throwaway profile folder.
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { build } = require("../streamdeck/scripts/profiles.cjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sd-profiles-"));
  try {
    const profile = (name, pages, dirs = {}) => {
      const id = `${name.replace(/\W/g, "")}.sdProfile`;
      fs.mkdirSync(path.join(root, id, "Profiles"), { recursive: true });
      fs.writeFileSync(path.join(root, id, "manifest.json"), JSON.stringify({ Name: name, Pages: { Default: "pinned", Pages: pages } }));
      for (const [d, actions] of Object.entries(dirs)) {
        fs.mkdirSync(path.join(root, id, "Profiles", d.toUpperCase()), { recursive: true });
        fs.writeFileSync(path.join(root, id, "Profiles", d.toUpperCase(), "manifest.json"), JSON.stringify({ Controllers: [{ Actions: actions }] }));
      }
      return path.join(root, id);
    };
    const open = (child, Title) => ({ UUID: "com.elgato.streamdeck.profile.openchild", Settings: { ProfileUUID: child }, States: [{ Title }] });
    profile("MeleeTournament", ["home"], { home: { "4,1": open("videos", "Videos") }, videos: { "0,0": { UUID: "com.elgato.streamdeck.profile.backtoparent", States: [{}] } } });
    const ha = profile("Hundred Acres", ["p0", "p1", "p2", "p3", "p4"]);
    build("Hundred Acres", root);
    const links = [];
    for (const d of fs.readdirSync(path.join(ha, "Profiles"))) {
      const m = JSON.parse(fs.readFileSync(path.join(ha, "Profiles", d, "manifest.json"), "utf8"));
      for (const a of Object.values(m.Controllers[0].Actions || {})) if (a.UUID === "com.elgato.streamdeck.profile.openchild") links.push(a.Settings.ProfileUUID.toUpperCase());
    }
    assert.ok(links.length >= 6, `the layout's folder keys (${links.length})`);
    assert.strictEqual(new Set(links).size, links.length, "two keys open the same folder");
    for (const l of links) assert.ok(fs.existsSync(path.join(ha, "Profiles", l, "manifest.json")), `folder ${l} exists`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── Run ───────────────────────────────────────────────────────────────────────

(async () => {
  for (const run of pending) await run();
  console.log(failed ? `\n${failed} failed` : `\nall passed`);
  process.exit(failed ? 1 : 0);
})();
