/**
 * luckystats-account.js — the LuckyStats login: the operator signs in on
 * luckystats.gg in a browser, and the app gets an upload key (l7u_…) for the
 * app id lucky-stats-companion, which LuckyStats' developer agreed this app
 * may use. Lucky Stats Live's own flow (its src/main/luckyStats/login.ts):
 *
 *   1. a one-off server on 127.0.0.1, any free port, for the callback
 *   2. the PC's browser opens luckystats.gg/account/connect with PKCE (S256)
 *      and a random state
 *   3. luckystats.gg sends the browser back to the callback with a code
 *   4. POST /api/integrations/desktop/token swaps the code for the key
 *
 * The callback is on 127.0.0.1, so the browser has to be on this PC: the
 * login always opens the PC's default browser, whichever device pressed it.
 *
 * The key is kept in data/settings.json (Settings.setAccount), which the
 * uploader reads on every request (lib/replays/index.js credentials()). With
 * start.gg linked on the LuckyStats account, `companion/startgg` runs start.gg
 * operations for it — but only the ones Lucky Stats Live sends, by name: the
 * query text is LuckyStats', not ours (see startgg()).
 */

const crypto = require("crypto");
const http = require("http");
const { spawn } = require("child_process");

const SITE = "https://luckystats.gg";
const API = `${SITE}/api/integrations/v1`;
const CLIENT_ID = "lucky-stats-companion";
const SCOPE = "game-data:upload game-data:status live:stream startgg:manage";
const CALLBACK = "/lucky-stats/callback";
const LOGIN_TIMEOUT_MS = 5 * 60000;
const REQUEST_TIMEOUT_MS = 60000;
const KEY_PATTERN = /^l7u_[a-f0-9]{64}$/;

/** LuckyStats' codes, in the words Lucky Stats Live uses. */
const MESSAGES = {
  key_limit_reached: "Revoke an unused key in LuckyStats → Account → API keys, then log in again.",
  invalid_grant: "The login expired. Start it again.",
  invalid_client: "LuckyStats has turned this app's connection off.",
  invalid_credentials: "The LuckyStats login expired or was revoked. Log in again.",
  account_connection_required: "Reconnect your LuckyStats account: log in again.",
  startgg_connection_required: "Link start.gg on your LuckyStats account (Account settings), then try again.",
  startgg_unavailable: "LuckyStats couldn't reach your start.gg connection. Try again.",
  startgg_rate_limited: "start.gg is busy. Wait a minute and try again.",
  startgg_request_failed: "start.gg couldn't complete that through LuckyStats. Try again.",
};

/** The PC's default browser. rundll32 takes the url whole, & and all, where `start` would split it. */
function openInBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]]
    : ["xdg-open", [url]];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

class LuckyStatsAccount {
  /**
   * @param {object} deps
   * @param {import("./settings").Settings} deps.settings — keeps the key
   * @param {() => string|null} [deps.busy] — why the key can't change now (a set mid-upload), or null
   * @param {() => void} [deps.onChange] — the login's state or the start.gg link changed
   * @param {(url: string) => Promise<void>} [deps.openBrowser]
   * @param {typeof fetch} [deps.fetch]
   */
  constructor({ settings, busy = () => null, onChange = () => {}, openBrowser = openInBrowser, fetch = globalThis.fetch }) {
    this._settings = settings;
    this._busy = busy;
    this._onChange = onChange;
    this._openBrowser = openBrowser;
    this._fetch = fetch;
    this._login = { state: "idle", message: null, url: null };
    this._gen = 0;
    this._server = null;
    this._timer = null;
    this._abort = null;
    // companion/connection's last answer: whether start.gg is linked, and as whom.
    this._startgg = null;
  }

  get key() { return this._settings.account()?.key ?? ""; }

  /** What Accounts and folders and Your tournaments draw. No key, ever. */
  status() {
    const account = this._settings.account();
    return {
      loggedIn: !!account?.key,
      last4: account?.key ? account.key.slice(-4) : null,
      connectedAt: account?.connectedAt ?? null,
      login: { ...this._login },
      startgg: this._startgg ? { ...this._startgg } : null,
    };
  }

