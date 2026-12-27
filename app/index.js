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
const { ClipperSettings }    = require("./lib/clipper-settings");
const { ComboDetector }      = require("./lib/combo-detector");
const { ObsClient }          = require("./lib/obs-client");
const { ScoreboardStore }    = require("./lib/scoreboard/store");
const { PlayerDb }           = require("./lib/players/player-db");
const { EventService }       = require("./lib/event/event-service");
const { createBracketFeed }  = require("./lib/event/bracket-feed");
const { createBracketDirector } = require("./lib/event/bracket-director");
const { createOverlayChannel } = require("./lib/overlay/channel");
const { dockBuild } = require("./lib/server/dock-build");

const { Setups, MAIN }       = require("./lib/setups/setups");
const { beginSetup, finishSetup } = require("./lib/setups/create-setup");
const { createManage }       = require("./lib/setups/manage");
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
const { createKeeperClient } = require("./lib/console/wii-keeper-client");
const { createMirrors }      = require("./lib/console/mirrors");
const { createPlayers }      = require("./lib/console/players");
const { createOnAir }        = require("./lib/setups/on-air");
const { createSceneSwitcher } = require("./lib/setups/scene-switcher");
const { createMulti }        = require("./lib/setups/multi");
const netProbe               = require("./lib/console/net-probe");
const { launcherConsoles }   = require("./lib/slippi-launcher");
const { createFillMains }    = require("./lib/players/fill-mains");
const { SavedCrews }          = require("./lib/crew/saved-crews");
const { DockLayout }          = require("./lib/dock-layout");
const { OVERLAYS, activeThemePack, themePacks } = require("./lib/server/api/setup");
const { createServer }        = require("./lib/server/app");
const { createControlStatus } = require("./lib/server/control-status");
const { forgetStartState }    = require("./lib/server/start-set");
const { createBracketOps }    = require("./lib/event/bracket-ops");
const { createLiveScore }     = require("./lib/server/live-score");
const { registerRoutes }      = require("./lib/server/routes");
const { registerOverlays }    = require("./lib/server/overlays");
const { createReplays }       = require("./lib/replays");
const { createStatsParts }    = require("./lib/set-stats");
const { SetHistoryStore }     = require("./lib/stats/set-history");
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

// The Wiis the app runs a set on (lib/setups/): Main, and any added beside it.
// Main's scoreboard comes first, saved so it survives a restart mid-set: the
// rest of the app is built on it. What works on it is built below, once per setup.
const dataDir = path.join(__dirname, "data");
const setups  = new Setups({ file: path.join(dataDir, "setups.json") });
const store   = new ScoreboardStore({ setText: config.SET_TEXT });
const saved   = setups.read();
const main    = setups.add(beginSetup({ id: MAIN, name: "Main", store, dataDir, ...saved.main }));

// The player DB: TSH's local_players.json format, in data/ unless configured.
const playersFile = config.PLAYERS_FILE ?? path.join(__dirname, "data", "local_players.json");
const playersMissing = !fs.existsSync(playersFile);

// The overlays' and dock's live feed. The feature modules emit through it (as
// ctx.io), and it relays each event to /overlay (the setup on air) and /dock (the
// open tab's) under its own names.
const channel = createOverlayChannel({ io, setups, build: dockBuild({ dockDir: path.join(__dirname, "public", "dock"), overlaysDir: path.join(__dirname, "..", "overlays") }) });

// Hundred Acres or Bair Necessities: the dock's Series and theme. With
// Hundred Acres on, nothing of Bair's runs (lib/series.js).
const series = createSeries({ file: path.join(__dirname, "data", "series.json") });

/**
 * What the whole stream has one of. lib/setups/create-setup.js adds a setup's own
 * scoreboard, ports and live game to it, and hands each feature module the lot.
 */
