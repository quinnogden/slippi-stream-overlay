/**
 * preflight.js — pre-event health check.
 *
 *   node scripts/preflight.js              full run (file checks + live probes)
 *   node scripts/preflight.js --offline    skip anything that touches the network
 *   node scripts/preflight.js --json       machine-readable output
 *
 * Automates the mechanical parts of docs/FRESH-INSTALL.md: the files a fresh
 * clone doesn't include (the token, the player DB), the ones that fail silently
 * on stream (the theme pack, the icons, the overlay pages), and the probes that
 * prove the chain is up (the app, start.gg, this week's events, OBS). Read-only
 * by design — it prints the command that fixes each thing rather than changing
 * anything, because "the tool quietly rewrote my config" is a worse failure
 * than a manual step.
 *
 * IMPORTANT: only Node built-ins may be required at the top level. One of the
 * things this script exists to diagnose is a missing node_modules/, so it has
 * to run before `npm install` does. Local modules are required inside the check
 * that uses them, and only the dependency-free ones before the dependency check
 * has passed (config.js, hotkey.js, char_map.js, api/setup.js,
 * clipper-settings.js, port-guard.js and set-stats/art-packs.js need only Node built-ins). tests/preflight.test.js runs this
 * script, so a broken lazy require fails a test rather than a pre-event check.
 */

const fs   = require("fs");
const path = require("path");
const http = require("http");

// This script lives in app/scripts/: the app is one level up, the
// repo root (overlays/ beside it) two.
const APP_DIR      = path.resolve(__dirname, "..");
const REPO_ROOT    = path.resolve(__dirname, "..", "..");
const OVERLAYS_DIR = path.join(REPO_ROOT, "overlays");

const argv     = process.argv.slice(2);
const OFFLINE  = argv.includes("--offline");
const AS_JSON  = argv.includes("--json");

// ── Result accumulation ───────────────────────────────────────────────────────

/** @type {{section: string, status: string, label: string, detail: string, fix?: string}[]} */
const results = [];
let section = "general";

const at   = (name) => { section = name; };
const add  = (status, label, detail = "", fix) => results.push({ section, status, label, detail, fix });
const pass = (label, detail) => add("PASS", label, detail);
const warn = (label, detail, fix) => add("WARN", label, detail, fix);
const fail = (label, detail, fix) => add("FAIL", label, detail, fix);
const skip = (label, detail) => add("SKIP", label, detail);
const info = (label, detail) => add("INFO", label, detail);

// ── Small helpers ─────────────────────────────────────────────────────────────

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

function countEntries(dir, filterExt) {
  try {
    const all = fs.readdirSync(dir);
    return filterExt ? all.filter((f) => f.toLowerCase().endsWith(filterExt)).length : all.length;
  } catch { return -1; }
}

/**
 * Readable text for a socket error. Node tries both ::1 and 127.0.0.1 for
 * "localhost", so a refused connection arrives as an AggregateError whose own
 * .message is an empty string — which reads as a blank failure reason.
 */
function errText(e) {
  if (!e) return "unknown error";
  if (e.message) return e.message;
  const inner = Array.isArray(e.errors) ? e.errors.map((x) => x?.message).filter(Boolean) : [];
  if (inner.length) return [...new Set(inner)].join("; ");
  return e.code ?? String(e);
}

/** GET with a hard timeout. Resolves { ok, status, body } — never rejects. */
function httpGet(url, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };

    let req;
    try {
      req = http.get(url, { timeout: timeoutMs }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => { if (body.length < 200000) body += c; });
        res.on("end", () => finish({ ok: true, status: res.statusCode, body }));
      });
    } catch (e) {
      return finish({ ok: false, error: errText(e) });
    }

    req.on("timeout", () => { req.destroy(); finish({ ok: false, error: `no response within ${timeoutMs}ms` }); });
    req.on("error", (e) => finish({ ok: false, error: errText(e) }));
  });
}

const parseJson = (body) => { try { return JSON.parse(body); } catch { return null; } };
const rel = (p) => path.relative(REPO_ROOT, p) || ".";

/** Old TSH installs beside the repo — gitignored, and not used by the app. */
function tshFolders() {
  try {
    return fs.readdirSync(REPO_ROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^TournamentStreamHelper/.test(d.name))
      .map((d) => path.join(REPO_ROOT, d.name));
  } catch { return []; }
}

// ── Checks: environment + dependencies ────────────────────────────────────────

/** When each long-term Node stops getting security fixes (nodejs.org/en/about/previous-releases). */
const NODE_ENDS = { 18: "2025-04-30", 20: "2026-04-30", 22: "2027-04-30", 24: "2028-04-30", 26: "2029-04-30" };
const NODE_SOON_MS = 120 * 86400000;

function checkNode() {
  at("environment");
  const major = Number(process.versions.node.split(".")[0]);
  const left = Date.parse(NODE_ENDS[major]) - Date.now(); // NaN: one that isn't listed
  if (major >= 18 && left < NODE_SOON_MS) warn("Node.js", `v${process.versions.node}: its security fixes ${left < 0 ? "ended" : "end"} on ${NODE_ENDS[major]}`, "Install the LTS version from https://nodejs.org, then start the app again: nothing else changes");
  else if (major >= 18) pass("Node.js", `v${process.versions.node}`);
  else fail("Node.js", `v${process.versions.node} — the app needs 18+`, "Install Node 18 or newer from https://nodejs.org");
}