  /**
   * Open the LuckyStats login in this PC's browser.
   * @returns {Promise<{ ok: true, url: string } | { ok: false, error: string }>}
   */
  async login() {
    const busy = this._busy();
    if (busy) return { ok: false, error: busy };
    this._stop();
    const gen = ++this._gen;
    const current = () => gen === this._gen;
    const state = crypto.randomBytes(32).toString("base64url");
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const abort = new AbortController();
    this._abort = abort;
    let redirect = "";

    const server = http.createServer((req, res) => {
      let url;
      try { url = new URL(req.url || "/", "http://127.0.0.1"); } catch { url = null; }
      const states = url?.searchParams.getAll("state") ?? [];
      const codes = url?.searchParams.getAll("code") ?? [];
      const errors = url?.searchParams.getAll("error") ?? [];
      const denied = errors.length === 1 && errors[0] === "access_denied" && !codes.length;
      const goodCode = codes.length === 1 && /^[a-f0-9]{64}$/.test(codes[0]) && !errors.length;
      const valid = current() && this._login.state === "waiting" && req.method === "GET"
        && req.socket.remoteAddress === "127.0.0.1" && req.headers.host === new URL(redirect).host
        && url?.pathname === CALLBACK && states.length === 1 && sameSecret(states[0], state)
        && (denied || goodCode);
      res.writeHead(valid ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      res.end(valid ? (denied ? "Login cancelled. You can close this tab." : "Logged in to LuckyStats. You can close this tab and go back to the dock.")
        : "Not a login this app started.");
      if (!valid) return;
      this._closeServer();
      if (denied) return this._set({ state: "cancelled", message: "The login was cancelled on LuckyStats." });
      this._set({ state: "connecting" });
      this._exchange(codes[0], verifier, redirect, abort.signal, current);
    });
    server.headersTimeout = 3000;
    server.requestTimeout = 3000;
    server.on("connection", (socket) => socket.setTimeout(3000, () => socket.destroy()));
    this._server = server;

    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
    } catch (err) {
      return this._fail(`Couldn't open the login's callback on this PC: ${err.message}`);
    }
    if (!current()) return { ok: false, error: "A newer login started" };
    redirect = `http://127.0.0.1:${server.address().port}${CALLBACK}`;
    const url = `${SITE}/account/connect?${new URLSearchParams({
      client_id: CLIENT_ID, response_type: "code", scope: SCOPE, redirect_uri: redirect,
      state, code_challenge: challenge, code_challenge_method: "S256",
    })}`;
    this._timer = setTimeout(() => {
      if (!current()) return;
      this._gen++;
      abort.abort();
      this._closeServer();
      this._set({ state: "failed", message: "The login timed out. Start it again." });
    }, LOGIN_TIMEOUT_MS);
    this._timer.unref?.();
    this._set({ state: "waiting", url });
    try {
      await this._openBrowser(url);
    } catch (err) {
      // The url is in the status: a dock on this PC can still open it.
      this._set({ state: "waiting", url, message: `Couldn't open this PC's browser (${err.message}). Open the link by hand.` });
    }
    return { ok: true, url };
  }

  /** Stop a login that hasn't finished. */
  cancel() {
    if (!["waiting", "connecting"].includes(this._login.state)) return;
    this._stop();
    this._set({ state: "cancelled", message: null });
  }

  /** Forget the key. LuckyStats keeps it until it's revoked there (Account → API keys). */
  logout() {
    const busy = this._busy();
    if (busy) return { ok: false, error: busy };
    this._stop();
    const written = this._settings.setAccount(null);
    if (!written.ok) return written;
    this._startgg = null;
    this._set({ state: "idle" });
    return { ok: true };
  }

