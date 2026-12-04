/**
 * game-source.js — game events from the live .slp file Slippi is writing.
 *
 * createFolderSource returns a Node EventEmitter that fires:
 *   'game-start'  → (rawPlayers, stageId)
 *                   rawPlayers: array (same shape as slippi-js getSettings())
 *                   stageId:    Slippi stage ID (number | null when unavailable)
 *   'game-end'    → { winnerPlayerIndex, isHandwarmer, stocks, replay }
 *                   stocks: { [playerIndex]: stocks left on the last frame }
 *                   (a crew battle carries the winner's over)
 *                   replay: { file, startMs, lastFrame, stageId } — which .slp
 *                   the game is, for the set's replay bundle (lib/replays/).
 *                   The file is still open: Slippi finishes it after GAME!
 *   'highlight'   → one detected combo (when a detector is supplied and the
 *                   clipper is enabled)
 *
 * index.js binds to these events rather than reading .slp files itself, which
 * keeps the core handlers testable with a mock emitter.
 *
 * A listener that throws can't stop the watcher (lib/safe-emitter.js), and a
 * finished file is let go before its game end is announced: a throw that got
 * back in here would leave the watcher on the finished file, and no later game
 * would be recorded.
 */

const fs           = require("fs");
const path         = require("path");
const { SafeEmitter } = require("./safe-emitter");
const { SlippiGame, GameEndMethod } = require("@slippi/slippi-js");
const { wasHandwarmer } = require("./handwarmer");

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Fallback winner detection using last-frame stock counts.
 * Used when placements are absent or don't contain a position-0 entry
 * (can happen in doubles where the game ends via RESOLVED method).
 * Returns the playerIndex of any surviving player (port with stocks > 0),
 * or null if the last frame is unavailable.
 * @param {import("@slippi/slippi-js").SlippiGame} game
 * @returns {number | null}
 */
function winnerByStocks(game) {
  const lastFrame = game.getLatestFrame();
  if (!lastFrame?.players) return null;
  const surviving = Object.entries(lastFrame.players)
    .filter(([, pf]) => (pf?.post?.stocksRemaining ?? 0) > 0)
    .map(([portStr]) => Number(portStr));
  return surviving[0] ?? null;
}

/**
 * Each port's stocks on a frame: { [playerIndex]: stocks }. A port with no
 * entry (a player who is out has a null one in doubles) is left out rather
 * than dropping the rest — never filter(Boolean) the frame's players.
 * @param {object|null} frame — game.getLatestFrame()
 * @returns {Object<number, number>}
 */
function stocksByPort(frame) {
  const out = {};
  for (const [port, pf] of Object.entries(frame?.players ?? {})) {
    const n = pf?.post?.stocksRemaining;
    if (Number.isInteger(n)) out[Number(port)] = n;
  }
  return out;
}

/**
 * Which port won, given how the game ended.
 *
 * Pure apart from the last-frame read in winnerByStocks, so it can be tested
 * against a stub game. Two cases:
 *   - A rage quit — LRAS that wasn't a handwarmer, by a known initiator — goes
 *     to someone on the OTHER team by teamId, never the quitter's doubles
 *     partner.
 *   - Everything else (a normal GAME!, or RESOLVED in doubles when a team is
 *     eliminated) takes the position-0 placement, falling back to last-frame
 *     stock counts when placements are missing.
 *
 * @param {object} gameEnd — game.getGameEnd()
 * @param {object|null} settings — game.getSettings()
 * @param {boolean} isHandwarmer
 * @param {() => number|null} byStocks — the last-frame fallback
 * @returns {number|null} winning playerIndex
 */
function pickWinner(gameEnd, settings, isHandwarmer, byStocks) {
  const quitter = gameEnd.lrasInitiatorIndex;
  const rageQuit = gameEnd.gameEndMethod !== GameEndMethod.GAME
    && !isHandwarmer && quitter != null && quitter >= 0;

  if (rageQuit) {
    const players = settings?.players ?? [];
    const quitterTeam = players.find((p) => p?.playerIndex === quitter)?.teamId;
    const other = players.find((p) =>
      p != null && p.playerIndex !== quitter && (quitterTeam == null || p.teamId !== quitterTeam));
    console.log(`[bridge] Rage quit detected — port ${quitter} quit out`);
    return other?.playerIndex ?? null;
  }

  const winner = gameEnd.placements?.find((p) => p.position === 0);
  return winner?.playerIndex ?? byStocks();
}

/**
 * The .slp files in the watched folder, as full paths.
 * @param {string} folder
 */
function listSlp(folder) {
  return fs.readdirSync(folder)
    .filter((f) => f.endsWith(".slp"))
    .map((f) => path.join(folder, f));
}

// ── Folder watcher ────────────────────────────────────────────────────────────

/**
 * Poll-based .slp file watcher. Does NOT use fs.watch (unreliable on Windows/OneDrive).
 * Scans the configured folder every 500ms for new .slp files.
 *
 * @param {{ SLP_FOLDER: string }} config
 * @param {{ isEnabled: () => boolean, reset: () => void, scan: (game: object) => object[] }} [detector]
 *        Optional combo detector (see combo-detector.js). Omitted → no highlights.
 * @returns {EventEmitter}
 */
