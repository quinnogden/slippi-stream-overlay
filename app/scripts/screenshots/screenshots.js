/**
 * screenshots.js — retake the README's images in docs/images/.
 *
 *   node scripts/screenshots/screenshots.js                 every image
 *   node scripts/screenshots/screenshots.js dock bracket    just these
 *   node scripts/screenshots/screenshots.js --out <dir>     somewhere else
 *
 * Boots the app in this process, composed as in index.js but against the
 * scrubbed hundred-acres-51 capture (tests/fixtures/startgg/) with its
 * "Player<n>" tags renamed to invented ones, a throwaway player file in the
 * OS temp folder and no persistence — app/data/ is never touched. It serves on
 * its own port, so a running app is left alone. Two scenes, each staged
 * through the app's own commands before the shots that need it:
 *
 *   set   Grand Final loaded at 1–2 with a game live, two casters, the bracket
 *         on Top 8. The side panel's player cards and head-to-head come from
 *         the real stats module, with start.gg's stats queries answered from
 *         the invented records in stand-ins.js and luckystats stood in for by its
 *         scrubbed fixture — no network, and stats-cache/ is never written.
 *   crew  A crew battle two games in, started and picked through /api/crew/*.
 *   mid   The same event wound back to mid-bracket (tests' rewind()), two
 *         sets in progress and a ready one loaded on stream — for Up Next.
 *         start.gg answers from the rewound copy from then on, so it's last.
 *
 * A shot's `before(app)` points the bracket overlay (the view, a held page)
 * through the store and the real bracket director, or gives the dock another
 * page, before it's taken.
 *
 * Then drives headless Chrome over the DevTools protocol (Node's global
 * WebSocket), in real time: a --virtual-time-budget screenshot runs ahead of
 * the page and catches the side panel mid-entrance and the bracket before its
 * fit. Each overlay is framed by frame.html (offset, clip, scale) to the same
 * size and crop as the image it replaces; hero.html composes the hero.
 *
 * The Salty Suite image switches overlays/theme.css for its one shot; the
 * file's original bytes are written back afterwards, however the run ends.
 *
 * Chrome: $CHROME, else the usual Chrome / Edge install paths.
 */

const fs   = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { QUIET, closeBrowser, removeDir } = require("../headless");

const APP  = path.resolve(__dirname, "..", "..");
const REPO = path.resolve(APP, "..");
const PORT = 5099;
const DEBUG_PORT = 9333;

const argv = process.argv.slice(2);
const outAt = argv.indexOf("--out");
const OUT = outAt >= 0 ? path.resolve(argv[outAt + 1]) : path.join(REPO, "docs", "images");
const ONLY = argv.filter((_, i) => i !== outAt && !(outAt >= 0 && i === outAt + 1));

// The capture, the player file and the stand-in stats: stand-ins.js.
const { CAPTURE, capture, EVENT, fakeStartgg, rewind, readFileSync, TMP, playersFile, statsAnswers, luckyStandIn } = require("./stand-ins");

// ── The crew battle ───────────────────────────────────────────────────────────
// Member ids run 1–5 on the left, 6–10 on the right (crew-model.js createCrew).
const CREWS = [
  ["Trailblazers", ["Thistle", "Juniper", "Mossback", "Pinecone", "Larkspur"]],
  ["Campfire Crew", ["Bramble", "Wrenfield", "Cobblestone", "Heronwood", "Fennel"]],
];

