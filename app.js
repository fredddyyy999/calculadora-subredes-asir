/* =====================================================================
   app.js — Interfaz de la Calculadora de Subredes ASIR
   ---------------------------------------------------------------------
   Este archivo solo se encarga de la PÁGINA: leer lo que escribe el
   usuario, pintar resultados, historial, modo examen y la parte PWA.
   Todos los cálculos están en calculo.js (objeto global "Subredes").
   ===================================================================== */
(function () {
  'use strict';

  var S = window.Subredes;
  var ip = S.enteroAIp;

  /* -------------------------------------------------------------------
     Utilidades
     ------------------------------------------------------------------- */
  function $(sel) { return document.querySelector(sel); }

  function escaparHtml(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** Convierte **negrita** y `código` de las frases de la explicación a HTML. */
  function mdEnLinea(t) {
    return escaparHtml(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  }

  var temporizadorToast = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('visible');
    clearTimeout(temporizadorToast);
    temporizadorToast = setTimeout(function () { t.classList.remove('visible'); }, 2200);
  }

  /** localStorage puede fallar (modo privado, cuota llena…): siempre con try/catch. */
  function leerLS(clave, porDefecto) {
    try {
      var v = localStorage.getItem(clave);
      return v === null ? porDefecto : JSON.parse(v);
    } catch (e) { return porDefecto; }
  }
  function guardarLS(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); return true; }
    catch (e) { return false; }
  }

  function descargar(nombre, contenido, tipo) {
    var blob = new Blob([contenido], { type: tipo });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function fechaLegible(iso) {
    try {
      return new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return iso; }
  }

  /* -------------------------------------------------------------------
     Dibujo de piezas: bits de colores, barra, bloques de explicación
     ------------------------------------------------------------------- */

  /** Zona de un bit (0..31): 'red', 'subred' o 'host'. */
  function zonaBit(pos, zonas) {
    if (pos < zonas.red) return 'red';
    if (pos < zonas.prefijo) return 'subred';
    return 'host';
  }

  /** Pinta una cadena de bits ("0101.1100…") coloreando cada bit según su zona. */
  function pintarBits(bin, inicio, zonas) {
    var html = '';
    var pos = inicio || 0;
    var actual = null;
    for (var i = 0; i < bin.length; i++) {
      var ch = bin[i];
      if (ch === '.') {
        if (actual) { html += '</span>'; actual = null; }
        html += '<span class="punto">.</span>';
        continue;
      }
      var z = zonaBit(pos, zonas);
      if (z !== actual) {
        if (actual) html += '</span>';
        html += '<span class="' + z + '">';
        actual = z;
      }
      html += ch;
      pos++;
    }
    if (actual) html += '</span>';
    return '<span class="bits">' + html + '</span>';
  }

  /** Bloque de operaciones en binario (IP / Máscara AND / Resultado). */
  function htmlBin(bloque) {
    var filas = bloque.filas.map(function (f, i) {
      var esResultado = f.fin && f.fin.indexOf('→') === 0 && i > 0 && bloque.filas[i - 1].op;
      return '<tr' + (esResultado ? ' class="resultado"' : '') + '>' +
        '<td class="et">' + escaparHtml(f.et) + '</td>' +
        '<td>' + (f.bin ? pintarBits(f.bin, f.inicio, bloque.zonas) : '') + '</td>' +
        '<td class="op">' + escaparHtml(f.op || '') + '</td>' +
        '<td class="fin">' + escaparHtml(f.fin || '') + '</td></tr>';
    }).join('');
    return '<div class="bin"><table class="bin-tabla">' + filas + '</table></div>';
  }

  /** Barra visual de 32 bits: red (azul) / subred (naranja) / host (verde). */
  function htmlBarra(r) {
    var zonas = { red: r.bitsRedVisual, prefijo: r.prefijo };
    var celdas = '';
    for (var i = 0; i < 32; i++) {
      var fin = (i === 7 || i === 15 || i === 23) ? ' fin-octeto' : '';
      celdas += '<span class="' + zonaBit(i, zonas) + fin + '" title="Bit ' + (i + 1) + '">' + (i + 1) + '</span>';
    }
    var leyenda = '<div class="leyenda">' +
      '<span class="red"><i></i>Red: ' + r.bitsRedVisual + ' bits</span>' +
      '<span class="subred"><i></i>Subred: ' + r.bitsSubred + ' bits</span>' +
      '<span class="host"><i></i>Host: ' + r.bitsHost + ' bits</span></div>';
    return '<div class="barra-bits"><div class="barra" aria-hidden="true">' + celdas + '</div>' + leyenda + '</div>';
  }

  function htmlTablaSimple(b) {
    var cab = '<tr>' + b.cab.map(function (c) { return '<th>' + escaparHtml(c) + '</th>'; }).join('') + '</tr>';
    var filas = b.filas.map(function (f, i) {
      return '<tr' + (i === b.resaltar ? ' class="marcada"' : '') + '>' +
        f.map(function (c) { return '<td>' + escaparHtml(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<div class="tabla-scroll"><table class="datos-tabla"><thead>' + cab + '</thead><tbody>' + filas + '</tbody></table></div>';
  }

  function htmlBloque(b, r) {
    switch (b.t) {
      case 'p': return '<p>' + mdEnLinea(b.s) + '</p>';
      case 'lista': return '<ul>' + b.items.map(function (it) { return '<li>' + mdEnLinea(it) + '</li>'; }).join('') + '</ul>';
      case 'truco': return '<div class="truco">💡 <strong>Truco:</strong> ' + mdEnLinea(b.s) + '</div>';
      case 'bin': return htmlBin(b);
      case 'tabla': return htmlTablaSimple(b);
      case 'barra': return htmlBarra(r);
      default: return '';
    }
  }

  function dato(titulo, valor, extra, clases) {
    return '<div class="dato ' + (clases || '') + '"><dt>' + titulo + '</dt><dd>' + valor +
      (extra ? '<small>' + extra + '</small>' : '') + '</dd></div>';
  }

  /* -------------------------------------------------------------------
     Pintar resultados
     ------------------------------------------------------------------- */

  function pintarResumen(r) {
    var zonas = { red: r.bitsRedVisual, prefijo: r.prefijo };
    var c = r.clase;
    var h = '<dl class="datos">';
    h += dato('Clase', c.letra + ' <span class="insignia ' + escaparHtml(r.tipo.tipo) + '">' + escaparHtml(r.tipo.tipo) + '</span>',
      'Primer octeto ' + r.octetos[0] + ' → empieza por ' + c.bitsIniciales);
    h += dato('Máscara', ip(r.mascara), 'CIDR /' + r.prefijo);
    h += dato('Máscara por defecto', c.mascaraDefecto, 'Clase ' + c.letra + ' (/' + c.bitsRed + ')');
    h += dato('Nº de subredes', S.formatearNumero(r.numSubredes), r.esSuperred ? 'Superred: 1 sola red' : '2' + S.superindice(r.bitsSubred));
    h += dato('Hosts por subred', S.formatearNumero(r.hostsPorSubred), '2' + S.superindice(r.bitsHost) + ' − 2');
    h += dato('Tipo de la IP', escaparHtml(r.tipoIP.texto), escaparHtml(r.tipo.detalle), 'destacado');
    h += dato('Máscara en binario', '<span class="mono">' + pintarBits(S.enteroABinario(r.mascara), 0, zonas) + '</span>', '', 'ancho');
    // "Bits" va el último: justo debajo viene la tarjeta de la tabla de subredes
    h += dato('Bits', '<span class="c-red">' + r.bitsRedVisual + ' red</span> · <span class="c-sub">' + r.bitsSubred +
      ' subred</span> · <span class="c-host">' + r.bitsHost + ' host</span>' + htmlBarra(r),
      // Como en la ficha de rangos IP: solo red y host → bits de red = prefijo
      'Parte de red (prefijo): <strong>' + r.prefijo + '</strong> · host: <strong>' + r.bitsHost + '</strong>' +
      (r.bitsSubred > 0 ? ' (' + r.bitsRedVisual + ' red + ' + r.bitsSubred + ' subred = ' + r.prefijo + ')' : ''), 'ancho');
    h += '</dl>';
    $('#resumen').innerHTML = h;
    $('#avisos').innerHTML = r.avisos.map(function (a) { return '<div class="aviso">⚠️ ' + escaparHtml(a) + '</div>'; }).join('');
  }

  function pintarSubredIP(r) {
    $('#t-subred').textContent = r.bitsSubred > 0 ? 'Subred a la que pertenece la IP' : 'Red a la que pertenece la IP';
    var h = '<dl class="datos">';
    if (r.bitsSubred > 0) h += dato('Nº de subred', '#' + S.formatearNumero(r.indiceSubred), 'de ' + S.formatearNumero(r.numSubredes) + ' (#0 a #' + S.formatearNumero(r.numSubredes - 1) + ')');
    h += dato(r.bitsSubred > 0 ? 'Dirección de subred' : 'Dirección de red', ip(r.subred), '', 'destacado');
    h += dato('Puerta de enlace', r.gateway !== null ? ip(r.gateway) : '—', 'Primera IP útil');
    h += dato('Primera IP útil', r.primera !== null ? ip(r.primera) : '—');
    h += dato('Última IP útil', r.ultima !== null ? ip(r.ultima) : '—');
    h += dato('Difusión (broadcast)', ip(r.broadcast), '', 'destacado');
    h += dato('Siguiente dirección de red', ip(r.siguienteRed),
      'Difusión + 1' + (r.siguienteFueraDeClase ? ' · ya es otra red de clase ' + r.clase.letra : ''));
    h += dato('Nº equipos disponibles', S.formatearNumero(r.hostsPorSubred), '2' + S.superindice(r.bitsHost) + ' − 2');
    h += dato('La IP introducida es…', escaparHtml(r.tipoIP.texto), '', 'ancho destacado');
    h += '</dl>';
    $('#subred-ip').innerHTML = h;
  }

  /** Fila con las mismas columnas y en el mismo orden que la ficha de rangos IP. */
  function pintarFicha(r) {
    var fila = S.filaFicha(r);
    var h = '<div class="tabla-scroll"><table class="datos-tabla ficha"><tbody>' +
      fila.map(function (c) {
        return '<tr><th scope="row">' + escaparHtml(c[0]) + '</th><td>' + escaparHtml(c[1]) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('#ficha').innerHTML = h;
  }

  function pintarBinario(r) {
    var zonas = { red: r.bitsRedVisual, prefijo: r.prefijo };
    var nombre = r.bitsSubred > 0 ? 'Subred' : 'Red';
    function f(et, v, op, fin) { return { et: et, bin: S.enteroABinario(v), inicio: 0, op: op || '', fin: fin || '' }; }
    var h = '<p class="ayuda">Dirección de ' + nombre.toLowerCase() + ' = IP AND máscara</p>';
    h += htmlBin({ zonas: zonas, filas: [f('IP', r.ip), f('Máscara', r.mascara, 'AND'), f(nombre, r.subred, '', '→ ' + ip(r.subred))] });
    h += '<p class="ayuda">Difusión = ' + nombre.toLowerCase() + ' OR (NOT máscara): bits de host a 1</p>';
    h += htmlBin({ zonas: zonas, filas: [f(nombre, r.subred), f('NOT másc.', r.notMascara, 'OR'), f('Difusión', r.broadcast, '', '→ ' + ip(r.broadcast))] });
    h += '<div class="leyenda"><span class="red"><i></i>Red</span><span class="subred"><i></i>Subred</span><span class="host"><i></i>Host</span></div>';
    $('#binario').innerHTML = h;
  }

  function pintarExplicacion(r, pasos) {
    var h = pasos.map(function (paso, i) {
      return '<details class="paso"' + (i === 0 ? ' open' : '') + '><summary><span class="num">' + (i + 1) + '</span>' +
        escaparHtml(paso.titulo) + '</summary><div class="paso-cuerpo">' +
        paso.bloques.map(function (b) { return htmlBloque(b, r); }).join('') + '</div></details>';
    }).join('');
    $('#explicacion').innerHTML = h;
    $('#btn-desplegar').textContent = 'Abrir todos';
  }

  function pintarTabla(r) {
    var t =S.generarTablaSubredes(r);
    $('#t-tabla').textContent = r.bitsSubred > 0 ? 'Tabla de subredes (' + S.formatearNumero(t.total) + ')' : 'Tabla de la red';
    var h = '';
    if (t.recortada) {
      h += '<div class="aviso">Hay ' + S.formatearNumero(t.total) + ' subredes: se muestran las 64 primeras, las 8 últimas y la de tu IP.</div>';
    }
    h += '<div class="tabla-scroll' + (t.filas.length > 20 ? ' tabla-alta' : '') + '"><table class="datos-tabla"><thead><tr>' +
      '<th>#</th><th>Dirección ' + (r.bitsSubred > 0 ? 'subred' : 'red') + '</th><th>Puerta de enlace</th><th>Rango de hosts</th><th>Broadcast</th></tr></thead><tbody>';
    t.filas.forEach(function (f) {
      if (f.hueco) {
        h += '<tr class="hueco"><td colspan="5">… ' + S.formatearNumero(f.saltadas) + ' subredes más …</td></tr>';
        return;
      }
      h += '<tr' + (f.esLaDeLaIP ? ' class="marcada" id="fila-ip"' : '') + '>' +
        '<td>#' + S.formatearNumero(f.indice) + '</td>' +
        '<td>' + ip(f.subred) + '</td>' +
        '<td>' + (f.gateway !== null ? ip(f.gateway) : '—') + '</td>' +
        '<td>' + (f.primera !== null ? ip(f.primera) + ' – ' + ip(f.ultima) : '—') + '</td>' +
        '<td>' + ip(f.broadcast) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    if (t.filas.some(function (f) { return f.esLaDeLaIP; }) && r.bitsSubred > 0) {
      h += '<p class="ayuda">La fila resaltada es la subred de tu IP.</p>';
    }
    $('#tabla').innerHTML = h;
  }

  /* -------------------------------------------------------------------
     Calcular
     ------------------------------------------------------------------- */
  var ultimoResultado = null;

  function mostrarError(msg) {
    var e = $('#error');
    e.textContent = msg;
    e.hidden = false;
    $('#entrada').setAttribute('aria-invalid', 'true');
    // Ocultar el resultado anterior para que no se confunda con la IP no válida
    $('#resultados').hidden = true;
    $('#examen').hidden = true;
    ultimoResultado = null;
  }
  function limpiarError() {
    $('#error').hidden = true;
    $('#entrada').removeAttribute('aria-invalid');
  }

  /**
   * Calcula y pinta. opciones.desdeHistorial = true → no aplica el modo examen
   * (es para repasar) y no vuelve a guardar.
   */
  function calcular(texto, opciones) {
    opciones = opciones || {};
    var res = S.calcularDireccionamiento(texto);
    if (!res.ok) {
      mostrarError(res.error);
      return;
    }
    limpiarError();
    var r = res.r;
    var pasos = S.generarExplicacion(r);
    ultimoResultado = r;
    $('#entrada').value = r.entrada;

    pintarResumen(r);
    pintarFicha(r);
    pintarSubredIP(r);
    pintarBinario(r);
    pintarExplicacion(r, pasos);
    pintarTabla(r);

    var examen = $('#modo-examen').checked && !opciones.desdeHistorial;
    $('#examen').hidden = !examen;
    $('#resultados').hidden = examen;
    if (examen) $('#examen-ip').textContent = r.entrada;

    if (!opciones.desdeHistorial) guardarEnHistorial(r, pasos);
    marcarActualEnHistorial(r.entrada);
    mostrarVista('calcular');

    // En móvil, llevar la vista a los resultados
    var destino = examen ? $('#examen') : $('#resultados');
    if (window.innerWidth < 1024 && destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* -------------------------------------------------------------------
     Historial (localStorage)
     ------------------------------------------------------------------- */
  var CLAVE_HISTORIAL = 'subredes-asir:historial';
  var MAX_HISTORIAL = 100;

  function leerHistorial() {
    var h = leerLS(CLAVE_HISTORIAL, []);
    return Array.isArray(h) ? h : [];
  }

  function guardarEnHistorial(r, pasos) {
    var lista = leerHistorial().filter(function (e) { return e.entrada !== r.entrada; }); // sin duplicados
    lista.unshift({
      entrada: r.entrada,
      fecha: new Date().toISOString(),
      resumen: {
        clase: r.clase.letra,
        tipo: r.tipo.tipo,
        mascara: ip(r.mascara),
        subred: ip(r.subred),
        broadcast: ip(r.broadcast),
        gateway: r.gateway !== null ? ip(r.gateway) : null,
        numSubredes: r.numSubredes,
        hostsPorSubred: r.hostsPorSubred,
        tipoIP: r.tipoIP.texto
      },
      resultados: S.textoResumen(r),
      explicacion: S.explicacionAMarkdown(pasos)
    });
    if (lista.length > MAX_HISTORIAL) lista = lista.slice(0, MAX_HISTORIAL); // fuera los más antiguos
    if (!guardarLS(CLAVE_HISTORIAL, lista)) toast('No se ha podido guardar en el historial');
    pintarHistorial();
  }

  function pintarHistorial() {
    var filtro = ($('#buscar').value || '').trim().toLowerCase();
    var lista = leerHistorial();
    var visibles = lista.filter(function (e) { return !filtro || e.entrada.toLowerCase().indexOf(filtro) >= 0; });
    var ul = $('#lista-historial');
    ul.innerHTML = visibles.map(function (e) {
      var res = e.resumen || {};
      var detalle = 'Clase ' + res.clase + (res.subred ? ' · ' + res.subred : '') + ' · ' + fechaLegible(e.fecha);
      return '<li data-entrada="' + escaparHtml(e.entrada) + '">' +
        '<button class="item-historial" data-accion="abrir"><strong>' + escaparHtml(e.entrada) + '</strong>' +
        '<small>' + escaparHtml(detalle) + '</small></button>' +
        '<button class="btn-borrar-item" data-accion="borrar" aria-label="Borrar ' + escaparHtml(e.entrada) + '" title="Borrar">✕</button></li>';
    }).join('');
    $('#historial-vacio').hidden = lista.length > 0;
    if (lista.length > 0 && visibles.length === 0) {
      ul.innerHTML = '<li class="ayuda" style="border:0;padding:4px">Ningún cálculo coincide con «' + escaparHtml(filtro) + '».</li>';
    }
    ['#btn-exportar-md', '#btn-exportar-json', '#btn-borrar-todo'].forEach(function (s) { $(s).disabled = lista.length === 0; });
    if (ultimoResultado) marcarActualEnHistorial(ultimoResultado.entrada);
  }

  function marcarActualEnHistorial(entrada) {
    document.querySelectorAll('#lista-historial li').forEach(function (li) {
      li.classList.toggle('actual', li.getAttribute('data-entrada') === entrada);
    });
  }

  function borrarDelHistorial(entrada) {
    guardarLS(CLAVE_HISTORIAL, leerHistorial().filter(function (e) { return e.entrada !== entrada; }));
    pintarHistorial();
    toast('Cálculo borrado');
  }

  function borrarTodo() {
    if (!confirm('¿Borrar todo el historial? No se puede deshacer.')) return;
    try { localStorage.removeItem(CLAVE_HISTORIAL); } catch (e) { /* nada */ }
    pintarHistorial();
    toast('Historial borrado');
  }

  function exportarJSON() {
    var datos = { app: 'Calculadora de Subredes ASIR', exportado: new Date().toISOString(), calculos: leerHistorial() };
    descargar('historial-subredes.json', JSON.stringify(datos, null, 2), 'application/json');
  }

  function exportarMarkdown() {
    var partes = ['# Historial de subredes (ASIR · Tema 9)', '', 'Exportado el ' + fechaLegible(new Date().toISOString()), ''];
    leerHistorial().forEach(function (e) {
      partes.push('---', '', '## ' + e.entrada + ' · ' + fechaLegible(e.fecha), '');
      partes.push('**Resultados**', '');
      e.resultados.split('\n').slice(1).forEach(function (l) { partes.push('- ' + l); });
      partes.push('', '**¿Cómo se ha calculado?**', '', e.explicacion, '');
    });
    descargar('historial-subredes.md', partes.join('\n'), 'text/markdown');
  }

  /* -------------------------------------------------------------------
     Navegación móvil (Calcular / Historial)
     ------------------------------------------------------------------- */
  function mostrarVista(nombre) {
    document.body.classList.toggle('ver-historial', nombre === 'historial');
    document.querySelectorAll('.nav-movil button').forEach(function (b) {
      b.classList.toggle('activo', b.getAttribute('data-vista') === nombre);
    });
  }

  /* -------------------------------------------------------------------
     Eventos
     ------------------------------------------------------------------- */
  var EJEMPLOS = ['10.248.63.11/10', '192.168.12.144/27', '126.243.86.15/16', '189.34.12.230/24', '125.23.56.87/12',
    '131.107.0.0/19', '131.107.0.0/18', '210.10.49.63/26', '152.34.130.45/17', '10.0.0.0/12', '192.168.0.0/22'];

  function iniciar() {
    $('#lista-ejemplos').innerHTML = EJEMPLOS.map(function (e) {
      return '<button type="button" class="chip" data-ejemplo="' + e + '">' + e + '</button>';
    }).join('');
    $('#lista-ejemplos').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-ejemplo]');
      if (b) calcular(b.getAttribute('data-ejemplo'));
    });

    // Calcular con el botón o con Enter (el formulario se envía al pulsar Enter)
    $('#formulario').addEventListener('submit', function (ev) {
      ev.preventDefault();
      calcular($('#entrada').value);
    });
    $('#entrada').addEventListener('input', limpiarError);

    // Modo examen (se recuerda entre visitas)
    var me = $('#modo-examen');
    me.checked = !!leerLS('subredes-asir:modo-examen', false);
    me.addEventListener('change', function () {
      guardarLS('subredes-asir:modo-examen', me.checked);
      if (ultimoResultado && !me.checked) { $('#examen').hidden = true; $('#resultados').hidden = false; }
    });
    $('#btn-ver-solucion').addEventListener('click', function () {
      $('#examen').hidden = true;
      $('#resultados').hidden = false;
      $('#resultados').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Copiar resultados
    $('#btn-copiar').addEventListener('click', function () {
      if (!ultimoResultado) return;
      var texto = S.textoResumen(ultimoResultado);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(function () { toast('Resultados copiados'); }, function () { copiarAntiguo(texto); });
      } else copiarAntiguo(texto);
    });

    // Copiar la fila de la ficha separada por tabuladores: al pegarla en una
    // fila de una tabla de Word o Excel, cada valor cae en su columna.
    $('#btn-copiar-ficha').addEventListener('click', function () {
      if (!ultimoResultado) return;
      var texto = S.filaFicha(ultimoResultado).map(function (c) { return c[1]; }).join('\t');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(function () { toast('Fila copiada'); }, function () { copiarAntiguo(texto); });
      } else copiarAntiguo(texto);
    });

    // Abrir / cerrar todos los pasos
    $('#btn-desplegar').addEventListener('click', function () {
      var pasos = document.querySelectorAll('#explicacion details');
      var abrir = Array.prototype.some.call(pasos, function (d) { return !d.open; });
      pasos.forEach(function (d) { d.open = abrir; });
      this.textContent = abrir ? 'Cerrar todos' : 'Abrir todos';
    });

    // Historial
    $('#buscar').addEventListener('input', pintarHistorial);
    $('#lista-historial').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-accion]');
      if (!b) return;
      var entrada = b.closest('li').getAttribute('data-entrada');
      if (b.getAttribute('data-accion') === 'borrar') borrarDelHistorial(entrada);
      else {
        calcular(entrada, { desdeHistorial: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    $('#btn-borrar-todo').addEventListener('click', borrarTodo);
    $('#btn-exportar-json').addEventListener('click', exportarJSON);
    $('#btn-exportar-md').addEventListener('click', exportarMarkdown);

    // Navegación móvil
    document.querySelectorAll('.nav-movil button').forEach(function (b) {
      b.addEventListener('click', function () {
        mostrarVista(b.getAttribute('data-vista'));
        window.scrollTo({ top: 0 });
      });
    });

    pintarHistorial();
    iniciarTema();
    iniciarPWA();
  }

  function copiarAntiguo(texto) {
    var ta = document.createElement('textarea');
    ta.value = texto;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Resultados copiados'); } catch (e) { toast('No se ha podido copiar'); }
    ta.remove();
  }

  /* -------------------------------------------------------------------
     Tema claro / oscuro (OLED)
     -------------------------------------------------------------------
     Preferencia guardada: 'auto' (sigue al sistema), 'claro' u 'oscuro'.
     El botón de la cabecera va rotando entre las tres.
  */
  var CLAVE_TEMA = 'subredes-asir:tema';
  var TEMAS = {
    auto:   { icono: '🌓', nombre: 'automático (según el sistema)', siguiente: 'claro' },
    claro:  { icono: '☀️', nombre: 'claro', siguiente: 'oscuro' },
    oscuro: { icono: '🌙', nombre: 'oscuro (OLED)', siguiente: 'auto' }
  };
  var consultaOscuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function leerTema() {
    var t = leerLS(CLAVE_TEMA, 'auto');
    return TEMAS[t] ? t : 'auto';
  }

  function aplicarTema() {
    var pref = leerTema();
    var oscuro = pref === 'oscuro' || (pref === 'auto' && consultaOscuro && consultaOscuro.matches);
    document.documentElement.setAttribute('data-tema', oscuro ? 'oscuro' : 'claro');
    $('#meta-color').setAttribute('content', oscuro ? '#000000' : '#1e40af');
    var b = $('#btn-tema');
    b.textContent = TEMAS[pref].icono;
    b.title = 'Tema: ' + TEMAS[pref].nombre + '. Pulsa para cambiar.';
    b.setAttribute('aria-label', b.title);
  }

  function iniciarTema() {
    aplicarTema();
    $('#btn-tema').addEventListener('click', function () {
      var nuevo = TEMAS[leerTema()].siguiente;
      guardarLS(CLAVE_TEMA, nuevo);
      aplicarTema();
      toast('Tema ' + TEMAS[nuevo].nombre);
    });
    // Si está en automático y el sistema cambia de claro a oscuro (o al revés)
    if (consultaOscuro) {
      var alCambiar = function () { if (leerTema() === 'auto') aplicarTema(); };
      if (consultaOscuro.addEventListener) consultaOscuro.addEventListener('change', alCambiar);
      else if (consultaOscuro.addListener) consultaOscuro.addListener(alCambiar);
    }
  }

  /* -------------------------------------------------------------------
     PWA: botón "Instalar app" y aviso de nueva versión
     ------------------------------------------------------------------- */
  function iniciarPWA() {
    // Botón Instalar: solo aparece cuando el navegador lanza beforeinstallprompt
    var eventoInstalar = null;
    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      eventoInstalar = ev;
      $('#btn-instalar').hidden = false;
    });
    $('#btn-instalar').addEventListener('click', function () {
      if (!eventoInstalar) return;
      eventoInstalar.prompt();
      eventoInstalar.userChoice.finally(function () {
        eventoInstalar = null;
        $('#btn-instalar').hidden = true;
      });
    });
    window.addEventListener('appinstalled', function () {
      $('#btn-instalar').hidden = true;
      toast('App instalada');
    });

    // Service worker: solo funciona con HTTPS o localhost
    if (!('serviceWorker' in navigator)) return;
    var quiereRecargar = false;
    var trabajadorEnEspera = null;

    function avisarNuevaVersion(sw) {
      trabajadorEnEspera = sw;
      $('#aviso-actualizacion').hidden = false;
    }
    $('#btn-recargar').addEventListener('click', function () {
      quiereRecargar = true;
      if (trabajadorEnEspera) trabajadorEnEspera.postMessage({ tipo: 'SALTAR_ESPERA' });
      else location.reload();
    });
    // Cuando el nuevo service worker toma el control, recargamos (solo si lo pidió el usuario)
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (quiereRecargar) location.reload();
    });

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        if (reg.waiting && navigator.serviceWorker.controller) avisarNuevaVersion(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var nuevo = reg.installing;
          if (!nuevo) return;
          nuevo.addEventListener('statechange', function () {
            if (nuevo.state === 'installed' && navigator.serviceWorker.controller) avisarNuevaVersion(nuevo);
          });
        });
        // Al volver a la app, comprobar si hay versión nueva
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') reg.update().catch(function () {});
        });
      }).catch(function (err) {
        console.warn('No se pudo registrar el service worker:', err);
      });
    });
  }

  iniciar();
})();
