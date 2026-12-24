/**
 * live-score.js — the score of a set being played, on start.gg after each game.
 *
 * With Auto-report or hands-off sets on, whatever is on any Wii's scoreboard
 * for a real start.gg set goes there: the games so far, winners only, as a
 * report without a winner, which leaves the set in progress. Each one replaces
 * the last, so a game taken back is taken back there too. The game that wins
 * the set isn't sent: that's the report's (report-set.js), which replaces it all.
 *
 * What the app put up it also takes down. A score of ours stays only while the
 * set is on a Wii's scoreboard, waiting in hands-off's list, or reported. One on a
 * set that was named or loaded by mistake (Wrong set, another set loaded over
 * it) is taken off after a grace, and 0–0 on the scoreboard takes it off at once.
 * start.gg ignores an empty game list, so off means a reset — the one call
 * here that could wipe somebody's result. So it's only made when start.gg still
 * shows the set in progress with exactly the score we sent, and never while
 * that set is being reported (reporting()).
 *
 * Checked on a private bracket, 2026-12-24: a score starts a set nobody had
 * started, one that lands after the report is refused, a reset keeps the set's
 * id (and its start time), and the report after any of it is right.
 *
 * One request at a time for a set, always of the latest score; a failure is
 * tried twice more, and the next game sends everything again anyway. What's up is
 * kept in data/live-scores.json, so a restart still knows what to take off.
 */

const fs = require("fs");
const { setIsWon } = require("../scoreboard/set-text");
const { setupsOf } = require("../setups/setups");
const { writeFileAtomic } = require("../atomic-file");
const { startggSetGate } = require("./set-gate");
const { forgetStartState } = require("./start-set");

const IN_PROGRESS = 2;
const SETTLE_MS = 1500;   // a few ± presses are one score
const GRACE_MS  = 10000;  // off the scoreboard: on its way to the waiting list, another Wii, or back with Undo
const RETRY_MS  = 15000;
const TRIES     = 3;

/**
 * @param {{ setups?: object, store?: object, startgg: object, event: object }} ctx
 * @param {{ file?: string|null, settleMs?: number, graceMs?: number, retryMs?: number, log?: (m: string) => void }} [o]
 */
