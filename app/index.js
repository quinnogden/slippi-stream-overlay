/**
 * app — the Melee stream app
 *
 * Watches the folder Slippi writes live .slp files into, and runs the event from
 * start.gg (lib/event/). Game events go to:
 *   1. the scoreboard — records each game (the score is the game list)
 *   2. Socket.io     — pushes character/game data to OBS browser sources
 *   3. OBS websocket — saves a replay-buffer clip when a combo lands
 *
 * This file is the composition root: it builds the services, hands them to the
 * feature modules in lib/, and wires the game source's events to the result.
 * The behaviour itself lives in those modules.
 *
 * Config: edit config.js before running.
 * Start:  node index.js
 */

const fs   = require("fs");
const path = require("path");

require("./lib/log-file").keepLog(path.join(__dirname, "data", "logs"));

// A bug nobody caught ends the app: what it left half done can't be trusted.
// start.bat starts it again (the scoreboard is saved, the overlays reconnect),
// unless it went down while starting, when it would only do the same again.
// Code 1 is a stop start.bat leaves alone: a second copy taking the port ends
// the first with it, and two windows would take it from each other for ever.
const RESTART = 70;
const STARTING_S = 10;
process.on("uncaughtException", (err) => {
  console.error(`[bridge] Crashed: ${err?.stack ?? err}`);
  process.exit(process.uptime() < STARTING_S ? 1 : RESTART);
});

const config                 = require("./config");
const StartggClient          = require("./lib/startgg-client");
const { createFolderSource } = require("./lib/game-source");
const { ClipperSettings }    = require("./lib/clipper-settings");
const { ComboDetector }      = require("./lib/combo-detector");
const { ObsClient }          = require("./lib/obs-client");
const { ScoreboardStore }    = require("./lib/scoreboard/store");
const { createPersist }      = require("./lib/scoreboard/persist");
const { PortMap }            = require("./lib/ports/port-map");
const { PlayerDb }           = require("./lib/players/player-db");
const { EventService }       = require("./lib/event/event-service");
const { createBracketFeed }  = require("./lib/event/bracket-feed");
const { createBracketDirector } = require("./lib/event/bracket-director");
const { createOverlayChannel } = require("./lib/overlay/channel");

const { createState }        = require("./lib/state");
const { createModes }        = require("./lib/modes");
const { createClipRecorder } = require("./lib/clip-recorder");
const { createSeries }       = require("./lib/series");
const { createGameplayCams } = require("./lib/bair/gameplay-cams");
const { createPlayerTvCams } = require("./lib/bair/player-tv-cams");
const { createCastersCam }   = require("./lib/bair/casters-cam");
const { createChannels }     = require("./lib/bair/channels");
const { createGameSwitch }   = require("./lib/bair/game-switch");
const { createAutoChannel }  = require("./lib/bair/auto-channel");
const { createSoon }         = require("./lib/bair/soon");
const { createClipLibrary }  = require("./lib/clips/library");
const { createClipTv }       = require("./lib/clips/clip-tv");
const { createObsScene }     = require("./lib/obs-scene");
const { createObsClose }     = require("./lib/obs-close");
const { createPictureWatch } = require("./lib/picture-watch");
const { createOverlayRescue } = require("./lib/overlay-rescue");
const { readSaved }          = require("./scripts/obs-saved");
const { installHotkeys }     = require("./lib/hotkey");
const { CHANNELS }           = require("./lib/bair/scenes");
const { lanDockUrls }        = require("./lib/lan-urls");
const { createWiiNetwork }   = require("./lib/console/wii-network");
const { createWiiLink }      = require("./lib/console/wii-link");
const netProbe               = require("./lib/console/net-probe");
const { launcherConsoles }   = require("./lib/slippi-launcher");
const { createMainsLearning } = require("./lib/players/mains-learning");
const { createFillMains }    = require("./lib/players/fill-mains");
const { createHandsOff }     = require("./lib/hands-off");
const { SavedCrews }          = require("./lib/crew/saved-crews");
const { DockLayout }          = require("./lib/dock-layout");
const { OVERLAYS, activeThemePack, themePacks } = require("./lib/server/api/setup");
const { createServer }        = require("./lib/server/app");
const { createControlStatus } = require("./lib/server/control-status");
const { createReportSet }     = require("./lib/server/report-set");
const { createAutoReport }    = require("./lib/server/auto-report");
const { createStartSet, forgetStartState } = require("./lib/server/start-set");
const { createBracketOps }    = require("./lib/event/bracket-ops");
const { registerRoutes }      = require("./lib/server/routes");
const { registerOverlays }    = require("./lib/server/overlays");
const { createPlayerStats }   = require("./lib/stats");
const { createReplays }       = require("./lib/replays");
const { createSetStats }      = require("./lib/set-stats");
const { LuckyStatsClient, IMAGE_DIR: luckyImageDir } = require("./lib/stats/luckystats");
const { Settings }            = require("./lib/settings");
const { LuckyStatsAccount }   = require("./lib/luckystats-account");

