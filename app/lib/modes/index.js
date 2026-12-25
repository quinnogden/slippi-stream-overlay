/**
 * Game-mode dispatch, and the port map's link to the scoreboard.
 *
 * Every game start lands here: decide singles / doubles, resolve which side
 * each port plays for (lib/ports/port-map.js), and write the live characters
 * into the store. Game end (game-end.js) reads the winner's side from the same
 * map — at game end, not at game start, so a correction made during the game
 * (a port swap, a set loaded late) decides who gets the point.
 *
 * The store tells this module when the scoreboard moves under a live game:
 *   set-loaded     → the port map belongs to the previous set: clear it, and
 *                    re-detect now if a game is running
 *   sides-switched → flip the map; the store already moved the characters
 *
 * A game belongs to the set on the scoreboard when it ends — its point, its
 * characters and its .slp — so a set loaded during game 1 gets game 1. A game
 * that ends while a load from start.gg is still in flight (the event service
 * re-reading the set, `loadingSet`) is held until the load lands, then
 * recorded on the set it brought, against its re-detected ports — not on the
 * set being replaced. A hold ends at HOLD_MAX_MS, or at the next game's start,
 * whichever comes first.
 */

const { resolveCharacter } = require("../char_map");
const { activePlayers, isDoubles } = require("../players");
const { createSingles } = require("./singles");
const { createDoubles } = require("./doubles");
const { createGameEnd } = require("./game-end");

/** The longest a game end waits for a set load in flight: start.gg's timeout and its keyless fallback's, and some. */
const HOLD_MAX_MS = 30000;

/** @param {object} ctx — { store, portMap, io, state, event?, handsOff? } (event: lib/event/event-service.js;
 *   handsOff: lib/hands-off/, told of each game as it starts and ends) */