function createLiveScore(ctx, { file = null, settleMs = SETTLE_MS, graceMs = GRACE_MS, retryMs = RETRY_MS, log = (m) => console.log(`[live-score] ${m}`) } = {}) {
  const { startgg, event } = ctx;
  const setups = setupsOf(ctx);
  // set id → { keys, wii }: the game lists start.gg may be showing (the last one it took, and one
  // it never answered), each the winners' entrant ids joined; and the Wii it was on
  const up = new Map(Object.entries(read()));
  const timers = new Map();     // set id → { kind, timer }
  const busy = new Map();       // set id → the request that's out, a promise
  const resetting = new Set();  // …the ones that are taking a score off
  const reports = new Map();    // set id → reports of it on their way
  const failed = new Map();     // set id → { what, tries }
  let stopped = false;

  function read() {
    if (!file || !fs.existsSync(file)) return {};
    try {
      const { sets } = JSON.parse(fs.readFileSync(file, "utf8"));
      return Object.fromEntries(Object.entries(sets).filter(([, v]) => Array.isArray(v?.keys)));
    } catch (err) {
      log(`Couldn't read what's up on start.gg (${err.message}): starting over`);
      return {};
    }
  }
  function save() {
    if (!file) return;
    try { writeFileAtomic(file, JSON.stringify({ sets: Object.fromEntries(up) })); }
    catch (err) { log(`Couldn't save what's up on start.gg: ${err.message}`); }
  }
  const forget = (id) => { failed.delete(id); if (up.delete(id)) save(); };

  const boardOf = (id) => {
    for (const s of setups.all()) {
      const sb = s.store.scoreboard();
      if (sb.setId != null && String(sb.setId) === id) return { setup: s, sb };
    }
    return null;
  };
  const winners = (sb) => sb.games.map((g) => sb.sides[g.winnerSide]?.entrantId);
  const count = (key) => key.split(",").reduce((n, e) => ({ ...n, [e]: (n[e] ?? 0) + 1 }), {});

  /** What start.gg should be told about this set now: { kind: "send", key } | { kind: "off" } | null. */
  function wanted(id) {
    if (reports.has(id) || event.findSet(id)?.set.state === "done") return null;
    const on = boardOf(id);
    if (!on) {
      if (!up.has(id) || setups.all().some((s) => s.handsOff?.keeps().includes(id))) return null;
      return { kind: "off", now: false };
    }
    const { setup, sb } = on;
    if (sb.crew || sb.reported || setup.store.isFriendlies() || startggSetGate(startgg, id)) return null;
    const by = winners(sb);
    if (!by.length) return up.has(id) ? { kind: "off", now: true } : null;
    if (!setup.autoReport?.isOn() || by.some((e) => !e) || setIsWon(sb.bestOfLabel, sb.sides.map((s) => s.score))) return null;
    const key = by.join(",");
    const there = up.get(id)?.keys;
    return there?.length === 1 && there[0] === key ? null : { kind: "send", key, wii: setup.id };
  }

  /** Anything changed on a scoreboard: what's to be sent, and what's to come off. */
  function check() {
    if (stopped) return;
    const boards = setups.all().map((s) => s.store.scoreboard().setId).filter((id) => id != null).map(String);
    for (const id of new Set([...boards, ...up.keys(), ...timers.keys()])) {
      if (event.findSet(id)?.set.state === "done" && !busy.has(id)) forget(id); // the result replaced it
      const w = busy.has(id) ? null : wanted(id);
      const what = w && (w.key ?? "off");
      const f = failed.get(id);
      if (f && f.what !== what) failed.delete(id);
      const tries = failed.get(id)?.tries ?? 0;
      const kind = w && tries < TRIES ? `${w.kind}${tries}${w.now ?? ""}` : null;
      const t = timers.get(id);
      if (t?.kind === kind) continue;
      if (t) { clearTimeout(t.timer); timers.delete(id); }
      if (!kind) continue;
      const wait = tries ? retryMs : w.kind === "off" && !w.now ? graceMs : settleMs;
      const timer = setTimeout(() => { timers.delete(id); run(id); }, wait);
      timer.unref?.();
      timers.set(id, { kind, timer });
    }
  }

  // Run from a timer, where a rejection would only be logged and the set never looked at again.
  function run(id) {
    const w = busy.has(id) ? null : wanted(id);
    if (!w) return;
    const what = w.key ?? "off";
    const job = (w.kind === "send" ? send(id, w) : takeOff(id))
      .catch((err) => ({ ok: false, error: err.message }))
      .then((r) => {
        busy.delete(id);
        resetting.delete(id);
        if (r.ok) failed.delete(id);
        else {
          const tries = (failed.get(id)?.tries ?? 0) + 1;
          failed.set(id, { what, tries });
          log(`Set ${id}: ${w.kind === "send" ? "the score wasn't sent" : "the score wasn't taken off"} (${r.error})`);
          if (tries >= TRIES && w.kind === "off") gaveUp(id);
        }
        check();
      });
    busy.set(id, job);
  }

  async function send(id, { key, wii }) {
    // Before it goes: one that gets no answer may have landed, and has to come off too.
    const before = up.get(id)?.keys ?? [];
    up.set(id, { keys: [...new Set([...before, key])], wii });
    save();
    const r = await startgg.sendScore(id, key.split(",").map((winnerId, i) => ({ gameNum: i + 1, winnerId })));
    if (r.ok) up.set(id, { keys: [key], wii });
    else if (!r.noAnswer) before.length ? up.set(id, { keys: before, wii }) : up.delete(id);
    save();
    if (r.ok && event.findSet(id)?.set.state !== "live") { // it started the set too
      forgetStartState(id);
      event.afterAction(id, { state: IN_PROGRESS, startedAt: Math.floor(Date.now() / 1000) });
    }
    return r;
  }

  async function takeOff(id) {
    const { keys } = up.get(id);
    const there = await startgg.getSetResult(id);
    if (!there.ok && !there.gone) return there;
    const ours = there.ok && there.state === IN_PROGRESS && keys.some((key) => {
      const n = count(key);
      return Object.entries(there.scores).every(([e, v]) => (v ?? 0) === (n[e] ?? 0));
    });
    if (!ours) { // reported, reset or changed by somebody else, or a bracket that was started over
      forget(id);
      return { ok: true };
    }
    if (wanted(id)?.kind !== "off") return { ok: true }; // it came back, or is being reported
    resetting.add(id);
    const r = await startgg.resetSet(id);
    if (!r.ok) return r;
    forget(id);
    forgetStartState(id);
    event.afterAction(id, { state: 1 });
    log(`Set ${id}: the score was taken off start.gg`);
    // 0–0 on a scoreboard: it's still being played.
    if (boardOf(id) && !reports.has(id) && (await startgg.startSet(id)).ok) {
      forgetStartState(id);
      event.afterAction(id, { state: IN_PROGRESS });
    }
    return { ok: true };
  }

  function gaveUp(id) {
    const s = setups.get(up.get(id)?.wii) ?? setups.main;
    const set = event.findSet(id)?.set;
    s.autoReport?.note(`Couldn't take the score off ${set ? `${set.name} (${set.identifier})` : `set ${id}`} on start.gg: reset that set there`);
  }

  setups.onEach("change", (_, { keys }) => { if (keys.includes("scoreboard")) check(); });

  return {
    /** Look at what's up: at boot, and once the Wiis are there. */
    start: check,
    stop() {
      stopped = true;
      for (const { timer } of timers.values()) clearTimeout(timer);
      timers.clear();
    },
    /**
     * Send a set's report with nothing of ours in its way: no score goes out until it's
     * answered, and a reset that's already out is waited for, or it would wipe the result.
     * @param {string} setId
     * @param {(waited: boolean) => Promise<object>} fn — waited: time went by first
     */
    async reporting(setId, fn) {
      const id = String(setId);
      reports.set(id, (reports.get(id) ?? 0) + 1);
      try {
        const waited = resetting.has(id);
        if (waited) await busy.get(id);
        const r = await fn(waited);
        if (r?.ok) forget(id);
        return r;
      } finally {
        const left = reports.get(id) - 1;
        left ? reports.set(id, left) : reports.delete(id);
        check();
      }
    },
    /** What's up, by set id. */
    up: () => Object.fromEntries(up),
  };
}

module.exports = { createLiveScore };
