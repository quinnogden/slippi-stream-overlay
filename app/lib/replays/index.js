/**
 * Stream-set replays — Replay Reporter for Slippi's job, for the sets played
 * on stream: each set's .slp files and context.json as one bundle, copied to
 * the archive folder and uploaded to LuckyStats.gg.
 *
 *   capture   a successful report, and every `set-closing`, keep the
 *             scoreboard's set (stream-sets.js) — real start.gg sets with games
 *   meta      start.gg's details for the set (tournament, event, phase, group,
 *             round, stream), read once by set id (context.js metaFromStartgg)
 *   archive   REPLAY_ARCHIVE_FOLDER set: the bundle copied there, re-copied
 *             when a correction changes it (archive.js)
 *   upload    logged in to LuckyStats (the dock's Accounts and folders), or LUCKYSTATS_UPLOAD_KEY
 *             set: a set reported here is queued at once;
 *             one reported on start.gg instead (a TO's own report) is queued
 *             once start.gg shows it completed with the same score as its
 *             replays (checkCompletion); any other from the dock's Stream sets.
 *             Paused in the dock, sets still queue and wait.
 *
 * A set's files are finished by Slippi a moment after GAME!, and start.gg's
 * details arrive in the background, so archiving waits and tries again
 * (`settle`) rather than failing the first time it looks.
 *
 * The dock gets the whole picture as `replays` (sticky, /dock only) on every
 * change. Nothing here ever reaches the broadcast.
 *
 * The list is the loaded tournament's (by its start.gg slug), so loading next
 * week's event leaves last week's behind; an upload still moving stays on it
 * until it's done. Finish tournament clears the tournament's sets off it
 * (`cleared`, kept in the journal — stream-sets.js). Another tournament's
 * records are dropped a month after they were played.
 */

const path = require("path");
const { StreamSets } = require("./stream-sets");
const { metaFromStartgg, contextProblem } = require("./context");
const { buildBundle } = require("./bundle");
const { archiveBundle } = require("./archive");
const { LuckyStatsUploads, APP_ID, LOGIN_APP_ID } = require("./uploader");
const { readReplay, recentFiles, isFinished } = require("./slp-file");
const { CHAR_MAP } = require("../char_map");
const { setupsOf } = require("../setups/setups");

const COMPLETED = 3;                          // start.gg's set state
const COMPLETION_POLL_MS = 2 * 60 * 1000;     // a closed, unreported set: ask start.gg this often
const COMPLETION_RETRY_MS = 60 * 1000;        // after a failed read
const COMPLETION_WATCH_MS = 12 * 3600 * 1000; // and stop after this long
const SETTLE_RETRY_MS = 15000;
const SETTLE_TRIES = 40;          // ~10 minutes of a file still being written
const EMIT_DEBOUNCE_MS = 150;
const KEEP_OTHER_MS = 30 * 24 * 3600 * 1000; // another tournament's records, this long
const MOVING = ["queued", "uploading", "retry"];

/**
 * @param {{ config: object, store: object, setups?: object, startgg: object, io: { emit: Function }, settings?: object }} ctx
 * @param {{ file?: string, uploads?: object }} [opts] — for tests: the data file, a stand-in uploader
 */
