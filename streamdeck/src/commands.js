/**
 * commands.js — what a Dock key can be (pure): the request it sends and how
 * it draws from the app's state, by the dock's own rules (app/public/dock/dock.js).
 *
 * A command: { id, group, label, send(s) → { path, body }, and optionally
 *   series: "bair"   only with Bair on; otherwise it reads "Bair off" and sends nothing
 *   confirm          a second press within 3s sends it (the first reads "Sure?"): true, or
 *                    confirm(s) when only sometimes: what the first press reads then, or null
 *   lit(s)           drawn lit (the dock's lit key)
 *   title(s)         the key's live title (the operator's own title wins)
 *   enabled(s)       false: drawn dim, a press shows the alert and sends nothing
 *   tone             what kind of key it is, for its colour (key-art.js TONES);
 *                    its group's (GROUP_TONE) unless it says otherwise }
 *
 * `s` is the plugin's mirror of the dock's state (app-link.js):
 *   { series, scoreboard, view, bracketShot, statsShot, statsConfig, status,
 *     bair, bairTv, bairCasters, bairReplay, soon, clipTv, scene, setups }
 *
 * With more than one Wii (docs/SEVERAL-WIIS.md), the score, the set, the ports and the stats
 * popup are the open tab's, as in the dock.
 */

export const GROUPS = ["Score", "Set", "Stats", "Clips", "Bracket", "Wiis", "Bair channel", "Bair glass"];

const side = (s, i) => (s && s.scoreboard && s.scoreboard.sides && s.scoreboard.sides[i]) || null;
const tag = (s, i) => {
  const p = side(s, i) && side(s, i).players && side(s, i).players[0];
  return (p && p.tag) || (i ? "Right" : "Left");
};
const score = (s, i) => (side(s, i) ? Number(side(s, i).score) || 0 : 0);
const begun = (s) => (s && s.setups && s.setups.tournament) || {};
const hasSet = (s) => !!(s && s.scoreboard);
const cs = (s) => (s && s.status && s.status.currentSet) || {};

const scoreKey = (id, i, delta, label) => ({
  id, group: "Score", label,
  send: () => ({ path: "/api/score", body: { side: i, delta } }),
  title: (s) => `${tag(s, i)}\n${score(s, i)}\n${delta > 0 ? "+1" : "−1"}`,
  enabled: (s) => hasSet(s) && (delta > 0 || score(s, i) > 0),
});
const post = (path, body = {}) => () => ({ path, body });

const VIEWS = [["Winners", "winners"], ["Losers", "losers"], ["Top8", "top8", "Top 8"], ["Top16", "top16", "Top 16"], ["Full", "full"], ["UpNext", "upnext", "Up Next"]];
// Names only on the keys (the operator's call, 2026-12-17): no channel numbers.
const CHANNELS = [["Gameplay", "gameplay"], ["PlayerTv", "playerTv", "Player TV"], ["Bracket", "bracket"], ["Casters", "casters"], ["Replay", "replay"], ["Soon", "soon"], ["Den", "den"]];
const SOON_MODES = [["Auto", "auto", "Auto"], ["Soon", "soon", "Starting soon"], ["Brb", "brb", "Be right back"], ["Thanks", "thanks", "Thanks"], ["Credits", "credits", "Credits"]];
const SOON_GLASS = [["Cards", "cards"], ["Video", "video"], ["Room", "room"]];

const bracketMode = (s) => {
  const v = s && s.view && s.view.bracketView;
  const shot = s && s.bracketShot;
  return (shot && shot.view === v && shot.mode) || "tour";
};

// ── The Wiis (app/lib/setups/), by their id: a key goes on working when one is renamed ──
const WIIS = [["Main", "main", "Main"], ["Side", "side", "Side"], ["Side2", "side2", "Side 2"], ["Side3", "side3", "Side 3"]];
const wiiOf = (s, id) => ((s && s.setups && s.setups.setups) || []).find((w) => w.id === id) || null;
/** Every Wii viewers see, the big one first. */
const onStream = (s) => (s && s.setups ? [s.setups.onAir, ...(s.setups.beside || [])] : []);
const alone = (s, id) => onStream(s).length === 1 && onStream(s)[0] === id;
const hasNames = (w) => !!w.set && w.set.names.some(Boolean);
const wiiScore = (w) => (hasNames(w) ? w.set.score.join("–") : "no set");
const placed = (w, where) => `${w.name}\n${where}${hasNames(w) ? `\n${wiiScore(w)}` : ""}`;

