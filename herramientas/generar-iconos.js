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

const FONDO = '#141416';
const BLANCO = '#ffffff';

// Calculadora: cuatro teclas (+ − × =) en un lienzo de 512×512.
// Teclas de 218 px con 8 px de separación; esquinas exteriores muy redondeadas.
const A = 34, B = 260, T = 218;          // inicio de cada columna/fila y tamaño de tecla
const C1 = A + T / 2, C2 = B + T / 2;    // centros: 143 y 369
const RE = 68, RI = 16;                  // radio exterior e interior de las teclas
const GRIS = ['#575757', '#3d3e40'], GRIS_ABAJO = ['#4a4a4a', '#3b3c3e'], NARANJA = ['#ff8a2a', '#e85800'];
const FORMAS = [
  // r = [arriba-izq, arriba-dcha, abajo-dcha, abajo-izq]
  { t: 'rect', x: A, y: A, w: T, h: T, r: [RE, RI, RI, RI], c: GRIS[0], c2: GRIS[1] },
  { t: 'rect', x: B, y: A, w: T, h: T, r: [RI, RE, RI, RI], c: GRIS[0], c2: GRIS[1] },
  { t: 'rect', x: A, y: B, w: T, h: T, r: [RI, RI, RI, RE], c: GRIS_ABAJO[0], c2: GRIS_ABAJO[1] },
  { t: 'rect', x: B, y: B, w: T, h: T, r: [RI, RI, RE, RI], c: NARANJA[0], c2: NARANJA[1] },
  // +
  { t: 'rect', x: C1 - 47, y: C1 - 12, w: 94, h: 24, r: 4, c: BLANCO },
  { t: 'rect', x: C1 - 12, y: C1 - 47, w: 24, h: 94, r: 4, c: BLANCO },
  // −
  { t: 'rect', x: C2 - 46, y: C1 - 12, w: 92, h: 24, r: 4, c: BLANCO },
  // ×
  { t: 'linea', x1: C1 - 34, y1: C2 - 34, x2: C1 + 34, y2: C2 + 34, g: 24, c: BLANCO },
  { t: 'linea', x1: C1 + 34, y1: C2 - 34, x2: C1 - 34, y2: C2 + 34, g: 24, c: BLANCO },
  // =
  { t: 'rect', x: C2 - 46, y: C2 - 34, w: 92, h: 22, r: 4, c: BLANCO },
  { t: 'rect', x: C2 - 46, y: C2 + 12, w: 92, h: 22, r: 4, c: BLANCO }
];

function hexARgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function mezcla(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }

/** Radio de la esquina que toca al punto (r puede ser un número o [ai, ad, bd, bi]). */
function radio(f, x, y) {
  if (!Array.isArray(f.r)) return f.r;
  const dcha = x > f.x + f.w / 2, abajo = y > f.y + f.h / 2;
  return f.r[abajo ? (dcha ? 2 : 3) : (dcha ? 1 : 0)];
}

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
    if (x < f.x || x > f.x + f.w || y < f.y || y > f.y + f.h) return false;
    const r = radio(f, x, y);
    const cx = Math.max(f.x + r, Math.min(x, f.x + f.w - r));
    const cy = Math.max(f.y + r, Math.min(y, f.y + f.h - r));
    return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
  }
  return false;
}

/** Color de la forma en el punto: liso, o degradado vertical si tiene c2. */
function colorEn(f, y) {
  if (!f.rgb2) return f.rgb;
  return mezcla(f.rgb, f.rgb2, Math.max(0, Math.min(1, (y - f.y) / f.h)));
}

/** Dibuja el icono en píxeles RGBA. escala < 1 deja margen (maskable). */
function rasterizar(tam, { escala = 1, redondeado = true } = {}) {
  const px = Buffer.alloc(tam * tam * 4);
  const fondo = { t: 'rect', x: 0, y: 0, w: 512, h: 512, r: redondeado ? 112 : 0 };
  const N = 4; // supermuestreo 4×4 para suavizar bordes
  const formas = FORMAS.map(f => ({ ...f, rgb: hexARgb(f.c), rgb2: f.c2 ? hexARgb(f.c2) : null }));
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
          for (const f of formas) if (dentro(f, x, y)) col = colorEn(f, y);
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

/** Rectángulo con un radio por esquina, como trazado SVG. */
function trazadoRect(f) {
  const [a, b, c, d] = Array.isArray(f.r) ? f.r : [f.r, f.r, f.r, f.r];
  const x2 = f.x + f.w, y2 = f.y + f.h;
  return `M${f.x + a} ${f.y}H${x2 - b}A${b} ${b} 0 0 1 ${x2} ${f.y + b}V${y2 - c}A${c} ${c} 0 0 1 ${x2 - c} ${y2}` +
    `H${f.x + d}A${d} ${d} 0 0 1 ${f.x} ${y2 - d}V${f.y + a}A${a} ${a} 0 0 1 ${f.x + a} ${f.y}Z`;
}

function svg() {
  const defs = [];
  const partes = FORMAS.map((f, i) => {
    let relleno = f.c;
    if (f.c2) {
      defs.push(`<linearGradient id="g${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${f.c}"/><stop offset="1" stop-color="${f.c2}"/></linearGradient>`);
      relleno = `url(#g${i})`;
    }
    if (f.t === 'circulo') return `<circle cx="${f.cx}" cy="${f.cy}" r="${f.r}" fill="${relleno}"/>`;
    if (f.t === 'linea') return `<line x1="${f.x1}" y1="${f.y1}" x2="${f.x2}" y2="${f.y2}" stroke="${relleno}" stroke-width="${f.g}" stroke-linecap="round"/>`;
    return `<path d="${trazadoRect(f)}" fill="${relleno}"/>`;
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n' +
    (defs.length ? '  <defs>' + defs.join('') + '</defs>\n' : '') +
    '  <rect width="512" height="512" rx="112" fill="' + FONDO + '"/>\n  ' +
    partes.join('\n  ') + '\n</svg>\n';
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'icono.svg'), svg());
fs.writeFileSync(path.join(dir, 'icono-192.png'), png(192, rasterizar(192)));
fs.writeFileSync(path.join(dir, 'icono-512.png'), png(512, rasterizar(512)));
// Maskable: fondo a sangre y dibujo al 78 % para que quepa en la zona segura (círculo del 80 %)
fs.writeFileSync(path.join(dir, 'icono-maskable-512.png'), png(512, rasterizar(512, { escala: 0.78, redondeado: false })));
console.log('Iconos generados en', dir);
