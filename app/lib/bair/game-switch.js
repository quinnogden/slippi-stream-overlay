/**
 * game-switch.js — which of the game's pictures and sounds Bair puts out: the
 * game as this PC draws it during a game, the capture card between games.
 *
 * What draws it is Main's own setting (`uses()`, setups.js `player`): our own
 * player (console/players.js), or the Slippi Launcher's mirror. The one that
 * isn't used is off everywhere, or both would be heard. A collection the OBS
 * script hasn't given the player's sources (ready()) has the mirror.
 *
 * Both are black with no game on, so neither can just lie over the card. The
 * OBS script (app/scripts/bair-obs.js --game-card) puts the card over them in
 * the gameplay's tube and the clip feed, and this turns the card on and off.
 * The one in use is never hidden: OBS unhooks a game capture that shows
 * nowhere, and hooking it again takes seconds.
 *
 * The sound follows the picture. The mirror's comes with its capture, which
 * "Part · Sound" holds too, off the frame, so it's on every channel; the player's
 * is an input of its own there. Both are silent with no game on. The card's is
 * an input of its own (--card-audio: a capture card's sound is a separate
 * device in Windows), turned on and off in "Part · Sound". Items are switched,
 * never mutes: the mixer's are the operator's. The clip feed records the sound
 * of the one in use.
 *
 * The card goes off once a game is live and there's a picture of it, and comes
 * back when the game is over and has left the picture (END_MAX_MS at the
 * latest: both run behind the .slp, so the end is still to be seen when the
 * file says so). The mirror goes black then. The player ends with its game, and
 * OBS holds its last picture for HOLD_MS after: the card goes over that, never
 * over black. A picture gone for GONE_MS mid-game gives way to the card. If
 * the app or OBS's connection dies, whichever is on is still the game.
 *
 * `live()` is a game being played: a file that has stopped growing for
 * QUIET_MS isn't (a pause, or a Wii reset, which writes no game end), until
 * it grows again.
 *
 * With Hundred Acres on (lib/series.js), or no --game-card, it asks OBS nothing.
 */
"use strict";

const { AUDIO, CHANNELS } = require("./scenes");
const { NAMES: FEED_NAMES } = require("../clips/feed");
const { DARK_LEVEL } = require("../picture-watch");
const { aimSource, HOLD_MS } = require("../console/players");

const GAMEPLAY = CHANNELS.find((c) => c.id === "gameplay").scene;

const LOOK_MS = 500;
const GONE_MS = 2000;
const END_MAX_MS = 4000;
const QUIET_MS = 20000;

/**
 * @param {{ obs, source, series?, inputs: (collection: string|null) => { mirror?: string, card?: string, cardAudio?: string, player?: string, playerSound?: string, clipAudio?: string },
 *           uses?: () => boolean, nick?: () => string|null, overAt?: () => number|null, changed?: () => void, now?: () => number, log? }} opts —
 *        source: game-source.js; inputs: the names the OBS scripts were given (clipAudio: the clip feed's sound with the mirror);
 *        uses: Main is drawn by our own player; nick: Main's nickname; overAt: when its player last ended (players.js);
 *        changed: ready() may say something else now
 */