const shared = {
  config,
  dataDir,
  setups,
  channel,
  series,
  playerDb:        new PlayerDb(playersFile),
  startgg:         new StartggClient(config),
  clipperSettings,
  // Each Wii finds its own game's combos, while it's on stream.
  newDetector:     () => new ComboDetector(() => clipperSettings.get()),
  // The port: OBS's browser sources showing this app's overlays are checked.
  obs:             new ObsClient(() => clipperSettings.get(), { port: config.BRIDGE_PORT }),
  // The keys and folders saved in the dock's Settings (data/settings.json), already
  // applied to config by config.js; changes are applied live below.
  settings:        new Settings(path.join(__dirname, "data", "settings.json"), config),
  // One LuckyStats reader for the side panel's ratings and the Player list's Fill in characters.
  lucky:           new LuckyStatsClient({ apiKey: config.LUCKYSTATS_KEY }),
  // The stats popup's replay reader and art.
  statsParts:      createStatsParts(),
  // The dock's status again, after a press or a game.
  refresh:         () => controlStatus.refresh(),
};
// Every set a player has played, saved: the head-to-heads.
shared.histories = new SetHistoryStore(shared.startgg, path.join(__dirname, "stats-cache"));
// The loaded start.gg event: picker, set loads, brackets. Needs the store and
// the player DB, and the stats pre-fetch from its playable sets.
shared.event = new EventService({ ...shared, store });
// …and the bracket overlay's slice of it, published into the store.
const bracketFeed = createBracketFeed({ event: shared.event, store, setups, playerDb: shared.playerDb });
// …and what the overlay shows of it: the page tour, a held page, the Board camera.
const bracketDirector = createBracketDirector({ store });

