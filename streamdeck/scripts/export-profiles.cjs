/**
 * export-profiles.cjs — saves the deck's "Hundred Acres" and "Bair Necessities"
 * profiles into the plugin (com.hundredacres.slippidock.sdPlugin/), as
 * the .streamDeckProfile files the manifest's Profiles bundle (docs/STREAM-DECK.md).
 *
 *   node streamdeck/scripts/export-profiles.cjs      (the Stream Deck app may be running)
 *   …export-profiles.cjs --from <folder> "Hundred Acres"   from a folder of unpacked profiles, only the one named
 *
 * The same format as Stream Deck's own exports (its DefaultProfiles): a zip of
 * package.json and Profiles/<id>.sdProfile/…, the device's own id left blank so
 * it installs on any 15-key Stream Deck. Run it after changing the layout in the
 * Stream Deck app, to keep that layout in the repo.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const args = process.argv.slice(2);
const FROM = args[0] === "--from" ? args.splice(0, 2)[1] : null;
const ROOT = FROM || path.join(process.env.APPDATA || "", "Elgato", "StreamDeck", "ProfilesV3");
const OUT = path.join(__dirname, "..", "com.hundredacres.slippidock.sdPlugin");
const NAMES = args.length ? args : ["Hundred Acres", "Bair Necessities"];

// ── A small zip writer (deflate, no extras): Node has none of its own. ───────
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const dir = name.endsWith("/");
    const raw = dir ? Buffer.alloc(0) : data;
    const comp = dir ? raw : zlib.deflateRawSync(raw);
    const method = dir ? 0 : 8, crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(dir ? 0x10 : 0, 38); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function walk(dir, prefix, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.endsWith(".bak")) continue;
    const rel = `${prefix}${e.name}`;
    if (e.isDirectory()) { out.push({ name: `${rel}/` }); walk(path.join(dir, e.name), `${rel}/`, out); }
    else out.push({ name: rel, data: fs.readFileSync(path.join(dir, e.name)), file: path.join(dir, e.name) });
  }
  return out;
}

function exportProfile(name) {
  const dir = fs.readdirSync(ROOT).map((d) => path.join(ROOT, d)).find((d) => {
    const m = path.join(d, "manifest.json");
    return fs.existsSync(m) && JSON.parse(fs.readFileSync(m, "utf8")).Name === name;
  });
  if (!dir) throw new Error(`No profile named "${name}" in ${ROOT}`);
  const id = path.basename(dir);
  const entries = walk(dir, `Profiles/${id}/`, [{ name: "Profiles/" }, { name: `Profiles/${id}/` }]);
  const plugins = new Set();
  for (const e of entries) {
    if (e.name === `Profiles/${id}/manifest.json`) {
      const m = JSON.parse(e.data.toString("utf8"));
      m.Device = { ...m.Device, UUID: "" };      // any 15-key Stream Deck
      e.data = Buffer.from(JSON.stringify(m));
    } else if (e.name.endsWith("/manifest.json")) {
      const page = JSON.parse(e.data.toString("utf8"));
      for (const c of page.Controllers || []) for (const a of Object.values(c.Actions || {})) if (a.Plugin && a.Plugin.UUID) plugins.add(a.Plugin.UUID);
    }
  }
  const model = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).Device.Model;
  const pkg = { AppVersion: "8.0.0", DeviceModel: model, DeviceSettings: null, FormatVersion: 1, OSType: "Windows", OSVersion: "10", RequiredPlugins: [...plugins].sort() };
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.streamDeckProfile`);
  fs.writeFileSync(file, zip([{ name: "package.json", data: Buffer.from(JSON.stringify(pkg)) }, ...entries]));
  console.log(`${name} → ${path.relative(process.cwd(), file)} (${entries.filter((e) => e.data).length} files; needs ${pkg.RequiredPlugins.join(", ")})`);
}

for (const name of NAMES) exportProfile(name);