function createGameSwitch({ obs, source, inputs, series = null, uses = () => false, nick = () => null, overAt = () => null, changed = () => {}, now = Date.now, log = console }) {
  const on = () => !series || series.isBair();
  let collection = null;
  let playing = false;      // between a game's start and its end
  let endedAt = null;       // over, and its last moments still showing
  let showing = "card";     // or "game"
  let darkSince = null;     // the game has had no picture since
  let fed = null;           // the clip feed's sound, as last set
  let wasReady = null;
  let looking = false;
  let saidLive = false;
  let sending = Promise.resolve();
  let lastWarn = null;
  const listeners = [];

  const live = () => playing && source.quietMs() < QUIET_MS;
  const tell = (over = false) => {
    saidLive = live();
    for (const fn of listeners) {
      try { fn({ live: saidLive, over }); } catch (err) { log.error("[bair] a game listener threw:", err); }
    }
  };

  /** Whether OBS has our own player's sources here, and whether they're the ones in use. */
  const has = (n) => Boolean(n.card && n.player && n.playerSound);
  const own = (n) => has(n) && uses();

  async function send() {
    const n = inputs(collection);
    if (!on() || !n.card) return;
    const up = showing === "card", ours = own(n);
    const want = [[GAMEPLAY, n.card, up], [FEED_NAMES.feed, n.card, up], [AUDIO, n.cardAudio, up]];
    if (has(n)) {
      const player = [[GAMEPLAY, n.player, ours], [FEED_NAMES.feed, n.player, ours], [AUDIO, n.playerSound, ours]];
      const mirror = [GAMEPLAY, FEED_NAMES.feed, AUDIO].map((scene) => [scene, n.mirror, !ours]);
      want.push(...(ours ? [...player, ...mirror] : [...mirror, ...player])); // on before off
    }
    let problem = null;
    for (const [scene, name, enabled] of want) {
      if (!name) continue;
      const r = await obs.setSceneItemsEnabled(scene, { [name]: enabled });
      if (!r.ok && !/not connected/i.test(r.error ?? "")) problem = `"${name}" in "${scene}": ${r.error}`;
    }
    const heard = ours ? n.playerSound : n.clipAudio ?? n.mirror;
    if (has(n) && heard !== fed) {
      const r = await obs.setFeedAudio(heard);
      if (r.ok) fed = heard;
      else if (!/not connected/i.test(r.error ?? "")) problem = `the clip feed's sound: ${r.error}`;
    }
    if (problem && problem !== lastWarn) log.warn(`[bair] couldn't switch the game's source, ${problem}`);
    lastWarn = problem;
  }
  /** One at a time, each saying what's wanted by then: a slow OBS never ends on the older one. */
  const apply = () => (sending = sending.then(send).catch((e) => log.warn(`[bair] ${e.message}`)));

  function show(which) {
    if (which === showing) return;
    showing = which;
    const n = inputs(collection);
    if (n.card) log.log(`[bair] The game: ${which === "card" ? "the capture card" : own(n) ? "our own player" : "the Slippi mirror"}`);
    apply();
  }

  /** One look at the game's picture while a game is on or just over. */
  async function look() {
    if (looking || (!playing && endedAt === null)) return;
    if (!on()) { endedAt = null; showing = "card"; return; }
    looking = true;
    try {
      const n = inputs(collection), ours = own(n);
      const name = ours ? n.player : n.mirror;
      // A capture with no picture at all has OBS refuse the screenshot: black too.
      const r = name ? await obs.sourcePicture(name) : { ok: false };
      const t = now(), over = ours ? overAt() : null;
      // What OBS holds of a player that has ended is the last game's, not this one's.
      const held = over !== null && t - over < HOLD_MS;
      const picture = r.ok && r.level >= DARK_LEVEL && !held;
      darkSince = picture ? null : darkSince ?? t;
      if (endedAt !== null) {
        if (picture && t - endedAt < END_MAX_MS) return;
        endedAt = null;
        show("card");
        tell(true);
        return;
      }
      if (!playing) return;
      if (live() !== saidLive) tell();
      if (!live()) show("card");
      else if (picture) show("game");
      else if (t - darkSince >= GONE_MS) show("card");
    } finally {
      looking = false;
    }
  }

  /** Whether OBS has our own player's sources in the collection it has open; null when that isn't known. */
  const ready = () => (collection === null ? null : has(inputs(collection)));

  /** Say what's on now: a connect, another scene collection, the series switched to Bair, Main's settings, or a script run again. */
  async function sync() {
    if (!on()) return;
    const r = await obs.collection();
    if (r.ok) collection = r.name;
    const n = inputs(collection), wii = nick();
    for (const input of own(n) && wii ? [n.player, n.playerSound] : []) {
      const a = await aimSource(obs, input, wii);
      if (a.changed) log.log(`[bair] "${input}" takes ${wii}'s player`);
      else if (!a.ok && !/not connected/i.test(a.error ?? "")) log.warn(`[bair] couldn't point "${input}" at ${wii}'s player: ${a.error}`);
    }
    fed = null;
    await apply();
    if (ready() !== wasReady) { wasReady = ready(); changed(); }
  }

  return {
    start() {
      source.on("game-start", () => { playing = true; endedAt = null; darkSince = null; tell(); });
      source.on("game-end", () => { playing = false; endedAt = now(); });
      obs.onConnected(() => { sync().catch((e) => log.warn(`[bair] ${e.message}`)); });
      setInterval(() => { look().catch((e) => log.warn(`[bair] ${e.message}`)); }, LOOK_MS).unref?.();
    },
    look,
    sync,
    live,
    ready,
    /** Our own player's picture in OBS while it's the one in use, or null. */
    ownPicture() {
      const n = on() ? inputs(collection) : {};
      return own(n) ? n.player : null;
    },
    /** The input the game's sound is on now, for OBS's health; null when it's not this module's to say. */
    audioInput() {
      const n = inputs(collection);
      return on() && n.card ? (showing === "card" ? n.cardAudio : own(n) ? n.playerSound : n.mirror) ?? null : null;
    },
    /** Hear { live, over }: a game started, stopped growing or went on; `over` once it has ended and left the screen. */
    onChange(fn) { listeners.push(fn); },
  };
}

module.exports = { createGameSwitch, GONE_MS, END_MAX_MS, QUIET_MS };
