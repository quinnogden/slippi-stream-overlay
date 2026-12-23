/**
 * uploader.js — stream sets' replay bundles to LuckyStats.gg ("App uploads").
 *
 * The only module that sends uploads to luckystats.gg; lib/stats/luckystats.js
 * reads ratings with a different key and shares nothing but the host.
 *
 *   Base   https://luckystats.gg/api/integrations/v1
 *   Auth   Authorization: Bearer <an l7u_… key>, and the app id it was issued for:
 *          the LuckyStats login's key   X-App-Id: lucky-stats-companion
 *          (the dock's Accounts and folders, agreed with LuckyStats' developer), else
 *          LUCKYSTATS_UPLOAD_KEY        X-App-Id: replay-reporter (Replay
 *          Reporter for Slippi's, since the bundles are in its format).
 *          Read on every request (credentials()); the dock refuses a switch
 *          while a set is moving, so one upload never changes owner halfway.
 *
 * One set, one revision:
 *   1. POST /uploads (Idempotency-Key) with the tournament, set id and every
 *      file's path, size and SHA-256 → an upload id and a signed PUT per file
 *   2. PUT each file to its signed link with the returned headers EXACTLY —
 *      storage refuses a changed size, type, checksum or an overwrite. A 412 on
 *      a retried PUT means the object is already there.
 *   3. POST /uploads/:id/complete → `staged`. Nothing is imported until the
 *      tournament is finished (finish(), or LuckyStats' own auto-finish).
 *
 * The journal is the stream-set record's `upload` (stream-sets.js): the
 * idempotency key and the bundle digest are saved BEFORE step 1, so a restart
 * mid-upload repeats the same request and gets the same upload back. Same
 * contents → same key; changed contents (a corrected game) → a new key, which
 * LuckyStats treats as a new revision that replaces the old one atomically.
 *
 * Sets go one at a time — never more than one unfinished transfer of ours
 * against LuckyStats' three. 429 waits for Retry-After; a 5xx or a network
 * error backs off with jitter and tries again; any other refusal stops that
 * set with LuckyStats' message for the dock (a code it names in plain words,
 * MESSAGES). Nothing here is ever awaited by Report or Start.
 *
 * Paused (POST /api/replays/pause; no key for it in the dock yet), sets are still kept and queued, just not
 * sent. Lessons taken from LuckyStats' own desktop app:
 *   - a set refused because the collection was finished goes again by itself
 *     once it's reopened (tournamentStatus)
 *   - a staged set someone else has since replaced (another device, Replay
 *     Reporter) shows as replaced, not uploaded
 *   - Finish and Reopen are journaled with the version they were sent for, so
 *     an answer lost to the network is sent again rather than forgotten
 *   - an upload LuckyStats let expire starts over with a new key
 */

const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { fileData } = require("./bundle");

const BASE_URL = "https://luckystats.gg/api/integrations/v1";
const APP_ID = "replay-reporter";
const LOGIN_APP_ID = "lucky-stats-companion";
const WORKFLOW = "per_set_until_tournament_finished";
const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 10 * 60 * 1000;
const BUSY_RETRY_MS = 20000;      // a file still being written, start.gg's meta still loading
const POLL_MS = 15000;            // LuckyStats asks for tournament status every 15s while connected
const POLL_RECENT_MS = 12 * 3600 * 1000;
const TIMEOUT_MS = 30000;
const ACTION_RETRY_MS = 30000;    // a Finish or Reopen whose answer was lost

/** LuckyStats' error codes, in the words its own app uses. */
const MESSAGES = {
  account_connection_required: "Reconnect your LuckyStats account (Accounts and folders).",
  invalid_credentials: "The LuckyStats key expired or was revoked — log in again in Accounts and folders.",
  startgg_connection_required: "Connect (or reconnect) start.gg in your LuckyStats account settings, then try again.",
  startgg_unavailable: "LuckyStats couldn't reach your start.gg connection. Try again.",
  startgg_rate_limited: "start.gg is busy. Wait a minute and try again.",
  startgg_request_failed: "start.gg couldn't complete that. Refresh the bracket before trying again.",
  tournament_finalized: "The tournament's uploads are finished. Reopen uploads to add this set — it goes by itself once they are.",
  collection_changed: "The collection changed on another device. Wait for its status to refresh, then try again.",
  previous_imports_processing: "Earlier imports are still processing. Finish again once they complete.",
  uploads_in_progress: "Other uploads are still in flight — wait for every set to finish uploading (or cancel it), then finish.",
  upload_expired: "LuckyStats let this upload expire — starting it again.",
};

