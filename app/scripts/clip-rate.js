/**
 * clip-rate.js — rate the combo score's clips good or bad, one at a time, each
 * playing in Slippi's playback Dolphin as it comes up.
 *
 *   node app/scripts/clip-rate.js <folder>          the newest 100 singles games in it
 *     --limit N          how many games (default 100)
 *     --since 2026-10-01 games played on or after this date
 *     --out file.csv     where the ratings go (default app/data/clip-labels.csv)
 *
 * Opens a page in the browser: G good, B bad, S skip, R play again, U undo.
 * The score stays hidden until a clip is rated, so the ratings test it rather
 * than echo it. Clips near the bar come first (that's where a rating says the
 * most), mixed with some from either end. Every rating is saved at once, and a
 * second run picks up where the last stopped. Then:
 *
 *   node app/scripts/clip-score.js <folder> --limit 100 --labels app/data/clip-labels.csv
 *
 * Dolphin is the Slippi Launcher's playback build with the Launcher's ISO
 * (both read from %APPDATA%\Slippi Launcher). It stays open between clips: each
 * clip rewrites the file Dolphin watches.
 */

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { spawn } = require("child_process");

const { scanFolder, labelReport, writeCsv, readLabels, die, charName, clock } = require("./clip-score");
const { DEFAULT_BAR } = require("../lib/combo-score");

const APP = path.resolve(__dirname, "..");
const FPS = 60;
const LEAD_IN = 2 * FPS;
const LEAD_OUT = 1 * FPS;
const WINDOW = 20 * FPS; // what the score judges; older moves aren't in the clip either
const NEAR_BAR = [DEFAULT_BAR - 3, DEFAULT_BAR + 3];

function parseArgs(argv) {
  const opts = { folder: null, limit: 100, since: null, all: false, out: path.join(APP, "data", "clip-labels.csv") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) die(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--limit") opts.limit = Number(next());
    else if (a === "--since") opts.since = new Date(next());
    else if (a === "--out") opts.out = path.resolve(next());
    else if (a.startsWith("--")) die(`unknown option ${a}`);
    else opts.folder = a;
  }
  if (!opts.folder) die("usage: node app/scripts/clip-rate.js <folder> [--limit N] [--since date] [--out file.csv]");
  if (!fs.existsSync(opts.folder)) die(`no such folder: ${opts.folder}`);
  if (!Number.isFinite(opts.limit) || opts.limit < 1) die("--limit needs a number");
  if (opts.since && Number.isNaN(opts.since.getTime())) die("--since needs a date like 2026-10-01");
  return opts;
}

// ── order ───────────────────────────────────────────────────────────────────

/** A fixed shuffle (seeded by the id), so a second run asks in the same order. */
function shuffled(rows) {
  const key = (r) => crypto.createHash("md5").update(r.id).digest("hex");
  return [...rows].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** Three near the bar, then one from either end, until both run out. */
function ratingOrder(all) {
  // A kill the score turned down (`why`: not a combo, too few hits) can never
  // clip at any bar, so there's nothing to learn from rating it.
  const rows = all.filter((r) => !r.why);
  const near = shuffled(rows.filter((r) => r.score >= NEAR_BAR[0] && r.score <= NEAR_BAR[1]));
  const rest = shuffled(rows.filter((r) => r.score < NEAR_BAR[0] || r.score > NEAR_BAR[1]));
  const out = [];
  while (near.length || rest.length) {
    out.push(...near.splice(0, 3));
    out.push(...rest.splice(0, 1));
  }
  return out;
}

// ── Dolphin ─────────────────────────────────────────────────────────────────

function launcherPaths() {
  const base = path.join(process.env.APPDATA ?? "", "Slippi Launcher");
  const exe = path.join(base, "playback", "Slippi Dolphin.exe");
  if (!fs.existsSync(exe)) return { error: `Slippi's playback Dolphin isn't at ${exe}. Install the Slippi Launcher and open a replay in it once.` };
  let iso = null;
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(base, "Settings"), "utf8"));
    iso = (saved.settings ?? saved).isoPath ?? null;
  } catch (e) {
    return { error: `Couldn't read the Slippi Launcher's settings (${e.message}).` };
  }
  if (!iso || !fs.existsSync(iso)) return { error: `The Slippi Launcher's Melee ISO (${iso ?? "not set"}) isn't there. Set it in the Launcher's settings.` };
  return { exe, iso };
}

class Player {
  constructor() {
    this.comm = path.join(os.tmpdir(), "clip-rate-playback.json");
    this.child = null;
    this.error = null;
  }