// ── The shots ─────────────────────────────────────────────────────────────────
// Sizes and crops are the images' own: change one and the README's layout moves.
/** A dock shot's script: go to a page by its name, then run `then`. */
const onPage = (name, then = "") => `[...document.querySelectorAll("#page-keys button")].find((b) => b.textContent.trim() === "${name}").click(); ${then}`;
const frame = (src, o = "") => `${fileUrl("frame.html")}?port=${PORT}&src=${encodeURIComponent(src)}${o}`;
const SHOTS = [
  { name: "hero", w: 1440, h: 810, url: `${fileUrl("hero.html")}?port=${PORT}`, wait: 9000 },
  { name: "scoreboard", w: 1190, h: 124, url: frame("/o/scoreboard?animate=false", "&x=60&y=0&w=1190&h=124") },
  { name: "players-bar", w: 1215, h: 242, url: frame("/o/scoreboard/players?animate=false", "&x=153&y=757&w=1620&h=323&s=0.75") },
  { name: "side-panel", w: 367, h: 648, url: frame("/o/side-panel?panel=completed-sets&animate=false", "&fw=611&w=611&h=1080&s=0.6"), wait: 9000 },
  { name: "side-panel-player", w: 367, h: 648, url: frame("/o/side-panel?panel=player-1&animate=false", "&fw=611&w=611&h=1080&s=0.6"), wait: 9000 },
  { name: "side-panel-h2h", w: 367, h: 648, url: frame("/o/side-panel?panel=recent-sets&animate=false", "&fw=611&w=611&h=1080&s=0.6"), wait: 9000 },
  { name: "bracket", w: 1155, h: 657, url: frame("/o/bracket?animate=false", "&x=190&y=12&w=1540&h=876&s=0.75"), wait: 8000,
    before: ({ store }) => store.setBracketView("top8") },
  // A page of the full bracket: winners rounds 1–2, wrapped two-up.
  { name: "bracket-page", w: 1152, h: 648, url: frame("/o/bracket?animate=false", "&s=0.6"), wait: 8000,
    before: ({ store, director }) => { store.setBracketView("full"); director.command({ action: "page", page: "WW1-W2x2" }); } },
  { name: "casters", w: 712, h: 86, url: frame("/o/casters?animate=false", "&x=615&y=10&w=712&h=86") },
  { name: "highlights", w: 960, h: 540, url: frame("/o/highlights?guides=1&animate=false", "&s=0.5") },
  { name: "theme-hundred-acres-panel", theme: "hundred-acres", w: 244, h: 432, url: frame("/o/side-panel?panel=logo-primary&animate=false", "&fw=611&w=611&h=1080&s=0.4"), wait: 9000 },
  { name: "theme-salty-suite-panel", theme: "salty-suite", w: 244, h: 432, url: frame("/o/side-panel?panel=logo-primary&animate=false", "&fw=611&w=611&h=1080&s=0.4"), wait: 9000 },
  // The crew battle: the side panel's card for the left crew, and the dock's live rosters.
  { name: "crew-panel", scene: "crew", w: 367, h: 648, url: frame("/o/side-panel?panel=crew-1&animate=false", "&fw=611&w=611&h=1080&s=0.6"), wait: 9000 },
  { name: "dock-crew", scene: "crew", w: 440, h: 900, url: `http://localhost:${PORT}/dock`, wait: 3000,
    before: ({ addPage }) => addPage("Crew battle"), script: onPage("Crew battle"), after: 2000 },
  // Up Next mid-event, and the dock's Bracket camera pointing at it.
  { name: "bracket-upnext", scene: "mid", w: 1152, h: 648, url: frame("/o/bracket?animate=false", "&s=0.6"), wait: 8000,
    before: ({ store }) => store.setBracketView("upnext") },
  { name: "dock-bracket", scene: "mid", w: 440, h: 1000, url: `http://localhost:${PORT}/dock`, wait: 3000,
    before: ({ store, director }) => { store.setBracketView("full"); director.command({ action: "auto" }); },
    script: onPage("Bracket", 'setTimeout(() => document.querySelector(\'[data-block="camera"]\').scrollIntoView(), 1500)'), after: 2500 },
  // Three Wiis on stream: the set on the scoreboard, and two more, one with its mirror closed.
  { name: "several-wiis", scene: "mid", w: 1152, h: 648, url: frame("/o/multi?animate=false", "&s=0.6"), wait: 5000,
    before: ({ showSeveral }) => showSeveral() },
  // The dock across a wide screen, and its pages being edited.
  { name: "dock-wide", scene: "mid", w: 1440, h: 860, url: `http://localhost:${PORT}/dock`, wait: 3000, script: onPage("Live"), after: 2000 },
  { name: "dock-edit", scene: "mid", w: 1100, h: 700, url: `http://localhost:${PORT}/dock`, wait: 3000,
    script: onPage("Live", 'document.getElementById("btn-edit").click(); document.querySelector(\'[data-edit="options:upnext"]\').click()'), after: 1500 },
  // The set over: Report is the key to press, and the ready sets are under it.
  { name: "dock", scene: "mid", w: 440, h: 1000, url: `http://localhost:${PORT}/dock`, wait: 3000,
    before: ({ store, gameEnds }) => { store.setScore(0, 2); gameEnds(); }, script: onPage("Live"), after: 2000 },
];

function fileUrl(name) {
  return "file:///" + path.join(__dirname, name).replace(/\\/g, "/");
}

