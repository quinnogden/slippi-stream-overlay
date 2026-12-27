/**
 * ObsClient — the only module that talks to OBS (obs-websocket v5).
 *
 * Two jobs on one socket: saving clips from the clip feed (Source Record's
 * replay buffer on the "Clip Feed" scene: lib/clips/feed.js, docs/CLIP-FEED.md)
 * for the combo clipper and the hand-save key, and watching OBS's health for
 * the dock's lights (lib/obs-health.js judges it). OBS's own replay buffer
 * isn't used.
 *
 * Returns typed { ok, error?, ... } results rather than throwing: every caller
 * is a fire-and-forget combo hit or an Express handler, and neither may take the
 * app down when OBS simply isn't open.
 *
 * Connection policy: OBS is frequently started after the app, restarted
 * mid-event, or not running at all. So the socket connects lazily, retries with
 * backoff for as long as Watch OBS or the clipper is on, and never rejects
 * upward. With both off it holds no socket at all.
 *
 * Health is gathered, never judged, here: a 3s poll of the stream, the
 * recording and OBS's stats, the audio meters (OBS pushes them ~20 times a
 * second), each input's mute and volume, and the browser sources that point at
 * this app. `health()` hands the raw facts over synchronously — control_status
 * is rebuilt every 2s and makes no network call.
 */

const crypto = require("crypto");
const { OBSWebSocket, EventSubscription } = require("obs-websocket-js");
const { NAMES, SOURCE_RECORD, MIN_SECONDS } = require("./clips/feed");

const RECONNECT_MIN_MS = 5000;
const RECONNECT_MAX_MS = 30000;
const TRANSITION_WAIT_MS = 1000;   // a transition made current that OBS still doesn't show is given up on after this
// A frozen OBS keeps its socket open and answers nothing, so every request and
// the connect itself give up: one that waited for ever would hold up whatever
// asked (a channel change, a clip, the poll) until the app was restarted. A
// script building scenes waits longer: opening a camera can take OBS seconds.
const REQUEST_TIMEOUT_MS = 8000;
const SCRIPT_TIMEOUT_MS = 30000;
const CONNECT_TIMEOUT_MS = 10000;
// Source Record's save answers as soon as it's asked; the file appears later
// and its path only arrives on the plugin's replay_buffer_saved event. Long
// enough to flush a 30s buffer to disk on a slow drive.
const SAVED_EVENT_TIMEOUT_MS = 15000;
// Source Record's replay_duration when its settings don't say (the plugin's default).
const PLUGIN_DEFAULT_SECONDS = 5;
const FEED = { sourceName: NAMES.feed, filterName: NAMES.filter };
// Ours, kept in the filter's settings (OBS saves keys a plugin doesn't know):
// the app turned the buffer off to close OBS, so the next connect turns it on.
const CLOSED_BY_APP = "slippi_app_closed_obs";
const FEED_STOP_MS = 10000;
// OBS takes the socket while it's still loading, and refuses every request with this until it's done.
const NOT_READY = 207;
const READY_WAIT_MS = 60000;

// While connected: the stream, the recording and the stats, this often.
const POLL_MS = 3000;
// The browser sources are listed at connect, after any input or scene change,
// and this often regardless.
const SOURCES_MS = 60000;
// Dropped and lagged frames are rates over this much history.
const WINDOW_MS = 60000;
// A level shows the loudest peak in this window: the dock samples it every 2s.
const PEAK_HOLD_MS = 2000;
// An input missing from the meters this long has left the mix (it was removed,
// or it isn't in the scene on air).
const METER_GONE_MS = 5000;
const LOUD_MUL = 0.001;  // -60 dBFS: anything quieter is silence
const CLIP_MUL = 0.944;  // -0.5 dBFS

/** Whether the socket should be open at all. */
const wanted = (s) => Boolean(s?.obsMonitor || s?.enabled);

const toDb = (mul) => (mul > 0 ? Math.max(-100, Math.round(200 * Math.log10(mul)) / 10) : -100);

/**
 * The page a browser source shows, when it's one of this app's overlays:
 * "/o/side-panel?panel=player-1". Anything else (a local file, another site,
 * another port) is null.
 */
function overlayPage(url, port) {
  let u;
  try { u = new URL(String(url || "")); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const p = u.port || (u.protocol === "https:" ? "443" : "80");
  if (p !== String(port) || !u.pathname.startsWith("/o/")) return null;
  return u.pathname + u.search;
}

/** A BMP's mean brightness, 0–255 (24- or 32-bit, either row order); 0 for anything it can't read. */
function bmpLevel(b) {
  if (b.length < 54 || b.toString("latin1", 0, 2) !== "BM") return 0;
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), h = Math.abs(b.readInt32LE(22)), bpp = b.readUInt16LE(28) / 8;
  if (!(w > 0 && h > 0 && (bpp === 3 || bpp === 4))) return 0;
  const row = Math.ceil((w * bpp) / 4) * 4;
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = off + y * row + x * bpp;
      if (p + 2 >= b.length) return 0;
      sum += b[p] + b[p + 1] + b[p + 2];
    }
  }
  return sum / (w * h * 3);
}

