/**
 * The scoreboard's commands, for the dock's Scoreboard: score, names,
 * characters, set text, sides and ports, and the two start.gg actions on the
 * loaded set (start, report).
 *
 * Every write goes through a store command, so the overlays and the dock see
 * it as one state patch — none of these routes answer with the new scoreboard,
 * the patch is the answer. Whose scoreboard: `req.setup` (which-setup.js).
 */

const fs   = require("fs");
const path = require("path");
const { CHAR_MAP, CSS_ORDER } = require("../../char_map");
const { TEAM_COLORS } = require("../../modes/doubles");
const { setRulesError } = require("../../scoreboard/set-text");

/** An error status with a message — by default 400, for a body the dock should never have sent. */
function bad(res, error, code = 400) {
  return res.status(code).json({ ok: false, error });
}

/** Whether a set loaded here is the one on stream, so start.gg's stream is told. */
const onStream = (setups, setup) => !setups || setups.onStream.includes(setup);

const isSide = (v) => v === 0 || v === 1;
const isIndex = (v) => Number.isInteger(v) && v >= 0 && v < 4;

/** The same name, give or take capitalisation and spaces at the ends. */
const sameName = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** The refusal for a name or singles/doubles change during a crew battle: the sides are the crews'. */
const CREW_SIDES = "Crew battle on — edit the roster in the Crew battle block";

/**
 * The picker's characters in Melee's character-select order, each with how
 * many costumes have an icon. Counted once from the icons folder — the icons
 * are committed, and a costume with no icon would be a blank tile.
 * @param {string} iconsDir
 */
function characterList(iconsDir) {
  let files = [];
  try { files = fs.readdirSync(iconsDir); } catch { /* no icons: every count is 0 */ }
  return CSS_ORDER.map((id) => {
    const { codename, display } = CHAR_MAP[id];
    const re = new RegExp(`^chara_2_${codename}_(\\d\\d)\\.png$`);
    const skins = files.filter((f) => re.test(f)).length;
    return { id, codename, name: display, skins };
  });
}

/**
 * A picker character by codename, with a costume it has an icon for.
 * @returns {{ ch: object } | { error: string }}
 */
function pickCharacter(characters, codename, skin) {
  const ch = characters.find((c) => c.codename === codename);
  if (!ch) return { error: `unknown character ${codename}` };
  const skins = Math.max(1, ch.skins);
  if (!Number.isInteger(skin) || skin < 0 || skin >= skins) return { error: `${ch.name} has costumes 0-${skins - 1}` };
  return { ch };
}

/**
 * @param {import("express").Express} app
 * @param {object} deps — { setups?, iconsDir, refreshControlStatus, bracketOps }
 */
