/**
 * setups-rig.js — the app with more than one Wii, for setups.test.js and on-air.test.js: the real
 * setups (create-setup.js, as index.js builds them) on a captured bracket, with the games sent as
 * each Wii's own source sends them.
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { resolveOverlayPath } = require("../../app/lib/server/overlays");
const { Setups, MAIN } = require("../../app/lib/setups/setups");
const { beginSetup, finishSetup, addSide, stopSide } = require("../../app/lib/setups/create-setup");
const { ScoreboardStore } = require("../../app/lib/scoreboard/store");
const { createOverlayChannel } = require("../../app/lib/overlay/channel");
const { EventService } = require("../../app/lib/event/event-service");
const { createBracketOps } = require("../../app/lib/event/bracket-ops");
const { createBracketFeed } = require("../../app/lib/event/bracket-feed");
const { createReplays } = require("../../app/lib/replays");
const { createStatsParts } = require("../../app/lib/set-stats");
const { createManage } = require("../../app/lib/setups/manage");
const { createWiiLink } = require("../../app/lib/console/wii-link");
const { registerRoutes } = require("../../app/lib/server/routes");
const { openSets } = require("../../app/lib/hands-off/match");
const { EventEmitter } = require("events");
const express = require("../../app/node_modules/express");
const { SetHistoryStore } = require("../../app/lib/stats/set-history");
const { PlayerDb, serialize } = require("../../app/lib/players/player-db");
const { CHAR_MAP } = require("../../app/lib/char_map");
const { createMirror } = require("../../overlays/shared/overlay-client");
const { fakeStartgg, loadCapture, rewind } = require("./fake-startgg");
const sandbox = require("./overlay-sandbox");

const tick = () => new Promise((r) => setImmediate(r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const wire = (v) => JSON.parse(JSON.stringify(v));

const CONFIG = {
  BRIDGE_PORT: 5999,
  BRACKETS: { shortLink: "100-acres", events: {
    singles: { match: ["melee", "singles"], fallbackSlug: "melee-singles-flex-bo5" },
    doubles: { match: ["melee", "doubles"], fallbackSlug: "melee-doubles" },
  } },
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), "setups-"));
let n = 0;

const idOf = (display) => Number(Object.keys(CHAR_MAP).find((k) => CHAR_MAP[k].display === display));
const raw = (port, display) => ({ playerIndex: port, characterId: idOf(display), characterColor: 0 });
const PORTS = [raw(0, "Fox"), raw(1, "Marth")];

/** The app as index.js builds it, with Main alone and the tournament started; `side(id)` adds a Wii. */
async function rig({ dataDir = path.join(root, `data-${++n}`), capture = rewind(loadCapture("hundred-acres-50"), 0.4), begun = true } = {}) {
  const main_ = path.join(dataDir, "slp-main");
  fs.mkdirSync(main_, { recursive: true });
  for (const ev of capture.tournament.events) for (const ph of ev.phases) for (const pg of ph.phaseGroups.nodes) pg.state = 2;
  const startgg = Object.assign(fakeStartgg(capture), { getSetContext: async () => ({ ok: false, error: "not captured" }) });
  const setups = new Setups({ file: path.join(dataDir, "setups.json"), log: () => {} });
  const store = new ScoreboardStore();
  setups.add(beginSetup({ id: MAIN, name: "Main", store, dataDir }));
  const net = sandbox.fakeIo();
  const read = []; // the replays read for the popup's stats
  const channel = createOverlayChannel({ io: net.io, setups });
  const players = path.join(dataDir, "players.json");
  fs.writeFileSync(players, serialize([], "\r\n"));
  const shared = {
    config: { ...CONFIG, SLP_FOLDER: main_ }, dataDir, setups, channel, startgg,
    playerDb: new PlayerDb(players, { debounceMs: 60000 }),
    lucky: null, histories: new SetHistoryStore(startgg, null, { log: () => {} }),
    statsParts: createStatsParts({ read: async (file) => { read.push(path.basename(file)); return { ok: false, error: "no file" }; }, portraits: { packs: () => [], portraitsOf: () => null, stagePicsOf: () => null }, artPacks: {} }),
    refresh: () => {}, newDetector: () => ({ isEnabled: () => false, reset() {}, scan: () => [] }),
  };
  shared.event = new EventService({ ...shared, store }, { log: () => {}, pollMs: 1e8 });
  const feed = createBracketFeed({ event: shared.event, store, setups, playerDb: shared.playerDb });
  finishSetup(setups.main, shared);
  shared.replays = createReplays(setups.main.ctx, { file: path.join(dataDir, "stream-sets.json"), uploads: { enabled: false } });
  shared.bracketOps = createBracketOps(setups.main.ctx, { file: null, log: () => {} });
  const r = await shared.event.switchEvent("singles");
  assert.ok(r.ok, r.error);
  if (begun) setups.setBegun(true);
  feed.start();
  shared.bracketOps.start();
  setups.main.start();

  const side = (id) => {
    const folder = path.join(dataDir, `slp-${id}`);
    fs.mkdirSync(folder, { recursive: true });
    return addSide({ id, name: id, folder }, shared);
  };
  /** A page on a namespace: the real copy of the state, and the events it was sent. */
  const page = (namespace) => {
    const client = { events: [], patches: [], resyncs: 0 };
    const socket = {
      handlers: {},
      on(event, fn) { this.handlers[event] = fn; },
      emit(event, payload) { this.deliver(event, payload); },
      deliver(event, payload) {
        const msg = wire(payload ?? null);
        if (event === "state:full") return client.mirror.full(msg);
        if (event === "state:patch") { client.patches.push(msg); return client.mirror.patch(msg); }
        client.events.push([event, msg]);
      },
    };
    client.mirror = createMirror({ requestResync: () => { client.resyncs++; socket.handlers["state:resync"](); } });
    client.shows = (setup) => {
      const { rev: _a, camera: _c, ...have } = client.mirror.state; // the camera is no scoreboard's
      const { rev: _b, ...want } = wire(setup.store.snapshot());
      for (const k of new Set([...Object.keys(have), ...Object.keys(want)])) assert.deepStrictEqual(have[k], want[k], `the page shows ${setup.name}: ${k}`);
    };
    net.nsps[namespace].sockets.add(socket);
    net.nsps[namespace].handlers.connection(socket);
    return client;
  };
  const open = shared.event.openSets().filter((s) => s.status === "playable" || s.status === "live").map((s) => String(s.setId));
  const done = () => { shared.event.stop(); for (const s of setups.all()) if (s.id !== MAIN) { setups.setOnAir(MAIN); setups.remove(s.id); stopSide(s); } };
  return { ...shared, net, shared, setups, store, side, page, open, done, dataDir, read };
}

