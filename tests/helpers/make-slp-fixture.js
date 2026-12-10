/**
 * Cuts a real replay down to a short fixture: the same game settings, the
 * first FRAMES frames of play, then the game's own end. Nametags and display
 * names are blanked. How tests/fixtures/slp/short-game.slp was made:
 *
 *   node tests/helpers/make-slp-fixture.js <in.slp> tests/fixtures/slp/short-game.slp
 */
"use strict";

const fs = require("fs");

const FRAMES = 60; // frames -123 … 60: the countdown and one second of play

/** The raw command stream of a .slp file, as [command, bytes] pairs. */
function commands(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString("latin1", 0, 11) !== "{U\x03raw[$U#l") throw new Error("not a .slp file");
  const len = buf.readUInt32BE(11);
  const raw = buf.subarray(15, 15 + len);
  if (raw[0] !== 0x35) throw new Error("no message sizes first");
  const sizes = new Map();
  const n = raw[1];
  for (let i = 2; i < n; i += 3) sizes.set(raw[i], raw.readUInt16BE(i + 1));
  const out = [[0x35, raw.subarray(0, n + 1)]];
  for (let at = n + 1; at < raw.length;) {
    const size = sizes.get(raw[at]);
    if (size == null) throw new Error(`unknown command 0x${raw[at].toString(16)} at ${at}`);
    out.push([raw[at], raw.subarray(at, at + size + 1)]);
    at += size + 1;
  }
  return out;
}

/** A .slp file around a raw stream, with empty metadata. */
function wrap(raw) {
  const head = Buffer.from("{U\x03raw[$U#l\0\0\0\0", "latin1");
  head.writeUInt32BE(raw.length, 11);
  return Buffer.concat([head, raw, Buffer.from("U\x08metadata{}}", "latin1")]);
}

function cut(cmds, frames = FRAMES) {
  const keep = [];
  let end = null;
  for (const [cmd, bytes] of cmds) {
    if (cmd === 0x39) { end = bytes; continue; }
    // A frame's commands all carry its number at offset 1 (signed).
    if ([0x3a, 0x37, 0x38, 0x3b, 0x3c, 0x3f, 0x40, 0x41, 0x42].includes(cmd) && bytes.length >= 5 && bytes.readInt32BE(1) > frames) continue;
    keep.push(Buffer.from(bytes));
  }
  if (!end) throw new Error("the replay has no game end");
  const start = keep.find((b) => b[0] === 0x36);
  // Nametags (0x161, 4×16), then display names and connect codes up to 0x249.
  start.fill(0, 0x161, Math.min(start.length, 0x249));
  return Buffer.concat([...keep, end]);
}

if (require.main === module) {
  const [src, dest] = process.argv.slice(2);
  if (!src || !dest) {
    console.error("usage: node tests/helpers/make-slp-fixture.js <in.slp> <out.slp>");
    process.exit(2);
  }
  fs.writeFileSync(dest, wrap(cut(commands(src))));
  console.log(`${dest}: ${fs.statSync(dest).size} bytes`);
}

module.exports = { commands, wrap };