// ── The app ───────────────────────────────────────────────────────────────────
const r = (p) => require(path.join(APP, p));
const config = { ...r("config"), BRIDGE_PORT: PORT, STARTGG_TOKEN: "", LUCKYSTATS_KEY: "", SLP_FOLDER: TMP, PLAYERS_FILE: playersFile };

const { createServer }         = r("lib/server/app");
const { ClipperSettings }      = r("lib/clipper-settings");
const { ComboDetector }        = r("lib/combo-detector");
const { ObsClient }            = r("lib/obs-client");
const { ScoreboardStore }      = r("lib/scoreboard/store");
const { PortMap }              = r("lib/ports/port-map");
const { PlayerDb }             = r("lib/players/player-db");
const { SavedCrews }           = r("lib/crew/saved-crews");
const { DockLayout }           = r("lib/dock-layout");
const { createSetStats }       = r("lib/set-stats");
const { HELPERS }              = r("public/dock/blocks");
const { EventService }         = r("lib/event/event-service");
const { createBracketFeed }    = r("lib/event/bracket-feed");
const { createBracketDirector } = r("lib/event/bracket-director");
const { createOverlayChannel } = r("lib/overlay/channel");
const { createState }          = r("lib/state");
const { createModes }          = r("lib/modes");
const { createClipRecorder }   = r("lib/clip-recorder");
const { activeThemePack, themePacks, setThemePack } = r("lib/server/api/setup");
const { createControlStatus }  = r("lib/server/control-status");
const { createReportSet }      = r("lib/server/report-set");
const { createStartSet }       = r("lib/server/start-set");
const { registerRoutes }       = r("lib/server/routes");
const { registerOverlays }     = r("lib/server/overlays");
const { createPlayerStats }    = r("lib/stats");
const { createMulti }          = r("lib/setups/multi");