/** A failed request, with what the queue needs to decide what to do next. */
class UploadError extends Error {
  constructor(message, { status = null, code = null, retryAfterMs = null, details = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.details = details;
  }
  get transient() { return this.status == null || this.status === 429 || this.status >= 500; }
}

/** PUT a buffer with exactly these headers (no fetch: it adds its own). */
function putFile(url, headers, data) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = (u.protocol === "http:" ? http : https).request(u, { method: "PUT", headers, timeout: TIMEOUT_MS * 4 }, (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (err) => resolve({ status: null, body: err.message }));
    req.end(data);
  });
}

class LuckyStatsUploads {
  /**
   * @param {{
   *   credentials?: () => { key: string, appId: string },  — read on every request
   *   key?: string,                            — tests: a fixed upload key (replay-reporter)
   *   paused?: () => boolean,                  — POST /api/replays/pause
   *   sets: import("./stream-sets").StreamSets,
   *   bundleFor: (record: object) => object,   — bundle.js buildBundle, with the meta loaded
   *   onChange?: () => void, baseUrl?: string, fetch?: Function, put?: Function, now?: () => number,
   *   belongs?: (record: object) => boolean,  — the loaded tournament's records (currentCollection)
   * }} opts
   */
  constructor(opts) {
    const fixed = { key: String(opts.key ?? "").trim(), appId: APP_ID };
    this._credentials = opts.credentials ?? (() => fixed);
    this._paused = opts.paused ?? (() => false);
    this._sets = opts.sets;
    this._bundleFor = opts.bundleFor;
    this._onChange = opts.onChange ?? (() => {});
    this._base = opts.baseUrl ?? BASE_URL;
    this._fetch = opts.fetch ?? globalThis.fetch;
    this._put = opts.put ?? putFile;
    this._now = opts.now ?? Date.now;
    this._belongs = opts.belongs ?? (() => true);
    this._running = null;
    this._timer = null;
    this._lastPoll = 0;
    this._acting = new Set(); // collection ids with a Finish/Reopen in flight
    this.connection = null; // GET /connection's last answer
  }

  _creds() {
    const c = this._credentials() ?? {};
    return { key: String(c.key ?? "").trim(), appId: c.appId || APP_ID };
  }

  get enabled() { return this._creds().key.length > 0; }
  get paused() { return !!this._paused(); }
  /** Which key uploads: "login" or "key" (LUCKYSTATS_UPLOAD_KEY), or null. */
  get via() { return this.enabled ? (this._creds().appId === LOGIN_APP_ID ? "login" : "key") : null; }

  /** Whether any set is queued, uploading or waiting to retry. */
  busy() {
    return this._sets.list().some((r) => ["queued", "uploading", "retry"].includes(r.upload?.state));
  }

  /** Retry what's due and poll the tournament status, until stop(). */
  start() {
    if (this._timer) return;
    // Runs with no key too: a login or a key saved in the dock's Settings starts it.
    this._timer = setInterval(() => { this.kick(); this._poll(); }, 5000);
    this._timer.unref?.();
    if (this.enabled) this.checkConnection();
    this.kick();
  }

  /** The key changed (a login, a logout, a key saved): check it and carry on. */
  credentialsChanged() {
    this.connection = null;
    this._lastPoll = 0;
    if (this.enabled) this.checkConnection();
    else this._onChange();
    this.kick();
  }

  /** The pause switch moved. */
  pausedChanged() {
    this._onChange();
    this.kick();
  }

  stop() {
    clearInterval(this._timer);
    this._timer = null;
  }

  // ── API ─────────────────────────────────────────────────────────────────────

