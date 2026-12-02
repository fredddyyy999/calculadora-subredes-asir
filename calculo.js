/* =====================================================================
   calculo.js — Lógica de cálculo de subredes IPv4 (ASIR · PAR · Tema 9)
   ---------------------------------------------------------------------
   Aquí solo hay FUNCIONES PURAS: reciben datos y devuelven datos.
   No tocan la página (DOM) ni el almacenamiento. Así se pueden probar
   con Node (ver pruebas.js) y la interfaz (app.js) solo pinta resultados.

   Todas las direcciones se manejan como enteros SIN SIGNO de 32 bits.
   En JavaScript los operadores de bits (&, |, ~, <<) devuelven enteros
   CON signo, así que después de cada operación se aplica ">>> 0" para
   volver a tener un número positivo entre 0 y 4.294.967.295.
   ===================================================================== */
(function (global) {
  'use strict';

  /* -------------------------------------------------------------------
     1. Conversiones básicas
     ------------------------------------------------------------------- */

  /** [a,b,c,d] → entero de 32 bits sin signo */
  function octetosAEntero(o) {
    return ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
  }

  /** entero de 32 bits → [a,b,c,d] */
  function enteroAOctetos(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  }

  /** entero → "a.b.c.d" */
  function enteroAIp(n) {
    return enteroAOctetos(n).join('.');
  }

  /** número 0-255 → "00001010" (8 bits) */
  function aBinario8(x) {
    return x.toString(2).padStart(8, '0');
  }

  /** entero → "00001010.11111000.00111111.00001011" */
  function enteroABinario(n) {
    return enteroAOctetos(n).map(aBinario8).join('.');
  }

  /** Exponente en superíndice: 5 → "⁵", 12 → "¹²" */
  function superindice(n) {
    var mapa = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    return String(n).split('').map(function (c) { return mapa[+c]; }).join('');
  }

  /** Número con separador de miles español (4194302 → "4.194.302") */
  function formatearNumero(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /** Descompone un octeto en potencias de 2: 10 → [8, 2] */
  function descomponerPotencias(x) {
    var partes = [];
    for (var p = 128; p >= 1; p = p / 2) {
      if (x & p) partes.push(p);
    }
    return partes;
  }

  /* -------------------------------------------------------------------
     2. Entrada: leer y validar "IP/prefijo"
     ------------------------------------------------------------------- */

  /**
   * Lee el texto escrito por el usuario.
   * Devuelve { ok:true, octetos, prefijo } o { ok:false, error }.
   */
  function parsearEntrada(texto) {
    var t = String(texto || '').replace(/\s+/g, '');
    if (t === '') {
      return { ok: false, error: 'Escribe una dirección IP con su prefijo, por ejemplo 192.168.12.144/27.' };
    }
    var partes = t.split('/');
    if (partes.length === 1) {
      return { ok: false, error: 'Falta el prefijo. Añade "/" y el número de bits de la máscara, por ejemplo ' + t + '/24.' };
    }
    if (partes.length > 2) {
      return { ok: false, error: 'Solo puede haber una barra "/". Formato correcto: IP/prefijo (ej. 10.0.0.0/12).' };
    }
    var ipTexto = partes[0];
    var prefTexto = partes[1];

    var octetosTexto = ipTexto.split('.');
    if (octetosTexto.length !== 4) {
      return { ok: false, error: 'La IP debe tener 4 octetos separados por puntos (has escrito ' + octetosTexto.length + ').' };
    }
    var octetos = [];
    for (var i = 0; i < 4; i++) {
      var ot = octetosTexto[i];
      if (ot === '') {
        return { ok: false, error: 'El octeto ' + (i + 1) + ' está vacío.' };
      }
      if (!/^\d{1,3}$/.test(ot)) {
        return { ok: false, error: 'El octeto ' + (i + 1) + ' ("' + ot + '") no es un número entre 0 y 255.' };
      }
      var v = parseInt(ot, 10);
      if (v > 255) {
        return { ok: false, error: 'El octeto ' + (i + 1) + ' vale ' + v + ' y el máximo es 255 (8 bits).' };
      }
      octetos.push(v);
    }

    if (prefTexto === '') {
      return { ok: false, error: 'Después de "/" falta el prefijo (un número entre 0 y 32).' };
    }
    if (!/^\d{1,2}$/.test(prefTexto)) {
      return { ok: false, error: 'El prefijo "/' + prefTexto + '" no es válido: debe ser un número entre 0 y 32.' };
    }
    var prefijo = parseInt(prefTexto, 10);
    if (prefijo > 32) {
      return { ok: false, error: 'El prefijo /' + prefijo + ' es demasiado grande: una IPv4 solo tiene 32 bits.' };
    }
    return { ok: true, octetos: octetos, prefijo: prefijo };
  }

  /* -------------------------------------------------------------------
     3. Clase, tipo de dirección y máscara
     ------------------------------------------------------------------- */

  // La calculadora solo trabaja con las clases A, B y C.
  // Las clases D (224–239, multicast) y E (240–255, experimental) se rechazan al validar.
  var CLASES = [
    { letra: 'A', desde: 0, hasta: 127, rango: '1 – 126', bitsIniciales: '0', bitsRed: 8, mascaraDefecto: '255.0.0.0', uso: 'redes muy grandes' },
    { letra: 'B', desde: 128, hasta: 191, rango: '128 – 191', bitsIniciales: '10', bitsRed: 16, mascaraDefecto: '255.255.0.0', uso: 'redes medianas' },
    { letra: 'C', desde: 192, hasta: 223, rango: '192 – 223', bitsIniciales: '110', bitsRed: 24, mascaraDefecto: '255.255.255.0', uso: 'redes pequeñas' }
  ];

  /** Clase de una IP (A, B o C) a partir de su primer octeto; null si es D o E. */
  function calcularClase(primerOcteto) {
    for (var i = 0; i < CLASES.length; i++) {
      var c = CLASES[i];
      if (primerOcteto >= c.desde && primerOcteto <= c.hasta) {
        return Object.assign({}, c);
      }
    }
    return null;
  }

  /**
   * Tipo de dirección según el temario: pública, privada, loopback, APIPA o especial.
   * Devuelve { tipo, detalle }.
   */
  function calcularTipoDireccion(o) {
    var a = o[0], b = o[1];
    if (o.join('.') === '0.0.0.0') return { tipo: 'especial', detalle: '0.0.0.0 significa "sin IP asignada" (el equipo aún no tiene dirección)' };
    if (a === 0) return { tipo: 'especial', detalle: 'la red 0.x.x.x está reservada ("esta red") y no se asigna a equipos' };
    if (a === 127) return { tipo: 'loopback', detalle: '127.x.x.x es el loopback: el equipo se habla a sí mismo (127.0.0.1)' };
    if (a === 10) return { tipo: 'privada', detalle: 'rango privado de clase A: 10.0.0.0 – 10.255.255.255' };
    if (a === 172 && b >= 16 && b <= 31) return { tipo: 'privada', detalle: 'rango privado de clase B: 172.16.0.0 – 172.31.255.255' };
    if (a === 169 && b === 254) return { tipo: 'APIPA', detalle: '169.254.0.0 – 169.254.255.255 (APIPA): el equipo se la pone solo cuando no recibe IP del DHCP' };
    if (a === 192 && b === 168) return { tipo: 'privada', detalle: 'rango privado de clase C: 192.168.0.0 – 192.168.255.255' };
    return { tipo: 'pública', detalle: 'no está en ningún rango privado ni reservado: se puede usar en Internet' };
  }

  /** Máscara de n bits: n unos seguidos de ceros (entero sin signo). */
  function calcularMascara(prefijo) {
    // Cuidado: en JS "x << 32" equivale a "x << 0", por eso /0 va aparte.
    if (prefijo === 0) return 0;
    return (0xFFFFFFFF << (32 - prefijo)) >>> 0;
  }

  /** Dirección de subred (IP AND máscara) y difusión (subred OR NOT máscara). */
  function calcularSubred(ip, mascara) {
    var subred = (ip & mascara) >>> 0;
    var broadcast = (subred | (~mascara >>> 0)) >>> 0;
    return { subred: subred, broadcast: broadcast };
  }

  /* -------------------------------------------------------------------
     4. Cálculo completo
     ------------------------------------------------------------------- */

  /**
   * Calcula todo el direccionamiento a partir del texto "IP/n".
   * Devuelve { ok:false, error } o { ok:true, r } con todos los datos.
   */
  function calcularDireccionamiento(texto) {
    var p = parsearEntrada(texto);
    if (!p.ok) return p;

    var o = p.octetos;
    var n = p.prefijo;

    // Solo clases A, B y C: si el primer octeto es 224 o más, es clase D o E
    if (o[0] >= 224) {
      var esD = o[0] <= 239;
      return {
        ok: false,
        error: 'El primer octeto ' + o[0] + ' (' + aBinario8(o[0]) + ') empieza por ' + (esD ? '1110 → clase D (multicast)' : '1111 → clase E (experimental)') +
          '. Esta calculadora solo trabaja con las clases A, B y C (primer octeto hasta 223).'
      };
    }

    var ip = octetosAEntero(o);
    var clase = calcularClase(o[0]);
    var tipo = calcularTipoDireccion(o);
    var mascara = calcularMascara(n);
    var notMascara = (~mascara) >>> 0;   // NOT máscara: bits de host a 1
    var sb = calcularSubred(ip, mascara);
    var bitsHost = 32 - n;

    var r = {
      entrada: enteroAIp(ip) + '/' + n,
      ip: ip,
      octetos: o,
      prefijo: n,
      clase: clase,
      tipo: tipo,
      mascara: mascara,
      notMascara: notMascara,
      subred: sb.subred,
      broadcast: sb.broadcast,
      bitsHost: bitsHost,
      bitsSubred: 0,
      bitsRedClase: clase.bitsRed,
      bitsRedVisual: n,          // bits que se pintan en azul (red)
      esSuperred: false,
      numSubredes: 1,
      hostsPorSubred: bitsHost >= 2 ? Math.pow(2, bitsHost) - 2 : 0,
      totalDirecciones: Math.pow(2, bitsHost),
      gateway: null, primera: null, ultima: null,
      redClase: null, broadcastClase: null,
      indiceSubred: 0,
      salto: null,
      tipoIP: null,
      avisos: []
    };

    if (bitsHost >= 2) {
      r.gateway = (sb.subred + 1) >>> 0;
      r.primera = r.gateway;
      r.ultima = (sb.broadcast - 1) >>> 0;
    }

    var mascaraClase = calcularMascara(clase.bitsRed);
    r.redClase = (ip & mascaraClase) >>> 0;
    r.broadcastClase = (r.redClase | (~mascaraClase >>> 0)) >>> 0;

    if (n >= clase.bitsRed) {
      r.bitsSubred = n - clase.bitsRed;
      r.bitsRedVisual = clase.bitsRed;
      r.numSubredes = Math.pow(2, r.bitsSubred);
      // Nº de subred: cuántos "bloques" de 2^bitsHost hay desde la red de la clase
      r.indiceSubred = Math.floor((sb.subred - r.redClase) / Math.pow(2, bitsHost));
    } else {
      // Prefijo más corto que la clase → superred (CIDR)
      r.esSuperred = true;
      r.bitsRedVisual = n;
      r.redesAgrupadas = Math.pow(2, clase.bitsRed - n);
      r.avisos.push('Superred (CIDR): el prefijo /' + n + ' es menor que el de la clase ' + clase.letra + ' (/' + clase.bitsRed + '). Agrupa ' + formatearNumero(r.redesAgrupadas) + ' redes de clase ' + clase.letra + '. No hay bits de subred.');
    }

    if (r.bitsSubred === 0 && !r.esSuperred) {
      r.avisos.push('El prefijo coincide con la máscara por defecto de la clase ' + clase.letra + ': no hay subredes, es 1 sola red.');
    }
    if (n === 31) r.avisos.push('Con /31 solo hay 2 direcciones (subred y difusión): 2¹ − 2 = 0 hosts útiles en el cálculo clásico.');
    if (n === 32) r.avisos.push('Con /32 la "subred" es una sola dirección: 2⁰ − 2 no da hosts útiles en el cálculo clásico (se usa para identificar un único equipo).');
    if (tipo.tipo === 'especial' || tipo.tipo === 'loopback') {
      r.avisos.push('Dirección ' + tipo.tipo + ': ' + tipo.detalle + '.');
    }

    // Número mágico / salto entre subredes
    if (n > 0) {
      var idx = Math.floor((n - 1) / 8);        // octeto donde acaba la máscara (0..3)
      var valor = enteroAOctetos(mascara)[idx];
      r.salto = { octeto: idx, valorMascara: valor, salto: 256 - valor };
    }

    // Siguiente dirección de red = difusión + 1 (la primera dirección del bloque siguiente)
    r.siguienteRed = (sb.broadcast + 1) >>> 0;
    // ¿Se sale de la red de la clase? (p. ej. 192.168.1.248/29 → 192.168.2.0)
    r.siguienteFueraDeClase = r.esSuperred || sb.broadcast === r.broadcastClase;

    r.tipoIP = calcularTipoIP(r);
    return { ok: true, r: r };
  }

  /**
   * Fila con las columnas de la ficha "Rango IP" del Tema 9, en el mismo orden.
   * En esa ficha solo hay "bits de red" y "bits de host": bits de red = prefijo.
   * Devuelve [[columna, valor], …].
   */
  function filaFicha(r) {
    var util = r.bitsHost >= 2;
    return [
      ['IP', r.entrada],
      ['Bits de red', String(r.prefijo)],
      ['Bits de host', String(r.bitsHost)],
      ['Máscara', enteroAIp(r.mascara)],
      ['Dir. red', enteroAIp(r.subred)],
      ['Dir. broadcast', enteroAIp(r.broadcast)],
      ['1ª IP válida', util ? enteroAIp(r.primera) : '—'],
      ['Última IP válida', util ? enteroAIp(r.ultima) : '—'],
      ['Siguiente dirección red', enteroAIp(r.siguienteRed)],
      ['Nº equipos disponibles', formatearNumero(r.hostsPorSubred)]
    ];
  }

  /**
   * Qué es la IP introducida (ejercicio 3 de los resueltos):
   * dirección de red, de subred, difusión de subred, difusión de red o host.
   */
  function calcularTipoIP(r) {
    var ip = r.ip, k = r.indiceSubred;
    if (r.prefijo === 32) return { codigo: 'host', texto: 'Dirección de un único equipo (/32)' };
    if (r.prefijo === 31) return { codigo: 'host', texto: 'Enlace /31: sin hosts útiles en el cálculo clásico' };

    if (r.esSuperred) {
      if (ip === r.subred) return { codigo: 'red', texto: 'Dirección de red (superred)' };
      if (ip === r.broadcast) return { codigo: 'difusion-red', texto: 'Difusión de red (superred)' };
      return { codigo: 'host', texto: 'Host de la superred' };
    }
    if (r.bitsSubred === 0) {
      if (ip === r.subred) return { codigo: 'red', texto: 'Dirección de red' };
      if (ip === r.broadcast) return { codigo: 'difusion-red', texto: 'Difusión de red' };
      return { codigo: 'host', texto: 'Host de la red' };
    }
    // Hay subredes
    if (ip === r.redClase) return { codigo: 'red', texto: 'Dirección de red (coincide con la subred #0)' };
    if (ip === r.broadcastClase) return { codigo: 'difusion-red', texto: 'Difusión de red (coincide con la difusión de la subred #' + k + ')' };
    if (ip === r.subred) return { codigo: 'subred', texto: 'Dirección de subred #' + k };
    if (ip === r.broadcast) return { codigo: 'difusion-subred', texto: 'Difusión de la subred #' + k };
    return { codigo: 'host', texto: 'Host de la subred #' + k };
  }

  /* -------------------------------------------------------------------
     5. Tabla de subredes
     ------------------------------------------------------------------- */

  /** Datos de la subred número i. */
  function datosSubred(r, i) {
    var tam = Math.pow(2, r.bitsHost);
    var base = r.esSuperred || r.bitsSubred === 0 ? r.subred : r.redClase;
    var subred = (base + i * tam) >>> 0;
    var broadcast = (subred + tam - 1) >>> 0;
    var util = r.bitsHost >= 2;
    return {
      indice: i,
      subred: subred,
      broadcast: broadcast,
      gateway: util ? subred + 1 : null,
      primera: util ? subred + 1 : null,
      ultima: util ? broadcast - 1 : null,
      esLaDeLaIP: i === r.indiceSubred
    };
  }

  /**
   * Filas de la tabla de subredes. Si hay más de 256, devuelve las 64 primeras,
   * las 8 últimas y la de la IP, con huecos marcados como { hueco:true, saltadas:n }.
   */
  function generarTablaSubredes(r) {
    var total = r.numSubredes;
    var indices = [];
    if (total <= 256) {
      for (var i = 0; i < total; i++) indices.push(i);
    } else {
      for (var a = 0; a < 64; a++) indices.push(a);
      if (r.indiceSubred >= 64 && r.indiceSubred < total - 8) indices.push(r.indiceSubred);
      for (var b = total - 8; b < total; b++) indices.push(b);
    }
    var filas = [];
    var anterior = -1;
    indices.forEach(function (idx) {
      if (idx - anterior > 1) filas.push({ hueco: true, saltadas: idx - anterior - 1 });
      filas.push(datosSubred(r, idx));
      anterior = idx;
    });
    return { filas: filas, recortada: total > 256, total: total };
  }

  /* -------------------------------------------------------------------
     6. Explicación paso a paso
     -------------------------------------------------------------------
     Cada paso es { titulo, bloques:[...] }. Tipos de bloque:
       { t:'p', s }                       párrafo (admite **negrita** y `código`)
       { t:'lista', items:[...] }         lista de frases
       { t:'bin', filas:[{et, bin, inicio, op, fin}], zonas }  operación en binario
       { t:'tabla', cab:[...], filas:[[...]] }
       { t:'barra' }                      barra de 32 bits de colores
       { t:'truco', s }                   consejo 💡
     La interfaz los dibuja y explicacionAMarkdown() los pasa a texto.
  */

  var ORDINALES = ['primer', 'segundo', 'tercer', 'cuarto'];
  var SERIE_MASCARA = [0, 128, 192, 224, 240, 248, 252, 254, 255];

  function zonasDe(r) {
    return { red: r.bitsRedVisual, prefijo: r.prefijo };
  }

  /** Fila de 32 bits para un bloque 'bin'. */
  function fila32(et, valor, op, fin) {
    return { et: et, bin: enteroABinario(valor), inicio: 0, op: op || '', fin: fin || '' };
  }

  /** Cómo se lee un octeto binario en decimal: "11000000 → 128 + 64 = 192" */
  function octetoEnDecimal(x) {
    var partes = descomponerPotencias(x);
    if (x === 255) return '`11111111` → todo unos = **255**';
    if (partes.length <= 1) return '`' + aBinario8(x) + '` → **' + x + '**';
    return '`' + aBinario8(x) + '` → ' + partes.join(' + ') + ' = **' + x + '**';
  }

  function generarExplicacion(r) {
    var pasos = [];
    var c = r.clase;
    var o = r.octetos;
    var ipTxt = enteroAIp(r.ip);
    var zonas = zonasDe(r);
    var nombreSub = r.bitsSubred > 0 ? 'subred' : 'red';

    // ---------- Paso 1: clase ----------
    var b1 = [];
    b1.push({ t: 'p', s: 'Miramos solo el **primer octeto** de la IP: **' + o[0] + '**.' });
    var pot = descomponerPotencias(o[0]);
    b1.push({ t: 'p', s: 'Lo pasamos a binario' + (pot.length > 1 ? ' (' + o[0] + ' = ' + pot.join(' + ') + ')' : '') + ': ' + o[0] + ' = `' + aBinario8(o[0]) + '`.' });
    b1.push({ t: 'p', s: 'Empieza por **' + c.bitsIniciales + '** → **Clase ' + c.letra + '** (primer octeto entre ' + c.rango + ').' });
    b1.push({
      t: 'tabla',
      cab: ['Clase', 'Empieza por', 'Primer octeto', 'Bits de red', 'Máscara por defecto'],
      filas: CLASES.map(function (k) {
        return [k.letra, k.bitsIniciales, k.rango, String(k.bitsRed), k.mascaraDefecto];
      }),
      resaltar: CLASES.map(function (k) { return k.letra; }).indexOf(c.letra)
    });
    b1.push({ t: 'p', s: 'La clase ' + c.letra + ' tiene **' + c.bitsRed + ' bits de red** y su máscara por defecto es **' + c.mascaraDefecto + '** (/' + c.bitsRed + ').' });
    b1.push({ t: 'p', s: 'Además, es una dirección **' + r.tipo.tipo + '**: ' + r.tipo.detalle + '.' });
    b1.push({ t: 'truco', s: 'Para saber la clase solo hace falta el primer octeto. El /' + r.prefijo + ' no cambia la clase: se usa después para la máscara.' });
    pasos.push({ titulo: 'Identificar la clase', bloques: b1 });

    // ---------- Paso 2: repartir los 32 bits ----------
    var b2 = [];
    if (r.esSuperred) {
      b2.push({ t: 'p', s: 'La clase ' + c.letra + ' tiene ' + c.bitsRed + ' bits de red, pero el prefijo es **/' + r.prefijo + '**, que es **menor**.' });
      b2.push({ t: 'p', s: 'La máscara "quita" ' + (c.bitsRed - r.prefijo) + ' bits a la parte de red: es una **superred (CIDR)** que junta 2' + superindice(c.bitsRed - r.prefijo) + ' = ' + formatearNumero(r.redesAgrupadas) + ' redes de clase ' + c.letra + '.' });
      b2.push({ t: 'lista', items: [
        'Bits de red = prefijo = **' + r.prefijo + '**',
        'Bits de subred = **0** (no se ha pedido prestado ningún bit)',
        'Bits de host = 32 − prefijo = 32 − ' + r.prefijo + ' = **' + r.bitsHost + '**'
      ] });
      b2.push({ t: 'p', s: 'Comprobación: ' + r.prefijo + ' + 0 + ' + r.bitsHost + ' = 32 ✔' });
    } else {
      b2.push({ t: 'lista', items: [
        'Bits de red = los de la clase ' + c.letra + ' = **' + c.bitsRed + '**',
        'Bits de subred = prefijo − bits de red = ' + r.prefijo + ' − ' + c.bitsRed + ' = **' + r.bitsSubred + '**',
        'Bits de host = 32 − prefijo = 32 − ' + r.prefijo + ' = **' + r.bitsHost + '**'
      ] });
      b2.push({ t: 'p', s: 'Comprobación: ' + c.bitsRed + ' + ' + r.bitsSubred + ' + ' + r.bitsHost + ' = 32 ✔' });
      if (r.bitsSubred > 0) {
        b2.push({ t: 'p', s: 'Ojo: si una tabla solo pide **bits de red** y **bits de host** (como la ficha de rangos IP), bits de red = prefijo = ' + c.bitsRed + ' + ' + r.bitsSubred + ' = **' + r.prefijo + '** y bits de host = **' + r.bitsHost + '**.' });
      }
      if (r.bitsSubred === 0) {
        b2.push({ t: 'p', s: 'El prefijo coincide con los bits de la clase: **no se ha tomado ningún bit para subredes**, así que hay una sola red.' });
      } else {
        b2.push({ t: 'p', s: 'Los ' + r.bitsSubred + ' bits de subred se "piden prestados" a la parte de host de la clase ' + c.letra + '.' });
      }
    }
    b2.push({ t: 'barra' });
    b2.push({ t: 'truco', s: 'Error típico: pensar que /' + r.prefijo + ' son los bits de red. El prefijo es **red + subred**. Los bits de red los marca SIEMPRE la clase.' });
    pasos.push({ titulo: 'Repartir los 32 bits', bloques: b2 });

    // ---------- Paso 3: máscara ----------
    var b3 = [];
    var mo = enteroAOctetos(r.mascara);
    b3.push({ t: 'p', s: 'Escribimos **' + r.prefijo + ' unos** seguidos de **' + r.bitsHost + ' ceros** y los agrupamos de 8 en 8:' });
    b3.push({ t: 'bin', zonas: zonas, filas: [fila32('Máscara', r.mascara)] });
    b3.push({ t: 'p', s: 'Pasamos cada octeto a decimal:' });
    b3.push({ t: 'lista', items: mo.map(function (x, i) { return 'Octeto ' + (i + 1) + ': ' + octetoEnDecimal(x); }) });
    b3.push({
      t: 'tabla',
      cab: ['Unos en el octeto', 'Binario', 'Decimal'],
      filas: SERIE_MASCARA.map(function (v, i) { return [String(i), aBinario8(v), String(v)]; }),
      resaltar: mo.filter(function (x) { return x !== 255 && x !== 0; }).length
        ? SERIE_MASCARA.indexOf(mo.filter(function (x) { return x !== 255 && x !== 0; })[0]) : -1
    });
    b3.push({ t: 'p', s: 'Máscara: **' + enteroAIp(r.mascara) + '** → en notación CIDR: **/' + r.prefijo + '**.' });
    b3.push({ t: 'truco', s: 'Memoriza la serie 128, 192, 224, 240, 248, 252, 254, 255: es lo que vale un octeto con 1, 2, 3… 8 unos seguidos.' });
    pasos.push({ titulo: 'Construir la máscara', bloques: b3 });

    // ---------- Paso 4: dirección de subred (AND) ----------
    var b4 = [];
    var so = enteroAOctetos(r.subred);
    b4.push({ t: 'p', s: 'Aplicamos la regla del temario **octeto a octeto** (IP AND máscara):' });
    for (var i = 0; i < 4; i++) {
      if (mo[i] === 255) {
        b4.push({ t: 'p', s: 'Octeto ' + (i + 1) + ': la máscara vale **255** → se **copia** el de la IP → **' + o[i] + '**' });
      } else if (mo[i] === 0) {
        b4.push({ t: 'p', s: 'Octeto ' + (i + 1) + ': la máscara vale **0** → se pone **0**' });
      } else {
        b4.push({ t: 'p', s: 'Octeto ' + (i + 1) + ': la máscara vale **' + mo[i] + '** (ni 255 ni 0) → pasamos a binario y hacemos AND bit a bit:' });
        b4.push({ t: 'bin', zonas: zonas, filas: [
          { et: 'IP (' + o[i] + ')', bin: aBinario8(o[i]), inicio: i * 8, op: '', fin: '' },
          { et: 'Máscara (' + mo[i] + ')', bin: aBinario8(mo[i]), inicio: i * 8, op: 'AND', fin: '' },
          { et: 'Resultado', bin: aBinario8(so[i]), inicio: i * 8, op: '', fin: '→ ' + so[i] }
        ] });
      }
    }
    b4.push({ t: 'p', s: 'Todo junto en binario, como en clase:' });
    b4.push({ t: 'bin', zonas: zonas, filas: [
      fila32('IP', r.ip),
      fila32('Máscara', r.mascara, 'AND'),
      fila32(r.bitsSubred > 0 ? 'Subred' : 'Red', r.subred, '', '→ ' + enteroAIp(r.subred))
    ] });
    b4.push({ t: 'p', s: 'Dirección de ' + nombreSub + ': **' + enteroAIp(r.subred) + '**' + (r.bitsSubred > 0 ? ' (subred #' + r.indiceSubred + ')' : '') + '.' });
    b4.push({ t: 'truco', s: 'AND solo da 1 si **los dos** bits son 1: 1 AND 1 = 1, pero 1 AND 0 = 0 y 0 AND 0 = 0. Donde la máscara tiene 0, el resultado es siempre 0.' });
    pasos.push({ titulo: 'Calcular la dirección de ' + nombreSub, bloques: b4 });

    // ---------- Paso 5: difusión ----------
    var b5 = [];
    b5.push({ t: 'p', s: 'Ponemos a **1 todos los bits de host** (los últimos ' + r.bitsHost + '). Se hace con NOT máscara y OR:' });
    b5.push({ t: 'bin', zonas: zonas, filas: [
      fila32(r.bitsSubred > 0 ? 'Subred' : 'Red', r.subred),
      fila32('NOT másc.', r.notMascara, 'OR'),
      fila32('Difusión', r.broadcast, '', '→ ' + enteroAIp(r.broadcast))
    ] });
    b5.push({ t: 'p', s: 'Dirección de difusión (broadcast): **' + enteroAIp(r.broadcast) + '**.' });
    b5.push({ t: 'truco', s: 'Solo cambian los bits de host (verdes). Los bits de red y de subred se quedan igual que en la dirección de ' + nombreSub + '.' });
    pasos.push({ titulo: 'Calcular la difusión (broadcast)', bloques: b5 });

    // ---------- Paso 6: puerta de enlace y rango ----------
    var b6 = [];
    if (r.bitsHost >= 2) {
      b6.push({ t: 'lista', items: [
        'Puerta de enlace = ' + nombreSub + ' + 1 = ' + enteroAIp(r.subred) + ' + 1 = **' + enteroAIp(r.gateway) + '** (por convención, la primera IP útil)',
        'Primera IP útil = **' + enteroAIp(r.primera) + '**',
        'Última IP útil = difusión − 1 = ' + enteroAIp(r.broadcast) + ' − 1 = **' + enteroAIp(r.ultima) + '**'
      ] });
      b6.push({ t: 'bin', zonas: zonas, filas: [
        fila32('Pta. enlace', r.gateway, '', '→ ' + enteroAIp(r.gateway)),
        fila32('Última', r.ultima, '', '→ ' + enteroAIp(r.ultima))
      ] });
      b6.push({ t: 'p', s: 'Rango útil para equipos: **' + enteroAIp(r.primera) + ' → ' + enteroAIp(r.ultima) + '**.' });
      b6.push({ t: 'truco', s: 'La primera dirección (todo 0 en host) y la última (todo 1 en host) nunca se ponen a un equipo.' });
    } else {
      b6.push({ t: 'p', s: 'Con /' + r.prefijo + ' solo hay ' + r.totalDirecciones + ' dirección' + (r.totalDirecciones > 1 ? 'es' : '') + ': no quedan IPs útiles en el cálculo clásico, así que no hay puerta de enlace ni rango.' });
    }
    b6.push({ t: 'p', s: 'Siguiente dirección de red = difusión + 1 = ' + enteroAIp(r.broadcast) + ' + 1 = **' + enteroAIp(r.siguienteRed) + '**' +
      (r.siguienteFueraDeClase ? ' (ya es otra red de clase, fuera de ' + enteroAIp(r.redClase) + '/' + c.bitsRed + ').' : '.') });
    b6.push({ t: 'p', s: 'Nº de equipos disponibles = **' + formatearNumero(r.hostsPorSubred) + '** (se cuenta en el paso siguiente).' });
    pasos.push({ titulo: 'Puerta de enlace, rango útil y siguiente red', bloques: b6 });

    // ---------- Paso 7: contar subredes y hosts ----------
    var b7 = [];
    if (r.esSuperred) {
      b7.push({ t: 'p', s: 'No hay bits de subred: es **1 sola red** (una superred que agrupa ' + formatearNumero(r.redesAgrupadas) + ' redes de clase ' + c.letra + ').' });
    } else {
      b7.push({ t: 'p', s: 'Nº de subredes = 2^(bits de subred) = 2' + superindice(r.bitsSubred) + ' = **' + formatearNumero(r.numSubredes) + '**' + (r.bitsSubred === 0 ? ' (una sola red, sin subredes)' : '') + '.' });
    }
    if (r.bitsHost >= 2) {
      b7.push({ t: 'p', s: 'Hosts por ' + nombreSub + ' = 2^(bits de host) − 2 = 2' + superindice(r.bitsHost) + ' − 2 = ' + formatearNumero(r.totalDirecciones) + ' − 2 = **' + formatearNumero(r.hostsPorSubred) + '**.' });
      b7.push({ t: 'p', s: 'Se restan 2 porque en cada ' + nombreSub + ' hay dos direcciones reservadas: la de **' + nombreSub + '** (todo 0 en host) y la de **difusión** (todo 1 en host).' });
    } else {
      b7.push({ t: 'p', s: 'Hosts = 2' + superindice(r.bitsHost) + ' − 2 → no quedan hosts útiles en el cálculo clásico (**0**).' });
    }
    b7.push({ t: 'truco', s: 'El −2 va solo en los **hosts**. En las subredes no se resta nada: 2' + superindice(Math.max(r.bitsSubred, 1)) + ' = ' + Math.pow(2, Math.max(r.bitsSubred, 1)) + ' subredes.' });
    pasos.push({ titulo: 'Contar subredes y hosts', bloques: b7 });

    // ---------- Paso 8: salto entre subredes ----------
    var b8 = [];
    if (r.bitsSubred > 0 && r.salto) {
      var s = r.salto;
      b8.push({ t: 'p', s: 'El **octeto interesante** es el ' + ORDINALES[s.octeto] + ' octeto de la máscara (donde acaban los unos): vale **' + s.valorMascara + '**.' });
      b8.push({ t: 'p', s: 'Número mágico (salto) = 256 − ' + s.valorMascara + ' = **' + s.salto + '**.' });
      var serie = [];
      for (var v = 0; v < 256 && serie.length < 5; v += s.salto) serie.push(v);
      var subEnOcteto = 256 / s.salto;
      b8.push({ t: 'p', s: 'En ese octeto las subredes van de ' + s.salto + ' en ' + s.salto + ': ' + serie.join(', ') + (subEnOcteto > serie.length ? ', … ' + (256 - s.salto) : '') + '.' +
        (r.numSubredes > subEnOcteto ? ' Al llegar a 256 vuelve a 0 y se suma 1 al octeto anterior (los bits de subred ocupan más de un octeto).' : '') });
      b8.push({ t: 'p', s: 'Así se generan las subredes (bits de subred en naranja):' });
      var filas8 = [];
      var cuantas = Math.min(r.numSubredes, 8);
      for (var k = 0; k < cuantas; k++) {
        var d = datosSubred(r, k);
        filas8.push(fila32('#' + k, d.subred, '', '→ ' + enteroAIp(d.subred)));
      }
      if (r.numSubredes > 8) {
        var ult = datosSubred(r, r.numSubredes - 1);
        filas8.push({ et: '…', bin: '', inicio: 0, op: '', fin: '' });
        filas8.push(fila32('#' + (r.numSubredes - 1), ult.subred, '', '→ ' + enteroAIp(ult.subred)));
      }
      b8.push({ t: 'bin', zonas: zonas, filas: filas8 });
      b8.push({ t: 'truco', s: 'La última subred siempre tiene ' + (256 - s.salto) + ' (= 256 − salto) en el octeto interesante. Si no te sale, revisa el salto.' });
    } else {
      b8.push({ t: 'p', s: 'No hay bits de subred, así que **no hay salto**: solo existe una red, ' + enteroAIp(r.subred) + '/' + r.prefijo + '.' });
    }
    pasos.push({ titulo: 'Salto entre subredes (número mágico)', bloques: b8 });

    // ---------- Paso 9: conclusión ----------
    var b9 = [];
    var frase = 'La IP **' + ipTxt + '/' + r.prefijo + '** es de **clase ' + c.letra + '** (' + r.tipo.tipo + ') y es: **' + r.tipoIP.texto.toLowerCase() + '**.';
    b9.push({ t: 'p', s: frase });
    if (r.bitsSubred > 0) {
      b9.push({ t: 'p', s: 'Pertenece a la **subred #' + r.indiceSubred + ': ' + enteroAIp(r.subred) + '** de las ' + formatearNumero(r.numSubredes) + ' que salen de la red ' + enteroAIp(r.redClase) + '/' + c.bitsRed + '.' });
    } else {
      b9.push({ t: 'p', s: 'Pertenece a la red **' + enteroAIp(r.subred) + '/' + r.prefijo + '**.' });
    }
    if (r.bitsHost >= 2) {
      b9.push({ t: 'p', s: 'Puerta de enlace ' + enteroAIp(r.gateway) + ', hosts de ' + enteroAIp(r.primera) + ' a ' + enteroAIp(r.ultima) + ' (' + formatearNumero(r.hostsPorSubred) + ' hosts) y difusión ' + enteroAIp(r.broadcast) + '.' });
    }
    pasos.push({ titulo: 'Conclusión', bloques: b9 });

    return pasos;
  }

  /* -------------------------------------------------------------------
     7. Textos para copiar y exportar
     ------------------------------------------------------------------- */

  /** Resumen en texto plano (para el botón "Copiar resultados"). */
  function textoResumen(r) {
    var L = [];
    L.push('Cálculo de ' + r.entrada);
    L.push('Clase: ' + r.clase.letra + ' (' + r.tipo.tipo + ')');
    L.push('Máscara: ' + enteroAIp(r.mascara) + ' (/' + r.prefijo + ')');
    L.push('Máscara binaria: ' + enteroABinario(r.mascara));
    L.push('Bits de red: ' + r.bitsRedVisual + ' · subred: ' + r.bitsSubred + ' · host: ' + r.bitsHost);
    L.push('Máscara por defecto: ' + r.clase.mascaraDefecto);
    L.push('Nº de subredes: ' + formatearNumero(r.numSubredes) + ' · hosts por subred: ' + formatearNumero(r.hostsPorSubred));
    L.push((r.bitsSubred > 0 ? 'Subred #' + r.indiceSubred : 'Red') + ': ' + enteroAIp(r.subred));
    if (r.gateway !== null) {
      L.push('Puerta de enlace: ' + enteroAIp(r.gateway));
      L.push('Rango útil: ' + enteroAIp(r.primera) + ' – ' + enteroAIp(r.ultima));
    }
    L.push('Difusión: ' + enteroAIp(r.broadcast));
    L.push('Siguiente dirección de red: ' + enteroAIp(r.siguienteRed));
    L.push('Tipo de la IP: ' + r.tipoIP.texto);
    return L.join('\n');
  }

  /** Pasa un paso de la explicación a Markdown (para el historial y exportar). */
  function explicacionAMarkdown(pasos) {
    var out = [];
    pasos.forEach(function (paso, i) {
      out.push('### ' + (i + 1) + '. ' + paso.titulo);
      out.push('');
      paso.bloques.forEach(function (b) {
        if (b.t === 'p') { out.push(b.s); out.push(''); }
        else if (b.t === 'lista') { b.items.forEach(function (it) { out.push('- ' + it); }); out.push(''); }
        else if (b.t === 'truco') { out.push('> 💡 Truco: ' + b.s); out.push(''); }
        else if (b.t === 'tabla') {
          out.push('| ' + b.cab.join(' | ') + ' |');
          out.push('|' + b.cab.map(function () { return '---'; }).join('|') + '|');
          b.filas.forEach(function (f) { out.push('| ' + f.join(' | ') + ' |'); });
          out.push('');
        } else if (b.t === 'bin') {
          var ancho = 0;
          b.filas.forEach(function (f) { ancho = Math.max(ancho, f.et.length); });
          out.push('```');
          b.filas.forEach(function (f) {
            out.push((f.et.padEnd(ancho) + '  ' + f.bin + (f.op ? '  ' + f.op : '') + (f.fin ? '  ' + f.fin : '')).replace(/\s+$/, ''));
          });
          out.push('```');
          out.push('');
        }
        // 'barra' es solo visual: en texto ya está la lista de bits.
      });
    });
    return out.join('\n').trim();
  }

  /* -------------------------------------------------------------------
     Exportar las funciones (navegador y Node)
     ------------------------------------------------------------------- */
  var API = {
    octetosAEntero: octetosAEntero,
    enteroAOctetos: enteroAOctetos,
    enteroAIp: enteroAIp,
    aBinario8: aBinario8,
    enteroABinario: enteroABinario,
    superindice: superindice,
    formatearNumero: formatearNumero,
    parsearEntrada: parsearEntrada,
    calcularClase: calcularClase,
    calcularTipoDireccion: calcularTipoDireccion,
    calcularMascara: calcularMascara,
    calcularSubred: calcularSubred,
    calcularDireccionamiento: calcularDireccionamiento,
    calcularTipoIP: calcularTipoIP,
    datosSubred: datosSubred,
    generarTablaSubredes: generarTablaSubredes,
    generarExplicacion: generarExplicacion,
    textoResumen: textoResumen,
    filaFicha: filaFicha,
    explicacionAMarkdown: explicacionAMarkdown
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else global.Subredes = API;
})(typeof self !== 'undefined' ? self : this);