function bootApp() {
  const { app, io, start } = createServer(config);
  start();
  // No OBS here, and nothing on this PC's own settings: the dock would say it can't reach it.
  const clipperSettings = new ClipperSettings(config);
  const own = clipperSettings.get();
  clipperSettings.get = () => ({ ...own, enabled: false, obsMonitor: false });
  const store = new ScoreboardStore({ setText: config.SET_TEXT });
  const channel = createOverlayChannel({ io, store });
  const startgg = fakeStartgg(CAPTURE);
  startgg.getSetState = async () => ({ ok: true, state: 2 }); // on stream, so in progress
  const ctx = {
    config, io: channel, state: createState(), store, portMap: new PortMap(),
    playerDb: new PlayerDb(playersFile), startgg,
    clipperSettings, comboDetector: new ComboDetector(() => clipperSettings.get()),
    obs: new ObsClient(() => clipperSettings.get()),
  };
  ctx.event = new EventService(ctx);
  startgg.backgroundQuery = statsAnswers(() => ctx.event.rawSets());
  const bracketFeed = createBracketFeed({ event: ctx.event, store, playerDb: ctx.playerDb });
  const director = createBracketDirector({ store });
  const modes = createModes(ctx);
  const controlStatus = createControlStatus(ctx, modes.portInfo);
  const clipRecorder = createClipRecorder(ctx, controlStatus.refresh);
  const playerStats = createPlayerStats(ctx, { cacheDir: null, lucky: luckyStandIn(), log() {} });
  const setStats = createSetStats(ctx, { playerStats });
  const reportSet = createReportSet(ctx, controlStatus.refresh);
  const { startCurrentSet } = createStartSet(ctx, controlStatus.refresh);
  // A Slippi folder that's "there", so the dock's Slippi light is on.
  ctx.state.source = { getStatus: () => ({ connected: true, folder: config.SLP_FOLDER }) };

  const dockLayout = new DockLayout(path.join(TMP, "dock-layout.json"));
  /** One of the dock's ready-made pages, saved into its layout. */
  const addPage = (name) => {
    const { rev, keys, pages } = dockLayout.snapshot()["hundred-acres"];
    const { blocks } = HELPERS.find((p) => p.name === name);
    const saved = dockLayout.save({ series: "hundred-acres", rev, keys, pages: [...pages, { id: "added", name, follow: null, blocks }] });
    if (!saved.ok) throw new Error(saved.error);
    channel.emit("dock_layout", { layouts: dockLayout.snapshot() });
  };

  const overlaysDir = path.join(REPO, "overlays");
  registerOverlays(app, { overlaysDir });
  registerRoutes(app, {
    publicDir: path.join(APP, "public"), iconsDir: path.join(overlaysDir, "assets", "icons"),
    store, event: ctx.event, bracketDirector: director, playerDb: ctx.playerDb, clipperSettings, obs: ctx.obs,
    savedCrews: new SavedCrews(path.join(TMP, "crews.json")), dockLayout,
    setStats, portraits: setStats.portraits, artPacks: setStats.artPacks,
    refreshControlStatus: controlStatus.refresh, clipperSnapshot: controlStatus.clipperSnapshot,
    reportCurrentSet: reportSet.reportCurrentSet, startCurrentSet,
    swapPorts: modes.swapPorts, switchSides: () => store.switchSides(), reresolvePorts: modes.reresolvePorts,
    gameLive: () => !!ctx.state.currentGameState, saveClip: clipRecorder.saveNow,
    playerStatsSnapshot: playerStats.snapshot, overlaysDir, emit: channel.emit,
    setupInfo: () => ({
      base: `http://localhost:${PORT}`, lan: [], hotkeys: { mode: "global", bindings: [], errors: [] },
      players: { file: playersFile, count: ctx.playerDb.size },
      slippiFolder: config.SLP_FOLDER, startgg: { token: true, shortLink: "hundred-acres" },
      theme: activeThemePack(overlaysDir), themes: themePacks(overlaysDir),
    }),
  });
  setInterval(controlStatus.refresh, 2000).unref();

  const gameStarts = () => {
    ctx.state.currentGameState = { players: [], isDoubles: false };
    channel.emit("slippi_game_start", ctx.state.currentGameState);
  };
  const gameEnds = () => {
    ctx.state.currentGameState = null;
    channel.emit("slippi_game_end", { winner: null });
  };
  const post = async (route, body) => {
    const res = await (await fetch(`http://localhost:${PORT}${route}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).json();
    if (!res.ok) throw new Error(`${route}: ${res.error}`);
  };

  const SCENES = {
    async set() {
      const set = await ctx.event.loadSet("100009");   // Grand Final, set AC
      if (!set.ok) throw new Error(`loading the Grand Final: ${set.error}`);
      store.setScore(0, 1);
      store.setScore(1, 2);
      store.setCharacter(0, 0, { codename: "fox", name: "Fox", skin: 0 });
      store.setCharacter(1, 0, { codename: "marth", name: "Marth", skin: 0 });
      gameStarts();
      // The cards are drawn from the first answer, so wait for both parts.
      await until(() => {
        const s = playerStats.snapshot();
        return s.h2h?.state === "done" && s.lucky?.state === "done";
      }, "the side panel's stats");
    },
    async crew() {
      ctx.state.currentGameState = null;               // between games: a pick shows the member's main
      await post("/api/crew/start", { stocksEach: 4, teams: CREWS.map(([name, tags]) => ({ name, members: tags.map((tag) => ({ tag })) })) });
      // Thistle loses to Bramble, who keeps 2; Juniper then takes Bramble out on 3; Wrenfield is in.
      await post("/api/crew/pick", { side: 0, id: 1 });
      await post("/api/crew/pick", { side: 1, id: 6 });
      store.crewApplyGame({ winnerSide: 1, winnerStocks: 2 });
      await post("/api/crew/pick", { side: 0, id: 2 });
      store.crewApplyGame({ winnerSide: 0, winnerStocks: 3 });
      await post("/api/crew/pick", { side: 1, id: 7 });
      gameStarts();
    },
    async mid() {
      const { getEvent, getPhaseGroupSets, getSet } = fakeStartgg(rewind(JSON.parse(capture), 0.6, { live: 2 }));
      Object.assign(startgg, { getEvent, getPhaseGroupSets, getSet });
      const ev = await ctx.event.loadEvent(EVENT, { kind: "singles" });
      if (!ev.ok) throw new Error(`reloading the event: ${ev.error}`);
      const next = ctx.event.openSets().find((row) => row.status === "playable");
      const set = await ctx.event.loadSet(next.setId);
      if (!set.ok) throw new Error(`loading ${next.setId}: ${set.error}`);
      store.setScore(0, 1);
      gameStarts();
    },
  };
  /** Two more Wiis beside the one on the scoreboard, each on a ready set of its own. */
  const showSeveral = async () => {
    const wiis = [{ id: "main", store }];
    const ready = ctx.event.openSets().filter((row) => row.status === "playable" && row.setId !== store.scoreboard().setId);
    const played = [["falco", "Falco", "sheik", "Sheik", 1, 0], ["peach", "Peach", "captain_falcon", "Captain Falcon", 2, 1]];
    for (const [i, [a, an, b, bn, left, right]] of played.entries()) {
      const its = new ScoreboardStore({ setText: config.SET_TEXT });
      const set = await ctx.event.deskFor(its).loadSet(ready[i].setId);
      if (!set.ok) throw new Error(`loading ${ready[i].setId}: ${set.error}`);
      its.setScore(0, left);
      its.setScore(1, right);
      its.setCharacter(0, 0, { codename: a, name: an, skin: 0 });
      its.setCharacter(1, 0, { codename: b, name: bn, skin: 0 });
      wiis.push({ id: i ? "side2" : "side", store: its });
    }
    const setups = { beside: wiis.slice(1), onStream: wiis, get: (id) => wiis.find((w) => w.id === id), on() {}, onEach() {} };
    createMulti({ setups, shut: (w) => w.id === "side2", emit: channel.emit }).soon();
  };
  let scene = null;
  const useScene = async (name) => {
    if (scene === name) return;
    await SCENES[name]();
    await controlStatus.refresh();
    scene = name;
  };

  return (async () => {
    const ev = await ctx.event.loadEvent(EVENT, { kind: "singles" });
    if (!ev.ok) throw new Error(`loading the event: ${ev.error}`);
    bracketFeed.start();
    director.start();
    playerStats.start();
    setStats.start();
    store.setCasters([{ tag: "Mossback", pronoun: "she/her" }, { tag: "Kestrel", pronoun: "he/him" }]);
    store.setBracketView("top8");
    return { overlaysDir, useScene, store, director, addPage, gameEnds, showSeveral };
  })();
}

async function until(fn, what) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ── Chrome ────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("no Chrome found — set CHROME to its path");
  return found;
}

async function devtools() {
  const chrome = spawn(findChrome(), [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", ...QUIET,
    `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${path.join(TMP, "chrome")}`, "about:blank",
  ], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 40 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json(); } catch { await sleep(250); }
  }
  if (!targets) { chrome.kill(); throw new Error("Chrome's DevTools port never answered"); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((res) => ws.addEventListener("open", res, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id;
    pending.set(n, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  await send("Page.enable");
  return { send, close: () => { ws.close(); return closeBrowser(chrome, path.join(TMP, "chrome"), DEBUG_PORT); } };
}

// ── Run ───────────────────────────────────────────────────────────────────────
(async () => {
  const unknown = ONLY.filter((n) => !SHOTS.some((s) => s.name === n));
  if (unknown.length) throw new Error(`no image named ${unknown.join(", ")} — have: ${SHOTS.map((s) => s.name).join(", ")}`);

  const app = await bootApp();
  const { overlaysDir, useScene } = app;
  const themeFile = path.join(overlaysDir, "theme.css");
  const themeBytes = readFileSync(themeFile);
  const onAir = activeThemePack(overlaysDir);
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = await devtools();
  try {
    for (const s of SHOTS) {
      if (ONLY.length && !ONLY.includes(s.name)) continue;
      await useScene(s.scene ?? "set");
      if (s.before) { await s.before(app); await sleep(100); }
      const pack = s.theme ?? onAir;
      if (activeThemePack(overlaysDir) !== pack) {
        const res = setThemePack(overlaysDir, pack);
        if (!res.ok) throw new Error(res.error);
      }
      await chrome.send("Emulation.setDeviceMetricsOverride", { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: false });
      await chrome.send("Page.navigate", { url: s.url });
      await sleep(s.wait ?? 6000);
      if (s.script) {
        await chrome.send("Runtime.evaluate", { expression: s.script });
        await sleep(s.after ?? 1500);
      }
      const { data } = await chrome.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: s.w, height: s.h, scale: 1 } });
      fs.writeFileSync(path.join(OUT, `${s.name}.png`), Buffer.from(data, "base64"));
      console.log(`[screenshots] ${s.name}.png`);
    }
  } finally {
    fs.writeFileSync(themeFile, themeBytes);
    await chrome.close();
  }
  console.log(`[screenshots] Done → ${OUT}`);
})()
  .catch((err) => { console.error(`[screenshots] ${err.message}`); process.exitCode = 1; })
  .finally(async () => {
    await removeDir(TMP);
    setTimeout(() => process.exit(), 500);
  });