function createFolderSource(config, detector) {
  const emitter = new SafeEmitter("bridge");

  // Files already in a folder when it's first watched are old games, never a
  // new one. The folder is read from config on every tick, so one changed on
  // the Setup tab is followed at once; a game still being played finishes from
  // the folder it started in. A missing folder is waited for (the dock flags
  // it), not fatal: the Setup tab is where it gets fixed.
  const knownFiles = new Set();
  let watching = null;
  function follow() {
    if (watching === config.SLP_FOLDER) return true;
    if (!config.SLP_FOLDER || !fs.existsSync(config.SLP_FOLDER)) return false;
    const before = knownFiles.size;
    for (const f of listSlp(config.SLP_FOLDER)) knownFiles.add(f);
    watching = config.SLP_FOLDER;
    console.log(`[bridge] Watching ${watching} — ignoring ${knownFiles.size - before} pre-existing .slp file(s)`);
    return true;
  }
  if (!follow()) {
    console.error(`[bridge] SLP_FOLDER does not exist: ${config.SLP_FOLDER}`);
    console.error("         Set it on the dock's Setup tab (Accounts & folders); games are watched for once it exists.");
  }

  let currentFile = null;
  let lastSize    = 0;
  let gameStarted = false;
  let gameEnded   = false;
  // ONE SlippiGame per file, not one per tick: with processOnTheFly each
  // getStats() parses only the bytes appended since the last call, which is what
  // makes a 500ms live conversion scan affordable.
  let game        = null;
  let errorStreak = 0;
  // When the game was first seen — the replay's start time. A live file has no
  // metadata yet (Slippi writes startAt when it closes the file).
  let startedAt   = 0;

  setInterval(() => {
    try {
      // If no active game file, scan the folder for a new one
      if (!currentFile) {
        if (!follow()) return;
        const newFile = listSlp(watching).find((f) => !knownFiles.has(f));

        if (newFile) {
          currentFile = newFile;
          startedAt   = Date.now();
          lastSize    = 0;
          gameStarted = false;
          gameEnded   = false;
          game        = null;
          errorStreak = 0;
          detector?.reset();
          console.log(`[bridge] New game file: ${path.basename(newFile)}`);
        }
      }

      if (!currentFile) return;

      const stat = fs.statSync(currentFile);
      if (stat.size === lastSize) return;
      lastSize = stat.size;

      if (!game) game = new SlippiGame(currentFile, { processOnTheFly: true });

      // Game start: fire once when settings become readable
      if (!gameStarted) {
        const settings = game.getSettings();
        if (settings?.players) {
          gameStarted = true;
          emitter.emit("game-start", settings.players, settings.stageId ?? null);
        }
      }

      // Guard against a poisoned parser. A live .slp carries rawDataLength = 0 in
      // its header until Slippi closes it, so the parser stops at the last
      // complete command. But a file whose header already declares the FULL
      // length while its bytes are still arriving (a finished replay landing via
      // OneDrive sync) makes iterateEvents leave readPosition past EOF for good:
      // no game-end, the rest of the set unscored. Rebuilding re-reads what's
      // actually there.
      if (typeof game.readPosition === "number" && game.readPosition > stat.size) {
        console.warn(`[bridge] Parser read past EOF on ${path.basename(currentFile)} ` +
                     `(pos ${game.readPosition} > size ${stat.size}) — rebuilding`);
        game = null;
        return;
      }

      // Live combo detection. Deliberately before the game-end block so the last
      // combo of a game — usually the best one — is caught on the same tick the
      // game ends. Isolated from scoring: a detector fault must never stop a
      // point being awarded, so it can't reach the catch below.
      if (gameStarted && detector?.isEnabled()) {
        try {
          for (const hit of detector.scan(game)) emitter.emit("highlight", hit);
        } catch (e) {
          console.warn(`[clipper] Combo scan failed: ${e.message}`);
        }
      }

      // Game end: check for completion
      if (!gameEnded) {
        const gameEnd = game.getGameEnd();
        if (gameEnd) {
          gameEnded = true;
          const isHandwarmer = wasHandwarmer(game);
          const winnerPlayerIndex = pickWinner(
            gameEnd, game.getSettings(), isHandwarmer, () => winnerByStocks(game));

          const stocks = stocksByPort(game.getLatestFrame());

          const replay = {
            file: currentFile,
            startMs: startedAt,
            lastFrame: game.getLatestFrame()?.frame ?? null,
            stageId: game.getSettings()?.stageId ?? null,
          };

          // Done with this file before anything hears about it: the next game's
          // file is picked up whatever happens in the listeners.
          knownFiles.add(currentFile);
          currentFile = null;
          game        = null;
          emitter.emit("game-end", { winnerPlayerIndex, isHandwarmer, stocks, replay });
        }
      }

      errorStreak = 0;
    } catch (_e) {
      // A partial write is normal and self-corrects. But the parser lives for
      // the whole game, so one that does get stuck would silently cost the rest
      // of the set: rebuild it after ~5s of failures. Re-parsing re-emits nothing
      // (game-start is latched, the detector remembers what it has seen).
      if (++errorStreak >= 10) {
        console.warn(`[bridge] Repeated read errors on ${path.basename(currentFile ?? "")} — rebuilding parser`);
        game        = null;
        errorStreak = 0;
      }
    }
  }, 500);

  // Health probe for the dock: "connected" as long as the watched
  // folder is still readable (OneDrive paths can vanish mid-session).
  emitter.getStatus = () => ({
    connected: fs.existsSync(config.SLP_FOLDER),
    detail: config.SLP_FOLDER,
  });

  return emitter;
}

module.exports = { createFolderSource, pickWinner, winnerByStocks, stocksByPort };