// ── Features ──────────────────────────────────────────────────────────────────
// Ordered so each only depends on what is already built.
// Main's own come first (its game folder, ports, stats, report): the modules below
// are about the game and the set on it, and take its ctx.
// Every Wii's score, on start.gg while its set is played.
shared.liveScore = createLiveScore(shared, { file: path.join(dataDir, "live-scores.json") });
finishSetup(main, shared);
const { ctx }       = main;
// The Bair channel change (the pull back to the wall and the push into the next set).
const bairChannels  = createChannels({ obs: ctx.obs, io: ctx.io, config, series });
// The scene on OBS's program: the Stream Deck's pages (streamdeck/, docs/STREAM-DECK.md) and OBS's health.
const obsScene      = createObsScene({ obs: ctx.obs, io: ctx.io, breakScene: () => ctx.clipperSettings.get().breakScene });
// The dock's Close OBS: the clip buffer stopped first, or Source Record can freeze OBS on its way out.
const obsClose      = createObsClose({ obs: ctx.obs, url: () => clipperSettings.get().obsUrl });
// The input names the OBS scripts were given for this scene collection.
const namesIn = (file, collection) => readSaved(path.join(dataDir, file), collection);
const obsInputs = (collection) => {
  const names = {};
  for (const file of ["clip-feed-obs.json", "bair-obs.json"]) {
    try { Object.assign(names, namesIn(file, collection)); } catch { /* unreadable: the scripts say so */ }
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
    // Bair with our own player: its picture is the game's.
    const own = gameSwitch.ownPicture();
    if (own) {
      out.delete(names.game);
      out.set(own, { name: own, role: "game" });
      return [...out.values()];
    }
    // Every Wii's, each judged by its own game; now and then for one that isn't on stream.
    let wiis = {};
    try { wiis = onAir.inUseOf(namesIn("side-setup-obs.json", collection)).wiis ?? {}; } catch { /* on-air.js says so */ }
    // Main alone is the clip feed's own name, unless our player draws it.
    if (setups.all().length < 2 && !main.player) wiis = {};
    if (wiis.main && wiis.main.picture !== names.game) out.delete(names.game);
    for (const [id, { picture }] of Object.entries(wiis)) {
      const s = setups.get(id);
      if (s) out.set(picture, { name: picture, role: "game", wii: id, slow: !setups.onStream.includes(s) });
    }
    return [...out.values()];
  },
});
// Bair's game: our own player or the Slippi mirror during a game, the capture card between games, picture and sound.
const gameSwitch    = createGameSwitch({
  obs: ctx.obs, source: main.source, series,
  inputs: (collection) => {
    const n = obsInputs(collection);
    let clipAudio = null;
    try { clipAudio = namesIn("clip-feed-obs.json", collection).audio ?? null; } catch { /* unreadable: the script says so */ }
    return { mirror: n.game, card: n.gameCard, cardAudio: n.cardAudio, player: n.gamePlayer, playerSound: n.gamePlayerSound, clipAudio };
  },
  uses: () => main.player === true, nick: () => manage.nickOf(main), overAt: () => players.overAt(main), changed: () => wiiLink.publish(),
});
const syncGame = () => { gameSwitch.sync().catch((err) => console.warn(`[bair] ${err.message}`)); };
setups.on("changed", syncGame);
// The OBS scripts have just run: what they made is used at once.
for (const f of ["bair-obs.json", "clip-feed-obs.json"]) fs.watchFile(path.join(dataDir, f), { interval: 2000 }, syncGame).unref();
// …and the Channel's Auto switch: Player TV to Gameplay when a game starts, and back when it's over.
const autoChannel   = createAutoChannel({
  channels: bairChannels, gameSwitch, io: ctx.io, series, file: path.join(__dirname, "data", "bair-auto.json"),
});
// Which Wii is on stream: OBS's picture and sound, and the overlays, together (their mirrors
// tell which can be). `manage`, below, is the operator's side of the Wiis.
const mirrors       = createMirrors({ wanted: () => onAir.inUse(), onChange: () => { manage.publish(); onAir.mirrorsChanged(); multi.soon(); } });
// Our own player for each Wii that uses one, in place of its mirror.
const players       = createPlayers({
  setups, player: config.WII_PLAYER, dir: path.join(dataDir, "wii-player"),
  nickOf: (s) => manage.nickOf(s), folderOf: (s) => s.folder ?? config.SLP_FOLDER, changed: () => manage.publish(),
});
const multi         = createMulti({
  setups, emit: channel.emit, shut: (s) => onAir.mirrorShut(s),
  idle: (s) => s.tracking && !s.state.currentGameState, // a friendlies setup's games aren't read
  own: (s) => (onAir.ownPlayer(s) ? { over: players.overAt(s), lit: () => onAir.lit(s) } : null),
});
const onAir         = createOnAir({
  setups, obs: ctx.obs, mirrors, multi, nickOf: (s) => manage.nickOf(s),
  names: (collection) => namesIn("side-setup-obs.json", collection),
  bracketOps: () => shared.bracketOps, changed: () => manage.publish(), rest: (s) => scenes.rest(s),
});
// The OBS script has just run: what it made is used at once.
fs.watchFile(path.join(dataDir, "side-setup-obs.json"), { interval: 2000 }, () => onAir.sync()).unref();
// What the app changes on stream by itself: the player camera between games, and which Wiis are on.
const scenes        = createSceneSwitcher({
  setups, onAir, obs: ctx.obs, program: () => obsScene.snapshot().program, changing: obsScene.changing, wanted: () => !series.isBair(),
  mainPicture: (collection) => obsInputs(collection).game ?? null, overAt: (s) => (onAir.ownPlayer(s) ? players.overAt(s) : null),
  file: path.join(dataDir, "scene-switcher.json"), changed: () => manage.publish(),
});
const controlStatus = createControlStatus(ctx, main.portInfo, { bairChannels, obsScene, pictures, gameSwitch, wiiOnAir: onAir });
// Presses Refresh for an overlay in OBS that didn't load.
const overlayRescue = createOverlayRescue({ obs: ctx.obs });
// Every clip saved from the clip feed (Source Record's buffer in OBS), with the scoreboard at the save.
const clipLibrary   = createClipLibrary({ store, file: path.join(__dirname, "data", "clips.json") });
const clipRecorder  = shared.clipRecorder = createClipRecorder(ctx, controlStatus.refresh, clipLibrary, { hold: onAir.clipHold, onAir: () => setups.onAir });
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
  if (series.isBair()) { gameplayCams.sync(); playerTvCams.sync(); castersCam.sync(); bairSoon.sync(); syncGame(); bairChannels.refresh().catch(() => {}); }
};
const sayBairState = () => {
  ctx.io.emit("series_changed", { series: series.get() });
  bairChannels.publish();
  syncBair();
  clipTv.sync();
};
series.onChange(sayBairState);
const fillMains     = createFillMains({ playerDb: ctx.playerDb, event: ctx.event, store, startgg: ctx.startgg, lucky: ctx.lucky, emit: channel.emit });
// What this event's players play, by LuckyStats, as they turn up: hands-off sets weigh it.
ctx.event.on("change", fillMains.lookUp);
// Each stream set's replays + context.json: archived, and uploaded to LuckyStats.
const replays       = shared.replays = createReplays(ctx);
// The clips on air, one by one: ZAINITH (Bair) or the break scene (Hundred Acres), banked until they're shown.
const clipTv        = createClipTv({
  obs: ctx.obs, io: ctx.io, library: clipLibrary, channels: bairChannels, series,
  breakScene: () => ctx.clipperSettings.get().breakScene,
  file: path.join(__dirname, "data", "clip-tv.json"),
  portraitsOf: (c) => { try { return shared.statsParts.portraits.portraitsOf(c); } catch { return null; } },
});
// The dock's Wii network: the Wii's address for today's setup, and the Wiis heard.
const wiiNetwork    = shared.wiiNetwork = createWiiNetwork({
  file: path.join(__dirname, "data", "wii-network.json"),
  emit: channel.emit, probe: netProbe,
  // Where the Launcher points doesn't matter while the app has the Wiis.
  launcherConsoles: () => (wiiLink.enabled() ? { ok: true, consoles: [] } : launcherConsoles()),
  connected: () => wiiLink.connected(),
});
// The app's own link to the Wiis, in the Launcher's place: each one's games go to its setup's folder.
const wiiLink       = createWiiLink({
  file: path.join(__dirname, "data", "consoles.json"),
  root: config.WII_FOLDER, setupOf: (nick) => manage.setupOf(nick), mirrorOnly: () => series.isBair() && !(main.player && gameSwitch.ready() !== false),
  wiiNetwork, emit: channel.emit, makeEngine: createKeeperClient,
});
// Adding, changing and taking off the Wiis beside Main, and the dock's tabs.
const manage        = createManage(shared, { wiiLink, wiiNetwork, mirrors, players, onAir, scenes, bairGame: gameSwitch });
// Run the bracket's presses (call, start, stream, report, reset) on any set,
// and the stream mark on each set loaded.
const bracketOps    = shared.bracketOps = createBracketOps(ctx, {
  file: path.join(__dirname, "data", "bracket-ops.json"),
  refreshControlStatus: controlStatus.refresh,
  forgetStartState,
});

