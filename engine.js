// engine.js — Analizador, evaluador y formateador de expresiones.
// Los valores son { i: BigInt } (entero exacto) o { f: number } (real).

export const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export const SUB = '₀₁₂₃₄₅₆₇₈₉';
const DIGITS = '0123456789ABCDEF';

export class CalcError extends Error {}

const I = (b) => ({ i: b });
function F(x) {
  if (Number.isNaN(x)) throw new CalcError('Resultado no definido');
  if (!Number.isFinite(x)) throw new CalcError('Desbordamiento');
  const r = Math.round(x);
  if (Math.abs(r) <= Number.MAX_SAFE_INTEGER && Math.abs(x - r) <= 1e-12 * Math.max(1, Math.abs(x))) {
    return I(BigInt(r));
  }
  return { f: x };
}
export const isInt = (v) => v.i !== undefined;
export const toNumber = (v) => (isInt(v) ? Number(v.i) : v.f);
function big(v, what) {
  if (isInt(v)) return v.i;
  throw new CalcError(`${what} requiere un número entero`);
}

export const toSub = (n) => String(n).split('').map((d) => SUB[+d]).join('');
export const toSup = (n) => String(n).split('').map((d) => (d === '-' ? '⁻' : SUP[+d])).join('');

/* ---------- Tokenizador ---------- */

const SYMBOLS = {
  '+': '+', '-': '-', '−': '-', '*': '*', '×': '*', '·': '*', '/': '/', '÷': '/',
  '^': '^', '(': '(', ')': ')', '!': '!', '|': '|', '√': 'sqrt', 'π': 'pi',
  '∧': 'and', '∨': 'or', '⊻': 'xor', '¬': 'not',
};
const KEYWORDS = new Set(['mod', 'and', 'or', 'xor', 'not']);
const FUNCS = new Set(['ones', 'twos', 'int', 'frac', 'abs', 'sqrt', 'log', 'ln']);

export function tokenize(src) {
  const t = [];
  let p = 0;
  while (p < src.length) {
    const c = src[p];
    if (/\s/.test(c)) { p++; continue; }

    if (DIGITS.includes(c) || ((c === ',' || c === '.') && DIGITS.includes(src[p + 1] ?? ''))) {
      let s = '';
      while (p < src.length && (DIGITS.includes(src[p]) || src[p] === ',' || src[p] === '.')) s += src[p++];
      let sub = '';
      while (p < src.length && SUB.includes(src[p])) sub += SUB.indexOf(src[p++]);
      t.push({ type: 'num', text: s, base: sub ? parseInt(sub, 10) : null });
      continue;
    }

    if (c === '⁻' || SUP.includes(c)) {
      let s = '';
      if (c === '⁻') { s = '-'; p++; }
      while (p < src.length && SUP.includes(src[p])) s += SUP.indexOf(src[p++]);
      if (s === '-' || s === '') throw new CalcError('Exponente incompleto');
      t.push({ type: 'sup', value: BigInt(s) });
      continue;
    }

    if (SYMBOLS[c]) {
      const v = SYMBOLS[c];
      if (v === 'sqrt') t.push({ type: 'func', name: 'sqrt' });
      else if (v === 'pi') t.push({ type: 'pi' });
      else t.push({ type: 'op', value: v });
      p++;
      continue;
    }

    if (/[a-z_]/.test(c)) {
      let w = '';
      while (p < src.length && /[a-z_0-9]/.test(src[p])) w += src[p++];
      if (w === 'log' && SUB.includes(src[p] ?? '')) {
        let sub = '';
        while (p < src.length && SUB.includes(src[p])) sub += SUB.indexOf(src[p++]);
        t.push({ type: 'func', name: 'log', base: parseInt(sub, 10) });
      } else if (w === 'pi') t.push({ type: 'pi' });
      else if (KEYWORDS.has(w)) t.push({ type: 'op', value: w });
      else if (FUNCS.has(w)) t.push({ type: 'func', name: w });
      else t.push({ type: 'ident', name: w });
      continue;
    }
    throw new CalcError(`Carácter no reconocido «${c}»`);
  }
  return t;
}