/** `ids` on stream, the big one first; `sure` once the operator has been told its mirror is closed. */
const show = (s, ids, more = {}) => ({ path: "/api/setups/on-air", body: { id: ids[0], beside: ids.slice(1), ...more, ...(shut(s, ids) ? { sure: true } : {}) } });
/** By itself with its mirror closed, a Wii would be a black picture. Among several it has a score card. */
const shut = (s, ids) => ids.length === 1 && !alone(s, ids[0]) && (wiiOf(s, ids[0]) || {}).mirror === false;
const asks = (s, ids) => (ids.length && shut(s, ids) ? "No mirror\nSure?" : null);

/** What a press of a Wii's small key leaves on stream: it added, or taken off; nothing for the big one. */
const withSmall = (s, id) => {
  const now = onStream(s);
  return now[0] === id ? [] : now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
};

/** The big one alone when several are on; else every Wii with a set beside it, but not a friendlies setup. */
const allOrOne = (s) => {
  const now = onStream(s);
  if (now.length !== 1) return now.slice(0, 1);
  return [now[0], ...s.setups.setups.filter((w) => w.id !== now[0] && w.tracking !== false && hasNames(w)).map((w) => w.id)];
};

/** One of the app's own switches (app/lib/setups/scene-switcher.js). Bair has its own, on its Channel block. */
const autoKey = (id, what, label, title, lit) => ({
  id, group: "Wiis", label, send: (s) => ({ path: "/api/setups/auto", body: { [what]: !s.setups.auto[what] } }),
  title: () => title, lit: (s) => !!(s && s.setups && s.setups.auto && lit(s.setups.auto)),
  enabled: (s) => !!(s && s.setups && s.setups.auto) && s.series !== "bair",
});

const wiiKeys = ([key, id, label]) => {
  const cmd = (what, c) => ({ id: `${what}${key}`, group: "Wiis", ...c, title: (s) => (wiiOf(s, id) ? c.title(s, wiiOf(s, id)) : `${label}\nnot set up`), lit: (s) => !!wiiOf(s, id) && c.lit(s), enabled: (s) => !!wiiOf(s, id) && (!c.enabled || c.enabled(s)) });
  return [
    cmd("air", { label: `On stream: ${label}`, send: (s) => show(s, [id]), confirm: (s) => asks(s, [id]),
      title: (s, w) => `${w.name}\n${wiiScore(w)}`, lit: (s) => alone(s, id) && s.setups.camera !== false }),
    // Main always has the camera.
    ...(id === "main" ? [] : [cmd("bare", { label: `On stream, no player camera: ${label}`, send: (s) => show(s, [id], { camera: false }), confirm: (s) => asks(s, [id]),
      title: (s, w) => `${w.name}\nno cam`, lit: (s) => alone(s, id) && s.setups.camera === false })]),
    cmd("big", { label: `Several, big: ${label}`, send: (s) => show(s, [id, ...onStream(s).filter((x) => x !== id)]),
      title: (s, w) => placed(w, "big"), lit: (s) => onStream(s).length > 1 && onStream(s)[0] === id, enabled: (s) => !alone(s, id) }),
    cmd("small", { label: `Several, small: ${label} (on / off)`, send: (s) => show(s, withSmall(s, id), { camera: s.setups.camera !== false }), confirm: (s) => asks(s, withSmall(s, id)),
      title: (s, w) => placed(w, "small"), lit: (s) => onStream(s).slice(1).includes(id), enabled: (s) => onStream(s)[0] !== id }),
    cmd("tab", { label: `Dock tab: ${label}`, send: () => ({ path: "/api/setups/open", body: { id } }),
      title: (s, w) => `${w.name}\ntab`, lit: (s) => s.setups.open === id }),
  ];
};

