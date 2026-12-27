/**
 * manage.js — the operator's side of the setups (setups.js): adding, changing
 * and taking off a Wii (the one switch each has in the dock: use()), which tab the dock has open, and the picture of them all
 * the dock and the Stream Deck draw (`setups`, on /dock).
 *
 * A Wii is known by its nickname: its folder is named after it, by the Launcher
 * and by the app's own link alike (console/wii-link.js, which writes each Wii's
 * games to the folder of the setup with its nickname), and so is its mirror's
 * window. So two setups never share one. Removing a Wii deletes nothing.
 *
 * Another Wii can't run beside Bair Necessities, which is made for one: the
 * others are set aside, and are back with Hundred Acres.
 */

const fs = require("fs");
const path = require("path");
const { MAIN, SIDES } = require("./setups");
const { addSide, stopSide } = require("./create-setup");
const { folderName } = require("../console/wii-link");

const NAME_MAX = 20;
const STATION_MAX = 999;
const LOOK_MS = 1000;

const no = (error, more = {}) => ({ ok: false, error, ...more });
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const nickOf = (folder) => path.basename(path.resolve(folder));

/**
 * @param {object} shared — create-setup.js's, with `setups`, `config`, `channel`, `series` and `refresh`
 * @param {{ wiiLink?: object, wiiNetwork?: object, mirrors?: object, players?: object, onAir?: object, bairGame?: { ready: () => boolean|null }, log?: Function }} [deps] — onAir: on-air.js; players: console/players.js; bairGame: bair/game-switch.js
 */