/* ---------- Números ---------- */

function parseNumber(tok, defBase) {
  const base = tok.base ?? defBase;
  if (base < 2 || base > 16) throw new CalcError(`Base ${base} no admitida`);
  const [ip, fp, extra] = tok.text.replace('.', ',').split(',');
  if (extra !== undefined || tok.text.split(/[.,]/).length > 2) throw new CalcError('Número mal formado');
  const val = (ch) => {
    const d = DIGITS.indexOf(ch);
    if (d >= base) throw new CalcError(`Dígito «${ch}» no válido en base ${base}`);
    return d;
  };
  let n = 0n;
  for (const ch of ip) n = n * BigInt(base) + BigInt(val(ch));
  if (!fp) return I(n);
  let f = 0, scale = 1 / base;
  for (const ch of fp) { f += val(ch) * scale; scale /= base; }
  return F(Number(n) + f);
}

/* ---------- Operaciones ---------- */

export const ops = {
  add: (a, b) => (isInt(a) && isInt(b) ? I(a.i + b.i) : F(toNumber(a) + toNumber(b))),
  sub: (a, b) => (isInt(a) && isInt(b) ? I(a.i - b.i) : F(toNumber(a) - toNumber(b))),
  mul: (a, b) => (isInt(a) && isInt(b) ? I(a.i * b.i) : F(toNumber(a) * toNumber(b))),
  div(a, b) {
    if (toNumber(b) === 0) throw new CalcError('División entre cero');
    if (isInt(a) && isInt(b) && a.i % b.i === 0n) return I(a.i / b.i);
    return F(toNumber(a) / toNumber(b));
  },
  mod(a, b) {
    if (toNumber(b) === 0) throw new CalcError('División entre cero');
    if (isInt(a) && isInt(b)) {
      let r = a.i % b.i;
      if (r !== 0n && (r < 0n) !== (b.i < 0n)) r += b.i;
      return I(r);
    }
    const x = toNumber(a), y = toNumber(b);
    return F(x - y * Math.floor(x / y));
  },
  neg: (a) => (isInt(a) ? I(-a.i) : F(-a.f)),
  pow(a, b) {
    if (isInt(a) && isInt(b) && b.i >= 0n) {
      if (b.i === 0n) return I(1n);
      const bits = BigInt(a.i < 0n ? -a.i : a.i).toString(2).length;
      if (a.i > 1n || a.i < -1n) {
        if (BigInt(bits) * b.i > 200000n) throw new CalcError('Desbordamiento');
      }
      return I(a.i ** b.i);
    }
    return F(Math.pow(toNumber(a), toNumber(b)));
  },
  inv: (a) => ops.div(I(1n), a),
  fact(a) {
    const n = big(a, 'El factorial');
    if (n < 0n) throw new CalcError('Factorial de un número negativo');
    if (n > 5000n) throw new CalcError('Desbordamiento');
    let r = 1n;
    for (let k = 2n; k <= n; k++) r *= k;
    return I(r);
  },
  sqrt(a) {
    if (toNumber(a) < 0) throw new CalcError('Raíz cuadrada de un número negativo');
    if (isInt(a)) {
      const r = bigSqrt(a.i);
      if (r * r === a.i) return I(r);
    }
    return F(Math.sqrt(toNumber(a)));
  },
  log(a, base = 10) {
    const x = toNumber(a);
    if (x <= 0) throw new CalcError('Logaritmo de un número no positivo');
    if (base === 10) return F(Math.log10(x));
    if (base === 2) return F(Math.log2(x));
    if (base < 2) throw new CalcError('Base de logaritmo no válida');
    return F(Math.log(x) / Math.log(base));
  },
  ln(a) {
    const x = toNumber(a);
    if (x <= 0) throw new CalcError('Logaritmo de un número no positivo');
    return F(Math.log(x));
  },
  abs: (a) => (isInt(a) ? I(a.i < 0n ? -a.i : a.i) : F(Math.abs(a.f))),
  int: (a) => (isInt(a) ? a : F(Math.trunc(a.f))),
  frac: (a) => (isInt(a) ? I(0n) : F(a.f - Math.trunc(a.f))),
  and: (a, b, w) => I(BigInt.asUintN(w, big(a, 'AND') & big(b, 'AND'))),
  or: (a, b, w) => I(BigInt.asUintN(w, big(a, 'OR') | big(b, 'OR'))),
  xor: (a, b, w) => I(BigInt.asUintN(w, big(a, 'XOR') ^ big(b, 'XOR'))),
  not: (a, w) => I(BigInt.asUintN(w, ~big(a, 'NOT'))),
  ones: (a, w) => I(BigInt.asUintN(w, ~big(a, 'El complemento a uno'))),
  twos: (a, w) => I(BigInt.asUintN(w, -big(a, 'El complemento a dos'))),
  shl: (a, n, w) => I(BigInt.asUintN(w, big(a, 'El desplazamiento') << BigInt(n))),
  shr: (a, n, w) => I(BigInt.asUintN(w, big(a, 'El desplazamiento')) >> BigInt(n)),
};