/** The title in a capture's `window` setting: "title:class:exe", with # and : written #22 and #3A. */
const windowTitle = (value) => String(value).split(":")[0].replace(/#3A/g, ":").replace(/#22/g, "#");

function freshHealth() {
  return {
    connectedAt: null,
    targetFps: null,
    stream: null,          // { active, reconnecting, congestion, kbps, dropPct, zeroSince }
    record: null,          // { active, paused }
    stats: null,           // { diskMb, fps, targetFps, renderLagPct, encodeLagPct, lowFpsSince }
    samples: [],           // the counters behind the rates, newest last
    inputs: new Map(),     // name → meter, mute and volume
    sources: [],           // [{ name, page, listedAt }]
  };
}

class ObsClient {
  /**
   * @param {() => object} getSettings — live clipper settings (see clipper-settings.js)
   * @param {{ port?: number, requestTimeoutMs?: number }} [opts] — the app's port, to know its own browser sources
   */
  constructor(getSettings, { port = null, requestTimeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    this._getSettings = getSettings;
    this._port = port;
    this._obs = new OBSWebSocket();
    this._connected = false;
    this._connecting = false;
    this._bufferActive = null;   // the clip feed's buffer running; null = not yet known
    this._feed = { missing: null, seconds: null, problem: null };
    this._feedReading = null;
    this._feedStopped = false;   // turned off on purpose, to close OBS (stopFeedToClose)
    this._lastError = null;
    this._retryMs = RECONNECT_MIN_MS;
    this._retryTimer = null;
    this._appliedUrl = null;
    this._appliedPassword = null;
    this._savedWaiters = [];
    this._health = freshHealth();
    this._downSince = Date.now();
    this._pollTimer = null;
    this._sourcesTimer = null;
    this._sourcesSoon = null;
    this._polling = false;
    this._listing = false;
    this._connectedHandlers = [];
    this._timeoutMs = requestTimeoutMs;
    this._pending = new Set();       // each request out: its reject, for the socket closing under it
    this._unansweredSince = null;    // when the first request since OBS's last answer went out

    this._obs.on("ConnectionClosed", () => {
      const wasConnected = this._connected;
      this._connected = false;
      this._bufferActive = null;
      this._feedStopped = false;
      this._feed = { missing: null, seconds: null, problem: null };
      this._stopWatching();
      this._dropPending();
      if (wasConnected) {
        this._downSince = Date.now();
        console.log("[obs] Disconnected");
      }
      this._scheduleReconnect();
    });

    // Where a clip landed: Source Record's own event, the only word of the path.
    // One event per save, in order: a hand save overlapping a combo's must not
    // hand both the first file (the library would list one clip twice).
    this._obs.on("VendorEvent", ({ vendorName, eventType, eventData }) => {
      if (vendorName !== SOURCE_RECORD.vendor || eventType !== "replay_buffer_saved") return;
      if (eventData?.source && eventData.source !== NAMES.feed) return;
      this._savedWaiters.shift()?.(eventData?.path || null);
    });

    // The feed's filter turned off or on, retuned, added or removed.
    for (const ev of ["SourceFilterEnableStateChanged", "SourceFilterSettingsChanged", "SourceFilterCreated", "SourceFilterRemoved", "SourceFilterNameChanged", "InputRemoved", "SceneRemoved", "SceneNameChanged"]) {
      this._obs.on(ev, () => { this._readFeed().catch(() => {}); });
    }

    // The stream and the recording change at once, not on the next poll.
    this._obs.on("StreamStateChanged", ({ outputActive, outputState }) => {
      const h = this._health;
      const reconnecting = outputState === "OBS_WEBSOCKET_OUTPUT_RECONNECTING";
      h.stream = { ...(h.stream || { congestion: 0, kbps: 0, dropPct: 0, zeroSince: null }), active: Boolean(outputActive), reconnecting };
      const said = {
        OBS_WEBSOCKET_OUTPUT_STARTED: "Stream started",
        OBS_WEBSOCKET_OUTPUT_STOPPED: "Stream stopped",
        OBS_WEBSOCKET_OUTPUT_RECONNECTING: "Stream dropped — OBS is reconnecting",
        OBS_WEBSOCKET_OUTPUT_RECONNECTED: "Stream reconnected",
      }[outputState];
      if (said) console.log(`[obs] ${said}`);
    });
    this._obs.on("RecordStateChanged", ({ outputActive, outputState }) => {
      this._health.record = { active: Boolean(outputActive), paused: outputState === "OBS_WEBSOCKET_OUTPUT_PAUSED" };
    });

    this._obs.on("InputVolumeMeters", ({ inputs }) => this._onMeters(inputs, Date.now()));
    this._obs.on("InputMuteStateChanged", ({ inputName, inputMuted }) => {
      const m = this._health.inputs.get(inputName);
      if (m) m.muted = Boolean(inputMuted);
    });
    this._obs.on("InputVolumeChanged", ({ inputName, inputVolumeMul }) => {
      const m = this._health.inputs.get(inputName);
      if (m) m.volumeMul = inputVolumeMul;
    });
    this._obs.on("InputNameChanged", ({ oldInputName, inputName }) => {
      const inputs = this._health.inputs;
      if (inputs.has(oldInputName)) {
        inputs.set(inputName, inputs.get(oldInputName));
        inputs.delete(oldInputName);
      }
      this._listSourcesSoon();
    });
    // Each event has a collection of its own (docs/OBS.md): loading another
    // changes every scene and source at once, with no InputRemoved for the
    // old ones, so it's handled like a connect.
    this._obs.on("CurrentSceneCollectionChanged", ({ sceneCollectionName }) => {
      console.log(`[obs] Scene collection: ${sceneCollectionName}`);
      this._health.inputs = new Map();
      this._listSourcesSoon();
      this._fresh({ collection: true });
    });
    this._obs.on("InputRemoved", ({ inputName }) => {
      this._health.inputs.delete(inputName);
      this._listSourcesSoon();
    });
    // A new or edited browser source, or a scene change (a source that shuts
    // down while hidden only loads once it shows).
    for (const ev of ["InputCreated", "InputSettingsChanged", "CurrentProgramSceneChanged", "CurrentPreviewSceneChanged", "SceneItemEnableStateChanged"]) {
      this._obs.on(ev, () => this._listSourcesSoon());
    }
  }

  /** Synchronous snapshot for control_status — rebuilt every 2s, so no I/O. */
  getStatus() {
    const s = this._getSettings();
    return {
      enabled: Boolean(s?.enabled),
      connected: this._connected,
      url: s?.obsUrl ?? "",
      bufferActive: this._bufferActive,
      feedProblem: this._feed.problem,
      lastError: this._lastError,
    };
  }

  /** The clip feed as last read: { active, seconds, problem } (problem: what's wrong, or null). Synchronous. */
  clipFeedStatus() {
    return { active: this._bufferActive, seconds: this._feed.seconds, problem: this._feed.problem };
  }

  /**
   * Everything known about OBS's health, unjudged (lib/obs-health.js judges
   * it). Synchronous: read on control_status's 2s tick.
   */
  health(now = Date.now()) {
    const s = this._getSettings() || {};
    const h = this._health;
    const inputs = [];
    for (const [name, m] of h.inputs) {
      const inMix = now - m.seenAt <= METER_GONE_MS;
      inputs.push({
        name,
        inMix,
        levelDb: inMix ? toDb(m.levelMul) : -100,
        lastLoudAt: m.lastLoudAt,
        lastClipAt: m.lastClipAt,
        firstSeenAt: m.firstSeenAt,
        muted: m.muted,
        volumeMul: m.volumeMul,
      });
    }
    return {
      monitor: Boolean(s.obsMonitor),
      clipper: Boolean(s.enabled),
      expectRecording: Boolean(s.obsExpectRecording),
      gameAudio: s.obsGameAudio || "",
      url: s.obsUrl || "",
      connected: this._connected,
      connectedAt: h.connectedAt,
      downSince: this._connected ? null : this._downSince,
      unansweredSince: this._connected ? this._unansweredSince : null,
      lastError: this._lastError,
      bufferActive: this._bufferActive,
      feedProblem: this._feed.problem,
      stream: h.stream,
      record: h.record,
      stats: h.stats,
      inputs,
      sources: h.sources,
    };
  }

  /**
   * Bring the connection in line with current settings.
   * Called at startup and whenever the dock saves.
   */
  applySettings() {
    const s = this._getSettings();

    if (!wanted(s)) {
      this._teardown();
      return;
    }

    const changed = s.obsUrl !== this._appliedUrl || s.obsPassword !== this._appliedPassword;
    if (changed && this._connected) {
      // Address or password moved — drop the old socket so the new one is used.
      this._teardown();
    }
    this._connect().catch(() => {});
  }

  /**
   * Save a clip from the clip feed now: Source Record's replay_buffer_save,
   * then the path from its replay_buffer_saved event.
   * @returns {Promise<{ ok: boolean, path?: string|null, error?: string }>}
   */
  async saveClip() {
    const conn = await this._connect();
    if (!conn.ok) return conn;
    if (this._feedStopped) return { ok: false, error: "OBS is closing" };

    try {
      await this._readFeed();
      if (this._bufferActive !== true) {
        if (this._feed.missing || !this._getSettings().autoStartBuffer) {
          return { ok: false, error: `Can't save a clip: ${this._feed.problem}` };
        }
        await this._startFeed();
        // A buffer started this instant holds nothing worth saving. Say so
        // rather than writing a clip of the last half-second.
        return { ok: false, error: "The clip feed's buffer was off — started it now. This combo wasn't captured; the next one will be." };
      }

      const saved = this._waitForSavedPath();
      const { responseData: r = {} } = await this._call("CallVendorRequest", {
        vendorName: SOURCE_RECORD.vendor, requestType: "replay_buffer_save",
        requestData: { source: NAMES.feed, filter: NAMES.filter },
      });
      if (r.success === false) {
        saved.cancel();
        return { ok: false, error: `Source Record didn't save: ${r.error || "no reason given"}` };
      }
      const savedPath = await saved;

      this._lastError = null;
      return { ok: true, path: savedPath };
    } catch (e) {
      const msg = e?.message ?? String(e);
      this._lastError = msg;
      if (/vendor/i.test(msg)) return { ok: false, error: "Source Record isn't in OBS (install it: docs/CLIP-FEED.md)" };
      return { ok: false, error: `OBS request failed: ${msg}` };
    }
  }

  /**
   * Read the feed's filter: there, on, its buffer on and how long. Settings
   * OBS hands back are only what differs from the plugin's defaults, so a
   * missing `replay_buffer` is off and a missing length is the plugin's 5s.
   */
  _readFeed() {
    if (!this._connected) return Promise.resolve();
    if (this._feedReading) return this._feedReading;
    this._feedReading = (async () => {
      let f;
      try {
        const { filterEnabled, filterSettings: st = {} } = await this._call("GetSourceFilter", FEED);
        const seconds = Number(st.replay_duration ?? PLUGIN_DEFAULT_SECONDS);
        const on = Boolean(filterEnabled) && st.replay_buffer === true;
        const problem = !filterEnabled ? `"${NAMES.filter}" is turned off in OBS`
          : st.replay_buffer !== true ? `"${NAMES.filter}" has its replay buffer off`
          : seconds < MIN_SECONDS ? `the clip feed keeps only ${seconds}s (it needs ${MIN_SECONDS}s or more)`
          : null;
        f = { missing: false, seconds, problem, active: on, closedByApp: st[CLOSED_BY_APP] === true };
      } catch {
        f = { missing: true, seconds: null, active: false,
          problem: `OBS has no "${NAMES.filter}" on "${NAMES.feed}" (run app/scripts/clip-feed-obs.js)` };
      }
      const was = this._bufferActive;
      this._feed = { missing: f.missing, seconds: f.seconds, problem: f.problem, closedByApp: Boolean(f.closedByApp) };
      this._bufferActive = f.active;
      if (was !== f.active && f.active === false && !this._feedStopped && !f.closedByApp && this._getSettings()?.enabled) {
        console.warn(`[clipper] The clip feed isn't recording: ${f.problem} — clips can't be saved until it is`);
      }
    })().finally(() => { this._feedReading = null; });
    return this._feedReading;
  }

  /**
   * Stop the feed's buffer and start it again, which empties it. Source
   * Record never updates an encoder that's running, so a change to the
   * encoder's own settings (the keyframe interval) waits for this: off, then
   * off again once the stop has landed (that's when the idle encoder is
   * dropped), then on, which makes a new one from the filter's settings.
   */
  restartFeedBuffer() {
    return this._ask(async () => {
      const set = (replay_buffer) => this._call("SetSourceFilterSettings", { ...FEED, filterSettings: { replay_buffer }, overlay: true });
      await set(false);
      await new Promise((r) => setTimeout(r, 1500));
      await set(false);
      await new Promise((r) => setTimeout(r, 300));
      await set(true);
      return {};
    });
  }

  /** Turn the feed's filter and its buffer on. */
  async _startFeed() {
    await this._call("SetSourceFilterSettings", { ...FEED, filterSettings: { replay_buffer: true, [CLOSED_BY_APP]: false }, overlay: true });
    await this._call("SetSourceFilterEnabled", { ...FEED, filterEnabled: true });
    console.log("[clipper] Started the clip feed's buffer");
    await this._readFeed();
  }

  /** What OBS is sending or recording, in words: closing it would cut these off (or ask first). */
  busyOutputs() {
    return this._ask(async () => {
      const on = async (req) => { try { return Boolean((await this._call(req)).outputActive); } catch { return false; } };
      const outputs = [];
      if ((await this._call("GetStreamStatus")).outputActive) outputs.push("the stream");
      if ((await this._call("GetRecordStatus")).outputActive) outputs.push("the recording");
      // These two refuse on an OBS without them.
      if (await on("GetVirtualCamStatus")) outputs.push("the virtual camera");
      if (await on("GetReplayBufferStatus")) outputs.push("OBS's own replay buffer");
      return { outputs };
    });
  }

  /**
   * Turn the feed's buffer off so OBS can close (lib/obs-close.js), and wait
   * until its output has stopped, not just the setting. No feed, or one that's
   * off already, is nothing to do. Clips are refused until OBS is back.
   */
  stopFeedToClose() {
    return this._ask(async () => {
      this._feedStopped = true;
      await this._readFeed();
      if (this._feed.missing || !this._bufferActive) return {};
      await this._call("SetSourceFilterSettings", { ...FEED, filterSettings: { replay_buffer: false, [CLOSED_BY_APP]: true }, overlay: true });
      const until = Date.now() + FEED_STOP_MS;
      for (;;) {
        const { outputs = [] } = await this._call("GetOutputList");
        if (!outputs.some((o) => o.outputActive && String(o.outputName).includes(NAMES.filter))) return {};
        if (Date.now() > until) throw new Error("the clip buffer didn't stop");
        await new Promise((r) => setTimeout(r, 100));
      }
    });
  }

  /** OBS isn't closing after all: the buffer back on, if stopFeedToClose turned it off. */
  undoStopFeed() {
    return this._ask(async () => {
      this._feedStopped = false;
      await this._readFeed();
      if (this._feed.closedByApp) await this._startFeed();
      return {};
    });
  }

  /**
   * Press a browser source's "Refresh cache of current page" — the fix for an
   * overlay that failed to load (a browser source never retries by itself).
   */
  async refreshBrowserSource(inputName) {
    if (!this._connected) return { ok: false, error: "Not connected to OBS" };
    try {
      await this._call("PressInputPropertiesButton", { inputName, propertyName: "refreshnocache" });
      console.log(`[obs] Refreshed the browser source "${inputName}"`);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `OBS request failed: ${e?.message ?? e}`, notReady: e?.code === NOT_READY };
    }
  }

  /** Refresh every browser source showing one of this app's overlays. */
  async reloadOverlays() {
    if (!this._connected) return { ok: false, error: "Not connected to OBS" };
    await this._listSources();
    const names = this._health.sources.map((s) => s.name);
    if (!names.length) return { ok: false, error: "OBS has no browser sources showing this app's overlays" };
    const failed = [];
    for (const name of names) {
      const r = await this.refreshBrowserSource(name);
      if (!r.ok) failed.push(`${name} (${r.error})`);
    }
    return failed.length ? { ok: false, error: `Couldn't refresh ${failed.join(", ")}` } : { ok: true, count: names.length };
  }

  /**
   * Run fn each time the socket connects (and reconnects), and each time OBS
   * loads another scene collection: either way every scene and source may be
   * new. fn gets { collection: true } for the second, when what a module
   * believed about its sources (a clip playing, a camera shown) is stale
   * though the socket never dropped.
   */
  onConnected(fn) { this._connectedHandlers.push(fn); }

  /** OBS is new to us: a connect, or another scene collection loaded. */
  _fresh(why) {
    for (const fn of this._connectedHandlers) {
      try { fn(why); } catch (err) { console.error("[obs] a connect handler threw:", err); }
    }
    // A script only does what it was asked: --list and --dry-run change nothing.
    if (this._script) return;
    // The feed's state, and with the clipper on, its buffer started now
    // rather than at the first combo (which it would then miss).
    const s = this._getSettings() || {};
    this._readFeed()
      .then(() => (this._bufferActive === false && !this._feed.missing && !this._feedStopped
        && (this._feed.closedByApp || (s.enabled && s.autoStartBuffer)) ? this._startFeed() : null))
      .catch(() => { /* cosmetic here; a save reads it again */ });
  }

  /**
   * Turn a scene's items on or off by their source's name: { [sourceName]: bool }.
   * The app's one standing scene change (lib/bair/gameplay-cams.js): which
   * layout's cameras the Bair gameplay scene draws. A missing scene or item
   * answers ok: false.
   */
  setSceneItemsEnabled(sceneName, enabled) {
    return this._ask(async () => {
      for (const [sourceName, on] of Object.entries(enabled)) {
        const { sceneItemId } = await this._call("GetSceneItemId", { sceneName, sourceName });
        await this._call("SetSceneItemEnabled", { sceneName, sceneItemId, sceneItemEnabled: Boolean(on) });
      }
      return {};
    });
  }

  // ── Switching scenes (the Bair channels) ────────────────────────────────────
  //
  // lib/bair/channels.js changes the program scene in steps, each with its own
  // transition, and waits for OBS to say each one ended; lib/bair/replay-tv.js
  // plays ZAINITH's clips one by one in a media source. These say it to OBS.

  /**
   * Hear one of OBS's own events, for the life of the client (the socket is
   * the same object across reconnects): CurrentProgramSceneChanged,
   * SceneTransitionEnded, SceneListChanged, MediaInputPlaybackEnded…
   */
  onObsEvent(name, fn) {
    this._obs.on(name, (data) => {
      try { fn(data); } catch (err) { console.error(`[obs] a ${name} handler threw:`, err); }
    });
  }

  /** Every scene's name and the one on the program. */
  scenes() {
    return this._ask(async () => {
      const { scenes, currentProgramSceneName } = await this._call("GetSceneList");
      return { scenes: scenes.map((s) => s.sceneName), program: currentProgramSceneName };
    });
  }

  /** Every transition ({ name, kind }), and the current one with its duration. */
  transitions() {
    return this._ask(async () => {
      const r = await this._call("GetSceneTransitionList");
      const cur = await this._call("GetCurrentSceneTransition");
      return {
        transitions: r.transitions.map((t) => ({ name: t.transitionName, kind: t.transitionKind })),
        current: { name: cur.transitionName, durationMs: cur.transitionDuration ?? null },
      };
    });
  }

  /**
   * Make a transition current and wait until it is. OBS answers the switch
   * before it's made (its UI thread does it a moment later: measured on
   * 33.0.3), and settings sent in between go to the transition before: refused
   * by a Fade, laid over any other's own.
   */
  async _makeTransitionCurrent(name) {
    await this._call("SetCurrentSceneTransition", { transitionName: name });
    for (const until = Date.now() + TRANSITION_WAIT_MS; ;) {
      if ((await this._call("GetCurrentSceneTransition")).transitionName === name) return;
      if (Date.now() >= until) throw new Error(`OBS didn't switch to the transition "${name}"`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  /**
   * Put `sceneName` on the program through `transition` (its name), at
   * `durationMs` when given, with `settings` laid over the transition's own
   * first when given (the Bair Move's easing for this hop). The current
   * transition stays changed: the caller puts the operator's back when it's
   * done (setTransition).
   */
  switchScene(sceneName, transition, durationMs, settings) {
    return this._ask(async () => {
      if (transition && settings) await this._makeTransitionCurrent(transition);
      else if (transition) await this._call("SetCurrentSceneTransition", { transitionName: transition });
      if (durationMs != null) await this._call("SetCurrentSceneTransitionDuration", { transitionDuration: Math.round(durationMs) });
      if (settings) await this._call("SetCurrentSceneTransitionSettings", { transitionSettings: settings, overlay: true });
      await this._call("SetCurrentProgramScene", { sceneName });
      return {};
    });
  }

  /**
   * Lay `settings` over a transition's own. obs-websocket only reaches the
   * current transition's, so it's made current for the change and the one
   * before put back.
   */
  setTransitionSettings(name, settings) {
    return this._ask(async () => {
      const before = await this._call("GetCurrentSceneTransition");
      try {
        await this._makeTransitionCurrent(name);
        await this._call("SetCurrentSceneTransitionSettings", { transitionSettings: settings, overlay: true });
      } finally {
        if (before.transitionName !== name) await this._call("SetCurrentSceneTransition", { transitionName: before.transitionName });
      }
      return {};
    });
  }

  /** The current transition by name, and its duration when given. */
  setTransition(name, durationMs) {
    return this._ask(async () => {
      await this._call("SetCurrentSceneTransition", { transitionName: name });
      if (durationMs != null) await this._call("SetCurrentSceneTransitionDuration", { transitionDuration: Math.round(durationMs) });
      return {};
    });
  }

  /** An input's settings, as OBS holds them. */
  inputSettings(inputName) {
    return this._ask(async () => {
      const { inputKind, inputSettings } = await this._call("GetInputSettings", { inputName });
      return { settings: inputSettings, kind: inputKind };
    });
  }

  /** Lay `settings` over an input's own. */
  setInputSettings(inputName, settings) {
    return this._ask(async () => {
      await this._call("SetInputSettings", { inputName, inputSettings: settings, overlay: true });
      return {};
    });
  }

  /**
   * The windows OBS offers a capture, as its own properties window lists them:
   * [{ value, title }], `value` what goes in the capture's `window` setting.
   * Only the ones that are open: OBS also lists the one that's set, open or not.
   */
  captureWindows(inputName) {
    return this._ask(async () => {
      const { propertyItems = [] } = await this._call("GetInputPropertiesListPropertyItems", { inputName, propertyName: "window" });
      return { windows: propertyItems.filter((i) => i.itemEnabled !== false && i.itemValue).map((i) => ({ value: String(i.itemValue), title: windowTitle(i.itemValue) })) };
    });
  }

  /** Lay `transform` over a scene's item, found by its source's name. */
  moveSceneItem(sceneName, sourceName, transform) {
    return this._ask(async () => {
      const { sceneItemId } = await this._call("GetSceneItemId", { sceneName, sourceName });
      await this._call("SetSceneItemTransform", { sceneName, sceneItemId, sceneItemTransform: transform });
      return {};
    });
  }

  /** Whose sound the clip feed records. Source Record takes another source as it runs, with nothing lost. */
  setFeedAudio(inputName) {
    return this._ask(async () => {
      await this._call("SetSourceFilterSettings", { ...FEED, filterSettings: { audio_source: inputName }, overlay: true });
      return {};
    });
  }

  /** Play a media source from its start again (the same file set again doesn't). */
  restartMedia(inputName) {
    return this._ask(async () => {
      await this._call("TriggerMediaInputAction", { inputName, mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART" });
      return {};
    });
  }

  /** Where a media source is in its file: { state, cursor, duration } (ms, the file's own time whatever the speed). */
  mediaStatus(inputName) {
    return this._ask(async () => {
      const m = await this._call("GetMediaInputStatus", { inputName });
      return { state: m.mediaState, cursor: m.mediaCursor, duration: m.mediaDuration };
    });
  }

  /** A scene's items: [{ source, id, enabled }], bottom first. */
  sceneItems(sceneName) {
    return this._ask(async () => {
      const { sceneItems } = await this._call("GetSceneItemList", { sceneName });
      return { items: sceneItems.map((i) => ({ source: i.sourceName, id: i.sceneItemId, enabled: Boolean(i.sceneItemEnabled) })) };
    });
  }

  /**
   * How bright a source's picture is now, 0–255 (an 8×8 screenshot of the
   * source itself, shown or not): 0 is no picture. lib/clips/clip-tv.js waits
   * on it for a hidden media source's first frame.
   */
  sourcePicture(sourceName) {
    return this._ask(async () => {
      const { imageData } = await this._call("GetSourceScreenshot", { sourceName, imageFormat: "bmp", imageWidth: 8, imageHeight: 8 });
      return { level: bmpLevel(Buffer.from(String(imageData).split(",").pop(), "base64")) };
    });
  }

  /**
   * One look at a source for lib/picture-watch.js: { showing } false when no
   * scene shows it, else how bright it is (0–255) and a `print` of its
   * picture, equal for two looks only when nothing in it changed. A source
   * with no picture at all (a camera unplugged) has OBS refuse the
   * screenshot: { showing, level: 0, print: null }.
   */
  lookAt(sourceName) {
    return this._ask(async () => {
      const { videoShowing } = await this._call("GetSourceActive", { sourceName });
      if (!videoShowing) return { showing: false };
      try {
        const { imageData } = await this._call("GetSourceScreenshot", { sourceName, imageFormat: "bmp", imageWidth: 160, imageHeight: 90 });
        const bmp = Buffer.from(String(imageData).split(",").pop(), "base64");
        return { showing: true, level: bmpLevel(bmp), print: crypto.createHash("sha1").update(bmp).digest("hex") };
      } catch (e) {
        if (e?.code == null) throw e;   // no answer: OBS's trouble, not the source's
        return { showing: true, level: 0, print: null };
      }
    });
  }

  /**
   * Start a source again when its picture is black or stuck: what the
   * operator would do by hand in its properties. A camera reopens its device
   * on any settings change, an empty one included; a game capture hooks the
   * game again only when one of a few settings changes, so "capture
   * third-party overlays" is flipped and put back.
   */
  restartInput(inputName) {
    return this._ask(async () => {
      const { inputKind, inputSettings: st = {} } = await this._call("GetInputSettings", { inputName });
      const set = (inputSettings) => this._call("SetInputSettings", { inputName, inputSettings, overlay: true });
      if (inputKind === "game_capture") {
        const was = st.capture_overlays === true;
        await set({ capture_overlays: !was });
        try { await new Promise((r) => setTimeout(r, 300)); }
        finally { await set({ capture_overlays: was }); }
      } else {
        await set({});
      }
      console.log(`[obs] Restarted "${inputName}"`);
      return {};
    });
  }

  /** The loaded scene collection's name. */
  collection() {
    return this._ask(async () => ({ name: (await this._call("GetSceneCollectionList")).currentSceneCollectionName }));
  }

  /** The names of the hotkeys OBS and its plugins have: a loaded plugin's are among them. */
  hotkeyNames() {
    return this._ask(async () => ({ names: (await this._call("GetHotkeyList")).hotkeys }));
  }

  /** Jump a media source to `ms` into its file. */
  setMediaCursor(inputName, ms) {
    return this._ask(async () => {
      await this._call("SetMediaInputCursor", { inputName, mediaCursor: Math.max(0, Math.round(ms)) });
      return {};
    });
  }

  // ── Scene building ──────────────────────────────────────────────────────────
  //
  // For a script run by hand to lay out scenes (app/scripts/bair-obs.js), never
  // the app's own flow. The script decides what goes where; these say it to
  // OBS. Each answers { ok, error?, … } like everything else here.

  /** Connect once for a script: no retrying, and close() ends it for good. */
  async connectOnce() {
    this._closed = false;
    this._script = true;
    this._timeoutMs = SCRIPT_TIMEOUT_MS;
    const r = await this._connect();
    if (!r.ok) this.close();
    return r;
  }

  /**
   * One request to OBS. Every request goes through here: obs-websocket-js
   * never settles one whose answer doesn't come, whether OBS froze or the
   * socket closed first.
   */
  _call(request, data) {
    this._unansweredSince ??= Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(reject, new Error(`OBS didn't answer ${request} in ${this._timeoutMs / 1000}s`)), this._timeoutMs);
      timer.unref?.();
      const drop = () => done(reject, new Error("OBS closed before it answered"));
      const done = (settle, value) => { clearTimeout(timer); this._pending.delete(drop); settle(value); };
      this._pending.add(drop);
      this._obs.call(request, data).then(
        (r) => { this._unansweredSince = null; done(resolve, r); },
        // A refusal is an answer too.
        (e) => { this._unansweredSince = null; done(reject, e); },
      );
    });
  }

  _dropPending() {
    for (const drop of [...this._pending]) drop();
    this._unansweredSince = null;
  }

  close() {
    this._closed = true;
    this._teardown();
  }

  async _ask(fn) {
    if (!this._connected) return { ok: false, error: "Not connected to OBS" };
    try {
      return { ok: true, ...(await fn()) };
    } catch (e) {
      // `code` is there only when OBS itself said no: none is no answer at all.
      return { ok: false, error: `OBS request failed: ${e?.message ?? e}`, ...(e?.code != null ? { code: e.code } : {}) };
    }
  }

  /** The scene collection's name, the scene names, every input's name and kind, and the canvas size. */
  sceneLayout() {
    return this._ask(async () => {
      const { scenes } = await this._call("GetSceneList");
      const { inputs } = await this._call("GetInputList");
      const { baseWidth, baseHeight } = await this._call("GetVideoSettings");
      const { inputKinds } = await this._call("GetInputKindList");
      const { currentSceneCollectionName } = await this._call("GetSceneCollectionList");
      return {
        collection: currentSceneCollectionName,
        scenes: scenes.map((s) => s.sceneName),
        inputs: inputs.map((i) => ({ name: i.inputName, kind: i.inputKind })),
        canvas: { w: baseWidth, h: baseHeight },
        kinds: inputKinds,
      };
    });
  }

  /** A scene by that name, made if it isn't there. */
  ensureScene(sceneName) {
    return this._ask(async () => {
      const { scenes } = await this._call("GetSceneList");
      if (scenes.some((s) => s.sceneName === sceneName)) return { created: false };
      await this._call("CreateScene", { sceneName });
      return { created: true };
    });
  }

  /** A scene under a new name; every scene that holds it goes on holding it. */
  renameScene(sceneName, newSceneName) {
    return this._ask(async () => { await this._call("SetSceneName", { sceneName, newSceneName }); return {}; });
  }

  /** The scene's item showing `sourceName`, or ok: false when it isn't in it. Changes nothing. */
  findSceneItem(sceneName, sourceName) {
    return this._ask(async () => {
      const { sceneItemId } = await this._call("GetSceneItemId", { sceneName, sourceName });
      return { sceneItemId };
    });
  }

  /** The scene's item showing `sourceName`, added if it isn't in the scene yet. */
  ensureSceneItem(sceneName, sourceName) {
    return this._ask(async () => {
      try {
        const { sceneItemId } = await this._call("GetSceneItemId", { sceneName, sourceName });
        return { sceneItemId, created: false };
      } catch {
        const { sceneItemId } = await this._call("CreateSceneItem", { sceneName, sourceName });
        return { sceneItemId, created: true };
      }
    });
  }

  /**
   * An input of `inputKind` by that name with these settings, made in
   * `sceneName` if it doesn't exist (with `initial` under them: what only a
   * new one starts with, such as an empty playlist the app then keeps); an
   * existing one is updated and added to the scene if it isn't in it.
   */
  ensureInput(sceneName, inputName, inputKind, inputSettings, initial = {}) {
    return this._ask(async () => {
      const { inputs } = await this._call("GetInputList");
      if (!inputs.some((i) => i.inputName === inputName)) {
        const { sceneItemId } = await this._call("CreateInput", { sceneName, inputName, inputKind, inputSettings: { ...initial, ...inputSettings } });
        return { sceneItemId, created: true };
      }
      await this._call("SetInputSettings", { inputName, inputSettings, overlay: true });
      const item = await this.ensureSceneItem(sceneName, inputName);
      if (!item.ok) throw new Error(item.error);
      return { sceneItemId: item.sceneItemId, created: false };
    });
  }

  /** A new input in a scene, its item off from the start: nothing is seen or heard of it until it's turned on. */
  addInputOff(sceneName, inputName, inputKind, inputSettings) {
    return this._ask(async () => {
      const { sceneItemId } = await this._call("CreateInput", { sceneName, inputName, inputKind, inputSettings, sceneItemEnabled: false });
      return { sceneItemId };
    });
  }

  /** A source that exists, put in a scene as well, off. */
  addItemOff(sceneName, sourceName) {
    return this._ask(async () => {
      const { sceneItemId } = await this._call("CreateSceneItem", { sceneName, sourceName, sceneItemEnabled: false });
      return { sceneItemId };
    });
  }

  /** Where an item is in its scene's stack, 0 at the bottom; `index` moves it there. */
  sceneItemIndex(sceneName, sceneItemId, index) {
    return this._ask(async () => {
      if (Number.isInteger(index)) await this._call("SetSceneItemIndex", { sceneName, sceneItemId, sceneItemIndex: index });
      return { index: (await this._call("GetSceneItemIndex", { sceneName, sceneItemId })).sceneItemIndex };
    });
  }

  /** An input's volume (1 = 0 dB); `volume` sets it. */
  inputVolume(inputName, volume) {
    return this._ask(async () => {
      if (volume != null) await this._call("SetInputVolume", { inputName, inputVolumeMul: volume });
      return { volume: (await this._call("GetInputVolume", { inputName })).inputVolumeMul };
    });
  }

  /** A source's filters: [{ name, kind, enabled, settings }]. */
  sourceFilters(sourceName) {
    return this._ask(async () => {
      const { filters } = await this._call("GetSourceFilterList", { sourceName });
      return { filters: filters.map((f) => ({ name: f.filterName, kind: f.filterKind, enabled: f.filterEnabled !== false, settings: f.filterSettings ?? {} })) };
    });
  }

  /** Take every item of `sourceName` out of a scene: { removed } (0 when there were none, or no such scene). */
  removeSceneItems(sceneName, sourceName) {
    return this._ask(async () => {
      const { scenes } = await this._call("GetSceneList");
      if (!scenes.some((s) => s.sceneName === sceneName)) return { removed: 0 };
      const { sceneItems } = await this._call("GetSceneItemList", { sceneName });
      const mine = sceneItems.filter((i) => i.sourceName === sourceName);
      for (const i of mine) await this._call("RemoveSceneItem", { sceneName, sceneItemId: i.sceneItemId });
      return { removed: mine.length };
    });
  }

  /** Remove a scene: { removed } (false when OBS had none by that name). */
  removeScene(sceneName) {
    return this._ask(async () => {
      const { scenes } = await this._call("GetSceneList");
      if (!scenes.some((s) => s.sceneName === sceneName)) return { removed: false };
      await this._call("RemoveScene", { sceneName });
      return { removed: true };
    });
  }

  /** The filter kinds OBS has (a plugin's filter is there only once it's installed). */
  filterKinds() {
    return this._ask(async () => {
      const { sourceFilterKinds } = await this._call("GetSourceFilterKindList");
      return { kinds: sourceFilterKinds };
    });
  }

  /** A filter of `filterKind` by that name on a source, made if it isn't there, else retuned; on either way. */
  ensureSourceFilter(sourceName, filterName, filterKind, filterSettings) {
    return this._ask(async () => {
      const { filters } = await this._call("GetSourceFilterList", { sourceName });
      const had = filters.find((f) => f.filterName === filterName);
      if (had && had.filterKind !== filterKind) throw new Error(`"${filterName}" on "${sourceName}" is a ${had.filterKind}, not a ${filterKind}`);
      const before = had ? (await this._call("GetSourceFilter", { sourceName, filterName })).filterSettings || {} : null;
      if (!had) await this._call("CreateSourceFilter", { sourceName, filterName, filterKind, filterSettings });
      else await this._call("SetSourceFilterSettings", { sourceName, filterName, filterSettings, overlay: true });
      await this._call("SetSourceFilterEnabled", { sourceName, filterName, filterEnabled: true });
      return { created: !had, before };
    });
  }

  /** A browser source (url, width, height): ensureInput's commonest kind. */
  ensureBrowserSource(sceneName, inputName, inputSettings) {
    return this.ensureInput(sceneName, inputName, "browser_source", inputSettings);
  }

  /** Mute or unmute an input. */
  setInputMute(inputName, muted) {
    return this._ask(async () => {
      await this._call("SetInputMute", { inputName, inputMuted: Boolean(muted) });
      return {};
    });
  }

  /** An item's transform, its source's own size and crop included. */
  sceneItemTransform(sceneName, sceneItemId) {
    return this._ask(async () => {
      const { sceneItemTransform } = await this._call("GetSceneItemTransform", { sceneName, sceneItemId });
      return { transform: sceneItemTransform };
    });
  }

  /** Put an item where `transform` says, at `index` from the bottom, shown. */
  placeSceneItem(sceneName, sceneItemId, transform, index) {
    return this._ask(async () => {
      await this._call("SetSceneItemTransform", { sceneName, sceneItemId, sceneItemTransform: transform });
      if (Number.isInteger(index)) await this._call("SetSceneItemIndex", { sceneName, sceneItemId, sceneItemIndex: index });
      await this._call("SetSceneItemEnabled", { sceneName, sceneItemId, sceneItemEnabled: true });
      return {};
    });
  }

  /** Resolves with the saved clip's path, or null if the plugin never reports one; `cancel()` stops waiting. */
  _waitForSavedPath() {
    let wrapped, timer;
    const promise = new Promise((resolve) => {
      timer = setTimeout(() => {
        this._savedWaiters = this._savedWaiters.filter((w) => w !== wrapped);
        // The clip is very likely on disk regardless — a missing event is not
        // proof of a failed save, so this resolves rather than rejects.
        resolve(null);
      }, SAVED_EVENT_TIMEOUT_MS);

      wrapped = (path) => { clearTimeout(timer); resolve(path); };
      this._savedWaiters.push(wrapped);
    });
    promise.cancel = () => { clearTimeout(timer); this._savedWaiters = this._savedWaiters.filter((w) => w !== wrapped); };
    return promise;
  }

  /** Connect if not already connected. Never throws. */
  async _connect() {
    if (this._connected) return { ok: true };

    const s = this._getSettings();
    if (!wanted(s)) return { ok: false, error: "Watch OBS and the combo clipper are both off" };

    // Collapse concurrent attempts — a burst of combos must not open N sockets.
    if (this._connecting) {
      await this._connecting;
      return this._connected ? { ok: true } : { ok: false, error: this._lastError ?? "Not connected to OBS" };
    }

    const url = s.obsUrl || "ws://127.0.0.1:4455";
    this._connecting = (async () => {
      try {
        await this._open(url, s.obsPassword || undefined, {
          // The meters are a high-volume event, left out of All.
          eventSubscriptions: EventSubscription.All | EventSubscription.InputVolumeMeters,
        });
        await this._ready();
        this._connected = true;
        this._lastError = null;
        this._retryMs = RECONNECT_MIN_MS;
        this._appliedUrl = s.obsUrl;
        this._appliedPassword = s.obsPassword;
        console.log(`[obs] Connected to OBS at ${url}`);
        this._startWatching();
        this._fresh({ collection: false });
      } catch (e) {
        this._connected = false;
        this._lastError = this._describeConnectError(e, url);
        this._scheduleReconnect();
      }
    })();

    await this._connecting;
    this._connecting = null;
    return this._connected ? { ok: true } : { ok: false, error: this._lastError };
  }

  /** The library's connect, given up on when OBS takes the socket and says nothing. */
  async _open(url, password, params) {
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`OBS at ${url} took the connection but isn't answering (frozen?)`));
        // Not disconnect(): that waits for a goodbye a frozen OBS never says.
        this._obs.socket?.terminate?.();
      }, CONNECT_TIMEOUT_MS);
    });
    try {
      await Promise.race([this._obs.connect(url, password, params), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Wait for an OBS that's still loading. Connected to before that, everything
   * asked at the connect is refused: the clip feed reads as missing, and its
   * buffer stays off.
   */
  async _ready() {
    const until = Date.now() + READY_WAIT_MS;
    for (;;) {
      try { await this._call("GetVersion"); return; } catch (e) {
        if (e?.code !== NOT_READY || Date.now() > until) throw e;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** Turn obs-websocket's terse errors into something actionable at a venue. */
  _describeConnectError(e, url) {
    const msg = e?.message ?? String(e);
    if (/authentication/i.test(msg)) {
      return "OBS rejected the password (Tools → WebSocket Server Settings → Show Connect Info)";
    }
    if (/isn't answering/.test(msg)) return msg;
    if (/ECONNREFUSED|failed to connect|connect/i.test(msg)) {
      return `Can't reach OBS at ${url} — is OBS open with the WebSocket server enabled?`;
    }
    return msg;
  }

  _scheduleReconnect() {
    if (this._retryTimer || this._closed) return;
    if (!wanted(this._getSettings())) return;

    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      this._retryMs = Math.min(RECONNECT_MAX_MS, this._retryMs * 2);
      this._connect().catch(() => {});
    }, this._retryMs);
    // Don't hold the process open just to retry a connection.
    this._retryTimer.unref?.();
  }

  _teardown() {
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    this._retryMs = RECONNECT_MIN_MS;
    this._stopWatching();
    this._dropPending();
    if (this._connected) {
      this._obs.disconnect().catch(() => {});
      this._connected = false;
      this._downSince = Date.now();
    }
    this._bufferActive = null;
    this._feed = { missing: null, seconds: null, problem: null };
  }

  // ── Health ──────────────────────────────────────────────────────────────────

  _startWatching() {
    this._stopWatching();
    this._health = freshHealth();
    this._health.connectedAt = Date.now();
    this._call("GetVideoSettings")
      .then(({ fpsNumerator, fpsDenominator }) => {
        if (fpsNumerator > 0 && fpsDenominator > 0) this._health.targetFps = fpsNumerator / fpsDenominator;
      })
      .catch(() => {});
    this._pollTimer = setInterval(() => this._poll(), POLL_MS);
    this._pollTimer.unref?.();
    this._sourcesTimer = setInterval(() => this._listSources(), SOURCES_MS);
    this._sourcesTimer.unref?.();
    this._poll();
    this._listSources();
  }

  _stopWatching() {
    clearInterval(this._pollTimer);
    clearInterval(this._sourcesTimer);
    clearTimeout(this._sourcesSoon);
    this._pollTimer = this._sourcesTimer = this._sourcesSoon = null;
  }

  async _poll() {
    if (!this._connected || this._polling) return;
    this._polling = true;
    try {
      const [stream, record, stats] = await Promise.all([
        this._call("GetStreamStatus"),
        this._call("GetRecordStatus"),
        this._call("GetStats"),
      ]);
      this._sample(stream, record, stats, Date.now());
    } catch { /* the next poll asks again; a closed socket is ConnectionClosed's */ }
    finally { this._polling = false; }
  }

  /** One poll's answers → the stream, recording and stats facts, with their rates. */
  _sample(stream, record, stats, now) {
    const h = this._health;
    const cur = {
      t: now,
      bytes: stream.outputBytes || 0,
      dropped: stream.outputSkippedFrames || 0,
      sent: stream.outputTotalFrames || 0,
      renderSkipped: stats.renderSkippedFrames || 0,
      renderTotal: stats.renderTotalFrames || 0,
      encodeSkipped: stats.outputSkippedFrames || 0,
      encodeTotal: stats.outputTotalFrames || 0,
    };
    const prev = h.samples[h.samples.length - 1];
    // The stream's counters start again with each stream: a fresh history.
    if (prev && Object.keys(cur).some((k) => cur[k] < prev[k])) h.samples = [];
    h.samples.push(cur);
    while (h.samples.length > 2 && now - h.samples[0].t > WINDOW_MS) h.samples.shift();

    const first = h.samples[0];
    const before = h.samples[h.samples.length - 2] || cur;
    const pct = (part, whole) => {
      const n = cur[whole] - first[whole];
      return n >= 60 ? Math.round((1000 * (cur[part] - first[part])) / n) / 10 : 0;
    };

    const active = Boolean(stream.outputActive);
    const reconnecting = Boolean(stream.outputReconnecting);
    // Bytes per ms × 8 = kilobits per second.
    const kbps = active && cur.t > before.t ? Math.round(((cur.bytes - before.bytes) * 8) / (cur.t - before.t)) : 0;
    h.stream = {
      active,
      reconnecting,
      congestion: stream.outputCongestion || 0,
      kbps,
      dropPct: active ? pct("dropped", "sent") : 0,
      zeroSince: active && !reconnecting && kbps === 0 ? (h.stream?.zeroSince ?? now) : null,
    };
    h.record = { active: Boolean(record.outputActive), paused: Boolean(record.outputPaused) };

    const fps = Number.isFinite(stats.activeFps) ? Math.round(stats.activeFps * 10) / 10 : null;
    const low = h.targetFps != null && fps != null && fps < h.targetFps - 2;
    h.stats = {
      diskMb: Number.isFinite(stats.availableDiskSpace) ? Math.round(stats.availableDiskSpace) : null,
      fps,
      targetFps: h.targetFps,
      renderLagPct: pct("renderSkipped", "renderTotal"),
      encodeLagPct: pct("encodeSkipped", "encodeTotal"),
      lowFpsSince: low ? (h.stats?.lowFpsSince ?? now) : null,
    };
  }

  /** One InputVolumeMeters event: each input's levels, per channel [magnitude, peak, input peak]. */
  _onMeters(list, now) {
    for (const { inputName, inputLevelsMul } of list || []) {
      if (!inputName) continue;
      let peak = 0;
      let input = 0;
      for (const ch of inputLevelsMul || []) {
        peak = Math.max(peak, ch?.[1] || 0);
        input = Math.max(input, ch?.[2] || 0);
      }
      let m = this._health.inputs.get(inputName);
      if (!m) {
        m = { levelMul: 0, holdAt: 0, lastLoudAt: null, lastClipAt: null, firstSeenAt: now, seenAt: now, muted: null, volumeMul: null };
        this._health.inputs.set(inputName, m);
        this._askMix(inputName, m);
      }
      if (peak >= m.levelMul || now - m.holdAt > PEAK_HOLD_MS) {
        m.levelMul = peak;
        m.holdAt = now;
      }
      if (Math.max(peak, input) > LOUD_MUL) m.lastLoudAt = now;
      if (peak >= CLIP_MUL) m.lastClipAt = now;
      m.seenAt = now;
    }
  }

  /** An input's mute and volume, once; the events keep them current after. */
  _askMix(inputName, m) {
    Promise.all([
      this._call("GetInputMute", { inputName }),
      this._call("GetInputVolume", { inputName }),
    ]).then(([mute, vol]) => {
      m.muted = Boolean(mute.inputMuted);
      m.volumeMul = vol.inputVolumeMul;
    }).catch(() => {});
  }

  _listSourcesSoon() {
    if (!this._connected) return;
    clearTimeout(this._sourcesSoon);
    this._sourcesSoon = setTimeout(() => this._listSources(), 1000);
    this._sourcesSoon.unref?.();
  }

  /**
   * The browser sources that show one of this app's overlays. One that shuts
   * down while hidden counts only while it shows; `listedAt` restarts when a
   * source's page or showing changes, so each gets its time to load.
   */
  async _listSources() {
    if (!this._connected || this._listing || !this._port) return;
    this._listing = true;
    try {
      const { inputs } = await this._call("GetInputList", { inputKind: "browser_source" });
      const prev = new Map(this._health.sources.map((x) => [x.name, x]));
      const out = [];
      for (const { inputName } of inputs || []) {
        const { inputSettings: st = {} } = await this._call("GetInputSettings", { inputName });
        if (st.is_local_file) continue;
        const page = overlayPage(st.url, this._port);
        if (!page) continue;
        if (st.shutdown) {
          const { videoShowing } = await this._call("GetSourceActive", { sourceName: inputName });
          if (!videoShowing) continue;
        }
        const was = prev.get(inputName);
        out.push({ name: inputName, page, listedAt: was && was.page === page ? was.listedAt : Date.now() });
      }
      this._health.sources = out;
    } catch { /* kept as it was; the next listing tries again */ }
    finally { this._listing = false; }
  }
}

module.exports = { ObsClient, overlayPage, bmpLevel };
