/**
 * The Wiis beside Main (lib/setups/manage.js), for the dock's tabs and its Side
 * setups. What the dock draws comes over the `setups` event; each answer here
 * only says whether it was done.
 */

const answer = (res, r) => res.status(r.ok ? 200 : 409).json(r);

/**
 * @param {import("express").Express} app
 * @param {object} deps — { manage?, onAir?, scenes?, players? }
 */
function register(app, { manage = null, onAir = null, scenes = null, players = null }) {
  if (!manage) return;

  app.get("/api/setups", (req, res) => res.json({ ok: true, ...manage.view() }));

  // { id }: the tab the dock, the hotkeys and the Stream Deck change from here on.
  app.post("/api/setups/open", (req, res) => answer(res, manage.open(String(req.body?.id))));

  // { id, beside?, camera?, sure? }: this Wii on stream (lib/setups/on-air.js), by itself or big with the others beside it; camera false: without the player camera. { confirm: true } while its mirror is closed, until `sure`.
  app.post("/api/setups/on-air", async (req, res) => {
    if (!onAir) return res.status(503).json({ ok: false, error: "OBS isn't being driven" });
    return answer(res, await onAir.put({ id: String(req.body?.id), beside: Array.isArray(req.body?.beside) ? req.body.beside.map(String) : [], camera: req.body?.camera !== false, sure: req.body?.sure === true }));
  });

  // { playerCam?, overlay? }: what the app changes on stream by itself (lib/setups/scene-switcher.js).
  app.post("/api/setups/auto", (req, res) => (scenes ? answer(res, scenes.set(req.body ?? {})) : res.status(503).json({ ok: false, error: "OBS isn't being driven" })));

  // { folder, name?, station? }
  app.post("/api/setups/add", (req, res) => answer(res, manage.add(req.body ?? {})));

  // { id, name?, folder?, station?: number|null, tracking?, player?, sure? }: tracking false, a friendlies setup; player, our own player in place of the mirror. { confirm: true } with what's on its scoreboard, or would go black on stream, until `sure`.
  app.post("/api/setups/update", (req, res) => {
    for (const field of ["tracking", "player"]) {
      const v = req.body?.[field];
      if (v !== undefined && typeof v !== "boolean") return res.status(400).json({ ok: false, error: `${field} must be true or false` });
    }
    return answer(res, manage.update(req.body ?? {}));
  });

  // { id }: that Wii's own player ended, and another started in its place.
  app.post("/api/setups/player/restart", (req, res) => (players ? answer(res, players.restart(String(req.body?.id))) : res.status(503).json({ ok: false, error: "There are no players here" })));

  // { id, sure? }: { confirm: true } with what's on its scoreboard, until `sure`.
  app.post("/api/setups/remove", (req, res) => answer(res, manage.remove({ id: req.body?.id, sure: req.body?.sure === true })));
}

module.exports = { register };