/** @returns {boolean} whether every dependency resolves (uiohook-napi aside) */
function checkDeps() {
  at("dependencies");

  const pkg = parseJson(exists(path.join(APP_DIR, "package.json"))
    ? fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8") : "");
  if (!pkg) { fail("package.json", "missing or unparseable"); return false; }

  if (!exists(path.join(APP_DIR, "node_modules"))) {
    fail("node_modules", "not installed", "cd app && npm install   (start.bat does this on its first run)");
    return false;
  }

  const missing = [];
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    try { require.resolve(dep, { paths: [APP_DIR] }); }
    catch { missing.push(dep); }
  }

  if (missing.length === 0) {
    pass("Dependencies", `${Object.keys(pkg.dependencies).length} resolved`);
    return true;
  }
  if (missing.length === 1 && missing[0] === "uiohook-napi") {
    // Native module. Its absence costs the global hotkeys and nothing else, so
    // it must not read as a blocking failure the night before an event.
    warn("uiohook-napi", "not resolvable — the global hotkeys fall back to keys typed into the app's own window",
         "cd app && npm install uiohook-napi");
    return true;
  }
  fail("Dependencies", `not resolvable: ${missing.join(", ")}`, "cd app && npm install");
  return false;
}

// ── Checks: config ────────────────────────────────────────────────────────────

function checkConfig() {
  at("config");

  let config;
  try {
    config = require("../config");
  } catch (e) {
    fail("config.js", `failed to load: ${e.message}`);
    return null;
  }
  pass("config.js", "loaded");

  // config.local.js — optional, but it's where the token and per-machine paths go.
  if (exists(path.join(APP_DIR, "config.local.js"))) {
    pass("config.local.js", "present");
  } else {
    warn("config.local.js", "absent — no start.gg token (no Start/Report) and the committed SLP_FOLDER, which is another machine's",
         "cd app && copy config.local.example.js config.local.js");
  }

  // Never print the token itself; length is enough to tell "set" from "pasted wrong".
  const token = config.STARTGG_TOKEN ?? "";
  if (token) pass("start.gg token", `set (${token.length} chars)`);
  else warn("start.gg token", "not set — Start and Report stay off and the side panel has no stats; brackets still load (keyless)");

  const luckyKey = config.LUCKYSTATS_KEY ?? "";
  if (luckyKey) pass("luckystats key", `set (${luckyKey.length} chars)`);
  else info("luckystats key", "not set — the side panel shows no Lucky Rank, Elo or win projection (optional)");

  const uploadKey = config.LUCKYSTATS_UPLOAD_KEY ?? "";
  if (!uploadKey) info("luckystats upload key", "not set — stream sets' replays aren't uploaded to LuckyStats (optional)");
  else if (!uploadKey.startsWith("l7u_")) fail("luckystats upload key", "doesn't begin l7u_ — a player-data key (l7_) can't upload",
    "Create one under luckystats.gg Account → API → App uploads, and put it in config.local.js as LUCKYSTATS_UPLOAD_KEY");
  else pass("luckystats upload key", `set (${uploadKey.length} chars)`);

  if (config.REPLAY_ARCHIVE_FOLDER) {
    if (exists(config.REPLAY_ARCHIVE_FOLDER)) pass("REPLAY_ARCHIVE_FOLDER", config.REPLAY_ARCHIVE_FOLDER);
    else warn("REPLAY_ARCHIVE_FOLDER", `doesn't exist yet: ${config.REPLAY_ARCHIVE_FOLDER} (the app creates it on the first set)`);
  }

  if (!config.SLP_FOLDER) {
    fail("SLP_FOLDER", "not configured");
  } else if (!exists(config.SLP_FOLDER)) {
    fail("SLP_FOLDER", `does not exist: ${config.SLP_FOLDER}`,
         "Point SLP_FOLDER at this machine's Slippi spectate folder (override it in config.local.js)");
  } else {
    const slp = countEntries(config.SLP_FOLDER, ".slp");
    if (slp < 0) fail("SLP_FOLDER", `exists but is not readable: ${config.SLP_FOLDER}`);
    // Pre-existing files are snapshotted and ignored at startup, so any count is fine.
    else pass("SLP_FOLDER", `readable, ${slp} existing .slp file(s) (ignored at startup)`);
  }

  const port = Number(config.BRIDGE_PORT);
  if (Number.isInteger(port) && port > 0 && port < 65536) {
    info("Port", `${port} — the dock is http://localhost:${port}/dock and every OBS source is http://localhost:${port}/o/…`);
  } else {
    fail("BRIDGE_PORT", `${config.BRIDGE_PORT} is not a port number`);
  }

  checkHotkeys(config);
  return config;
}

/**
 * The global hotkeys change the live score from any window, so a chord that
 * silently didn't bind is found mid-set. The app logs the same errors at
 * startup; here they are found before the event.
 */
function checkHotkeys(config) {
  let keyTable;
  try {
    keyTable = require(require.resolve("uiohook-napi", { paths: [APP_DIR] })).UiohookKey;
  } catch {
    skip("Hotkeys", "uiohook-napi not loadable — the app falls back to keys typed into its own window");
    return;
  }
  let compiled;
  try {
    compiled = require("../lib/hotkey").compileHotkeys(config.HOTKEYS, keyTable);
  } catch (e) {
    fail("Hotkeys", `could not check: ${e.message}`);
    return;
  }
  const list = compiled.bindings.map((b) => `${b.chord} ${b.label.toLowerCase()}`).join(" · ");
  if (compiled.errors.length) {
    fail("Hotkeys", compiled.errors.join("; "), "Fix HOTKEYS in config.local.js — the rest still bind");
  } else {
    pass("Hotkeys", list || "none bound (every HOTKEYS entry is null)");
  }
}

// ── Checks: the player DB ─────────────────────────────────────────────────────

/**
 * The player DB is per machine and gitignored, so a fresh clone has none — and
 * the app runs without it, so nothing else says so: every regular just opens
 * on no main and loses their pronoun.
 */
