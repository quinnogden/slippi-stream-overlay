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
const { installHotkeys }     = require("./lib/hotkey");
const { lanDockUrls }        = require("./lib/lan-urls");
const { createMainsLearning } = require("./lib/players/mains-learning");
const { SavedCrews }          = require("./lib/crew/saved-crews");
const { OVERLAYS, activeThemePack, themePacks } = require("./lib/server/api/setup");
const { createServer }        = require("./lib/server/app");
const { createControlStatus } = require("./lib/server/control-status");
const { createReportSet }     = require("./lib/server/report-set");
const { createStartSet, forgetStartState } = require("./lib/server/start-set");
const { createBracketOps }    = require("./lib/event/bracket-ops");
const { registerRoutes }      = require("./lib/server/routes");
const { registerOverlays }    = require("./lib/server/overlays");
const { createPlayerStats }   = require("./lib/stats");
const { createReplays }       = require("./lib/replays");
const { createSetStats }      = require("./lib/set-stats");
const { IMAGE_DIR: luckyImageDir } = require("./lib/stats/luckystats");
const { Settings }            = require("./lib/settings");

// ── Server ────────────────────────────────────────────────────────────────────
const { app, io, start: startListening } = createServer(config);
startListening();

// ── Services ──────────────────────────────────────────────────────────────────
// Clipper settings are read through a getter everywhere so the Clips tab can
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
const ctx = {
  config,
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
  // The keys and folders saved on the Setup tab (data/settings.json), already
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
const modes         = createModes(ctx);
const controlStatus = createControlStatus(ctx, modes.portInfo);
const clipRecorder  = createClipRecorder(ctx, controlStatus.refresh);
const playerStats   = createPlayerStats(ctx);
// Each stream set's replays + context.json: archived, and uploaded to LuckyStats.
const replays       = createReplays(ctx);
// The stats popup: each game's replay read into the set's stats, and when it's up.
const setStats      = createSetStats(ctx, { playerStats });
const reportSet     = createReportSet(ctx, controlStatus.refresh);
const startSet      = createStartSet(ctx, controlStatus.refresh);
// The bracket card's presses (call, start, stream, report, reset) on any set,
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
async function reportCurrentSet() {
  const result = await reportSet.reportCurrentSet();
  if (result.ok) {
    mainsLearning.commit(undefined, "reported");
    replays.onSetReported();
    playerStats.onSetReported();
    ctx.event.afterAction(result.setId, { state: 3, winnerId: result.winnerId, scores: result.scores }, result.sets);
  }
  return result;
}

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
});
for (const err of hotkeys.errors) console.warn(`[hotkey] ${err} — left unbound`);

const overlaysDir = path.resolve(__dirname, "..", "overlays");
registerOverlays(app, { overlaysDir, luckyImageDir });

registerRoutes(app, {
  publicDir: path.join(__dirname, "public"),
  iconsDir: path.join(overlaysDir, "assets", "icons"),
  store,
  event: ctx.event,
  bracketDirector,
  playerDb: ctx.playerDb,
  // Crew rosters the Crew tab saves, beside the scoreboard's save.
  savedCrews: new SavedCrews(path.join(__dirname, "data", "crews.json")),
  clipperSettings,
  obs: ctx.obs,
  refreshControlStatus: controlStatus.refresh,
  clipperSnapshot: controlStatus.clipperSnapshot,
  reportCurrentSet,
  startCurrentSet,
  bracketOps,
  replays,
  setStats,
  swapPorts,
  switchSides: () => store.switchSides(),
  reresolvePorts: modes.reresolvePorts,
  gameLive: () => !!ctx.state.currentGameState,
  recordClip: clipRecorder.recordClip,
  playerStatsSnapshot: playerStats.snapshot,
  overlaysDir,
  emit: channel.emit,
  settings: ctx.settings,
  settingsView,
  setupInfo: () => ({
    base: `http://localhost:${config.BRIDGE_PORT}`,
    lan: lanDockUrls(config),
    hotkeys,
    players: { file: playersFile, count: ctx.playerDb.size },
    slippiFolder: config.SLP_FOLDER,
    startgg: { token: ctx.startgg.enabled, shortLink: ctx.event.shortLink ?? null },
    theme: activeThemePack(overlaysDir),
    themes: themePacks(overlaysDir),
  }),
});