  /** Play one clip: rewrite the file Dolphin watches, starting Dolphin if it isn't running. */
  play(row) {
    const from = Math.max(row.start, row.end - WINDOW) - LEAD_IN;
    fs.writeFileSync(this.comm, JSON.stringify({
      mode: "normal",
      replay: row.file,
      startFrame: Math.max(-123, from),
      endFrame: row.end + LEAD_OUT,
      isRealTimeMode: false,
      commandId: crypto.randomUUID(),
    }));
    if (this.child) return;
    const paths = launcherPaths();
    if (paths.error) {
      this.error = paths.error;
      return;
    }
    this.error = null;
    this.child = spawn(paths.exe, ["-i", this.comm, "-b", "-e", paths.iso], { stdio: "ignore", windowsHide: false });
    this.child.on("error", (e) => {
      this.error = `Dolphin wouldn't start: ${e.message}`;
      this.child = null;
    });
    this.child.on("exit", () => {
      this.child = null;
    });
  }
}

// ── the session ─────────────────────────────────────────────────────────────

class Session {
  constructor(rows, out, player) {
    this.rows = rows;
    this.order = ratingOrder(rows);
    this.out = out;
    this.player = player;
    this.labels = fs.existsSync(out) ? readLabels(out) : new Map();
    this.skipped = new Set();
    this.history = [];   // ids rated this run, for undo
    this.front = null;   // an undone clip, asked again before the queue
    this.last = null;    // the clip just rated, with its score revealed
    this.saveError = null;
    this.current = this._next();
  }

  _next() {
    if (this.front) {
      const row = this.rows.find((r) => r.id === this.front);
      this.front = null;
      return row;
    }
    return this.order.find((r) => !this.labels.has(r.id) && !this.skipped.has(r.id)) ?? null;
  }

  _save() {
    try {
      writeCsv(this.out, [...this.rows].sort((a, b) => b.score - a.score), this.labels);
      this.saveError = null;
    } catch (e) {
      this.saveError = `Couldn't save to ${this.out} (${e.message}). Close it if it's open in Excel; the rating is kept until the next save.`;
    }
  }

  _advance() {
    this.current = this._next();
    if (this.current) this.player.play(this.current);
  }

  act(action) {
    const row = this.current;
    if ((action === "good" || action === "bad") && row) {
      this.labels.set(row.id, action);
      this.history.push(row.id);
      this.last = { row, label: action };
      this._save();
      this._advance();
    } else if (action === "skip" && row) {
      this.skipped.add(row.id);
      this.last = null;
      this._advance();
    } else if (action === "replay" && row) {
      this.player.play(row);
    } else if (action === "undo" && this.history.length) {
      const id = this.history.pop();
      this.labels.delete(id);
      this._save();
      this.front = id;
      this.last = null;
      this._advance();
    } else if (action === "start" && row) {
      this.player.play(row);
    }
    return this.view();
  }

  view() {
    const describe = (r) => r && {
      id: r.id,
      attacker: charName(r.attacker),
      victim: charName(r.victim),
      killPercent: r.killPercent,
      damage: r.damage,
      start: clock(Math.max(r.start, r.end - WINDOW)),
      end: clock(r.end),
      moves: r.moves,
      file: path.basename(r.file),
    };
    const left = this.order.filter((r) => !this.labels.has(r.id) && !this.skipped.has(r.id)).length;
    const rated = this.rows.filter((r) => this.labels.has(r.id)).length;
    return {
      clip: describe(this.current),
      last: this.last && {
        ...describe(this.last.row),
        label: this.last.label,
        score: this.last.row.score,
        grade: this.last.row.grade,
        clipped: this.last.row.clipped,
      },
      rated,
      left,
      canUndo: this.history.length > 0,
      report: labelReport(this.rows, this.labels),
      out: this.out,
      error: this.player.error ?? this.saveError,
    };
  }
}

// ── the page ────────────────────────────────────────────────────────────────

const PAGE = path.join(__dirname, "clip-rate.html");
const FONTS = path.join(APP, "public", "dock", "fonts");

function serve(session) {
  const server = http.createServer((req, res) => {
    const send = (code, type, body) => {
      res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/") return send(200, "text/html; charset=utf-8", fs.readFileSync(PAGE));
    if (req.method === "GET" && url.pathname.startsWith("/fonts/")) {
      const file = path.join(FONTS, path.basename(url.pathname));
      if (!file.endsWith(".woff2") || !fs.existsSync(file)) return send(404, "text/plain", "no such font");
      return send(200, "font/woff2", fs.readFileSync(file));
    }
    if (req.method === "POST" && url.pathname === "/api/act") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        let action;
        try {
          action = JSON.parse(body).action;
        } catch (e) {
          return send(400, "text/plain", "body must be JSON");
        }
        send(200, "application/json", JSON.stringify(session.act(action)));
      });
      return;
    }
    send(404, "text/plain", "not found");
  });
  server.listen(0, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    console.log(`Rating at ${url}  (Ctrl+C here when you're done; every rating is already saved)`);
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { rows, games } = scanFolder(opts);
  const session = new Session(rows, opts.out, new Player());
  console.log(`${games} games, ${rows.length} kills, ${session.view().rated} already rated in ${opts.out}`);
  serve(session);
}

main();
