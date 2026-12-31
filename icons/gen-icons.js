// Génère les icônes PNG de l'application (donjon doré sur fond sombre).
// Aucune dépendance : Node.js standard uniquement. Exécuter : node icons/gen-icons.js
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// ---- Encodage PNG minimal ----
function crc32(buf) {
  if (!crc32.table) {
    crc32.table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crc32.table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crc32.table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // profondeur 8 bits
  ihdr[9] = 6;  // RGBA
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filtre "none"
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// ---- Mini canvas ----
class Canvas {
  constructor(size) {
    this.s = size;
    this.px = Buffer.alloc(size * size * 4);
  }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= this.s || y >= this.s) return;
    const i = (y * this.s + x) * 4;
    this.px[i] = c[0]; this.px[i + 1] = c[1]; this.px[i + 2] = c[2]; this.px[i + 3] = c.length > 3 ? c[3] : 255;
  }
  fillRect(x, y, w, h, c) {
    const x1 = Math.round(x + w), y1 = Math.round(y + h);
    for (let yy = Math.round(y); yy < y1; yy++) for (let xx = Math.round(x); xx < x1; xx++) this.set(xx, yy, c);
  }
}

// ---- Dessin de l'icône : donjon crénelé + étendard ----
function drawIcon(size) {
  const k = size / 512;
  const c = new Canvas(size);
  const BG = [14, 18, 13];        // fond vert très sombre
  const STONE = [163, 131, 106];  // pierre
  const STONE2 = [138, 109, 59];  // pierre sombre
  const GOLD = [217, 181, 60];    // or (étendard)
  const DARK = [10, 12, 9];       // porte

  c.fillRect(0, 0, size, size, BG);

  const R = (x, y, w, h, col) => c.fillRect(x * k, y * k, w * k, h * k, col);

  // Deux tourettes latérales
  R(140, 250, 52, 200, STONE2);
  R(320, 250, 52, 200, STONE2);
  // Corps du donjon
  R(196, 180, 120, 270, STONE);
  // Créneaux
  R(196, 140, 32, 44, STONE);
  R(240, 140, 32, 44, STONE);
  R(284, 140, 32, 44, STONE);
  // Porte
  R(232, 330, 48, 120, DARK);
  R(240, 314, 32, 20, DARK);
  // Fenêtres
  R(216, 220, 16, 26, DARK);
  R(280, 220, 16, 26, DARK);
  // Mât et étendard
  R(250, 70, 8, 76, STONE2);
  R(258, 76, 66, 34, GOLD);
  return c;
}

const outDir = __dirname;
const targets = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  { file: "apple-touch-icon.png", size: 180 },
];
for (const t of targets) {
  const png = encodePNG(t.size, t.size, drawIcon(t.size).px);
  fs.writeFileSync(path.join(outDir, t.file), png);
  console.log(`OK ${t.file} (${t.size}x${t.size}, ${png.length} octets)`);
}