// ── Server ────────────────────────────────────────────────────────────────────
const { app, io, start: startListening } = createServer(config);
startListening();

// ── Services ──────────────────────────────────────────────────────────────────
// Clipper settings are read through a getter everywhere so the dock can
// retune thresholds mid-set without restarting anything.
const clipperSettings = new ClipperSettings(config);

// The scoreboard has to survive a restart mid-set.
const store   = new ScoreboardStore({ setText: config.SET_TEXT });
const persist = createPersist(store, path.join(__dirname, "data", "live-state.json"));
if (persist.restore()) console.log("[bridge] Restored the scoreboard from data/live-state.json");
persist.start();

// The player DB: TSH's local_players.json format, in data/ unless configured.
const playersFile = config.PLAYERS_FILE ?? path.join(__dirname, "data", "local_players.json");
const playersMissing = !fs.existsSync(playersFile);

// The overlays' and dock's live feed. The feature modules emit through it (as
// ctx.io), and it relays each event to /overlay and /dock under its own names.
const channel = createOverlayChannel({ io, store });

/**
 * Everything the feature modules need, in one object. Each lib/ module takes
 * this and returns its own functions — see lib/state.js for who writes what.
 */
// Hundred Acres or Bair Necessities: the dock's Series and theme. With
// Hundred Acres on, nothing of Bair's runs (lib/series.js).
const series = createSeries({ file: path.join(__dirname, "data", "series.json") });

const ctx = {
  config,
  series,
  io:              channel,
  state:           createState(),
  store,
  portMap:         new PortMap(),
  playerDb:        new PlayerDb(playersFile),
  startgg:         new StartggClient(config),
  clipperSettings,
  comboDetector:   new ComboDetector(() => clipperSettings.get()),
  // The port: OBS's browser sources showing this app's overlays are checked.
  obs:             new ObsClient(() => clipperSettings.get(), { port: config.BRIDGE_PORT }),
  // The keys and folders saved in the dock's Settings (data/settings.json), already
  // applied to config by config.js; changes are applied live below.
  settings:        new Settings(path.join(__dirname, "data", "settings.json"), config),
};
// The loaded start.gg event: picker, set loads, brackets. Needs the store and
// the player DB, and the stats pre-fetch from its playable sets.
ctx.event = new EventService(ctx);
// …and the bracket overlay's slice of it, published into the store.
const bracketFeed = createBracketFeed({ event: ctx.event, store, playerDb: ctx.playerDb });
// …and what the overlay shows of it: the page tour, a held page, the Board camera.
const bracketDirector = createBracketDirector({ store });
// What each player played, into the player DB once their set is over.
const mainsLearning = createMainsLearning({ store, playerDb: ctx.playerDb });