export const COMMANDS = [
  // Score
  scoreKey("leftPlus", 0, 1, "Left +1"),
  scoreKey("leftMinus", 0, -1, "Left −1"),
  scoreKey("rightPlus", 1, 1, "Right +1"),
  scoreKey("rightMinus", 1, -1, "Right −1"),
  { id: "clearScore", group: "Score", label: "Clear score", confirm: true, send: post("/api/clear-score"),
    title: (s) => `Clear\n${score(s, 0)}–${score(s, 1)}`, enabled: (s) => score(s, 0) > 0 || score(s, 1) > 0 },
  { id: "swapSides", group: "Score", tone: "ports", label: "Swap sides", send: post("/api/swap-sides"), title: () => "⇆\nSides" },
  { id: "swapPorts", group: "Score", tone: "ports", label: "Swap ports", send: post("/api/swap"), title: () => "⇄\nPorts" },
  { id: "redetect", group: "Score", tone: "ports", label: "Re-detect ports", send: post("/api/reresolve"), title: () => "↻\nDetect" },

  // Set
  { id: "start", group: "Set", label: "Start set", send: post("/api/start-set"), title: () => "Start",
    enabled: (s) => !!cs(s).canStart },
  { id: "report", group: "Set", label: "Report set", confirm: true, send: post("/api/report"),
    title: (s) => `Report\n${score(s, 0)}–${score(s, 1)}`, enabled: (s) => !!cs(s).canReport },
  // Hands-off sets: one press for every Wii, and only a mistake is worth taking back (the dock's Settings).
  { id: "startTournament", group: "Set", label: "Start tournament (hands-off)", confirm: true, send: post("/api/hands-off/tournament", { started: true }),
    title: (s) => (begun(s).started ? "Tourney\nstarted" : "Start\ntourney"), lit: (s) => !!begun(s).started, enabled: (s) => !!begun(s).loaded && !begun(s).started },

  // Stats
  { id: "statsToggle", group: "Stats", label: "Stats popup (up / down)", send: post("/api/set-stats/show", { action: "toggle" }),
    title: () => "Stats", lit: (s) => !!(s && s.statsShot && s.statsShot.shown) },
  { id: "statsShow", group: "Stats", label: "Stats: show", send: post("/api/set-stats/show", { action: "show" }),
    title: () => "Stats\nshow", lit: (s) => !!(s && s.statsShot && s.statsShot.shown) },
  { id: "statsHide", group: "Stats", label: "Stats: hide", send: post("/api/set-stats/show", { action: "hide" }), title: () => "Stats\nhide" },
  { id: "statsAuto", group: "Stats", label: "Stats: Auto on / off",
    send: (s) => ({ path: "/api/set-stats/config", body: { auto: !(s && s.statsConfig && s.statsConfig.auto) } }),
    title: () => "Stats\nAuto", lit: (s) => !!(s && s.statsConfig && s.statsConfig.auto) },

  // Clips
  { id: "saveClip", group: "Clips", label: "Save clip", send: post("/api/clipper/save"), title: () => "Clip" },
  { id: "clipsBack", group: "Clips", label: "Clips: back", send: post("/api/clips/step", { by: -1 }), title: () => "◀\nBack" },
  { id: "clipsNext", group: "Clips", label: "Clips: next", send: post("/api/clips/step", { by: 1 }), title: () => "Next\n▶" },
  { id: "clipsSlower", group: "Clips", label: "Clips: slower", send: post("/api/clips/speed", { speed: "slower" }), title: () => "Slower" },
  { id: "clipsNormal", group: "Clips", label: "Clips: normal speed", send: post("/api/clips/speed", { speed: "normal" }),
    title: (s) => { const sp = s && s.clipTv && s.clipTv.speed; return sp && sp !== 100 ? `1×\n(${sp}%)` : "1×"; } },
  { id: "clipsFaster", group: "Clips", label: "Clips: faster", send: post("/api/clips/speed", { speed: "faster" }), title: () => "Faster" },
  { id: "clipsClear", group: "Clips", label: "Clips: clear queue", confirm: true, send: post("/api/clips/clear"),
    title: (s) => `Clear\nqueue\n${(s && s.clipTv && s.clipTv.queued) || 0}`, enabled: (s) => !!(s && s.clipTv && s.clipTv.queued) },

  // Bracket
  { id: "camAuto", group: "Bracket", label: "Bracket camera: Auto", send: post("/api/bracket-camera", { action: "auto" }),
    title: () => "Auto", lit: (s) => bracketMode(s) === "tour" },
  { id: "camPrev", group: "Bracket", label: "Bracket camera: ◀ Prev", send: post("/api/bracket-camera", { action: "prev" }), title: () => "◀" },
  { id: "camNext", group: "Bracket", label: "Bracket camera: Next ▶", send: post("/api/bracket-camera", { action: "next" }), title: () => "▶" },
  { id: "camLive", group: "Bracket", label: "Bracket camera: ◎ Live", send: post("/api/bracket-camera", { action: "live" }), title: () => "◎\nLive" },
  ...VIEWS.map(([id, view, label = id]) => ({
    id: `view${id}`, group: "Bracket", label: `Bracket view: ${label}`, send: post("/api/bracket-view", { view }),
    title: () => label.replace(" ", "\n"), lit: (s) => !!(s && s.view && s.view.bracketView === view),
  })),

  // Wiis
  ...WIIS.flatMap(wiiKeys),
  { id: "several", group: "Wiis", label: "Several: every Wii with a set / just the big one", confirm: (s) => asks(s, allOrOne(s)),
    send: (s) => show(s, allOrOne(s), { camera: s.setups.camera !== false }),
    title: (s) => (onStream(s).length > 1 ? `Just\n${(wiiOf(s, onStream(s)[0]) || {}).name || "one"}` : "All\nWiis"),
    // Never lit: "Just Main" lit would read as what's on. The big and small keys say that.
    enabled: (s) => onStream(s).length > 1 || (onStream(s).length === 1 && allOrOne(s).length > 1) },
  autoKey("autoOverlay", "overlay", "Auto overlay: the Wiis with a set go on by themselves (on / off)", "Auto\noverlay", (a) => a.overlay),
  // While Advanced Scene Switcher is loaded in OBS the app leaves the player camera to it.
  autoKey("autoCam", "playerCam", "Player camera between games (on / off)", "Auto\ncam", (a) => a.playerCam && !a.plugin),

  // Bair channel
  ...CHANNELS.map(([id, channel, label = id]) => ({
    id: `bair${id}`, group: "Bair channel", series: "bair", label: `Channel: ${label}`,
    send: post("/api/bair/channel", { channel }),
    title: (s) => {
      const banked = channel === "replay" && s && s.bairReplay ? s.bairReplay.banked : 0;
      return `${label.replace(" ", "\n")}${banked ? `\n(${banked})` : ""}`;
    },
    lit: (s) => !!(s && s.bair && s.bair.onAir === channel && !s.bair.moving),
    enabled: (s) => !!(s && s.bair && s.bair.ready),
  })),

  // Bair glass: the player TV, TOSHIBAIR (the casters' TV), SHINEY (Starting Soon)
  ...[["Both", "both", () => "Both"], ["Left", "left", (s) => tag(s, 0)], ["Right", "right", (s) => tag(s, 1)], ["Room", "room", () => "Room"]].map(([id, view, name]) => ({
    id: `tv${id}`, group: "Bair glass", series: "bair", label: `Player TV: ${id === "Both" ? "both cams" : id === "Room" ? "room" : `${id.toLowerCase()} cam`}`,
    send: post("/api/bair/tv", { view }),
    title: (s) => `TV\n${name(s)}`,
    lit: (s) => ((s && s.bairTv && s.bairTv.view) || "both") === view,
  })),
  { id: "castersCam", group: "Bair glass", series: "bair", label: "Casters TV: casters' camera", send: post("/api/bair/casters-tv", { room: false }),
    title: () => "Casters\ncam", lit: (s) => !(s && s.bairCasters && s.bairCasters.room) },
  { id: "castersRoom", group: "Bair glass", series: "bair", label: "Casters TV: room", send: post("/api/bair/casters-tv", { room: true }),
    title: () => "Casters\nroom", lit: (s) => !!(s && s.bairCasters && s.bairCasters.room) },
  ...SOON_GLASS.map(([id, glass]) => ({
    id: `soon${id}`, group: "Bair glass", series: "bair", label: `Soon glass: ${id}`, send: post("/api/bair/soon", { glass }),
    title: () => `Soon\n${id}`, lit: (s) => ((s && s.soon && s.soon.glass) || "cards") === glass,
  })),
  ...SOON_MODES.map(([id, mode, label]) => ({
    id: `soonMode${id}`, group: "Bair glass", series: "bair", tone: "soon", label: `Soon mode: ${label}`, send: post("/api/bair/soon", { mode }),
    title: () => label.replace(/ /g, "\n"), lit: (s) => !!(s && s.soon && s.soon.mode === mode),
  })),
];

