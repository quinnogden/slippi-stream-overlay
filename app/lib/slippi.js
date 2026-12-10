/**
 * slippi.js — the one place the app loads slippi-js: its Node entry
 * (`@slippi/slippi-js/node`, 9.x; the package's default entry is the
 * browser one, which can't read a file by path). Every module requires this,
 * so the next upgrade changes one line.
 *
 * Loaded on first use, not at require time: tests that never read a replay
 * needn't pay for it.
 *
 * slippi-js 9.1.3 loads enet (the transport for Dolphin's netplay, which the
 * app never uses) eagerly, and V8 prints "Invalid asm.js" about it once per
 * process. It's harmless, so that one warning is dropped; every other warning
 * still reaches Node's own printer.
 */
"use strict";

let lib = null;

function quietEnet() {
  const printers = process.listeners("warning");
  process.removeAllListeners("warning");
  process.on("warning", (w) => {
    if (w?.name === "V8" && /[\\/]enet[\\/]/.test(w.message) && /Invalid asm\.js/.test(w.message)) return;
    for (const print of printers) print.call(process, w);
  });
}

function slippi() {
  if (!lib) {
    quietEnet();
    lib = require("@slippi/slippi-js/node");
  }
  return lib;
}

module.exports = { slippi };