// ── Features ──────────────────────────────────────────────────────────────────
// Ordered so each only depends on what is already built.
// modes comes first: it subscribes to the store's set-loaded / sides-switched,
// and control-status shows its port map.
// Hands-off sets see each game through modes before it's put on the scoreboard, and after.
ctx.handsOff        = createHandsOff(ctx);
const modes         = createModes(ctx);
// The Bair channel change (the pull back to the wall and the push into the next set).
const bairChannels  = createChannels({ obs: ctx.obs, io: ctx.io, config, series });
// The scene on OBS's program: the Stream Deck's pages (streamdeck/, docs/STREAM-DECK.md) and OBS's health.
const obsScene      = createObsScene({ obs: ctx.obs, io: ctx.io, breakScene: () => ctx.clipperSettings.get().breakScene });
// The dock's Close OBS: the clip buffer stopped first, or Source Record can freeze OBS on its way out.
const obsClose      = createObsClose({ obs: ctx.obs, url: () => clipperSettings.get().obsUrl });
// The input names the OBS scripts were given for this scene collection.
const obsInputs = (collection) => {
  const names = {};
  for (const file of ["clip-feed-obs.json", "bair-obs.json"]) {
    try { Object.assign(names, readSaved(path.join(__dirname, "data", file), collection)); } catch { /* unreadable: the scripts say so */ }
  }
  return names;
};
// Whether the game capture and the cameras still have a picture.
const pictures      = createPictureWatch({
  obs: ctx.obs,
  enabled: () => clipperSettings.get().obsMonitor === true,
  program: () => obsScene.snapshot().program,
  inputs: (collection) => {
    const names = obsInputs(collection);
    const out = new Map(Object.entries(names)
      .filter(([k, v]) => k.startsWith("cam") && typeof v === "string" && v)
      .map(([, name]) => [name, { name, role: "camera" }]));
    if (typeof names.game === "string" && names.game) out.set(names.game, { name: names.game, role: "game" });
    return [...out.values()];
  },
});
// The live games: the Slippi folder, or the on-air Wii's own folder once the
// app's Wii link is on (the dock's Wiis; off until it's turned on).
ctx.state.source = createFolderSource(config, ctx.comboDetector);
// Bair's game: the Slippi mirror during a game, the capture card between games, picture and sound.
const gameSwitch    = createGameSwitch({
  obs: ctx.obs, source: ctx.state.source, series,
  inputs: (collection) => { const n = obsInputs(collection); return { mirror: n.game, card: n.gameCard, cardAudio: n.cardAudio }; },
});
// …and the Channel's Auto switch: Player TV to Gameplay when a game starts, and back when it's over.
const autoChannel   = createAutoChannel({
  channels: bairChannels, gameSwitch, io: ctx.io, series, file: path.join(__dirname, "data", "bair-auto.json"),
});
const controlStatus = createControlStatus(ctx, modes.portInfo, { bairChannels, obsScene, pictures, gameSwitch });
// Presses Refresh for an overlay in OBS that didn't load.
const overlayRescue = createOverlayRescue({ obs: ctx.obs });
// Every clip saved from the clip feed (Source Record's buffer in OBS), with the scoreboard at the save.
const clipLibrary   = createClipLibrary({ store, file: path.join(__dirname, "data", "clips.json") });
const clipRecorder  = createClipRecorder(ctx, controlStatus.refresh, clipLibrary);
// Which layout's cameras OBS's "Bair Gameplay" draws (singles or doubles), when that scene exists.
const gameplayCams  = createGameplayCams(ctx);
// Which cameras OBS's "Bair Player TV" shows: both, or one player's on the whole glass.
const playerTvCams  = createPlayerTvCams(ctx);
// Whether TOSHIBAIR, the commentary TV, shows the casters' camera or the room's.
const castersCam    = createCastersCam(ctx);
// SHINEY, the Starting Soon TV: its glass, its screen's items, lower-third lines, credits and break video.
const bairSlidesDir = path.join(__dirname, "data", "bair-slides");
const bairSoon      = createSoon({
  obs: ctx.obs, io: ctx.io, config, series, slidesDir: bairSlidesDir,
  file: path.join(__dirname, "data", "bair-soon.json"),
  seed: ["logo.png", "sponsor.png"].map((f) => path.resolve(__dirname, "..", "overlays", "bair", f)),
});
// A series switch: the dock shows or hides Bair's rows, and switching to Bair
// tells OBS the cameras the set needs at once.
const syncBair = () => {
  if (series.isBair()) { gameplayCams.sync(); playerTvCams.sync(); castersCam.sync(); bairSoon.sync(); gameSwitch.sync().catch(() => {}); bairChannels.refresh().catch(() => {}); }
};
const sayBairState = () => {
  ctx.io.emit("series_changed", { series: series.get() });
  bairChannels.publish();
  syncBair();
  clipTv.sync();
};
series.onChange(sayBairState);
// One LuckyStats reader for the side panel's ratings and the Player list's Fill in characters.
const lucky         = new LuckyStatsClient({ apiKey: config.LUCKYSTATS_KEY });
const playerStats   = createPlayerStats(ctx, { lucky });
const fillMains     = createFillMains({ playerDb: ctx.playerDb, event: ctx.event, store, startgg: ctx.startgg, lucky, emit: channel.emit });
// Each stream set's replays + context.json: archived, and uploaded to LuckyStats.
const replays       = createReplays(ctx);
// The stats popup: each game's replay read into the set's stats, and when it's up.
const setStats      = createSetStats(ctx, { playerStats });
// The clips on air, one by one: ZAINITH (Bair) or the break scene (Hundred Acres), banked until they're shown.
const clipTv        = createClipTv({
  obs: ctx.obs, io: ctx.io, library: clipLibrary, channels: bairChannels, series,
  breakScene: () => ctx.clipperSettings.get().breakScene,
  file: path.join(__dirname, "data", "clip-tv.json"),
  portraitsOf: (c) => { try { return setStats.portraits.portraitsOf(c); } catch { return null; } },
});
// The dock's Wii network: the Wii's address for today's setup, and the Wiis heard.
const wiiNetwork    = createWiiNetwork({
  file: path.join(__dirname, "data", "wii-network.json"),
  emit: channel.emit, probe: netProbe, launcherConsoles,
});
const wiiLink       = createWiiLink({
  file: path.join(__dirname, "data", "consoles.json"),
  root: config.WII_FOLDER, source: ctx.state.source, wiiNetwork, launcherConsoles, emit: channel.emit,
});
const reportSet     = createReportSet(ctx, controlStatus.refresh);
const startSet      = createStartSet(ctx, controlStatus.refresh);
// Run the bracket's presses (call, start, stream, report, reset) on any set,
// and the stream mark on each set loaded.
const bracketOps    = createBracketOps(ctx, {
  file: path.join(__dirname, "data", "bracket-ops.json"),
  refreshControlStatus: controlStatus.refresh,
  forgetStartState,
});