function createModes(ctx) {
  const { store, portMap, io, state } = ctx;

  const singles = createSingles(ctx);
  const doubles = createDoubles(ctx);
  const { onGameEnd: endGame } = createGameEnd(ctx);

  let held = null; // { result, timer } — a game end waiting for a set load to land
  let earlierAsked = false; // the dock is asking about games scored before the ports were put right

  /** Called by the game source when a game ends. */
  function onGameEnd(result) {
    releaseHeld();
    const loader = ctx.event;
    if (!loader?.loadingSet) return finish(result);
    console.log("[bridge] Game over while a set is loading — it goes on that set once the load lands");
    const timer = setTimeout(releaseHeld, HOLD_MAX_MS);
    timer.unref?.();
    held = { result, timer };
    loader.on("set-load-settled", loadSettled);
    return undefined;
  }

  /** A set load landed: this scoreboard's, unless its own is still out. */
  function loadSettled() {
    if (!ctx.event?.loadingSet) releaseHeld();
  }

  /** Record it, and tell hands-off sets (lib/hands-off/) what was on the scoreboard. */
  function finish(result) {
    endGame(result);
    ctx.handsOff?.gameOver(result);
  }

  /** The held game end, recorded now (the load landed, timed out, or the next game is starting). */
  function releaseHeld() {
    if (!held) return;
    const { result, timer } = held;
    held = null;
    clearTimeout(timer);
    ctx.event?.off("set-load-settled", loadSettled);
    // Released from a timer or the event service's event: a throw here would end the app or the load.
    try {
      finish(result);
    } catch (err) {
      console.error(`[bridge] Recording the held game failed: ${err?.stack ?? err}`);
    }
  }

  /**
   * What each side's players are expected to be playing.
   *
   * Mid-set, the last game that recorded characters — a port change between
   * games is matched against what each side just played. At the start of a set
   * (or on a re-detect, `mainsOnly`) the players' DB mains, prefilled on load.
   * @returns {Array<Array<{ name: string, skin?: number }|null>>}
   */
  function referenceChars({ mainsOnly = false } = {}) {
    const sb = store.scoreboard();
    if (!mainsOnly) {
      const last = [...sb.games].reverse().find((g) => Array.isArray(g.characters));
      if (last) return [0, 1].map((i) => (last.characters[i] ?? []).map((c) => (c ? { name: c.name, skin: c.skin } : null)));
    }
    return sb.sides.map((side) => side.players.map((p) => p.main ?? null));
  }

  /**
   * Doubles needs 4 Slippi teams-mode players and a doubles scoreboard — a
   * doubles set, or the dock's toggle — or no start.gg set at all.
   */
  function isDoublesGame(rawPlayers) {
    if (!isDoubles(rawPlayers)) return false;
    const sb = store.scoreboard();
    if (sb.crew) return false; // crew battles are singles
    return sb.isDoubles || !sb.setId;
  }

  /**
   * Resolve the ports for a game and push it to the store + overlays.
   * @param {Array} sorted — active players, ascending by port
   * @param {{ mainsOnly?: boolean }} [opts]
   * @returns {{ mode: "singles"|"doubles", method: string }}
   */
  function applyGame(sorted, opts = {}) {
    const doublesGame = isDoublesGame(sorted);
    const { method } = portMap.resolve({
      players: sorted,
      doubles: doublesGame,
      refs: referenceChars(opts),
      resolveChar: resolveCharacter,
    });
    if (doublesGame) {
      console.log("[bridge] Doubles game detected");
      // No set loaded: the game's shape decides, and the dock's toggle follows.
      store.setDoubles(true);
      doubles.apply(sorted);
    } else {
      singles.apply(sorted);
    }
    return { mode: doublesGame ? "doubles" : "singles", method };
  }

  /**
   * Called by the game source when a new game starts.
   * @param {Array} rawPlayers — from slippi-js getSettings()
   */
  function onGameStart(rawPlayers) {
    releaseHeld(); // the last game is recorded before this one takes the ports
    state.clipsThisGame = 0;

    const sorted = activePlayers(rawPlayers).sort((a, b) => a.playerIndex - b.playerIndex);
    if (sorted.length < 2) {
      console.warn("[bridge] Fewer than 2 players found; skipping game start");
      return;
    }
    // Kept so a re-detect or port swap can re-run against the same input;
    // currentGameState.players drops characterId and teamId.
    state.currentRawPlayers = sorted;
    ctx.handsOff?.beforeGame(sorted); // the last set may have to make way for this game
    applyGame(sorted);
    ctx.handsOff?.gameStarted(sorted);

    // A crew game's result can only be applied to whoever was sent in, so a
    // side with nobody is said while there's still time to pick them.
    const crew = store.scoreboard().crew;
    const unpicked = crew ? [0, 1].filter((i) => crew.active[i] == null).map((i) => crew.teams[i].name) : [];
    if (unpicked.length) {
      io.emit("crew_notice", { ok: false, text: `Game started — nobody sent in for ${unpicked.join(" or ")}. Pick them before it ends` });
    }
  }

  /** The live game's ports in the dock's terms. */
  function portSummary() {
    const sb = store.scoreboard();
    return portMap.info().ports.map((p) => {
      const pl = sb.sides[p.side]?.players[p.slot];
      return { ...p, name: pl ? [pl.prefix, pl.tag].filter(Boolean).join(" ") || null : null };
    });
  }

  /** This set's Slippi games (their indexes) scored with every port on the other side from now. */
  function scoredOtherWay() {
    return store.scoreboard().games.flatMap((g, i) => {
      const ports = (g.replay?.players ?? []).flatMap((list, side) => list.filter(Boolean).map((p) => ({ side, now: portMap.sideOf(p.port) })));
      return ports.length && ports.every((p) => p.now === 1 - p.side) ? [i] : [];
    });
  }

  /**
   * For control_status: the mapping and the heuristic that chose it, and the
   * games (indexes) the dock asks about, until settleEarlier() answers.
   */
  function portInfo() {
    return { method: portMap.method ?? "positional", ports: portSummary(), earlier: earlierAsked ? scoredOtherWay() : [] };
  }

  /**
   * The operator's answer about the games scored before they put the ports
   * right: those were wrong too (`move`), or the players changed ports since.
   * @returns {{ ok: true, undo: string|null }}
   */
  function settleEarlier(move) {
    const games = scoredOtherWay();
    earlierAsked = false;
    return { ok: true, undo: move ? store.undoable(() => store.flipGames(games)) : null };
  }

  /**
   * Re-derive the mapping from scratch against the players' mains, on operator
   * demand (↻ Re-detect) or because a new set was loaded mid-game.
   *
   * Requires a live game: with none there is nothing to re-apply, and the next
   * game start resolves from a clear map on its own.
   * @param {string} [reason]
   */
  function reresolvePorts(reason = "Operator pressed Re-detect Players") {
    const sorted = state.currentRawPlayers;
    if (!sorted || !state.currentGameState) {
      return { ok: false, error: "No game in progress — the next game start will re-derive on its own" };
    }
    portMap.reset(reason);
    const { mode, method } = applyGame(sorted, { mainsOnly: true });
    const ports = portSummary();
    const summary = ports.map((p) => `P${p.port + 1}→${p.side === 0 ? "L" : "R"}${p.name ? ` ${p.name}` : ""}`).join(", ");
    console.log(`[bridge] Re-detected ports (${mode}, ${method}): ${summary}`);
    earlierAsked = method === "character";
    return { ok: true, mode, method, ports, summary };
  }

  /**
   * The operator says the ports are the wrong way round (Ctrl+Shift+S, ⇄).
   * The scoreboard stays put; the live characters and colours move, and the
   * rest of the set keeps the corrected mapping.
   */
  function swapPorts() {
    if (!flipPorts("manual")) {
      console.log("[bridge] Nothing to swap yet — no port mapping established");
      return { ok: false, error: "No port mapping yet" };
    }
    earlierAsked = true;
    return { ok: true };
  }

  /** Every port to the other side, the live characters with it. @returns {boolean} false: there's no mapping yet */
  function flipPorts(method = "character") {
    if (!portMap.flip(method)) return false;
    if (state.currentRawPlayers && state.currentGameState) (state.currentGameState.isDoubles ? doubles : singles).apply(state.currentRawPlayers);
    return true;
  }

  store.on("set-loaded", ({ keepPorts }) => {
    earlierAsked = false;
    if (keepPorts) {
      // The game being played got a name: each port still plays for its side.
      portMap.settle("character");
      if (state.currentGameState) (state.currentGameState.isDoubles ? doubles : singles).apply(state.currentRawPlayers);
      return;
    }
    portMap.reset("A new set was loaded");
    if (state.currentGameState) reresolvePorts("A new set was loaded mid-game");
    earlierAsked = false;
  });

  store.on("sides-switched", () => {
    portMap.flip();
    const game = state.currentGameState;
    if (!game) return;
    for (const p of Object.values(game.players)) {
      p.side = portMap.sideOf(p.playerIndex) ?? 1 - p.side;
      p.teamNum = p.side + 1;
    }
    io.emit("slippi_game_start", game);
  });

  return { onGameStart, onGameEnd, reresolvePorts, swapPorts, flipPorts, settleEarlier, portInfo };
}

module.exports = { createModes };
