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
 */

const fs = require("fs");
const path = require("path");
const { resolveCharacter } = require("../char_map");
const { isFinished, readReplay, recentFiles } = require("../replays/slp-file");

const GAP_MS = 3 * 60000;

/**
 * A finished singles replay, as the store keeps a game once `sideOf` says whose
 * each port is.
 * @returns {{ ok: true, file, startMs, endMs, handwarmer: boolean, winnerPort: number|null,
 *             ports: Array<{ port, name, skin }>, game: (sideOf: (port: number) => 0|1) => object } | { ok: false, error: string }}
 */
function readGame(file) {
  const info = readReplay(file);
  if (!info.ok) return info;
  if (info.players.length !== 2) return { ok: false, error: "it isn't a singles game" };
  try {
    const { SlippiGame } = require("../slippi").slippi();
    const { pickWinner } = require("../game-source");
    const { wasHandwarmer } = require("../handwarmer");
    const slp = new SlippiGame(file);
    const end = slp.getGameEnd();
    if (!end) return { ok: false, error: "it has no end" };
    const handwarmer = wasHandwarmer(slp);
    const winnerPort = pickWinner(end, slp.getSettings(), handwarmer, () => slp.getLatestFrame(), () => {});
    const characterOf = (p) => resolveCharacter(p.characterId, p.costume);
    return {
      ok: true, file, startMs: info.startMs, endMs: fs.statSync(file).mtimeMs, handwarmer, winnerPort,
      ports: info.players.map((p) => ({ port: p.port, name: characterOf(p)?.display ?? null, skin: p.costume })),
      game(sideOf) {
        const characters = [[], []];
        const players = [[], []];
        for (const p of info.players) {
          const c = characterOf(p);
          characters[sideOf(p.port)][0] = c ? { codename: c.codename, name: c.display, skin: p.costume } : null;
          players[sideOf(p.port)][0] = { port: p.port, characterId: p.characterId, costume: p.costume };
        }
        return { winnerSide: sideOf(winnerPort), characters,
          replay: { file, startMs: info.startMs, lastFrame: info.lastFrame, stageId: info.stageId, players, teamIds: [null, null] } };
      },
    };
  } catch (err) {
    return { ok: false, error: `couldn't read ${path.basename(file)}: ${err.message}` };
  }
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

module.exports = { GAP_MS, readGame, filesAfter, endOf, isFinished };