function checkPlayers(config) {
  at("player DB");
  const file = config.PLAYERS_FILE ?? path.join(APP_DIR, "data", "local_players.json");
  const where = config.PLAYERS_FILE ? file : `${rel(file)} (the default; PLAYERS_FILE unset)`;

  // The copy an old TSH install holds, for the fix line.
  const tshCopy = tshFolders()
    .map((d) => path.join(d, "user_data", "local_players.json"))
    .find((p) => { try { return fs.statSync(p).size > 2; } catch { return false; } });
  const mkdir = exists(path.dirname(file)) ? "" : `mkdir "${path.dirname(file)}" & `;
  const copyFix = tshCopy
    ? `${mkdir}copy "${tshCopy}" "${file}"`
    : `Moving from TSH: copy its user_data/local_players.json to ${file}, or set PLAYERS_FILE in config.local.js. `
      + "Starting fresh: nothing to do (or seed regulars from app/data/local_players.example.json — see docs/FRESH-INSTALL.md)";

  if (!exists(file)) {
    warn("Player file", `${where} doesn't exist — the app starts with an empty DB and adds start.gg players as sets load`, copyFix);
    return;
  }

  const data = parseJson(fs.readFileSync(file, "utf8"));
  if (data == null) {
    fail("Player file", `${where} is not valid JSON — the app would start with an empty DB and overwrite it on the first save`,
         "Restore it from a backup or the old TSH install");
    return;
  }
  // A fresh TSH ships the file as {} — existence proves nothing.
  const count = Array.isArray(data) ? data.length : 0;
  if (count === 0) warn("Player file", `${where} is empty`, copyFix);
  else pass("Player file", `${where} — ${count} players`);

  if (/[\\/]TournamentStreamHelper[^\\/]*[\\/]/i.test(path.resolve(file))) {
    warn("Player file", "is inside a TSH install — TSH rewrites the whole file on save, so never run TSH while the app is up",
         "Copy it into app/data/ and unset PLAYERS_FILE");
  }
}

// ── Checks: what OBS loads ────────────────────────────────────────────────────

/** Every character Slippi can report has a stock icon in every costume. */
function checkIcons() {
  at("overlays");
  const dir = path.join(OVERLAYS_DIR, "assets", "icons");
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".png"));
  } catch {
    fail("Character icons", `${rel(dir)} is missing`, "git checkout -- overlays/assets/icons");
    return;
  }
  let CHAR_MAP;
  try {
    ({ CHAR_MAP } = require("../lib/char_map"));
  } catch (e) {
    fail("Character icons", `could not check: ${e.message}`);
    return;
  }
  const have = new Set(files);
  const gaps = Object.values(CHAR_MAP)
    .filter(({ codename }) => [0, 1, 2, 3].some((n) => !have.has(`chara_2_${codename}_${String(n).padStart(2, "0")}.png`)))
    .map((c) => c.codename);
  if (gaps.length) fail("Character icons", `missing for ${gaps.join(", ")}`, "git checkout -- overlays/assets/icons");
  else pass("Character icons", `${files.length} PNGs, every character covered`);
}

/** The pages every OBS browser source names, and the scripts they all load. */
function checkPages(depsOk) {
  if (!depsOk) { skip("Overlay pages", "dependencies missing"); return; }
  let resolveOverlayPath, OVERLAYS;
  try {
    ({ resolveOverlayPath } = require("../lib/server/overlays"));
    ({ OVERLAYS } = require("../lib/server/api/setup"));
  } catch (e) {
    fail("Overlay pages", `could not check: ${e.message}`);
    return;
  }
  const urls = [...OVERLAYS.map((o) => o.path), "/o/theme.css", "/o/shared/overlay.css", "/o/shared/overlay-client.js"];
  const missing = urls.filter((u) => !resolveOverlayPath(u, { overlaysDir: OVERLAYS_DIR }));
  if (missing.length) fail("Overlay pages", `nothing to serve for ${missing.join(", ")}`, "git checkout -- overlays");
  else pass("Overlay pages", `${OVERLAYS.length} pages + the shared runtime`);
}

/**
 * overlays/theme.css is a switch: one @import naming the active pack under
 * overlays/themes/. Every colour, the brand font and both logos live in that
 * folder, so a missing or misnamed pack means an unstyled broadcast — and
 * because CSS fails silently, nothing else would report it.
 */
function checkThemePack() {
  let pack;
  try {
    pack = require("../lib/server/api/setup").activeThemePack(OVERLAYS_DIR);
  } catch (e) {
    fail("Theme pack", `could not check: ${e.message}`);
    return;
  }
  if (!pack) {
    fail("Theme pack", "overlays/theme.css has no ./themes/<pack>/theme.css @import — the active pack can't be determined",
         "git checkout -- overlays/theme.css");
    return;
  }

  const packDir = path.join(OVERLAYS_DIR, "themes", pack);
  const missing = ["theme.css", "logo.png", "sponsor.png"].filter((f) => !exists(path.join(packDir, f)));
  if (missing.length) {
    fail("Theme pack", `themes/${pack} is missing: ${missing.join(", ")}`,
         "Restore it, or point overlays/theme.css at a pack that exists");
    return;
  }
  pass("Theme pack", `${pack} (switch it in overlays/theme.css)`);

  // --logo-url / --sponsor-url are written relative to the CONSUMING overlay
  // (Chrome resolves a url() in a custom property where the var() is used), and
  // every overlay stylesheet sits one level under overlays/. A pack copied
  // without renaming these shows up only as a missing logo on stream.
  const css = fs.readFileSync(path.join(packDir, "theme.css"), "utf8");
  const broken = [];
  for (const token of ["--logo-url", "--sponsor-url"]) {
    const hit = css.match(new RegExp(`${token}\\s*:\\s*url\\(\\s*["']?([^"')]+)["']?\\s*\\)`));
    if (!hit) { broken.push(`${token} not declared`); continue; }
    if (!exists(path.resolve(OVERLAYS_DIR, "scoreboard", hit[1]))) broken.push(`${token} → ${hit[1]} (no such file)`);
  }
  if (broken.length === 0) pass("Theme logos", "--logo-url and --sponsor-url both resolve");
  else fail("Theme logos", broken.join("; "),
            `Paths are relative to an overlay, so they read "../themes/${pack}/<file>.png"`);
}