  /** companion/connection: whether start.gg is linked on the account, and as whom. */
  async checkStartgg() {
    if (!this.key) {
      this._startgg = null;
      this._onChange();
      return null;
    }
    const r = await this._api("companion/connection");
    this._startgg = r.ok
      ? { connected: !!r.body.startgg?.connected, handle: r.body.startgg?.handle ?? null, checkedAt: Date.now() }
      : { connected: false, handle: null, checkedAt: Date.now(), error: r.error };
    this._onChange();
    return this._startgg;
  }

  /**
   * One start.gg operation through LuckyStats. `operation` is the name of one
   * of Lucky Stats Live's own queries or mutations (its src/main/startgg.ts):
   * LuckyStats runs its own text for it, so the answer has that query's shape.
   * @returns {Promise<{ ok: true, data: object } | { ok: false, error: string }>}
   */
  async startgg(operation, variables = {}) {
    if (!this.key) return { ok: false, error: "Not logged in to LuckyStats" };
    const r = await this._api("companion/startgg", { operation, variables });
    if (!r.ok) return r;
    const errors = r.body.errors;
    if (Array.isArray(errors) && errors.length) return { ok: false, error: `start.gg (through LuckyStats): ${errors[0]?.message ?? "an error"}` };
    return { ok: true, data: r.body.data ?? {} };
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  async _exchange(code, verifier, redirect, signal, current) {
    let res, body;
    try {
      res = await this._fetch(`${SITE}/api/integrations/desktop/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT_ID, redirect_uri: redirect, code, code_verifier: verifier }).toString(),
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      body = await res.json().catch(() => ({}));
    } catch (err) {
      if (current()) this._fail(`Couldn't reach LuckyStats to finish the login (${err.message}). Try again.`);
      return;
    }
    if (!current()) return;
    if (res.headers.get("x-vercel-mitigated") === "challenge") return this._fail("LuckyStats is blocking app logins right now. Try again later, or ask LuckyStats support.");
    if (!res.ok) return this._fail(MESSAGES[body.error] ?? `LuckyStats refused the login (${body.error ?? `HTTP ${res.status}`}). Try again.`);
    const granted = String(body.scope ?? "").split(" ");
    if (body.token_type !== "Bearer" || !KEY_PATTERN.test(String(body.access_token ?? ""))
        || !SCOPE.split(" ").every((s) => granted.includes(s))) {
      return this._fail("LuckyStats answered with a login this app can't use. Try again.");
    }
    const busy = this._busy();
    if (busy) return this._fail(busy);
    const written = this._settings.setAccount({ key: body.access_token, scope: body.scope, connectedAt: new Date().toISOString() });
    if (!written.ok) return this._fail(written.error);
    this._set({ state: "connected" });
    console.log("[luckystats] Logged in");
    this.checkStartgg();
  }

  /** One request to LuckyStats' integrations API with the login's key. */
  async _api(route, body) {
    let res, json;
    try {
      res = await this._fetch(`${API}/${route}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${this.key}`,
          "X-App-Id": CLIENT_ID,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      json = await res.json().catch(() => ({}));
    } catch (err) {
      return { ok: false, error: `Couldn't reach LuckyStats (${err.message})` };
    }
    if (res.ok) return { ok: true, body: json };
    const code = typeof json.error === "string" ? json.error : null;
    return { ok: false, code, error: MESSAGES[code] ?? `LuckyStats: ${code ?? "request failed"} (HTTP ${res.status})` };
  }

  _fail(message) {
    this._closeServer();
    this._set({ state: "failed", message });
    return { ok: false, error: message };
  }

  _set(login) {
    this._login = { state: login.state, message: login.message ?? null, url: login.url ?? null };
    this._onChange();
  }

  _stop() {
    this._gen++;
    this._abort?.abort();
    this._abort = null;
    this._closeServer();
  }

  _closeServer() {
    clearTimeout(this._timer);
    this._timer = null;
    this._server?.close();
    this._server?.closeAllConnections();
    this._server = null;
  }
}

function sameSecret(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { LuckyStatsAccount };
