/**
 * The overlays' and the dock's live feed — Socket.io namespaces `/overlay` and
 * `/dock`. Replaces TSH's globals.js polling program_state.json.
 *
 * State is the scoreboard store's snapshot (`{ v, rev, tournament, scoreboard,
 * casters, view, bracket }`), sent as:
 *
 *   state:full   { v, rev, …sections }       on connect, and on request
 *   state:patch  { from, rev, ops }          after every change
 *                ops: [{ path: "scoreboard", value }] — whole sections
 *   state:resync (client → server)           "I missed one; send everything"
 *
 * A patch carries the rev it was diffed **from**, so a client can tell a gap
 * (from > its rev: it missed a patch, and must ask for state:full rather than
 * keep drawing a scoreboard that has stopped changing) from a patch it already
 * has (rev ≤ its rev: it connected mid-burst and its state:full was newer).
 * Changes in one tick are coalesced into one patch — setScore() is several
 * store commands, and an overlay should animate the score once.
 *
 * Events that aren't state are relayed too. The feature modules still emit
 * their original names through `emit()` (ctx.io); RELAY maps each to this
 * channel's name per namespace, and an event with no entry goes nowhere.
 * Nothing listens on the default namespace any more — the dock replaced the
 * control panel, the last client there.
 */

/**
 * Original event name → this channel's name, per namespace. `sticky` events
 * are replayed to a socket that connects later (a game in progress, the last
 * stats); `clears` drops another event's sticky copy.
 */
const RELAY = {
  slippi_game_start: { overlay: "game:start", dock: "game:start", sticky: true },
  slippi_game_end:   { overlay: "game:end",   dock: "game:end",   clears: "slippi_game_start" },
  slippi_clip_saved: { overlay: "clip:saved", dock: "clip:saved" },
  slippi_clip_error: {                        dock: "clip:error" },
  player_stats:      { overlay: "stats",                          sticky: true },
  control_status:    {                        dock: "status",     sticky: true },
  theme_changed:     { overlay: "theme",      dock: "theme" },
  // A crew game that changed no stocks, or started with a side unpicked: the
  // operator's to fix, never the broadcast's.
  crew_notice:       {                        dock: "crew:notice" },
  // Stream-set replays and their LuckyStats uploads (lib/replays/): the dock's
  // stream sets, replayed to a dock that connects later.
  replays_state:     {                        dock: "replays",    sticky: true },
  // The dock's Run the bracket (lib/event/bracket-ops.js).
  bracket_ops:       {                        dock: "bracket-ops", sticky: true },
  // The auto-report's countdown and its last outcome (lib/server/auto-report.js).
  auto_report:       {                        dock: "auto-report", sticky: true },
  // Hands-off sets (lib/hands-off/): the switch, the question it's asking, what's waiting for a name.
  hands_off:         {                        dock: "hands-off",  sticky: true },
  // The dock's Accounts and folders (lib/server/api/settings.js):
  // never a secret, only whether each is set.
  settings_state:    {                        dock: "settings",   sticky: true },
  // The Player list's Fill in characters (lib/players/fill-mains.js): how far it is, then what it did.
  players_fill:      {                        dock: "players-fill", sticky: true },
  // The set picker changed (lib/server/api/event.js): Up next fetches it again.
  event_sets:        {                        dock: "sets:changed" },
  // The dock's Channel (lib/bair/channels.js): what's on air, what's missing.
  bair_channel:      { overlay: "bair-channel", dock: "bair-channel", sticky: true },
  // The Channel's Auto switch (lib/bair/auto-channel.js): Player TV to Gameplay and back with the game.
  bair_auto:         {                        dock: "bair-auto",  sticky: true },
  // The player TV's cameras (lib/bair/player-tv-cams.js): the page flips to them, the dock lights its key.
  bair_tv:           { overlay: "bair-tv",    dock: "bair-tv",    sticky: true },
  // TOSHIBAIR's camera, the casters' or the room's (lib/bair/casters-cam.js): the page flips, the dock lights its key.
  bair_casters:      { overlay: "bair-casters", dock: "bair-casters", sticky: true },
  // ZAINITH's clip (lib/clips/clip-tv.js): the page draws its names and characters, the dock counts the bank.
  // The scene on OBS's program (lib/obs-scene.js): the Stream Deck goes to its page (streamdeck/).
  obs_scene:         {                        dock: "obs-scene",  sticky: true },
  bair_replay:       { overlay: "bair-replay", dock: "bair-replay", sticky: true },
  // The clips' media source (lib/clips/clip-tv.js), either series: the dock's Clip playback.
  clip_tv:           {                        dock: "clip-tv",    sticky: true },
  // SHINEY, the Starting Soon TV (lib/bair/soon.js): its glass (screen, video or room), the rows of its screen, lower third and credits, and which are up.
  bair_soon:         { overlay: "bair-soon",  dock: "bair-soon",  sticky: true },
  // Hundred Acres or Bair (lib/series.js): what the dock shows and hides.
  series_changed:    {                        dock: "series",     sticky: true },
  // The dock's Wii network (lib/console/wii-network.js): the setup, the address, the Wiis heard.
  wii_network:       {                        dock: "wii-network", sticky: true },
  // The dock's Wiis (lib/console/wii-link.js): the link on or off, each Wii's connection, the one on air.
  wii_link:          {                        dock: "wii-link",    sticky: true },
  // The dock's pages and blocks (lib/dock-layout.js), at boot and on every save.
  dock_layout:       {                        dock: "dock-layout", sticky: true },
  // The set on the scoreboard was reported, by hand or by itself.
  set_reported:      {                        dock: "set-reported" },
};