/**
 * The stats popup's art: only the VS screen pack is in the repo; the rest is
 * downloaded from the dock. Missing art doesn't break the popup (it falls back
 * to what's there, or draws no portraits), so this warns — but it's a download
 * to do at home, not on venue Wi-Fi. Read straight off the disk: the module's
 * own reader would also tidy an interrupted swap, and preflight changes nothing.
 */
function checkArtPacks() {
  let KNOWN;
  try {
    ({ KNOWN } = require("../lib/set-stats/art-packs"));
  } catch (e) {
    fail("Stats popup art", `could not check: ${e.message}`);
    return;
  }
  const dir = path.join(OVERLAYS_DIR, "assets", "packs");
  const missing = KNOWN.filter((k) => !exists(path.join(dir, k.id, "config.json")));
  if (!missing.length) { pass("Stats popup art", `all ${KNOWN.length} packs installed`); return; }
  const names = missing.map((k) => k.name).join(", ");
  if (missing.some((k) => k.id === "full")) {
    warn("Stats popup art", `missing: ${names} — the VS screen pack is committed, so it's been deleted`,
         "git checkout -- overlays/assets/packs/full, then the dock's Art packs → Download all for the rest");
    return;
  }
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : null;
  if (tar && !exists(tar)) {
    warn("Stats popup art", `missing: ${names}, and ${tar} isn't there to unpack a download`,
         `Copy ${rel(dir)} over from a machine that has them`);
    return;
  }
  warn("Stats popup art", `missing: ${names} — the popup draws what's installed`,
       "The dock's Art packs → Download all (~250 MB from GitHub; do it on a good connection, not venue Wi-Fi)");
}

// ── Checks: clipper ───────────────────────────────────────────────────────────

function checkClipper(config) {
  at("combo clipper");

  let settings;
  try {
    const { ClipperSettings } = require("../lib/clipper-settings");
    settings = new ClipperSettings(config).get();
  } catch (e) {
    fail("clipper settings", `could not load: ${e.message}`);
    return null;
  }

  const file = path.join(APP_DIR, "clipper-settings.json");
  if (exists(file)) {
    if (parseJson(fs.readFileSync(file, "utf8"))) pass("clipper-settings.json", "present and valid");
    else warn("clipper-settings.json", "not valid JSON — the app falls back to committed defaults and logs it",
              "Delete it and re-save from the dock's What gets clipped");
  } else {
    info("clipper-settings.json", "absent (normal first run) — using the defaults; the dock writes it on first save (every key: clipper-settings.example.json)");
  }

  info("OBS health", settings.obsMonitor
    ? `watched — game audio: ${settings.obsGameAudio || "guessed by name"}${settings.obsExpectRecording ? "; a stream without a recording is flagged" : ""}`
    : "not watched (the dock's OBS health → Watch): no lights for the stream, the audio or the overlays");

  if (!settings.enabled) {
    info("Clipper", "disabled — no combo detection");
  } else {
    pass("Clipper", "enabled");
    info("Thresholds", `${settings.clipRule === "limits"
      ? `old limits: ${settings.minMoves} hits, ${settings.minDamage}%${settings.requireKill ? ", a kill" : ""}`
      : `combos from ${settings.clipGrade} up`}, cooldown ${settings.cooldownSec}s, delay ${settings.saveDelayMs}ms`);
    // Report set/not-set only. The password is a secret even in a local report.
    info("OBS target", `${settings.obsUrl} (password ${settings.obsPassword ? "set" : "not set"})`);
  }
  if (settings.breakScene) info("Break scene", `${settings.breakScene} plays the clips (Hundred Acres)`);
  else info("Break scene", "not set (Clip playback settings) — Hundred Acres' break plays no clips; Bair's ZAINITH doesn't need it");

  return settings;
}