  /**
   * One JSON request. Resolves with the body, or throws an UploadError.
   * @param {string} method
   * @param {string} path
   * @param {object} [body]
   * @param {object} [headers]
   */
  async _api(method, path, body, headers = {}) {
    const { key, appId } = this._creds();
    let res;
    try {
      res = await this._fetch(this._base + path, {
        method,
        redirect: "error",
        headers: {
          Authorization: `Bearer ${key}`,
          "X-App-Id": appId,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new UploadError(`LuckyStats couldn't be reached (${err.message})`);
    }
    const text = await res.text().catch(() => "");
    let json = null;
    try { json = text ? JSON.parse(text) : {}; } catch (_) { /* not JSON */ }
    if (res.ok) return json ?? {};
    throw errorFrom(res, json, text, this._now());
  }

  /** GET /connection — whether the key works, and its limits. */
  async checkConnection() {
    if (!this.enabled) {
      this.connection = { ok: false, error: NO_KEY };
      return this.connection;
    }
    try {
      const answer = await this._api("GET", "/connection");
      // Sets are staged until the tournament is finished — the only flow this
      // queue knows. A key that imports some other way would lose the Finish.
      if (typeof answer.workflow === "string" && answer.workflow !== WORKFLOW) {
        throw new UploadError(`This key's LuckyStats uploads work differently (${answer.workflow}) — this app needs per-set uploads until the tournament is finished`, { status: 409 });
      }
      this.connection = { ok: true, checkedAt: this._now(), via: this.via, ...answer };
    } catch (err) {
      this.connection = { ok: false, checkedAt: this._now(), error: err.message, status: err.status };
    }
    this._onChange();
    return this.connection;
  }

  // ── The queue ───────────────────────────────────────────────────────────────

  /**
   * Upload a set (again). Same contents as its last upload: nothing to do.
   * @param {string} setId
   * @returns {{ ok: boolean, error?: string }}
   */
  enqueue(setId) {
    if (!this.enabled) return { ok: false, error: NO_KEY };
    const r = this._sets.get(setId);
    if (!r) return { ok: false, error: "That set isn't in the list" };
    this._journal(setId, { state: "queued", error: null, code: null, attempts: 0, nextTryAt: 0 });
    this.kick();
    return { ok: true };
  }

  /** Work through what's due, one set at a time. Never rejects. */
  kick() {
    if (!this.enabled || this.paused || this._running) return this._running ?? Promise.resolve();
    this._running = (async () => {
      for (;;) {
        const due = this._sets.list().reverse().find((r) => this._due(r));
        if (!due) break;
        // Anything unexpected stops this set (failed), never the loop on it.
        await this._process(due.setId).catch((err) => this._failed(due.setId, err));
      }
    })().catch((err) => console.warn(`[replays] Upload queue stopped: ${err.message}`))
      .finally(() => { this._running = null; });
    return this._running;
  }

  _due(r) {
    const u = r.upload;
    if (!u) return false;
    if (u.state === "queued" || u.state === "uploading") return true;
    return u.state === "retry" && (u.nextTryAt ?? 0) <= this._now();
  }

  /** Merge into a record's upload journal. */
  _journal(setId, patch) {
    const r = this._sets.update(setId, (rec) => ({ upload: { ...(rec.upload ?? {}), ...patch } }));
    this._onChange();
    return r?.upload ?? null;
  }

  async _process(setId) {
    const record = this._sets.get(setId);
    const bundle = this._bundleFor(record);
    if (!bundle.ok) {
      if (bundle.waiting) {
        this._journal(setId, { state: "retry", error: bundle.error, nextTryAt: this._now() + BUSY_RETRY_MS });
      } else {
        this._journal(setId, { state: "blocked", error: bundle.error });
        console.warn(`[replays] Set ${setId} can't be uploaded: ${bundle.error}`);
      }
      return;
    }

    let u = record.upload ?? {};
    if (u.digest !== bundle.digest || !u.idempotencyKey) {
      // New contents: a new revision. An unfinished transfer of the old
      // contents is cancelled first — it would hold one of the three slots.
      if (u.uploadId && u.digest && u.state !== "staged") await this._api("DELETE", `/uploads/${u.uploadId}`).catch(() => {});
      u = this._journal(setId, {
        digest: bundle.digest, idempotencyKey: crypto.randomUUID(),
        uploadId: null, revision: null, staged: false, stagedAt: null, remote: null,
      });
    }

    const tournament = record.meta?.tournament?.slug || record.tournament?.slug;
    const totalBytes = bundle.files.reduce((n, f) => n + f.size, 0);
    this._journal(setId, { state: "uploading", error: null, sentBytes: 0, totalBytes });

    try {
      // 1. Approval. Repeating it with the same key returns the same upload.
      let approval;
      try {
        approval = await this._approve(tournament, record.setId, bundle, u.idempotencyKey);
      } catch (err) {
        // The key was used for other contents (a crash between a fix and its
        // journal write): a new key is a new revision.
        if (err.status !== 409 || /tournament_finalized|uploads_closed/i.test(err.code ?? err.message)) throw err;
        u = this._journal(setId, { idempotencyKey: crypto.randomUUID(), uploadId: null });
        approval = await this._approve(tournament, record.setId, bundle, u.idempotencyKey);
      }
      this._journal(setId, {
        uploadId: approval.uploadId, tournamentUploadId: approval.tournamentUploadId ?? null,
        revision: approval.revision ?? null,
      });

      if (approval.status !== "staged") {
        // 2. The files, straight to storage.
        await this._sendFiles(setId, approval, bundle);
        // 3. Verify and stage.
        const done = await this._api("POST", `/uploads/${approval.uploadId}/complete`);
        // "queued" is staged too (behind a revision still being verified);
        // "superseded" means a newer revision of this set got there first.
        if (!["staged", "queued", "superseded"].includes(done.status) || done.handoffAccepted === false) {
          throw new UploadError(`LuckyStats didn't stage the set (status ${done.status ?? "?"})`, { status: 422 });
        }
        if (done.tournamentUploadId) this._journal(setId, { tournamentUploadId: done.tournamentUploadId });
        if (done.status === "superseded") {
          this._journal(setId, { state: "superseded", staged: false, error: null, code: null, attempts: 0, sentBytes: totalBytes });
          console.log(`[replays] Set ${setId}: a newer upload of it is already on LuckyStats — this one was set aside`);
          return;
        }
      }
      this._journal(setId, { state: "staged", staged: true, stagedAt: this._now(), error: null, code: null, attempts: 0, sentBytes: totalBytes });
      console.log(`[replays] Set ${setId} uploaded to LuckyStats (revision ${approval.revision ?? "?"}) — staged until the tournament is finished`);
      this._poll(true);
    } catch (err) {
      this._failed(setId, err);
    }
  }

  async _approve(tournament, setId, bundle, key) {
    return this._api("POST", "/uploads", {
      tournament,
      setId: String(setId),
      files: bundle.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256 })),
    }, { "Idempotency-Key": key });
  }

