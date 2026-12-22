/**
 * showcase.js — every Bair page on one screen, played by hand, to judge the
 * looks and the motion without OBS, Slippi or start.gg.
 *
 *   node scripts/bair-showcase/showcase.js              http://localhost:5096/
 *   node scripts/bair-showcase/showcase.js --port 5097
 *
 * The real /o/bair/* pages, fed by the real app composed offline: the README
 * screenshots' world (../screenshots/stand-ins.js: the scrubbed
 * hundred-acres-51 capture, invented players and stats, a throwaway player
 * file), the real store, bracket feed and director, and the real Bair modules
 * (channels, the player TV's and TOSHIBAIR's cameras, the gameplay layout's
 * cameras, SHINEY) talking to a stand-in OBS. The stand-in keeps OBS's
 * timing: a cut says so at once, a Move transition ends after its duration,
 * so a channel change runs on the app's own sequencing. It tells the
 * showcase page (on the `/showcase` namespace) what's on the program, each
 * transition, and which scene items are on, and the page composes the wall,
 * the cameras' pictures and the program monitor from that.
 *
 * ZAINITH plays no real clips (clip-tv.js needs files and OBS's media), so its
 * state is sent as clip-tv.js sends it.
 *
 * Each move is a numbered button (G1, T1, C3…) so a change can be asked for
 * by number. Nothing is saved: app/data/ is never touched, and the port is
 * its own, so a running app is left alone.
 */

const path = require("path");
const express = require("express");

const APP  = path.resolve(__dirname, "..", "..");
const REPO = path.resolve(APP, "..");
const portAt = process.argv.indexOf("--port");
const PORT = portAt > 0 ? Number(process.argv[portAt + 1]) : 5096;

const { EVENT, fakeStartgg, CAPTURE, TMP, playersFile, statsAnswers, luckyStandIn } = require("../screenshots/stand-ins");

const r = (p) => require(path.join(APP, p));
const config = { ...r("config"), BRIDGE_PORT: PORT, STARTGG_TOKEN: "", LUCKYSTATS_KEY: "", SLP_FOLDER: TMP, PLAYERS_FILE: playersFile };

const { createServer }          = r("lib/server/app");
const { ScoreboardStore }       = r("lib/scoreboard/store");
const { PortMap }               = r("lib/ports/port-map");
const { PlayerDb }              = r("lib/players/player-db");
const { EventService }          = r("lib/event/event-service");
const { createBracketFeed }     = r("lib/event/bracket-feed");
const { createBracketDirector } = r("lib/event/bracket-director");
const { createOverlayChannel }  = r("lib/overlay/channel");
const { createState }           = r("lib/state");
const { registerOverlays }      = r("lib/server/overlays");
const { createPlayerStats }     = r("lib/stats");
const { buildSetView }          = r("lib/set-stats/set-view");
const { createPortraits }       = r("lib/set-stats/portraits");
const { CHAR_MAP }              = r("lib/char_map");
const { createGameplayCams }    = r("lib/bair/gameplay-cams");
const { createPlayerTvCams }    = r("lib/bair/player-tv-cams");
const { createCastersCam }      = r("lib/bair/casters-cam");
const { createChannels }        = r("lib/bair/channels");
const { createSoon }            = r("lib/bair/soon");
const { CHANNELS, MOVE, GAMEPLAY_CAMS, PLAYER_TV_CAMS, ROOM_CAM, SOON_VIDEO } = r("lib/bair/scenes");

// ── The stand-in OBS ──────────────────────────────────────────────────────────
// What the Bair modules ask of obs-client.js, answered as OBS would: every
// Bair scene there, the operator on a Fade, the Move transition installed.