// The global hotkeys (config.HOTKEYS). They land blind — the operator is
// looking at OBS or the game — so each one says what it did in the console.
// They change the scoreboard the dock has open.
// With more than one Wii, each line says whose it changed.
const hotkeySays = (text) => console.log(`[hotkey] ${setups.all().length > 1 ? `${setups.open.name}: ` : ""}${text}`);
const scoreLine = () => setups.open.store.scoreboard().sides.map((s) => s.score).join("–");
// In a crew battle ± is a stock for the side's active player (store.bump), so
// the line names them — read before the bump, since their last stock takes
// them off the active slot.
function hotkeyScore(side, delta) {
  const { store } = setups.open;
  const id = store.scoreboard().crew?.active[side] ?? null;
  store.bump(side, delta);
  const what = `${side === 0 ? "Left" : "Right"} ${delta > 0 ? "+1" : "−1"}`;
  const crew = store.scoreboard().crew;
  const m = crew?.teams[side].members.find((x) => x.id === id);
  if (!crew) hotkeySays(`${what} → ${scoreLine()}`);
  else if (!m) hotkeySays(`${what} — nobody sent in for ${crew.teams[side].name}; nothing changed`);
  else hotkeySays(`${what} → ${m.tag} on ${m.stocks}${m.stocks ? "" : " (out)"} · stocks ${scoreLine()}`);
  controlStatus.refresh();
}
const hotkeys = installHotkeys(config.HOTKEYS, {
  swapPorts: () => {
    const r = setups.open.swapPorts();
    hotkeySays(`Swap ports${r.ok ? "" : ` — ${r.error}`}`);
  },
  switchSides: () => {
    setups.open.store.switchSides();
    hotkeySays(`Switch sides → ${scoreLine()}`);
    controlStatus.refresh();
  },
  leftPlus:   () => hotkeyScore(0, 1),
  rightPlus:  () => hotkeyScore(1, 1),
  leftMinus:  () => hotkeyScore(0, -1),
  rightMinus: () => hotkeyScore(1, -1),
  clearScore: () => {
    const { store } = setups.open;
    if (store.isCrew()) return hotkeySays("Clear score — does nothing in a crew battle");
    store.clearScore();
    hotkeySays(`Clear score → ${scoreLine()}`);
    controlStatus.refresh();
  },
  toggleStats: () => {
    const { store, setStats } = setups.open;
    const r = setStats.command({ action: "toggle" });
    const d = store.setStats();
    if (!r.ok) return hotkeySays(`Stats popup — ${r.error}`);
    hotkeySays(`Stats popup ${store.statsShot().shown ? `up (${d.counted} of ${d.total} games)` : "down"}`);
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
  ...Object.fromEntries([["airMain", "main"], ["airSide", "side"], ["airSide2", "side2"], ["airSide3", "side3"]].map(([action, id]) => [action, () => hotkeyOnAir(id)])),
});
/** A Wii on stream, from a key: nobody is there to answer, so a closed mirror is a no. */
function hotkeyOnAir(id) {
  const name = setups.get(id)?.name ?? id;
  onAir.put({ id }).then((r) => {
    console.log(`[hotkey] On stream: ${name}${!r.ok ? ` — ${r.error}` : r.already ? " (already)" : r.warning ? ` (${r.warning})` : ""}`);
    controlStatus.refresh();
  }).catch((e) => console.warn(`[hotkey] On stream: ${name} — ${e.message}`));
}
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
  setups,
  manage,
  onAir,
  scenes, players,
  store,
  event: ctx.event,
  startgg: ctx.startgg,
  bracketDirector,
  playerDb: ctx.playerDb,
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
  bracketOps,
  replays,
  portraits: shared.statsParts.portraits,
  artPacks: shared.statsParts.artPacks,
  saveClip: clipRecorder.saveNow,
  clipTv,
  obsScene,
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
    for (const s of setups.all()) s.playerStats.credentialsChanged(has("LUCKYSTATS_KEY", "account") ? { luckyKey: config.LUCKYSTATS_KEY } : {});
  }
  if (has("LUCKYSTATS_UPLOAD_KEY", "account")) replays.uploads.credentialsChanged();
  if (has("uploadsPaused")) replays.uploads.pausedChanged();
  if (has("SLP_FOLDER")) console.log(`[bridge] SLP_FOLDER is now ${config.SLP_FOLDER}`);
  if (has("SLP_FOLDER")) players.sync();
  if (has("SLP_FOLDER")) syncGame();
  if (has("SLP_FOLDER")) wiiLink.publish();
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
multi.start();
pictures.start();
onAir.start();
scenes.start();
ctx.obs.applySettings();