function bigSqrt(n) {
  if (n < 2n) return n;
  let x = BigInt(Math.floor(Math.sqrt(Number(n))));
  while (x * x > n) x--;
  while ((x + 1n) * (x + 1n) <= n) x++;
  return x;
}

/* ---------- Analizador (descenso recursivo) ---------- */

export function evaluate(src, ctx) {
  const { base = 10, wordSize = 64, vars = {} } = ctx || {};
  const toks = tokenize(src);
  if (!toks.length) throw new CalcError('Expresión vacía');
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.type === 'op' && peek().value === v;
  const eat = (v) => { if (isOp(v)) { p++; return true; } return false; };
  const w = wordSize;

  const bin = (next, table) => () => {
    let a = next();
    for (;;) {
      const op = Object.keys(table).find((k) => isOp(k));
      if (!op) return a;
      p++;
      a = table[op](a, next(), w);
    }
  };

  const startsPrimary = () => {
    const t = peek();
    if (!t) return false;
    return t.type === 'num' || t.type === 'pi' || t.type === 'ident' || t.type === 'func' ||
      (t.type === 'op' && t.value === '(');
  };

  function mul() {
    let a = unary();
    for (;;) {
      if (eat('*')) a = ops.mul(a, unary());
      else if (eat('/')) a = ops.div(a, unary());
      else if (eat('mod')) a = ops.mod(a, unary());
      else if (startsPrimary()) a = ops.mul(a, power());
      else return a;
    }
  }
  function unary() {
    if (eat('-')) return ops.neg(unary());
    if (eat('+')) return unary();
    if (eat('not')) return ops.not(unary(), w);
    return power();
  }
  function power() {
    const a = postfix();
    if (eat('^')) return ops.pow(a, unary());
    return a;
  }
  function postfix() {
    let a = primary();
    for (;;) {
      if (eat('!')) a = ops.fact(a);
      else if (peek()?.type === 'sup') a = ops.pow(a, I(toks[p++].value));
      else return a;
    }
  }
  function closeParen() {
    if (eat(')')) return;
    if (p >= toks.length) return; // cierre implícito al final
    throw new CalcError('Falta «)»');
  }
  function primary() {
    const t = peek();
    if (!t) throw new CalcError('Expresión incompleta');
    if (t.type === 'num') { p++; return parseNumber(t, base); }
    if (t.type === 'pi') { p++; return F(Math.PI); }
    if (t.type === 'ident') {
      p++;
      if (t.name === 'rand') return F(Math.random());
      if (!(t.name in vars)) throw new CalcError(`Variable «${t.name}» no definida`);
      return vars[t.name];
    }
    if (t.type === 'func') {
      p++;
      const arg = power();
      switch (t.name) {
        case 'sqrt': return ops.sqrt(arg);
        case 'log': return ops.log(arg, t.base ?? 10);
        case 'ln': return ops.ln(arg);
        case 'abs': return ops.abs(arg);
        case 'int': return ops.int(arg);
        case 'frac': return ops.frac(arg);
        case 'ones': return ops.ones(arg, w);
        case 'twos': return ops.twos(arg, w);
      }
    }
    if (eat('(')) {
      const v = expr();
      closeParen();
      return v;
    }
    if (eat('|')) {
      const v = expr();
      if (!eat('|')) throw new CalcError('Falta «|»');
      return ops.abs(v);
    }
    throw new CalcError('Error de sintaxis');
  }

  const add = bin(mul, { '+': ops.add, '-': ops.sub });
  const and = bin(add, { and: ops.and });
  const xor = bin(and, { xor: ops.xor });
  const expr = bin(xor, { or: ops.or });

  const v = expr();
  if (p < toks.length) throw new CalcError('Error de sintaxis');
  return v;
}