// A reported set changes the bracket (the picker, the next sets' entrants) and
// the side panel's stats (both players' runs, their head-to-head, the event's
// finished sets), so both reload after it. The bracket shows it at once and
// re-reads as start.gg catches up (event-service afterAction). And the set is
// over, so what its players played is learned, and its replays are bundled
// and queued for LuckyStats.
// Each follow-up runs on its own: the report is already on start.gg, and one
// that threw would read as a failed report, so the operator would send it again.
// `own`: a set hands-off sets report from their waiting list, in a store of its own.
async function reportCurrentSet(own = store) {
  const result = await reportSet.reportCurrentSet(own);
  if (!result.ok) return result;
  const after = {
    "learning mains": () => mainsLearning.commit(own.scoreboard(), "reported"),
    "bundling the replays": () => replays.onSetReported(own.scoreboard()),
    "reloading the stats": () => playerStats.onSetReported(),
    "showing it in the bracket": () => ctx.event.afterAction(result.setId, { state: 3, winnerId: result.winnerId, scores: result.scores }, result.sets),
    "telling the dock": () => own === store && channel.emit("set_reported", { setId: result.setId }),
    "remembering how to take it back": () => ctx.handsOff.onReported(own.scoreboard()),
  };
  for (const [what, run] of Object.entries(after)) {
    try { run(); } catch (err) { console.error(`[bridge] Set reported, but ${what} failed: ${err?.stack ?? err}`); }
  }
  return result;
}

