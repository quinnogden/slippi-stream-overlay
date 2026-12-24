/**
 * games.js — every finished replay under a folder, as match-check.js needs it:
 *
 *   { file, start, end, hw, winner, frames, players: [{ port, name, skin, teamId, tag }] }
 *
 * Reading one takes a third of a second, so four are read at a time and what
 * was read is kept (by path, size and time) in the cache folder.
 *
 * `start` is the replay's own: a copied file's times are the copy's.
 */

const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, parentPort } = require("worker_threads");

const VERSION = 1;
const WORKERS = 4;

function read(file) {
  const { SlippiGame } = require("../../lib/slippi").slippi();
  const { resolveCharacter } = require("../../lib/char_map");
  const { pickWinner } = require("../../lib/game-source");
  const { wasHandwarmer } = require("../../lib/handwarmer");
  const { tagOf } = require("../../lib/replays/slp-file");
  const slp = new SlippiGame(file);
  const settings = slp.getSettings();
  const end = slp.getGameEnd();
  const start = Date.parse(slp.getMetadata()?.startAt ?? "");
  if (!settings?.players || !end || !Number.isFinite(start)) return null;
  const hw = wasHandwarmer(slp);
  const last = slp.getLatestFrame();
  const frames = (last?.frame ?? -123) + 123;
  return {
    start, end: start + (frames * 1000) / 59.94, frames, hw,
    winner: pickWinner(end, settings, hw, () => last, () => {}),
    players: settings.players.filter((p) => p?.characterId != null).map((p) => {
      const skin = p.characterColor ?? 0;
      return { port: p.playerIndex, name: resolveCharacter(p.characterId, skin)?.display ?? null, skin, teamId: settings.isTeams ? p.teamId ?? null : null, ...tagOf(p) };
    }),
  };
}

if (!isMainThread) {
  console.log = () => {}; // the parser's own chatter
  parentPort.on("message", (file) => {
    let game = null;
    try { game = read(file); } catch { /* not a replay anything can be learned from */ }
    parentPort.postMessage({ file, game });
  });
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const at = path.join(dir, e.name);
  return e.isDirectory() ? walk(at) : e.name.toLowerCase().endsWith(".slp") ? [at] : [];
});

/** @returns {Promise<Array<object>>} oldest first, each game once (a copy of a file is the same game) */
async function readGames(folder, cacheFile, say) {
  let cache = {};
  try {
    const saved = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (saved.v === VERSION) cache = saved.files;
  } catch { /* the first run */ }
  const files = walk(folder).map((file) => {
    const { size, mtimeMs } = fs.statSync(file);
    return { file, key: `${size}|${Math.round(mtimeMs)}` };
  });
  const todo = files.filter((f) => cache[f.file]?.key !== f.key);
  if (todo.length) {
    say(`Reading ${todo.length} replays (about ${Math.ceil((todo.length * 0.09) / 60)} min)`);
    await new Promise((done) => {
      const keyOf = new Map(todo.map((f) => [f.file, f.key]));
      let next = 0;
      let left = Math.min(WORKERS, todo.length);
      for (let i = left; i > 0; i--) {
        const w = new Worker(__filename);
        const give = () => {
          if (next < todo.length) return w.postMessage(todo[next++].file);
          w.terminate();
          if (!--left) done();
        };
        w.on("message", ({ file, game }) => {
          cache[file] = { key: keyOf.get(file), game };
          give();
        });
        give();
      }
    });
    fs.writeFileSync(cacheFile, JSON.stringify({ v: VERSION, files: cache }));
  }
  const seen = new Set();
  return files.map(({ file }) => ({ file, ...cache[file].game })).filter((g) => {
    const id = g.players && `${g.start}|${g.players.map((p) => p.port + p.name)}`;
    return id && !seen.has(id) && seen.add(id);
  }).sort((a, b) => a.start - b.start);
}

module.exports = { readGames };
