/**
 * The dock's status snapshot (health, the report/start buttons, the port map,
 * the clipper, OBS's health), rebuilt on a 2s tick and on demand.
 *
 * Everything is local: the current set and the tournament come from the
 * scoreboard store, start.gg's health dot from the event service's last read.
 * Nothing here makes a network call, so a rebuild can't stall on one.
 *
 * A rebuild is sent only when it differs from the last one sent, or 5s have
 * passed — the heartbeat that lets the dock tell a quiet app from a dead one.
 * The scoreboard itself reaches the dock as state patches, not through here.
 *
 * With more than one setup (lib/setups/), the ports, the set and the Slippi
 * light are the open tab's, and OBS is judged by the game and the set on air.
 */

const HEARTBEAT_MS = 5000;

const { evaluateReportability } = require("./report-set");
const { evaluateStartability }  = require("./start-set");
const { evaluate: judgeObs }    = require("../obs-health");

/** The Current Set card before anything is known about the loaded set. */
const emptyCurrentSet = (reason) => ({ setId: null, canReport: false, reason, canStart: false, startReason: reason });

/**
 * @param {object} ctx — `setups`, or one setup's own store and state
 * @param {() => object} portInfo — modes.portInfo: the port map and the
 *   heuristic that chose it, with each port's player name (a lone setup's;
 *   with `setups`, each brings its own)
 * @param {{ bairChannels?, obsScene?, pictures?, gameSwitch?, wiiOnAir? }} [air] — what's on air, for OBS's
 *   health; wiiOnAir: { problem(), audioInput(), mirrorShut(setup), ownPlayer(setup) } of lib/setups/on-air.js
 */
