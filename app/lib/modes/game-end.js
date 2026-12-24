/**
 * Game end — shared by singles and doubles.
 *
 * The winner's side is read from the port map *now*, not from game start, so
 * anything corrected during the game (a port swap, a set loaded late and
 * re-detected) decides who gets the point.
 *
 * The game goes into the store's game list with the characters each side
 * played: the score is derived from that list, the report sends it, and the
 * next game's port resolution matches against it.
 *
 * Each recorded game also keeps which .slp it is and which port played in
 * which slot of each side (`replay`), so the set's replays can be bundled
 * with their context afterwards (lib/replays/). Read from the port map at
 * game end, the same moment that decides the winner.
 *
 * Hands-off sets (lib/hands-off/) can keep a game off the scoreboard: a
 * friendly after a set, or one whose set it's asking about.
 *
 * In a crew battle the same checks decide the winner, and the result moves
 * stocks instead (store.crewApplyGame). Whatever isn't applied — a handwarmer,
 * a side with nobody sent in — is said in the dock (`crew_notice`), since the
 * operator then fixes the stocks by hand.
 */

const { tagOf } = require("../replays/slp-file");

function createGameEnd(ctx) {
  const { store, portMap, io, state } = ctx;

  /** [[left players' characters], [right players' characters]], by slot. */
  function charactersBySide(game) {
    const out = [[], []];
    for (const p of Object.values(game?.players ?? {})) {
      const side = portMap.sideOf(p.playerIndex) ?? p.side;
      if ((side !== 0 && side !== 1) || !p.codename) continue;
      out[side][portMap.slotOf(p.playerIndex)] = { codename: p.codename, name: p.display, skin: p.costumeIndex };
    }
    return out.map((list) => Array.from(list, (c) => c ?? null));
  }

  /**
   * The game's replay, in the store's terms: the file, and each side's ports
   * by slot with what each port played (Slippi's character id and costume) and
   * the name tag it played under. The tag only says who it is: nothing draws it.
   * @param {{ file?: string, startMs?: number, lastFrame?: number|null, stageId?: number|null }|undefined} src
   * @returns {object|null}
   */
  function replayOf(src) {
    if (!src?.file) return null;
    const raw = new Map((state.currentRawPlayers ?? []).map((p) => [p.playerIndex, p]));
    const players = [[], []];
    const teamIds = [null, null];
    for (const { port, side, slot } of portMap.info().ports) {
      if (side !== 0 && side !== 1) continue;
      const p = raw.get(port);
      players[side][slot] = { port, characterId: p?.characterId ?? null, costume: p?.characterColor ?? 0, ...tagOf(p) };
      if (p?.teamId != null) teamIds[side] = p.teamId;
    }
    return {
      file: src.file,
      startMs: src.startMs ?? null,
      lastFrame: src.lastFrame ?? null,
      stageId: src.stageId ?? null,
      players: players.map((list) => Array.from(list, (x) => x ?? null)),
      teamIds,
    };
  }

  /** A crew game that changed no stocks, said in the dock. */
  function crewNotice(text) {
    if (store.isCrew()) io.emit("crew_notice", { ok: false, text });
  }

  /**
   * @param {{ winnerPlayerIndex: number|null, isHandwarmer: boolean, stocks?: Object<number, number>, replay?: object }} event
   */
  function onGameEnd({ winnerPlayerIndex, isHandwarmer, stocks = {}, replay }) {
    const game = state.currentGameState;
    state.currentGameState = null;

    if (isHandwarmer) {
      console.log("[bridge] Handwarmer detected — no game recorded.");
      crewNotice("Handwarmer — no stocks changed. Fix them by hand if it was a real game");
      // Still announced: the game is over, and the overlay channel stops
      // replaying it to sources that connect later.
      io.emit("slippi_game_end", { winner: null, handwarmer: true });
      return;
    }
    if (winnerPlayerIndex == null || winnerPlayerIndex < 0) {
      console.log("[bridge] Game ended with no winner (a tie, a double KO, or no contest).");
      crewNotice("Game ended with no winner — no stocks changed");
      io.emit("slippi_game_end", { winner: null });
      return;
    }

    const winnerSide = portMap.sideOf(winnerPlayerIndex) ?? game?.players?.[winnerPlayerIndex]?.side ?? null;
    if (winnerSide !== 0 && winnerSide !== 1) {
      console.warn(`[bridge] Winner port ${winnerPlayerIndex + 1} isn't mapped to a side; no game recorded`);
      crewNotice(`Winner's port ${winnerPlayerIndex + 1} isn't mapped to a side — no stocks changed`);
      io.emit("slippi_game_end", { winner: null });
      return;
    }

    if (store.isCrew()) {
      const r = store.crewApplyGame({
        winnerSide, winnerStocks: stocks[winnerPlayerIndex] ?? null, characters: charactersBySide(game),
      });
      if (r.applied) {
        console.log(`[crew] ${r.winner.tag} beats ${r.loser.tag} — ${r.winner.tag} stays in on ${r.winner.stocks} (carried ${r.carried})`);
      } else {
        console.log(`[crew] ${r.reason} — no stocks changed`);
        crewNotice(`${r.reason} — no stocks changed`);
      }
      io.emit("slippi_game_end", { winner: winnerSide + 1 });
      return;
    }

    const played = { winnerSide, characters: charactersBySide(game), replay: replayOf(replay) };
    // A friendly, or a game played while the app is asking whose it is: hands-off sets keep it.
    if (ctx.handsOff?.takeGame(played)) {
      io.emit("slippi_game_end", { winner: winnerSide + 1 });
      return;
    }
    store.recordGame(played);
    console.log(`[bridge] Game over — ${winnerSide === 0 ? "left" : "right"} side wins (port ${winnerPlayerIndex + 1})`);
    io.emit("slippi_game_end", { winner: winnerSide + 1 });
  }

  return { onGameEnd };
}

module.exports = { createGameEnd };