function createStandInObs(tell) {
  const scenes = [...new Set(CHANNELS.flatMap((c) => [c.scene, c.camera]))];
  const transitions = [
    { name: "Cut", kind: "cut_transition" },
    { name: "Fade", kind: "fade_transition" },
    { name: MOVE, kind: "move_transition" },
  ];
  let program = CHANNELS[0].scene;
  let current = { name: "Fade", durationMs: 300 };
  let moveEasing = 2;         // Move's default, cubic (move-transition.h EASING_CUBIC)
  const items = {};           // scene → { source: on }
  const media = {};           // input → its settings
  const handlers = new Map();
  const connected = [];
  const fire = (event, data) => (handlers.get(event) ?? []).forEach((fn) => fn(data));

  return {
    scenes: async () => ({ ok: true, scenes, program }),
    transitions: async () => ({ ok: true, transitions, current }),
    /**
     * As OBS: SceneTransitionStarted, the program change, then SceneTransitionEnded (a cut's a
     * moment after). A Move's easing is the setting the app gives each hop (lib/bair/channels.js).
     */
    async switchScene(scene, transition, durationMs, settings) {
      const kind = transitions.find((t) => t.name === transition)?.kind ?? "cut_transition";
      const ms = kind === "cut_transition" ? 0 : durationMs ?? current.durationMs;
      if (settings?.easing_function_match) moveEasing = settings.easing_function_match;
      program = scene;
      tell("program", { scene, kind, ms, easing: kind === "move_transition" ? moveEasing : null });
      setImmediate(() => {
        fire("SceneTransitionStarted", { transitionName: transition });
        fire("CurrentProgramSceneChanged", { sceneName: scene });
      });
      setTimeout(() => fire("SceneTransitionEnded", { transitionName: transition }), ms || 20);
      return { ok: true };
    },
    async setTransition(name, durationMs) { current = { name, durationMs }; return { ok: true }; },
    async setSceneItemsEnabled(scene, enabled) {
      Object.assign((items[scene] ??= {}), enabled);
      tell("items", items);
      return { ok: true };
    },
    inputSettings: async (name) => ({ ok: true, settings: { ...media[name] } }),
    async setInputSettings(name, settings) { media[name] = { ...media[name], ...settings }; return { ok: true }; },
    restartMedia: async () => ({ ok: true }),
    /** A media source reached its end. */
    endMedia(inputName) { fire("MediaInputPlaybackEnded", { inputName }); },
    onObsEvent(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
    onConnected(fn) { connected.push(fn); },
    connect() { connected.forEach((fn) => fn()); },
    state: () => ({ program, items }),
  };
}

// ── The app ───────────────────────────────────────────────────────────────────

const { app, io, start } = createServer(config);
start();
const store = new ScoreboardStore({ setText: config.SET_TEXT });
const channel = createOverlayChannel({ io, store });
const startgg = fakeStartgg(CAPTURE);
const ctx = { config, io: channel, state: createState(), store, portMap: new PortMap(), playerDb: new PlayerDb(playersFile), startgg };
ctx.event = new EventService(ctx);
startgg.backgroundQuery = statsAnswers(() => ctx.event.rawSets());
const bracketFeed = createBracketFeed({ event: ctx.event, store, playerDb: ctx.playerDb });
const director = createBracketDirector({ store });
const playerStats = createPlayerStats(ctx, { cacheDir: null, lucky: luckyStandIn(), log() {} });

const showcase = io.of("/showcase");
const obs = createStandInObs((event, data) => showcase.emit(event, data));
const overlaysDir = path.join(REPO, "overlays");
const bairSlidesDir = path.join(TMP, "bair-slides");
const gameplayCams = createGameplayCams({ store, obs });
const playerTvCams = createPlayerTvCams({ store, obs, io: channel });
const castersCam = createCastersCam({ obs, io: channel });
const bairChannels = createChannels({ obs, io: channel, config });
const bairSoon = createSoon({
  obs, io: channel, slidesDir: bairSlidesDir, file: path.join(TMP, "bair-soon.json"),
  seed: ["logo.png", "sponsor.png"].map((f) => path.join(overlaysDir, "bair", f)),
});
bairChannels.onChange((s) => showcase.emit("channel", s));

registerOverlays(app, { overlaysDir, bairSlidesDir });
app.get("/", (req, res) => res.redirect("/showcase/"));
app.use("/showcase", express.static(__dirname, { index: "showcase.html" }));

// ── The set and its games ─────────────────────────────────────────────────────

const portraits = createPortraits({ dir: path.join(overlaysDir, "assets", "packs") });
const idOf = Object.fromEntries(Object.entries(CHAR_MAP).map(([id, c]) => [c.codename, Number(id)]));
const char = (codename) => ({ codename, name: CHAR_MAP[idOf[codename]].display, skin: 0 });
// Who plays what, game by game: the left side's characters, the right side's.
const PICKS = [["sheik", "fox"], ["marth", "fox"], ["sheik", "falco"], ["peach", "fox"], ["sheik", "captain_falcon"]];
let pick = 0;

/** One port's stats in a game, as worker.js reads them from the .slp. */
const portStats = (port, codename, won) => ({
  port, characterId: idOf[codename], costume: 0, kills: won ? 4 : 2, damage: 400, opk: won ? 5 : 7.2, dpo: 18,
  neutral: won ? 20 : 14, counter: 5, punish: won ? 92 : 70, combo: 6, earliest: 90, avgkill: 110, lcancel: 85,
  ipm: 400, sd: 0, stocksLeft: won ? 2 : 0, maxDeficit: 0,
});
const played = new Map();
let gameNo = 0;

/** A game ends: its point, its characters, and the stats popup's numbers from it. */
function playGame(winnerSide) {
  const [left, right] = PICKS[pick % PICKS.length];
  const file = `showcase-${++gameNo}.slp`;
  played.set(file, { ok: true, complete: true, stageId: [31, 2, 8, 3][gameNo % 4], seconds: 170 + (gameNo * 37) % 90, players: {
    0: portStats(0, left, winnerSide === 0), 3: portStats(3, right, winnerSide === 1) } });
  store.recordGame({ winnerSide, characters: [[char(left)], [char(right)]], replay: { file, players: [[{ port: 0 }], [{ port: 3 }]] } });
  store.setSetStats(buildSetView(store.scoreboard(), (f) => played.get(f), portraits.portraitsOf));
  ctx.state.currentGameState = null;
  channel.emit("slippi_game_end", { winnerSide });
}

/** The next game starts: the characters go on as stickers. */
function gameStarts() {
  const [left, right] = PICKS[++pick % PICKS.length];
  if (!store.scoreboard().isDoubles) {
    store.setCharacter(0, 0, char(left));
    store.setCharacter(1, 0, char(right));
  }
  ctx.state.currentGameState = { players: [], isDoubles: store.scoreboard().isDoubles };
  channel.emit("slippi_game_start", ctx.state.currentGameState);
}

// The sets G4 cycles through: Winners Final, Losers Final, Losers Semis, Grand Final.
const SETS = ["100011", "100016", "100023", "100009"];
let setAt = SETS.length - 1;

async function loadSet(id, games) {
  const r = await ctx.event.loadSet(id);
  if (!r.ok) throw new Error(`loading set ${id}: ${r.error}`);
  store.clearScore();   // the capture's sets come with start.gg's games
  games.forEach(playGame);
  gameStarts();
}

/** The doubles layout, staged as a TO would type it in. */
function stageDoubles() {
  store.clearSet();
  store.setDoubles(true);
  [["Alder", "Tincan"], ["Bramble", "Pike"]].forEach((tags, side) => tags.forEach((tag, i) => store.setPlayer(side, i, { tag, pronoun: i ? "" : "she/her" })));
  store.setSideColor(0, "#D32F2F");
  store.setSideColor(1, "#1565C0");
  store.setOverrides({ round: "Losers Final", bestOf: "Bo5", losers: [false, true] });
  store.bump(0, 1);
  store.bump(1, 1);
  store.bump(1, 1);
  gameStarts();
}

const CASTERS = {
  two: [{ tag: "Mossback", pronoun: "she/her" }, { tag: "Kestrel", pronoun: "he/him" }],
  four: [{ tag: "Mossback", pronoun: "she/her" }, { tag: "Kestrel", pronoun: "he/him" }, { tag: "Juniper", prefix: "CAMP" }, { tag: "Larkspur", pronoun: "they/them" }],
  other: [{ tag: "Wrenfield", prefix: "RNGR", pronoun: "he/him" }, { tag: "Fernhollow", pronoun: "she/her" }],
};

// ── ZAINITH ──────────────────────────────────────────────────────────────────────
// Its clips as lib/clips/clip-tv.js sends them: each side's name and character
// at the save, with their portraits, and which side's combo it was.

const ZAINITH_CLIPS = [
  { combo: 0, sides: [["Mossback", "MOSS", "she/her", "sheik"], ["Kestrel", "", "they/them", "fox"]] },
  { combo: 1, sides: [["Thistle", "TRAIL", "he/him", "marth"], ["Bramble", "CAMP", "", "falco"]] },
  { combo: 0, sides: [["Juniper", "", "she/her", "peach"], ["Wrenfield", "RNGR", "he/him", "captain_falcon"]] },
];
const zainith = { clip: 0, playing: "bank", empty: false };
function sendZainith() {
  if (zainith.empty) return channel.emit("bair_replay", { playing: null, index: 0, count: 0, clip: null, banked: 0 });
  const c = ZAINITH_CLIPS[zainith.clip % ZAINITH_CLIPS.length];
  const bank = zainith.playing === "bank";
  channel.emit("bair_replay", {
    playing: zainith.playing, index: (zainith.clip % (bank ? 5 : 20)) + 1, count: bank ? 5 : 20, banked: bank ? 5 : 0,
    clip: {
      id: `showcase-${zainith.clip}`, savedAt: Date.now(), combo: c.combo,
      sides: c.sides.map(([tag, prefix, pronoun, codename]) => ({ tag, prefix, pronoun, character: { codename, skin: 0 }, portraits: portraits.portraitsOf({ codename, skin: 0 }) })),
    },
  });
}

// ── The moves ─────────────────────────────────────────────────────────────────
// Per scene, in the order the buttons show. A move with `page` is run by the
// showcase page in the page itself (a page's own clock, nothing of the app's).

const must = (res) => { if (res && res.ok === false) throw new Error(res.error); };
const stats = (shown, mode) => store.setStatsShot({ shown, mode });

const MOVES = {
  gameplay: [
    ["G1", "Game starts (stickers on)", () => gameStarts()],
    ["G2", "Left wins a game", () => playGame(0)],
    ["G3", "Right wins a game", () => playGame(1)],
    ["G4", "Next set (new names)", () => { setAt = (setAt + 1) % SETS.length; return loadSet(SETS[setAt], setAt === SETS.length - 1 ? [0, 1, 0] : []); }],
    ["G5", "Singles ↔ doubles", () => (store.scoreboard().isDoubles ? loadSet(SETS[setAt], [0, 1, 0]) : stageDoubles())],
    ["G6", "Switch sides", () => store.switchSides()],
    ["G7", "Clear score", () => store.clearScore()],
    ["G8", "Next screen card", null, "card"],
  ],
  playerTv: [
    ["T1", "Both cameras", () => must(playerTvCams.setView("both"))],
    ["T2", "Left camera", () => must(playerTvCams.setView("left"))],
    ["T3", "Right camera", () => must(playerTvCams.setView("right"))],
    ["T4", "Room camera on/off", () => must(playerTvCams.toggleRoom())],
    ["T5", "Stats up: this game", () => stats(true, "game")],
    ["T6", "Stats up: the set", () => stats(true, "set")],
    ["T7", "Stats down", () => stats(false, store.snapshot().statsShot?.mode ?? "game")],
    ["T8", "Left wins a game", () => playGame(0)],
  ],
  bracket: [
    ["K1", "Tour the pages", () => must(director.command({ action: "auto" }))],
    ["K2", "Next page", () => must(director.command({ action: "next" }))],
    ["K3", "Board camera: zoom in", () => must(director.command({ action: "zoom", dir: "in" }))],
    ["K4", "Board camera: pan right", () => must(director.command({ action: "pan", dir: "right" }))],
    ["K5", "Overview", () => must(director.command({ action: "overview" }))],
    ["K6", "Top 8", () => store.setBracketView("top8")],
    ["K7", "Winners side", () => store.setBracketView("winners")],
    ["K8", "Losers side", () => store.setBracketView("losers")],
  ],
  casters: [
    ["B1", "Room camera on/off", () => must(castersCam.toggleRoom())],
    ["B2", "Two ↔ four casters", () => store.setCasters(store.snapshot().casters.length > 2 ? CASTERS.two : CASTERS.four)],
    ["B3", "New casters", () => store.setCasters(store.snapshot().casters[0]?.tag === "Wrenfield" ? CASTERS.two : CASTERS.other)],
  ],
  replay: [
    ["U1", "Next clip", () => { zainith.empty = false; zainith.clip++; sendZainith(); }],
    ["U2", "Bank ↔ last 20", () => { zainith.empty = false; zainith.playing = zainith.playing === "bank" ? "recent" : "bank"; sendZainith(); }],
    ["U3", "Nothing to play", () => { zainith.empty = !zainith.empty; sendZainith(); }],
  ],
  soon: [
    ["S1", "Auto (Starting Soon)", () => must(bairSoon.set({ mode: "auto" }))],
    ["S2", "Be right back", () => must(bairSoon.set({ mode: "brb" }))],
    ["S3", "Thanks for watching", () => must(bairSoon.set({ mode: "thanks" }))],
    ["S4", "Credits", () => must(bairSoon.set({ mode: "credits" }))],
    ["S5", "Break video", () => must(bairSoon.set({ glass: "video" }))],
    ["S6", "Room camera", () => must(bairSoon.set({ glass: "room" }))],
    ["S7", "Its own screen", () => must(bairSoon.set({ glass: "cards" }))],
    ["S8", "The next item", () => must(bairSoon.showItem({ list: "screen", id: nextSoon("screen") }))],
    ["S9", "The next line", () => must(bairSoon.showItem({ list: "lines", id: nextSoon("lines") }))],
    ["S10", "Hold ↔ auto-scroll", () => {
      const auto = !bairSoon.snapshot().screen.auto;
      for (const list of ["screen", "lines", "credits"]) must(bairSoon.setList({ list, auto }));
    }],
    ["S11", "Jump to the last credit", () => must(bairSoon.showItem({ list: "credits", id: bairSoon.snapshot().credits.items.at(-1).id }))],
    ["S12", "The video, once", () => must(bairSoon.setVideo({ loop: false, show: true }))],
    ["S13", "The video ends", () => obs.endMedia(SOON_VIDEO)],
  ],
  den: [],
};
/** The row after the one up. */
function nextSoon(list) {
  const { items, at } = bairSoon.snapshot()[list];
  return items[(items.findIndex((i) => i.id === at) + 1) % items.length].id;
}
// The channel changes, numbered as the wall's tapes: C3 is CH 3.
const CHANNEL_MOVES = CHANNELS.map((c) => [`C${c.ch}`, c.label, () => must(bairChannels.change(c.id))]);

const runs = new Map([...Object.values(MOVES).flat(), ...CHANNEL_MOVES].filter(([, , run]) => run).map(([id, , run]) => [id, run]));
const list = (moves) => moves.map(([id, label, , page]) => ({ id, label, ...(page ? { page } : {}) }));
const SCENES = CHANNELS.map((c) => ({ id: c.id, label: c.label, scene: c.scene, camera: c.camera, moves: list(MOVES[c.id] ?? []) }));

app.post("/showcase/move", async (req, res) => {
  const run = runs.get(String(req.body?.id ?? ""));
  if (!run) return res.status(404).json({ ok: false, error: `No move "${req.body?.id}"` });
  try {
    await run();
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: err.message });
  }
});
/** A tab on the showcase: a cut straight to that scene, as OBS's own scene buttons do. */
app.post("/showcase/cut", async (req, res) => {
  const c = CHANNELS.find((x) => x.id === req.body?.id);
  if (!c) return res.status(404).json({ ok: false, error: `No scene "${req.body?.id}"` });
  if (bairChannels.snapshot().moving) return res.json({ ok: false, error: "The camera is moving" });
  await obs.switchScene(c.scene, "Cut");
  res.json({ ok: true });
});

