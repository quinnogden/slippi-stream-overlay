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
const { SlippiGame, GameEndMethod } = require("./slippi").slippi();
const { wasHandwarmer } = require("./handwarmer");
const { isFinished } = require("./replays/slp-file");

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * The winner by the last frame: most stocks, then lowest percent; in teams,
 * the team's stocks and percent added up. This is how slippi-js 9 decides a
 * timeout or a file with no game end, and the tournament rule for a timeout.
 * Null when it's a tie, nobody is left (a double KO on the last stock), or
 * the frame is missing. In teams, the winning team's lowest port.
 * @param {object|null} frame — game.getLatestFrame()
 * @param {object|null} settings — game.getSettings()
 * @returns {number | null}
 */
function winnerByFrame(frame, settings) {
  const standing = Object.entries(frame?.players ?? {})
    .filter(([, pf]) => pf?.post)
    .map(([port, pf]) => ({ port: Number(port), stocks: pf.post.stocksRemaining ?? 0, percent: pf.post.percent ?? 0 }));
  if (standing.length === 0 || standing.every((p) => p.stocks === 0)) return null;
  const teamOf = (port) => settings?.players?.find((p) => p?.playerIndex === port)?.teamId ?? port;
  const groups = new Map();
  for (const p of standing) {
    const key = settings?.isTeams ? teamOf(p.port) : p.port;
    const g = groups.get(key) ?? { ports: [], stocks: 0, percent: 0 };
    g.ports.push(p.port);
    g.stocks += p.stocks;
    g.percent += p.percent;
    groups.set(key, g);
  }
  const ranked = [...groups.values()].sort((a, b) => b.stocks - a.stocks || a.percent - b.percent);
  const [top, next] = ranked;
  if (next && next.stocks === top.stocks && next.percent === top.percent) return null;
  return Math.min(...top.ports);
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
 * Pure apart from the last-frame read, so it can be tested against a stub.
 *   - A rage quit (LRAS that wasn't a handwarmer, by a known initiator) goes
 *     to someone on the OTHER team by teamId, never the quitter's doubles
 *     partner. slippi-js's own getWinners() only handles this in singles.
 *   - A timeout, or a file with no end method, goes by the last frame
 *     (winnerByFrame): Melee's placements there aren't the tournament rule.
 *   - Everyone out on the last frame is a double KO: no winner, whatever the
 *     placements say. The dock says so and the operator scores it.
 *   - Everything else (GAME!, or RESOLVED when a doubles team is eliminated)
 *     takes the position-0 placement, else the last frame.
 *
 * @param {object} gameEnd — game.getGameEnd()
 * @param {object|null} settings — game.getSettings()
 * @param {boolean} isHandwarmer
 * @param {() => object|null} lastFrame — game.getLatestFrame, read only when needed
 * @param {(msg: string) => void} [log] — where the rage-quit and double-KO lines go
 * @returns {number|null} winning playerIndex
 */
function pickWinner(gameEnd, settings, isHandwarmer, lastFrame, log = console.log) {
  const quitter = gameEnd.lrasInitiatorIndex;
  const method = gameEnd.gameEndMethod;
  const rageQuit = method !== GameEndMethod.GAME
    && !isHandwarmer && quitter != null && quitter >= 0;

  if (rageQuit) {
    const players = settings?.players ?? [];
    const quitterTeam = players.find((p) => p?.playerIndex === quitter)?.teamId;
    const other = players.find((p) =>
      p != null && p.playerIndex !== quitter && (quitterTeam == null || p.teamId !== quitterTeam));
    log(`[bridge] Rage quit detected — port ${quitter} quit out`);
    return other?.playerIndex ?? null;
  }

  const frame = lastFrame();
  if (method == null || method === GameEndMethod.TIME) return winnerByFrame(frame, settings);
  const out = Object.values(frame?.players ?? {}).filter((pf) => pf?.post);
  if (out.length && out.every((pf) => (pf.post.stocksRemaining ?? 0) === 0)) {
    log("[bridge] Double KO on the last stock — no winner");
    return null;
  }
  const winner = gameEnd.placements?.find((p) => p.position === 0);
  return winner?.playerIndex ?? winnerByFrame(frame, settings);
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

const ABANDONED_MS = 5000;
/** A file written to this lately, with no end yet, is a game that's still on. */
const STILL_ON_MS = 30_000;

/** Of a folder's files, the game that's being played as the app starts, or null. */
function stillOn(files) {
  let on = null;
  for (const file of [...files].sort().slice(-5)) { // named by date
    let at;
    try { at = fs.statSync(file).mtimeMs; } catch { continue; }
    if (Date.now() - at < STILL_ON_MS && at >= (on?.at ?? 0)) on = { file, at };
  }
  // Over, and only waiting to be closed: it was counted by the app before this one.
  return on && !isFinished(on.file) && !new SlippiGame(on.file).getGameEnd() ? on.file : null;
}

// ── Folder watcher ────────────────────────────────────────────────────────────

/**
 * Poll-based .slp file watcher. Does NOT use fs.watch (unreliable on Windows/OneDrive).
 * Scans the configured folder every 500ms for new .slp files. A game already
 * being played when the app starts is followed too, from its start: its file has
 * everything, so a restart in the middle of it costs nothing.
 *
 * @param {{ SLP_FOLDER: string }} config
 * @param {{ isEnabled: () => boolean, reset: () => void, scan: (game: object) => object[] }} [detector]
 *        Optional combo detector (see combo-detector.js). Omitted → no highlights.
 * @returns {EventEmitter}
 */
function createFolderSource(config, detector) {
  const emitter = new SafeEmitter("bridge");

  // Files already in a folder when it's first watched are old games, never a
  // new one. The folder is read on every tick, so one changed in the dock's Settings
  // is followed at once; a game still being played finishes from the folder it
  // started in. A missing folder is waited for (the dock flags it), not fatal:
  // the dock's Settings is where it gets fixed.
  const knownFiles = new Set();
  let watching = null;
  const folder = () => config.SLP_FOLDER;
  function follow() {
    const dir = folder();
    if (watching === dir) return true;
    if (!dir || !fs.existsSync(dir)) return false;
    const before = knownFiles.size;
    for (const f of listSlp(dir)) knownFiles.add(f);
    watching = dir;
    console.log(`[bridge] Watching ${watching} — ignoring ${knownFiles.size - before} pre-existing .slp file(s)`);
    return true;
  }
  if (!follow()) {
    console.error(`[bridge] SLP_FOLDER does not exist: ${config.SLP_FOLDER}`);
    console.error("         Set it in the dock's Accounts and folders; games are watched for once it exists.");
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
  // The game was on before the app was: its combos so far are over, and no longer in OBS's buffer.
  let joined      = false;
  // When the file last grew. A file that stopped short of its game end while a
  // newer game has started beside it was abandoned (the Wii was reset or its
  // link dropped mid-game): waiting on it would leave every later game unread.
  let grewAt      = 0;

  if (watching) {
    let on = null;
    try { on = stillOn(knownFiles); } catch (e) { console.warn(`[bridge] The newest replay can't be read: ${e.message}`); }
    if (on) {
      knownFiles.delete(on);
      currentFile = on;
      startedAt   = fs.statSync(on).birthtimeMs;
      grewAt      = Date.now();
      joined      = true;
      detector?.reset();
      console.log(`[bridge] Going on with ${path.basename(on)}, which was being played as the app started`);
    }
  }

  /** Let the game file go, unscored, when it has stopped short of its game end and a newer game has started beside it. */
  function abandonIfStale(why) {
    if (Date.now() - grewAt <= ABANDONED_MS || !follow()) return false;
    if (!listSlp(watching).some((f) => f !== currentFile && !knownFiles.has(f))) return false;
    console.warn(`[bridge] ${path.basename(currentFile)} ${why} and a newer game has started: leaving it unscored`);
    knownFiles.add(currentFile);
    currentFile = null;
    game        = null;
    return true;
  }

  let paused = false;

  const clock = setInterval(() => {
    if (paused) return;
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
          grewAt      = Date.now();
          joined      = false;
          detector?.reset();
          console.log(`[bridge] New game file: ${path.basename(newFile)}`);
        }
      }

      if (!currentFile) return;

      const stat = fs.statSync(currentFile);
      // An unchanged file is skipped only once the parser has read all of it.
      // After the past-EOF rebuild below, the new parser can stop short of the
      // game end on a file that has stopped growing; skipping it then would
      // leave the game unscored for good.
      if (stat.size === lastSize && game && game.readPosition >= stat.size) {
        abandonIfStale("stopped without a game end");
        return;
      }
      // Cut partway through a record (the link dropped), it never reads to its
      // end: only a file that got bigger has grown.
      if (stat.size !== lastSize) grewAt = Date.now();
      else if (abandonIfStale("stopped partway through a record")) return;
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
          const hits = detector.scan(game);
          if (!joined) for (const hit of hits) emitter.emit("highlight", hit);
          joined = false;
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
          const settings = game.getSettings();
          const frame = game.getLatestFrame();
          const winnerPlayerIndex = pickWinner(gameEnd, settings, isHandwarmer, () => frame);
          const stocks = stocksByPort(frame);
          const replay = {
            file: currentFile,
            startMs: startedAt,
            lastFrame: frame?.frame ?? null,
            stageId: settings?.stageId ?? null,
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
    } catch (e) {
      // No game file: the folder itself went away (a OneDrive path), which
      // getStatus() shows; it's read again next tick.
      if (!currentFile) return;
      // Deleted before its game end (the folder cleaned out mid-game): waiting
      // on it would leave every later game unread.
      if (e.code === "ENOENT" && !fs.existsSync(currentFile)) {
        console.warn(`[bridge] ${path.basename(currentFile)} was deleted before its game end: leaving it unscored`);
        currentFile = null;
        game        = null;
        return;
      }
      if (abandonIfStale("can't be read")) return;
      // A partial write is normal and self-corrects. But the parser lives for
      // the whole game, so one that does get stuck would silently cost the rest
      // of the set: rebuild it after ~5s of failures. Re-parsing re-emits nothing
      // (game-start is latched, the detector remembers what it has seen).
      if (++errorStreak >= 10) {
        console.warn(`[bridge] Repeated read errors on ${path.basename(currentFile)} — rebuilding parser`);
        game        = null;
        errorStreak = 0;
      }
    }
  }, 500);

  // Health probe for the dock: "connected" as long as the watched
  // folder is still readable (OneDrive paths can vanish mid-session).
  emitter.getStatus = () => ({
    connected: !!folder() && fs.existsSync(folder()),
    detail: folder(),
  });

  emitter.folder = folder;
  /** The live game's file, or null. */
  emitter.file = () => currentFile;
  /** …and when it began, or null. */
  emitter.startMs = () => (currentFile ? startedAt : null);

  /**
   * Leave the folder alone for a while (a Wii that's a friendlies TV for now:
   * lib/setups/). The game on is let go; whatever is played meanwhile is
   * ignored, as if it had been there before the app started.
   */
  emitter.setPaused = (on) => {
    if (on === paused) return;
    paused = on;
    if (on && currentFile) {
      knownFiles.add(currentFile);
      currentFile = null;
      game        = null;
    }
    if (!on) {
      watching = null;
      follow();
    }
  };

  /** Watch no more (a setup taken off: lib/setups/). */
  emitter.stop = () => clearInterval(clock);

  /**
   * How long the live game's file has gone without growing: a game writes every
   * frame, so a pause stops it and so does a Wii reset, which writes no game
   * end. Infinity with no file open.
   */
  emitter.quietMs = () => (currentFile ? Date.now() - grewAt : Infinity);

  return emitter;
}

module.exports = { createFolderSource, pickWinner, winnerByFrame, stocksByPort };