// Auto-report (the dock's switch of that name): a set's first Slippi game starts
// it on start.gg, and the game that wins it reports it after a countdown in
// the dock; the Scoreboard's Report goes through it too, so a press by hand calls
// the countdown off.
const autoReport = createAutoReport({ store, startgg: ctx.startgg, reportCurrentSet, startCurrentSet, emit: channel.emit, handsOff: ctx.handsOff });

async function startCurrentSet() {
  const result = await startSet.startCurrentSet();
  if (result.ok) ctx.event.afterAction(result.setId, { state: 2, startedAt: Math.floor(Date.now() / 1000) });
  return result;
}
// Ctrl+Shift+S and the dock's ⇄: the ports are the wrong way round.
function swapPorts() {
  const result = modes.swapPorts();
  controlStatus.refresh();
  return result;
}

// The global hotkeys (config.HOTKEYS). They land blind — the operator is
// looking at OBS or the game — so each one says what it did in the console.
const scoreLine = () => store.scoreboard().sides.map((s) => s.score).join("–");
// In a crew battle ± is a stock for the side's active player (store.bump), so
// the line names them — read before the bump, since their last stock takes
// them off the active slot.
function hotkeyScore(side, delta) {
  const id = store.scoreboard().crew?.active[side] ?? null;
  store.bump(side, delta);
  const what = `[hotkey] ${side === 0 ? "Left" : "Right"} ${delta > 0 ? "+1" : "−1"}`;
  const crew = store.scoreboard().crew;
  const m = crew?.teams[side].members.find((x) => x.id === id);
  if (!crew) console.log(`${what} → ${scoreLine()}`);
  else if (!m) console.log(`${what} — nobody sent in for ${crew.teams[side].name}; nothing changed`);
  else console.log(`${what} → ${m.tag} on ${m.stocks}${m.stocks ? "" : " (out)"} · stocks ${scoreLine()}`);
  controlStatus.refresh();
}
const hotkeys = installHotkeys(config.HOTKEYS, {
  swapPorts: () => {
    const r = swapPorts();
    console.log(`[hotkey] Swap ports${r.ok ? "" : ` — ${r.error}`}`);
  },
  switchSides: () => {
    store.switchSides();
    console.log(`[hotkey] Switch sides → ${scoreLine()}`);
    controlStatus.refresh();
  },
  leftPlus:   () => hotkeyScore(0, 1),
  rightPlus:  () => hotkeyScore(1, 1),
  leftMinus:  () => hotkeyScore(0, -1),
  rightMinus: () => hotkeyScore(1, -1),
  clearScore: () => {
    if (store.isCrew()) return console.log("[hotkey] Clear score — does nothing in a crew battle");
    store.clearScore();
    console.log(`[hotkey] Clear score → ${scoreLine()}`);
    controlStatus.refresh();
  },
  toggleStats: () => {
    const r = setStats.command({ action: "toggle" });
    const d = store.setStats();
    if (!r.ok) return console.log(`[hotkey] Stats popup — ${r.error}`);
    console.log(`[hotkey] Stats popup ${store.statsShot().shown ? `up (${d.counted} of ${d.total} games)` : "down"}`);
  },
  saveClip: () => {
    console.log("[hotkey] Save clip");
    clipRecorder.saveNow().catch((e) => console.warn(`[hotkey] Save clip — ${e.message}`));
  },
  ...Object.fromEntries([["clipBack", -1], ["clipNext", 1]].map(([action, by]) => [action, () => {
    clipTv.step(by).then((r) => console.log(`[hotkey] Clips: ${by > 0 ? "next" : "back"}${r.ok ? ` → ${r.index} of ${r.count}${r.playing === "bank" ? " in the queue" : " (the last 20)"}` : ` — ${r.error}`}`))
      .catch((e) => console.warn(`[hotkey] Clips — ${e.message}`));
  }])),
  ...Object.fromEntries([["clipSlower", "slower"], ["clipFaster", "faster"], ["clipNormal", "normal"]].map(([action, how]) => [action, () => {
    clipTv.setSpeed(how).then((r) => console.log(`[hotkey] Clips: ${how}${r.ok ? ` → ${r.speed}%` : ` — ${r.error}`}`))
      .catch((e) => console.warn(`[hotkey] Clips — ${e.message}`));
  }])),
  ...Object.fromEntries(CHANNELS.map((c) => [c.action, () => {
    const r = bairChannels.change(c.id);
    const how = !r.ok ? ` — ${r.error}` : r.already ? " (already on air)" : r.retargeted ? " (changed where the camera goes)" : r.queued ? " (once the camera is there)" : "";
    console.log(`[hotkey] Bair channel ${c.ch}: ${c.label}${how}`);
  }])),
  ...Object.fromEntries([["bairTvBoth", "both"], ["bairTvLeft", "left"], ["bairTvRight", "right"]].map(([action, view]) => [action, () => {
    const r = playerTvCams.setView(view);
    console.log(`[hotkey] Bair player TV: ${view === "both" ? "both cameras" : `the ${view} camera`}${!r.ok ? ` — ${r.error}` : r.already ? " (already)" : ""}`);
  }])),
  // The room camera on the TV on air (or the one the camera is heading for), and off it again.
  bairRoom: () => {
    const s = bairChannels.snapshot();
    const id = s.moving ? s.target : s.onAir;
    const tv = { playerTv: playerTvCams, casters: castersCam, soon: bairSoon }[id];
    if (!tv) return console.log(`[hotkey] Bair room — ${id ? `${CHANNELS.find((c) => c.id === id)?.label ?? id} has no room camera` : "no Bair channel on air"}`);
    const r = tv.toggleRoom();
    const up = id === "playerTv" ? r.view === "room" : id === "casters" ? r.room : r.glass === "room";
    console.log(`[hotkey] Bair room ${!r.ok ? `— ${r.error}` : up ? "on" : "off"} (${CHANNELS.find((c) => c.id === id).label})`);
  },
});
for (const err of hotkeys.errors) console.warn(`[hotkey] ${err} — left unbound`);