/** A game from start to finish, as the Wii's own source sends it. */
function play(setup, winner, { file = `Game_${++n}.slp` } = {}) {
  setup.source.emit("game-start", PORTS, 31);
  setup.source.emit("game-end", { winnerPlayerIndex: winner, isHandwarmer: false,
    replay: { file: path.join(setup.folder ?? root, file), startMs: n, lastFrame: 9000, stageId: 31 } });
}
/** The dock's routes over the rig, and a press: `as` is { tab } or { wii }. */
async function routes(r, more = {}) {
  const app = express();
  app.use(express.json());
  const none = () => ({});
  registerRoutes(app, {
    publicDir: path.join(__dirname, "..", "..", "app", "public"), iconsDir: path.join(__dirname, "..", "..", "overlays", "assets", "icons"),
    setups: r.setups, store: r.store, event: r.event, playerDb: r.playerDb, replays: r.replays, bracketOps: r.bracketOps,
    refreshControlStatus: async () => ({}), clipperSettings: { get: none }, obs: {}, setupInfo: none, emit: r.channel.emit,
    overlaysDir: path.join(__dirname, "..", "..", "overlays"), ...more,
  });
  const server = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const press = async (url, body, { tab, wii } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method: "POST", body: JSON.stringify(body ?? {}),
      headers: { "content-type": "application/json", ...(tab ? { "X-Tab": tab } : {}), ...(wii ? { "X-Wii": wii } : {}) } });
    return { status: res.status, ...(await res.json()) };
  };
  return { press, base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/**
 * The app's own link over the rig, on, with these Wiis calling out on the network
 * (nicknames; Main's folder is slp-main): one connected to answers at once.
 */
function linked(r, nicks) {
  const heard = nicks.map((nick, i) => ({ mac: `02:00:00:00:00:0${i}`, nick, ip: `10.0.0.${i + 1}`, heard: true }));
  class Client extends EventEmitter {
    constructor({ ip }) { super(); Object.assign(this, { ip, state: "off", reason: null, nick: null, version: null, token: 1, wanted: false }); }
    open() {
      if (this.state === "connected") return;
      const w = heard.find((x) => x.ip === this.ip);
      Object.assign(this, { state: "connected", reason: null, wanted: true, nick: w.nick });
      w.heard = false;
      this.emit("handshake", { nick: w.nick, version: "1.12", at: 0 });
      this.emit("state", { state: "connected", reason: null });
    }
    close() { Object.assign(this, { state: "off", wanted: false }); }
    /** The cable's out, or another program has it. */
    drop(reason) { Object.assign(this, { state: "waiting", reason }); this.emit("state", { state: "waiting", reason }); }
  }
  const clients = new Map();
  const wiiLink = createWiiLink({
    file: path.join(r.dataDir, "consoles.json"), root: path.join(r.dataDir, "Slippi Wii"), setupOf: (nick) => wiiLink.manage?.setupOf(nick) ?? null,
    wiiNetwork: { onBeacon() {}, wiis: () => heard }, emit: r.channel.emit, log: { log() {}, warn() {}, error() {} },
    Client: class extends Client { constructor(o) { super(o); clients.set(heard.find((w) => w.ip === o.ip).nick, this); } },
  });
  r.shared.settings = { save({ SLP_FOLDER }) { r.shared.config.SLP_FOLDER = SLP_FOLDER; wiiLink.publish(); return { ok: true }; } };
  r.setups.on("changed", () => wiiLink.publish());
  wiiLink.start();
  wiiLink.setEnabled(true);
  return Object.assign(wiiLink, { clients, heard });
}

/** The real dock page over the rig, with the side setups' own part of the app running. */
async function dock(r, more = {}) {
  const manage = createManage(r.shared, { log: () => {}, wiiLink: more.wiiLink, mirrors: { isOpen: (nick) => nick === "slp-side" }, players: more.players, wiiNetwork: { wiis: () => more.heard ?? [] }, onAir: more.onAir, scenes: more.scenes });
  if (more.wiiLink) more.wiiLink.manage = manage;
  const web = await routes(r, { manage, wiiLink: more.wiiLink, onAir: more.onAir, scenes: more.scenes, players: more.players });
  manage.start(r.setups.read());
  const public_ = path.join(__dirname, "..", "..", "app", "public");
  const page = await sandbox.loadOverlay({
    htmlFile: path.join(public_, "dock", "index.html"), nsps: r.net.nsps,
    resolve: (src) => (src.startsWith("/dock/") ? path.join(public_, src.slice(1)) : resolveOverlayPath(src, { overlaysDir: path.join(__dirname, "..", "..", "overlays") })),
    fetch: (url, opts) => fetch(web.base + url, opts),
  });
  const key = (from, label) => from.querySelectorAll("button").find((b) => b.textContent.startsWith(label));
  return { ...web, manage, page, $: (s) => page.$(s), D: page.window.Dock, key, click: (from, label) => sandbox.fire(key(from, label), "click") };
}
async function until(cond, what, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await wait(5); }
  assert.fail(`timed out waiting for: ${what}`);
}