function createControlStatus(ctx, portInfo, { bairChannels = null, obsScene = null, pictures = null, gameSwitch = null, wiiOnAir = null } = {}) {
  const { store, event, startgg, clipperSettings, obs, io, state } = ctx; // store, state: Main's
  const alone = { store, state, portInfo };
  const open = () => ctx.setups?.open ?? alone;
  const onAir = () => ctx.setups?.onAir ?? alone;

  /** The clipper block — also served on its own by GET /api/clipper. */
  function clipperSnapshot() {
    return {
      settings: clipperSettings.get(),
      obs: obs.getStatus(),
      recentClips: state.recentClips,
      clipsThisGame: onAir().state.clipsThisGame,
    };
  }

  // When each Wii's game on now started, as this tick first saw it (state.js keeps
  // no start time), or came on air: the game's checks wait out its first seconds.
  const since = new Map();
  let airWas = null;

  function gameSinceOf(setup, now) {
    if (!setup.state.currentGameState) since.delete(setup);
    else if (!since.has(setup)) since.set(setup, now);
    return since.get(setup) ?? null;
  }

  /** Each picture, with whether its own Wii is in a game: `game` and `since` (picture-watch.js gives which Wii). */
  function picturesNow(now, air) {
    const seen = ctx.setups?.onStream ?? [air];
    const several = seen.length > 1;
    return (pictures?.snapshot() ?? []).flatMap((p) => {
      const s = p.wii ? ctx.setups?.get(p.wii) : air;
      if (p.role !== "game" || !s) return p.role === "game" ? [] : [p];
      // Nothing is wrong with the picture of a Wii whose mirror is closed, in the background or on a score card.
      if ((s !== air || several) && wiiOnAir?.mirrorShut(s)) return [];
      return [{ ...p, live: Boolean(s.state.currentGameState), since: gameSinceOf(s, now), onAir: seen.includes(s), of: s.name, shut: Boolean(wiiOnAir?.mirrorShut(s)), friendlies: s.tracking === false, ...(wiiOnAir?.ownPlayer?.(s) || gameSwitch?.ownPicture?.() ? { own: s.id } : {}) }];
    });
  }

  /**
   * OBS's lights and problems (lib/obs-health.js), with what the dock's
   * OBS health draws: the stream, the recording and each audio input's level.
   */
  function obsHealthBlock(now) {
    const air = onAir();
    const gameLive = Boolean(air.state.currentGameState);
    if (airWas !== air) since.delete(air);
    airWas = air;
    const gameSince = gameSinceOf(air, now);
    const sb = air.store.scoreboard();
    const setLoaded = Boolean(sb.setId) || sb.sides.some((s) => (s.players || []).some((p) => (p.tag || "").trim()));
    const f = obs.health ? obs.health(now) : null;
    const pages = io.pages ? io.pages() : [];
    const j = judgeObs(f, {
      setLoaded, gameLive, gameSince, pages,
      pictures: picturesNow(now, air), hiddenPage: pictures?.hiddenPage() ?? null,
      program: obsScene?.snapshot().program ?? null, bair: bairChannels?.facts() ?? null,
      gameInput: gameSwitch?.audioInput() ?? wiiOnAir?.audioInput(f?.gameAudio) ?? null,
      airProblem: wiiOnAir?.problem() ?? null, air: air.id,
    }, now);
    const inputs = (f?.inputs || [])
      .map((i) => ({
        name: i.name,
        // 3 dB steps: a level bar, not a meter, and fewer pushes.
        db: Math.round(i.levelDb / 3) * 3,
        muted: i.muted === true,
        silenced: i.volumeMul === 0,
        inMix: i.inMix,
        game: i.name === j.gameAudio,
      }))
      .sort((a, b) => (b.inMix - a.inMix) || a.name.localeCompare(b.name));
    return {
      monitor: Boolean(f?.monitor),
      connected: Boolean(f?.connected),
      error: f?.lastError ?? null,
      lights: j.lights,
      issues: j.issues,
      stream: { active: Boolean(f?.stream?.active), kbps: f?.stream?.kbps ?? 0, dropPct: f?.stream?.dropPct ?? 0 },
      record: { active: Boolean(f?.record?.active), paused: Boolean(f?.record?.paused) },
      fps: { now: f?.stats?.fps ?? null, target: f?.stats?.targetFps ?? null },
      expectRecording: Boolean(f?.expectRecording),
      gameAudio: j.gameAudio,
      gameAudioAuto: j.gameAudioAuto,
      gameAudioGuess: j.gameAudioGuess,
      inputs,
      sources: (f?.sources || []).length,
    };
  }

  /**
   * The whole control_status object. The one place its shape is written, so the
   * startup seed and the 2s rebuild can't disagree about which fields exist.
   */
  function compose({ currentSet }) {
    const now = Date.now();
    const src = open().state.source?.getStatus?.() ?? { connected: false };
    const ev = event?.status() ?? { state: "none", error: null };
    const t = store.tournament();
    return {
      // Up once an event read has succeeded; an error carries start.gg's wording.
      startgg: { ok: ev.state === "ok", state: ev.state, error: ev.error ?? null },
      slippi: Boolean(src.connected),
      slippiDetail: src,
      portMapping: open().portInfo(),
      currentSet,
      tournament: { name: t.name, eventName: t.eventName },
      startggEnabled: startgg.enabled,
      clipper: clipperSnapshot(),
      obsHealth: obsHealthBlock(now),
      ts: now,
    };
  }

  // Seeded so a dock that connects before the first tick still gets every field.
  state.lastControlStatus = compose({ currentSet: emptyCurrentSet("starting up") });

  /** Whether the dock's Report and Start apply to the loaded set. */
  function currentSetCard() {
    const desk = { startgg, store: open().store };
    const { setId } = desk.store.scoreboard();
    const { canReport, reason } = evaluateReportability(desk, setId);
    // Synchronous by contract — it reads a cache and schedules its own lookup
    // in the background, so the tick never waits on start.gg.
    const { canStart, reason: startReason } = evaluateStartability(desk, setId);
    return { setId, canReport, reason, canStart, startReason };
  }

  let sentJson = null;
  let sentAt = 0;

  /** Rebuild lastControlStatus; broadcast it if it changed or the heartbeat is due. */
  async function build() {
    const status = compose({ currentSet: currentSetCard() });
    state.lastControlStatus = status;
    const { ts, ...body } = status;
    const json = JSON.stringify(body);
    if (json !== sentJson || ts - sentAt >= HEARTBEAT_MS) {
      sentJson = json;
      sentAt = ts;
      io.emit("control_status", status);
    }
    return status;
  }

  // Many call sites ask for a refresh — several of them in a burst when the
  // operator clicks around. Concurrent callers share one in-flight rebuild.
  let inFlight = null;

  /**
   * Rebuild and broadcast. Never rejects — every caller is fire-and-forget, so a
   * failed rebuild resolves to the last good status instead.
   * @returns {Promise<object>}
   */
  function refresh() {
    if (inFlight) return inFlight;
    inFlight = build()
      .catch((e) => {
        console.warn(`[status] Refresh failed: ${e.message}`);
        return state.lastControlStatus;
      })
      .finally(() => { inFlight = null; });
    return inFlight;
  }

  return { refresh, clipperSnapshot };
}

module.exports = { createControlStatus, HEARTBEAT_MS };
