/**
 * which-setup.js — whose set a press acts on, when the app runs more than one
 * Wii (lib/setups/). A route that touches a set reads `req.setup` and works on
 * what it gets.
 *
 * A press is meant for what was on screen when it was made, so it says so:
 *
 *   X-Tab: <id>   the tab it was drawn for. The open tab has changed since (from
 *                 a phone, the Stream Deck): refused, or a + meant for one Wii's
 *                 score lands on another's.
 *   X-Wii: <id>   the answer to one Wii's own question, shown whichever tab is open.
 *   neither       the open tab: curl, and anything written before there were two.
 *
 * Reads aren't refused: they answer for the open tab.
 */

/** A press that can't go through, answered as JSON with its status (routes.js). */
class Refused extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

/** Express middleware: `req.setup`, looked up when a route first asks. */
function whichSetup({ setups, ...deps }) {
  const alone = setups ? null : onlyOne(deps);
  return (req, res, next) => {
    let found = null;
    Object.defineProperty(req, "setup", { configurable: true, get: () => (found ??= alone ?? pick(setups, req)) });
    next();
  };
}

function pick(setups, req) {
  const wii = req.get("X-Wii");
  if (wii) {
    const setup = setups.get(wii);
    if (!setup) throw new Refused("That Wii has been taken off since");
    return setup;
  }
  const tab = req.get("X-Tab");
  if (tab && req.method !== "GET" && tab !== setups.open.id) throw new Refused(`The dock is on ${setups.open.name} now, so nothing was changed: press it again`);
  return setups.open;
}

/** The one setup of an app built without a list (the dock's tests, the screenshots), from the same names the routes were always given. */
function onlyOne(deps) {
  const { store, event, handsOff, setStats, swapPorts, reresolvePorts, settleEarlier, reportCurrentSet, startCurrentSet, gameLive, playerStatsSnapshot } = deps;
  return {
    id: "main", name: "Main", store, handsOff, setStats, swapPorts,
    ctx: { event },
    state: { get currentGameState() { return gameLive?.() ? {} : null; } },
    modes: { reresolvePorts, settleEarlier },
    startSet: startCurrentSet,
    autoReport: deps.autoReport ?? { byHand: reportCurrentSet },
    playerStats: { snapshot: playerStatsSnapshot },
  };
}

module.exports = { whichSetup, Refused };
