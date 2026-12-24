/**
 * "Start set" — mark the loaded set in progress on start.gg.
 *
 * The TO calls a set, loads it onto the scoreboard, and it stays "not started"
 * on the bracket until someone opens start.gg and presses Start. This puts that
 * press in the dock, on the block that already shows which set is loaded.
 *
 * By hand, or from the set's first recorded game when the operator turns
 * Auto-report on (auto-report.js). Never from a game starting: a handwarmer,
 * a restart or a mis-loaded set would each mark the wrong set.
 */

const { startggSetGate } = require("./set-gate");

// start.gg set states. 1 = created, 6 = called to station: both mean "hasn't
// started", which is exactly when the button applies. 2 = in progress, 3 = done.
const NOT_STARTED = new Set([1, 6]);

// A failed lookup (a timeout, a 429) is asked again after this long. Without
// it one blip would leave Start off for the rest of the set: reloading the
// same set is the same id, so it never misses the cache. Long enough that
// start.gg being down costs a request every 15s, not one per tick.
const RETRY_AFTER_MS = 15000;

/** The reason while the first lookup for a set is still out. */
const CHECKING = "Checking start.gg…";

/**
 * The last state we fetched for each scoreboard, with the set id it's for.
 * (`null` is the one of a caller with no store: the tests.)
 *
 * Module-level: one bridge per process, and threading a two-field cache through ctx buys nothing. Keying on
 * the set id is what makes it self-invalidating — loading another set simply
 * misses, and the miss is what schedules the next fetch.
 *
 * @type {{ setId: string|null, state: number|null, error: string|null, pending: boolean, at: number }}
 *   at: when the answer landed (Date.now()), for retrying an error
 */
const none = () => ({ setId: null, state: null, error: null, pending: false, at: 0 });
/** @type {Map<object|null, ReturnType<typeof none>>} */
const caches = new Map();
const cacheOf = (store) => caches.get(store ?? null) ?? none();

/**
 * Fetch the set's state once, in the background — and again once a failed
 * fetch is RETRY_AFTER_MS old.
 *
 * evaluateStartability() runs on the 2s status tick, so this must never be
 * awaited there — the tick would inherit start.gg's latency, and one query
 * every 2s would eat the 80-per-60s rate limit that reporting depends on. The
 * cache is claimed synchronously before the await so the next tick sees
 * `pending` rather than firing a second query.
 */
function ensureState(startgg, setId, store) {
  const was = cacheOf(store);
  const retry = was.error && Date.now() - was.at >= RETRY_AFTER_MS;
  if (was.setId === setId && !retry) return;
  const put = (cache) => caches.set(store ?? null, cache);
  put({ setId, state: null, error: null, pending: true, at: 0 });

  startgg.getSetState(setId).then((r) => {
    if (cacheOf(store).setId !== setId) return;   // a different set loaded while in flight
    put({
      setId,
      state: r.ok ? r.state : null,
      error: r.ok ? null : r.error,
      pending: false,
      at: Date.now(),
    });
  }).catch((err) => {
    if (cacheOf(store).setId !== setId) return;
    put({ setId, state: null, error: err.message, pending: false, at: Date.now() });
  });
}

/**
 * Can the loaded set be started on start.gg, and why not if it can't?
 *
 * Synchronous by contract — the control-status tick calls it every 2 seconds.
 * The first call for a new set schedules the lookup and reports "checking";
 * the answer lands on a later tick.
 *
 * @param {object} deps — { startgg, store }
 * @param {string|number|null} setId
 * @returns {{ canStart: boolean, reason: string|null }}
 */
function evaluateStartability({ startgg, store = null }, setId) {
  const gated = startggSetGate(startgg, setId);
  if (gated) return { canStart: false, reason: gated };

  const key = String(setId);
  ensureState(startgg, key, store);
  const cache = cacheOf(store);

  if (cache.pending)      return { canStart: false, reason: CHECKING };
  if (cache.error)        return { canStart: false, reason: cache.error };
  if (cache.state == null) return { canStart: false, reason: "start.gg set state unknown" };
  if (NOT_STARTED.has(cache.state)) return { canStart: true, reason: null };

  return {
    canStart: false,
    reason: cache.state === 3 ? "Set is already finished on start.gg"
                              : "Set is already in progress on start.gg",
  };
}

/**
 * Something else changed this set on start.gg (the dock's Run the bracket):
 * what's cached about it is stale, so the next tick reads it again.
 */
function forgetStartState(setId) {
  for (const [store, cache] of caches) if (cache.setId === String(setId)) caches.delete(store);
}

function createStartSet(ctx, refreshControlStatus) {
  const { store, startgg } = ctx;

  /**
   * Mark the currently-loaded set in progress.
   * @returns {Promise<{ ok: boolean, state?: number, error?: string }>}
   */
  async function startCurrentSet() {
    const { setId } = store.scoreboard();
    const { canStart, reason } = evaluateStartability(ctx, setId);
    if (!canStart) return { ok: false, error: reason };

    let result = await startgg.startSet(setId);
    // Its score got there first (live-score.js), or a TO did: it's in progress, which is all Start is for.
    if (!result.ok && /already started/i.test(result.error)) result = { ok: true, state: 2 };
    if (!result.ok) {
      // Whatever we believed about this set was wrong, or start.gg is unhappy.
      // Drop the cached state so the next tick re-reads it rather than leaving
      // the button enabled against a set that can't be started.
      caches.delete(store);
      return result;
    }

    caches.set(store, { setId: String(setId), state: result.state ?? 2, error: null, pending: false, at: Date.now() });
    refreshControlStatus();
    return { ...result, setId: String(setId) };
  }

  return { startCurrentSet };
}

module.exports = { createStartSet, evaluateStartability, forgetStartState, CHECKING };