/** What everybody in the open sets plays, eight sets of it each: only `pairs` (set → two characters) are on Fox, Marth and the like. */
function plays(r, pairs) {
  const others = ["Peach", "Samus", "Yoshi", "Luigi", "Ness", "Bowser", "Pichu", "Kirby", "Roy", "Zelda", "Link", "Mewtwo"];
  let k = 0;
  for (const s of openSets(r.event.groups(), { knownOf: () => null, marked: () => false })) {
    s.players.forEach((p, i) => {
      const name = pairs[s.setId]?.[i] ?? others[k++ % others.length];
      r.playerDb.upsert(p).played = { chars: { [name]: { sets: 8, skins: { 0: 8 } } }, tags: {}, ids: [] };
    });
  }
}
/** A game starts on this Wii; settled once it has a name, or hasn't. */
async function starts(setup, ...names) {
  setup.source.emit("game-start", names.map((x, i) => raw(i, x)), 31);
  await setup.handsOff.settled();
}
function ends(setup, winner) {
  setup.source.emit("game-end", { winnerPlayerIndex: winner, isHandwarmer: false,
    replay: { file: path.join(setup.folder ?? root, `Game_${++n}.slp`), startMs: Date.now(), lastFrame: 9000, stageId: 31 } });
}
const onIt = (setup) => setup.store.scoreboard().setId;

const load = (setup, setId) => setup.ctx.event.loadSet(setId);
const score = (setup) => setup.store.scoreboard().sides.map((s) => s.score);

/** The rigs' folders, gone again. */
function cleanUp() {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a write still landing */ }
}

module.exports = { CONFIG, root, raw, PORTS, rig, play, routes, linked, dock, until, plays, starts, ends, onIt, load, score, tick, wait, wire, idOf, cleanUp };
