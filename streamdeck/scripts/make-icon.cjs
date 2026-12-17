// Draws the plugin's PNG icon (the manifest's Icon must be a PNG): a gold-framed
// screen with three white lines, the same as imgs/action.svg. No image library:
// a few shapes and Node's own zlib. Usage: node scripts/make-icon.cjs
const fs = require("fs"), zlib = require("zlib"), path = require("path");
function png(size, file) {
  const s = size / 40, px = Buffer.alloc(size * size * 4);
  const set = (x, y, [r, g, b, a]) => { const i = (y * size + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; };
  const gold = [242, 182, 50, 255], white = [255, 255, 255, 255];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / s, v = y / s;
    const inOuter = u >= 3 && u <= 37 && v >= 6 && v <= 34, inInner = u >= 5.5 && u <= 34.5 && v >= 8.5 && v <= 31.5;
    if (inOuter && !inInner) set(x, y, gold);
    else if ([[14, 31], [20, 23], [26, 27]].some(([ly, end]) => Math.abs(v - ly) <= 1.25 && u >= 9 && u <= end)) set(x, y, white);
    else set(x, y, [27, 29, 35, 255]);
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
const dir = path.join(__dirname, "..", "com.hundredacres.slippidock.sdPlugin", "imgs");
png(256, path.join(dir, "plugin.png"));
png(512, path.join(dir, "plugin@2x.png"));
