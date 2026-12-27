/**
 * One setup's own half of the app (lib/setups/setups.js): its scoreboard, ports
 * and live game, and one each of the modules that work on them. The other half
 * (start.gg, the player DB, the replays, OBS) is `shared`: there's one, for all.
 *
 * Main is made in two steps, because the shared half is built on its
 * scoreboard: beginSetup(), then finishSetup() once `shared` is there. Any
 * other is addSide(), and goes again with stopSide().
 *
 * A setup, once finished:
 *   id, name, folder        folder: null is the app's own SLP_FOLDER (Main)
 *   station, tracking       its start.gg station (or null); whether its games are followed (false: a friendlies setup)
 *   player                  our own player draws its games, not the Launcher's mirror (lib/console/players.js)
 *   store, persist, state, portMap
 *   ctx                     what each of its modules was given
 *   source                  its game folder, watched
 *   modes, portInfo, handsOff, playerStats, setStats, autoReport
 *   report(own?), startSet(), swapPorts(), setTracking(on)
 *   start()
 */

const path = require("path");
const { createState } = require("../state");
const { PortMap } = require("../ports/port-map");
const { createPersist } = require("../scoreboard/persist");
const { createFolderSource } = require("../game-source");
const { createModes } = require("../modes");
const { createMainsLearning } = require("../players/mains-learning");
const { createHandsOff } = require("../hands-off");
const { createPlayerStats } = require("../stats");
const { createSetStats } = require("../set-stats");
const { createReportSet } = require("../server/report-set");
const { createStartSet } = require("../server/start-set");
const { createAutoReport } = require("../server/auto-report");
const { SideStore } = require("./side-store");
const { MAIN } = require("./setups");

/** Where a setup keeps a file: Main's have the names they always had. */
const fileOf = (dataDir, id, name) => {
  const { name: base, ext } = path.parse(name);
  return path.join(dataDir, id === MAIN ? name : `${base}-${id}${ext}`);
};

/**
 * Combos looked for only while this Wii is on stream by itself. What was played before
 * it came on is passed over, or an old kill would be clipped as if it had
 * just happened.
 */
function clipsWhile(onStream, detector) {
  let missed = false;
  return {
    isEnabled() {
      if (!onStream()) missed = true;
      return onStream() && detector.isEnabled();
    },
    reset() { missed = false; detector.reset(); },
    scan(game) {
      const hits = detector.scan(game);
      if (!missed) return hits;
      missed = false;
      return [];
    },
  };
}

/**
 * The scoreboard, as it was saved, and nothing that uses it yet.
 * @param {{ id: string, name: string, folder?: string|null, station?: number|null, tracking?: boolean, player?: boolean, store: object, dataDir: string }} o
 */
