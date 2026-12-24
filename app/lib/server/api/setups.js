/**
 * The Wiis beside Main (lib/setups/manage.js), for the dock's tabs and its Side
 * setups. What the dock draws comes over the `setups` event; each answer here
 * only says whether it was done.
 */

const answer = (res, r) => res.status(r.ok ? 200 : 409).json(r);

/**
 * @param {import("express").Express} app
 * @param {object} deps — { manage? }
 */
function register(app, { manage = null }) {
  if (!manage) return;

  app.get("/api/setups", (req, res) => res.json({ ok: true, ...manage.view() }));

  // { id }: the tab the dock, the hotkeys and the Stream Deck change from here on.
  app.post("/api/setups/open", (req, res) => answer(res, manage.open(String(req.body?.id))));

  // { folder, name?, station? }
  app.post("/api/setups/add", (req, res) => answer(res, manage.add(req.body ?? {})));

  // { id, name?, folder?, station?: number|null, tracking? }
  app.post("/api/setups/update", (req, res) => {
    const { tracking } = req.body ?? {};
    if (tracking !== undefined && typeof tracking !== "boolean") return res.status(400).json({ ok: false, error: "tracking must be true or false" });
    return answer(res, manage.update(req.body ?? {}));
  });

  // { id, sure? }: { confirm: true } with what's on its scoreboard, until `sure`.
  app.post("/api/setups/remove", (req, res) => answer(res, manage.remove({ id: req.body?.id, sure: req.body?.sure === true })));
}

module.exports = { register };