function register(app, { setups = null, iconsDir, refreshControlStatus, bracketOps }) {
  const characters = characterList(iconsDir);

  app.get("/api/characters", (req, res) => {
    res.json({ ok: true, characters });
  });

  // { side, delta: 1 | -1 } adds or removes a game; { side, score } sets it outright.
  // In a crew battle ± is one stock for the side's active player (store.bump),
  // and there's no score to set.
  app.post("/api/score", (req, res) => {
    const { side, delta, score } = req.body ?? {};
    const { store } = req.setup;
    if (!isSide(side)) return bad(res, "side must be 0 or 1");
    const crew = store.isCrew() ? store.scoreboard().crew : null;
    if (crew && delta !== 1 && delta !== -1) return bad(res, "In a crew battle ± moves the active player's stocks", 409);
    if (crew && crew.active[side] == null) return bad(res, `Nobody sent in for ${crew.teams[side].name}`, 409);
    if (delta === 1 || delta === -1) store.bump(side, delta);
    else if (Number.isInteger(score) && score >= 0 && score <= 9) store.setScore(side, score);
    else return bad(res, "send delta (1 or -1) or score (0-9)");
    refreshControlStatus();
    res.json({ ok: true });
  });

  // A player's displayed name fields: { side, index, tag?, prefix?, pronoun?, keepLink? }.
  //
  // A changed tag or prefix means the scoreboard isn't the start.gg set any
  // more, so it's unlinked from it (store.detachSet: no report, no seed, no
  // team name hiding the new tags). A changed tag is also a different person,
  // so the start.gg player id goes too — the side panel can't show the old
  // player's stats under the new name. Capitalisation alone is a correction,
  // not a change, and so is anything sent with `keepLink`: the operator says
  // it's the same player. `detached` says it happened, with an `undo`.
  app.post("/api/player", (req, res) => {
    const { side, index = 0, ...rest } = req.body ?? {};
    const { store } = req.setup;
    if (!isSide(side) || !isIndex(index)) return bad(res, "side (0|1) and index (0-3) required");
    if (store.isCrew()) return bad(res, CREW_SIDES, 409);
    const fields = {};
    for (const k of ["tag", "prefix", "pronoun"]) {
      if (rest[k] === undefined) continue;
      if (typeof rest[k] !== "string") return bad(res, `${k} must be a string`);
      fields[k] = rest[k].trim().slice(0, 40);
    }
    const before = store.scoreboard().sides[side].players[index] ?? {};
    const changed = (k) => rest.keepLink !== true && fields[k] !== undefined && !sameName(fields[k], before[k]);
    if (changed("tag")) fields.playerId = null;
    let detached = false;
    const undo = store.undoable(() => {
      detached = (changed("tag") || changed("prefix")) && store.detachSet();
      store.setPlayer(side, index, fields);
    });
    refreshControlStatus();
    res.json({ ok: true, detached, undo: detached ? undo : null });
  });

  // The character shown for a player: { side, index, codename, skin } or
  // { side, index, codename: null } to show none.
  //
  // Also recorded as the player's `main` for this set: the operator is saying
  // what the player is on, and the port map matches the next game's Slippi
  // characters against exactly that until a game has been played.
  app.post("/api/character", (req, res) => {
    const { side, index = 0, codename, skin = 0 } = req.body ?? {};
    const { store } = req.setup;
    if (!isSide(side) || !isIndex(index)) return bad(res, "side (0|1) and index (0-3) required");
    if (codename == null) {
      store.setCharacter(side, index, null);
      return res.json({ ok: true });
    }
    const { ch, error } = pickCharacter(characters, codename, skin);
    if (error) return bad(res, error);
    const character = { codename: ch.codename, name: ch.name, skin };
    store.setCharacter(side, index, character);
    store.setPlayer(side, index, { main: character });
    res.json({ ok: true });
  });

  // Overrides for the derived set text: { round?, bestOf?, losers?: [bool|null, bool|null] }.
  // null clears an override (back to start.gg's round, the Flex/Bo5 rule, the GF [L]).
  // bestOf "None" shows no best-of at all (set-text.js NO_BEST_OF).
  app.post("/api/set-text", (req, res) => {
    const { round, bestOf, losers } = req.body ?? {};
    for (const [k, v] of [["round", round], ["bestOf", bestOf]]) {
      if (v !== undefined && v !== null && typeof v !== "string") return bad(res, `${k} must be a string or null`);
    }
    if (losers !== undefined && (!Array.isArray(losers) || losers.length !== 2
        || losers.some((l) => l !== null && typeof l !== "boolean"))) {
      return bad(res, "losers must be [bool|null, bool|null]");
    }
    req.setup.store.setOverrides({
      round: typeof round === "string" ? round.trim().slice(0, 60) : round,
      bestOf: typeof bestOf === "string" ? bestOf.trim().slice(0, 12) : bestOf,
      losers,
    });
    res.json({ ok: true });
  });

  // The best-of rules (set-text.js), any of { singles, doubles, autoReport },
  // each kind any of { topN, defaultLabel, topLabel }: `defaultLabel` until the
  // set's loser is guaranteed top `topN` (0 = never), `topLabel` from there.
  // Saved; an override on the Scoreboard still wins.
  app.post("/api/set-rules", (req, res) => {
    const err = setRulesError(req.body);
    if (err) return bad(res, err);
    const { singles, doubles, autoReport } = req.body;
    res.json({ ok: true, rules: req.setup.store.setSetRules({ singles, doubles, autoReport }) });
  });

  // The auto-report's countdown in the dock (lib/server/auto-report.js).
  app.post("/api/auto-report/cancel", (req, res) => {
    res.json(req.setup.autoReport.cancel("Cancelled on the dock") ? { ok: true } : { ok: false, error: "Nothing is counting down" });
  });
  app.post("/api/auto-report/now", async (req, res) => {
    res.json(await req.setup.autoReport.now());
  });

  // Back to 0–0 on the set that's loaded (Ctrl+Shift+0 does the same).
  app.post("/api/clear-score", (req, res) => {
    const { store } = req.setup;
    if (store.isCrew()) return bad(res, "A crew battle's stocks are fixed one at a time in the Crew battle block", 409);
    const undo = store.clearScore();
    refreshControlStatus();
    res.json({ ok: true, undo });
  });

  // Put back what the answer to a load, a clear or a name change gave an
  // `undo` for: { id }. Refused once anything has happened on the scoreboard since.
  app.post("/api/undo", (req, res) => {
    const { setup } = req;
    // Another Wii may have taken the set since it came off here.
    const on = setups?.withSet(setup.store.undoSet(String(req.body?.id)));
    if (on && on !== setup) return bad(res, `That set is on ${on.name} now`, 409);
    const r = setup.store.undo(String(req.body?.id));
    if (r.ok) refreshControlStatus();
    // The set that's back goes on our start.gg stream again, as a load's does.
    if (r.replaced && r.setId != null && bracketOps && onStream(setups, setup)) bracketOps.markLoaded(r.setId).catch(() => {});
    res.json(r);
  });

  // Singles or doubles by hand: { on: boolean }. A doubles game with no
  // start.gg set loaded turns it on by itself.
  app.post("/api/doubles", (req, res) => {
    const on = req.body?.on;
    const { store } = req.setup;
    if (typeof on !== "boolean") return bad(res, "on must be true or false");
    if (store.isCrew()) return bad(res, CREW_SIDES, 409);
    store.setDoubles(on);
    refreshControlStatus();
    res.json({ ok: true, doubles: on });
  });

  // A doubles side's team colour: { side, color:
  // "red" | "blue" | "green" | null }. The next doubles game start sets it
  // again from Slippi's teams.
  app.post("/api/side-color", (req, res) => {
    const { side, color } = req.body ?? {};
    if (!isSide(side)) return bad(res, "side must be 0 or 1");
    if (color !== null && !Object.hasOwn(TEAM_COLORS, color)) {
      return bad(res, `color must be one of ${Object.keys(TEAM_COLORS).join(", ")}, or null`);
    }
    req.setup.store.setSideColor(side, color === null ? null : TEAM_COLORS[color]);
    res.json({ ok: true });
  });

  // An empty scoreboard, for a set that isn't on start.gg (friendlies, an
  // exhibition): the names are then typed into the Scoreboard.
  app.post("/api/clear-set", (req, res) => {
    const undo = req.setup.store.clearSet();
    refreshControlStatus();
    res.json({ ok: true, undo });
  });

  // The ports are the wrong way round: flip which side each port plays for.
  // The scoreboard stays put (same as Ctrl+Shift+S).
  app.post("/api/swap", (req, res) => {
    const result = req.setup.swapPorts();
    refreshControlStatus();
    res.json(result);
  });

  // Throw away the port map and re-derive it from the players' mains.
  app.post("/api/reresolve", (req, res) => {
    const result = req.setup.modes.reresolvePorts();
    refreshControlStatus();
    res.json(result);
  });

  // The ports were put right after a game or more had been scored by the old
  // ones (control status `portMapping.earlier`): { move: boolean } moves those
  // points to the other player, or leaves them.
  app.post("/api/earlier-games", (req, res) => {
    const move = req.body?.move;
    if (typeof move !== "boolean") return bad(res, "move must be true or false");
    const result = req.setup.modes.settleEarlier(move);
    refreshControlStatus();
    res.json(result);
  });

  // The two sides trade columns on the scoreboard — names, scores, entrant ids
  // and the per-game list together (store.switchSides). The port map follows.
  app.post("/api/swap-sides", (req, res) => {
    req.setup.store.switchSides();
    refreshControlStatus();
    res.json({ ok: true });
  });

  // start.gg's "Start match" for the loaded set. No body: the set is whatever
  // the scoreboard has loaded, which is what the dock is showing.
  app.post("/api/start-set", async (req, res) => {
    res.json(await req.setup.startSet());
  });

  // { setId? }: the set it was asked about, for a press made from another tab.
  app.post("/api/report", async (req, res) => {
    const asked = req.body?.setId;
    if (asked != null && String(asked) !== String(req.setup.store.scoreboard().setId)) return res.status(409).json({ ok: false, error: `${req.setup.name} is on another set now` });
    res.json(await req.setup.autoReport.byHand());
  });
}

module.exports = { register, characterList, pickCharacter, sameName, bad, onStream, isSide, isIndex, CREW_SIDES };
