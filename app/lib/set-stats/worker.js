/**
 * The replay worker: reads one .slp at a time off the app's main thread
 * (a parse is ~0.5s, which would stall the socket, the hotkeys and the live
 * game's poll). index.js keeps one running and queues files to it.
 *
 * In:  { id, file, what }        Out: { id, result }
 *   what: "stats" (game-stats.js's shape, for the popup) or "game" (hands-off/files.js's gameFacts())
 */

const { parentPort } = require("worker_threads");
const { readGameStats } = require("./game-stats");
const { gameFacts } = require("../hands-off/files");

const READ = { stats: readGameStats, game: gameFacts };

parentPort.on("message", ({ id, file, what }) => {
  let result;
  try {
    result = READ[what](file);
  } catch (err) {
    // A throw is usually a file caught mid-write or held open by Slippi or OneDrive: worth another try.
    result = { ok: false, transient: true, error: err?.message ?? String(err) };
  }
  parentPort.postMessage({ id, result });
});
