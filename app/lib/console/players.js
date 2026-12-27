/**
 * players.js — runs our own player for each Wii that uses one
 * (docs/superpowers/specs/2026-12-24-wii-player-design.md), in place of the
 * Slippi Launcher's mirror.
 *
 * A player is a program with no window. It follows one Wii's folder, hands
 * each game's picture and sound to OBS (the `wii_player` sources) and ends with
 * the game. This starts the next one, which waits for the next game; one that
 * ends by itself (it lost the graphics card, or hung) is replaced the same way.
 *
 * It isn't tied to the app: with a game on, it goes on through a restart, and the
 * app finds it again by its process id (data/wii-player/running.json). With no
 * game on it ends when the app does (`--owner`), so none is ever left behind.
 *
 * One that keeps ending at once is tried less and less often, and the dock says
 * why. Which Wiis use one is setups.js's (`player`).
 *
 * Where the program is comes from config.local.js:
 *   WII_PLAYER: { folder: "C:/…/player", iso: "C:/…/Melee.iso", volume: 25 }
 */

const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const { writeFileAtomic } = require("../atomic-file");

const EXE = "melee_source.exe";
/** The stream's mirror plays at this, so a swap doesn't change how loud the game is. */
const VOLUME = 25;
const LOOK_MS = 500;
/** A game's last picture stays up in OBS after it (the plugin's kHoldMs, 3s), and a moment for it to be gone. */
const HOLD_MS = 3300;
/** From one game's player ending to the next one starting. */
const AGAIN_MS = 100;
/** The plugin's sources in OBS. */
const PLAYER_KIND = /^wii_player/;
/** The game frames Main's picture keeps in hand: it stays with the player camera (the plugin's own default). */
const CUSHION = 3;
/** One that ends sooner than this never got as far as waiting for a game. */
const QUICK_MS = 5000;
/** One that ends with an error sooner than this isn't a one-off. */
const SHORT_MS = 60_000;
const TROUBLE_AT = 3;
const WAITS_MS = [1000, 2000, 5000, 15_000, 30_000];

/** What a player's exit code says. */
const WHY = {
  2: "it can't find its own files, or the Melee disc image",
  3: "another player already has that Wii",
  4: "it lost the graphics card",
  5: "it stopped responding",
};

/** Whether process `pid` is one of our players: Windows gives a number out again once its program has ended. */
function isPlayer(pid) {
  return new Promise((resolve) => {
    execFile("tasklist", ["/fo", "csv", "/nh", "/fi", `PID eq ${pid}`], { windowsHide: true, timeout: 8000 },
      (err, out) => resolve(!err && String(out).toLowerCase().startsWith(`"${EXE}"`)));
  });
}
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/**
 * Point one of the plugin's sources in OBS at a Wii, by its nickname. One that's right already, or
 * isn't the plugin's, is left alone.
 * @returns {Promise<{ ok: boolean, changed?: boolean, error?: string }>}
 */
async function aimSource(obs, input, nick, cushion = CUSHION) {
  const has = await obs.inputSettings(input);
  if (!has.ok) return { ok: false, error: has.error };
  if (!PLAYER_KIND.test(has.kind) || (has.settings.wii === nick && (has.settings.cushion ?? CUSHION) === cushion)) return { ok: true, changed: false };
  const r = await obs.setInputSettings(input, { wii: nick, cushion });
  return r.ok ? { ok: true, changed: true } : { ok: false, error: r.error };
}

/** The command line for one Wii's player. `own`: a folder for what it keeps. */
function argsFor({ nick, folder, own, player }) {
  return [
    "--hidden", "--wii", nick, "--follow", folder, "--iso", player.iso, "--volume", String(player.volume ?? VOLUME), "--aspect", "73:60",
    "--replay-dir", own, "--card-dir", own, "--user-dir", path.join(own, "user"), "--settings-path", path.join(own, "s.ini"),
    "--shader-cache", path.join(player.folder, "shader-cache"), "--log-file", path.join(own, "log.txt"), "--owner", String(process.pid),
  ];
}

/** Why no player can run on this PC, or null. */
function missing(player) {
  if (!player) return "Our own player isn't set up on this PC (WII_PLAYER in app/config.local.js)";
  if (!player.folder || !fs.existsSync(path.join(player.folder, EXE))) return `Our own player isn't where WII_PLAYER says: ${path.join(player.folder || "(no folder)", EXE)}`;
  if (!player.iso || !fs.existsSync(player.iso)) return `Our own player needs the Melee disc image, and it isn't where WII_PLAYER says: ${player.iso || "(no iso)"}`;
  return null;
}

/**
 * @param {object} o
 * @param {import("../setups/setups").Setups} o.setups
 * @param {{ folder: string, iso: string, volume?: number }|null} o.player — config.WII_PLAYER
 * @param {(setup: object) => string|null} o.nickOf
 * @param {(setup: object) => string|null} o.folderOf
 * @param {string} o.dir — data/wii-player
 * @param {() => void} [o.changed] — something the dock shows about one has
 */
