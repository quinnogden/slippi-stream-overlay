/**
 * SUNBEAR, the Starting Soon TV (lib/bair/soon.js): its glass (screen, break video or room),
 * chin lines, credits and pictures, from the dock's card.
 */
"use strict";

const express = require("express");
const { MAX_BYTES } = require("../../bair/soon");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { bairSoon }
 */
function register(app, { bairSoon }) {
  // { mode?: "auto" | "soon" | "brb" | "thanks" | "credits", glass?: "cards" | "video" | "room", lines?: string[], credits?: string[] }
  app.post("/api/bair/soon", (req, res) => res.json(bairSoon.set(req.body ?? {})));

  // The picture's bytes as the body; its file name in X-File-Name (URI-encoded).
  app.post("/api/bair/soon/slides", express.raw({ type: () => true, limit: MAX_BYTES + 1 }), (req, res) => {
    let name = "";
    try { name = decodeURIComponent(req.get("X-File-Name") ?? ""); } catch { /* a bad name is just no name */ }
    res.json(bairSoon.addSlide(Buffer.isBuffer(req.body) ? req.body : null, name));
  });
  app.post("/api/bair/soon/slides/remove", (req, res) => res.json(bairSoon.removeSlide(String(req.body?.id ?? ""))));
  app.post("/api/bair/soon/slides/order", (req, res) => res.json(bairSoon.orderSlides(req.body?.ids)));
}

module.exports = { register };