const overlaysDir = path.resolve(__dirname, "..", "overlays");
registerOverlays(app, { overlaysDir, luckyImageDir, bairSlidesDir });

// The LuckyStats login (the dock's Accounts and folders): its key uploads stream
// sets, and without a start.gg token it lists the operator's tournaments.
const luckyAccount = new LuckyStatsAccount({
  settings: ctx.settings,
  busy: () => (replays.uploadBusy() ? "A set is still uploading with the current key — wait for it (or cancel it in LuckyStats uploads) first" : null),
  onChange: () => channel.emit("settings_state", settingsView()),
});
ctx.startgg.setRelay((operation, variables) => luckyAccount.startgg(operation, variables));
if (luckyAccount.key) luckyAccount.checkStartgg();

const dockLayout = new DockLayout(path.join(__dirname, "data", "dock-layout.json"));

registerRoutes(app, {
  publicDir: path.join(__dirname, "public"),
  iconsDir: path.join(overlaysDir, "assets", "icons"),
  store,
  event: ctx.event,
  startgg: ctx.startgg,
  bracketDirector,
  playerDb: ctx.playerDb,
  handsOff: ctx.handsOff,
  fillMains,
  // The dock's saved crews (its Crew battle), beside the scoreboard's save.
  savedCrews: new SavedCrews(path.join(__dirname, "data", "crews.json")),
  dockLayout,
  clipperSettings,
  obs: ctx.obs,
  obsClose,
  bairChannels,
  autoChannel,
  playerTvCams,
  castersCam,
  bairSoon,
  syncBair,
  refreshControlStatus: controlStatus.refresh,
  clipperSnapshot: controlStatus.clipperSnapshot,
  reportCurrentSet: autoReport.byHand,
  autoReport,
  startCurrentSet,
  bracketOps,
  replays,
  setStats,
  swapPorts,
  switchSides: () => store.switchSides(),
  reresolvePorts: modes.reresolvePorts,
  settleEarlier: modes.settleEarlier,
  gameLive: () => !!ctx.state.currentGameState,
  saveClip: clipRecorder.saveNow,
  clipTv,
  obsScene,
  playerStatsSnapshot: playerStats.snapshot,
  overlaysDir,
  emit: channel.emit,
  series,
  wiiNetwork,
  wiiLink,
  settings: ctx.settings,
  settingsView,
  luckyAccount,
  setupInfo: () => ({
    base: `http://localhost:${config.BRIDGE_PORT}`,
    lan: lanDockUrls(config),
    hotkeys,
    players: { file: playersFile, count: ctx.playerDb.size },
    slippiFolder: config.SLP_FOLDER,
    startgg: { token: ctx.startgg.enabled, shortLink: ctx.event.shortLink ?? null },
    theme: activeThemePack(overlaysDir),
    themes: themePacks(overlaysDir),
    series: series.get(),
  }),
});