const GROUP_TONE = { Score: "score", Set: "set", Stats: "stats", Clips: "clips", Bracket: "bracket", Wiis: "wiis", "Bair channel": "scene", "Bair glass": "glass" };
for (const c of COMMANDS) if (!c.tone) c.tone = GROUP_TONE[c.group];

const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));
export const byId = (id) => BY_ID.get(id) || null;

/** What a first press reads when this one needs a second, or null when it's sent there and then. */
export const question = (cmd, s) => (typeof cmd.confirm === "function" ? cmd.confirm(s) : cmd.confirm ? "Sure?" : null);

/**
 * How a key with this command draws now: { title, lit, enabled, off } — `off`
 * the reason it can't be pressed ("offline", "series") or null.
 */
export function look(cmd, s, connected = true) {
  if (!cmd) return { title: "Pick a\ncommand", lit: false, enabled: false, off: "unset" };
  if (!connected) return { title: "App\noffline", lit: false, enabled: false, off: "offline" };
  if (cmd.series === "bair" && (!s || s.series !== "bair")) return { title: "Bair\noff", lit: false, enabled: false, off: "series" };
  const enabled = cmd.enabled ? !!cmd.enabled(s) : true;
  return { title: cmd.title ? cmd.title(s) : cmd.label, lit: cmd.lit ? !!cmd.lit(s) : false, enabled, off: enabled ? null : "disabled" };
}
