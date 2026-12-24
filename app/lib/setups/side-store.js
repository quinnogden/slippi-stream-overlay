/**
 * SideStore — the scoreboard of a setup that isn't Main (lib/setups/setups.js).
 *
 * Its set, its stats and its popup are its own. The rest of what a store holds
 * belongs to the whole stream — the tournament, the casters, the bracket and
 * its camera, the stats popup's settings, the best-of rules — so those are
 * Main's: read from Main, written to Main, and a change to one is announced by
 * both stores, whichever it was made through. Everything that takes a store
 * works on either without asking which it has.
 *
 * Only its set is saved (persist.js, live-state-<id>.json): Main saves the rest.
 */

const { ScoreboardStore, STATE_VERSION } = require("../scoreboard/store");

/** The sections that are Main's, and the fields the store keeps them in. */
const SHARED = ["tournament", "casters", "view", "bracket", "bracketShot", "statsConfig", "setRules"];
const FIELDS = ["_tournament", "_casters", "_view", "_bracketJson", "_shot", "_statsConfig", "_setRules"];

class SideStore extends ScoreboardStore {
  /** @param {ScoreboardStore} main */
  constructor(main) {
    super();
    this._main = main;
    this._follow = ({ keys }) => {
      const theirs = keys.filter((k) => SHARED.includes(k));
      // The best-of label is worked out from the rules, so this scoreboard changed too.
      if (theirs.includes("setRules")) theirs.push("scoreboard");
      if (theirs.length) super._changed(theirs);
    };
    main.on("change", this._follow);
  }

  /** The setup is gone: stop following Main. */
  close() { this._main.off("change", this._follow); }

  toJSON() {
    return { v: STATE_VERSION, set: super.toJSON().set };
  }

  restore(saved) {
    if (!this._restoreSet(saved)) return false;
    this._changed(["scoreboard"]);
    return true;
  }

  /** A shared section changed through this store: Main says so, and _follow brings it back here. */
  _changed(keys, more) {
    if (keys.some((k) => SHARED.includes(k))) this._main._changed(keys, more);
    else super._changed(keys, more);
  }
}

for (const field of FIELDS) {
  Object.defineProperty(SideStore.prototype, field, {
    get() { return this._main[field]; },
    // ScoreboardStore's constructor sets them before there's a Main to write to.
    set(value) { if (this._main) this._main[field] = value; },
  });
}

module.exports = { SideStore, SHARED };
