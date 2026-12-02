/* =====================================================================
   pruebas.js — Comprueba los casos de los ejercicios resueltos.
   Uso:  node pruebas.js
   ===================================================================== */
'use strict';
const S = require('./calculo.js');
const ip = S.enteroAIp;

// Casos del apartado 8 del enunciado (deben coincidir con los resueltos)
const casos = [
  { e: '10.248.63.11/10',   clase: 'A', red: 8,  sub: 2, host: 22, mascara: '255.192.0.0',     subred: '10.192.0.0',     bc: '10.255.255.255',  n: 4 },
  { e: '192.168.12.144/27', clase: 'C', red: 24, sub: 3, host: 5,  mascara: '255.255.255.224', subred: '192.168.12.128', bc: '192.168.12.159',  n: 8, gw: '192.168.12.129' },
  { e: '126.243.86.15/16',  clase: 'A', red: 8,  sub: 8, host: 16, mascara: '255.255.0.0',     subred: '126.243.0.0',    bc: '126.243.255.255', n: 256 },
  { e: '189.34.12.230/24',  clase: 'B', red: 16, sub: 8, host: 8,  mascara: '255.255.255.0',   subred: '189.34.12.0',    bc: '189.34.12.255',   n: 256 },
  { e: '125.23.56.87/12',   clase: 'A', red: 8,  sub: 4, host: 20, mascara: '255.240.0.0',     subred: '125.16.0.0',     bc: '125.31.255.255',  n: 16 },
  { e: '131.107.0.0/19',    clase: 'B', red: 16, sub: 3, host: 13, mascara: '255.255.224.0',   subred: '131.107.0.0',    bc: '131.107.31.255',  n: 8,
    tabla: ['131.107.0.0', '131.107.32.0', '131.107.64.0', '131.107.96.0', '131.107.128.0', '131.107.160.0', '131.107.192.0', '131.107.224.0'] },
  { e: '131.107.0.0/18',    clase: 'B', red: 16, sub: 2, host: 14, mascara: '255.255.192.0',   subred: '131.107.0.0',    bc: '131.107.63.255',  n: 4,
    tabla: ['131.107.0.0', '131.107.64.0', '131.107.128.0', '131.107.192.0'] },
  { e: '210.10.49.63/26',   clase: 'C', red: 24, sub: 2, host: 6,  mascara: '255.255.255.192', subred: '210.10.49.0',    bc: '210.10.49.63',    n: 4, tipo: 'difusion-subred' },
  { e: '152.34.130.45/17',  clase: 'B', red: 16, sub: 1, host: 15, mascara: '255.255.128.0',   subred: '152.34.128.0',   bc: '152.34.255.255',  n: 2, tipo: 'host' },
  { e: '10.0.0.0/12',       clase: 'A', red: 8,  sub: 4, host: 20, mascara: '255.240.0.0',     subred: '10.0.0.0',       bc: '10.15.255.255',   n: 16,
    tablaInicio: ['10.0.0.0', '10.16.0.0', '10.32.0.0'], tablaFin: '10.240.0.0' }
];

let fallos = 0;
function comprobar(caso, campo, obtenido, esperado) {
  if (String(obtenido) !== String(esperado)) {
    fallos++;
    console.log(`  ✗ ${caso}: ${campo} = ${obtenido} (esperado ${esperado})`);
  }
}

for (const c of casos) {
  const res = S.calcularDireccionamiento(c.e);
  if (!res.ok) { fallos++; console.log('  ✗ ' + c.e + ': ' + res.error); continue; }
  const r = res.r;
  comprobar(c.e, 'clase', r.clase.letra, c.clase);
  comprobar(c.e, 'bits red', r.bitsRedVisual, c.red);
  comprobar(c.e, 'bits subred', r.bitsSubred, c.sub);
  comprobar(c.e, 'bits host', r.bitsHost, c.host);
  comprobar(c.e, 'máscara', ip(r.mascara), c.mascara);
  comprobar(c.e, 'subred', ip(r.subred), c.subred);
  comprobar(c.e, 'broadcast', ip(r.broadcast), c.bc);
  comprobar(c.e, 'nº subredes', r.numSubredes, c.n);
  if (c.gw) comprobar(c.e, 'puerta de enlace', ip(r.gateway), c.gw);
  if (c.tipo) comprobar(c.e, 'tipo de IP', r.tipoIP.codigo, c.tipo);
  const t = S.generarTablaSubredes(r).filas.filter(f => !f.hueco);
  if (c.tabla) comprobar(c.e, 'tabla', t.map(f => ip(f.subred)).join(','), c.tabla.join(','));
  if (c.tablaInicio) {
    comprobar(c.e, 'tabla inicio', t.slice(0, 3).map(f => ip(f.subred)).join(','), c.tablaInicio.join(','));
    comprobar(c.e, 'tabla fin', ip(t[t.length - 1].subred), c.tablaFin);
  }
  // La explicación debe generarse sin errores y acabar en "Conclusión"
  const pasos = S.generarExplicacion(r);
  comprobar(c.e, 'nº pasos', pasos.length, 9);
  S.explicacionAMarkdown(pasos);
  console.log(`  ✓ ${c.e.padEnd(18)} clase ${r.clase.letra} · ${ip(r.subred)} · bc ${ip(r.broadcast)} · ${r.numSubredes} subredes · ${r.tipoIP.texto}`);
}

