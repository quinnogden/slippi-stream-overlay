/**
 * mirror.js — the app drives the port (docs/MIRROR.md, phase 3): it keeps the
 * fork's melee_source.exe running, tells it which replay to play, reads back
 * how far it has got, and turns OBS's "Game" scene over between the port, the
 * capture card and the still card, the sound with the picture.
 *
 * **The capture card is never needed.** The port draws every game; between
 * games "Game" shows the still card, or the capture card only for a Wii marked
 * as on one (Setup → Wiis, off by default) when "Game" has one under it
 * (game-obs.js --capture). A "Game" with nothing under the port and the still
 * card is never left blank: it shows the still card.
 *
 * Off until the operator turns it on (Setup → Wiis → Mirror), and only with
 * MIRROR_PORT ({ exe, iso }) in config.local.js. Off, nothing is started, and
 * "Game", if it's in OBS, shows the capture card or the still card.
 *
 * One port process per game (the fork's --mirror): it starts, puts its window
 * up and waits ([MIRROR_WAITING] once a second) until the comm file names a
 * replay, then plays it as a live --replay, catching up to the console, and
 * exits at the end. The next one is started as soon as it does, so it's up
 * and waiting long before the next game. The comm file is written once the
 * on-air Wii's game has passed frame −100 (its code list is on disk by then).
 *
 *   - **Shown** from the port's frame −60, once it's within 2 frames of the
 *     console, until 700ms after its GAME! (none after an LRAS). Behind by more
 *     than 30 frames, it's taken off until it catches up (mirror-plan.js judge).
 *   - **A crash or a freeze** (no heartbeat, or no frame for 3s while the
 *     console has ones it hasn't shown) takes the port off at once; the
 *     port is killed and started again, after 1s, 5s, 15s, then every 60s, and
 *     the new one catches up with the game under way.
 *   - **The cut** (Ctrl+Shift+M, the strip's Mirror key) keeps the port off air
 *     (the capture card or the still card), game after game, until pressed
 *     again; saved, so a restart doesn't put
 *     a mirror the operator distrusted back on air.
 *
 * Saved in app/data/mirror.json ({ on, cut }). Sent as `mirror` (dock only, sticky).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");
const { NAMES, TIMING, BACKOFF, sound, portArgs, parseLine, judge, picture } = require("./mirror-plan");

const TICK_MS = 250;

/**
 * @param {{ config: object, wiiLink: object, obs: object, emit: Function, file: string, root: string, state?: object,
 *           log?: Console, spawn?: typeof childProcess.spawn, now?: () => number, tickMs?: number }} deps
 */
