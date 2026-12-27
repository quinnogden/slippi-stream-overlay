/**
 * files.js — the games a Wii played while nobody was reading its folder (the
 * app was off, or starting again), and what time says about which games go
 * together.
 *
 * More than GAP_MS between the end of one game and the start of the next is
 * other people, or the same ones on another set. Less says nothing: a set's
 * next game and the next set's first both come within a minute or two.
 * (Measured on this stream's files: 177 gaps inside sets, the longest 2.3
 * minutes. docs/superpowers/specs/2026-12-23-side-setup-design.md)
 *
 * Over MISSED_MS inside a set is room for a game nobody saw: past any real
 * break, and with a middle game taken out of 19 real sets' it catches 18, where
 * GAP_MS caught 13.
 */

const fs = require("fs");
const path = require("path");
const { resolveCharacter } = require("../char_map");
const { isFinished, readReplay, recentFiles } = require("../replays/slp-file");
const { sidesOf } = require("./match");

const GAP_MS = 3 * 60000;
const MISSED_MS = 2.5 * 60000;

/**
 * What a finished replay says, as plain data: the half of readGame() that takes
 * a quarter to half a second, for the replay worker (set-stats/worker.js).
 * `said`: what it would have printed; a worker's own lines never reach the log file.
 * @returns {{ ok: true, info: object, handwarmer: boolean, winnerPort: number|null, endMs: number, said: string[] } | { ok: false, error: string }}
 */
function gameFacts(file) {
  const info = readReplay(file);
  if (!info.ok) return info;
  try {
    const { SlippiGame } = require("../slippi").slippi();
    const { pickWinner } = require("../game-source");
    const { wasHandwarmer } = require("../handwarmer");
    const slp = new SlippiGame(file);
    const end = slp.getGameEnd();
    if (!end) return { ok: false, error: "it has no end" };
    const said = [];
    const handwarmer = wasHandwarmer(slp, (line) => said.push(line));
    const winnerPort = pickWinner(end, slp.getSettings(), handwarmer, () => slp.getLatestFrame(), () => {});
    return { ok: true, info, handwarmer, winnerPort, endMs: fs.statSync(file).mtimeMs, said };
  } catch (err) {
    return { ok: false, error: `couldn't read ${path.basename(file)}: ${err.message}` };
  }
}

/**
 * A finished replay, singles or doubles, as the store keeps a game once
 * `seatOf` says where each port sits.
 * @param {string} file
 * @param {ReturnType<typeof gameFacts>} [facts] — read already, by the worker; else it's read here, and everything waits for it
 * @returns {{ ok: true, file, startMs, endMs, handwarmer: boolean, winnerPort: number|null,
 *             ports: Array (match.js), game: (seatOf: (port: number) => { side: 0|1, slot: number }) => object } | { ok: false, error: string }}
 */
function readGame(file, facts = gameFacts(file)) {
  if (!facts.ok) return facts;
  const { info, handwarmer, winnerPort, endMs } = facts;
  const characterOf = (p) => resolveCharacter(p.characterId, p.costume);
  const ports = sidesOf(info.players.map((p) => ({ port: p.port, name: characterOf(p)?.display ?? null, skin: p.costume, teamId: p.teamId, tag: p.tag })));
  if (!ports) return { ok: false, error: "it isn't a singles or doubles game" };
  for (const line of facts.said) console.log(line);
  return {
    ok: true, file, startMs: info.startMs, endMs, handwarmer, winnerPort, ports,
    game(seatOf) {
      const characters = [[], []];
      const players = [[], []];
      const teamIds = [null, null];
      for (const p of info.players) {
        const c = characterOf(p);
        const { side, slot } = seatOf(p.port);
        characters[side][slot] = { codename: c.codename, name: c.display, skin: p.costume };
        players[side][slot] = { port: p.port, characterId: p.characterId, costume: p.costume, ...(p.tag && { tag: p.tag }) };
        teamIds[side] = p.teamId;
      }
      return { winnerSide: seatOf(winnerPort).side, characters,
        replay: { file, startMs: info.startMs, lastFrame: info.lastFrame, stageId: info.stageId, players, teamIds } };
    },
  };
}

/** The files written after `file` in its folder, oldest first, without the ones in `known`. */
function filesAfter(file, known = []) {
  const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (at == null) return [];
  const skip = new Set([file, ...known].map((f) => path.resolve(f)));
  return recentFiles(path.dirname(file)).filter((f) => f.mtimeMs > at && !skip.has(path.resolve(f.file))).map((f) => f.file).reverse();
}

/** When a list of the store's games ended, by the last one's replay (pauses not counted), or null. */
function endOf(games) {
  const r = games.at(-1)?.replay;
  return r?.startMs != null && r.lastFrame != null ? r.startMs + ((r.lastFrame + 123) / 60) * 1000 : null;
}

module.exports = { GAP_MS, MISSED_MS, gameFacts, readGame, filesAfter, endOf, isFinished, recentFiles };