// Difusiones del ejercicio 2 de los resueltos (131.107.0.0/19)
const r19 = S.calcularDireccionamiento('131.107.0.0/19').r;
const bcs = S.generarTablaSubredes(r19).filas.map(f => ip(f.broadcast));
comprobar('131.107.0.0/19', 'difusión #0,#1,#2,#7', [bcs[0], bcs[1], bcs[2], bcs[7]].join(','), '131.107.31.255,131.107.63.255,131.107.95.255,131.107.255.255');

// Ficha "Rango IP" (5Rango_IP.pdf): bits de red = prefijo, siguiente red = difusión + 1
// Columnas: IP | bits red | bits host | máscara | red | broadcast | 1ª | última | siguiente | equipos
const ficha = [
  ['192.168.1.50/29',   '192.168.1.50/29|29|3|255.255.255.248|192.168.1.48|192.168.1.55|192.168.1.49|192.168.1.54|192.168.1.56|6'],
  ['10.20.35.49/12',    '10.20.35.49/12|12|20|255.240.0.0|10.16.0.0|10.31.255.255|10.16.0.1|10.31.255.254|10.32.0.0|1.048.574'],
  ['19.54.254.2/9',     '19.54.254.2/9|9|23|255.128.0.0|19.0.0.0|19.127.255.255|19.0.0.1|19.127.255.254|19.128.0.0|8.388.606'],
  ['190.33.199.133/18', '190.33.199.133/18|18|14|255.255.192.0|190.33.192.0|190.33.255.255|190.33.192.1|190.33.255.254|190.34.0.0|16.382'],
  ['9.16.20.255/15',    '9.16.20.255/15|15|17|255.254.0.0|9.16.0.0|9.17.255.255|9.16.0.1|9.17.255.254|9.18.0.0|131.070']
];
for (const [e, esperado] of ficha) {
  const r = S.calcularDireccionamiento(e).r;
  const obtenido = S.filaFicha(r).map(c => c[1]).join('|');
  comprobar(e, 'fila ficha', obtenido, esperado);
  if (obtenido === esperado) console.log('  ✓ ficha ' + e);
}
comprobar('192.168.1.50/29', 'siguiente dentro de la clase', S.calcularDireccionamiento('192.168.1.50/29').r.siguienteFueraDeClase, false);
comprobar('192.168.1.250/29', 'siguiente fuera de la clase', S.calcularDireccionamiento('192.168.1.250/29').r.siguienteFueraDeClase, true);
comprobar('192.168.1.250/29', 'siguiente red', ip(S.calcularDireccionamiento('192.168.1.250/29').r.siguienteRed), '192.168.2.0');

// Casos especiales
const esp = [
  ['192.168.0.0/22', r => r.esSuperred && r.bitsSubred === 0 && ip(r.broadcast) === '192.168.3.255' && r.hostsPorSubred === 1022],
  ['192.168.1.10/24', r => r.bitsSubred === 0 && r.numSubredes === 1 && r.tipoIP.codigo === 'host'],
  ['10.0.0.1/31', r => r.hostsPorSubred === 0 && r.gateway === null],
  ['10.0.0.1/32', r => r.hostsPorSubred === 0 && ip(r.subred) === '10.0.0.1'],
  ['223.255.255.1/24', r => r.clase.letra === 'C'],
  ['0.0.0.0/0', r => r.tipo.tipo === 'especial' && r.mascara === 0],
  ['127.0.0.1/8', r => r.tipo.tipo === 'loopback'],
  ['169.254.3.4/16', r => r.tipo.tipo === 'APIPA'],
  ['172.20.1.1/16', r => r.tipo.tipo === 'privada'],
  ['172.32.1.1/16', r => r.tipo.tipo === 'pública'],
  ['131.107.255.255/19', r => r.tipoIP.codigo === 'difusion-red'],
  ['10.1.2.3/30', r => r.numSubredes === 4194304 && S.generarTablaSubredes(r).filas.length <= 75],
  ['10.200.200.200/30', r => S.generarTablaSubredes(r).filas.some(f => f.esLaDeLaIP)]
];
for (const [e, fn] of esp) {
  const res = S.calcularDireccionamiento(e);
  if (!res.ok || !fn(res.r)) { fallos++; console.log('  ✗ especial ' + e); }
  else { S.explicacionAMarkdown(S.generarExplicacion(res.r)); console.log('  ✓ especial ' + e); }
}

// Errores de entrada
// Clases D y E: la calculadora solo hace hasta la clase C
for (const e of ['224.0.0.5/24', '239.1.1.1/8', '250.1.1.1/8', '255.255.255.255/32',
                 '', '192.168.1.1','192.168.1/24', '192.168.1.256/24', '192.168.1.1/33', 'a.b.c.d/8', '1.2.3.4/']) {
  const res = S.calcularDireccionamiento(e);
  if (res.ok) { fallos++; console.log('  ✗ debería dar error: "' + e + '"'); }
  else console.log('  ✓ error "' + e + '" → ' + res.error);
}

console.log(fallos === 0 ? '\nTODO CORRECTO ✔' : `\n${fallos} FALLO(S) ✗`);
process.exit(fallos ? 1 : 0);