function createReplays(ctx, opts = {}) {
  const { config, store, startgg, io } = ctx; // store: Main's, for the tournament
  const setups = setupsOf(ctx);
  const sets = new StreamSets(opts.file ?? path.join(__dirname, "..", "..", "data", "stream-sets.json"));
  // Read when used: both can change in the dock's Settings while the app runs.
  const archiveRoot = () => config.REPLAY_ARCHIVE_FOLDER || null;
  const slpFolder = () => config.SLP_FOLDER;

  /** Whether a record is the loaded tournament's (both sides of the compare come from the store). */
  const ofLoaded = (r) => String(r.tournament?.slug ?? "") === String(store.tournament()?.slug ?? "");
  const moving = (r) => MOVING.includes(r.upload?.state);
  const inFolder = (dir, root) => !dir || !root || path.resolve(dir).toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep);

  const metaLoading = new Map(); // setId → in-flight getSetContext
  const settling = new Map();    // setId → retry timer

  // ── start.gg's details ──────────────────────────────────────────────────────

  /** Read the set's start.gg details once; later calls share or skip it. */
  function ensureMeta(setId) {
    const r = sets.get(setId);
    if (!r || r.meta) return Promise.resolve(r?.meta ?? null);
    if (metaLoading.has(setId)) return metaLoading.get(setId);
    const p = startgg.getSetContext(setId).then((res) => {
      if (!res.ok) {
        sets.update(setId, { metaError: res.error });
        console.warn(`[replays] start.gg's details for set ${setId}: ${res.error}`);
        return null;
      }
      const meta = metaFromStartgg(res.set);
      sets.update(setId, { meta, metaError: null });
      return meta;
    }).catch((err) => {
      sets.update(setId, { metaError: err.message });
      return null;
    }).finally(() => metaLoading.delete(setId));
    metaLoading.set(setId, p);
    return p;
  }

  /** The uploader's bundle: never without start.gg's details (they're asked for, and it waits). */
  function bundleFor(record) {
    if (!record.meta) {
      ensureMeta(record.setId);
      return { ok: false, waiting: true, error: record.metaError ? `start.gg: ${record.metaError}` : "Waiting for start.gg's details" };
    }
    return buildBundle(record, { requireMeta: true });
  }

  // The login's key when logged in, else the configured upload key — read on
  // every request, so a login or a key saved in the dock's Settings applies at once.
  function credentials() {
    const account = ctx.settings?.account?.();
    if (account?.key) return { key: account.key, appId: LOGIN_APP_ID };
    return { key: String(config.LUCKYSTATS_UPLOAD_KEY ?? "").trim(), appId: APP_ID };
  }

  const uploads = opts.uploads ?? new LuckyStatsUploads({
    credentials,
    paused: () => !!ctx.settings?.snapshot?.().uploadsPaused,
    sets,
    bundleFor,
    onChange: () => emitSoon(),
    belongs: ofLoaded,
  });

  // ── Archive ─────────────────────────────────────────────────────────────────

  /**
   * Bring a set's archive copy up to date, waiting for its files and start.gg's
   * details when they aren't there yet.
   */
  async function settle(setId, tries = 0) {
    clearTimeout(settling.get(setId));
    settling.delete(setId);
    const r = sets.get(setId);
    if (!r || !archiveRoot()) return;
    if (contextProblem(r)) return; // shown in the dock; a fix calls settle again
    await ensureMeta(setId);
    const rec = sets.get(setId);
    const retry = () => {
      const t = setTimeout(() => settle(setId, tries + 1), SETTLE_RETRY_MS);
      t.unref?.();
      settling.set(setId, t);
    };
    // Archive without the startgg block only once start.gg has had its chance.
    // Asked before the bundle: building it reads and hashes every game's file,
    // on the main thread, and start.gg out at a venue would do that every 15s.
    if (!rec.meta && tries < SETTLE_TRIES) return retry();
    const bundle = buildBundle(rec);
    if (!bundle.ok) {
      if (bundle.waiting && tries < SETTLE_TRIES) retry();
      return;
    }
    // Already copied, unless the folder has moved since (the dock's Settings).
    if (rec.archive?.digest === bundle.digest && inFolder(rec.archive.dir, archiveRoot())) return;
    const res = archiveBundle(bundle, archiveRoot(), rec.meta?.tournament?.slug || rec.tournament.slug);
    sets.update(setId, { archive: res.ok
      ? { digest: bundle.digest, dir: res.dir, at: Date.now(), error: null }
      : { ...(rec.archive ?? {}), error: res.error } });
    if (res.ok) console.log(`[replays] Archived set ${setId} → ${res.dir}`);
    else console.warn(`[replays] ${res.error}`);
  }

  // ── Capture ─────────────────────────────────────────────────────────────────

  function capture(sb, { reported = false } = {}) {
    const res = sets.capture(sb, store.tournament(), { reported });
    if (!res.ok) return res;
    ensureMeta(res.record.setId);
    settle(res.record.setId);
    return res;
  }

  setups.onEach("set-closing", (_setup, sb) => {
    const res = capture(sb);
    // Not reported from here: maybe a TO reported it on start.gg. Ask now,
    // and keep asking until it shows as completed (watchCompletion).
    if (res.ok && !res.record.reported) checkCompletion(res.record.setId);
  });

  // ── Reported somewhere else ─────────────────────────────────────────────────
  // A TO can report a stream set straight on start.gg. A kept set nobody
  // reported here is watched: once start.gg shows it completed with the same
  // games the replays have, it uploads by itself, as if Report had been
  // pressed. A different score (a game the app didn't see, a game it counted
  // that start.gg didn't) or a DQ never uploads by itself — the dock's Stream sets
  // shows why, and Upload is still there.

  /** start.gg's result against the set's games: "match" | "mismatch" | "dq" | "waiting". */
  function verdictOf(record, result) {
    if (result.state !== COMPLETED) return "waiting";
    const byEntrant = record.sides.map((s) => (s.entrantId == null ? undefined : result.scores[String(s.entrantId)]));
    if (byEntrant.some((v) => v === -1)) return "dq";
    const ours = [0, 1].map((side) => record.games.filter((g) => g.winnerSide === side).length);
    if (byEntrant.every((v) => Number.isFinite(v))) {
      return byEntrant[0] === ours[0] && byEntrant[1] === ours[1] ? "match" : "mismatch";
    }
    // Winner only (no score reported): the winners must agree.
    const ourWinner = ours[0] === ours[1] ? null : record.sides[ours[0] > ours[1] ? 0 : 1].entrantId;
    return ourWinner != null && String(ourWinner) === String(result.winnerId) ? "match" : "mismatch";
  }

  /** Queue the upload of a set start.gg shows completed with its games, if nothing has yet. */
  function maybeAutoUpload(setId) {
    const r = sets.get(setId);
    if (!r || !uploads.enabled || r.reported || r.upload || r.cleared) return false;
    if (r.startgg?.verdict !== "match" || contextProblem(r)) return false;
    console.log(`[replays] Set ${setId} was reported on start.gg — uploading its replays`);
    uploads.enqueue(setId);
    return true;
  }

  const checking = new Set();

  /** Ask start.gg once whether a kept set has been reported, and act on it. */
  async function checkCompletion(setId) {
    if (!uploads.enabled || checking.has(String(setId))) return;
    const r = sets.get(setId);
    if (!r || r.reported || r.upload) return;
    checking.add(String(setId));
    try {
      const res = await startgg.getSetResult(setId);
      const now = Date.now();
      if (!res.ok) {
        sets.update(setId, { startgg: { ...(r.startgg ?? {}), error: res.error, checkedAt: now, nextCheckAt: now + COMPLETION_RETRY_MS } });
        return;
      }
      const fresh = sets.get(setId);
      const verdict = verdictOf(fresh, res);
      sets.update(setId, { startgg: {
        state: res.state, winnerId: res.winnerId, scores: res.scores, verdict, error: null,
        checkedAt: now, nextCheckAt: verdict === "waiting" ? now + COMPLETION_POLL_MS : null,
      } });
      if (verdict === "match") maybeAutoUpload(setId);
      else if (verdict === "mismatch") console.warn(`[replays] Set ${setId} is reported on start.gg with a different score than its replays — not uploading it by itself`);
    } catch (err) {
      sets.update(setId, { startgg: { ...(r.startgg ?? {}), error: err.message, nextCheckAt: Date.now() + COMPLETION_RETRY_MS } });
    } finally {
      checking.delete(String(setId));
    }
  }

  /** Every kept set still waiting on start.gg, while it's recent enough to be tonight's. */
  function watchCompletion() {
    if (!uploads.enabled) return;
    const now = Date.now();
    for (const r of sets.list()) {
      if (r.reported || r.upload || r.cleared || now - (r.capturedAt ?? 0) > COMPLETION_WATCH_MS) continue;
      if (r.startgg && r.startgg.nextCheckAt == null) continue; // settled: match, mismatch or DQ
      if ((r.startgg?.nextCheckAt ?? 0) <= now) checkCompletion(r.setId);
    }
  }

  /** A set that isn't on the scoreboard and wasn't reported here (lib/hands-off/): keep it, and upload it if start.gg agrees. */
  function keep(sb) {
    const res = capture(sb);
    if (res.ok && !res.record.reported) checkCompletion(res.record.setId);
  }

  /**
   * A set was just reported, the one on the scoreboard or one it's given: keep
   * it, and queue its upload.
   */
  function onSetReported(sb = store.scoreboard()) {
    const res = capture(sb, { reported: true });
    if (!res.ok || !uploads.enabled) return;
    const u = res.record.upload;
    if (u?.state === "staged" && !res.changed) return; // reported again, nothing new
    uploads.enqueue(res.record.setId);
  }

  // ── The dock's Stream sets ─────────────────────────────────────────────────────────

  const onScoreboard = (setId) => !!setups.withSet(setId);

  /** A game of a closed set, corrected. The set on the scoreboard is corrected there. */
  function editGame(setId, index, edit) {
    if (onScoreboard(setId)) {
      return { ok: false, error: "This set is still on the scoreboard — fix it there, then it's kept when the set closes" };
    }
    const res = sets.editGame(setId, index, edit);
    if (res.ok) {
      settle(setId);
      // A fix can make the games agree with what start.gg was reported.
      const r = sets.get(setId);
      if (r?.startgg?.state === COMPLETED) {
        sets.update(setId, { startgg: { ...r.startgg, verdict: verdictOf(r, r.startgg) } });
        maybeAutoUpload(setId);
      }
    }
    return res;
  }

  /**
   * A replay file for a game that has none (a game scored by hand, or a file
   * the app missed): read it, and put its ports on the sides the set's other
   * games had them — else the lower port on the left.
   */
  function attachFile(setId, index, file, wii = null) {
    const folder = wii ? folderOf(wii) : folderFor(setId);
    if (!folder) return { ok: false, error: "No SLP_FOLDER" };
    const full = path.resolve(folder, path.basename(String(file ?? "")));
    if (!isFinished(full)) return { ok: false, error: "That replay isn't finished (or isn't there)" };
    const info = readReplay(full);
    if (!info.ok) return info;
    const r = sets.get(setId);
    if (!r) return { ok: false, error: "That set isn't in the list" };

    const known = new Map();
    for (const g of r.games) {
      g.replay?.players?.forEach((list, side) => list.forEach((p, slot) => { if (p) known.set(p.port, { side, slot }); }));
    }
    const ports = info.players.map((p) => p.port);
    let place;
    if (ports.every((p) => known.has(p)) && new Set(ports.map((p) => known.get(p).side)).size === 2) {
      place = (p) => known.get(p.port);
    } else {
      // Positional: singles lower port left; teams, the lower port's team left.
      const first = info.players[0];
      const counters = [0, 0];
      place = (p) => {
        const side = info.isTeams ? (p.teamId === first.teamId ? 0 : 1) : (p.port === first.port ? 0 : 1);
        return { side, slot: counters[side]++ };
      };
    }
    const players = [[], []];
    const teamIds = [null, null];
    const characters = [[], []];
    for (const p of info.players) {
      const { side, slot } = place(p);
      players[side][slot] = { port: p.port, characterId: p.characterId, costume: p.costume };
      if (p.teamId != null) teamIds[side] = p.teamId;
      const c = CHAR_MAP[p.characterId];
      characters[side][slot] = c ? { codename: c.codename, name: c.display, skin: p.costume } : null;
    }
    const replay = { file: full, startMs: info.startMs, lastFrame: info.lastFrame, stageId: info.stageId, players, teamIds };
    return editGame(setId, index, { op: "attach", replay, characters });
  }

  /** A Wii's folder, by its setup's id. */
  const folderOf = (id) => { const s = setups.get(id); return s ? s.folder ?? slpFolder() : null; };
  /** The folder a set's games came from: its Wii's. A set with no file yet has Main's. */
  const folderFor = (setId) => {
    const file = sets.get(setId)?.games.find((g) => g.replay?.file)?.replay.file;
    return file ? path.dirname(file) : slpFolder();
  };

  /**
   * The newest replays, marked with the set each is already in: of the Wii the
   * set was played on, or, while it has no file to tell by, of every Wii, each
   * with whose it is (`wii`, `on`).
   */
  function files(setId = null) {
    const used = new Map();
    for (const r of sets.list()) {
      r.games.forEach((g, i) => { if (g.replay?.file) used.set(path.resolve(g.replay.file), `${r.roundName || r.setId} game ${i + 1}`); });
    }
    const row = (f) => ({ name: f.name, mtimeMs: f.mtimeMs, size: f.size, usedBy: used.get(path.resolve(f.file)) ?? null });
    const told = !setId || setups.all().length < 2 || sets.get(setId)?.games.some((g) => g.replay?.file);
    if (told) return recentFiles((setId ? folderFor(setId) : slpFolder()) ?? "").map(row);
    return setups.all().flatMap((s) => recentFiles(folderOf(s.id) ?? "").map((f) => ({ ...row(f), wii: s.id, on: s.name })))
      .sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 40);
  }

  /**
   * Finish (or reopen) the loaded tournament's LuckyStats collection. A
   * finish takes the tournament's sets off the list — what's still uploading
   * stays until it's done.
   */
  async function collection(action) {
    const id = uploads.currentCollection();
    const res = await uploads.collectionAction(action, id ?? undefined);
    if (res.ok && action === "complete") {
      const n = sets.clearWhere((r) => !moving(r) && (ofLoaded(r) || String(r.upload?.tournamentUploadId ?? "") === String(id)));
      if (n) console.log(`[replays] Tournament finished — ${n} set${n === 1 ? "" : "s"} cleared from Stream sets`);
    }
    return res;
  }

  function forget(setId) {
    if (onScoreboard(setId)) return { ok: false, error: "This set is on the scoreboard" };
    const r = sets.get(setId);
    if (r?.upload?.state === "uploading") return { ok: false, error: "It's uploading — cancel it first" };
    sets.remove(setId);
    return { ok: true };
  }

  // ── The dock's picture ──────────────────────────────────────────────────────

  function view(r) {
    const score = [0, 1].map((s) => r.games.filter((g) => g.winnerSide === s).length);
    return {
      setId: r.setId,
      round: r.meta?.set?.fullRoundText || r.roundName,
      tournament: r.meta?.tournament?.name || r.tournament?.name || "",
      capturedAt: r.capturedAt,
      reported: !!r.reported,
      edited: !!r.edited,
      onScoreboard: onScoreboard(r.setId),
      sides: r.sides.map((s) => ({ name: s.teamName || s.players.map((p) => p.tag).filter(Boolean).join(" + ") })),
      score,
      games: r.games.map((g) => ({
        winnerSide: g.winnerSide,
        manual: !!g.manual,
        file: g.replay?.file ? path.basename(g.replay.file) : null,
        characters: g.characters ?? null,
        players: g.replay?.players ?? null,
      })),
      problem: contextProblem(r),
      startgg: r.startgg ? { verdict: r.startgg.verdict ?? null, scores: r.startgg.scores ?? null, error: r.startgg.error ?? null } : null,
      entrantIds: r.sides.map((s) => s.entrantId ?? null),
      meta: !!r.meta,
      metaError: r.metaError ?? null,
      archive: r.archive ?? null,
      upload: r.upload ? {
        state: r.upload.state, error: r.upload.error ?? null, revision: r.upload.revision ?? null,
        stagedAt: r.upload.stagedAt ?? null, sentBytes: r.upload.sentBytes ?? 0, totalBytes: r.upload.totalBytes ?? 0,
        nextTryAt: r.upload.nextTryAt ?? null, remote: r.upload.remote ?? null, code: r.upload.code ?? null,
      } : null,
    };
  }

  function snapshot() {
    const current = uploads.currentCollection?.() ?? null;
    return {
      archive: archiveRoot(),
      upload: {
        enabled: uploads.enabled, via: uploads.via ?? null, paused: !!uploads.paused,
        connection: uploads.connection ?? null,
      },
      collection: current ? { id: current, ...(sets.collections[current] ?? {}) } : null,
      sets: sets.list().filter((r) => moving(r) || (ofLoaded(r) && !r.cleared)).slice(0, 60).map(view),
      cleared: sets.list().filter((r) => r.cleared && ofLoaded(r)).length,
    };
  }

  let emitTimer = null;
  function emitSoon() {
    if (emitTimer) return;
    emitTimer = setTimeout(() => {
      emitTimer = null;
      io.emit("replays_state", snapshot());
    }, EMIT_DEBOUNCE_MS);
    emitTimer.unref?.();
  }
  sets.on("change", emitSoon);
  // The scoreboard moving changes which set is "on the scoreboard".
  setups.onEach("set-loaded", emitSoon);
  // Another tournament loaded: another list.
  store.on("change", ({ keys }) => { if (keys?.includes("tournament")) emitSoon(); });

  function start() {
    const now = Date.now();
    const old = sets.prune((r) => !ofLoaded(r) && !moving(r) && now - (r.capturedAt ?? 0) > KEEP_OTHER_MS);
    if (old) console.log(`[replays] Dropped ${old} stream set${old === 1 ? "" : "s"} from past tournaments`);
    uploads.start?.();
    // Anything a restart interrupted: archive copies and queued uploads resume.
    for (const r of sets.list()) if (archiveRoot() && (!r.archive?.digest || !inFolder(r.archive.dir, archiveRoot()))) settle(r.setId);
    watchCompletion();
    const t = setInterval(watchCompletion, 30000);
    t.unref?.();
    emitSoon();
  }

  return {
    sets, uploads, snapshot, start, onSetReported, keep, editGame, attachFile, files, forget, collection,
    watchCompletion,
    upload: (setId) => uploads.enqueue(setId),
    /** The archive folder changed in the dock's Settings: copy every set not yet in it. */
    archiveChanged() {
      if (!archiveRoot()) return;
      for (const r of sets.list()) if ((!r.cleared || moving(r)) && (!r.archive?.digest || !inFolder(r.archive.dir, archiveRoot()))) settle(r.setId);
    },
    /** Whether a set is queued, uploading or retrying — a key switch waits for it. */
    uploadBusy: () => sets.list().some(moving),
    flush: () => sets.flush(),
  };
}

module.exports = { createReplays };