function createMirror({ config, wiiLink, obs, emit, file, root, state = {}, log = console, spawn = childProcess.spawn, now = Date.now, tickMs = TICK_MS }) {
  const cfg = config.MIRROR_PORT && typeof config.MIRROR_PORT === "object" ? config.MIRROR_PORT : null;
  const configured = !!(cfg?.exe && cfg?.iso);
  const dir = cfg?.dir || path.join(root, ".mirror-port");
  const comm = path.join(dir, "comm.json");

  const saved = { on: false, cut: false };
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.on = s.on === true;
    saved.cut = s.cut === true;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[mirror] couldn't read ${path.basename(file)} (${err.message}): starting off`);
  }
  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      log.warn(`[mirror] couldn't save ${path.basename(file)}: ${err.message}`);
    }
  }

  /** The running port: { child, state, lastLineAt, cue, loadedAt, frame, endAt, consoleEnd, live, expected }. */
  let port = null;
  let crashes = [];          // when each recent crash happened
  let restartAt = 0;
  let problem = null;        // what the dock shows when the port isn't well
  let lastCueAt = 0;
  let cues = 0;
  let timer = null;
  // OBS: whether "Game" is there, its capture card's input (null: none), what it was last told.
  const scene = { checked: false, ok: false, capture: null };
  let shown = null;
  let heard = null; // whose sound OBS was last told is on: "port", "capture" or null
  let applying = false;
  let lastView = "";

  const active = () => saved.on && configured;
  const remove = (f) => { try { fs.rmSync(f, { force: true }); } catch { /* it's gone or busy: harmless */ } };

  // ── The process ─────────────────────────────────────────────────────────────

  function start() {
    try {
      fs.mkdirSync(dir, { recursive: true });
      remove(comm);
      fs.rmSync(path.join(dir, "rerecorded"), { recursive: true, force: true });
    } catch (err) {
      log.warn(`[mirror] preparing ${dir}: ${err.message}`);
    }
    let child;
    try {
      child = spawn(cfg.exe, portArgs(cfg, dir, comm), { cwd: path.dirname(cfg.exe), stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      return crashed(null, `couldn't start ${cfg.exe}: ${err.message}`);
    }
    const p = { child, state: "booting", lastLineAt: now(), cue: null, loadedAt: null, frame: null, endAt: null, consoleEnd: null, live: false, expected: false, gone: false };
    port = p;
    let buf = "";
    child.stdout?.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        onLine(p, line);
      }
    });
    child.stderr?.on("data", (d) => {
      const s = String(d).trim();
      if (s) log.warn(`[mirror] port: ${s.slice(0, 300)}`);
    });
    child.stdin?.on("error", () => {}); // EPIPE once it has gone
    child.on("error", (err) => exited(p, null, err.message));
    child.on("exit", (code) => exited(p, code));
    publish();
  }

  function kill(p, why, { crash = false } = {}) {
    if (!p || p.gone) return;
    p.expected = !crash;
    p.why = why;
    try { p.child.kill(); } catch { /* already gone */ }
  }

  function exited(p, code, error) {
    if (p.gone) return;
    p.gone = true;
    if (port === p) port = null;
    if (p.expected || (p.endAt != null && code === 0)) {
      if (p.expected && p.why) log.log(`[mirror] port closed (${p.why})`);
      tick();
      return;
    }
    crashed(p, p.why || (error ? `it failed: ${error}` : `it exited (code ${code})`));
  }

  function crashed(p, why) {
    const t = now();
    crashes = crashes.filter((at) => t - at < 120000).concat(t);
    const wait = BACKOFF[Math.min(crashes.length - 1, BACKOFF.length - 1)];
    restartAt = t + wait;
    problem = `The port ${why}: starting it again in ${Math.round(wait / 1000)}s`;
    log.warn(`[mirror] ${problem}${p?.cue ? ` (it was playing ${path.basename(p.cue.path)})` : ""}`);
    if (port === p) port = null;
    show();
    publish();
  }

  function onLine(p, line) {
    if (p.gone) return;
    p.lastLineAt = now();
    const ev = parseLine(line);
    if (!ev) return;
    if (ev.type === "waiting") {
      if (p.state === "booting") {
        p.state = "waiting";
        log.log("[mirror] the port is up and waiting for a game");
        if (problem && !crashes.length) problem = null;
        publish();
      }
    } else if (ev.type === "loaded") {
      p.state = "loading";
      p.loadedAt = now();
      remove(comm); // the next port mustn't open it
      publish();
    } else if (ev.type === "frame") {
      // It keeps drawing a few frames past GAME!; it has still ended.
      if (p.state !== "playing" && p.endAt == null) {
        p.state = "playing";
        crashes = [];
        problem = null;
        publish();
      }
      p.frame = ev.frame;
      show();
    } else if (ev.type === "end") {
      p.state = "ended";
      p.endAt = now();
      show();
      publish();
    }
  }

  /** Name this game's replay in the comm file, for the waiting port to open. */
  function cue(p, g) {
    const id = `${now().toString(36)}-${++cues}`;
    const body = { mode: "mirror", replay: g.game.path, commandId: id, isRealTimeMode: true, gameStation: g.nick || "" };
    try {
      fs.writeFileSync(`${comm}.tmp`, JSON.stringify(body));
      fs.renameSync(`${comm}.tmp`, comm);
    } catch (err) {
      log.warn(`[mirror] couldn't write the comm file: ${err.message}`);
      return;
    }
    p.cue = { key: g.key, path: g.game.path, id, at: now() };
    lastCueAt = now();
    log.log(`[mirror] the port is opening ${path.basename(g.game.path)} (${g.nick})`);
  }

  // ── The watchdog, every quarter second ──────────────────────────────────────

  function tick() {
    const t = now();
    if (!active()) {
      if (port) kill(port, "the mirror is off");
      show();
      return;
    }
    if (!port) {
      if (t >= restartAt) start();
      show();
      return;
    }
    const p = port;
    const g = wiiLink.onAirGame();
    const game = g?.game ?? null;
    const quiet = t - p.lastLineAt;

    // Another game, or another Wii on air: this process plays one file, so it goes.
    if (p.cue && (!g || g.key !== p.cue.key || (game && game.path !== p.cue.path))) {
      kill(p, !g || g.key !== p.cue.key ? "the on-air Wii changed" : "a new game started");
      show();
      return;
    }

    if (p.state === "booting" && quiet > TIMING.boot) return kill(p, "never came up", { crash: true });
    if (p.state === "waiting") {
      if (quiet > TIMING.waiting) return kill(p, "stopped answering", { crash: true });
      if (p.cue && t - p.cue.at > TIMING.loaded) return kill(p, `didn't open ${path.basename(p.cue.path)}`, { crash: true });
    }
    if (p.state === "loading" && t - p.loadedAt > TIMING.firstFrame) return kill(p, "opened the game but never played it", { crash: true });
    if (p.state === "playing" && quiet > TIMING.frozen && game?.path === p.cue?.path && game.frame != null && game.frame > p.frame + TIMING.caughtUp) {
      return kill(p, "froze", { crash: true });
    }
    if (p.state === "ended" && t - p.endAt > TIMING.exit) return kill(p, "it finished but didn't exit");

    if (p.state === "waiting" && !p.cue && game && game.end == null
        && game.frame != null && game.frame >= TIMING.cueFrom && t - lastCueAt >= TIMING.cueGap) {
      cue(p, g);
    }
    show();
  }

  // ── The picture ─────────────────────────────────────────────────────────────

  function portLive() {
    const p = port;
    if (!p || !p.cue) return false;
    const g = wiiLink.onAirGame();
    if (!g || g.key !== p.cue.key) return false;
    const game = g.game && g.game.path === p.cue.path ? g.game : null;
    // The console's game file closes at its end; its end method was heard before that.
    p.live = judge(p, { frame: game?.frame ?? null, end: game?.end ?? p.consoleEnd }, now());
    return p.live;
  }

  function want() {
    const g = wiiLink.onAirGame();
    // The capture card only where "Game" has one: with nothing under the port, the still card.
    return picture({ cut: saved.cut, portLive: portLive(), capture: !!scene.capture && (g ? g.capture : true) });
  }

  async function findScene() {
    scene.checked = true;
    const r = await obs.sceneItems?.(NAMES.scene);
    if (!r?.ok) {
      scene.ok = false;
      scene.capture = null;
      return;
    }
    const names = r.items.map((i) => i.sourceName);
    scene.ok = names.includes(NAMES.port);
    scene.capture = names.find((n) => n !== NAMES.port && n !== NAMES.still) ?? null;
  }

  /** Whose sound goes with that picture (mirror-plan.js sound()). */
  function hear(pic) {
    const busy = !!(port && port.cue && port.state !== "ended");
    return sound({ picture: pic, busy, cut: saved.cut });
  }

  /** Tell OBS the picture and the sound, when either changed (or OBS came back). */
  function show() {
    let pic = want();
    let snd = hear(pic);
    if ((pic === shown && snd === heard) || applying) { publishSoon(); return; }
    if (!obs.getStatus?.().connected) { publishSoon(); return; }
    applying = true;
    (async () => {
      if (!scene.checked) {
        await findScene();
        pic = want(); // whether "Game" has a capture card is known only now
        snd = hear(pic);
      }
      if (!scene.ok) { state.mirrorAudio = null; return true; }
      const items = { [NAMES.port]: pic === "port", [NAMES.still]: pic === "still" };
      const a = await obs.setSceneItemsEnabled(NAMES.scene, items);
      const b = await obs.setInputMute(NAMES.port, snd !== "port");
      const c = scene.capture ? await obs.setInputMute(scene.capture, snd !== "capture") : { ok: true };
      if (!a.ok || !b.ok || !c.ok) {
        log.warn(`[mirror] OBS: ${[a, b, c].find((r) => !r.ok).error}`);
        scene.checked = false; // look for the scene again next time
        return false;
      }
      return true;
    })().then((ok) => {
      if (ok) {
        if (scene.ok && pic !== shown) log.log(`[mirror] on air: ${pic === "port" ? "the port" : pic === "capture" ? "the capture card" : "the still card"}`);
        shown = pic;
        heard = snd;
        state.mirrorAudio = audio();
      }
    }, (err) => log.warn(`[mirror] OBS: ${err.message}`)).finally(() => {
      applying = false;
      publish();
    });
  }

  /** What OBS's game sound is now (obs-health.js): the port's, the capture card's or neither (live null), or null without "Game". */
  function audio() {
    if (!scene.ok) return null;
    return { pair: [NAMES.port, scene.capture].filter(Boolean), live: heard === "port" ? NAMES.port : heard === "capture" ? scene.capture : null };
  }

  // ── The dock ────────────────────────────────────────────────────────────────

  function compose() {
    const p = port;
    return {
      on: saved.on,
      cut: saved.cut,
      configured,
      exe: cfg?.exe ?? null,
      state: !active() ? "off" : p ? p.state : "restarting",
      game: p?.cue ? path.basename(p.cue.path) : null,
      picture: shown,
      live: !!p?.live,
      scene: scene.checked ? scene.ok : null,
      problem: active() ? problem : null,
    };
  }
  let soon = null;
  function publish() {
    clearTimeout(soon);
    soon = null;
    const v = compose();
    const s = JSON.stringify(v);
    if (s !== lastView) {
      lastView = s;
      emit("mirror", v);
    }
    return v;
  }
  function publishSoon() {
    if (!soon) soon = setTimeout(publish, 1000);
  }

  return {
    start() {
      wiiLink.watch((evt) => {
        if (evt.type === "end" && port?.cue?.key === evt.key) port.consoleEnd = evt.method;
        if (evt.type === "frame") return; // the tick reads frames; sixty a second would be a waste
        tick();
      });
      obs.onConnected?.(() => {
        scene.checked = false;
        shown = null;
        heard = null;
        show();
      });
      timer = setInterval(tick, tickMs);
      timer.unref?.();
      if (saved.on && !configured) log.warn("[mirror] on, but config.local.js has no MIRROR_PORT { exe, iso }: nothing to start");
      tick();
      publish();
    },
    stop() {
      clearInterval(timer);
      if (port) kill(port, "the app is closing");
    },
    snapshot: compose,

    setOn(on) {
      on = !!on;
      if (on && !configured) return { ok: false, error: "Set MIRROR_PORT: { exe, iso } in config.local.js first, then restart the app" };
      if (saved.on !== on) {
        saved.on = on;
        save();
        problem = null;
        crashes = [];
        restartAt = 0;
        log.log(`[mirror] ${on ? "On: the app runs the port" : "Off: the port is closed"}`);
        tick();
      }
      return { ok: true, ...publish() };
    },
    setCut(on) {
      on = !!on;
      if (saved.cut !== on) {
        saved.cut = on;
        save();
        log.log(`[mirror] the cut is ${on ? "on: the port stays off air" : "off: the port shows again"}`);
        show();
      }
      return { ok: true, ...publish() };
    },
    toggleCut() { return this.setCut(!saved.cut); },
  };
}

module.exports = { createMirror };
