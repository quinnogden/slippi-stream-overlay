/**
 * game-switch.js — which of the game's two pictures and sounds Bair puts out:
 * the Slippi mirror during a game, the capture card between games.
 *
 * The mirror's window stays open and black with no game on, so it can't just
 * lie over the card. The OBS script (app/scripts/bair-obs.js --game-card)
 * puts the card over the mirror in the gameplay's tube and the clip feed, and
 * this turns the card on and off. The mirror is never hidden: OBS unhooks a
 * game capture that shows nowhere, and hooking it again takes seconds.
 *
 * The sound follows the picture. The mirror's comes with its capture, which
 * "Bair Audio" holds too, off the frame, so it's on every channel; it's silent
 * with no game on. The card's is an input of its own (--card-audio: a capture
 * card's sound is a separate device in Windows), turned on and off in "Bair
 * Audio". Items are switched, never mutes: the mixer's are the operator's.
 *
 * The mirror goes on once a game is live and it has a picture, and comes off
 * when the game is over and it has gone black (END_MAX_MS at the latest: the
 * mirror runs behind the .slp, so the end is still to be seen when the file
 * says so). A mirror black for GONE_MS mid-game gives way to the card. If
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

const GAMEPLAY = CHANNELS.find((c) => c.id === "gameplay").scene;

const LOOK_MS = 500;
const GONE_MS = 2000;
const END_MAX_MS = 4000;
const QUIET_MS = 20000;

/**
 * @param {{ obs, source, series?, inputs: (collection: string|null) => { mirror?: string, card?: string, cardAudio?: string },
 *           now?: () => number, log? }} opts — source: game-source.js; inputs: the names the OBS script was given
 */
function createGameSwitch({ obs, source, inputs, series = null, now = Date.now, log = console }) {
  const on = () => !series || series.isBair();
  let collection = null;
  let playing = false;      // between a game's start and its end
  let endedAt = null;       // over, and the mirror still showing its last moments
  let showing = "card";
  let darkSince = null;     // the mirror has had no picture since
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

  async function send() {
    const { card, cardAudio } = inputs(collection);
    if (!on() || !card) return;
    const up = showing === "card";
    let problem = null;
    for (const [scene, name] of [[GAMEPLAY, card], [FEED_NAMES.feed, card], [AUDIO, cardAudio]]) {
      if (!name) continue;
      const r = await obs.setSceneItemsEnabled(scene, { [name]: up });
      if (!r.ok && !/not connected/i.test(r.error ?? "")) problem = `"${name}" in "${scene}": ${r.error}`;
    }
    if (problem && problem !== lastWarn) log.warn(`[bair] couldn't switch the game's source, ${problem}`);
    lastWarn = problem;
  }
  /** One at a time, each saying what's wanted by then: a slow OBS never ends on the older one. */
  const apply = () => (sending = sending.then(send).catch((e) => log.warn(`[bair] ${e.message}`)));

  function show(which) {
    if (which === showing) return;
    showing = which;
    if (inputs(collection).card) log.log(`[bair] The game: ${which === "card" ? "the capture card" : "the Slippi mirror"}`);
    apply();
  }

  /** One look at the mirror while a game is on or just over. */
  async function look() {
    if (looking || (!playing && endedAt === null)) return;
    if (!on()) { endedAt = null; showing = "card"; return; }
    looking = true;
    try {
      const { mirror } = inputs(collection);
      // A capture with no picture at all has OBS refuse the screenshot: black too.
      const r = mirror ? await obs.sourcePicture(mirror) : { ok: false };
      const picture = r.ok && r.level >= DARK_LEVEL;
      const t = now();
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
      else if (picture) show("mirror");
      else if (t - darkSince >= GONE_MS) show("card");
    } finally {
      looking = false;
    }
  }

  /** Say what's on now: a connect, another scene collection, or the series switched to Bair. */
  async function sync() {
    if (!on()) return;
    const r = await obs.collection();
    if (r.ok) collection = r.name;
    await apply();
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
    /** The input the game's sound is on now, for OBS's health; null when it's not this module's to say. */
    audioInput() {
      const { mirror, card, cardAudio } = inputs(collection);
      return on() && card ? (showing === "card" ? cardAudio : mirror) ?? null : null;
    },
    /** Hear { live, over }: a game started, stopped growing or went on; `over` once it has ended and left the screen. */
    onChange(fn) { listeners.push(fn); },
  };
}

module.exports = { createGameSwitch, GONE_MS, END_MAX_MS, QUIET_MS };
