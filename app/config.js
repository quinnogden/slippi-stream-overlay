const config = {
  // ── Slippi Connection ──────────────────────────────────────────────────────
  // Path to the directory the Slippi desktop app writes the live game file into
  // (usually the "CurrentGame" or Spectate subfolder of your replays folder).
  SLP_FOLDER: "C:/Users/ogden/OneDrive/Documents/Slippi/Spectate/quinn",

  // ── Server ─────────────────────────────────────────────────────────────────
  // The one port: the dock (/dock), every overlay (/o/…), the API and Socket.io.
  // Every OBS browser source names it, so change it only with them.
  BRIDGE_PORT: 5001,

  // ── Defaults that live with their modules ──────────────────────────────────
  // Overridable from config.local.js, each merged per key over the module's own
  // defaults (where every key is documented):
  //   HOTKEYS  — global chords per action; null turns one off   lib/hotkey.js
  //   CLIPPER  — combo clipper starting values; the dock's    lib/clipper-settings.js
  //              saved clipper-settings.json wins over both
  //   SET_TEXT — the best-of rules, { singles, doubles }            lib/scoreboard/set-text.js

  // ── Bracket switcher ───────────────────────────────────────────────────────
  // The dock's Singles/Doubles buttons. `shortLink` is the series'
  // stable start.gg short link; the TO re-points it at each week's tournament,
  // so nothing here changes week to week. It is HYPHENATED — start.gg/100acres
  // is a hard 404 with no redirect.
  //
  // `match` keywords must ALL appear (case-insensitively) in an event's name +
  // slug. `fallbackSlug` is a bare event slug used only when the event list
  // can't be read — no token, start.gg down — so a button never dead-ends
  // mid-stream. config.local.js merges with a SHALLOW Object.assign, so a local
  // BRACKETS replaces this whole object (lib/event/event-target.js fills gaps).
  BRACKETS: {
    shortLink: "100-acres",
    events: {
      singles: { match: ["melee", "singles"], fallbackSlug: "melee-singles-flex-bo5" },
      doubles: { match: ["melee", "doubles"], fallbackSlug: "melee-doubles" },
    },
  },

  // ── Player database ──────────────────────────────────────────────────────────
  // TSH-format local_players.json, read and updated in place (new start.gg
  // players, learned mains, the dock's Player list). null = data/local_players.json
  // beside this file (gitignored) — copy the one from your old TSH install's
  // user_data/ there. Each machine has its own file, so a different path goes
  // in config.local.js rather than here. Never point TSH and this app at the
  // same file while both run.
  PLAYERS_FILE: null,

  // Where each stream set's replays are copied, one folder per set with its
  // context.json (Replay Reporter for Slippi's per-set layout) — e.g.
  // "D:/Replays/Stream". null = no copy. The SLP_FOLDER files are never
  // moved or deleted either way. Usually set per machine in config.local.js.
  REPLAY_ARCHIVE_FOLDER: null,

  // The break videos Bair's Starting Soon TV can play (the dock's Soon blocks
  // lists them), e.g. "D:/Stream/Bair". Read only; folders inside it aren't.
  // null = the file picked in OBS. Usually set from the dock's Accounts and folders.
  BAIR_VIDEO_FOLDER: null,

  // Where the app's own Wii link (the dock's Wiis, off until turned on) writes
  // the games of a Wii that's neither Main nor a side setup, one folder per Wii
  // (theirs go to their own). null = "Slippi Wii" in your home
  // folder. Keep it out of OneDrive: a live replay synced mid-game can stall
  // the scoreboard.
  WII_FOLDER: null,

  // Our own player, which draws a Wii's games for OBS in place of the Slippi
  // Launcher's mirror (docs/WII.md): { folder, iso, volume }. Per machine, so it
  // goes in config.local.js. null = there's none, and the dock says nothing of it.
  WII_PLAYER: null,

  // ── Secrets (do NOT put real values here — this file is committed to git) ────
  // The start.gg personal access token lives in config.local.js (gitignored),
  // which is merged over this object below. See config.local.example.js.
  // So do LUCKYSTATS_KEY (the side panel's ratings) and LUCKYSTATS_UPLOAD_KEY
  // (stream sets' replays to luckystats.gg) — never here.
  STARTGG_TOKEN: "",
};

// Merge machine-local overrides (secrets, per-machine paths). A missing file is
// harmless; a broken one throws, rather than silently dropping the token.
try {
  Object.assign(config, require("./config.local.js"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND" || !e.message.includes("config.local.js")) throw e;
}

// The keys and folders saved from the dock (Accounts and folders) win
// over both: data/settings.json, gitignored (lib/settings.js).
require("./lib/settings").applySaved(config, require("path").join(__dirname, "data", "settings.json"));

module.exports = config;