/* ---------- Formato ---------- */

const FRAC_DIGITS = { 2: 24, 8: 10, 10: 12, 16: 10 };

export function format(v, base) {
  if (isInt(v)) {
    const neg = v.i < 0n;
    return (neg ? '−' : '') + (neg ? -v.i : v.i).toString(base).toUpperCase();
  }
  let x = v.f;
  const neg = x < 0;
  x = Math.abs(x);
  let s;
  if (base === 10) {
    if (x >= 1e15 || x < 1e-6) {
      const e = Math.floor(Math.log10(x));
      let m = Number((x / 10 ** e).toPrecision(12));
      let ee = e;
      if (m >= 10) { m /= 10; ee++; }
      s = String(m).replace('.', ',') + '×10' + toSup(ee);
    } else {
      s = String(Number(x.toPrecision(12))).replace('.', ',');
    }
  } else {
    const ip = Math.trunc(x);
    let fp = x - ip;
    let digits = '';
    for (let k = 0; k < (FRAC_DIGITS[base] ?? 10) && fp > 0; k++) {
      fp *= base;
      const d = Math.floor(fp);
      digits += DIGITS[d];
      fp -= d;
    }
    digits = digits.replace(/0+$/, '');
    s = BigInt(ip).toString(base).toUpperCase() + (digits ? ',' + digits : '');
  }
  return (neg ? '−' : '') + s;
}

/* ---------- Factorización (Miller-Rabin + Pollard-Brent) ---------- */

function modpow(b, e, m) {
  let r = 1n; b %= m;
  while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; }
  return r;
}
function isPrime(n) {
  if (n < 2n) return false;
  for (const q of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    if (n === q) return true;
    if (n % q === 0n) return false;
  }
  let d = n - 1n, s = 0;
  while ((d & 1n) === 0n) { d >>= 1n; s++; }
  outer: for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    let x = modpow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
}
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
function rho(n) {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; ; c++) {
    let x = 2n, y = 2n, d = 1n;
    const f = (z) => (z * z + c) % n;
    while (d === 1n) { x = f(x); y = f(f(y)); d = gcd(x > y ? x - y : y - x, n); }
    if (d !== n) return d;
  }
}
export function factorize(v) {
  let n = big(v, 'La factorización');
  const parts = [];
  if (n < 0n) { parts.push('−1'); n = -n; }
  if (n < 2n) return parts.length ? `−${n}` : String(n);
  if (n.toString(2).length > 100) throw new CalcError('Número demasiado grande para factorizar');
  const fs = [];
  const split = (m) => {
    if (m === 1n) return;
    if (isPrime(m)) { fs.push(m); return; }
    for (const q of [2n, 3n, 5n, 7n, 11n, 13n]) if (m % q === 0n) { fs.push(q); split(m / q); return; }
    const d = rho(m);
    split(d); split(m / d);
  };
  split(n);
  fs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const counts = new Map();
  for (const f of fs) counts.set(f, (counts.get(f) || 0) + 1);
  for (const [f, c] of counts) parts.push(f.toString() + (c > 1 ? toSup(c) : ''));
  return parts.join('×');
}
