/**
 * Hands-off sets (lib/hands-off/): the switch, and the operator's answers to
 * what it asks. What the dock draws comes over the `hands-off` event. Each Wii
 * has its own (`req.setup`): a question from one that isn't in the open tab is
 * answered with X-Wii (which-setup.js).
 */

const isId = (v) => (typeof v === "string" || typeof v === "number") && String(v).length > 0 && String(v).length < 40;
const bad = (res, error) => res.status(400).json({ ok: false, error });

/**
 * @param {import("express").Express} app
 * @param {object} deps — { setups? }
 */
function register(app, { setups = null } = {}) {
  app.post("/api/hands-off", (req, res) => {
    const { on } = req.body ?? {};
    if (typeof on !== "boolean") return bad(res, "on must be true or false");
    res.json(req.setup.handsOff.setOn(on));
  });

  // Start tournament, for every Wii at once: from here on each game is a match. False takes a press by mistake back.
  app.post("/api/hands-off/tournament", (req, res) => {
    const { started } = req.body ?? {};
    if (typeof started !== "boolean") return bad(res, "started must be true or false");
    if (!setups) return res.status(503).json({ ok: false, error: "There are no Wiis to start it for" });
    res.json(setups.setBegun(started));
  });

  // Which set the games are: the scoreboard's, or a waiting one's (`id`).
  // { ok: false, need: "left", ask } when the characters don't say who was who:
  // asked again with `left`, the entrant on the left side.
  app.post("/api/hands-off/name", async (req, res) => {
    const { id, setId, left } = req.body ?? {};
    if (!isId(setId)) return bad(res, "setId required");
    if (id != null && !isId(id)) return bad(res, "id must be a waiting set's");
    if (left != null && !isId(left)) return bad(res, "left must be an entrant's id");
    res.json(await req.setup.handsOff.name({ id: id ?? null, setId: String(setId), left: left == null ? null : String(left) }));
  });

  // Not a set: the scoreboard's nameless games, or a waiting one's (`id`), are dropped.
  app.post("/api/hands-off/friendlies", (req, res) => {
    const { id } = req.body ?? {};
    if (id != null && !isId(id)) return bad(res, "id must be a waiting set's");
    res.json(req.setup.handsOff.friendlies({ id: id ?? null }));
  });

  app.post("/api/hands-off/its-a-set", (req, res) => res.json(req.setup.handsOff.itsASet()));

  // Two others started playing before the set was won: is it still this one?
  app.post("/api/hands-off/still", (req, res) => {
    const { yes } = req.body ?? {};
    if (typeof yes !== "boolean") return bad(res, "yes must be true or false");
    res.json(req.setup.handsOff.still(yes));
  });

  // The app named the wrong set, reported or not.
  app.post("/api/hands-off/wrong-set", async (req, res) => {
    const { setId } = req.body ?? {};
    if (!isId(setId)) return bad(res, "setId required");
    // Stream sets lists every Wii's: the one with something to take back.
    const had = setups?.all().find((s) => s.handsOff.knows(String(setId))) ?? req.setup;
    res.json(await had.handsOff.wrongSet(String(setId)));
  });
}

module.exports = { register };