showcase.on("connection", (socket) => {
  socket.emit("hello", {
    sources: { GAMEPLAY_CAMS, PLAYER_TV_CAMS, ROOM_CAM, SOON_VIDEO }, scenes: SCENES, channels: list(CHANNEL_MOVES), ...obs.state(), channel: bairChannels.snapshot() });
});

// ── Staging ───────────────────────────────────────────────────────────────────

(async () => {
  const ev = await ctx.event.loadEvent(EVENT, { kind: "singles" });
  if (!ev.ok) throw new Error(`loading the event: ${ev.error}`);
  bracketFeed.start();
  director.start();
  playerStats.start();
  store.setTournament({ ...store.snapshot().tournament, timezone: "America/Denver" });
  store.setCasters(CASTERS.two);
  store.setBracketView("top8");
  await loadSet(SETS[setAt], [0, 1, 0]);
  // SHINEY's rows: the longest text its fit allows beside short ones, with and without a picture.
  const picture = bairSoon.snapshot().screen.items.find((i) => i.image?.name === "sponsor").image;
  for (const item of [
    { heading: "Friendlies open", body: ["Setups 5 to 8 until 7:00 PM", "Ask a TO to join"] },
    { heading: "The Park", body: ["Food and drinks at the front desk", "Show your venue pass for 10% off"], image: picture, seconds: 20 },
    { heading: "Before your set", body: ["Check in with a TO when your name is called. Three minutes late is a game, eight is the set.",
      "Bring your own controller and unplug it when you leave the setup.", "Winners report the score at the desk before starting friendlies."] },
    { heading: "", body: ["Wi-Fi: ThePark-Guest", "Password: Bair2026"], image: picture },
  ]) must(bairSoon.saveItem({ list: "screen", ...item }));
  for (const text of ["Venue: The Park Arcade, Lehi, UT", "Sponsor: The Park Arcade", "Follow @bairnecessities"]) must(bairSoon.saveItem({ list: "lines", text }));
  for (const [role, ...names] of [["Commentary", "Rivet", "Oatmeal"], ["Bracket", "Thistle"], ["Production", "Juniper", "Wrenfield"], ["", "Thank you for coming"]]) {
    must(bairSoon.saveItem({ list: "credits", role, names }));
  }
  sendZainith();
  gameplayCams.start();
  playerTvCams.start();
  castersCam.start();
  bairChannels.start();
  bairSoon.start();
  obs.connect();
  console.log(`[showcase] Open http://localhost:${PORT}/`);
})().catch((err) => {
  console.error(`[showcase] ${err.stack ?? err.message}`);
  process.exit(1);
});
