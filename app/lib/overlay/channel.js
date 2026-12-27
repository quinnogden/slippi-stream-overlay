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
 *
 * With more than one setup (lib/setups/), /overlay shows the one **on air** and
 * /dock the one in the **open tab**, so each namespace has its own rev: the
 * store's own, plus whatever keeps it climbing past a change of setup. That
 * change is one patch of the sections a setup owns, with whatever else changed
 * in that tick (the bracket's set on stream), so no patch ever holds two setups' halves, and a page that missed it asks for everything, as for any
 * other. Events that belong to a setup (`perSetup`) go only where it shows, and
 * its sticky ones are sent again when it comes up. With Main alone it's one
 * feed for both, as it always was.
 *
 * What a Wii in the background is asking (`asks`: a set to name, a report
 * counting down) reaches the dock as well, whichever tab is open: one event with
 * every other tab's hands-off picture and countdown. The dock is told which tab
 * it's on (`tab`) before anything of that tab's: its presses name it
 * (lib/server/which-setup.js), and what it had open for the last one goes.
 */

const { setupsOf, MAIN } = require("../setups/setups");

/**
 * Original event name → this channel's name, per namespace. `sticky` events
 * are replayed to a socket that connects later (a game in progress, the last
 * stats); `clears` drops another event's sticky copy. `perSetup`: it's about
 * one setup's set or game, not the whole stream.
 */
const RELAY = {
  slippi_game_start: { overlay: "game:start", dock: "game:start", sticky: true, perSetup: true },
  slippi_game_end:   { overlay: "game:end",   dock: "game:end",   clears: "slippi_game_start", perSetup: true },
  slippi_clip_saved: { overlay: "clip:saved", dock: "clip:saved" },
  slippi_clip_error: {                        dock: "clip:error" },
  player_stats:      { overlay: "stats",                          sticky: true, perSetup: true },
  control_status:    {                        dock: "status",     sticky: true },
  theme_changed:     { overlay: "theme",      dock: "theme" },
  // A crew game that changed no stocks, or started with a side unpicked: the
  // operator's to fix, never the broadcast's.
  crew_notice:       {                        dock: "crew:notice", perSetup: true },
  // Stream-set replays and their LuckyStats uploads (lib/replays/): the dock's
  // stream sets, replayed to a dock that connects later.
  replays_state:     {                        dock: "replays",    sticky: true },
  // The dock's Run the bracket (lib/event/bracket-ops.js).
  bracket_ops:       {                        dock: "bracket-ops", sticky: true },
  // The auto-report's countdown and its last outcome (lib/server/auto-report.js).
  auto_report:       {                        dock: "auto-report", sticky: true, perSetup: true },
  // Hands-off sets (lib/hands-off/): the switch, the question it's asking, what's waiting for a name.
  hands_off:         {                        dock: "hands-off",  sticky: true, perSetup: true },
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
  // The Wiis (lib/setups/manage.js): each one's set, score and game, which is on air and which tab is open.
  setups_state:      {                        dock: "setups",     sticky: true },
  // Several Wiis on stream (lib/setups/multi.js): each one's names, score and characters, for /o/multi.
  multi_state:       { overlay: "multi",                          sticky: true },
  // The set on the scoreboard was reported, by hand or by itself.
  set_reported:      {                        dock: "set-reported", perSetup: true },
};

/** A setup's own events that the dock hears about from every tab, and their names in `asks`. */
const ASKS = { hands_off: "handsOff", auto_report: "autoReport" };

const NAMESPACES = ["overlay", "dock"];

/** The sections a setup has of its own; the rest are the whole stream's (lib/setups/side-store.js). */
const OWN = ["scoreboard", "setStats", "statsShot"];

/**
 * @param {{ io: import("socket.io").Server, store?: import("../scoreboard/store").ScoreboardStore,
 *           setups?: import("../setups/setups").Setups, build?: string|null }} deps — setups, or Main's store alone;
 *        build: the version of the dock this app serves (lib/server/dock-build.js)
 * @returns {{ emit: (event: string, payload: any) => void, emitterFor: (id: string) => Function, pages: () => string[] }}
 */
function createOverlayChannel(deps) {
  const { io, build = null } = deps;
  const setups = setupsOf(deps);
  const nsps = Object.fromEntries(NAMESPACES.map((n) => [n, io.of(`/${n}`)]));
  const sticky = new Map();   // original event name → last payload
  const stickyOf = new Map(); // setup id → the same, for its own events
  const saidAt = new Map();   // setup id → when its auto_report came: its countdown goes on from there

  /** A countdown as it stands now, not when it started. */
  function current(id, event, payload) {
    if (event !== "auto_report" || !payload?.pending) return payload;
    return { ...payload, pending: { ...payload.pending, ms: Math.max(0, payload.pending.ms - (Date.now() - saidAt.get(id))) } };
  }

  /** One namespace's copy of the state of whichever setup it shows. */
  function createFeed(name, shown) {
    const nsp = nsps[name];
    let setup = shown();
    let ahead = 0;                  // the feed's rev less the store's
    let sentRev = setup.store.rev;  // the rev every connected client has, once the next patch lands
    let pending = null;             // section keys changed since sentRev
    // The overlays' one section that is no scoreboard's: whether the Wii on air has the camera.
    const camera = () => name !== "overlay" || setups.camera;
    let sentCamera = camera();

    function patch(rev, keys) {
      // Only the sections that changed are read: a whole snapshot would copy the
      // bracket's every view on each turn of its page tour.
      nsp.emit("state:patch", { from: sentRev, rev, ops: [
        ...keys.map((k) => ({ path: k, value: setup.store[k]() })),
        ...(camera() === sentCamera ? [] : [{ path: "camera", value: camera() }]),
      ] });
      sentRev = rev;
      sentCamera = camera();
    }

    function mark(keys) {
      if (!pending) {
        pending = new Set();
        setImmediate(flush);
      }
      for (const k of keys) pending.add(k);
    }

    function flush() {
      const keys = [...pending];
      pending = null;
      const next = shown();
      if (next !== setup) turnTo(next, keys);
      else if (camera() !== sentCamera) {
        const rev = Math.max(sentRev, setup.store.rev + ahead) + 1;
        ahead = rev - setup.store.rev;
        patch(rev, keys);
      }
      else if (setup.store.rev + ahead !== sentRev) patch(setup.store.rev + ahead, keys);
    }

    /** Another setup is shown here now: its sections in one patch, then its events. */
    function turnTo(next, keys) {
      // Past any page's rev: one that connected with a change still waiting to go out is ahead of sentRev.
      const rev = Math.max(sentRev, setup.store.rev + ahead) + 1;
      setup = next;
      ahead = rev - setup.store.rev;
      if (name === "dock") nsp.emit("tab", { id: setup.id });
      patch(rev, [...new Set([...OWN, ...keys])]);
      const own = stickyOf.get(setup.id) ?? new Map();
      // No game on over there: the one the pages have heard about isn't theirs any more.
      if (!own.has("slippi_game_start")) nsp.emit("game:end", {});
      for (const [event, payload] of own) if (RELAY[event][name]) nsp.emit(RELAY[event][name], current(setup.id, event, payload));
    }

    return {
      name,
      get setup() { return setup; },
      full() {
        const snap = setup.store.snapshot();
        return { ...snap, ...(camera() ? {} : { camera: false }), rev: snap.rev + ahead };
      },
      changed(which, keys) {
        if (which === setup) mark(keys);
      },
      /** Another setup was picked: shown at the end of this tick, once everything that follows it has. */
      turn() { mark([]); },
    };
  }

  let asking = false;  // `asks` goes out at the end of this tick
  let asked = "[]";    // as it last went
  const feeds = { overlay: createFeed("overlay", () => setups.onAir), dock: createFeed("dock", () => setups.open) };
  setups.onEach("change", (setup, { keys }) => { for (const f of Object.values(feeds)) f.changed(setup, keys); });
  setups.on("on-air", () => feeds.overlay.turn());
  setups.on("open", () => { feeds.dock.turn(); askSoon(); });
  setups.each((setup) => { askSoon(); return () => { stickyOf.delete(setup.id); askSoon(); }; });
  setups.on("changed", () => askSoon());

  // ── What the other tabs are asking ────────────────────────────────────────

  function asks() {
    return setups.all().filter((s) => s !== setups.open && stickyOf.has(s.id)).map((s) => {
      const own = stickyOf.get(s.id);
      return { id: s.id, name: s.name, ...Object.fromEntries(Object.entries(ASKS).filter(([event]) => own.has(event)).map(([event, key]) => [key, current(s.id, event, own.get(event))])) };
    });
  }
  /** Sent at the end of this tick, once a change of tab is through. Never with Main alone. */
  function askSoon() {
    if (asking) return;
    asking = true;
    setImmediate(() => {
      asking = false;
      const now = asks();
      const json = JSON.stringify(now);
      if (json === asked) return;
      asked = json;
      nsps.dock.emit("asks", now);
    });
  }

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
      const feed = feeds[name];
      if (name === "dock" && build) socket.emit("build", build);
      if (name === "dock") socket.emit("tab", { id: feed.setup.id });
      socket.emit("state:full", feed.full());
      for (const [event, payload] of [...sticky, ...(stickyOf.get(feed.setup.id) ?? [])]) {
        const target = RELAY[event][name];
        if (target) socket.emit(target, current(feed.setup.id, event, payload));
      }
      if (name === "dock" && setups.all().length > 1) socket.emit("asks", asks());
      socket.on("state:resync", () => socket.emit("state:full", feed.full()));
    });
  }

  /** Relay an event, by its original name, to the namespaces that take it (a setup's own: only where it shows). */
  function relayFrom(id, event, payload) {
    const relay = RELAY[event];
    if (!relay) return;
    if (relay.perSetup && !stickyOf.has(id)) stickyOf.set(id, new Map());
    const kept = relay.perSetup ? stickyOf.get(id) : sticky;
    if (relay.sticky) kept.set(event, payload);
    if (event === "auto_report") saidAt.set(id, Date.now());
    if (ASKS[event] && id !== setups.open.id) askSoon();
    if (relay.clears) kept.delete(relay.clears);
    for (const name of NAMESPACES) {
      if (relay[name] && (!relay.perSetup || feeds[name].setup.id === id)) nsps[name].emit(relay[name], payload);
    }
  }
  const emit = (event, payload) => relayFrom(MAIN, event, payload);

  /** The overlay pages connected now ("/o/side-panel?panel=player-1"). */
  function pages() {
    return [...pageCount.keys()];
  }

  return { emit, emitterFor: (id) => (event, payload) => relayFrom(id, event, payload), pages };
}

module.exports = { createOverlayChannel, RELAY };