// ── Settings saved on the Setup tab, applied without a restart ───────────────
// The SLP folder and the archive folder are read from config where they're
// used (game-source.js, lib/replays/); the rest is handed to its one owner.
function settingsView() {
  const s = ctx.settings.snapshot();
  return { ...s, uploadBusy: replays.uploadBusy(), uploadsVia: replays.uploads.via ?? null };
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
setInterval(controlStatus.refresh, 2000);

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
console.log(`[bridge] start.gg report: ${ctx.startgg.enabled ? "enabled" : "disabled (no token: the dock's Setup tab)"}`);
console.log(`[bridge] Player stats:   ${ctx.startgg.enabled
  ? `from start.gg (histories saved in stats-cache/)${config.LUCKYSTATS_KEY ? ", ratings from luckystats.gg" : "; no luckystats (no LUCKYSTATS_KEY)"}`
  : "off (no start.gg token)"}`);
const loadedEvent = store.tournament();
console.log(`[bridge] Brackets:       ${ctx.event.shortLink
  ? `start.gg/${ctx.event.shortLink}${ctx.startgg.enabled ? "" : " (no token — reads via start.gg's web endpoint)"}`
  : "no short link configured (config.BRACKETS.shortLink)"}`);
console.log(`[bridge] Event:          ${loadedEvent.eventSlug
  ? `${loadedEvent.name} — ${loadedEvent.eventName} (reloading from start.gg)`
  : "none yet — press Singles or Doubles in the dock's Bracket tab"}`);
console.log(`[bridge] Replays:        ${[
  replays.uploads.enabled ? `reported sets upload${replays.uploads.paused ? " (paused)" : ""} to LuckyStats` : "no LuckyStats uploads (no key: the dock's Setup tab)",
  config.REPLAY_ARCHIVE_FOLDER ? `archived to ${config.REPLAY_ARCHIVE_FOLDER}` : "no archive (REPLAY_ARCHIVE_FOLDER)",
].join("; ")}`);
console.log(`[bridge] OBS:            ${clipper.obsMonitor || clipper.enabled
  ? `${clipper.obsUrl} — ${[clipper.obsMonitor && "watching its health", clipper.enabled && "combo clipper on"].filter(Boolean).join(", ")}`
  : "not connected (Watch OBS and the combo clipper are off: dock → Clips)"}`);
const keyList = hotkeys.bindings.map((b) => `${b.chord} ${b.label.toLowerCase()}`).join(" · ");
console.log(`[bridge] Keyboard:       ${hotkeys.mode === "global"
  ? keyList || "no hotkeys bound (config.HOTKEYS)"
  : hotkeys.mode === "terminal"
    ? `keys in this terminal (uiohook-napi unavailable): ${keyList}`
    : "no hotkeys (uiohook-napi unavailable, not a TTY)"}`);
console.log();

ctx.state.source = createFolderSource(config, ctx.comboDetector);

ctx.state.source.on("game-start", modes.onGameStart);
ctx.state.source.on("game-start", setStats.onGameStart);
ctx.state.source.on("game-end",   modes.onGameEnd);
ctx.state.source.on("highlight",  clipRecorder.onHighlight);

// Connect to OBS up front (Watch OBS or the clipper on), so the dock's lights
// are real before the first set rather than after it.
ctx.obs.applySettings();

ctx.event.start();
bracketFeed.start();
bracketOps.start();
bracketDirector.start();
playerStats.start();
replays.start();
setStats.start();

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
process.on("SIGINT", () => process.exit(0));
