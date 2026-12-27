// config.local.example.js
//
// Copy this file to `config.local.js` (same folder) and fill in your secrets.
// config.local.js is gitignored and merged OVER config.js at startup, so any
// key you set here overrides the committed default in config.js.
//
// The secrets go here: the start.gg personal access token (Start, Report and
// the side panel's stats) and the two optional luckystats.gg keys below.
// For the token:
//   1. Go to https://start.gg/admin/profile/developer
//   2. Click "Create new token", name it (e.g. "stream-bridge"), and copy it.
//      You can only view it once. Tokens expire after 1 year.
//   3. Paste it below and save this file as config.local.js.
//
// Without a token the app still runs: brackets load through start.gg's web
// endpoint, and Start / Report / stats are off.

module.exports = {
  STARTGG_TOKEN: "",

  // Optional: a luckystats.gg API key — the side panel's Lucky Rank, class,
  // Elo and win projection. Create one in your luckystats.gg account settings
  // (the account must be claimed). Without it those cards just don't appear.
  LUCKYSTATS_KEY: "",

  // Optional: a luckystats.gg UPLOAD key (begins l7u_) — each reported stream
  // set's replays and context.json go to LuckyStats for its advanced
  // analytics. Create one under Account → API → App uploads. Your LuckyStats
  // account needs the start.gg account that admins the tournament connected
  // (its game data tab). A player-data key above can't upload.
  LUCKYSTATS_UPLOAD_KEY: "",

  // Optional: a folder to copy each stream set's replays into, one folder per
  // set with its context.json (Replay Reporter for Slippi's layout).
  // REPLAY_ARCHIVE_FOLDER: "D:/Replays/Stream",

  // Optional: the folder of break videos Bair's Starting Soon TV can play.
  // BAIR_VIDEO_FOLDER: "D:/Stream/Bair",

  // Optional: where the app's own Wii link writes the games of a Wii that's no setup's (the dock's Wiis).
  // Default: "Slippi Wii" in your home folder. Not under OneDrive.
  // WII_FOLDER: "D:/Slippi Wii",

  // Optional: our own Wii player (docs/WII.md): the folder melee_source.exe is in, and
  // your Melee 1.02 disc image. volume is what the mirror plays at (25 if left out).
  // WII_PLAYER: { folder: "D:/Wii Player", iso: "D:/Melee.iso", volume: 25 },

  // Optional: point the dock's Singles/Doubles buttons at a different series.
  // The merge is shallow, so this replaces the WHOLE object from config.js —
  // copy both event kinds across, not just the one you're changing.
  //
  // BRACKETS: {
  //   shortLink: "my-series",   // the start.gg short link, hyphenated exactly as it appears
  //   events: {
  //     singles: { match: ["melee", "singles"], fallbackSlug: "melee-singles" },
  //     doubles: { match: ["melee", "doubles"], fallbackSlug: "melee-doubles" },
  //   },
  // },
};