function createPlayers({
  setups, player, nickOf, folderOf, dir, changed = () => {}, log = (m) => console.log(`[wii-player] ${m}`),
  run = spawn, alive = isAlive, check = isPlayer, end = (pid) => process.kill(pid), now = Date.now, lookMs = LOOK_MS, waits = WAITS_MS, againMs = AGAIN_MS,
}) {
  const file = path.join(dir, "running.json");
  const all = new Map(); // setup id → { key, name, pid, child, since, quick, why, next, ending }
  let started = false;
  let stopped = false;

  const why = () => missing(player);
  const keyOf = (s) => JSON.stringify([nickOf(s), folderOf(s)]);
  const wanted = (s) => s.player === true && !why() && !!nickOf(s) && !!folderOf(s);

  function save() {
    const running = Object.fromEntries([...all].filter(([, r]) => r.pid).map(([id, r]) => [id, { pid: r.pid, key: r.key }]));
    try {
      fs.mkdirSync(dir, { recursive: true });
      writeFileAtomic(file, JSON.stringify(running));
    } catch (err) { log(`Couldn't save which players are running: ${err.message}`); }
  }

  function launch(s, r) {
    clearTimeout(r.next);
    r.next = null;
    const own = path.join(dir, s.id);
    let child;
    try {
      fs.mkdirSync(own, { recursive: true });
      child = run(path.join(player.folder, EXE), argsFor({ nick: nickOf(s), folder: folderOf(s), own, player }),
        { cwd: player.folder, detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, MELEE_NO_GC_ADAPTER: "1" } });
    } catch (err) { return ended(s.id, r, null, err.message); }
    Object.assign(r, { child, pid: child.pid ?? null, since: now() });
    child.on("error", (err) => { if (r.child === child) ended(s.id, r, null, err.message); });
    child.on("exit", (code) => { if (r.child === child) ended(s.id, r, code); });
    child.unref?.();
    save();
    changed();
  }

  /** Its player has gone: another, at once after a game, and later each time when it can't stay up. */
  function ended(id, r, code, error = null) {
    const lived = now() - r.since;
    Object.assign(r, { child: null, pid: null, over: now() });
    if (all.get(id) !== r || stopped) return;
    const s = setups.get(id);
    if (!s || !wanted(s)) { all.delete(id); save(); return changed(); }
    const bad = error || lived < QUICK_MS || (code && lived < SHORT_MS);
    r.quick = bad ? r.quick + 1 : 0;
    const reason = error ?? WHY[code] ?? (code ? `it ended with code ${code}` : "it ends as soon as it starts");
    if (bad || code) log(`${r.name}'s player ended after ${(lived / 1000).toFixed(1)}s: ${reason}`);
    r.why = r.quick >= TROUBLE_AT ? reason : null;
    r.next = setTimeout(() => { if (all.get(id) === r && !stopped) launch(s, r); }, r.quick ? waits[Math.min(r.quick, waits.length) - 1] : againMs);
    r.next.unref?.();
    save();
    changed();
  }

  /** Let it go, and end it. */
  function drop(id) {
    const r = all.get(id);
    all.delete(id);
    clearTimeout(r.next);
    if (r.pid && alive(r.pid)) try { end(r.pid); } catch (err) { log(`Couldn't end ${r.name}'s player: ${err.message}`); }
    save();
  }

  /** A player for each Wii that uses one, following the right folder, and none for the rest. */
  function sync() {
    if (!started || stopped) return;
    let did = false;
    for (const [id, r] of all) {
      const s = setups.get(id);
      if (s && wanted(s) && keyOf(s) === r.key) { r.name = s.name; continue; }
      drop(id);
      did = true;
    }
    for (const s of setups.all()) {
      if (all.has(s.id) || !wanted(s)) continue;
      const r = { key: keyOf(s), name: s.name, pid: null, child: null, since: now(), quick: 0, why: null, next: null };
      all.set(s.id, r);
      log(`${s.name} has our own player`);
      launch(s, r);
    }
    if (did) changed();
  }

  /** One found running at the start tells nobody when it ends, so it's looked at. */
  function look() {
    for (const [id, r] of all) if (r.pid && !r.child && !alive(r.pid)) ended(id, r, 0);
  }

  /** The players an earlier run of the app left, each with a game on. */
  async function adopt() {
    let was = {};
    try { was = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none, or unreadable: they end with their game, and a new one waits for that */ }
    for (const [id, { pid, key } = {}] of Object.entries(was ?? {})) {
      if (!Number.isInteger(pid) || !alive(pid) || !(await check(pid))) continue;
      const s = setups.get(id);
      if (s && wanted(s) && keyOf(s) === key) {
        all.set(id, { key, name: s.name, pid, child: null, since: now() - SHORT_MS, quick: 0, why: null, next: null });
        log(`${s.name}'s player is still running from before`);
      } else try { end(pid); } catch { /* gone by now */ }
    }
  }

  return {
    /** Why no player can run here, or null. */
    why,
    /** Whether config names one at all: without it, the dock says nothing of players. */
    configured: () => !!player,
    /** What the dock shows of a Wii's: { on, up, why } — chosen; running now; why it can't stay up, or null. */
    of(s) {
      const r = all.get(s.id);
      return { on: s.player === true, up: !!r?.pid, why: s.player === true ? why() ?? r?.why ?? null : null };
    },
    /** When its last player ended, and the picture of its game with it (a player ends with its game); null when none has. */
    overAt: (s) => all.get(s.id)?.over ?? null,
    /** Another one in its place, now. */
    restart(id) {
      const s = setups.get(id);
      if (!s || !wanted(s)) return { ok: false, error: why() ?? "That Wii isn't using our own player" };
      if (all.has(id)) drop(id);
      sync();
      return { ok: true };
    },
    sync,
    async start() {
      await adopt().catch((err) => log(`Looking for players still running failed: ${err.message}`));
      if (stopped) return;
      started = true;
      setups.on("changed", sync);
      sync();
      setInterval(look, lookMs).unref?.();
    },
    /** Tests: nothing more is started. */
    stop() { stopped = true; for (const r of all.values()) clearTimeout(r.next); },
  };
}

module.exports = { createPlayers, argsFor, missing, isPlayer, aimSource, PLAYER_KIND, CUSHION, VOLUME, EXE, HOLD_MS };
