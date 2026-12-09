/* =====================================================================
   generar-iconos.js — Crea los iconos de la PWA sin librerías externas.
   Uso:  node herramientas/generar-iconos.js
   Parte de herramientas/logo.png (PNG RGBA grande, fondo transparente)
   y genera en icons/:
     · icono-512.png, icono-192.png y icono-48.png → fondo transparente
     · icono-apple-180.png → iPhone: recortado al logo y con fondo,
       porque iOS no admite transparencia (la pintaría de negro)
   Para cambiar el logo basta con sustituir logo.png y volver a ejecutarlo.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ORIGEN = path.join(__dirname, 'logo.png');
const DESTINO = path.join(__dirname, '..', 'icons');
const FONDO_IPHONE = [68, 68, 70]; // gris de las teclas: rellena las esquinas transparentes

// ----- Lector PNG mínimo (8 bits, RGB o RGBA, sin entrelazar) -----
function leerPng(archivo) {
  const b = fs.readFileSync(archivo);
  let p = 8, ancho, alto, tipo, profundidad, entrelazado;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), t = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { ancho = d.readUInt32BE(0); alto = d.readUInt32BE(4); profundidad = d[8]; tipo = d[9]; entrelazado = d[12]; }
    if (t === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  if (profundidad !== 8 || (tipo !== 6 && tipo !== 2) || entrelazado) {
    throw new Error('logo.png debe ser un PNG de 8 bits RGB/RGBA sin entrelazar');
  }
  const bpp = tipo === 6 ? 4 : 3, paso = ancho * bpp;
  const crudo = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(alto * paso);
  for (let y = 0; y < alto; y++) {
    const filtro = crudo[y * (paso + 1)];
    for (let x = 0; x < paso; x++) {
      const v = crudo[y * (paso + 1) + 1 + x];
      const a = x >= bpp ? px[y * paso + x - bpp] : 0;
      const u = y ? px[(y - 1) * paso + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * paso + x - bpp] : 0;
      let r;
      switch (filtro) {
        case 0: r = v; break;
        case 1: r = v + a; break;
        case 2: r = v + u; break;
        case 3: r = v + ((a + u) >> 1); break;
        case 4: { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c);
          r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c); break; }
        default: throw new Error('Filtro PNG desconocido: ' + filtro);
      }
      px[y * paso + x] = r & 255;
    }
  }
  // Siempre RGBA
  const rgba = Buffer.alloc(ancho * alto * 4);
  for (let i = 0, j = 0; i < ancho * alto; i++, j += bpp) {
    rgba[i * 4] = px[j]; rgba[i * 4 + 1] = px[j + 1]; rgba[i * 4 + 2] = px[j + 2];
    rgba[i * 4 + 3] = bpp === 4 ? px[j + 3] : 255;
  }
  return { ancho, alto, rgba };
}

/** Caja que ocupa el logo (píxeles con algo de opacidad). */
function cajaOpaca(img) {
  let x0 = img.ancho, y0 = img.alto, x1 = -1, y1 = -1;
  for (let y = 0; y < img.alto; y++) for (let x = 0; x < img.ancho; x++) {
    if (img.rgba[(y * img.ancho + x) * 4 + 3] > 8) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Reduce un trozo cuadrado de la imagen a tam×tam promediando por áreas
 * (con alfa premultiplicado para que los bordes no salgan oscuros).
 */
function reducir(img, tam, zona = { x: 0, y: 0, w: img.ancho, h: img.alto }) {
  const pesos = (inicio, largo) => {
    const escala = largo / tam, lista = [];
    for (let i = 0; i < tam; i++) {
      const a = inicio + i * escala, b = a + escala, w = [];
      for (let s = Math.floor(a); s < Math.ceil(b); s++) {
        const cubre = Math.min(b, s + 1) - Math.max(a, s);
        if (cubre > 0) w.push([s, cubre]);
      }
      lista.push(w);
    }
    return lista;
  };
  const px = pesos(zona.x, zona.w), py = pesos(zona.y, zona.h);
  const salida = Buffer.alloc(tam * tam * 4);
  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      let r = 0, g = 0, b = 0, a = 0, total = 0;
      for (const [sy, wy] of py[y]) for (const [sx, wx] of px[x]) {
        const i = (sy * img.ancho + sx) * 4, w = wx * wy, al = img.rgba[i + 3] / 255;
        r += img.rgba[i] * al * w; g += img.rgba[i + 1] * al * w; b += img.rgba[i + 2] * al * w;
        a += al * w; total += w;
      }
      const o = (y * tam + x) * 4;
      if (a > 0) { salida[o] = Math.round(r / a); salida[o + 1] = Math.round(g / a); salida[o + 2] = Math.round(b / a); }
      salida[o + 3] = Math.round(a / total * 255);
    }
  }
  return salida;
}

/** Pone un fondo opaco detrás (para el iPhone). */
function conFondo(rgba, fondo) {
  const out = Buffer.from(rgba);
  for (let i = 0; i < out.length; i += 4) {
    const al = out[i + 3] / 255;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(out[i + k] * al + fondo[k] * (1 - al));
    out[i + 3] = 255;
  }
  return out;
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

// ----- Generación -----
const logo = leerPng(ORIGEN);
if (logo.ancho !== logo.alto) throw new Error('logo.png debe ser cuadrado');
fs.mkdirSync(DESTINO, { recursive: true });

// Instalación (Windows, Linux, Android) y página: el logo tal cual, con su margen transparente.
for (const tam of [512, 192, 48]) {
  fs.writeFileSync(path.join(DESTINO, `icono-${tam}.png`), png(tam, reducir(logo, tam)));
}

// iPhone: recortado justo al logo (iOS ya redondea las esquinas) y sin transparencia.
const caja = cajaOpaca(logo);
const lado = Math.max(caja.w, caja.h);
const zona = { x: caja.x + (caja.w - lado) / 2, y: caja.y + (caja.h - lado) / 2, w: lado, h: lado };
fs.writeFileSync(path.join(DESTINO, 'icono-apple-180.png'), png(180, conFondo(reducir(logo, 180, zona), FONDO_IPHONE)));

// El icono vectorial anterior ya no corresponde con el logo.
const svgViejo = path.join(DESTINO, 'icono.svg');
if (fs.existsSync(svgViejo)) fs.unlinkSync(svgViejo);

console.log('Iconos generados en', DESTINO, '(logo en', caja, ')');