/** The app's own link to the Wiis (the dock's Wiis, data/consoles.json): off, or which Wiis and where their games go. */
function checkWiiLink(config) {
  at("wii link");
  const file = path.join(APP_DIR, "data", "consoles.json");
  if (!exists(file)) {
    info("Wiis", "off (the dock's Wiis): the Slippi Launcher's console mirror feeds the scoreboard");
    return;
  }
  const saved = parseJson(fs.readFileSync(file, "utf8"));
  if (!saved) {
    warn("consoles.json", "not valid JSON: the app starts with the link off and no Wiis", "Delete app/data/consoles.json and add them again in the dock's Wiis");
    return;
  }
  const wiis = Object.values(saved.wiis || {});
  if (!saved.enabled) {
    info("Wiis", `off (the dock's Wiis)${wiis.length ? `; ${wiis.length} remembered for when it's on` : ""}`);
    return;
  }
  const folder = config.WII_FOLDER || path.join(require("os").homedir(), "Slippi Wii");
  const nickOf = (dir) => path.basename(path.resolve(dir)).toLowerCase();
  const nicks = wiis.filter((w) => w.autoConnect !== false).map((w) => String(w.nick || w.folder || "").toLowerCase());
  const setups = [["Main", config.SLP_FOLDER], ...sideSetups().was.sides.map((s) => [s.name, s.folder])].filter(([, dir]) => dir);
  pass("Wiis", `on: ${wiis.length ? wiis.map((w) => w.nick || w.ip).join(", ") : "none added yet"}. The app connects to them, not the Slippi Launcher`);
  for (const [name, dir] of setups) {
    if (!nicks.includes(nickOf(dir))) {
      warn(name, `none of these Wiis is called ${nickOf(dir)}, so nothing writes its games`, `Settings → Wii: turn its Use on${name === "Main" ? ". The first one on is Main" : ""}`);
    }
  }
  if (/onedrive/i.test(folder)) {
    warn("Wii folder", `${folder} is under OneDrive: a live replay synced mid-game can stall the scoreboard`,
      "Set WII_FOLDER in app/config.local.js to a folder outside OneDrive");
  }
}

/** The Wiis beside Main (data/setups.json), as saved: { was, bair }. */
function sideSetups() {
  const { Setups } = require("../lib/setups/setups");
  const { createSeries } = require("../lib/series");
  const file = path.join(APP_DIR, "data", "setups.json");
  return {
    was: new Setups({ file, log: () => {} }).read(),
    broken: exists(file) && !parseJson(fs.readFileSync(file, "utf8")),
    bair: createSeries({ file: path.join(APP_DIR, "data", "series.json") }).isBair(),
  };
}
const addRows = (rows) => { for (const r of rows) add(r.status, r.label, r.detail, r.fix); };

/** Each Wii's folder and nickname (side-setup-check.js). */
function checkSideSetups(config) {
  at("side setups");
  try {
    const { was, broken, bair } = sideSetups();
    if (broken) return warn("setups.json", "not valid JSON: the app starts with Main alone", "Delete app/data/setups.json and turn the Wiis on again in Settings, Wii");
    addRows(require("./side-setup-check").checkWiis({ was, mainFolder: config.SLP_FOLDER, exists, bair }));
    addRows(require("./side-setup-check").checkPlayer({ was, player: config.WII_PLAYER, missing: require("../lib/console/players").missing }));
  } catch (e) {
    fail("Wiis", `could not check: ${errText(e)}`);
  }
}

/**
 * Whether Windows lets node.exe hear the Wiis. Nintendont's SLIP_READY is an
 * inbound broadcast (UDP 20582), and the first-run firewall prompt allows only
 * Private networks: a venue's network usually comes up Public, and then no
 * Wii is ever heard. Read-only; the fix is the operator's.
 */
function probeFirewall() {
  at("wii link");
  if (process.platform !== "win32") return skip("Firewall", "not Windows");
  const ps = "$n=(Get-Command node).Source;"
    + "@(Get-NetFirewallApplicationFilter -Program $n -ErrorAction SilentlyContinue | Get-NetFirewallRule |"
    + " Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' } |"
    + " ForEach-Object { @{ action = $_.Action.ToString(); profile = $_.Profile.ToString() } }) | ConvertTo-Json -Compress";
  let rules;
  try {
    const out = require("child_process").execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
      { encoding: "utf8", timeout: 20000, windowsHide: true }).trim();
    rules = out ? [].concat(JSON.parse(out)) : [];
  } catch (e) {
    return skip("Firewall", `couldn't read the rules (${errText(e)})`);
  }
  const fix = "Windows Security → Firewall & network protection → Allow an app through firewall → Node.js: tick Private and Public";
  if (rules.some((r) => r.action === "Block")) return warn("Firewall", "a rule blocks node.exe inbound: the app won't hear a Wii announce itself", fix);
  const allowed = rules.filter((r) => r.action === "Allow").map((r) => r.profile).join(",");
  if (!allowed) return warn("Firewall", "no rule lets node.exe in: Windows asks on the app's first run, and until then no Wii is heard", fix);
  if (!/Any|Public/.test(allowed)) return warn("Firewall", "node.exe is allowed on Private networks only: a venue network is usually Public, and no Wii would be heard there", fix);
  pass("Firewall", "node.exe may hear the Wiis on Private and Public networks");
}

/** An old TSH install left beside the repo; say so, so nobody starts it by habit. */
function checkLeftovers() {
  const old = tshFolders();
  if (!old.length) return;
  at("leftovers");
  info("Old TSH install", `${old.map(rel).join(", ")} — the app doesn't use it (the rollback is the tsh-final git tag), `
    + "so it can be deleted; never run it against the app's player file");
}

// ── Live probes ───────────────────────────────────────────────────────────────

async function probeApp(config) {
  at("app (live)");
  const base = `http://localhost:${config.BRIDGE_PORT}`;

  const id = await httpGet(`${base}/api/identity`);
  if (!id.ok) {
    warn("App", `not running on ${base} — ${id.error}`, "Start it with start.bat (or node index.js in app/)");
    return;
  }
  const idJson = parseJson(id.body);
  if (idJson?.app !== require("../lib/port-guard").APP_ID) {
    fail("App", `something else is serving port ${config.BRIDGE_PORT} — it did not identify as this app`,
         "Free the port, or move the app with BRIDGE_PORT in config.local.js (and every OBS source with it)");
    return;
  }
  pass("App", `running (pid ${idJson.pid})`);

  const st = await httpGet(`${base}/api/status`);
  const s = st.ok ? parseJson(st.body) : null;
  if (!s) { warn("/api/status", st.ok ? "unparseable response" : st.error); return; }

  const ev = s.startgg ?? {};
  const name = [s.tournament?.name, s.tournament?.eventName].filter(Boolean).join(" — ");
  if (ev.ok) pass("Event", name || "loaded");
  else if (ev.error) fail("Event", ev.error, "Press Singles or Doubles in the dock's Tonight's event once start.gg is reachable");
  else warn("Event", "none loaded yet", "Press Singles or Doubles in the dock's Tonight's event");

  s.slippi ? pass("Slippi folder", "watched")
           : fail("Slippi folder", `not readable: ${s.slippiDetail?.detail ?? ""}`);
  info("start.gg reporting", s.startggEnabled ? "enabled" : "disabled (no token)");

  const setup = parseJson((await httpGet(`${base}/api/setup`)).body ?? "");
  const hk = setup?.hotkeys;
  if (hk?.mode === "global") pass("Hotkeys", `global — ${hk.bindings.map((b) => b.chord).join(", ") || "none bound"}`);
  else if (hk?.mode) warn("Hotkeys", `${hk.mode} — uiohook-napi didn't load in the running app, so they only work in its window`);

  const obs = s.clipper?.obs;
  if (obs?.enabled) {
    obs.connected ? pass("Clipper → OBS", `connected to ${obs.url}`)
                  : warn("Clipper → OBS", obs.lastError || "not connected");
  }
}

