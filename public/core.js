/* JSON engine: parse, repair, print, query, diff, convert. No DOM in here.
 *
 * Documents are kept as nodes, not as plain JavaScript values, so nothing is lost:
 * big numbers keep every digit, keys keep their order, repeated keys survive.
 *   {t:'object', k:[key…], v:[node…]}   {t:'array', v:[node…]}
 *   {t:'string', s}   {t:'number', raw}   {t:'boolean', yes}   {t:'null'}
 * Every node also has p (its parent) and a, b (where it sits in the text).
 */
const J = (() => {
  const isBox = n => n.t === 'object' || n.t === 'array';
  const str = s => ({ t: 'string', s, p: null });
  const num = raw => ({ t: 'number', raw: String(raw), p: null });
  const bool = b => ({ t: 'boolean', yes: b, p: null });
  const nul = () => ({ t: 'null', p: null });
  const obj = (k = [], v = []) => own({ t: 'object', k, v, p: null });
  const arr = (v = []) => own({ t: 'array', v, p: null });
  const own = n => { for (const c of n.v) c.p = n; return n; };

  /* ---------- Parsing ---------- */

  class JsonError extends Error {
    constructor(message, at, text) {
      super(message);
      at = Math.min(at, text.length);
      const before = text.slice(0, at);
      this.at = at;
      this.line = before.split('\n').length;
      this.col = at - before.lastIndexOf('\n');
    }
  }

  const ESC = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
  const CLOSERS = { '"': '"', "'": "'", '`': '`', '“': '””“"', '”': '”"', '‘': '’\'', '’': '’\'' };

  /* loose=true accepts almost-JSON and records what it had to fix in notes. */
  function parse(text, loose = false) {
    const len = text.length, notes = new Map(), dups = [];
    let i = text.charCodeAt(0) === 0xfeff ? 1 : 0, count = 0;
    const note = m => notes.set(m, (notes.get(m) || 0) + 1);
    const fail = (m, at = i) => { throw new JsonError(m, at, text); };
    const seen = () => i >= len ? 'the end of the text' : `“${text[i]}”`;

    function ws() {
      for (;;) {
        const c = text.charCodeAt(i);
        if (c === 32 || c === 10 || c === 13 || c === 9) { i++; continue; }
        if (!loose) return;
        if (c === 0xa0 || c === 0xfeff || c === 0x200b || c === 0x2028 || c === 0x2029) { i++; continue; }
        if (c === 47 && text[i + 1] === '/' || c === 35) {
          note('removed comments'); while (i < len && text[i] !== '\n') i++; continue;
        }
        if (c === 47 && text[i + 1] === '*') {
          note('removed comments'); const e = text.indexOf('*/', i + 2); i = e < 0 ? len : e + 2; continue;
        }
        return;
      }
    }

    const plain = /[^"\\\u0000-\u001f]*/y;
    function string() {
      const start = i++;
      plain.lastIndex = i;
      let out = plain.exec(text)[0];
      i += out.length;
      for (;;) {
        const c = text[i];
        if (c === '"') { i++; return out; }
        if (i >= len) fail('This string is never closed. Add a " at its end.', start);
        if (c === '\\') out += escape();
        else fail(c === '\n' || c === '\r'
          ? 'This string runs onto the next line. Close it with ", or write the line break as \\n.'
          : 'Tabs and control characters inside a string must be escaped, such as \\t.', c === '\n' || c === '\r' ? start : i);
        plain.lastIndex = i;
        const more = plain.exec(text)[0];
        out += more; i += more.length;
      }
    }
    function escape() {
      const e = text[i + 1];
      if (e === 'u') {
        const h = text.slice(i + 2, i + 6);
        if (/^[\da-f]{4}$/i.test(h)) { i += 6; return String.fromCharCode(parseInt(h, 16)); }
        if (!loose) fail('\\u must be followed by four hex digits.');
        i += 2; return 'u';
      }
      if (e in ESC) { i += 2; return ESC[e]; }
      if (!loose) fail(`\\${e ?? ''} is not a valid escape. Write \\\\ for a backslash.`);
      note('fixed bad escapes');
      i += e === undefined ? 1 : 2;
      return e === undefined ? '' : e === '\n' ? '' : e === "'" || e === '`' ? e : '\\' + e;
    }
    /* A quoted string in loose mode: any quote style, raw line breaks allowed. */
    function looseString() {
      const q = text[i++], ends = CLOSERS[q];
      if (q !== '"') note('changed quotes to "');
      let out = '';
      while (i < len) {
        const c = text[i];
        if (c === '\\') { out += escape(); continue; }
        if (ends.includes(c)) {
          // A bare quote in the middle of a sentence: keep it unless structure follows.
          const next = /\s*/y; next.lastIndex = i + 1; next.exec(text);
          const f = text[next.lastIndex];
          if (f === undefined || ',:}])/#;=\n'.includes(f) || text.slice(i + 1, next.lastIndex).includes('\n')
            || CLOSERS[f] || /[[{]/.test(f)) { i++; return out; }
          note('escaped quotes inside strings');
        }
        if (c < ' ') note('escaped line breaks and tabs');
        out += c; i++;
      }
      note('closed open strings');
      return out;
    }

    const numRe = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    const wordRe = /[^\s,:{}[\]()"'`]+/y;
    const word = () => { wordRe.lastIndex = i; const m = wordRe.exec(text); return m ? m[0] : ''; };

    function scalar() {
      const c = text[i];
      if (c === '"' && !loose) return str(string());
      if (loose && CLOSERS[c]) {
        const s = looseString();
        return str(s);
      }
      if (c === '-' || c >= '0' && c <= '9') {
        numRe.lastIndex = i;
        const m = numRe.exec(text), after = m && text[i + m[0].length];
        if (m && !(after && /[\w.+-]/.test(after))) { i += m[0].length; return num(m[0]); }
        if (!loose) fail(/^-?0\d/.test(text.slice(i, i + 3)) ? 'Numbers can’t start with a 0. Remove it, or quote the value.'
          : `“${word().slice(0, 30)}” is not a valid number. Quote it if it is text.`);
      }
      const w = word();
      if (w === 'true' || w === 'false') { i += w.length; return bool(w === 'true'); }
      if (w === 'null') { i += 4; return nul(); }
      if (!loose) {
        if (c === "'") fail('Strings need double quotes ("), not single quotes.');
        if (c === '/') fail('JSON doesn’t allow comments.');
        if (w && /^[A-Za-z_$]/.test(w)) fail(/^(True|False|None|undefined|NaN|Infinity)$/.test(w)
          ? `${w} is not valid in JSON.` : `“${w.slice(0, 30)}” needs double quotes around it.`);
        fail(`Expected a value but found ${seen()}.`);
      }
      return looseWord(w);
    }
    function looseWord(w) {
      if (/^(true|false)$/i.test(w)) { i += w.length; note('changed True and False'); return bool(/^t/i.test(w)); }
      if (/^(none|nil|undefined|nan|[+-]?infinity|null)$/i.test(w)) { i += w.length; note('changed None, NaN and undefined to null'); return nul(); }
      if (/^[+-]?0x[\da-f]+$/i.test(w)) {
        i += w.length; note('rewrote numbers'); const neg = w[0] === '-';
        return num((neg ? '-' : '') + BigInt(w.replace(/^[+-]/, '')));
      }
      if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(w) && !/^[+-]?0\d/.test(w)) {
        i += w.length; note('rewrote numbers');
        return num(w.replace(/^\+/, '').replace(/^(-?)\./, '$10.').replace(/\.(?=$|[eE])/, ''));
      }
      // name( value )  — JSONP callbacks, ObjectId("…"), ISODate("…")
      if (w && text[i + w.length] === '(') {
        i += w.length + 1; note('unwrapped function calls'); ws();
        const n = text[i] === ')' ? nul() : value(); ws();
        if (text[i] === ')') i++;
        if (text[i] === ';') i++;
        return n;
      }
      const m = /[^,\n\r{}[\]]*/y; m.lastIndex = i;
      const s = m.exec(text)[0];
      if (!s) { i++; note('skipped stray characters'); return nul(); }
      i += s.length; note('quoted bare words');
      return str(s.trim());
    }

    function key() {
      if (text[i] === '"' && !loose) return string();
      if (loose && CLOSERS[text[i]]) return looseString();
      if (!loose) {
        if (text[i] === "'") fail('Keys need double quotes ("), not single quotes.');
        if (text[i] === '}') fail('Remove the comma before this }.');
        if (/[\w$]/.test(text[i] || '')) fail(`The key “${word().slice(0, 30)}” needs double quotes around it.`);
        if (text[i] === '/') fail('JSON doesn’t allow comments.');
        fail(`Expected a key in double quotes but found ${seen()}.`);
      }
      const w = word().replace(/(.)=.*$/, '$1');
      if (w) { i += w.length; note('quoted keys'); return w; }
      return null;
    }

    function value() {
      ws();
      const a = i, c = text[i];
      let n;
      count++;
      if (c === '{') {
        const k = [], v = [], names = new Set();
        n = { t: 'object', k, v, p: null };
        i++; ws();
        if (text[i] === '}') i++;
        else for (;;) {
          if (loose) { while (text[i] === ',' || text[i] === ';') { i++; note('removed extra commas'); ws(); } if (text[i] === '}') { i++; break; } }
          if (i >= len) { if (!loose) fail('This { is never closed. Add a } at the end.', a); note('closed open brackets'); break; }
          if (loose && text[i] === ']') { note('closed open brackets'); break; }
          const at = i, name = key();
          if (name === null) { i = Math.max(i, at + 1); note('skipped stray characters'); ws(); continue; }
          if (names.has(name)) dups.push({ key: name, at }); else names.add(name);
          ws();
          if (text[i] === ':') i++;
          else if (!loose) fail(`Expected a : after the key “${name.slice(0, 30)}” but found ${seen()}.`);
          else if (text[i] === '=') { i += text[i + 1] === '>' ? 2 : 1; note('changed = to :'); }
          else note('added missing colons');
          ws();
          const child = loose && (i >= len || text[i] === ',' || text[i] === '}') ? (note('filled missing values with null'), nul()) : value();
          child.p = n; k.push(name); v.push(child);
          ws();
          if (text[i] === ',') { i++; ws(); if (loose && (text[i] === '}' || i >= len)) note('removed extra commas'); if (text[i] === '}' && !loose) fail('Remove the comma before this }.', text.lastIndexOf(',', i)); continue; }
          if (text[i] === '}') { i++; break; }
          if (!loose) {
            if (i >= len) fail('This { is never closed. Add a } at the end.', a);
            fail(text[i] === '"' ? 'A comma is missing before this key.' : `Expected a , or } but found ${seen()}.`);
          }
          if (i < len && text[i] !== ']' && text[i] !== ';') note('added missing commas');
        }
      } else if (c === '[') {
        const v = [];
        n = { t: 'array', v, p: null };
        i++; ws();
        if (text[i] === ']') i++;
        else for (;;) {
          if (loose) { while (text[i] === ',' || text[i] === ';') { i++; note('removed extra commas'); ws(); } if (text[i] === ']') { i++; break; } }
          if (i >= len) { if (!loose) fail('This [ is never closed. Add a ] at the end.', a); note('closed open brackets'); break; }
          if (loose && text[i] === '}') { note('closed open brackets'); break; }
          const child = value();
          child.p = n; v.push(child);
          ws();
          if (text[i] === ',') { i++; ws(); if (loose && (text[i] === ']' || i >= len)) note('removed extra commas'); if (text[i] === ']' && !loose) fail('Remove the comma before this ].', text.lastIndexOf(',', i)); continue; }
          if (text[i] === ']') { i++; break; }
          if (!loose) {
            if (i >= len) fail('This [ is never closed. Add a ] at the end.', a);
            fail(/["{[\d]/.test(text[i]) ? 'A comma is missing before this item.' : `Expected a , or ] but found ${seen()}.`);
          }
          if (i < len && text[i] !== '}' && text[i] !== ';') note('added missing commas');
        }
      } else n = scalar();
      n.a = a; n.b = i;
      return n;
    }

    try {
      ws();
      if (i >= len) fail('There is no JSON here yet.');
      let root = value();
      ws();
      if (loose) {
        const all = [root];
        while (i < len) {
          if (/[,;)\]}]/.test(text[i])) { i++; note('skipped stray characters'); ws(); continue; }
          all.push(value()); ws();
        }
        if (all.length > 1) { note('wrapped separate values in an array'); root = arr(all); count++; }
      } else if (i < len) {
        fail(isBox(root) && /[{[]/.test(text[i]) ? 'A second value starts here. If this is JSON Lines, Repair turns it into an array.'
          : `The JSON is already complete, but ${seen()} follows it.`);
      }
      return { root, count, dups, notes };
    } catch (e) {
      if (e instanceof RangeError) throw new JsonError('This JSON is nested too deeply to read.', i, text);
      throw e;
    }
  }

  function repair(text) {
    let t = text.trim();
    const fence = /^```\w*\s*\n([\s\S]*?)\n?```\s*$/.exec(t);
    if (fence) t = fence[1];
    // Whole document pasted with its quotes escaped: {\"a\":1}
    if (/^[[{]\s*\\"/.test(t)) { try { t = JSON.parse('"' + t.replace(/\r?\n/g, '\\n') + '"'); } catch { /* fall through */ } }
    return parse(t, true);
  }

  /* ---------- Printing ---------- */

  /* mark=true also stores each node's position in the printed text. */
  function print(node, indent = '  ', mark = false) {
    let out = '';
    const colon = indent ? ': ' : ':';
    (function go(n, pad) {
      const a = out.length;
      if (!isBox(n)) out += lit(n);
      else if (!n.v.length) out += n.t === 'object' ? '{}' : '[]';
      else {
        const o = n.t === 'object', inner = indent ? pad + indent : '', nl = indent ? '\n' : '';
        out += o ? '{' : '[';
        for (let i = 0; i < n.v.length; i++) {
          out += (i ? ',' : '') + nl + inner;
          if (o) out += JSON.stringify(n.k[i]) + colon;
          go(n.v[i], inner);
        }
        out += nl + (indent ? pad : '') + (o ? '}' : ']');
      }
      if (mark) { n.a = a; n.b = out.length; }
    })(node, '');
    return out;
  }
  const lit = n => n.t === 'string' ? JSON.stringify(n.s) : n.t === 'number' ? n.raw : n.t === 'boolean' ? String(n.yes) : 'null';

  const clone = n => n.t === 'object' ? obj([...n.k], n.v.map(clone)) : n.t === 'array' ? arr(n.v.map(clone)) : { ...n, p: null };
  function from(x) {
    if (x === null || x === undefined) return nul();
    if (Array.isArray(x)) return arr(x.map(from));
    if (typeof x === 'object') return obj(Object.keys(x), Object.values(x).map(from));
    return typeof x === 'string' ? str(x) : typeof x === 'boolean' ? bool(x) : num(x);
  }
  function measure(n) {
    let nodes = 0, depth = 0;
    const stack = [[n, 1]];
    while (stack.length) {
      const [m, d] = stack.pop();
      nodes++; if (d > depth) depth = d;
      if (isBox(m)) for (const c of m.v) stack.push([c, d + 1]);
    }
    return { nodes, depth };
  }

  /* ---------- Paths ---------- */

  function segs(n) {
    const out = [];
    for (; n.p; n = n.p) { const i = n.p.v.indexOf(n); out.push(n.p.t === 'object' ? n.p.k[i] : i); }
    return out.reverse();
  }
  const seg = s => typeof s === 'number' ? `[${s}]` : /^[A-Za-z_$][\w$]*$/.test(s) ? '.' + s : `[${JSON.stringify(s)}]`;
  const jsonPath = s => '$' + s.map(seg).join('');
  const jsPath = s => s.map(seg).join('').replace(/^\./, '');
  const pointer = s => s.map(x => '/' + String(x).replace(/~/g, '~0').replace(/\//g, '~1')).join('');

  /* Smallest valid JSON that holds just these nodes, starting from the deepest box they share. */
  function prune(nodes) {
    const set = new Set(nodes);
    nodes = nodes.filter(n => { for (let p = n.p; p; p = p.p) if (set.has(p)) return false; return true; });
    if (nodes.length === 1) return nodes[0];
    const chains = nodes.map(n => { const c = []; for (let p = n.p; p; p = p.p) c.unshift(p); return c; });
    let depth = 0;
    while (chains.every(c => c[depth] && c[depth] === chains[0][depth])) depth++;
    const on = new Set(nodes), via = new Set(chains.flat());
    return (function cut(n) {
      if (on.has(n)) return clone(n);
      const k = [], v = [];
      n.v.forEach((c, i) => { if (on.has(c) || via.has(c)) { v.push(cut(c)); if (n.k) k.push(n.k[i]); } });
      return n.t === 'object' ? obj(k, v) : arr(v);
    })(chains[0][depth - 1]);
  }

  /* ---------- JSONPath ---------- */

  function compilePath(q) {
    let i = 0;
    const bad = m => { throw new Error(m || `Can’t read the path at “${q.slice(i, i + 12) || 'the end'}”.`); };
    const sp = () => { while (q[i] === ' ') i++; };
    const eat = s => { sp(); if (q.startsWith(s, i)) { i += s.length; return true; } return false; };
    const name = () => { const m = /[^\s.[\]()=!<>&|,*?'"~]+/y; m.lastIndex = i; const r = m.exec(q); if (!r) bad(); i += r[0].length; return r[0]; };
    function quoted() {
      const qt = q[i++]; let s = '';
      while (q[i] !== qt) { if (i >= q.length) bad('A quote in the path is never closed.'); if (q[i] === '\\') i++; s += q[i++]; }
      i++; return s;
    }
    function steps(inFilter) {
      const out = [];
      for (;;) {
        let deep = false;
        if (q.startsWith('..', i)) { deep = true; i += 2; if (q[i] !== '[') { out.push({ deep, pick: [q[i] === '*' ? (i++, { all: 1 }) : { name: name() }] }); continue; } }
        else if (q[i] === '.') { i++; if (q[i] === '*') { i++; out.push({ pick: [{ all: 1 }] }); } else if (q[i] !== '[') out.push({ pick: [{ name: name() }] }); continue; }
        if (q[i] !== '[') { if (deep) bad(); if (!inFilter) { sp(); if (i < q.length) bad(); } return out; }
        i++;
        const pick = [];
        do {
          sp();
          if (q[i] === '*') { i++; pick.push({ all: 1 }); }
          else if (q[i] === '?') { i++; pick.push({ test: or() }); }
          else if (q[i] === '"' || q[i] === "'") pick.push({ name: quoted() });
          else {
            const m = /(-?\d+)?(?:\s*(:)\s*(-?\d+)?(?:\s*:\s*(-?\d+)?)?)?/y; m.lastIndex = i;
            const r = m.exec(q); if (!r[0]) bad(); i += r[0].length;
            pick.push(r[2] ? { slice: [r[1], r[3], r[4]].map(x => x === undefined ? null : +x) } : { at: +r[1] });
          }
        } while (eat(','));
        if (!eat(']')) bad('A ] is missing in the path.');
        out.push({ deep, pick });
      }
    }
    const or = () => { let a = and(); while (eat('||')) { const l = a, r = and(); a = c => truthy(l(c)) || truthy(r(c)); } return a; };
    const and = () => { let a = cmp(); while (eat('&&')) { const l = a, r = cmp(); a = c => truthy(l(c)) && truthy(r(c)); } return a; };
    function cmp() {
      const l = unary(); sp();
      const op = ['===', '!==', '==', '!=', '<=', '>=', '=~', '<', '>'].find(o => q.startsWith(o, i));
      if (!op) return l;
      i += op.length;
      if (op === '=~') {
        sp(); const m = /\/((?:[^/\\]|\\.)+)\/([a-z]*)/y; m.lastIndex = i; const r = m.exec(q);
        if (!r) bad('Write the pattern after =~ as /text/.'); i += r[0].length;
        const re = new RegExp(r[1], r[2].replace(/[gy]/g, ''));
        return c => { const v = l(c); return v !== undefined && v !== null && re.test(String(v)); };
      }
      const r = unary();
      return c => {
        const a = l(c), b = r(c);
        if (op[0] === '=') return a === b;
        if (op[0] === '!') return a !== b;
        if (typeof a !== typeof b || a === null || a === undefined) return false;
        return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
      };
    }
    function unary() {
      sp();
      if (q[i] === '!' ) { i++; const a = unary(); return c => !truthy(a(c)); }
      if (q[i] === '(') { i++; const a = or(); if (!eat(')')) bad('A ) is missing in the filter.'); return a; }
      if (q[i] === '@' || q[i] === '$') {
        const root = q[i++] === '$', s = steps(true);
        return c => {
          let list = [root ? c.root : c.node];
          for (const st of s) {
            const next = walk(list, st, c.root), one = st.pick[0].name;
            if (!next.length && one === 'length' && list[0]) return list[0].t === 'string' ? list[0].s.length : isBox(list[0]) ? list[0].v.length : undefined;
            list = next;
          }
          return list.length ? plain(list[0]) : undefined;
        };
      }
      if (q[i] === '"' || q[i] === "'") { const s = quoted(); return () => s; }
      const m = /-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null/y; m.lastIndex = i;
      const r = m.exec(q); if (!r) bad(); i += r[0].length;
      const v = JSON.parse(r[0]); return () => v;
    }
    const plain = n => n.t === 'string' ? n.s : n.t === 'number' ? +n.raw : n.t === 'boolean' ? n.yes : n.t === 'null' ? null : print(n, '');
    const truthy = v => v !== undefined && v !== false && v !== null;
    function walk(list, st, root) {
      if (st.deep) { const all = []; const go = n => { all.push(n); if (isBox(n)) n.v.forEach(go); }; list.forEach(go); list = all; }
      const out = [];
      for (const n of list) {
        if (!isBox(n)) continue;
        const L = n.v.length;
        for (const p of st.pick) {
          if (p.all) out.push(...n.v);
          else if (p.name !== undefined) { if (n.t === 'object') { const x = n.k.lastIndexOf(p.name); if (x >= 0) out.push(n.v[x]); } }
          else if (p.at !== undefined) { if (n.t === 'array') { const x = n.v[p.at < 0 ? L + p.at : p.at]; if (x) out.push(x); } }
          else if (p.test) { for (const c of n.v) if (truthy(p.test({ node: c, root }))) out.push(c); }
          else if (n.t === 'array') {
            const by = p.slice[2] ?? 1, fix = (x, d) => x === null ? d : x < 0 ? Math.max(L + x, by < 0 ? -1 : 0) : Math.min(x, by < 0 ? L - 1 : L);
            if (by > 0) for (let x = fix(p.slice[0], 0); x < fix(p.slice[1], L); x += by) out.push(n.v[x]);
            if (by < 0) for (let x = fix(p.slice[0], L - 1); x > fix(p.slice[1], -1); x += by) out.push(n.v[x]);
          }
        }
      }
      return out;
    }
    sp();
    if (q[i] !== '$') bad('A path starts with $.');
    i++;
    const s = steps(false);
    return root => [...new Set(s.reduce((l, st) => walk(l, st, root), [root]))];
  }
  const query = (root, q) => compilePath(q.trim())(root);

  /* ---------- Compare ---------- */

  /* 1, 1.0 and 10e-1 are the same number; digits are compared exactly, never as floats. */
  function normNum(raw) {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
    if (!m) return raw;
    let d = m[2] + (m[3] || ''), e = +(m[4] || 0) - (m[3] || '').length;
    d = d.replace(/^0+/, '');
    if (!d) return '0';
    const z = /0*$/.exec(d)[0].length;
    return m[1] + d.slice(0, d.length - z) + 'e' + (e + z);
  }

  /* opts: arrays 'align' | 'index' | 'key' | 'any', key, ignoreCase, ignoreSpace, loose, ignore:[key names] */
  function diff(left, right, opts = {}) {
    const mode = opts.arrays || 'align', skip = new Set(opts.ignore || []);
    const table = new Map(), ids = new WeakMap();
    const intern = s => { let x = table.get(s); if (x === undefined) table.set(s, x = table.size); return x; };
    const fold = s => { if (opts.ignoreSpace) s = s.replace(/\s+/g, ' ').trim(); return opts.ignoreCase ? s.toLowerCase() : s; };
    /* Equal ids mean equal values under the chosen options. */
    function id(n) {
      let x = ids.get(n);
      if (x !== undefined) return x;
      if (n.t === 'object') {
        const parts = [];
        n.k.forEach((k, i) => { if (!skip.has(k)) parts.push(JSON.stringify(k) + id(n.v[i])); });
        x = intern('{' + parts.sort().join());
      } else if (n.t === 'array') {
        const parts = n.v.map(id);
        x = intern('[' + (mode === 'any' ? parts.sort((a, b) => a - b) : mode === 'key' && keyed(n) ? parts.sort((a, b) => a - b) : parts).join());
      } else if (n.t === 'string') {
        const s = fold(n.s);
        x = opts.loose && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s) ? intern('#' + normNum(s))
          : opts.loose && /^(true|false|null)$/.test(s) ? intern(s) : intern('"' + s);
      } else x = intern(n.t === 'number' ? '#' + normNum(n.raw) : lit(n));
      ids.set(n, x);
      return x;
    }
    const keyVal = n => { if (n.t !== 'object') return -1; const i = n.k.indexOf(opts.key); return i < 0 || isBox(n.v[i]) ? -1 : id(n.v[i]); };
    const keyed = n => n.v.length > 0 && n.v.every(c => keyVal(c) >= 0);

    function alike(a, b) {
      if (id(a) === id(b)) return 1;
      if (a.t !== b.t) return isBox(a) || isBox(b) ? 0 : 0.2;
      if (a.t === 'array') return 0.35;
      if (a.t !== 'object') return 0.3;
      const at = new Map(b.k.map((k, i) => [k, b.v[i]]));
      let shared = 0, same = 0, named = 0;
      a.k.forEach((k, i) => {
        const o = at.get(k); if (!o) return;
        shared++;
        if (id(o) === id(a.v[i])) { same++; if (/^(_?id|uuid|guid|key|sku|slug|email|name|code)$/i.test(k)) named = 0.6; }
        else if (/^(_?id|uuid|guid)$/i.test(k)) named = -0.6;
      });
      const all = new Set([...a.k, ...b.k]).size || 1;
      return Math.max(0, 0.35 * shared / all + 0.6 * same / all + named);
    }
    /* Order right-only items just after the item that comes before them on the right. */
    function weave(la, ra, match) {
      const used = new Set(match.values()), after = new Map(), out = [];
      let prev = -1;
      for (let j = 0; j < ra.length; j++) if (used.has(j)) prev = j; else { if (!after.has(prev)) after.set(prev, []); after.get(prev).push(j); }
      const put = j => (after.get(j) || []).forEach(x => out.push([-1, x]));
      put(-1);
      for (let i = 0; i < la.length; i++) { const j = match.has(i) ? match.get(i) : -1; out.push([i, j]); if (j >= 0) put(j); }
      return out;
    }
    function pairs(la, ra) {
      if (mode === 'index') return Array.from({ length: Math.max(la.length, ra.length) }, (_, i) => [i < la.length ? i : -1, i < ra.length ? i : -1]);
      if (mode === 'any' || mode === 'key') {
        const match = new Map(), used = new Set(), run = f => {
          const pool = new Map();
          for (let j = ra.length - 1; j >= 0; j--) if (!used.has(j)) { const x = f(ra[j]); if (x >= 0) { if (!pool.has(x)) pool.set(x, []); pool.get(x).push(j); } }
          for (let i = 0; i < la.length; i++) if (!match.has(i)) { const x = f(la[i]), l = x >= 0 && pool.get(x); if (l && l.length) { const j = l.pop(); match.set(i, j); used.add(j); } }
        };
        if (mode === 'key') {
          if (!keyed(arrLike(la)) && !keyed(arrLike(ra))) return align(la, ra);
          run(keyVal);
        } else {
          run(id);
          const li = la.map((_, i) => i).filter(i => !match.has(i)), rj = ra.map((_, j) => j).filter(j => !used.has(j));
          if (li.length * rj.length <= 40000) {
            const c = [];
            for (const i of li) for (const j of rj) { const s = alike(la[i], ra[j]); if (s >= 0.3) c.push([s, i, j]); }
            c.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);
            for (const [, i, j] of c) if (!match.has(i) && !used.has(j)) { match.set(i, j); used.add(j); }
          }
        }
        return weave(la, ra, match);
      }
      return align(la, ra);
    }
    const arrLike = v => ({ v });
    function align(la, ra) {
      const out = [];
      let s = 0, le = la.length, re = ra.length;
      while (s < le && s < re && id(la[s]) === id(ra[s])) out.push([s, s++]);
      const tail = [];
      while (le > s && re > s && id(la[le - 1]) === id(ra[re - 1])) tail.push([--le, --re]);
      let i = s, j = s;
      for (const [x, y] of [...myers(la.slice(s, le).map(id), ra.slice(s, re).map(id)).map(([x, y]) => [x + s, y + s]), [le, re]]) {
        gap(la, ra, i, x, j, y, out);
        if (x < le) out.push([x, y]);
        i = x + 1; j = y + 1;
      }
      return out.concat(tail.reverse());
    }
    /* Items between two equal ones: pair the most alike, keeping order. */
    function gap(la, ra, i0, i1, j0, j1, out) {
      const n = i1 - i0, m = j1 - j0;
      if (!n || !m || n * m > 40000) {
        for (let x = 0; x < Math.max(n, m); x++) out.push([x < n ? i0 + x : -1, x < m ? j0 + x : -1]);
        return;
      }
      const W = m + 1, best = new Float64Array((n + 1) * W), sim = new Float64Array(n * m);
      for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
        const s = sim[x * m + y] = alike(la[i0 + x], ra[j0 + y]);
        best[x * W + y] = Math.max(best[(x + 1) * W + y], best[x * W + y + 1], s >= 0.15 ? s + best[(x + 1) * W + y + 1] : 0);
      }
      let x = 0, y = 0;
      while (x < n && y < m) {
        const s = sim[x * m + y], here = best[x * W + y];
        if (s >= 0.15 && here === s + best[(x + 1) * W + y + 1]) out.push([i0 + x++, j0 + y++]);
        else if (here === best[(x + 1) * W + y]) out.push([i0 + x++, -1]);
        else out.push([-1, j0 + y++]);
      }
      while (x < n) out.push([i0 + x++, -1]);
      while (y < m) out.push([-1, j0 + y++]);
    }
    /* Longest run of equal items in order; gives up on huge, very different lists. */
    function myers(a, b) {
      const n = a.length, m = b.length, cap = Math.min(n + m, 2000);
      if (!n || !m) return [];
      const off = cap + 1, V = new Int32Array(2 * cap + 3), trace = [];
      for (let d = 0; d <= cap; d++) {
        trace.push(V.slice(off - d - 1, off + d + 2));
        for (let k = -d; k <= d; k += 2) {
          let x = k === -d || k !== d && V[off + k - 1] < V[off + k + 1] ? V[off + k + 1] : V[off + k - 1] + 1, y = x - k;
          while (x < n && y < m && a[x] === b[y]) { x++; y++; }
          V[off + k] = x;
          if (x >= n && y >= m) {
            const out = [];
            for (let e = d; x > 0 || y > 0; e--) {
              const T = trace[e], g = q => T[q + e + 1], kk = x - y;
              const pk = kk === -e || kk !== e && g(kk - 1) < g(kk + 1) ? kk + 1 : kk - 1;
              const px = e ? g(pk) : 0, py = e ? px - pk : 0;
              while (x > px && y > py) out.push([--x, --y]);
              x = px; y = py;
            }
            return out.reverse();
          }
        }
      }
      return [];
    }

    const make = (s, l, r, lk, rk, ri, li, up) => ({ s, l, r, lk, rk, ri, li, up, c: null, add: 0, del: 0, mod: 0 });
    /* Children of a compared node, built when first needed. */
    function kids(d) {
      if (d.c) return d.c;
      const { l, r } = d;
      if (d.s === 'added' || d.s === 'removed') {
        const n = l || r;
        return d.c = isBox(n) ? n.v.map((v, i) => { const k = n.k ? n.k[i] : i; const c = make(d.s, l && v, r && v, k, k, i, i, d); c.inner = true; return c; }) : [];
      }
      if (d.s === 'changed' || !isBox(l)) return d.c = [];
      const list = [];
      let li = 0, ri = 0;
      const pair = (i, j) => {
        const a = i >= 0 ? l.v[i] : null, b = j >= 0 ? r.v[j] : null;
        const lk = a && (l.k ? l.k[i] : i), rk = b && (r.k ? r.k[j] : j);
        const hush = l.k && skip.has(a ? lk : rk);
        const s = hush ? 'ignored' : !a ? 'added' : !b ? 'removed' : id(a) === id(b) ? 'same' : isBox(a) && a.t === b.t ? 'mixed' : 'changed';
        if (a) li = i + 1; if (b) ri = j + 1;
        const c = make(s, a, b, lk, rk, b ? j : ri, a ? i : li, d);
        list.push(c);
      };
      if (l.t === 'array') pairs(l.v, r.v).forEach(p => pair(...p));
      else {
        const at = new Map();
        r.k.forEach((k, j) => { if (!at.has(k)) at.set(k, []); at.get(k).push(j); });
        const match = new Map();
        l.k.forEach((k, i) => { const q = at.get(k); if (q && q.length) match.set(i, q.shift()); });
        weave(l.v, r.v, match).forEach(p => pair(...p));
      }
      return d.c = list;
    }
    const changes = [];
    const root = make(id(left) === id(right) ? 'same' : isBox(left) && left.t === right.t ? 'mixed' : 'changed', left, right, null, null, 0, 0, null);
    (function count(d) {
      if (d.s === 'mixed') for (const c of kids(d)) { count(c); d.add += c.add; d.del += c.del; d.mod += c.mod; }
      else if (d.s !== 'same' && d.s !== 'ignored') { d[{ added: 'add', removed: 'del', changed: 'mod' }[d.s]] = 1; changes.push(d); }
    })(root);
    return { root, kids, changes, add: root.add, del: root.del, mod: root.mod };
  }

  /* RFC 6902 operations that turn the left document into the right one. */
  function patch(result) {
    const ops = [];
    (function go(d, path) {
      if (d.s === 'changed') return void ops.push(['replace', path, d.r]);
      if (d.s !== 'mixed') return;
      let at = 0;
      for (const c of result.kids(d)) {
        const p = [...path, d.l.t === 'array' ? at : c.l ? c.lk : c.rk];
        if (c.s === 'added') { ops.push(['add', p, c.r]); at++; }
        else if (c.s === 'removed') ops.push(['remove', p]);
        else { go(c, p); if (c.l) at++; }
      }
    })(result.root, []);
    return arr(ops.map(([op, p, v]) => obj(['op', 'path', ...(v ? ['value'] : [])], [str(op), str(pointer(p)), ...(v ? [clone(v)] : [])])));
  }

  /* Make one side match the other at this difference. to: 'l' or 'r'. Returns that side's new root. */
  function take(result, d, to) {
    const src = to === 'r' ? d.l : d.r, dst = to === 'r' ? d.r : d.l, top = to === 'r' ? result.root.r : result.root.l;
    if (!d.up) return clone(src);
    const box = to === 'r' ? d.up.r : d.up.l;
    if (dst) {
      const i = box.v.indexOf(dst);
      if (src) { box.v[i] = clone(src); box.v[i].p = box; }
      else { box.v.splice(i, 1); if (box.k) box.k.splice(i, 1); }
    } else {
      const i = to === 'r' ? d.ri : d.li, n = clone(src);
      n.p = box; box.v.splice(i, 0, n);
      if (box.k) box.k.splice(i, 0, to === 'r' ? d.lk : d.rk);
    }
    return top;
  }

  /* ---------- Changes to a whole document ---------- */

  const mapBox = (n, f) => isBox(n) ? f(n.t === 'object' ? obj([...n.k], n.v.map(c => mapBox(c, f))) : arr(n.v.map(c => mapBox(c, f)))) : clone(n);
  function sortKeys(n, down = false) {
    return mapBox(n, m => {
      if (m.t === 'array') return m;
      const o = m.k.map((k, i) => [k, m.v[i]]).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }) * (down ? -1 : 1));
      return obj(o.map(x => x[0]), o.map(x => x[1]));
    });
  }
  const keep = (n, ok) => mapBox(n, m => {
    const on = m.v.map(ok);
    return m.t === 'object' ? obj(m.k.filter((_, i) => on[i]), m.v.filter((_, i) => on[i])) : arr(m.v.filter((_, i) => on[i]));
  });
  const dropNulls = n => keep(n, c => c.t !== 'null');
  const dropEmpty = n => keep(n, c => c.t !== 'null' && !(c.t === 'string' && !c.s) && !(isBox(c) && !c.v.length));
  const mapKeys = (n, f) => mapBox(n, m => m.t === 'object' ? obj(m.k.map(f), m.v) : m);
  const words = k => k.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[\s_\-.]+/).filter(Boolean);
  const camel = k => words(k).map((w, i) => i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()).join('') || k;
  const snake = k => words(k).map(w => w.toLowerCase()).join('_') || k;
  function flatten(n) {
    const k = [], v = [];
    (function go(m, p) {
      if (isBox(m) && m.v.length) m.v.forEach((c, i) => go(c, [...p, m.k ? m.k[i] : i]));
      else { k.push(jsPath(p)); v.push(clone(m)); }
    })(n, []);
    return isBox(n) && n.v.length ? obj(k, v) : clone(n);
  }
  function unflatten(n) {
    if (n.t !== 'object') throw new Error('Unflatten needs an object whose keys are paths.');
    let root = null;
    n.k.forEach((key, x) => {
      const p = [], re = /\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]|\.?([^.[\]]+)/y;
      while (re.lastIndex < key.length) {
        const m = re.exec(key);
        if (!m) { p.length = 0; p.push(key); break; }
        p.push(m[1] !== undefined ? +m[1] : m[2] !== undefined ? JSON.parse(m[2]) : m[3]);
      }
      if (!p.length) p.push(key);
      if (!root) root = typeof p[0] === 'number' ? arr() : obj();
      let at = root;
      p.forEach((s, i) => {
        const last = i === p.length - 1, fresh = () => last ? clone(n.v[x]) : typeof p[i + 1] === 'number' ? arr() : obj();
        let y;
        if (at.t === 'array') {
          if (typeof s !== 'number') throw new Error(`“${key}” uses the same path as both a list and an object.`);
          if (s > at.v.length + 100000) throw new Error(`The index in “${key}” is too large.`);
          while (at.v.length < s) at.v.push(Object.assign(nul(), { p: at }));
          y = s;
        } else { s = String(s); y = at.k.indexOf(s); if (y < 0) { y = at.k.length; at.k.push(s); } }
        if (last || !at.v[y] || at.v[y].t === 'null') { at.v[y] = fresh(); at.v[y].p = at; }
        at = at.v[y];
        if (!last && !isBox(at)) throw new Error(`“${key}” goes inside a value that isn’t a list or an object.`);
      });
    });
    return root || obj();
  }

  /* ---------- Other formats ---------- */

  const YAML_WORD = /^(true|false|null|yes|no|on|off|y|n|~)$/i;
  const yamlStr = s => /^[A-Za-z_/][\w /.@+-]*$/.test(s) && !/\s$/.test(s) && !YAML_WORD.test(s) ? s : JSON.stringify(s);
  function yaml(n, pad = '') {
    if (!isBox(n)) return n.t === 'string' ? yamlStr(n.s) : lit(n);
    if (!n.v.length) return n.t === 'object' ? '{}' : '[]';
    return n.v.map((c, i) => {
      const deep = isBox(c) && c.v.length;
      if (n.t === 'object') return pad + yamlStr(n.k[i]) + ':' + (deep ? '\n' + yaml(c, pad + '  ') : ' ' + yaml(c));
      return pad + '- ' + (deep ? yaml(c, pad + '  ').slice(pad.length + 2) : yaml(c));
    }).join('\n');
  }

  /* Rows and columns for a list; nested objects become dotted columns. */
  function grid(n) {
    const rows = n.t === 'array' ? n.v : [n], cols = new Map(), data = [];
    for (const r of rows) {
      const line = new Map();
      (function go(m, p) {
        if (m.t === 'object' && m.v.length) m.v.forEach((c, i) => go(c, p ? p + '.' + m.k[i] : m.k[i]));
        else { const c = p || 'value'; if (!cols.has(c)) cols.set(c, cols.size); line.set(c, m.t === 'string' ? m.s : m.t === 'null' ? '' : isBox(m) ? print(m, '') : lit(m)); }
      })(r, '');
      data.push(line);
    }
    const heads = [...cols.keys()];
    return [heads, ...data.map(l => heads.map(h => l.get(h) ?? ''))];
  }
  function csv(n, sep = ',') {
    const q = s => s.includes(sep) || /["\r\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s;
    return grid(n).map(r => r.map(q).join(sep)).join('\n');
  }
  function markdown(n) {
    const [h, ...rows] = grid(n), line = r => '| ' + r.map(s => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')).join(' | ') + ' |';
    return [line(h), line(h.map(() => '---')), ...rows.map(line)].join('\n');
  }

  function xml(n, name = 'root') {
    const e = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const go = (m, tag, pad) => {
      const ok = /^(?!xml)[A-Za-z_][\w.-]*$/i.test(tag), open = ok ? tag : `item name="${e(tag)}"`, close = ok ? tag : 'item';
      if (m.t === 'null' || isBox(m) && !m.v.length) return `${pad}<${open}/>`;
      if (!isBox(m)) return `${pad}<${open}>${e(m.t === 'string' ? m.s : lit(m))}</${close}>`;
      return `${pad}<${open}>\n${m.v.map((c, i) => go(c, m.k ? m.k[i] : 'item', pad + '  ')).join('\n')}\n${pad}</${close}>`;
    };
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + go(n, name, '');
  }

  function code(n, py, pad = '') {
    if (!isBox(n)) return py ? n.t === 'null' ? 'None' : n.t === 'boolean' ? (n.yes ? 'True' : 'False') : lit(n)
      : n.t === 'number' && /^-?\d+$/.test(n.raw) && !Number.isSafeInteger(+n.raw) ? n.raw + 'n' : lit(n);
    const [a, b] = n.t === 'object' ? '{}' : '[]';
    if (!n.v.length) return a + b;
    const step = pad + (py ? '    ' : '  ');
    return a + '\n' + n.v.map((c, i) => step + (n.k ? (!py && /^[A-Za-z_$][\w$]*$/.test(n.k[i]) && n.k[i] !== '__proto__' ? n.k[i] : !py && n.k[i] === '__proto__' ? '["__proto__"]' : JSON.stringify(n.k[i])) + ': ' : '') + code(c, py, step)).join(',\n') + '\n' + pad + b;
  }

  /* What a set of sample values has in common; feeds TypeScript and JSON Schema. */
  function shape(nodes) {
    const s = { kinds: new Set(), props: new Map(), objects: 0, items: null, whole: true };
    const items = [];
    for (const n of nodes) {
      s.kinds.add(n.t);
      if (n.t === 'number' && !/^-?\d+$/.test(n.raw)) s.whole = false;
      if (n.t === 'array') items.push(...n.v);
      if (n.t === 'object') { s.objects++; new Map(n.k.map((k, i) => [k, n.v[i]])).forEach((v, k) => { if (!s.props.has(k)) s.props.set(k, []); s.props.get(k).push(v); }); }
    }
    s.items = items.length ? shape(items) : null;
    s.props.forEach((v, k) => s.props.set(k, { shape: shape(v), always: v.length === s.objects }));
    return s;
  }
  function typescript(root, name = 'Root') {
    const out = [], used = new Set(), known = new Map();
    const title = k => { let t = words(k.replace(/[^\w$]+/g, ' ')).map(w => w[0].toUpperCase() + w.slice(1)).join('') || 'Item'; if (/^\d/.test(t)) t = '_' + t; return t; };
    const single = k => /ies$/.test(k) ? k.replace(/ies$/, 'y') : /[^s]s$/.test(k) ? k.slice(0, -1) : k + 'Item';
    const type = (s, k) => [...s.kinds].map(t => {
      if (t === 'array') { const x = s.items ? type(s.items, single(k)) : 'unknown'; return /[ |]/.test(x) ? `(${x})[]` : x + '[]'; }
      if (t !== 'object') return t;
      if (!s.props.size) return 'Record<string, unknown>';
      const at = out.push('') - 1, body = [...s.props].map(([p, v]) => `  ${/^[A-Za-z_$][\w$]*$/.test(p) ? p : JSON.stringify(p)}${v.always ? '' : '?'}: ${type(v.shape, p)};`).join('\n');
      if (known.has(body)) { out[at] = null; return known.get(body); }
      let id = title(k), i = 2; while (used.has(id)) id = title(k) + i++;
      used.add(id); known.set(body, id); out[at] = `export interface ${id} {\n${body}\n}`;
      return id;
    }).join(' | ');
    const s = shape([root]), t = type(s, name);
    return [...(root.t === 'object' && s.props.size ? [] : [`export type ${used.has('Root') ? 'Document' : 'Root'} = ${t};`]), ...out.filter(Boolean)].join('\n\n');
  }
  function schema(root) {
    const go = s => {
      const kinds = [...s.kinds].map(k => k === 'number' && s.whole ? 'integer' : k), o = { type: kinds.length === 1 ? kinds[0] : kinds };
      if (s.kinds.has('object')) {
        // Built as nodes so that a key such as __proto__ stays an ordinary key.
        o.properties = obj([...s.props.keys()], [...s.props.values()].map(p => go(p.shape)));
        o.required = [...s.props].filter(([, p]) => p.always).map(([k]) => k);
      }
      if (s.kinds.has('array') && s.items) o.items = go(s.items);
      return obj(Object.keys(o), Object.values(o).map(x => x && x.t && 'p' in x ? x : from(x)));
    };
    const r = go(shape([root]));
    return own(Object.assign(r, { k: ['$schema', ...r.k], v: [str('https://json-schema.org/draft/2020-12/schema'), ...r.v] }));
  }

  return { parse, repair, print, lit, clone, from, measure, isBox, own, str, num, bool, nul, obj, arr, segs, jsonPath, jsPath, pointer, prune,
    query, diff, patch, take, normNum, sortKeys, dropNulls, dropEmpty, mapKeys, camel, snake, flatten, unflatten,
    yaml, csv, markdown, xml, code, typescript, schema, JsonError };
})();
if (typeof module !== 'undefined') module.exports = J;
