// app.js — Interfaz de la calculadora en modo programador.
import { evaluate, format, factorize, ops, isInt, CalcError, SUB, SUP, toSub } from './engine.js';

const $ = (sel) => document.querySelector(sel);
const entry = $('#entry');
const historyEl = $('#history');
const statusEl = $('#status');
const bitsEl = $('#bits');
const baseSel = $('#base');
const undoBtn = $('#undo');
const popover = $('#popover');
const dialog = $('#dialog');

const STORE_KEY = 'calculadora-v1';
const WORD_SIZES = [8, 16, 32, 64];
const SHIFT_PLACES = [1, 2, 3, 4, 5, 6, 7, 8, 16, 32];
const BASE_DIGITS = '0123456789ABCDEF';

/* ---------- Estado ---------- */
const state = {
  base: 2,
  wordSize: 64,
  vars: {},          // nombre → valor
  history: [],       // { expr, res }
  mode: null,        // 'sub' | 'sup' | null
  justEvaluated: false,
  undo: [],
  ans: null,
};

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    if ([2, 8, 10, 16].includes(s.base)) state.base = s.base;
    if (WORD_SIZES.includes(s.wordSize)) state.wordSize = s.wordSize;
    if (Array.isArray(s.history)) state.history = s.history.slice(-50);
    for (const [k, v] of Object.entries(s.vars || {})) state.vars[k] = deserialize(v);
    if (s.ans) state.ans = deserialize(s.ans);
  } catch { /* almacenamiento corrupto: se ignora */ }
}
function save() {
  const vars = Object.fromEntries(Object.entries(state.vars).map(([k, v]) => [k, serialize(v)]));
  localStorage.setItem(STORE_KEY, JSON.stringify({
    base: state.base, wordSize: state.wordSize, history: state.history.slice(-50),
    vars, ans: state.ans && serialize(state.ans),
  }));
}
const serialize = (v) => (isInt(v) ? { i: v.i.toString() } : { f: v.f });
const deserialize = (o) => (o.i !== undefined ? { i: BigInt(o.i) } : { f: o.f });

/* ---------- Subredes (lógica de calculo.js, expuesta como window.Subredes) ---------- */
const Sub = window.Subredes;
const IP_RE = /^\s*(\d{1,3}(?:[.,]\d{1,3}){3})\s*\/\s*(\d{1,2})\s*$/;
const IP_BEFORE_SLASH = /(?:^|[^\d.,])\d{1,3}(?:[.,]\d{1,3}){3}\s*$/;
let lastSubnet = null; // último resultado { ok, r } calculado con «=»

/** Si el texto es «IP/prefijo», devuelve el cálculo de subred; si no, null. */
function subnetOf(text) {
  const m = text.match(IP_RE);
  if (!m) return null;
  return Sub.calcularDireccionamiento(m[1].replace(/,/g, '.') + '/' + m[2]);
}

/** Resumen corto: lo más importante es saber qué tipo de dirección es. */
function subnetSummary(r) {
  const tipo = r.tipo.tipo.charAt(0).toUpperCase() + r.tipo.tipo.slice(1);
  return `${r.tipoIP.texto} · Clase ${r.clase.letra} · ${tipo}`;
}

function subnetLines(r) {
  const ip = Sub.enteroAIp, n = Sub.formatearNumero;
  const L = [
    ['Máscara', `${ip(r.mascara)} (/${r.prefijo})`],
    [r.bitsSubred > 0 ? `Subred #${r.indiceSubred}` : 'Red', ip(r.subred)],
  ];
  if (r.gateway !== null) {
    L.push(['Puerta de enlace', ip(r.gateway)]);
    L.push(['Rango útil', `${ip(r.primera)} – ${ip(r.ultima)}`]);
  }
  L.push(['Difusión', ip(r.broadcast)]);
  L.push(['Bits red · subred · host', `${r.bitsRedVisual} · ${r.bitsSubred} · ${r.bitsHost}`]);
  L.push(['Subredes · hosts', `${n(r.numSubredes)} · ${n(r.hostsPorSubred)}`]);
  L.push(['Siguiente red', ip(r.siguienteRed)]);
  return L;
}

const ctx = () => ({
  base: state.base,
  wordSize: state.wordSize,
  vars: { ...state.vars, ...(state.ans ? { ans: state.ans } : {}) },
});