/**
 * The token is checked against start.gg itself (a pasted token can be expired
 * or truncated), and the short link is followed to this week's tournament and
 * its two events — exactly what the Singles / Doubles buttons will do, so a
 * short link the TO forgot to re-point shows up here instead of on stream.
 */
async function probeStartgg(config, depsOk) {
  at("start.gg (live)");

  const token = config.STARTGG_TOKEN ?? "";
  if (!token) {
    skip("Token", "not set");
  } else {
    try {
      const res = await fetch("https://api.start.gg/gql/alpha", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: "{ currentUser { id slug } }" }),
        signal: AbortSignal.timeout(10000),
      });
      const body = parseJson(await res.text());
      const user = body?.data?.currentUser;
      if (res.ok && user) pass("Token", `accepted (${user.slug ?? `user ${user.id}`})`);
      else if (res.status === 401 || res.status === 403) fail("Token", `rejected (HTTP ${res.status}) — expired or pasted wrong`,
        "Make a new one at https://start.gg/admin/profile/developer and put it in config.local.js");
      else warn("Token", `unexpected answer (HTTP ${res.status}): ${body?.message ?? body?.errors?.[0]?.message ?? "no user"}`);
    } catch (e) {
      warn("Token", `couldn't reach start.gg — ${errText(e)}`);
    }
  }

  if (!depsOk) { skip("Short link", "dependencies missing"); return; }
  let StartggClient, normalizeBrackets, pickEvent;
  try {
    StartggClient = require("../lib/startgg-client");
    ({ normalizeBrackets, pickEvent } = require("../lib/event/event-target"));
  } catch (e) {
    fail("Short link", `could not check: ${e.message}`);
    return;
  }
  const brackets = normalizeBrackets(config);
  const client = new StartggClient(config);
  const link = await client.resolveShortLink(brackets.shortLink);
  if (!link.ok) { fail("Short link", link.error); return; }

  const events = await client.listEvents(link.slug);
  if (!events.ok) { warn("Short link", `start.gg/${brackets.shortLink} → ${link.slug}, but its events couldn't be read: ${events.error}`); return; }
  pass("Short link", `start.gg/${brackets.shortLink} → ${events.name || link.slug}`);
  for (const [kind, spec] of Object.entries(brackets.events)) {
    const pick = pickEvent(events.events, spec, kind);
    if (pick.ok) pass(`${kind[0].toUpperCase()}${kind.slice(1)} button`, pick.event.name);
    else warn(`${kind[0].toUpperCase()}${kind.slice(1)} button`, pick.error);
  }
}

/** The luckystats.gg key, checked against luckystats itself. */
async function probeLuckystats(config) {
  at("luckystats.gg (live)");
  const key = config.LUCKYSTATS_KEY ?? "";
  if (!key) { skip("API key", "not set"); return; }
  try {
    const res = await fetch("https://luckystats.gg/api/stream/players?ids=1", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) pass("API key", "accepted");
    else if (res.status === 401 || res.status === 403) fail("API key", `rejected (HTTP ${res.status})`,
      "Create a key in your luckystats.gg account settings and put it in config.local.js as LUCKYSTATS_KEY");
    else warn("API key", `unexpected answer (HTTP ${res.status})`);
  } catch (e) {
    warn("API key", `couldn't reach luckystats.gg — ${errText(e)}`);
  }
}