// ── Settings saved from the dock, applied without a restart ──────────────────
// The SLP folder and the archive folder are read from config where they're
// used (game-source.js, lib/replays/); the rest is handed to its one owner.
function settingsView() {
  const s = ctx.settings.snapshot();
  return { ...s, uploadBusy: replays.uploadBusy(), uploadsVia: replays.uploads.via ?? null, account: luckyAccount.status() };
}
ctx.settings.onChange((changed) => {
  const has = (...keys) => keys.some((k) => changed.includes(k));
  if (has("STARTGG_TOKEN")) ctx.startgg.setToken(config.STARTGG_TOKEN);
  if (has("STARTGG_TOKEN", "LUCKYSTATS_KEY", "account")) {
    playerStats.credentialsChanged(has("LUCKYSTATS_KEY", "account") ? { luckyKey: config.LUCKYSTATS_KEY } : {});
  }
  if (has("LUCKYSTATS_UPLOAD_KEY", "account")) replays.uploads.credentialsChanged();
  if (has("uploadsPaused")) replays.uploads.pausedChanged();
  if (has("SLP_FOLDER")) console.log(`[bridge] SLP_FOLDER is now ${config.SLP_FOLDER}`);
  if (has("REPLAY_ARCHIVE_FOLDER")) replays.archiveChanged();
  controlStatus.refresh();
  channel.emit("settings_state", settingsView());
});
channel.emit("settings_state", settingsView());

// Rebuild the dock's status every 2s; it goes out when it changed, and every
// 5s regardless (control-status.js).
setInterval(() => controlStatus.refresh().then((s) => overlayRescue.look(s.obsHealth.issues)), 2000);

// ── Entry point ───────────────────────────────────────────────────────────────
const clipper = clipperSettings.get();

console.log("[bridge] Starting...");
console.log(`[bridge] Bridge port:    ${config.BRIDGE_PORT}`);
console.log(`[bridge] Dock:           http://localhost:${config.BRIDGE_PORT}/dock`);
console.log(`[bridge] Overlays:       http://localhost:${config.BRIDGE_PORT}${OVERLAYS[0].path}  (also ${OVERLAYS.slice(1).map((o) => o.path).join(", ")})`);
for (const { url, name } of lanDockUrls(config)) {
  console.log(`[bridge]   on phone:    ${url}  (${name})`);
}
console.log(`[bridge] Players:        ${playersFile} (${ctx.playerDb.size} players)`);
if (playersMissing) {
  // Not fatal — new start.gg players are added as sets load — but every regular
  // would open on no main and lose their pronoun until the file is copied over.
  console.warn("[bridge]   ⚠ no player file there yet: copy local_players.json from your old TSH install's");
  console.warn("[bridge]     user_data/ to that path, or set PLAYERS_FILE in config.local.js. Starting fresh?");
  console.warn("[bridge]     Nothing to do: start.gg players are added as their sets load (format: data/local_players.example.json)");
}
console.log(`[bridge] start.gg report: ${ctx.startgg.enabled ? "enabled" : "disabled (no token: the dock's Accounts and folders)"}`);
console.log(`[bridge] Player stats:   ${ctx.startgg.enabled
  ? `from start.gg (histories saved in stats-cache/)${config.LUCKYSTATS_KEY ? ", ratings from luckystats.gg" : "; no luckystats (no LUCKYSTATS_KEY)"}`
  : "off (no start.gg token)"}`);