/* ---------- Deshacer ---------- */
function pushUndo() {
  const snap = { text: entry.value, caret: entry.selectionStart ?? entry.value.length, base: state.base };
  const last = state.undo[state.undo.length - 1];
  if (last && last.text === snap.text && last.base === snap.base) return;
  state.undo.push(snap);
  if (state.undo.length > 100) state.undo.shift();
  undoBtn.disabled = false;
}
function undo() {
  const snap = state.undo.pop();
  undoBtn.disabled = state.undo.length === 0;
  if (!snap) return;
  if (snap.base !== state.base) setBase(snap.base, false);
  setEntry(snap.text, snap.caret);
}

/* ---------- Entrada ---------- */
function setEntry(text, caret = text.length) {
  entry.value = text;
  entry.setSelectionRange(caret, caret);
  refresh();
}

function insert(text) {
  pushUndo();
  // Tras «=», un número o función empieza una expresión nueva; un operador continúa.
  if (state.justEvaluated && (subnetOf(entry.value) || !/^\s*([+−×÷^!,]|mod|⁻|[∧∨⊻]|[⁰-⁹])/.test(text))) {
    entry.value = '';
  }
  state.justEvaluated = false;
  const s = entry.selectionStart ?? entry.value.length;
  const e = entry.selectionEnd ?? s;
  const v = entry.value;
  // Evita espacios duplicados al encadenar operadores con espacios.
  let t = text;
  if (t.startsWith(' ') && (s === 0 || v[s - 1] === ' ')) t = t.trimStart();
  entry.value = v.slice(0, s) + t + v.slice(e);
  const c = s + t.length;
  entry.setSelectionRange(c, c);
  refresh();
}