/** The LuckyStats upload key, checked against LuckyStats' App uploads API. */
async function probeLuckystatsUploads(config) {
  const key = config.LUCKYSTATS_UPLOAD_KEY ?? "";
  if (!key) { skip("Upload key", "not set"); return; }
  try {
    const { BASE_URL, APP_ID } = require("../lib/replays/uploader");
    const res = await fetch(`${BASE_URL}/connection`, {
      headers: { Authorization: `Bearer ${key}`, "X-App-Id": APP_ID },
      signal: AbortSignal.timeout(10000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) pass("Upload key", `accepted (${(body.scopes ?? []).join(", ") || "no scopes listed"})`);
    else if (res.status === 401 || res.status === 403) fail("Upload key", `rejected (HTTP ${res.status})`,
      "Create a key under luckystats.gg Account → API → App uploads and put it in config.local.js as LUCKYSTATS_UPLOAD_KEY");
    else warn("Upload key", `unexpected answer (HTTP ${res.status})`);
  } catch (e) {
    warn("Upload key", `couldn't check it — ${errText(e)}`);
  }
}

const PROBE_MS = 30000;   // a live check with no answer by then is a FAIL, not a wait

/**
 * Direct OBS probe — independent of whether the app is up: the clip feed
 * (Source Record's filter on "Clip Feed", lib/clips/feed.js) and its buffer's
 * *length*, the setting that quietly truncates clips (conversions run 6-9s and
 * the clipper waits saveDelayMs on top).
 */
async function probeObs(settings, config) {
  at("OBS (live)");
  if (!settings) { skip("OBS", "clipper settings unavailable"); return; }

  let OBSWebSocket;
  try {
    ({ OBSWebSocket } = require(require.resolve("obs-websocket-js", { paths: [APP_DIR] })));
  } catch {
    skip("OBS", "obs-websocket-js not installed");
    return;
  }

  // With Watch OBS and the clipper both off, nothing in the app touches OBS —
  // an unreachable OBS is then just information, not a warning about a broken
  // setup. Still probed, so the chain can be proven before either is switched on.
  const used = settings.enabled || settings.obsMonitor;
  const unreachable = used ? warn : info;

  const obs = new OBSWebSocket();
  try {
    await obs.connect(settings.obsUrl || "ws://127.0.0.1:4455", settings.obsPassword || undefined);
    pass("OBS WebSocket", `connected to ${settings.obsUrl}`);
  } catch (e) {
    const msg = errText(e);
    unreachable("OBS WebSocket", /authentication/i.test(msg)
      ? "password rejected (OBS → Tools → WebSocket Server Settings → Show Connect Info)"
      : `cannot reach ${settings.obsUrl} — ${msg}${used ? "" : " (Watch OBS and the clipper are off, so nothing depends on this)"}`);
    return;
  }

  try {
    const { NAMES, SOURCE_RECORD, MIN_SECONDS, SECONDS } = require(path.join(APP_DIR, "lib", "clips", "feed.js"));
    const { sourceFilterKinds } = await obs.call("GetSourceFilterKindList");
    if (!sourceFilterKinds.includes(SOURCE_RECORD.kind)) {
      warn("Source Record", "not installed — no clips can be saved", "Install Exeldro's Source Record (0.5 or newer), restart OBS, run app/scripts/clip-feed-obs.js");
    } else {
      pass("Source Record", "installed");
      let f = null;
      try { f = await obs.call("GetSourceFilter", { sourceName: NAMES.feed, filterName: NAMES.filter }); } catch { /* none */ }
      if (!f) {
        warn("Clip feed", `no "${NAMES.filter}" on "${NAMES.feed}"`, "node app/scripts/clip-feed-obs.js");
      } else {
        const st = f.filterSettings || {};
        // Settings come back only where they differ from the plugin's defaults (5s, buffer off).
        const secs = Number(st.replay_duration ?? 5);
        if (!f.filterEnabled) warn("Clip feed", "the filter is turned off", "Turn it on in OBS, or leave 'Start the feed's buffer' on in the dock's Clip playback settings");
        else if (st.replay_buffer !== true) warn("Clip feed", "its replay buffer is off", "Tick Replay buffer in the filter, or leave 'Start the feed's buffer' on");
        else pass("Clip feed", `recording${st.path ? ` into ${st.path}` : ""}`);
        if (secs >= MIN_SECONDS) pass("Buffer length", `${secs}s`);
        else warn("Buffer length", `${secs}s — too short; combos run 6-9s and the clipper waits ~${settings.saveDelayMs}ms after detection`, `The filter's replay duration: at least ${MIN_SECONDS}s (clip-feed-obs.js sets ${SECONDS})`);
        if (st.different_audio !== true) warn("Clip sound", "the whole scene's sound, cameras' mics included", "node app/scripts/clip-feed-obs.js (the game's sound only)");
        else info("Clip sound", st.audio_source || "(no input picked)");
      }
    }
    // OBS's own buffer isn't used any more: running, it only costs memory and an encoder.
    try {
      const { outputActive } = await obs.call("GetReplayBufferStatus");
      if (outputActive) warn("OBS replay buffer", "running, and nothing uses it", "Stop it, and untick it in Settings → Output (the clip feed replaces it)");
    } catch { /* turned off in OBS's settings: what's wanted */ }
    const { scenes, currentProgramSceneName } = await obs.call("GetSceneList");
    const sceneNames = scenes.map((x) => x.sceneName);
    if (settings.breakScene && !sceneNames.includes(settings.breakScene)) {
      warn("Break scene", `OBS has no scene "${settings.breakScene}"`, "The dock's Clip playback settings → Break scene");
    }
    const { was, bair } = sideSetups();
    if (!bair) {
      const { currentSceneCollectionName: collection } = await obs.call("GetSceneCollectionList");
      const { readSaved } = require(path.join(__dirname, "obs-saved.js"));
      addRows(await require("./side-setup-check").checkWiisInObs({
        was, collection, feed: NAMES.feed, names: readSaved(path.join(APP_DIR, "data", "side-setup-obs.json"), collection), call: (request, data) => obs.call(request, data), player: Boolean(config.WII_PLAYER),
      }));
    }
    await probeBair(obs, sceneNames, currentProgramSceneName, Boolean(config.WII_PLAYER) && was.main?.player === true);
  } finally {
    await obs.disconnect().catch(() => {});
  }
}

/**
 * The series against what's in OBS: with Bair on, every channel's scene and
 * camera, the Move transition, each scene's overlay page switched on, and the
 * inputs the OBS scripts were given still there under those names. `ownPlayer`:
 * our own player draws Main, so Bair needs its sources too.
 */
async function probeBair(obs, sceneNames, onAir, ownPlayer = false) {
  const { createSeries } = require(path.join(APP_DIR, "lib", "series.js"));
  const { CHANNELS, MOVE } = require(path.join(APP_DIR, "lib", "bair", "scenes.js"));
  const { readSaved } = require(path.join(__dirname, "obs-saved.js"));
  const bair = createSeries({ file: path.join(APP_DIR, "data", "series.json") }).isBair();
  const has = sceneNames.some((s) => s.startsWith("Bair"));

  const { inputs } = await obs.call("GetInputList");
  const { currentSceneCollectionName: collection } = await obs.call("GetSceneCollectionList");
  const known = new Set(inputs.map((i) => i.inputName));
  for (const [file, script] of [["clip-feed-obs.json", "clip-feed-obs.js"], ...(bair ? [["bair-obs.json", "bair-obs.js"]] : [])]) {
    const saved = readSaved(path.join(APP_DIR, "data", file), collection);
    const names = Object.entries(saved).filter(([k, v]) => (k.startsWith("game") || k.startsWith("cam")) && typeof v === "string" && v).map(([, v]) => v);
    const gone = [...new Set(names)].filter((n) => !known.has(n));
    if (gone.length) warn("OBS inputs", `${script} was given ${gone.map((n) => `"${n}"`).join(", ")}, not in this scene collection`, `Rename it back in OBS, or run app/scripts/${script} again`);
    else if (names.length) pass("OBS inputs", `${script}'s game and cameras are all there`);
  }

  if (!bair) {
    if (onAir?.startsWith("Bair")) warn("Series", `Hundred Acres, but "${onAir}" is on air`, "The dock's Series and theme → Bair Necessities");
    else info("Series", `Hundred Acres${has ? " (this collection has Bair's scenes too: Series and theme for a Bair night)" : ""}`);
    return;
  }
  if (!has) {
    fail("Series", `Bair Necessities, but the scene collection "${collection}" has no Bair scenes`, "OBS → Scene Collection → Bair's, or the dock's Series and theme for a Hundred Acres night");
    return;
  }
  info("Series", "Bair Necessities");
  const missing = [...new Set(CHANNELS.flatMap((c) => [c.scene, c.camera]))].filter((s) => !sceneNames.includes(s));
  if (missing.length) warn("Bair scenes", `missing ${missing.map((s) => `"${s}"`).join(", ")}`, "node app/scripts/bair-obs.js");
  else pass("Bair scenes", "every channel and its camera");
  const { transitions } = await obs.call("GetSceneTransitionList");
  if (transitions.some((t) => t.transitionName === MOVE)) pass("Bair Move", "there");
  else warn("Bair Move", "OBS has no such transition: channels change by a fade", `Scene Transitions → + → Move, named "${MOVE}"`);
  const off = [];
  for (const { scene } of CHANNELS) {
    if (!sceneNames.includes(scene)) continue;
    const { sceneItems } = await obs.call("GetSceneItemList", { sceneName: scene });
    off.push(...sceneItems.filter((i) => /^Bair · .+ page$/.test(i.sourceName) && !i.sceneItemEnabled).map((i) => i.sourceName));
  }
  if (ownPlayer && !readSaved(path.join(APP_DIR, "data", "bair-obs.json"), collection).gamePlayer) {
    warn("Bair's game", "our own player draws Main, but Bair's scenes have no source for it: they'd show the Slippi mirror, which needs the Slippi Launcher", "node app/scripts/bair-obs.js");
  }
  if (off.length) warn("Bair pages", `switched off in their scene: ${off.join(", ")}`, "Click the eye beside it in OBS's source list");
}

// ── Reporting ─────────────────────────────────────────────────────────────────

const ICON = { PASS: "PASS", WARN: "WARN", FAIL: "FAIL", SKIP: "SKIP", INFO: "info" };

function report() {
  const counts = results.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});

  if (AS_JSON) {
    console.log(JSON.stringify({ counts, results }, null, 2));
    return counts;
  }

  let current = null;
  for (const r of results) {
    if (r.section !== current) {
      current = r.section;
      console.log(`\n── ${current} ${"─".repeat(Math.max(0, 58 - current.length))}`);
    }
    console.log(`  ${ICON[r.status]}  ${r.label}${r.detail ? `: ${r.detail}` : ""}`);
    if (r.fix) console.log(`        → ${r.fix}`);
  }

  const line = ["FAIL", "WARN", "PASS", "SKIP"].map((k) => `${counts[k] ?? 0} ${k.toLowerCase()}`).join(", ");
  console.log(`\n${"═".repeat(62)}\n  ${line}`);

  if (counts.FAIL) console.log("  Not ready — fix the FAIL items above.");
  else if (counts.WARN) console.log("  Usable, with caveats. Review the WARN items.");
  else console.log("  All clear.");
  console.log("  Full checklist: docs/FRESH-INSTALL.md");

  return counts;
}

