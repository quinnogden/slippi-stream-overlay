/**
 * app-link.js — the plugin's line to the app: the dock's own feed (the `/dock`
 * Socket.io namespace, app/lib/overlay/channel.js) mirrored the way the dock
 * mirrors it, and the dock's routes for the presses.
 *
 * state:full / state:patch keep the store's sections (scoreboard, view,
 * bracketShot, statsShot, statsConfig…): a patch from past our rev means one
 * was missed, so ask for state:full again. `tab` is the Wii all of that is about:
 * a press names it, and the app refuses one made for a tab that has changed since. The sticky events (status, series,
 * obs-scene, the Wiis, the Bair TVs, clip-tv) replace their part of the state whole.
 * Reconnects forever: the app may be started after the Stream Deck.
 */
import { io } from "socket.io-client";

/** The dock's event → where it goes in the plugin's state. */
const EVENTS = {
  status: "status",
  "obs-scene": "scene",
  "bair-channel": "bair",
  "bair-tv": "bairTv",
  "bair-casters": "bairCasters",
  "bair-replay": "bairReplay",
  "bair-soon": "soon",
  "clip-tv": "clipTv",
  tab: "tab",
  setups: "setups",
};
const SECTIONS = ["scoreboard", "view", "bracketShot", "statsShot", "statsConfig"];

/**
 * How long a press waits for the app: past its slowest answer (start.gg's
 * report, 10s; a saved clip's path, 15s), or a key would show the alert for a
 * press that went through.
 */
export const POST_TIMEOUT_MS = 30000;

export function createAppLink({ port = 5001, log = console } = {}) {
  let socket = null;
  let base = "";
  let rev = -1;
  let full = null;
  const state = {};
  const listeners = new Set();
  let connected = false;

  const changed = () => { for (const fn of listeners) { try { fn(); } catch (err) { log.error(`[link] a listener threw: ${err}`); } } };
  const take = (msg) => { for (const k of SECTIONS) state[k] = msg[k] ?? null; };

  function open(p) {
    if (socket) { socket.removeAllListeners(); socket.disconnect(); }
    base = `http://127.0.0.1:${p}`;
    rev = -1; full = null;
    for (const k of Object.keys(state)) delete state[k];
    connected = false;
    changed();
    socket = io(`${base}/dock`, { transports: ["websocket"], reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 5000 });
    socket.on("connect", () => { connected = true; log.info(`[link] connected to the app at ${base}`); changed(); });
    socket.on("disconnect", () => { connected = false; log.warn("[link] lost the app"); changed(); });
    socket.on("state:full", (msg) => { full = msg; rev = msg.rev; take(msg); changed(); });
    socket.on("state:patch", (msg) => {
      if (full === null || msg.from > rev) { socket.emit("state:resync"); return; }
      if (msg.rev <= rev) return;
      for (const op of msg.ops) if (SECTIONS.includes(op.path)) state[op.path] = op.value;
      rev = msg.rev;
      changed();
    });
    socket.on("series", (msg) => { state.series = msg && msg.series; changed(); });
    for (const [event, key] of Object.entries(EVENTS)) socket.on(event, (msg) => { state[key] = msg; changed(); });
  }

  open(port);

  return {
    state,
    get connected() { return connected && full !== null; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    setPort(p) { if (`http://127.0.0.1:${p}` !== base) open(p); },
    /** A dock route: { ok, error? }, never throws. */
    async post(path, body = {}) {
      try {
        const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(state.tab && { "X-Tab": state.tab.id }) }, body: JSON.stringify(body), signal: AbortSignal.timeout(POST_TIMEOUT_MS) });
        const json = await res.json().catch(() => ({}));
        return res.ok && json.ok !== false ? { ok: true, ...json } : { ok: false, error: json.error || `HTTP ${res.status}` };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    },
  };
}