  /** PUT every approved file. An expired link is refreshed once. */
  async _sendFiles(setId, approval, bundle) {
    let links = approval.files ?? [];
    let sent = 0;
    for (const f of bundle.files) {
      let link = links.find((l) => l.path === f.path);
      if (!link) throw new UploadError(`LuckyStats didn't approve ${f.path}`, { status: 422 });
      let res = await this._put(link.url, link.headers ?? { "Content-Type": f.contentType }, fileData(f));
      if (res.status === 403 || res.status === 400) {
        // Signed links last 15 minutes; a slow or resumed transfer outlives them.
        const fresh = await this._api("POST", `/uploads/${approval.uploadId}/links`);
        links = fresh.files ?? links;
        link = links.find((l) => l.path === f.path) ?? link;
        res = await this._put(link.url, link.headers ?? { "Content-Type": f.contentType }, fileData(f));
      }
      // 412: the object is already there (a PUT whose answer was lost) —
      // completion still checks its exact size and checksum.
      if (res.status !== 412 && !(res.status >= 200 && res.status < 300)) {
        throw new UploadError(`Storage refused ${f.path} (${res.status ?? "network"}: ${String(res.body).slice(0, 160)})`,
          { status: res.status == null || res.status >= 500 ? res.status : 400 });
      }
      sent += f.size;
      this._journal(setId, { sentBytes: sent });
    }
  }