function createManage(shared, { wiiLink = null, wiiNetwork = null, mirrors = null, players = null, onAir = null, scenes = null, bairGame = null, log = (m) => console.log(`[setups] ${m}`) } = {}) {
  const { setups, config, series, channel } = shared;
  const folderOf = (s) => s.folder ?? config.SLP_FOLDER;
  /** Every Wii there is, running or set aside. */
  const known = () => [...setups.all(), ...setups.aside];

  /** Why no other Wii can run now, or null. */
  function blocked() {
    if (series?.isBair()) return "Bair Necessities runs one Wii: switch to Hundred Acres first";
    return null;
  }

  // ── What's asked for ──────────────────────────────────────────────────────

  /** The Wii that already has this folder, or its nickname. */
  const holding = (folder, but = null) => known().find((s) => s.id !== but && (same(folderOf(s), folder) || nickOf(folderOf(s)).toLowerCase() === nickOf(folder).toLowerCase()));

  function folderError(folder, but) {
    if (typeof folder !== "string" || !path.isAbsolute(folder.trim())) return "Pick the folder that Wii's games go to";
    const has = holding(folder.trim(), but);
    if (has) return same(folderOf(has), folder.trim()) ? `${has.name} already reads that folder` : `${has.name} is called ${nickOf(folder)} too: give each Wii its own nickname`;
    if (!fs.existsSync(folder.trim())) return "That folder isn't there yet: connect the Wii first (Settings, Wii, Wiis, or the Slippi Launcher), and it's made";
    return null;
  }

  function nameError(name, but) {
    if (typeof name !== "string" || !name.trim()) return "It needs a name";
    return known().some((s) => s.id !== but && s.name.toLowerCase() === name.trim().toLowerCase()) ? `There's already a ${name.trim()}` : null;
  }

  const stationError = (n, but) => {
    if (n === null) return null;
    if (!Number.isInteger(n) || n < 1 || n > STATION_MAX) return `A station is a number from 1 to ${STATION_MAX}`;
    const has = known().find((s) => s.id !== but && s.station === n);
    return has ? `${has.name} is station ${n}` : null;
  };

  function saved() {
    setups.save();
    setups.emit("changed");
    shared.refresh();
    return { ok: true };
  }

  /** What's on a scoreboard that nobody has reported, as a sentence's start, or null. */
  function unreported(sb) {
    const names = namesOf(sb).filter(Boolean);
    if (sb.reported || !(names.length || sb.games.length)) return null;
    return `${names.join(" vs ") || "Games with no name"} ${names.length ? "is" : "are"}`;
  }

  /** Bair has one Wii, and it's the one on stream. */
  function followMain() {
    if (!setups.main.tracking) setups.main.setTracking(true);
  }

  // ── Changes ───────────────────────────────────────────────────────────────

  function add({ folder, name, station = null } = {}) {
    const free = SIDES.filter((id) => !known().some((s) => s.id === id));
    const why = blocked() ?? (free.length ? null : `That's all four: Main and ${SIDES.length} more`) ?? folderError(folder, null) ?? stationError(station, null);
    if (why) return no(why);
    const nick = nickOf(folder.trim());
    const called = String(name ?? "").trim().slice(0, NAME_MAX) || nick.charAt(0).toUpperCase() + nick.slice(1, NAME_MAX);
    const taken = nameError(called, null);
    if (taken) return no(taken);
    const id = free.find((x) => x === nick.toLowerCase()) ?? free[0];
    const setup = addSide({ id, name: called, folder: folder.trim(), station, tracking: true }, shared);
    // Like the one already here, unless it can't be on now.
    setup.handsOff.setOn(setups.main.handsOff.snapshot().on);
    log(`${setup.name} added: ${setup.folder}`);
    return { ...saved(), id };
  }

  /** Why OBS can't show our own player's picture of it yet, or null. Bair's scenes have sources of their own. */
  function noSource(s) {
    if (series?.isBair()) return bairGame?.ready() === false ? "Bair's scenes in OBS have no source for it yet (run app/scripts/bair-obs.js again)" : null;
    return onAir?.ownReady(s) === false ? "OBS has no source for it yet (run app/scripts/side-setup-obs.js again)" : null;
  }

  /** Why this Wii can't have our own player (`on`), or the mirror, now: { error, confirm? }, or null. */
  function playerError(s, on, sure) {
    const live = setups.onStream.includes(s) && s.state.currentGameState;
    if (on) {
      const why = !players?.configured() ? "Our own player isn't set up on this PC (WII_PLAYER in app/config.local.js)"
        : players.why() ?? noSource(s);
      if (why) return { error: why };
      // Bair has the capture card over it until there's a picture.
      return live && !sure && !series?.isBair() ? { error: `${s.name} is on stream with a game on, and its picture goes black while the player catches up: up to 20 seconds, late in a game`, confirm: true } : null;
    }
    const shut = mirrors?.isOpen(nickOf(folderOf(s) ?? "")) === false;
    return setups.onStream.includes(s) && shut && !sure ? { error: `${s.name} is on stream and its mirror isn't open, so its picture would be black: press Mirror in the Slippi Launcher first`, confirm: true } : null;
  }

  /** `tracking: false` is a friendlies setup; `player`, whether our own player draws its games. `sure`: the operator has been told what comes off its scoreboard, or off the stream. */
  function update({ id, name, folder, station, tracking, player, sure = false } = {}) {
    const s = setups.get(id);
    if (!s) return no("There's no such Wii");
    const why = (name === undefined ? null : id === MAIN ? "Main keeps its name" : nameError(name, id))
      ?? (folder === undefined ? null : id === MAIN ? "Main's folder is SLP_FOLDER, in Accounts and folders" : folderError(folder, id))
      ?? (station === undefined ? null : stationError(station, id))
      ?? (tracking === false && series?.isBair() ? "Bair Necessities has no friendlies look: switch to Hundred Acres first" : null);
    if (why) return no(why);
    const refused = player !== undefined && player !== s.player ? playerError(s, player, sure) : null;
    if (refused) return no(refused.error, refused.confirm ? { confirm: true } : {});
    if (tracking === false && s.tracking && !sure) {
      const sb = s.store.scoreboard();
      const on = s.autoReport.willReport(sb) ? null : unreported(sb);
      if (on) return no(`${on} on ${s.name}'s scoreboard, not reported`, { confirm: true });
    }
    if (name !== undefined) s.name = name.trim().slice(0, NAME_MAX);
    if (folder !== undefined) s.folder = folder.trim();
    if (station !== undefined) s.station = station;
    if (player !== undefined && player !== s.player) {
      s.player = player;
      log(`${s.name}: ${player ? "our own player draws its games" : "the Slippi mirror draws its games"}`);
    }
    if (tracking !== undefined && tracking !== s.tracking) {
      s.setTracking(tracking);
      log(`${s.name}: ${tracking ? "following its games again" : "a friendlies setup, its games are ignored"}`);
    }
    return saved();
  }

  /** `sure`: the operator has been told what's on its scoreboard. */
  function remove({ id, sure = false } = {}) {
    const s = setups.get(id);
    if (!s) return no("There's no such Wii");
    if (id === MAIN) return no("Main can't be removed");
    if (setups.onStream.includes(s)) return no(`${s.name} is on stream: put another on first`);
    if (onAir?.snapshot().changing === id) return no(`${s.name} is going on stream`);
    const sb = s.store.scoreboard();
    const on = sure ? null : unreported(sb);
    if (on) return no(`${on} on ${s.name}'s scoreboard`, { confirm: true });
    s.store.clearSet();
    // Games waiting for a name, and sets still to be reported, outlive the Wii they were on.
    const waiting = s.handsOff.handOver();
    setups.main.handsOff.takeIn(waiting);
    if (waiting.length) log(`${waiting.length} waiting on ${s.name}: on Main's list now`);
    stopSide(setups.remove(id).setup);
    log(`${s.name} removed. Its replays stay in ${s.folder}`);
    return saved();
  }

  // ── The dock's Wiis: one switch each ─────────────────────────────────────

  /** The setup that's the Wii with this nickname, running or set aside, or null. */
  function setupOf(nick) {
    const s = nick ? known().find((x) => folderOf(x) && [nick, folderName(nick)].some((n) => nickOf(folderOf(x)).toLowerCase() === n.toLowerCase())) : null;
    return s ? { id: s.id, name: s.name, folder: folderOf(s) } : null;
  }

  const nameOf = (id) => setups.get(id)?.name ?? "It";

  /** Our own player on for a Wii in use: null, or { error, confirm? } when it can't be. A PC with no player has nothing to turn on. */
  function drawnByUs(id, sure) {
    const s = setups.get(id);
    if (!s || s.player || !players?.configured()) return null;
    const r = update({ id, player: true, sure });
    return r.ok ? null : r;
  }

  /**
   * A Wii in use, or not. In use: connected, with a scoreboard (Main's, when Main
   * has no Wii in use; otherwise one of its own) and our own player drawing it.
   * Not: its side setup taken off, and the Wii let go.
   *
   * @param {{ key?: string, mac?: string, id?: string, folder?: string, on?: boolean, sure?: boolean }} o —
   *        key, mac: a Wii of the link's; id: a setup with no Wii about; folder: a Launcher's folder, with the link off
   */
  function use({ key = null, mac = null, id = null, folder = null, on = true, sure = false } = {}) {
    const linked = !!wiiLink?.enabled();
    const wii = linked && (key || mac) ? wiiLink.find({ key, mac }) : null;
    if (!wii && (key || mac)) return no(linked ? "That Wii isn't on the network any more" : "The Slippi Launcher has the Wiis");
    const its = wii ? setupOf(wii.nick) : setups.get(id);

    if (!on) {
      if (its?.id === MAIN) {
        if (!wii) return no("Main can't be taken off");
        const s = setups.main;
        if (setups.onStream.includes(s) && s.state.currentGameState && !sure) return no("Main is on stream with a game on, and its picture would go black", { confirm: true });
      } else if (its) {
        const r = remove({ id: its.id, sure });
        if (!r.ok) return r;
      }
      if (wii?.key) wiiLink.disconnect(wii.key);
      return { ok: true };
    }

    if (!wii) return folder && !linked ? add({ folder }) : no("There's no such Wii");
    if (!wii.nick) return no("Its name isn't known yet: give it a few seconds to connect");
    if (its) {
      if (!setups.get(its.id)) return no(blocked() ?? `${its.name} is set aside`);
      const r = drawnByUs(its.id, sure);
      if (r?.confirm) return r;
      wiiLink.connect(wii);
      return { ok: true, id: its.id, ...(r && { warning: r.error }) };
    }
    const asMain = !wiiLink.hasMain();
    const why = asMain ? null : blocked() ?? (known().length > SIDES.length ? `That's all four: Main and ${SIDES.length} more` : null);
    if (why) return no(why);
    const c = wiiLink.connect(wii);
    if (!c.ok) return c;
    const to = wiiLink.folder(c.key);
    const r = asMain ? shared.settings.save({ SLP_FOLDER: to }) : add({ folder: to });
    if (!r.ok) { wiiLink.disconnect(c.key); return r; }
    const at = asMain ? MAIN : r.id;
    if (asMain) log(`${wii.nick} is Main`);
    const drawn = drawnByUs(at, true);
    return { ok: true, id: at, ...(drawn && { warning: `${nameOf(at)} has no picture yet: ${drawn.error}` }) };
  }

  /**
   * Who connects to the Wiis: this app, with our own player drawing them, or the
   * Slippi Launcher, with its mirror (a way back on the night).
   */
  function setLink(on, sure = false) {
    if (!wiiLink) return no("The Wii link isn't running");
    const turn = players?.configured() ? setups.all().filter((s) => s.player !== on) : [];
    if (!sure) {
      const ask = turn.map((s) => playerError(s, on, false)).find((r) => r?.confirm);
      if (ask) return no(ask.error, { confirm: true });
    }
    wiiLink.setEnabled(on);
    const failed = turn.map((s) => update({ id: s.id, player: on, sure: true })).filter((r) => !r.ok).map((r) => r.error);
    return { ok: true, ...(failed.length && { warning: failed[0] }) };
  }

  function open(id) {
    const r = setups.setOpen(id);
    if (r.ok && !r.already) shared.refresh();
    return r;
  }

  // ── Start, and Bair ───────────────────────────────────────────────────────

  const settingsOf = ({ id, name, folder, station, tracking, player }) => ({ id, name, folder, station, tracking, player });

  /** The Wiis as they were left (setups.read()): which is on air, and which tab is open. */
  function start(was) {
    const why = was.sides.length ? blocked() : null;
    if (why) {
      setups.aside = was.sides;
      log(`${was.sides.map((s) => s.name).join(", ")} not started: ${why}`);
    } else {
      for (const side of was.sides) addSide(side, shared);
      if (setups.get(was.onAir)) setups.setOnAir(was.onAir, was.beside.filter((id) => setups.get(id)), was.camera);
      if (setups.get(was.open)) setups.setOpen(was.open);
    }
    if (series?.isBair()) followMain();
    setInterval(look, LOOK_MS).unref();
    publish();
  }

  series?.onChange(() => {
    if (series.isBair()) {
      const sides = setups.all().filter((s) => s.id !== MAIN);
      setups.setOnAir(MAIN);
      setups.setOpen(MAIN);
      setups.aside.push(...sides.map(settingsOf));
      for (const s of sides) stopSide(setups.remove(s.id).setup);
      followMain();
    } else if (!blocked()) {
      for (const side of setups.aside.splice(0)) addSide(side, shared);
    }
    saved();
  });

  // ── The picture ───────────────────────────────────────────────────────────

  const namesOf = (sb) => sb.sides.map((x) => x.teamName || x.players.map((p) => p.tag).filter(Boolean).join(" / "));

  function rowOf(s) {
    const sb = s.store.scoreboard();
    const nick = folderOf(s) ? nickOf(folderOf(s)) : null;
    const names = namesOf(sb);
    const hands = s.handsOff.snapshot();
    return {
      id: s.id, name: s.name, folder: folderOf(s) ?? null, nick, station: s.station, tracking: s.tracking,
      missing: !s.source.getStatus().connected,
      live: !!s.state.currentGameState,
      mirror: nick ? (onAir?.mirrorOpen ? onAir.mirrorOpen(s) : mirrors?.isOpen(nick) ?? null) : null,
      ...(players?.configured() || s.player ? { player: players?.of(s) ?? { on: true, up: false, why: null } } : {}),
      // A Wii only calls out on the network while nothing is connected to it.
      unconnected: !!nick && !!wiiNetwork?.wiis().some((w) => w.heard && String(w.nick ?? "").toLowerCase() === nick.toLowerCase()),
      handsOff: hands.on, waiting: hands.waiting.length,
      set: names.some(Boolean) || sb.games.length || sb.setId ? {
        setId: sb.setId, round: sb.round, names, score: sb.sides.map((x) => x.score), crew: !!sb.crew,
        won: sb.isWon, reported: !!sb.reported, reportable: s.store.reportable().ok,
      } : null,
    };
  }

  /** Whether start.gg shows sets being played, or over: the tournament has begun, whatever the operator has pressed. */
  const running = () => !!shared.event?.groups().some((g) => Object.values(g.graph?.sets ?? {}).some((s) => !s.preview && (s.state === "live" || s.state === "done")));

  const view = () => ({
    tournament: { loaded: !!setups.main.store.tournament().eventSlug, started: setups.begun, running: running() },
    onAir: setups.onAir.id, beside: setups.beside.map((s) => s.id), camera: setups.camera, ...(onAir ? { air: onAir.snapshot() } : {}), ...(scenes ? { auto: scenes.snapshot() } : {}), open: setups.open.id, room: SIDES.length - known().length + 1, blocked: blocked(),
    setups: setups.all().map(rowOf), aside: setups.aside.map((s) => s.name),
  });

  let sent = null;
  function publish() {
    const v = view();
    const json = JSON.stringify(v);
    if (json === sent) return;
    sent = json;
    channel.emit("setups_state", v);
  }

  let due = false;
  /** At the end of this tick, after the scoreboard's own patch. */
  function soon() {
    if (due) return;
    due = true;
    setImmediate(() => { due = false; look(); });
  }
  function look() {
    try { publish(); } catch (err) { log(`Telling the dock failed: ${err?.stack ?? err}`); }
  }
  for (const event of ["changed", "open", "on-air", "begun"]) setups.on(event, soon);
  setups.onEach("change", (_s, { keys }) => { if (keys.includes("scoreboard")) soon(); });

  return {
    view, add, update, remove, open, start, publish,
    /** The nickname of a Wii: what its folder is called, and its mirror's window. */
    nickOf: (s) => (folderOf(s) ? nickOf(folderOf(s)) : null),
    setupOf, use, setLink,
    /** The other Wii that reads this folder, or is called the same: Main can't have it. */
    mainFolderError: (folder) => { const s = folder ? holding(String(folder), MAIN) : null; return s ? `${s.name} is that Wii: pick another folder for Main` : null; },
  };
}

module.exports = { createManage };
