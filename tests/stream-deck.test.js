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

test("commands: only Report, Clear score and Clear queue need a second press", () => {
  assert.deepStrictEqual(COMMANDS.filter((c) => c.confirm).map((c) => c.id).sort(), ["clearScore", "clipsClear", "report"]);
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

// ── Run ───────────────────────────────────────────────────────────────────────

(async () => {
  for (const run of pending) await run();
  console.log(failed ? `\n${failed} failed` : `\nall passed`);
  process.exit(failed ? 1 : 0);
})();