function backspace() {
  pushUndo();
  state.justEvaluated = false;
  const s = entry.selectionStart, e = entry.selectionEnd, v = entry.value;
  if (s !== e) { entry.value = v.slice(0, s) + v.slice(e); entry.setSelectionRange(s, s); }
  else if (s > 0) {
    // Borra palabras clave completas («mod », «ones(», «log₂(»…) de una vez.
    const before = v.slice(0, s);
    const m = before.match(/(\s*(mod|ones\(|twos\(|int\(|frac\(|log₂\(|log\(|[∧∨⊻])\s*|⁻¹)$/);
    const n = m ? m[0].length : [...before].slice(-1)[0].length;
    entry.value = v.slice(0, s - n) + v.slice(s);
    entry.setSelectionRange(s - n, s - n);
  }
  refresh();
}

function clearAll() {
  if (!entry.value) return;
  pushUndo();
  state.justEvaluated = false;
  setEntry('');
}

function digit(d) {
  if (state.mode === 'sub') {
    if (!/[0-9]/.test(d)) return;
    return insert(SUB[+d]);
  }
  if (state.mode === 'sup') {
    if (!/[0-9]/.test(d)) return;
    return insert(SUP[+d]);
  }
  insert(d);
}

/* ---------- Evaluación ---------- */
let liveValue = { i: 0n };

function tryEval(text) {
  if (!text.trim()) return { i: 0n };
  try { return evaluate(text, ctx()); } catch { return null; }
}

function showError(msg) {
  statusEl.textContent = msg;
  statusEl.classList.add('error');
}

function calculate() {
  const expr = entry.value.trim();
  if (!expr) return;
  const sn = subnetOf(expr);
  if (sn) {
    if (!sn.ok) { showError(sn.error); return; }
    const r = sn.r;
    pushUndo();
    lastSubnet = sn;
    state.history.push({ expr: r.entrada, res: r.tipoIP.texto, ip: true, sum: subnetSummary(r), lines: subnetLines(r), avisos: r.avisos });
    if (state.history.length > 50) state.history.shift();
    state.justEvaluated = true;
    setMode(null);
    setEntry(r.entrada);
    renderHistory();
    save();
    return;
  }
  if (/^\s*\d{1,3}([.,]\d{1,3}){3}\s*$/.test(expr)) { showError('Falta el prefijo: añade «/» y el número de bits, por ejemplo ' + expr + '/24'); return; }
  try {
    const v = evaluate(expr, ctx());
    const res = format(v, state.base);
    pushUndo();
    state.ans = v;
    if (res !== expr) {
      state.history.push({ expr, res, base: state.base });
      if (state.history.length > 50) state.history.shift();
    }
    state.justEvaluated = true;
    setMode(null);
    setEntry(res);
    renderHistory();
    save();
  } catch (err) {
    if (err instanceof CalcError) showError(err.message);
    else { console.error(err); showError('Error'); }
  }
}

/** Aplica una operación inmediata sobre el valor actual (desplazamientos, fact). */
function applyToCurrent(fn) {
  const expr = entry.value.trim() || '0';
  try {
    const v = evaluate(expr, ctx());
    const out = fn(v);
    pushUndo();
    if (typeof out === 'string') setEntry(out);
    else { state.ans = out; setEntry(format(out, state.base)); }
    state.justEvaluated = true;
    save();
  } catch (err) {
    showError(err instanceof CalcError ? err.message : 'Error');
  }
}

/* ---------- Pintado ---------- */
function refresh() {
  normalizeIpCommas();
  statusEl.classList.remove('error');
  const sn = subnetOf(entry.value);
  if (sn) {
    if (sn.ok) {
      statusEl.textContent = subnetSummary(sn.r);
      statusEl.title = statusEl.textContent;
      renderBits(sn.r);
    } else {
      statusEl.textContent = '';
      renderBits();
    }
    return;
  }
  const v = tryEval(entry.value);
  if (v) liveValue = v;
  renderStatus(v);
  renderBits();
}

/** «192,168,1» → «192.168.1»: un número no puede tener dos comas, así que es una IP. */
function normalizeIpCommas() {
  const v = entry.value;
  if (!/(^|[^\d.,])\d{1,3}([.,]\d{0,3}){2,}/.test(v) || !v.includes(',')) return;
  const nv = v.replace(/(^|[^\d.,])(\d{1,3}(?:[.,]\d{0,3}){2,})/g, (m, a, b) => a + b.replace(/,/g, '.'));
  if (nv !== v) {
    const c = entry.selectionStart;
    entry.value = nv;
    entry.setSelectionRange(c, c);
  }
}

function renderStatus(v) {
  if (!v) { statusEl.textContent = ''; return; }
  const others = [2, 8, 10, 16].filter((b) => b !== state.base);
  statusEl.innerHTML = others
    .map((b) => `${escapeHtml(format(v, b))}<sub>${b}</sub>`)
    .join(' = ');
  statusEl.title = statusEl.textContent;
}

function bitsOf(v) {
  let n = isInt(v) ? v.i : BigInt(Math.trunc(v.f));
  return BigInt.asUintN(state.wordSize, n);
}

function renderBits(ipr) {
  // Con una IP/prefijo se muestran sus 32 bits; los de host en gris.
  const w = ipr ? 32 : state.wordSize;
  const n = ipr ? BigInt(ipr.ip) : bitsOf(liveValue);
  const hostFrom = ipr ? 32 - ipr.prefijo : -1;
  const rows = [];
  const perRow = Math.min(16, w);
  for (let hi = w - 1; hi >= 0; hi -= perRow) {
    const lo = hi - perRow + 1;
    let groups = '';
    for (let g = hi; g >= lo; g -= 4) {
      let bits = '';
      for (let b = g; b > g - 4; b--) {
        const on = (n >> BigInt(b)) & 1n;
        const cls = 'bit' + (on ? ' on' : '') + (b < hostFrom ? ' host' : '');
        bits += `<button class="${cls}" data-bit="${b}" tabindex="-1" aria-label="Bit ${b}: ${on}"${ipr ? ' disabled' : ''}>${on}</button>`;
      }
      groups += `<span class="bit-group">${bits}</span>`;
    }
    rows.push(`<div class="bit-row"><span class="bit-label">${hi}</span>${groups}<span class="bit-label">${lo}</span></div>`);
  }
  bitsEl.innerHTML = rows.join('');
}

function renderHistory() {
  historyEl.innerHTML = state.history
    .map((h, k) => h.ip
      ? `<li data-k="${k}" class="ip" title="Pulsa para volver a esta IP"><div class="ip-head"><span class="expr">${escapeHtml(h.expr)}</span><span class="res">${escapeHtml(h.sum)}</span></div>`
        + `<dl class="ip-lines">${h.lines.map(([a, b]) => `<dt>${escapeHtml(a)}</dt><dd>${escapeHtml(b)}</dd>`).join('')}</dl>`
        + (h.avisos || []).map((a) => `<div class="ip-aviso">${escapeHtml(a)}</div>`).join('') + '</li>'
      : `<li data-k="${k}" title="Pulsa para insertar el resultado"><span class="expr">${escapeHtml(h.expr)}</span><span class="res">= ${escapeHtml(h.res)}</span></li>`)
    .join('');
  historyEl.scrollTop = historyEl.scrollHeight;
  // Si el último cálculo es de subred, se deja visible su primera línea (la IP y el tipo).
  const last = historyEl.lastElementChild;
  if (last && last.classList.contains('ip') && last.offsetHeight > historyEl.clientHeight) {
    historyEl.scrollTop += last.getBoundingClientRect().top - historyEl.getBoundingClientRect().top - 4;
  }
}

function renderDigits() {
  // Como en la aplicación original, todas las teclas de dígitos quedan activas en cualquier base;
  // un dígito no válido se señala al calcular («Dígito «9» no válido en base 2»).
}

function setMode(mode) {
  state.mode = state.mode === mode ? null : mode;
  document.querySelectorAll('[data-act="sub"],[data-act="sup"]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.act === state.mode));
  });
  renderDigits();
}

function setBase(base, convert = true) {
  if (convert) {
    const v = tryEval(entry.value);
    pushUndo();
    state.base = base;
    if (v && entry.value.trim()) setEntry(format(v, base));
  } else state.base = base;
  baseSel.value = String(base);
  renderDigits();
  refresh();
  save();
}

function setWordSize(w) {
  state.wordSize = w;
  $('#word-label').textContent = `${w}-bit`;
  refresh();
  save();
}

function toggleBit(b) {
  const n = bitsOf(liveValue) ^ (1n << BigInt(b));
  pushUndo();
  state.justEvaluated = false;
  setEntry(format({ i: n }, state.base));
}

/* ---------- Popovers ---------- */
let popoverAnchor = null;

function openPopover(anchor, html, onClick) {
  if (popoverAnchor === anchor && !popover.hidden) return closePopover();
  popover.innerHTML = html;
  popover.hidden = false;
  popoverAnchor = anchor;
  anchor.classList.add('active');
  const r = anchor.getBoundingClientRect();
  const pr = popover.getBoundingClientRect();
  let left = Math.min(Math.max(8, r.left + r.width / 2 - pr.width / 2), innerWidth - pr.width - 8);
  let top = r.bottom + 6;
  if (top + pr.height > innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.onclick = onClick;
  const first = popover.querySelector('input, .item:not(:disabled)');
  first?.focus();
}
function closePopover() {
  popover.hidden = true;
  popoverAnchor?.classList.remove('active');
  popoverAnchor = null;
  entry.focus({ preventScroll: true });
}

const MENUS = {
  shl(anchor) { shiftMenu(anchor, 'shl', 'izquierda'); },
  shr(anchor) { shiftMenu(anchor, 'shr', 'derecha'); },

  word(anchor) {
    openPopover(anchor,
      WORD_SIZES.map((w) => `<button class="item${w === state.wordSize ? ' checked' : ''}" data-w="${w}">${w} bits</button>`).join(''),
      (e) => { const b = e.target.closest('[data-w]'); if (b) { setWordSize(+b.dataset.w); closePopover(); } });
  },

  vars(anchor) {
    const list = Object.entries(state.vars);
    const rows = [
      state.ans ? `<button class="item" data-var="ans">ans <span class="val">${escapeHtml(format(state.ans, state.base))}</span></button>` : '',
      `<button class="item" data-var="rand">rand <span class="val">aleatorio</span></button>`,
      ...list.map(([k, v]) => `<button class="item" data-var="${escapeHtml(k)}">${escapeHtml(k)} <span class="val">${escapeHtml(format(v, state.base))}</span></button>`),
    ].join('');
    openPopover(anchor, `${rows}<hr>
      <div class="form"><input id="var-name" placeholder="Nombre (p. ej. x)" maxlength="12" autocomplete="off" spellcheck="false">
      <button class="key" data-save="1">Guardar</button></div>
      <div class="hint">Guarda el valor actual en una variable.</div>`,
    (e) => {
      const it = e.target.closest('[data-var]');
      if (it) { closePopover(); insert(it.dataset.var); return; }
      if (e.target.closest('[data-save]')) saveVar();
    });
    $('#var-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveVar(); e.stopPropagation(); });
  },

  char(anchor) {
    openPopover(anchor, `<div class="form"><input id="char-in" placeholder="Carácter" maxlength="2" autocomplete="off">
      <button class="key" data-ins-char="1">Insertar</button></div>
      <div class="hint">Inserta el código del carácter en la base actual.</div>`,
    (e) => { if (e.target.closest('[data-ins-char]')) insertChar(); });
    $('#char-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') insertChar(); e.stopPropagation(); });
  },
};

function shiftMenu(anchor, op, dir) {
  openPopover(anchor,
    SHIFT_PLACES.map((n) => `<button class="item" data-n="${n}">Desplazar ${n} ${n === 1 ? 'lugar' : 'lugares'} a la ${dir}</button>`).join(''),
    (e) => {
      const b = e.target.closest('[data-n]');
      if (!b) return;
      closePopover();
      applyToCurrent((v) => ops[op](v, +b.dataset.n, state.wordSize));
    });
}

function saveVar() {
  const name = $('#var-name').value.trim();
  if (!/^[a-z_][a-z_0-9]*$/.test(name) || ['ans', 'rand', 'mod', 'and', 'or', 'xor', 'not', 'ones', 'twos', 'int', 'frac', 'abs', 'sqrt', 'log', 'ln', 'pi'].includes(name)) {
    showError('Nombre de variable no válido (usa minúsculas)');
    return;
  }
  const v = tryEval(entry.value);
  if (!v) { showError('La expresión actual no es válida'); return; }
  state.vars[name] = v;
  save();
  closePopover();
  statusEl.textContent = `${name} = ${format(v, state.base)}`;
}

function insertChar() {
  const ch = $('#char-in').value;
  if (!ch) return;
  const code = ch.codePointAt(0);
  closePopover();
  insert(format({ i: BigInt(code) }, state.base));
}

/* ---------- Menús de cabecera y diálogos ---------- */
function openDialog(html, wide = false) {
  $('#dialog-body').innerHTML = html;
  dialog.classList.toggle('wide', wide);
  dialog.showModal();
  dialog.querySelector('.fila-ip')?.scrollIntoView({ block: 'center' });
}

/** La IP de la pantalla si es válida; si no, la última calculada. */
function currentSubnet() {
  const sn = subnetOf(entry.value);
  if (sn && sn.ok) return sn;
  return lastSubnet;
}

function subnetTableHtml(r) {
  const ip = Sub.enteroAIp, n = Sub.formatearNumero;
  const t = Sub.generarTablaSubredes(r);
  const util = r.bitsHost >= 2;
  const rows = t.filas.map((f) => f.hueco
    ? `<tr class="hueco"><td colspan="5">… ${n(f.saltadas)} subredes más …</td></tr>`
    : `<tr${f.esLaDeLaIP ? ' class="fila-ip"' : ''}><td>${r.bitsSubred > 0 || r.esSuperred ? '#' + f.indice : '—'}</td><td>${ip(f.subred)}</td><td>${util ? ip(f.gateway) : '—'}</td><td>${util ? ip(f.primera) + ' – ' + ip(f.ultima) : '—'}</td><td>${ip(f.broadcast)}</td></tr>`).join('');
  return `<h2>Tabla de subredes · ${escapeHtml(r.entrada)}</h2>
    <p class="dlg-sub"><strong>${escapeHtml(subnetSummary(r))}</strong><br>${n(r.numSubredes)} subredes de ${n(r.hostsPorSubred)} hosts · salto ${r.salto ? r.salto.salto + ' en el ' + (r.salto.octeto + 1) + 'º octeto' : '—'}${t.recortada ? ' · se muestran las primeras, la tuya y las últimas' : ''}</p>
    <div class="tabla-wrap"><table class="tabla-subredes"><thead><tr><th>Nº</th><th>Subred</th><th>Puerta de enlace</th><th>Rango útil</th><th>Difusión</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Operaciones en binario (máscara, AND, NOT, OR…) sacadas de la explicación de calculo.js. */
function binaryProcessHtml(r) {
  const pasos = Sub.generarExplicacion(r);
  const pinta = (bin, inicio, z) => {
    let k = inicio, out = '';
    for (const ch of bin) {
      if (ch !== '0' && ch !== '1') { out += ch; continue; }
      const zona = k < z.red ? 'z-red' : k < z.prefijo ? 'z-sub' : 'z-host';
      out += `<span class="${zona}">${ch}</span>`;
      k++;
    }
    return out;
  };
  let html = `<h2>Proceso en binario · ${escapeHtml(r.entrada)}</h2>
    <p class="dlg-sub"><strong>${escapeHtml(subnetSummary(r))}</strong><br>
    <span class="z-red">■ red (${r.bitsRedVisual})</span> <span class="z-sub">■ subred (${r.bitsSubred})</span> <span class="z-host">■ host (${r.bitsHost})</span></p>`;
  // Primero la IP y la máscara completas, con NOT máscara.
  const f32 = (et, v, op = '', fin = '') => ({ et, bin: Sub.enteroABinario(v), inicio: 0, op, fin });
  const z = { red: r.bitsRedVisual, prefijo: r.prefijo };
  const bloques = [{ titulo: 'IP, máscara y NOT máscara', bin: [{ zonas: z, filas: [
    f32('IP', r.ip, '', '→ ' + Sub.enteroAIp(r.ip)),
    f32('Máscara', r.mascara, '', '→ ' + Sub.enteroAIp(r.mascara)),
    f32('NOT másc.', r.notMascara, '', '→ ' + Sub.enteroAIp(r.notMascara)),
  ] }] }];
  for (const p of pasos) {
    const bins = p.bloques.filter((b) => b.t === 'bin');
    if (bins.length && !/máscara/i.test(p.titulo)) bloques.push({ titulo: p.titulo, bin: bins });
  }
  for (const b of bloques) {
    html += `<h3>${escapeHtml(b.titulo)}</h3>`;
    for (const blk of b.bin) {
      const ancho = Math.max(...blk.filas.map((f) => f.et.length));
      html += '<pre class="bin">' + blk.filas.map((f) =>
        `${escapeHtml(f.et.padEnd(ancho))}  ${pinta(f.bin, f.inicio, blk.zonas)}  ${escapeHtml(f.op.padEnd(3))} ${escapeHtml(f.fin)}`.replace(/\s+$/, '')).join('\n') + '</pre>';
    }
  }
  return html;
}

const SHORTCUTS = `<h2>Atajos de teclado</h2><table>
<tr><td><kbd>Intro</kbd> o <kbd>=</kbd></td><td>Calcular</td></tr>
<tr><td><kbd>Retroceso</kbd></td><td>Borrar</td></tr>
<tr><td><kbd>Esc</kbd></td><td>Limpiar todo</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>Deshacer</td></tr>
<tr><td><kbd>*</kbd> <kbd>/</kbd> <kbd>-</kbd> <kbd>+</kbd></td><td>× ÷ − +</td></tr>
<tr><td><kbd>&amp;</kbd> <kbd>|</kbd> <kbd>~</kbd></td><td>AND, OR, NOT</td></tr>
<tr><td><kbd>%</kbd></td><td>mod</td></tr>
<tr><td><kbd>&lt;</kbd> <kbd>&gt;</kbd></td><td>Desplazar 1 lugar</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd> / <kbd>O</kbd> / <kbd>D</kbd> / <kbd>H</kbd></td><td>Binario / Octal / Decimal / Hex</td></tr>
<tr><td><kbd>a</kbd>–<kbd>f</kbd></td><td>Dígitos A–F en hexadecimal</td></tr>
<tr><td>IP<kbd>/</kbd>prefijo + <kbd>Intro</kbd></td><td>Calcular la subred (la tecla <kbd>,</kbd> sirve de punto y <kbd>÷</kbd> de barra)</td></tr>
</table>`;

const ABOUT = `<h2>Calculadora</h2>
<p>Calculadora en modo programador con cálculo de subredes IPv4 (ASIR · PAR · Tema 9). Escribe una IP con su prefijo, por ejemplo <code>192.168.12.144/27</code>, y pulsa <strong>=</strong>: verás qué tipo de dirección es, su subred, puerta de enlace, rango y difusión. La tabla de subredes y el proceso en binario están en el menú ☰.</p>
<p>HTML, CSS y JavaScript puros. Funciona sin conexión como aplicación instalable (PWA).</p>
<p>Los cálculos enteros son exactos (BigInt); las operaciones bit a bit usan el tamaño de palabra elegido.</p>`;

function mainMenu(anchor) {
  const sn = currentSubnet();
  openPopover(anchor, `
    <button class="item" data-m="tabla"${sn ? '' : ' disabled'}>Tabla de subredes</button>
    <button class="item" data-m="binario"${sn ? '' : ' disabled'}>Proceso en binario</button>
    ${sn ? '' : '<div class="hint">Escribe una IP/prefijo (p. ej. 192.168.12.144/27) para activarlos.</div>'}
    <hr><button class="item" data-m="keys">Atajos de teclado</button>
    <button class="item" data-m="clear-history">Borrar historial</button>
    <button class="item" data-m="clear-vars">Borrar variables</button>
    <hr><button class="item" data-m="about">Acerca de</button>`,
  (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    closePopover();
    if (m === 'tabla') openDialog(subnetTableHtml(sn.r), true);
    if (m === 'binario') openDialog(binaryProcessHtml(sn.r), true);
    if (m === 'keys') openDialog(SHORTCUTS);
    if (m === 'about') openDialog(ABOUT);
    if (m === 'clear-history') { state.history = []; renderHistory(); save(); }
    if (m === 'clear-vars') { state.vars = {}; state.ans = null; save(); }
  });
}

function modeMenu(anchor) {
  openPopover(anchor, `
    <button class="item" disabled>Básico</button>
    <button class="item" disabled>Avanzado</button>
    <button class="item" disabled>Financiero</button>
    <button class="item checked">Programador</button>
    <button class="item" disabled>Conversión</button>
    <div class="hint">Solo el modo Programador está implementado.</div>`,
  (e) => { if (e.target.closest('.item.checked')) closePopover(); });
}

/* ---------- Eventos ---------- */
document.querySelector('.keypads').addEventListener('click', (e) => {
  const k = e.target.closest('button.key');
  if (!k || k.disabled) return;
  if (k.dataset.digit) digit(k.dataset.digit);
  else if (k.dataset.ins !== undefined) {
    let t = k.dataset.ins;
    if (t === '÷' && IP_BEFORE_SLASH.test(entry.value.slice(0, entry.selectionStart))) t = '/';
    if (state.mode === 'sup' && t === '−') t = '⁻';
    insert(t);
  } else if (k.dataset.menu) MENUS[k.dataset.menu](k);
  else switch (k.dataset.act) {
    case 'back': if (!longPressed) backspace(); break;
    case 'eval': calculate(); break;
    case 'sub': setMode('sub'); break;
    case 'sup': setMode('sup'); break;
    case 'factor': applyToCurrent((v) => factorize(v)); break;
  }
  if (!k.dataset.menu) entry.focus({ preventScroll: true });
});
// Evita que los botones roben el foco (mantiene el cursor de la entrada).
document.querySelector('.keypads').addEventListener('mousedown', (e) => {
  if (e.target.closest('button.key:not(.menu)')) e.preventDefault();
});

// Pulsación larga en «borrar» = limpiar todo.
let longTimer = null, longPressed = false;
const backBtn = document.querySelector('[data-act="back"]');
backBtn.addEventListener('pointerdown', () => {
  longPressed = false;
  longTimer = setTimeout(() => { longPressed = true; clearAll(); }, 550);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => backBtn.addEventListener(ev, () => clearTimeout(longTimer)));
backBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); });

bitsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-bit]');
  if (b) { toggleBit(+b.dataset.bit); entry.focus({ preventScroll: true }); }
});
bitsEl.addEventListener('mousedown', (e) => e.preventDefault());

historyEl.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-k]');
  if (!li) return;
  const h = state.history[+li.dataset.k];
  if (h.ip) { pushUndo(); state.justEvaluated = false; setEntry(h.expr); entry.focus(); return; }
  if (h.base && h.base !== state.base) {
    const v = tryEval(h.res.replace(/^/, '') + toSub(h.base));
    insert(v ? format(v, state.base) : h.res);
  } else insert(h.res);
  entry.focus();
});

baseSel.addEventListener('change', () => { setBase(+baseSel.value); entry.focus(); });
undoBtn.addEventListener('click', () => { undo(); entry.focus(); });
$('#menu-btn').addEventListener('click', (e) => mainMenu(e.currentTarget));
// Botones de ventana: cerrar funciona en la app instalada; maximizar alterna pantalla completa.
$('#win-close').addEventListener('click', () => window.close());
$('#win-max').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});
$('#win-min').addEventListener('click', () => entry.focus()); // la web no puede minimizar la ventana
$('#mode-btn').addEventListener('click', (e) => modeMenu(e.currentTarget));

document.addEventListener('pointerdown', (e) => {
  if (!popover.hidden && !popover.contains(e.target) && !popoverAnchor?.contains(e.target)) closePopover();
});
popover.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closePopover(); }
});

// Escritura directa en la entrada.
let beforeTyping = null;
entry.addEventListener('beforeinput', () => { beforeTyping = { text: entry.value, caret: entry.selectionStart }; });
entry.addEventListener('input', () => {
  if (beforeTyping && beforeTyping.text !== entry.value) {
    const last = state.undo[state.undo.length - 1];
    if (!last || last.text !== beforeTyping.text) {
      state.undo.push({ ...beforeTyping, base: state.base });
      undoBtn.disabled = false;
    }
  }
  state.justEvaluated = false;
  refresh();
});

const KEYMAP = { '*': '×', '/': '÷', '-': '−', '&': ' ∧ ', '|': '|', '~': '¬', '%': ' mod ', '^': '^', '!': '!' };

document.addEventListener('keydown', (e) => {
  if (dialog.open || (!popover.hidden && popover.contains(document.activeElement))) return;
  if (e.target === baseSel) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (ctrl) {
    const b = { b: 2, o: 8, d: 10, h: 16 }[e.key.toLowerCase()];
    if (b) { e.preventDefault(); setBase(b); }
    return;
  }
  if (e.altKey) return;
  if (document.activeElement !== entry && e.key.length === 1) entry.focus();

  if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); calculate(); return; }
  if (e.key === 'Escape') { e.preventDefault(); if (!popover.hidden) closePopover(); else clearAll(); return; }
  if (e.key === 'Backspace' && document.activeElement === entry) { e.preventDefault(); backspace(); return; }
  if (e.key === '<' || e.key === '>') {
    e.preventDefault();
    applyToCurrent((v) => ops[e.key === '<' ? 'shl' : 'shr'](v, 1, state.wordSize));
    return;
  }
  if (e.key === '/' && document.activeElement === entry && IP_BEFORE_SLASH.test(entry.value.slice(0, entry.selectionStart))) { e.preventDefault(); insert('/'); return; }
  if (e.key === '.' && document.activeElement === entry) { e.preventDefault(); insert('.'); return; }
  if (KEYMAP[e.key] && document.activeElement === entry) { e.preventDefault(); insert(KEYMAP[e.key]); return; }

  // Dígitos: en hexadecimal a–f se escriben en mayúscula (salvo dentro de una palabra).
  const k = e.key.length === 1 ? e.key : '';
  if (/^[0-9a-fA-F]$/.test(k) && document.activeElement === entry) {
    const prev = entry.value[entry.selectionStart - 1] || '';
    const inWord = /[a-z]/.test(prev) && /[a-z]/.test(k);
    if (inWord) return;
    if (/[a-f]/.test(k) && state.base !== 16) return; // letra normal (variables, funciones)
    const d = k.toUpperCase();
    e.preventDefault();
    digit(d);
    return;
  }
  if (k && state.justEvaluated && document.activeElement === entry && !/[\s+×÷−,.)]/.test(k)) {
    // Empezar de nuevo tras «=» al escribir letras u otros símbolos.
    e.preventDefault();
    insert(k);
  }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/* ---------- Inicio ---------- */
load();
baseSel.value = String(state.base);
$('#word-label').textContent = `${state.wordSize}-bit`;
renderDigits();
renderHistory();
refresh();
entry.focus();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
