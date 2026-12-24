/**
 * blocks.js — what the dock is made of: every block, the keys the scoreboard's
 * row can hold, the pages each series ships with, the ready-made ones for a
 * helper, the rules a saved layout has to meet, and what to do next in a set.
 *
 * Pure, no DOM: the dock page, the app (lib/dock-layout.js) and the tests load
 * this one file, so they can't disagree about what a block is called.
 *
 * A layout is one series' `{ keys, pages }`:
 *
 *   keys   scoreboard key ids, in the order they're drawn
 *   pages  [{ id, name, follow, blocks: [{ id, col, short, wide, pin }] }]
 *     follow  what opens the page on a device with Follow on: "game" (one
 *             starts), "report" (the set is reported) or null (by hand)
 *     blocks  in one-column order
 *       col    1-4; a window with fewer columns puts it in its last one
 *       short  main keys only, not everything
 *       wide   only in a window of three or more columns
 *       pin    stays in view while the page scrolls
 *
 * An id this file doesn't know is fine in a layout: the dock skips it, and the
 * file keeps it for the version of the app that does.
 */
(function (root) {
  "use strict";

  const HA = "hundred-acres";
  const BAIR = "bair";

  // `find`: words someone looking for it might type, past the ones shown. `series`: only
  // with that series on. `settings`: its group on the Settings page.
  const BLOCKS = [
    { id: "score",       group: "Score",       name: "Scoreboard",             what: "Names, characters, score and the keys you press mid-set",
      find: "swap switch sides wrong player names tags team prefix start report undo clear doubles singles round losers" },
    { id: "waiting",     group: "Score",       name: "Waiting for a name",     what: "Sets hands-off scored without knowing whose they are",
      find: "hands-off unsure which set unnamed games friendlies" },
    { id: "ports",       group: "Score",       name: "Ports",                  what: "Which controller port is which player",
      find: "swap detect controller wrong player points" },
    { id: "upnext",      group: "Score",       name: "Up next",                what: "Sets that can be played now. Tap one to load it",
      find: "load next match queue" },
    { id: "stats",       group: "On stream",   name: "Stats popup",            what: "The game or set stats shown over the stream",
      find: "show hide wrap-up last game" },
    { id: "casters",     group: "On stream",   name: "Casters",                what: "Who's on the mic",
      find: "commentary commentators names pronouns" },
    { id: "camera",      group: "On stream",   name: "Bracket camera",         what: "Which part of the bracket viewers see",
      find: "top 8 winners losers pages tour zoom pan board" },
    { id: "clips",       group: "Clips",       name: "Save a clip",            what: "Save the last 15 seconds, and see what's been saved",
      find: "replay highlight combo" },
    { id: "queue",       group: "Clips",       name: "Clip playback",          what: "Step through the clips playing on stream",
      find: "replay next back slower faster speed clear" },
    { id: "event",       group: "Bracket",     name: "Tonight's event",        what: "Load this week's singles or doubles",
      find: "tournament bracket" },
    { id: "tournaments", group: "Bracket",     name: "Your tournaments",       what: "Pick another of your start.gg tournaments",
      find: "change switch event series link" },
    { id: "sets",        group: "Bracket",     name: "Every set",              what: "Find any set in the event and load it",
      find: "search finished pools" },
    { id: "ops",         group: "Bracket",     name: "Run the bracket",        what: "Call, start and report sets for the TOs",
      find: "stream reset undo result dq disqualify station" },
    { id: "roster",      group: "Players",     name: "Event roster",           what: "Everyone entered, and the character their set opens on",
      find: "entrants main" },
    { id: "players",     group: "Players",     name: "Player list",            what: "Everyone the app knows: tags, pronouns, mains",
      find: "edit names prefix sponsor team twitter" },
    { id: "crew",        group: "Players",     name: "Crew battle",            what: "Two crews, stocks carried over",
      find: "teams roster" },
    { id: "channel",     group: "Bair TVs",    name: "Channel",                what: "Which TV fills the stream", series: BAIR,
      find: "scene camera gameplay player tv bracket casters replay den room auto" },
    { id: "soontv",      group: "Bair TVs",    name: "Soon: on the TV",        what: "What the Starting Soon TV shows", series: BAIR,
      find: "starting soon break title card credits" },
    { id: "soonscreen",  group: "Bair TVs",    name: "Soon: main screen",      what: "The cards that rotate", series: BAIR,
      find: "starting soon break pictures slides" },
    { id: "soonlines",   group: "Bair TVs",    name: "Soon: lower third",      what: "The lines along the bottom", series: BAIR,
      find: "starting soon break text ticker" },
    { id: "sooncredits", group: "Bair TVs",    name: "Soon: credits",          what: "The credits roll", series: BAIR,
      find: "starting soon break names thanks" },
    { id: "soonvideo",   group: "Bair TVs",    name: "Soon: video",            what: "Break videos", series: BAIR,
      find: "starting soon film" },
    { id: "obs",         group: "OBS and app", name: "OBS health",             what: "Problems, sound levels, and one-press fixes",
      find: "music mute volume microphone reload refresh overlays streaming recording" },
    { id: "closeobs",    group: "OBS and app", name: "Close OBS",              what: "Shut OBS down without freezing it",
      find: "quit exit" },
    { id: "replays",     group: "OBS and app", name: "Stream sets",            what: "Tonight's sets with their replay files",
      find: "slp games attach upload" },
    { id: "uploads",     group: "OBS and app", name: "LuckyStats uploads",     what: "Finish the tournament on LuckyStats",
      find: "finish collection" },
    { id: "device",      group: "Settings",    name: "This device",            what: "Size, following and locking, for this screen only", settings: "This device",
      find: "roomy compact text size touch lock follow tips next step" },
    { id: "bestof",      group: "Settings",    name: "Best-of rules",          what: "Bo3, Bo5 or Flex by round", settings: "The show",
      find: "format" },
    { id: "autorep",     group: "Settings",    name: "Auto-report",            what: "Start, score and report sets by itself", settings: "The show",
      find: "automatic countdown hands-off hands off by itself away name sets" },
    { id: "ourstream",   group: "Settings",    name: "Our stream on start.gg", what: "Marks loaded sets as on stream", settings: "The show",
      find: "twitch mark" },
    { id: "theme",       group: "Settings",    name: "Series and theme",       what: "Hundred Acres or Bair, and its look", settings: "The show",
      find: "colours logo switch" },
    { id: "statslook",   group: "Settings",    name: "Stats look",             what: "Layout, style and portraits", settings: "Stats popup", series: HA,
      find: "art colours" },
    { id: "statstable",  group: "Settings",    name: "Stats layouts",          what: "Which layouts Auto picks from", settings: "Stats popup", series: HA,
      find: "automatic" },
    { id: "statstime",   group: "Settings",    name: "Stats timing",           what: "How long it waits and stays up", settings: "Stats popup",
      find: "seconds delay automatic" },
    { id: "cliprule",    group: "Settings",    name: "What gets clipped",      what: "How good a combo has to be", settings: "Clips",
      find: "score kill grade automatic" },
    { id: "clipair",     group: "Settings",    name: "Clip playback settings", what: "What plays when clips are off air", settings: "Clips",
      find: "loop last 20" },
    { id: "obsconn",     group: "Settings",    name: "OBS connection",         what: "Address, password, and what's watched", settings: "OBS",
      find: "websocket port game audio" },
    { id: "scenes",      group: "Settings",    name: "Scene switcher",         what: "What changes on stream by itself", settings: "OBS", series: HA,
      find: "auto automatic overlay player camera cam between games multi several wii advanced scene" },
    { id: "accounts",    group: "Settings",    name: "Accounts and folders",   what: "start.gg, LuckyStats, replay folders", settings: "Accounts",
      find: "token key login log in password api slippi archive video" },
    { id: "wiinet",      group: "Settings",    name: "Wii network",            what: "The address to type into the Wii", settings: "Wii",
      find: "ip static cable switch" },
    { id: "sides",       group: "Settings",    name: "Side setups",            what: "More Wiis, each with its own set", settings: "Wii",
      find: "second wii tabs tracking station add folder nickname friendlies hands-off" },
    { id: "wiis",        group: "Settings",    name: "Wiis",                   what: "The app's own link to each Wii", settings: "Wii",
      find: "console ip mirror" },
    { id: "art",         group: "Settings",    name: "Art packs",              what: "Portraits and stage pictures", settings: "This PC",
      find: "download characters" },
    { id: "sources",     group: "Settings",    name: "OBS browser sources",    what: "Addresses to add in OBS", settings: "This PC",
      find: "url link" },
    { id: "hotkeys",     group: "Settings",    name: "Hotkeys",                what: "Keys that work from any window", settings: "This PC",
      find: "keyboard shortcuts" },
    { id: "phone",       group: "Settings",    name: "Open on another device", what: "Addresses for a phone or tablet", settings: "This PC",
      find: "url link ip tailscale" },
    { id: "machine",     group: "Settings",    name: "This machine",           what: "Files and versions", settings: "This PC",
      find: "players folder" },
  ];

  const KEYS = [
    { id: "sides",    name: "Swap sides" },
    { id: "ports",    name: "Swap ports" },
    { id: "detect",   name: "Detect ports" },
    { id: "start",    name: "Start" },
    { id: "report",   name: "Report" },
    { id: "stats",    name: "Stats" },
    { id: "clip",     name: "Save clip" },
    { id: "clrscore", name: "Clear score" },
    { id: "doubles",  name: "Doubles" },
    { id: "clrset",   name: "Clear set" },
    { id: "gameplay", name: "Gameplay", series: BAIR },
    { id: "playertv", name: "Player TV", series: BAIR },
    { id: "reload",   name: "Reload overlays" },
    { id: "handsoff", name: "Hands-off" },
    { id: "friendlies", name: "Friendlies", series: HA },
  ];

  /** A block as a page holds it. */
  const block = (id, col, opts) => ({ id, col, short: false, wide: false, pin: false, ...opts });
  const page = (id, name, follow, ...blocks) => ({ id, name, follow, blocks });

  const SHORT = { short: true };
  const WIDE = { wide: true };
  const PIN = { pin: true };

  const bracketPage = () => page("bracket", "Bracket", null, block("ops", 1), block("sets", 2), block("camera", 3));
  const prepPage = () => page("prep", "Prep", null, block("event", 1), block("obs", 1), block("casters", 2), block("bestof", 2), block("roster", 3));
  const wrapPage = () => page("wrap", "Wrap up", null, block("waiting", 1), block("replays", 1), block("uploads", 2), block("closeobs", 3));
  const keyRow = () => ["sides", "ports", "detect", "start", "report", "stats", "clip"];

  const SHIPPED = {
    [HA]: () => ({
      keys: keyRow(),
      pages: [
        page("live", "Live", "game",
          block("score", 1, PIN), block("upnext", 2), block("stats", 3), block("clips", 3, WIDE), block("ports", 1, SHORT), block("waiting", 1, SHORT),
          block("casters", 1, WIDE), block("camera", 2, WIDE), block("queue", 3, WIDE)),
        page("break", "Break", "report", block("queue", 1), block("casters", 1), block("camera", 2), block("score", 3, WIDE), block("upnext", 3)),
        bracketPage(), prepPage(), wrapPage(),
      ],
    }),
    [BAIR]: () => ({
      keys: keyRow(),
      pages: [
        page("live", "Live", "game",
          block("score", 1, PIN), block("channel", 1), block("upnext", 2), block("stats", 3), block("clips", 3, WIDE),
          block("ports", 1, SHORT), block("waiting", 1, SHORT), block("casters", 1, WIDE), block("camera", 2, WIDE), block("queue", 3, WIDE)),
        page("break", "Break", "report", block("channel", 1), block("soontv", 1), block("queue", 2), block("casters", 2),
          block("score", 3, WIDE), block("upnext", 3)),
        page("soon", "Soon", null,
          block("channel", 1, SHORT), block("soontv", 1), block("soonscreen", 2), block("soonlines", 2), block("sooncredits", 3), block("soonvideo", 3)),
        bracketPage(), prepPage(), wrapPage(),
      ],
    }),
  };

  /** The layout a series starts with, a fresh copy each time. */
  const shipped = (series) => SHIPPED[series]();

  /** Pages to add for someone with one job. */
  const HELPERS = [
    { name: "Clips desk",   what: "Save, play back and tune clips",             blocks: [block("clips", 1), block("queue", 2), block("cliprule", 3)] },
    { name: "Casters desk", what: "Who's on the mic, what's next, the bracket", blocks: [block("casters", 1), block("upnext", 2), block("camera", 3)] },
    { name: "Bracket desk", what: "Call and report sets beside the TOs",        blocks: [block("ops", 1), block("sets", 2), block("roster", 3)] },
    { name: "Crew battle",  what: "The scoreboard and both crews",              blocks: [block("score", 1, PIN), block("crew", 2), block("players", 3)] },
  ];

  const MAX_PAGES = 12;
  const MAX_COLUMNS = 4;
  const COLUMN_MIN = 350;
  const PAGE_NAME_MAX = 24;
  const MAX_ON_PAGE = 100;
  const FOLLOWS = ["game", "report"];
  const ID = /^[a-z0-9-]{1,40}$/;

  const isId = (v) => typeof v === "string" && ID.test(v);
  const repeated = (list) => list.find((v, i) => list.indexOf(v) !== i);

  function pageError(p) {
    if (!isId(p?.id)) return "A page has no usable id";
    const name = typeof p.name === "string" ? p.name.trim() : "";
    if (!name) return "Every page needs a name";
    if (name.length > PAGE_NAME_MAX) return `"${name}" is too long: a page's name is up to ${PAGE_NAME_MAX} letters`;
    if (p.follow != null && !FOLLOWS.includes(p.follow)) return `${name} can't open on "${p.follow}"`;
    if (!Array.isArray(p.blocks) || p.blocks.length > MAX_ON_PAGE) return `${name} has no usable list of blocks`;
    for (const b of p.blocks) {
      if (!isId(b?.id)) return `${name} has a block with no usable id`;
      if (!Number.isInteger(b.col) || b.col < 1 || b.col > MAX_COLUMNS) return `${name}: ${b.id} is in column ${b.col}, not 1 to ${MAX_COLUMNS}`;
    }
    const twice = repeated(p.blocks.map((b) => b.id));
    return twice ? `${name} has ${twice} on it twice` : null;
  }

  /** Why a layout can't be used, or null. */
  function layoutError(layout) {
    const { keys, pages } = layout ?? {};
    if (!Array.isArray(keys) || keys.length > MAX_ON_PAGE || !keys.every(isId)) return "The scoreboard's keys aren't a usable list";
    if (repeated(keys)) return `The scoreboard has the ${repeated(keys)} key twice`;
    if (!Array.isArray(pages) || !pages.length) return "The dock needs at least one page";
    if (pages.length > MAX_PAGES) return `The dock holds up to ${MAX_PAGES} pages`;
    for (const p of pages) {
      const error = pageError(p);
      if (error) return error;
    }
    if (repeated(pages.map((p) => p.id))) return "Two pages have the same id";
    const both = repeated(pages.map((p) => p.follow).filter(Boolean));
    if (both) return `Two pages open when ${both === "game" ? "a game starts" : "a set is reported"}: pick one`;
    return null;
  }

  /** A usable layout with only the fields a layout has. */
  const cleanLayout = ({ keys, pages }) => ({
    keys: [...keys],
    pages: pages.map((p) => ({
      id: p.id,
      name: p.name.trim(),
      follow: p.follow ?? null,
      blocks: p.blocks.map((b) => ({ id: b.id, col: b.col, short: !!b.short, wide: !!b.wide, pin: !!b.pin })),
    })),
  });

  /** How many columns a page this wide has. */
  const columnsFor = (width) => Math.min(MAX_COLUMNS, Math.max(1, Math.floor(width / COLUMN_MIN)));

  const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  /** Whether every word of a search is somewhere in the text: any order, any case, accents aside. */
  function matches(text, query) {
    const hay = plain(text);
    return plain(query).split(/\s+/).every((word) => hay.includes(word));
  }

  /** With nobody on the scoreboard and hands-off on: its state, in words. */
  const HANDS = {
    idle: "Hands-off is on. The next set is named when its first game starts.",
    naming: "Working out which set this is.",
    unsure: "Which set is this? Tap it at the top.",
    friendly: "Friendlies, so they aren't scored.",
    before: "Games aren't scored until you press Start tournament, at the top. A set you load is.",
  };

  /**
   * What to do now, in one line.
   * @param {object} s
   * @param {{ winner: string|null, empty: string[] }|null} s.crew — empty: the crews with nobody in
   * @param {boolean} s.event       an event is loaded
   * @param {boolean} s.named       someone is on the scoreboard
   * @param {boolean} s.fromStartgg the set came from start.gg
   * @param {boolean} s.canStart    start.gg has it waiting
   * @param {boolean} s.canReport
   * @param {boolean} s.auto        Auto-report is on: it starts and reports sets
   * @param {boolean} s.counting    its countdown is running
   * @param {boolean} s.reported    start.gg has the result
   * @param {boolean} s.won         by its best-of
   * @param {boolean} s.unruled     no best-of to say when it's won, and one side is ahead
   * @param {boolean} s.live        a game is running
   * @param {boolean} s.guessed     its ports were matched by position alone
   * @param {{ state: string, down: string|null, hold: string|null, retrying: object|null }|null} s.hands
   *   hands-off sets, while it's on (lib/hands-off/ snapshot())
   * @returns {{ text: string, press?: string, open?: string }} press: the scoreboard key to
   *   press; open: the block it's done in
   */
  function nextStep(s) {
    if (s.crew) {
      if (s.crew.winner) return { text: `${s.crew.winner} wins the crew battle.`, open: "crew" };
      if (s.crew.empty.length) return { text: `Send in a player for ${s.crew.empty.join(" and ")}.`, open: "crew" };
      return { text: s.live ? "Game on. The stocks come off by themselves when it ends." : "Waiting for the next game. − and + fix the stocks." };
    }
    if (s.friendlies && !s.named) return { text: "" }; // the line under the header says it
    const hands = s.hands ?? {};
    if (hands.state === "asking") return { text: "Is it still this set? Answer at the top." };
    if (!s.named) {
      if (HANDS[hands.state]) return { text: HANDS[hands.state] };
      if (hands.state === "down") return { text: `${hands.down}.` };
      return s.event ? { text: "Pick the next set from Up next.", open: "upnext" }
        : { text: "Load tonight's event to see its sets.", open: "event" };
    }
    if (s.counting) return { text: "Reporting by itself. Cancel is at the top." };
    if (hands.state === "done") return { text: "Over. The scoreboard clears by itself after the stats, or when a game starts." };
    if (s.reported) return { text: "Reported. Pick the next set from Up next.", open: "upnext" };
    if (s.won && !s.fromStartgg) return { text: "The set is over. Nothing to report: it was typed in.", open: "upnext" };
    if (s.won && !s.canReport) return { text: "The set is over, but it can't be reported yet." };
    if (s.won && hands.retrying) return { text: "It couldn't be reported. Trying again every minute." };
    if (s.won) return { text: "The set is over. Send it to start.gg.", press: "report" };
    // No key lit: only the operator can see whether the guess is right.
    if (s.live && s.guessed) return { text: "Game on, but the ports are a guess. Wrong? Press Swap ports." };
    if (s.canStart && !s.auto) return { text: "Press Start when the players sit down.", press: "start" };
    if (s.live) return { text: "Game on. The score changes by itself when it ends." };
    if (s.unruled && s.canReport) return { text: "Press Report once the set is over.", press: "report" };
    return { text: "Waiting for the next game. − and + fix a wrong score." };
  }

  const Blocks = {
    BLOCKS, KEYS, HELPERS, SERIES: Object.keys(SHIPPED), MAX_PAGES, MAX_COLUMNS, PAGE_NAME_MAX,
    block, shipped, layoutError, cleanLayout, columnsFor, matches, nextStep,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Blocks;
  else root.Blocks = Blocks;
})(typeof window !== "undefined" ? window : globalThis);