ctx.event.start();
bracketFeed.start();
bracketOps.start();
bracketDirector.start();
replays.start();
main.start();
wiiNetwork.start();
wiiLink.start();
setups.on("changed", wiiLink.publish);

// The other Wiis, as they were left.
manage.start(saved);
shared.liveScore.start(); // once every Wii's scoreboard is back: a score on none of them comes off
mirrors.start();
players.start();

// Flush pending debounced writes on the way out, so the last score and the last
// player-DB edit aren't lost to the debounce window. "exit" covers Ctrl+C in
// both forms — the SIGINT below, and hotkey.js's raw-mode terminal fallback,
// which calls process.exit() itself. Both writes are synchronous, as "exit"
// requires.
process.on("exit", () => {
  for (const { persist } of setups.all()) if (persist.pending) persist.saveNow();
  ctx.playerDb.flush();
  replays.flush();
});
// SIGHUP: the console window closed with its X, the usual way out on Windows.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0));
// Node ends the process on a rejection nobody handles. Mid-stream that loses
// the scoreboard's live feed and every overlay with it, so it's logged as the
// bug it is and the app keeps running. The tests run without this.
process.on("unhandledRejection", (err) => console.error(`[bridge] Unhandled rejection (a bug): ${err?.stack ?? err}`));