// ── Main ──────────────────────────────────────────────────────────────────────

(async () => {
  if (!AS_JSON) console.log("preflight" + (OFFLINE ? " (offline)" : ""));

  checkNode();
  const depsOk = checkDeps();
  const config = checkConfig();
  if (config) checkPlayers(config);
  checkIcons();
  checkPages(depsOk);
  checkThemePack();
  checkArtPacks();
  const clipper = config ? checkClipper(config) : null;
  if (config) checkWiiLink(config);
  if (config) checkSideSetups(config);
  checkLeftovers();

  if (OFFLINE) {
    at("live probes");
    skip("Live probes", "--offline");
  } else if (config) {
    // One that throws or never answers (a frozen OBS) mustn't take the report down with it.
    const probe = async (label, run) => {
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${PROBE_MS / 1000}s`)), PROBE_MS); });
      try { await Promise.race([run(), late]); }
      catch (e) { fail(label, `the check itself stopped: ${errText(e)}`, "Run preflight again; if it stops at the same place, restart what it was asking"); }
      finally { clearTimeout(timer); }
    };
    await probe("App", () => probeApp(config));
    await probe("start.gg", () => probeStartgg(config, depsOk));
    await probe("LuckyStats", () => probeLuckystats(config));
    await probe("LuckyStats uploads", () => probeLuckystatsUploads(config));
    await probe("OBS", () => probeObs(clipper, config));
    probeFirewall();
  }

  const counts = report();
  process.exit(counts.FAIL ? 1 : 0);
})();