const loadedEvent = store.tournament();
console.log(`[bridge] Brackets:       ${ctx.event.shortLink
  ? `start.gg/${ctx.event.shortLink}${ctx.startgg.enabled ? "" : " (no token — reads via start.gg's web endpoint)"}`
  : "no short link configured (config.BRACKETS.shortLink)"}`);
console.log(`[bridge] Event:          ${loadedEvent.eventSlug
  ? `${loadedEvent.name} — ${loadedEvent.eventName} (reloading from start.gg)`
  : "none yet: press Singles or Doubles in the dock's Tonight's event"}`);
console.log(`[bridge] Replays:        ${[
  replays.uploads.enabled ? `reported sets upload${replays.uploads.paused ? " (paused)" : ""} to LuckyStats` : "no LuckyStats uploads (no key: the dock's Accounts and folders)",
  config.REPLAY_ARCHIVE_FOLDER ? `archived to ${config.REPLAY_ARCHIVE_FOLDER}` : "no archive (REPLAY_ARCHIVE_FOLDER)",
].join("; ")}`);
console.log(`[bridge] OBS:            ${clipper.obsMonitor || clipper.enabled
  ? `${clipper.obsUrl} — ${[clipper.obsMonitor && "watching its health", clipper.enabled && "combo clipper on"].filter(Boolean).join(", ")}`
  : "not connected (Watch OBS and the combo clipper are off: the dock's OBS health and What gets clipped)"}`);
const keyList = hotkeys.bindings.map((b) => `${b.chord} ${b.label.toLowerCase()}`).join(" · ");
console.log(`[bridge] Keyboard:       ${hotkeys.mode === "global"
  ? keyList || "no hotkeys bound (config.HOTKEYS)"
  : hotkeys.mode === "terminal"
    ? `keys in this terminal (uiohook-napi unavailable): ${keyList}`
    : "no hotkeys (uiohook-napi unavailable, not a TTY)"}`);
console.log();

ctx.state.source.on("game-start", modes.onGameStart);
ctx.state.source.on("game-start", setStats.onGameStart);
ctx.state.source.on("game-end",   modes.onGameEnd);
ctx.state.source.on("highlight",  clipRecorder.onHighlight);

// Connect to OBS up front (Watch OBS or the clipper on), so the dock's lights
// are real before the first set rather than after it.
ctx.io.emit("series_changed", { series: series.get() });
ctx.io.emit("dock_layout", { layouts: dockLayout.snapshot() });
gameplayCams.start();
playerTvCams.start();
castersCam.start();
bairChannels.start();
gameSwitch.start();
autoChannel.start();
bairSoon.start();
clipTv.start();
obsScene.start();
pictures.start();
ctx.obs.applySettings();

ctx.event.start();
bracketFeed.start();
bracketOps.start();
ctx.handsOff.start({ marked: bracketOps.markedByHand, autoReport, replays, report: reportCurrentSet,
  reset: (setId) => bracketOps.act({ action: "reset", setId }) });
bracketDirector.start();
playerStats.start();
replays.start();
setStats.start();
wiiNetwork.start();
wiiLink.start();

// Flush pending debounced writes on the way out, so the last score and the last
// player-DB edit aren't lost to the debounce window. "exit" covers Ctrl+C in
// both forms — the SIGINT below, and hotkey.js's raw-mode terminal fallback,
// which calls process.exit() itself. Both writes are synchronous, as "exit"
// requires.
process.on("exit", () => {
  if (persist.pending) persist.saveNow();
  ctx.playerDb.flush();
  replays.flush();
});
// SIGHUP: the console window closed with its X, the usual way out on Windows.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0));
// Node ends the process on a rejection nobody handles. Mid-stream that loses
// the scoreboard's live feed and every overlay with it, so it's logged as the
// bug it is and the app keeps running. The tests run without this.
process.on("unhandledRejection", (err) => console.error(`[bridge] Unhandled rejection (a bug): ${err?.stack ?? err}`));