const NAMESPACES = ["overlay", "dock"];

/**
 * @param {{ io: import("socket.io").Server, store: import("../scoreboard/store").ScoreboardStore }} deps
 * @returns {{ emit: (event: string, payload: any) => void, pages: () => string[] }}
 */
function createOverlayChannel({ io, store }) {
  const nsps = Object.fromEntries(NAMESPACES.map((n) => [n, io.of(`/${n}`)]));
  const sticky = new Map(); // original event name → last payload

  let sentRev = store.rev;  // the rev every connected client has, once the next patch lands
  let pending = null;       // section keys changed since sentRev

  function flush() {
    const keys = [...pending];
    pending = null;
    if (store.rev === sentRev) return;
    // Only the sections that changed are read: a whole snapshot would copy the
    // bracket's every view on each turn of its page tour.
    const msg = { from: sentRev, rev: store.rev, ops: keys.map((k) => ({ path: k, value: store[k]() })) };
    sentRev = store.rev;
    for (const nsp of Object.values(nsps)) nsp.emit("state:patch", msg);
  }

  store.on("change", ({ keys }) => {
    if (!pending) {
      pending = new Set();
      setImmediate(flush);
    }
    for (const k of keys) pending.add(k);
  });

  // Which overlay pages are connected, as each page reports its own url
  // (overlay-client.js sends `auth.page`). OBS's health check matches its
  // browser sources against it: a source with no page here didn't load.
  const pageCount = new Map();

  /** The page an /overlay socket belongs to: its own word, else its Referer. */
  function pageOf(socket) {
    const said = socket.handshake?.auth?.page;
    if (typeof said === "string" && said) return said.slice(0, 300);
    try {
      const u = new URL(socket.handshake?.headers?.referer || "");
      return u.pathname + u.search;
    } catch { return null; }
  }

  for (const [name, nsp] of Object.entries(nsps)) {
    nsp.on("connection", (socket) => {
      if (name === "overlay") {
        const page = pageOf(socket);
        if (page) {
          pageCount.set(page, (pageCount.get(page) || 0) + 1);
          socket.on("disconnect", () => {
            const n = (pageCount.get(page) || 1) - 1;
            if (n > 0) pageCount.set(page, n);
            else pageCount.delete(page);
          });
        }
      }
      socket.emit("state:full", store.snapshot());
      for (const [event, payload] of sticky) {
        const target = RELAY[event][name];
        if (target) socket.emit(target, payload);
      }
      socket.on("state:resync", () => socket.emit("state:full", store.snapshot()));
    });
  }

  /** Relay an event, by its original name, to the namespaces that take it. */
  function emit(event, payload) {
    const relay = RELAY[event];
    if (!relay) return;
    if (relay.sticky) sticky.set(event, payload);
    if (relay.clears) sticky.delete(relay.clears);
    for (const name of NAMESPACES) {
      if (relay[name]) nsps[name].emit(relay[name], payload);
    }
  }

  /** The overlay pages connected now ("/o/side-panel?panel=player-1"). */
  function pages() {
    return [...pageCount.keys()];
  }

  return { emit, pages };
}

module.exports = { createOverlayChannel, RELAY };