function beginSetup({ id, name, folder = null, station = null, tracking = true, player = false, store, dataDir }) {
  const persist = createPersist(store, fileOf(dataDir, id, "live-state.json"));
  if (persist.restore()) console.log(`[bridge] Restored ${id === MAIN ? "the" : `${name}'s`} scoreboard from data/${path.basename(fileOf(dataDir, id, "live-state.json"))}`);
  persist.start();
  store.setFriendlies(!tracking);
  return { id, name, folder, station, tracking, player, store, persist, state: createState(), portMap: new PortMap() };
}

/**
 * The modules that work on it, in the order their listeners have to run.
 *
 * A Wii in the background only has its games and its score followed (and its
 * set named, reported and its replays kept, by hands-off sets). Stats, ratings,
 * the popup and clips are for the one on stream by itself: `onStream`.
 *
 * @param {object} setup — beginSetup()'s, already in the list
 * @param {object} shared — { config, dataDir, setups, channel, event, playerDb, startgg, newDetector(), lucky,
 *   histories, statsParts, … } and four made after Main, so read when used: refresh() (the dock's status), replays, bracketOps, clipRecorder
 */
function finishSetup(setup, shared) {
  const { id, store, state, portMap } = setup;
  const main = id === MAIN;
  const onStream = () => shared.setups.alone(setup);
  const { config, event, playerDb, startgg, channel, dataDir } = shared;
  const io = { emit: channel.emitterFor(id), pages: channel.pages };
  const refresh = () => shared.refresh();
  const ctx = { ...shared, id, store, state, portMap, io, event: main ? event : event.deskFor(store) };

  const tag = main ? "" : ` ${id}`;
  // What each player played, into the player DB once their set is over.
  const mainsLearning = createMainsLearning({ store, playerDb });
  // Hands-off sets see each game through modes before it's put on the scoreboard, and after.
  const handsOff = ctx.handsOff = createHandsOff(ctx, {
    file: fileOf(dataDir, id, "hands-off.json"), trialFile: fileOf(dataDir, id, "hands-off-trial.jsonl"),
    log: (m) => console.log(`[hands-off${tag}] ${m}`),
  });
  // modes subscribes to the store's set-loaded / sides-switched, and the dock shows its port map.
  const modes = createModes(ctx);

  // The live games. Main's folder is SLP_FOLDER, whatever the dock's Settings
  // makes it (or the app's own Wii link's, once that's on). Combos are looked for
  // in whichever is on stream, which is the one the clip feed shows (on-air.js).
  const source = state.source = createFolderSource(main ? config : { get SLP_FOLDER() { return setup.folder; } }, clipsWhile(onStream, shared.newDetector()));

  if (!setup.tracking) source.setPaused(true);

  const playerStats = createPlayerStats(ctx, { lucky: shared.lucky, history: shared.histories, prewarm: main, shown: onStream(), log: (m) => console.log(`[stats${tag}] ${m}`) });
  // The stats popup: each game's replay read into the set's stats, and when it's up.
  const setStats = createSetStats(ctx, { playerStats, parts: shared.statsParts, shown: onStream() });
  const followAir = () => { playerStats.setShown(onStream()); setStats.setShown(onStream()); };
  shared.setups.on("on-air", followAir);

  const reportSet = createReportSet(ctx, refresh);
  const starter = createStartSet(ctx, refresh);

  // A reported set changes the bracket (the picker, the next sets' entrants) and
  // the side panel's stats (both players' runs, their head-to-head, the event's
  // finished sets), so both reload after it. The bracket shows it at once and
  // re-reads as start.gg catches up (event-service afterAction). And the set is
  // over, so what its players played is learned, and its replays are bundled
  // and queued for LuckyStats.
  // Each follow-up runs on its own: the report is already on start.gg, and one
  // that threw would read as a failed report, so the operator would send it again.
  // `own`: a set hands-off sets report from their waiting list, in a store of its own.
  async function report(own = store) {
    const was = own.scoreboard();
    const { liveScore } = shared; // none in a test's
    const send = async (waited = false) => (waited && resultOf(own.scoreboard()) !== resultOf(was)
      ? { ok: false, error: "The scoreboard changed" } : reportSet.reportCurrentSet(own));
    const result = await (liveScore && was.setId ? liveScore.reporting(was.setId, send) : send());
    if (!result.ok) return result;
    // The next set may be on the scoreboard by now: what follows is about the one reported.
    const now = own.scoreboard();
    const sb = String(now.setId) === result.setId ? now : { ...was, reported: result.scores };
    const after = {
      "learning mains": () => mainsLearning.commit(sb, "reported"),
      "bundling the replays": () => shared.replays.onSetReported(sb),
      "reloading the stats": () => playerStats.onSetReported(),
      "showing it in the bracket": () => event.afterAction(result.setId, { state: 3, winnerId: result.winnerId, scores: result.scores }, result.sets),
      "telling the dock": () => own === store && io.emit("set_reported", { setId: result.setId }),
      "remembering how to take it back": () => handsOff.onReported(sb),
    };
    for (const [what, run] of Object.entries(after)) {
      try { run(); } catch (err) { console.error(`[bridge] Set reported, but ${what} failed: ${err?.stack ?? err}`); }
    }
    return result;
  }

  async function startSet() {
    const result = await starter.startCurrentSet();
    if (result.ok) event.afterAction(result.setId, { state: 2, startedAt: Math.floor(Date.now() / 1000) });
    return result;
  }

  // Auto-report (the dock's switch of that name): a set's first Slippi game starts
  // it on start.gg, and the game that wins it reports it after a countdown in
  // the dock; the Scoreboard's Report goes through it too, so a press by hand calls
  // the countdown off.
  const autoReport = createAutoReport({ store, startgg, reportCurrentSet: report, startCurrentSet: startSet, emit: io.emit, handsOff });

  source.on("game-start", modes.onGameStart);
  source.on("game-start", setStats.onGameStart);
  source.on("game-end", modes.onGameEnd);
  source.on("highlight", (h) => shared.clipRecorder?.onHighlight(h, setup));

  return Object.assign(setup, {
    ctx, source, modes, portInfo: modes.portInfo, handsOff, playerStats, setStats, autoReport, report, startSet,
    /** The ports are the wrong way round. */
    swapPorts() {
      const result = modes.swapPorts();
      refresh();
      return result;
    },
    /**
     * Follow this Wii's games, or make it a friendlies setup: a picture that can go on stream,
     * with nothing scored, named, reported, looked up or clipped. What's on its scoreboard comes off.
     */
    setTracking(on) {
      setup.tracking = on;
      source.setPaused(!on);
      if (!on) {
        if (state.currentGameState) {
          state.currentGameState = null;
          io.emit("slippi_game_end", { winner: null });
        }
        handsOff.standAside();
      } else handsOff.lookAhead();
      store.setFriendlies(!on);
      refresh();
    },
    /** What it does outside its own modules, undone (stopSide). */
    leave() { shared.setups.off("on-air", followAir); },
    start() {
      const { bracketOps, replays } = shared;
      const nick = () => path.basename(source.folder() ?? "").toLowerCase(); // the folder's name is the Wii's
      const calling = () => shared.wiiNetwork?.wiis().find((w) => String(w.nick ?? "").toLowerCase() === nick()) ?? null;
      handsOff.start({ marked: bracketOps.markedByHand, flipPorts: modes.flipPorts, autoReport, replays, report, source, calling, reset: (setId) => bracketOps.act({ action: "reset", setId }) });
      playerStats.start();
      setStats.start();
    },
  });
}

/** The set and who won each game: what a report would say. */
const resultOf = (sb) => JSON.stringify([sb.setId, sb.games.map((g) => sb.sides[g.winnerSide]?.entrantId)]);

/** Another Wii beside Main, running. Its saved set comes back with it. */
function addSide({ id, name, folder, station, tracking, player }, shared) {
  const { setups, dataDir } = shared;
  const store = new SideStore(setups.main.store);
  const setup = setups.add(beginSetup({ id, name, folder, station, tracking, player, store, dataDir }));
  finishSetup(setup, shared).start();
  return setup;
}

/** A side that was taken off the list (setups.remove): nothing of it runs on. Its files stay. */
function stopSide(setup) {
  setup.leave();
  setup.source.stop();
  setup.autoReport.cancel(`${setup.name} was turned off`);
  setup.handsOff.stop();
  setup.playerStats.stop();
  setup.setStats.stop();
  setup.ctx.event.close();
  setup.store.close();
  if (setup.persist.pending) setup.persist.saveNow();
}

module.exports = { beginSetup, finishSetup, addSide, stopSide, clipsWhile };