  _failed(setId, err) {
    const r = this._sets.get(setId);
    const attempts = (r?.upload?.attempts ?? 0) + 1;
    const code = err instanceof UploadError ? err.code : null;
    // Refused by a finished collection: remember which one, so a Reopen of it
    // sends this set again (tournamentStatus) and the dock shows the collection.
    if (code === "tournament_finalized" && err.details?.tournamentUploadId) {
      this._journal(setId, { tournamentUploadId: String(err.details.tournamentUploadId) });
    }
    // An expired upload can't be resumed: a new key starts it over.
    const expired = code === "upload_expired";
    if (expired) this._journal(setId, { idempotencyKey: crypto.randomUUID(), uploadId: null });
    if ((err instanceof UploadError && err.transient) || expired) {
      const wait = err.retryAfterMs ?? Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (attempts - 1)) * (0.75 + Math.random() / 2);
      this._journal(setId, { state: "retry", attempts, code, error: err.message, nextTryAt: this._now() + wait });
      console.warn(`[replays] Upload of set ${setId} failed (${err.message}) — trying again in ${Math.round(wait / 1000)}s`);
    } else {
      this._journal(setId, { state: "failed", attempts, code, error: err.message });
      console.warn(`[replays] Upload of set ${setId} failed: ${err.message}`);
    }
  }

  // ── After the upload ────────────────────────────────────────────────────────

  /**
   * Cancel a set's upload (DELETE /uploads/:id) — before the tournament is
   * finished. A set never sent just leaves the queue.
   */
  async cancel(setId) {
    const r = this._sets.get(setId);
    if (!r) return { ok: false, error: "That set isn't in the list" };
    const id = r.upload?.uploadId;
    if (id) {
      try {
        await this._api("DELETE", `/uploads/${id}`);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    // A new key next time: the cancelled upload can't be resumed.
    this._journal(setId, { state: "cancelled", error: null, uploadId: null, idempotencyKey: null, staged: false });
    return { ok: true };
  }

  /** GET /uploads/:id — its handoff, revision, import and analytics state. */
  async refresh(setId) {
    const r = this._sets.get(setId);
    const id = r?.upload?.uploadId;
    if (!id) return { ok: false, error: "That set hasn't been uploaded" };
    try {
      const remote = await this._api("GET", `/uploads/${id}`);
      this._journal(setId, { remote: summarise(remote) });
      return { ok: true, remote };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * The tournament collection the loaded tournament's most recent upload went
   * to, or null — never last week's once this week's event is loaded.
   */
  currentCollection() {
    const r = this._sets.list().find((x) => x.upload?.tournamentUploadId && this._belongs(x));
    return r ? String(r.upload.tournamentUploadId) : null;
  }

  /** GET /tournaments/:id, kept with the sets. */
  async tournamentStatus(id = this.currentCollection()) {
    if (!id) return { ok: false, error: "Nothing has been uploaded yet" };
    id = String(id);
    let status;
    try {
      status = await this._api("GET", `/tournaments/${id}`);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    const held = this._sets.collections[id] ?? {};
    // An answer older than one already held (two reads crossing) is dropped.
    const stale = (status.collectionVersion ?? 0) < (held.collectionVersion ?? 0);
    if (!stale) {
      this._sets.setCollection(id, { ...status, pending: held.pending ?? null, checkedAt: this._now() });
      this._reconcile(id, status);
    }
    this._onChange();
    return { ok: true, status: stale ? held : status };
  }

  /** Bring this collection's sets in line with what LuckyStats says of it. */
  _reconcile(id, status) {
    const ours = this._sets.list().filter((r) => String(r.upload?.tournamentUploadId ?? "") === id);
    for (const r of ours) {
      const u = r.upload;
      // Someone uploaded this set again (another device, Replay Reporter):
      // theirs is what gets imported.
      const latest = Array.isArray(status.sets) ? status.sets.find((s) => String(s.setId) === String(r.setId)) : null;
      if (u.state === "staged" && latest?.uploadId && u.uploadId && String(latest.uploadId) !== String(u.uploadId)) {
        this._journal(r.setId, { state: "superseded", staged: false });
      }
      // Reopened: what a finished collection refused goes now.
      if (status.status !== "submitted" && u.state === "failed" && u.code === "tournament_finalized") {
        this._journal(r.setId, { state: "queued", error: null, code: null, attempts: 0, nextTryAt: 0 });
      }
    }
  }

  /**
   * Finish (or reopen) the tournament collection: LuckyStats imports the
   * latest revision of every set any contributor uploaded. Sent with the
   * collectionVersion of a fresh status read — a stale one is refused
   * (`collection_changed`), never applied to a collection that moved on.
   * @param {"complete"|"reopen"} action
   */
  async collectionAction(action, id = this.currentCollection()) {
    if (!id) return { ok: false, error: "Nothing has been uploaded yet" };
    id = String(id);
    if (this._acting.has(id)) return { ok: false, error: "A Finish or Reopen of this tournament is already being sent" };
    const pending = this._sets.collections[id]?.pending;
    if (pending && pending.action !== action) {
      return { ok: false, error: `A ${pending.action === "complete" ? "Finish" : "Reopen"} is still being sent — wait for it` };
    }
    if (action === "complete" && this._sets.list().some((r) => String(r.upload?.tournamentUploadId ?? "") === id
        && ["queued", "uploading", "retry"].includes(r.upload?.state))) {
      return { ok: false, error: MESSAGES.uploads_in_progress };
    }
    this._acting.add(id);
    try {
      // The version is the one this press was made against, kept with the
      // press: an answer lost to the network is sent again (by _poll) for that
      // same version, never for a collection that moved on since.
      let collectionVersion = pending?.collectionVersion;
      if (collectionVersion == null) {
        const st = await this.tournamentStatus(id);
        if (!st.ok) return st;
        collectionVersion = st.status.collectionVersion ?? 1;
        this._setPending(id, { action, collectionVersion, since: this._now() });
      }
      try {
        const result = await this._api("POST", `/tournaments/${id}/${action}`, { collectionVersion });
        this._setPending(id, null);
        await this.tournamentStatus(id);
        return { ok: true, result };
      } catch (err) {
        if (err.transient) {
          this._setPending(id, { action, collectionVersion, since: pending?.since ?? this._now(), nextTryAt: this._now() + ACTION_RETRY_MS, error: err.message });
          return { ok: false, error: `${err.message} — it'll be sent again by itself` };
        }
        this._setPending(id, null);
        return { ok: false, error: err.message };
      }
    } finally {
      this._acting.delete(id);
    }
  }

  _setPending(id, pending) {
    this._sets.setCollection(id, { ...(this._sets.collections[id] ?? {}), pending });
    this._onChange();
  }

  /** Every 15s while this tournament's uploads are recent. */
  _poll(force = false) {
    if (!this.enabled) return;
    const now = this._now();
    // A Finish or Reopen whose answer was lost goes again.
    for (const [id, c] of Object.entries(this._sets.collections)) {
      if (c?.pending && (c.pending.nextTryAt ?? 0) <= now && !this._acting.has(id)) {
        this.collectionAction(c.pending.action, id).catch(() => {});
      }
    }
    if (!force && now - this._lastPoll < POLL_MS) return;
    const recent = this._sets.list().find((r) => r.upload?.tournamentUploadId && now - (r.upload.stagedAt ?? r.capturedAt ?? 0) < POLL_RECENT_MS);
    if (!recent) return;
    this._lastPoll = now;
    this.tournamentStatus(String(recent.upload.tournamentUploadId)).catch(() => {});
  }
}

const NO_KEY = "No LuckyStats key — log in under Accounts and folders, or save an upload key there";

/** A refused request as an UploadError: LuckyStats' code, in plain words where it has some. */
function errorFrom(res, json, text, now) {
  const code = [json?.code, json?.error?.code, json?.error].find((c) => typeof c === "string" && /^[a-z_]+$/.test(c)) ?? null;
  const raw = json?.message ?? json?.error?.message ?? (typeof json?.error === "string" ? json.error : null) ?? text.slice(0, 200);
  const header = res.headers?.get?.("retry-after");
  let retryAfterMs = null;
  if (header) {
    const secs = Number(header);
    retryAfterMs = Number.isFinite(secs) ? secs * 1000 : Math.max(0, Date.parse(header) - now) || null;
  }
  const details = json && (json.tournamentUploadId != null) ? { tournamentUploadId: String(json.tournamentUploadId), collectionVersion: json.collectionVersion ?? null } : null;
  const message = MESSAGES[code] ?? `LuckyStats refused (${res.status}${code && code !== raw ? ` ${code}` : ""}): ${raw || res.statusText || "no message"}`;
  return new UploadError(message, { status: res.status, code, retryAfterMs, details });
}

/** The parts of GET /uploads/:id the dock shows. */
function summarise(remote) {
  return {
    status: remote.status ?? null,
    revision: remote.revision ?? null,
    current: remote.current ?? remote.isCurrent ?? null,
    handoff: remote.handoff ? { accepted: !!remote.handoff.accepted, verifiedFiles: remote.handoff.verifiedFiles ?? null } : null,
    import: remote.import ? { phase: remote.import.phase ?? null, percent: remote.import.percent ?? null, importedSets: remote.import.importedSets ?? null } : null,
    analytics: remote.analytics ? { state: remote.analytics.state ?? null, percent: remote.analytics.percent ?? null } : null,
    skipped: Array.isArray(remote.skipped) ? remote.skipped.slice(0, 5) : null,
  };
}

module.exports = { LuckyStatsUploads, BASE_URL, APP_ID, LOGIN_APP_ID, MESSAGES, errorFrom };
