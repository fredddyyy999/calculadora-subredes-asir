/* =====================================================================
   generar-iconos.js — Crea los iconos de la PWA sin librerías externas.
   Uso:  node herramientas/generar-iconos.js
   Genera icons/icono.svg, icono-192.png, icono-512.png e
   icono-maskable-512.png (este último con margen de seguridad).
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FONDO = '#1e40af';
const BLANCO = '#ffffff';
const AZUL = '#60a5fa', NARANJA = '#fb923c', VERDE = '#4ade80';

// Dibujo en un lienzo de 512×512: un nodo que se reparte en tres subredes
// y debajo la barra de bits red / subred / host.
const FORMAS = [
  { t: 'linea', x1: 256, y1: 150, x2: 140, y2: 290, g: 18, c: BLANCO },
  { t: 'linea', x1: 256, y1: 150, x2: 256, y2: 290, g: 18, c: BLANCO },
  { t: 'linea', x1: 256, y1: 150, x2: 372, y2: 290, g: 18, c: BLANCO },
  { t: 'circulo', cx: 256, cy: 140, r: 48, c: BLANCO },
  { t: 'circulo', cx: 140, cy: 290, r: 40, c: AZUL },
  { t: 'circulo', cx: 256, cy: 290, r: 40, c: NARANJA },
  { t: 'circulo', cx: 372, cy: 290, r: 40, c: VERDE },
  { t: 'rect', x: 96, y: 368, w: 148, h: 44, r: 10, c: AZUL },
  { t: 'rect', x: 254, y: 368, w: 70, h: 44, r: 10, c: NARANJA },
  { t: 'rect', x: 334, y: 368, w: 82, h: 44, r: 10, c: VERDE }
];

function hexARgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }

// ¿El punto (x,y) está dentro de la forma?
function dentro(f, x, y) {
  if (f.t === 'circulo') return (x - f.cx) ** 2 + (y - f.cy) ** 2 <= f.r ** 2;
  if (f.t === 'linea') {
    const dx = f.x2 - f.x1, dy = f.y2 - f.y1;
    let t = ((x - f.x1) * dx + (y - f.y1) * dy) / (dx * dx + dy * dy);
    t = Math.max(0, Math.min(1, t));
    const px = f.x1 + t * dx, py = f.y1 + t * dy;
    return (x - px) ** 2 + (y - py) ** 2 <= (f.g / 2) ** 2;
  }
  if (f.t === 'rect') {
    const cx = Math.max(f.x + f.r, Math.min(x, f.x + f.w - f.r));
    const cy = Math.max(f.y + f.r, Math.min(y, f.y + f.h - f.r));
    return x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h && (x - cx) ** 2 + (y - cy) ** 2 <= f.r ** 2;
  }
  return false;
}

/** Dibuja el icono en píxeles RGBA. escala < 1 deja margen (maskable). */
function rasterizar(tam, { escala = 1, redondeado = true } = {}) {
  const px = Buffer.alloc(tam * tam * 4);
  const fondo = { t: 'rect', x: 0, y: 0, w: 512, h: 512, r: redondeado ? 112 : 0 };
  const N = 4; // supermuestreo 4×4 para suavizar bordes
  const formas = FORMAS.map(f => ({ ...f, rgb: hexARgb(f.c) }));
  const rgbFondo = hexARgb(FONDO);
  for (let py = 0; py < tam; py++) {
    for (let pxl = 0; pxl < tam; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          const X = (pxl + (sx + 0.5) / N) / tam * 512;
          const Y = (py + (sy + 0.5) / N) / tam * 512;
          if (!dentro(fondo, X, Y)) continue;
          // coordenadas del dibujo (encogido hacia el centro si escala < 1)
          const x = 256 + (X - 256) / escala, y = 256 + (Y - 256) / escala;
          let col = rgbFondo;
          for (const f of formas) if (dentro(f, x, y)) col = f.rgb;
          r += col[0]; g += col[1]; b += col[2]; a += 255;
        }
      }
      const m = N * N, i = (py * tam + pxl) * 4;
      if (a > 0) {
        const cobertura = a / 255;
        px[i] = Math.round(r / cobertura); px[i + 1] = Math.round(g / cobertura); px[i + 2] = Math.round(b / cobertura);
      }
      px[i + 3] = Math.round(a / m);
    }
  }
  return px;
}

// ----- Codificador PNG mínimo -----
const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const byte of buf) c = TABLA_CRC[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function trozo(tipo, datos) {
  const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
  const td = Buffer.concat([Buffer.from(tipo), datos]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(tam, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0); ihdr.writeUInt32BE(tam, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8 bits, RGBA
  const filas = Buffer.alloc((tam * 4 + 1) * tam);
  for (let y = 0; y < tam; y++) {
    filas[y * (tam * 4 + 1)] = 0;
    rgba.copy(filas, y * (tam * 4 + 1) + 1, y * tam * 4, (y + 1) * tam * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    trozo('IHDR', ihdr),
    trozo('IDAT', zlib.deflateSync(filas, { level: 9 })),
    trozo('IEND', Buffer.alloc(0))
  ]);
}

function svg() {
  const partes = FORMAS.map(f => {
    if (f.t === 'circulo') return `<circle cx="${f.cx}" cy="${f.cy}" r="${f.r}" fill="${f.c}"/>`;
    if (f.t === 'linea') return `<line x1="${f.x1}" y1="${f.y1}" x2="${f.x2}" y2="${f.y2}" stroke="${f.c}" stroke-width="${f.g}" stroke-linecap="round"/>`;
    return `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="${f.r}" fill="${f.c}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n` +
    `  <rect width="512" height="512" rx="112" fill="${FONDO}"/>\n  ${partes.join('\n  ')}\n</svg>\n`;
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'icono.svg'), svg());
fs.writeFileSync(path.join(dir, 'icono-192.png'), png(192, rasterizar(192)));
fs.writeFileSync(path.join(dir, 'icono-512.png'), png(512, rasterizar(512)));
// Maskable: fondo a sangre y dibujo al 78 % para que quepa en la zona segura (círculo del 80 %)
fs.writeFileSync(path.join(dir, 'icono-maskable-512.png'), png(512, rasterizar(512, { escala: 0.78, redondeado: false })));
console.log('Iconos generados en', dir);
