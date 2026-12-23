/* Interface. The JSON work itself is in core.js. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const { isBox, print, lit } = J;
const MAC = /Mac|iP(hone|ad)/.test(navigator.platform), MOD = MAC ? '⌘' : 'Ctrl+';
const HOSTED = !!window.claude || /(^|\.)claude(usercontent)?\.(ai|com)$/.test(location.hostname); // inside a claude.ai artifact: no outside requests, saves go through claude.use
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const bytes = n => n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const later = (f, ms) => { let t; const g = (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), typeof ms === 'function' ? ms() : ms); }; g.stop = () => clearTimeout(t); return g; };
const cssPx = v => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v));
let RH = cssPx('--rh');

const ICON = {
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', undo: 'M8 5L3 10l5 5M3 10h11a6 6 0 010 12h-3', redo: 'M16 5l5 5-5 5M21 10H10a6 6 0 000 12h3',
  copy: 'M9 9h11v12H9zM15 9V3H4v12h5', save: 'M12 3v12M7 11l5 5 5-5M4 21h16', clear: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  expand: 'M7 8l5-5 5 5M7 16l5 5 5-5M4 12h16', collapse: 'M7 3l5 5 5-5M7 21l5-5 5 5M4 12h16', swap: 'M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7', tune: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
function dress(root) { for (const b of root.querySelectorAll('[data-ic]')) { b.innerHTML = icon(b.dataset.ic); b.setAttribute('aria-label', b.title.replace(/ \(.*/, '')); } }

/* ---------- Settings, saving, clipboard ---------- */

const store = (area, key, val) => { try { if (val === undefined) return JSON.parse(window[area].getItem(key)); window[area].setItem(key, JSON.stringify(val)); } catch { return null; } };
const prefs = Object.assign({ indent: '  ', arrays: 'align', key: 'id', ignore: '', ignoreCase: false, ignoreSpace: false, loose: false, only: false, one: false, shut: false, vx: null, cx: null, cy: null }, store('localStorage', 'json-prefs'));
const savePrefs = () => store('localStorage', 'json-prefs', prefs);

let toastTimer;
function toast(text, action) {
  const t = $('toast');
  t.textContent = text;
  if (action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action[0]; b.onclick = () => { t.className = ''; action[1](); }; t.append(b); }
  t.className = 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.className = '', action ? 6000 : 2600);
}
async function copy(text, what) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const at = document.activeElement, a = document.createElement('textarea');
    a.value = text; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select();
    try { ok = document.execCommand('copy'); } catch { /* reported below */ }
    a.remove(); at?.focus?.({ preventScroll: true });
  }
  toast(ok ? `Copied ${what} (${bytes(new Blob([text]).size)})` : 'The browser blocked copying. Select the text and copy it by hand.');
  return ok;
}
let saver = null;
const canSave = () => !HOSTED || !!saver;
async function save(name, text) {
  if (!text) return toast('There is nothing to save yet.');
  if (HOSTED) {
    if (!/\.(json|csv|txt|md)$/.test(name)) name += '.txt';
    try { await saver.save({ filename: name, data: text }); } catch (e) { if (e?.code !== 'declined') toast('This file couldn’t be saved here. Use Copy instead.'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const showSaves = () => document.querySelectorAll('[data-save]').forEach(b => b.hidden = !canSave());

/* ---------- Menus and dialogs ---------- */

/* items: '-' | 'Heading' | [label, action, {key, risk, check, off}] | {pack:[[label, action]…]} | {field, value, set} */
let menuBack = null, menuFrom = null;
function menu(at, items) {
  const m = $('menu'), el = at instanceof Element;
  if (el && !m.hidden && menuFrom === at) return shutMenu();
  menuBack = document.activeElement; menuFrom = el ? at : null;
  m.textContent = '';
  const button = ([label, run, o = {}]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', o.check === undefined ? 'menuitem' : 'menuitemcheckbox'); b.textContent = label;
    if (o.check !== undefined) b.setAttribute('aria-checked', o.check);
    if (o.key) { const s = document.createElement('span'); s.textContent = o.key; b.append(s); }
    if (o.risk) b.className = 'risk';
    b.disabled = !!o.off;
    b.onclick = () => { if (o.check === undefined) shutMenu(); else b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'); run(); };
    return b;
  };
  for (const it of items.filter(Boolean)) {
    if (it === '-') m.append(document.createElement('hr'));
    else if (typeof it === 'string') { const h = document.createElement('h3'); h.textContent = it; m.append(h); }
    else if (it.pack) { const d = document.createElement('div'); d.className = 'pack'; d.append(...it.pack.map(button)); m.append(d); }
    else if (it.field) { const l = document.createElement('label'), i = document.createElement('input'); l.textContent = it.field; i.value = it.value; i.placeholder = it.hint || ''; i.id = it.id; i.spellcheck = false; i.oninput = () => it.set(i.value); l.append(i); m.append(l); }
    else m.append(button(it));
  }
  m.hidden = false;
  const r = el ? at.getBoundingClientRect() : { left: at.x, bottom: at.y, top: at.y }, w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  m.style.top = Math.max(8, r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, Math.min(r.top - h - 4 > 8 && el ? r.top - h - 4 : innerHeight - h - 8)) : r.bottom + 4) + 'px';
  m.querySelector('button:not(:disabled),input')?.focus({ preventScroll: true });
}
function shutMenu(back = true) { if ($('menu').hidden) return; $('menu').hidden = true; if (back) menuBack?.focus?.({ preventScroll: true }); }
addEventListener('pointerdown', e => { if (!$('menu').hidden && !$('menu').contains(e.target) && !(menuFrom && menuFrom.contains(e.target))) shutMenu(false); }, true);
addEventListener('blur', () => shutMenu(false));
$('menu').addEventListener('keydown', e => {
  const all = [...$('menu').querySelectorAll('button:not(:disabled),input')], i = all.indexOf(document.activeElement);
  if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); shutMenu(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); }
  e.stopPropagation();
});

/* fields: [{id, label, value, big}]; check(values) may throw to keep the dialog open. */
function ask(title, fields, ok, check, html = '') {
  const d = $('ask'), f = d.firstElementChild;
  f.innerHTML = `<h2>${esc(title)}</h2>${html}${fields.map(x => `<label>${esc(x.label)}${x.big ? `<textarea id="f-${x.id}" spellcheck="false"></textarea>` : `<input id="f-${x.id}" spellcheck="false" autocomplete="off" autocapitalize="off">`}</label>`).join('')}
    <p class="oops" role="alert" hidden></p><div class="acts">${ok ? '<button type="button" value="no">Cancel</button>' : ''}<button type="submit" class="go">${esc(ok || 'Close')}</button></div>`;
  for (const x of fields) $('f-' + x.id).value = x.value ?? '';
  f.querySelector('[value=no]')?.addEventListener('click', () => d.close());
  f.onsubmit = async e => {
    e.preventDefault();
    if (!check) return d.close();
    try { await check(Object.fromEntries(fields.map(x => [x.id, $('f-' + x.id).value]))); d.close(); }
    catch (err) { const p = f.querySelector('.oops'); p.textContent = err.message; p.hidden = false; }
  };
  f.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) f.requestSubmit(); };
  d.showModal();
  if (fields[0]) { const i = $('f-' + fields[0].id); i.focus(); i.select(); }
}

/* ---------- Text editor ---------- */

const TOKEN = /("(?:[^"\\]|\\.)*"?)(\s*:)?|(-?\d[\d.eE+-]*)|\b(true|false)\b|\b(null)\b/g;
function tint(line) {
  let out = '', at = 0;
  for (const m of line.matchAll(TOKEN)) {
    out += esc(line.slice(at, m.index));
    const [c, s] = m[1] !== undefined ? [m[2] !== undefined ? 'k' : 'str', m[1]] : m[3] ? ['num', m[3]] : m[4] ? ['boo', m[4]] : ['nul', m[5]];
    out += `<span class="${c}">${esc(s)}</span>${m[2] ? esc(m[2]) : ''}`;
    at = m.index + m[0].length;
  }
  return out + esc(line.slice(at));
}

class Editor {
  constructor(host, { id, label, hint, onchange, onpick }) {
    Object.assign(this, { onchange, text: '', starts: [0], past: [''], at: 0, band: null, bad: -1, host });
    host.insertAdjacentHTML('beforeend', `<div class="ed"><div class="ln" aria-hidden="true"><div></div></div><div class="code"><div class="hl" aria-hidden="true"><div></div></div><textarea id="${id}" aria-label="${label}" placeholder="${esc(hint)}" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div></div>`);
    this.box = host.querySelector('.ed'); this.ta = host.querySelector('textarea');
    this.nums = host.querySelector('.ln'); this.hl = host.querySelector('.hl > div');
    this.ta.addEventListener('input', () => { this.read(); this.keep(); this.wait(); });
    this.ta.addEventListener('scroll', () => this.paint());
    this.ta.addEventListener('click', () => { if (this.ta.selectionStart === this.ta.selectionEnd) onpick?.(this.ta.selectionStart); });
    this.ta.addEventListener('keydown', e => {
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); this.step(e.shiftKey ? 1 : -1); }
      else if (mod && k === 'y') { e.preventDefault(); this.step(1); }
    });
    const ro = this.ro = new ResizeObserver(() => this.paint()); ro.observe(this.box);
    this.keep = later(() => this.commit(), 400);
    this.wait = later(() => this.onchange(), () => this.text.length > 5e5 ? 600 : 160);
  }
  read() {
    const t = this.text = this.ta.value, s = [0];
    let wide = 0;
    for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) { wide = Math.max(wide, i - s[s.length - 1]); s.push(i + 1); }
    this.starts = s; this.band = null; this.bad = -1;
    this.box.classList.toggle('plain', Math.max(wide, t.length - s[s.length - 1]) > 5000);
    this.paint();
  }
  commit() {
    this.keep.stop();
    if (this.text === this.past[this.at]) return;
    this.past.length = ++this.at; this.past.push(this.text);
    let room = 4e7; for (let i = this.past.length - 1; i >= 0; i--) if ((room -= this.past[i].length) < 0 || this.past.length - i > 200) { this.past.splice(0, i); this.at -= i; break; }
    this.onhistory?.();
  }
  /* quiet: the caller already holds the parsed result. */
  set(text, quiet) { this.commit(); this.ta.value = text; this.read(); this.commit(); this.wait.stop(); if (!quiet) this.onchange(); }
  step(n) {
    this.commit();
    $('toast').className = '';
    if (this.past[this.at + n] === undefined) return;
    this.at += n; const y = this.ta.scrollTop; this.ta.value = this.past[this.at]; this.read(); this.ta.scrollTop = y; this.wait.stop(); this.onhistory?.(); this.onchange();
  }
  lineOf(off) { let a = 0, b = this.starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.starts[m] <= off) a = m; else b = m - 1; } return a; }
  mark(a, b, show) {
    this.band = [this.lineOf(a), this.lineOf(Math.max(a, b - 1))];
    if (show) this.show(this.band[0]);
    this.paint();
  }
  show(line) { const lh = this.lh || 20, h = this.ta.clientHeight, y = line * lh; if (y < this.ta.scrollTop || y > this.ta.scrollTop + h - lh * 2) this.ta.scrollTop = Math.max(0, y - h / 3); }
  goto(off) { this.ta.focus({ preventScroll: true }); this.ta.setSelectionRange(off, Math.min(off + 1, this.text.length)); this.show(this.lineOf(off)); const c = off - this.starts[this.lineOf(off)]; this.ta.scrollLeft = c > 60 ? (c - 30) * 8 : 0; }
  paint() {
    const h = this.box.clientHeight; if (!h) return;
    const lh = this.lh = parseFloat(getComputedStyle(this.box).lineHeight), top = this.ta.scrollTop - 8, n = this.starts.length;
    const a = Math.max(0, Math.floor(top / lh)), b = Math.min(n, a + Math.ceil(h / lh) + 2), plain = this.box.classList.contains('plain');
    let nums = '', code = '';
    for (let i = a; i < b; i++) {
      const cls = i === this.bad ? ' class="err"' : this.band && i >= this.band[0] && i <= this.band[1] ? ' class="on"' : '';
      nums += `<div${cls}>${i + 1}</div>`;
      code += `<p${cls}>${plain ? '' : tint(this.text.slice(this.starts[i], i + 1 < n ? this.starts[i + 1] - 1 : undefined))}</p>`;
    }
    const y = a * lh - top;
    this.nums.style.width = String(n).length + 3 + 'ch';
    this.nums.firstChild.innerHTML = nums; this.nums.firstChild.style.transform = `translateY(${y}px)`;
    this.hl.innerHTML = code; this.hl.style.transform = `translate(${-this.ta.scrollLeft}px,${y}px)`;
  }
}

/* An editor with its toolbar and status line. doc: {ed, root, err, count, dups} */
function textPane(host, o) {
  const doc = { root: null, err: null, name: o.name };
  host.innerHTML = `<div class="bar">${o.title ? `<b>${o.title}</b>` : ''}<button type="button" data-do="open" aria-haspopup="menu">Open</button><button type="button" data-do="format">Format</button><button type="button" data-do="minify">Minify</button><button type="button" data-do="change" aria-haspopup="menu">Transform</button>
    <span class="icons"><button type="button" class="ic" data-do="undo" data-ic="undo" title="Undo (${MOD}Z)"></button><button type="button" class="ic" data-do="redo" data-ic="redo" title="Redo"></button><button type="button" class="ic" data-do="copy" data-ic="copy" title="Copy all text"></button><button type="button" class="ic" data-do="save" data-save data-ic="save" title="Download"></button><button type="button" class="ic" data-do="clear" data-ic="clear" title="Clear"></button></span></div>`;
  const ed = doc.ed = new Editor(host, { id: o.id, label: o.label, hint: 'Paste JSON here, or drop a file', onchange: () => { read(); o.onchange(doc); }, onpick: o.onpick });
  host.insertAdjacentHTML('beforeend', `<div class="foot"><span class="note"></span><button type="button" data-do="goto" hidden>Show</button><button type="button" data-do="repair" class="go" hidden>Repair</button><select data-indent aria-label="Indentation"><option value="  ">2 spaces</option><option value="    ">4 spaces</option><option value="&#9;">Tab</option></select></div>`);
  dress(host);
  const btn = k => host.querySelector(`[data-do=${k}]`), note = host.querySelector('.note');
  const history = ed.onhistory = () => { btn('undo').disabled = !ed.at; btn('redo').disabled = ed.at >= ed.past.length - 1; };

  function read() {
    const empty = !ed.text.trim();
    doc.err = null;
    if (empty) Object.assign(doc, { root: null, count: 0, dups: [] });
    else try { const r = J.parse(ed.text); Object.assign(doc, { root: r.root, count: r.count, dups: r.dups }); } catch (e) { doc.err = e; }
    status(); keepDocs();
  }
  function status() {
    const e = doc.err;
    note.className = 'note' + (e ? ' bad' : '');
    btn('goto').hidden = btn('repair').hidden = !e;
    ed.bad = e ? e.line - 1 : -1; if (e) ed.band = null; ed.paint();
    if (e) { note.innerHTML = `<b>Line ${e.line}, column ${e.col}.</b> `; note.append(e.message); }
    else if (!doc.root) note.textContent = 'Your JSON stays in this browser.';
    else {
      note.textContent = `Valid. ${bytes(new Blob([ed.text]).size)}, ${plural(doc.count, 'value')}, ${plural(J.measure(doc.root).depth, 'level')} deep`;
      if (doc.dups.length) { const d = doc.dups[0]; note.append(`. The key “${d.key.slice(0, 40)}” is repeated on line ${ed.lineOf(d.at) + 1}` + (doc.dups.length > 1 ? `, and ${doc.dups.length - 1} more` : '')); }
    }
  }
  doc.status = status;
  /* Put a changed document back as text without parsing it again. */
  doc.put = (root, quiet) => { doc.root = root; doc.err = null; ed.set(print(root, prefs.indent, true), true); doc.count = J.measure(root).nodes; doc.dups = []; status(); keepDocs(); if (!quiet) o.onchange(doc); };
  const need = f => () => { if (!doc.root || doc.err) return toast(doc.err ? 'Fix the error first, or use Repair.' : 'Paste some JSON first.'); try { f(); } catch (e) { toast(e.message); } };
  const turn = (f, done) => need(() => { doc.put(f(doc.root)); toast(done, ['Undo', () => ed.step(-1)]); });
  doc.repair = () => {
    if (!ed.text.trim()) return toast('Paste some JSON first.');
    try { const r = J.repair(ed.text), n = [...r.notes.keys()]; doc.put(r.root); toast(n.length ? 'Repaired: ' + n.slice(0, 4).join(', ') + (n.length > 4 ? ' and more' : '') : 'Nothing needed repair', n.length ? ['Undo', () => ed.step(-1)] : null); }
    catch (e) { toast(e.message); }
  };
  doc.load = (text, name) => { ed.set(text); ed.ta.scrollTop = 0; if (name) toast(`Opened ${name}`); };
  const run = {
    open: b => menu(b, [['Open a file…', () => { $('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) f.text().then(t => doc.load(t, f.name), () => toast('That file couldn’t be read.')); }; $('file').click(); }],
      !HOSTED && ['Open a web address…', () => ask('Open a web address', [{ id: 'url', label: 'Address of the JSON' }], 'Open', async v => {
        let r; try { r = await fetch(v.url.trim()); } catch { throw new Error('That address didn’t answer, or it doesn’t let other sites read it. Open it in a tab and paste the JSON instead.'); }
        if (!r.ok) throw new Error(`That address answered with error ${r.status}.`);
        doc.load(await r.text());
      })], ['Load the sample', () => doc.load(o.sample)]]),
    format: need(() => doc.put(doc.root)),
    minify: need(() => { const t = print(doc.root, ''), was = ed.text.length; ed.set(t); toast(`Minified: ${bytes(was)} to ${bytes(t.length)}`); }),
    change: b => menu(b, [['Repair broken JSON', doc.repair], '-', ['Sort keys A to Z', turn(r => J.sortKeys(r), 'Sorted keys at every level')], ['Sort keys Z to A', turn(r => J.sortKeys(r, true), 'Sorted keys at every level')],
      '-', ['Remove nulls', turn(J.dropNulls, 'Removed nulls')], ['Remove nulls and empties', turn(J.dropEmpty, 'Removed nulls and empty values')],
      '-', ['Keys to camelCase', turn(r => J.mapKeys(r, J.camel), 'Renamed keys')], ['Keys to snake_case', turn(r => J.mapKeys(r, J.snake), 'Renamed keys')],
      '-', ['Flatten to paths', turn(J.flatten, 'Flattened')], ['Unflatten from paths', turn(J.unflatten, 'Unflattened')],
      '-', ['Escape into a string', need(() => { ed.set(JSON.stringify(ed.text)); toast('Escaped into one string', ['Undo', () => ed.step(-1)]); })],
      ['Unescape from a string', () => { const s = ed.text.trim(); let t = null; try { t = JSON.parse(s); } catch { try { t = JSON.parse('"' + s + '"'); } catch { /* reported below */ } } if (typeof t !== 'string') return toast('This text isn’t an escaped string.'); ed.set(t); }]]),
    undo: () => ed.step(-1), redo: () => ed.step(1),
    copy: () => ed.text ? copy(ed.text, 'all text') : toast('There is nothing to copy yet.'),
    save: () => save(o.name + '.json', ed.text),
    clear: () => { if (ed.text) { ed.set(''); toast('Cleared', ['Undo', () => ed.step(-1)]); } },
    goto: () => doc.err && ed.goto(doc.err.at), repair: doc.repair,
  };
  host.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) run[b.dataset.do](b); });
  host.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); host.classList.add('drop'); } });
  host.addEventListener('dragleave', e => { if (!host.contains(e.relatedTarget)) host.classList.remove('drop'); });
  host.addEventListener('drop', e => { host.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); f.text().then(t => doc.load(t, f.name)); } });
  history();
  return doc;
}
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

/* ---------- Long lists: only the rows in view exist ---------- */

class List {
  constructor(el, draw) {
    this.el = el; this.draw = draw; this.n = 0; this.from = this.to = -1;
    el.innerHTML = '<div class="size"><div class="win"></div></div>';
    this.size = el.firstChild; this.win = this.size.firstChild;
    el.addEventListener('scroll', () => { this.paint(); this.onscroll?.(); });
    this.ro = new ResizeObserver(() => this.paint()); this.ro.observe(el);
  }
  set(n) { this.n = n; this.size.style.height = n * RH + 'px'; this.paint(true); }
  paint(force) {
    const h = this.el.clientHeight; if (!h) return;
    const a = Math.max(0, Math.floor(this.el.scrollTop / RH) - 10), b = Math.min(this.n, a + Math.ceil(h / RH) + 20);
    if (!force && a === this.from && b === this.to) return;
    this.from = a; this.to = b;
    let s = ''; for (let i = a; i < b; i++) s += this.draw(i);
    this.win.style.transform = `translateY(${a * RH}px)`; this.win.innerHTML = s;
    this.onpaint?.();
  }
  show(i) { const y = i * RH, t = this.el.scrollTop, h = this.el.clientHeight; if (y < t || y > t + h - RH * 1.5) this.el.scrollTop = Math.max(0, y - h / 3); }
  rowAt(y) { const i = Math.floor((y - this.el.getBoundingClientRect().top + this.el.scrollTop) / RH); return i >= 0 && i < this.n ? i : -1; }
}

/* ---------- Showing values ---------- */

const CUT = 300;
function lightUp(s, re) {
  if (!re) return esc(s);
  let out = '', at = 0; re.lastIndex = 0;
  for (let m; (m = re.exec(s));) { if (!m[0]) { re.lastIndex++; continue; } out += esc(s.slice(at, m.index)) + `<mark>${esc(m[0])}</mark>`; at = re.lastIndex; }
  return out + esc(s.slice(at));
}
function valueHtml(n, re) {
  if (n.t === 'string') {
    const long = n.s.length > CUT, s = JSON.stringify(long ? n.s.slice(0, CUT) : n.s);
    let extra = '';
    if (/^https?:\/\/\S+$/.test(n.s)) extra = `<a href="${esc(n.s)}" target="_blank" rel="noopener noreferrer" title="Open this link" tabindex="-1">open</a>`;
    else if (/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(n.s)) extra = `<b class="sw" style="background:${n.s}"></b>`;
    return `<span class="v str"${long ? ` data-y="+${(n.s.length - CUT).toLocaleString()} characters"` : ''}>${lightUp(long ? s.slice(0, -1) : s, re)}</span>` + extra;
  }
  return `<span class="v ${{ number: 'num', boolean: 'boo', null: 'nul' }[n.t]}">${lightUp(lit(n), re)}</span>`;
}
const sizeOf = n => n.t === 'object' ? plural(n.v.length, 'key') : plural(n.v.length, 'item');
const brackets = n => n.t === 'object' ? '{}' : '[]';
function hintFor(n) {
  if (isBox(n)) return `${n.t === 'object' ? 'Object' : 'List'}, ${sizeOf(n)}`;
  if (n.t === 'string') { const d = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)$/.test(n.s) && new Date(n.s); return `Text, ${plural([...n.s].length, 'character')}` + (d && !isNaN(d) ? ` (${d.toLocaleString()})` : ''); }
  if (n.t === 'number') {
    const x = +n.raw, ms = /^\d{10}$/.test(n.raw) ? x * 1000 : /^\d{13}$/.test(n.raw) ? x : 0;
    return 'Number' + (ms ? ` (as a date: ${new Date(ms).toLocaleString()})` : /^-?\d+$/.test(n.raw) && !Number.isSafeInteger(x) ? ' (too big for JavaScript; kept exact here)' : '');
  }
  return n.t === 'null' ? 'Null' : 'True or false';
}
const nameOf = n => { if (!n.p) return 'the whole document'; const i = n.p.v.indexOf(n); return n.p.k ? n.p.k[i].slice(0, 40) || '""' : `item ${i}`; };

/* Every way to copy a node. */
const asText = {
  value: n => n.t === 'string' ? n.s : print(n, prefs.indent),
  json: n => print(n, prefs.indent), min: n => print(n, ''),
  yaml: n => J.yaml(n), csv: n => J.csv(n), js: n => J.code(n), python: n => J.code(n, true), string: n => JSON.stringify(print(n, '')),
};
const copyNode = (n, how, what) => copy(asText[how](n), what || nameOf(n));

/* Open levels from the top until about `room` rows are showing. */
function openSome(root, room) {
  let level = [root];
  while (level.length && room > 0) {
    const next = [];
    for (const n of level) if (isBox(n)) { n.open = room > 0; if (n.open) { room -= n.v.length + 1; for (const c of n.v) if (isBox(c)) next.push(c); } }
    level = next;
  }
}
/* After the text changes, keep what was open by matching keys and positions. */
function carryOpen(old, now) {
  if (!isBox(old) || !isBox(now)) return void openSome(now, 60);
  now.open = old.open;
  if (now.t !== old.t) return;
  const at = old.k && new Map(old.k.map((k, i) => [k, i]));
  now.v.forEach((c, i) => { if (!isBox(c)) return; const o = old.v[at ? at.get(now.k[i]) : i]; if (o) carryOpen(o, c); else openSome(c, 60); });
}

/* ---------- Viewer ---------- */

const V = { root: null, rows: [], where: null, sel: new Set(), cur: null, anchor: null, hits: [], hit: -1, re: null, keep: null, view: 'tree', table: null, sort: null, page: 0, fmt: 'yaml', whole: true };
const QO = { case: false, regex: false, keys: true, values: true, filter: false };

const SAMPLE = `{
  "order": "A-20418",
  "placed": "2026-11-30T09:42:00Z",
  "paid": true,
  "trackingId": 90071992547409931234,
  "customer": {
    "id": 3107,
    "name": "Mara Okafor",
    "email": "mara@example.com",
    "address": {
      "street": "14 Quay Road",
      "city": "Bristol",
      "geo": { "lat": 51.4490, "lng": -2.5974 }
    },
    "tags": ["wholesale", "newsletter"]
  },
  "items": [
    { "sku": "LMP-02", "title": "Desk lamp", "price": 48.50, "qty": 2, "color": "#0b5d63" },
    { "sku": "NTB-11", "title": "Dotted notebook", "price": 9.00, "qty": 10, "color": "#e8b04a" },
    { "sku": "PEN-07", "title": "Fountain pen", "price": 31.25, "qty": 1, "color": null }
  ],
  "receipt": "https://example.com/receipts/A-20418",
  "meta": "{\\"source\\":\\"web\\",\\"campaign\\":{\\"id\\":12,\\"name\\":\\"autumn\\"}}",
  "notes": null
}`;
const SAMPLE_B = `{
  "order": "A-20418",
  "placed": "2026-11-30T09:42:00Z",
  "paid": true,
  "trackingId": 90071992547409931235,
  "customer": {
    "id": 3107,
    "name": "Mara Okafor",
    "email": "mara.okafor@example.com",
    "address": {
      "street": "14 Quay Road",
      "city": "Bristol",
      "postcode": "BS1 4QS",
      "geo": { "lat": 51.449, "lng": -2.5974 }
    },
    "tags": ["wholesale"]
  },
  "items": [
    { "sku": "LMP-02", "title": "Desk lamp", "price": 45.00, "qty": 2, "color": "#0b5d63" },
    { "sku": "MUG-19", "title": "Enamel mug", "price": 12.75, "qty": 4, "color": "#ffffff" },
    { "sku": "NTB-11", "title": "Dotted notebook", "price": 9.00, "qty": 12, "color": "#e8b04a" },
    { "sku": "PEN-07", "title": "Fountain pen", "price": 31.25, "qty": 1, "color": null }
  ],
  "receipt": "https://example.com/receipts/A-20418",
  "meta": "{\\"source\\":\\"web\\",\\"campaign\\":{\\"id\\":12,\\"name\\":\\"autumn\\"}}",
  "status": "shipped"
}`;

const viewer = textPane($('pv'), { id: 'text-viewer', name: 'data', label: 'JSON text', sample: SAMPLE, onchange: gotText, onpick: off => {
  if (!V.root || viewer.err) return;
  let n = V.root;
  for (;;) { const c = isBox(n) && n.v.find(c => c.a <= off && off <= c.b); if (!c) break; n = c; }
  pick([n], n, { text: false });
} });
const tree = new List($('tree'), drawRow);

function gotText(doc) {
  if (!doc.err && doc.root !== V.root) {
    const old = V.root, path = V.cur && J.segs(V.cur), tpath = V.table && J.segs(V.table);
    V.root = doc.root;
    if (V.root) { if (old) carryOpen(old, V.root); else openSome(V.root, 1500); }
    V.cur = path && V.root ? find(path) : null; V.table = tpath && V.root ? find(tpath) : null;
    V.sel = new Set(V.cur ? [V.cur] : []); V.anchor = V.cur;
  }
  redraw();
}
function find(path) { let n = V.root; for (const s of path) { const c = isBox(n) && n.v[n.k ? n.k.lastIndexOf(s) : s]; if (!c) break; n = c; } return n; }

function redraw() {
  const bad = !!viewer.err;
  $('tree').classList.toggle('dim', bad);
  $('notice').hidden = !(bad && V.root);
  $('notice').textContent = 'The text has an error, so this shows the last version that was valid.';
  const blank = $('v-blank'); blank.hidden = !!V.root;
  if (!V.root) {
    blank.innerHTML = bad ? `<h2>This JSON has an error on line ${viewer.err.line}</h2><p></p><pre></pre><div class="acts"><button type="button" class="go" data-a="repair">Repair it</button><button type="button" data-a="goto">Show me where</button></div>`
      : '<h2>Paste JSON to see its structure</h2><p>Paste anywhere on this page, drop a file on the text pane, or start with the sample. Then click any line in the tree to copy it with everything inside it.</p><div class="acts"><button type="button" class="go" data-a="sample">Load the sample</button></div>';
    if (bad) { blank.querySelector('p').textContent = viewer.err.message; excerpt(blank.querySelector('pre'), viewer); }
  }
  search(false); build();
  if (V.view === 'table') drawTable(); if (V.view === 'convert') drawConvert();
  crumbs();
}
$('v-blank').addEventListener('click', e => { const a = e.target.dataset?.a; if (a === 'repair') viewer.repair(); if (a === 'goto') { showPane('viewer', 'a'); viewer.ed.goto(viewer.err.at); } if (a === 'sample') viewer.load(SAMPLE); });
function excerpt(pre, doc) {
  const { ed, err } = doc, l = err.line - 1, line = ed.text.slice(ed.starts[l], (ed.starts[l + 1] ?? ed.text.length + 1) - 1), c = err.col - 1, from = Math.max(0, c - 40);
  const s = line.slice(from, from + 90).replace(/\t/g, ' ');
  pre.textContent = s + '\n' + ' '.repeat(c - from); const b = document.createElement('b'); b.textContent = '▲'; pre.append(b);
}

/* rows: {n, d depth, i index in parent, last, end:true for the closing bracket} */
function build() {
  const rows = []; V.where = null;
  if (V.root) (function walk(n, d, i, last, free) {
    const box = isBox(n) && n.v.length > 0, forced = V.keep && !free && V.keep.has(n), open = box && (n.open || forced);
    rows.push({ n, d, i, last, open });
    if (!open) return;
    const inside = free || !V.keep || V.isHit.has(n), kids = n.v.length;
    for (let j = 0; j < kids; j++) if (inside || V.keep.has(n.v[j]) || V.isHit.has(n.v[j])) walk(n.v[j], d + 1, j, j === kids - 1, inside);
    rows.push({ n, d, i, last, end: true });
  })(V.root, 0, 0, true, !V.keep);
  V.rows = rows; hideFab(); tree.set(rows.length); $('tree').setAttribute('aria-activedescendant', '');
}
const rowOf = n => { if (!V.where) { V.where = new Map(); V.rows.forEach((r, i) => { if (!r.end) V.where.set(r.n, i); }); } return V.where.get(n) ?? -1; };
const isSel = n => { for (; n; n = n.p) if (V.sel.has(n)) return true; return false; };

function drawRow(i) {
  const r = V.rows[i], { n, d } = r, box = isBox(n), key = n.p && n.p.k ? n.p.k[r.i] : null;
  const cls = 'row' + (isSel(n) ? ' sel' : '') + (n === V.cur && !r.end ? ' cur' : '') + (V.hits[V.hit] === n && !r.end ? ' now' : '');
  const comma = r.last ? '' : ',';
  if (r.end) return `<div class="${cls}" style="--d:${d}" data-i="${i}" role="presentation">${brackets(n)[1]}${comma}</div>`;
  const hot = V.re && V.isHit.has(n) ? V.re : null, kids = box && n.v.length;
  let h = `<div class="${cls}" style="--d:${d}" id="r${i}" data-i="${i}" role="treeitem" aria-level="${d + 1}" aria-selected="${isSel(n)}"${kids ? ` aria-expanded="${r.open}"` : ''}>`;
  if (kids) h += `<button type="button" class="tw${r.open ? ' on' : ''}" tabindex="-1" aria-label="${r.open ? 'Collapse' : 'Expand'}"></button>`;
  if (key !== null) { const lk = JSON.stringify(key.length > CUT ? key.slice(0, CUT) : key); h += `<span class="k">${lightUp(lk, QO.keys ? hot : null)}</span>: `; }
  else if (n.p) h += `<span data-x="${r.i}"></span>`;
  if (!box) h += valueHtml(n, QO.values ? hot : null) + comma;
  else if (!kids) h += brackets(n) + comma;
  else if (r.open) h += `<span data-y="${sizeOf(n)}">${brackets(n)[0]}</span>`;
  else h += `<span data-y="${sizeOf(n)}">${brackets(n)[0]}…${brackets(n)[1]}${comma}</span>`;
  return h + '</div>';
}

/* Repaint selection by class only, so a text selection inside a row survives. */
function paintSel() {
  for (const el of tree.win.children) {
    const r = V.rows[el.dataset.i], on = isSel(r.n);
    el.classList.toggle('sel', on); el.classList.toggle('cur', r.n === V.cur && !r.end); el.classList.toggle('now', V.hits[V.hit] === r.n && !r.end);
    if (!r.end) el.setAttribute('aria-selected', on);
  }
  const at = V.cur ? rowOf(V.cur) : -1;
  $('tree').setAttribute('aria-activedescendant', at >= 0 ? 'r' + at : '');
}
function pick(nodes, cur, o = {}) {
  V.sel = new Set(nodes); V.cur = cur; if (!o.range) V.anchor = cur;
  if (o.show !== false && cur) { if (reveal(cur)) build(); tree.show(rowOf(cur)); }
  paintSel(); crumbs();
  if (o.text !== false && cur && !viewer.err && cur.b !== undefined) viewer.ed.mark(cur.a, cur.b, true);
  else viewer.ed.paint();
  if (V.view === 'convert' && !V.whole) drawConvert();
}
function reveal(n) { let changed = false; for (let p = n.p; p; p = p.p) if (!p.open) { p.open = true; changed = true; } return changed || rowOf(n) < 0; }
function pickRange(a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b), list = [];
  for (let i = lo; i <= hi; i++) if (!V.rows[i].end) list.push(V.rows[i].n);
  if (!list.length) return;
  pick(list, V.rows[b].end ? V.cur : V.rows[b].n, { range: true, show: false, text: false });
}
function crumbs() {
  const c = $('crumbs'), n = V.cur || V.root, many = topSel().length;
  c.textContent = '';
  $('copy-path').disabled = $('copy-sel').disabled = !n;
  if (!n) { $('info').textContent = ''; return; }
  const chain = []; for (let p = n; p; p = p.p) chain.unshift(p);
  for (const p of chain) { const b = document.createElement('button'); b.type = 'button'; b.textContent = p.p ? (p.p.k ? p.p.k[p.p.v.indexOf(p)] || '""' : `[${p.p.v.indexOf(p)}]`) : '$'; b.onclick = () => { if (V.view === 'table' && isBox(p)) openTable(p); pick([p], p); }; c.append(b); }
  c.scrollLeft = 1e6;
  $('info').textContent = many > 1 ? `${many.toLocaleString()} selected` : hintFor(n); $('info').title = $('info').textContent;
}
const topSel = () => [...V.sel].filter(n => !(n.p && isSel(n.p)));

/* The heart of it: copy whatever is selected, at any depth, as valid JSON. */
function copySel(how = 'value') {
  const top = topSel(), n = V.cur || V.root;
  if (!n) return;
  if (top.length > 1) copyNode(J.prune(top), how, `${plural(top.length, 'selected value')}`);
  else copyNode(top[0] || n, how);
  flash(top.length ? top : [n]);
}
function copyPair() {
  const top = topSel().filter(n => n.p && n.p.k);
  if (!top.length) return copySel('json');
  copy(top.map(n => JSON.stringify(n.p.k[n.p.v.indexOf(n)]) + ': ' + print(n, prefs.indent)).join(',\n'), top.length > 1 ? plural(top.length, 'pair') : `${nameOf(top[0])} with its key`);
  flash(top);
}
const copyPaths = (f, what) => { const l = topSel(), t = l.length ? l : [V.cur || V.root]; copy(t.map(n => f(J.segs(n))).join('\n') , t.length > 1 ? plural(t.length, 'path') : what); };
function flash(nodes) {
  const on = new Set(nodes), within = n => { for (; n; n = n.p) if (on.has(n)) return true; return false; };
  for (const el of tree.win.children) if (within(V.rows[el.dataset.i].n)) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 350); }
}
$('copy-sel').onclick = () => copySel();
$('copy-path').onclick = () => copyPaths(J.jsonPath, 'path');

/* Floating buttons on the row under the pointer */
let fabRow = -1;
function hideFab() { $('fab').hidden = true; fabRow = -1; }
function showFab(i) {
  if (i < 0 || !V.rows[i]) return hideFab();
  const f = $('fab');
  if (fabRow !== i) { fabRow = i; const n = V.rows[i].n; f.innerHTML = `<button type="button" data-f="copy" title="Copy ${esc(nameOf(n))}${isBox(n) ? ' and everything inside it' : ''}">Copy${isBox(n) ? ' ' + brackets(n) : ''}</button>${n.p ? '<button type="button" data-f="path" title="Copy the path">Path</button>' : ''}<button type="button" data-f="more" title="More ways to copy, and editing" aria-haspopup="false">More</button>`; }
  f.hidden = false;
  f.style.transform = `translateY(${i * RH - $('tree').scrollTop}px)`;
}
tree.onscroll = hideFab;
$('tree').addEventListener('pointermove', e => { if (!drag && e.pointerType === 'mouse') { const i = tree.rowAt(e.clientY); if (i !== fabRow || $('fab').hidden) showFab(i); } });
$('v-tree').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideFab(); });
$('fab').addEventListener('click', e => {
  const f = e.target.dataset.f, r = V.rows[fabRow]; if (!f || !r) return;
  if (!isSel(r.n) || f !== 'copy' && topSel().length < 2) pick([r.n], r.n, { show: false });
  // Inside a larger selection, the row's own button still copies just that row.
  if (f === 'copy') { copyNode(r.n, 'value'); flash([r.n]); }
  if (f === 'path') copyPaths(J.jsonPath, 'path');
  if (f === 'more') { const b = e.target.getBoundingClientRect(); nodeMenu({ x: b.left, y: b.bottom + 2 }); }
});

/* Pointer: click selects, drag selects a run of rows, text inside one row stays selectable. */
let drag = null;
$('tree').addEventListener('pointerdown', e => {
  if (e.button || e.target.closest('input,a')) return;
  const i = tree.rowAt(e.clientY); if (i < 0) return;
  const r = V.rows[i];
  if (e.target.closest('.tw')) return void toggle(r.n, !r.open, e.altKey);
  if (e.pointerType !== 'mouse') return;
  if (e.shiftKey && V.anchor) { e.preventDefault(); getSelection().removeAllRanges(); $('tree').focus({ preventScroll: true }); return pickRange(Math.max(0, rowOf(V.anchor)), i); }
  if (MAC ? e.metaKey : e.ctrlKey) { const s = new Set(V.sel); if (s.has(r.n)) s.delete(r.n); else s.add(r.n); return pick([...s], s.has(r.n) ? r.n : [...s].pop() || null, { show: false }); }
  if (!(V.sel.size === 1 && V.sel.has(r.n))) pick([r.n], r.n, { show: false });
  drag = { from: i, to: i, y: e.clientY };
});
addEventListener('pointermove', e => {
  if (!drag) return;
  if (!(e.buttons & 1)) return endDrag();
  drag.y = e.clientY;
  if (tree.rowAt(e.clientY) !== drag.from && !drag.on) { drag.on = true; $('tree').classList.add('dragging'); getSelection().removeAllRanges(); hideFab(); (function roll() { if (!drag) return; dragTo(); drag.raf = requestAnimationFrame(roll); })(); }
});
function dragTo() {
  const box = $('tree').getBoundingClientRect(), y = drag.y;
  if (y < box.top + 12) $('tree').scrollTop -= 8; else if (y > box.bottom - 12) $('tree').scrollTop += 8;
  const i = tree.rowAt(Math.max(box.top + 1, Math.min(box.bottom - 1, y))), to = i < 0 ? V.rows.length - 1 : i;
  if (to !== drag.to) { drag.to = to; pickRange(drag.from, to); }
}
function endDrag() { if (!drag) return; cancelAnimationFrame(drag.raf); $('tree').classList.remove('dragging'); drag = null; }
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
$('tree').addEventListener('click', e => {
  if (e.pointerType === 'mouse' || !e.pointerType || e.target.closest('.tw,input,a')) return;
  const i = tree.rowAt(e.clientY); if (i >= 0) { pick([V.rows[i].n], V.rows[i].n, { show: false }); showFab(i); }
});
$('tree').addEventListener('dblclick', e => {
  if (e.target.closest('.tw,input,a')) return;
  const r = V.rows[tree.rowAt(e.clientY)]; if (!r) return;
  if (e.target.closest('.k')) inline(r.n, true); else if (isBox(r.n) && r.n.v.length) toggle(r.n, !r.open); else if (!isBox(r.n)) inline(r.n);
});
$('tree').addEventListener('contextmenu', e => {
  if (e.target.closest('input,a') || String(getSelection())) return;
  const r = V.rows[tree.rowAt(e.clientY)]; if (!r) return;
  e.preventDefault();
  if (!isSel(r.n)) pick([r.n], r.n, { show: false });
  nodeMenu({ x: e.clientX, y: e.clientY });
});
function eachBox(n, f) { const s = [n]; while (s.length) { const m = s.pop(); if (isBox(m)) { f(m); for (const c of m.v) s.push(c); } } }
function toggle(n, open, deep) { if (deep) eachBox(n, m => m.open = open); else n.open = open; build(); paintSel(); }
function openLevels(k) { (function go(n, d) { if (isBox(n)) { n.open = d < k; n.v.forEach(c => go(c, d + 1)); } })(V.root, 0); build(); paintSel(); if (V.cur && rowOf(V.cur) >= 0) tree.show(rowOf(V.cur)); }
$('open-all').onclick = () => { if (!V.root) return; if (viewer.count > 8e5) { openSome(V.root, 8e5); build(); toast('This document is huge, so only the first 800,000 lines are open.'); } else toggle(V.root, true, true); };
$('shut-all').onclick = () => { if (V.root) { toggle(V.root, false, true); toggle(V.root, true); } };

$('tree').addEventListener('keydown', e => {
  if (e.target !== $('tree') || !V.root) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key, n = V.cur, i = n ? rowOf(n) : -1;
  const go = (j, by) => { while (V.rows[j] && V.rows[j].end) j += by; const r = V.rows[j]; if (!r) return; if (e.shiftKey) { pickRange(Math.max(0, rowOf(V.anchor)), j); tree.show(j); } else pick([r.n], r.n); };
  const act = {
    ArrowDown: () => go(i + 1, 1), ArrowUp: () => go(i - 1, -1), Home: () => go(0, 1), End: () => go(V.rows.length - 1, -1),
    PageDown: () => go(Math.min(V.rows.length - 1, i + 20), -1), PageUp: () => go(Math.max(0, i - 20), 1),
    ArrowRight: () => { if (n && isBox(n) && n.v.length) V.rows[i]?.open ? go(i + 1, 1) : toggle(n, true, e.altKey); },
    ArrowLeft: () => { if (!n) return; if (V.rows[i]?.open && n.open) toggle(n, false, e.altKey); else if (n.p) pick([n.p], n.p); },
    Enter: () => n && edit(n), F2: () => n && n.p?.k && inline(n, true), Delete: removeSel, Backspace: removeSel, Escape: () => n && pick([n], n),
  };
  if (mod && k.toLowerCase() === 'c') { if (e.shiftKey) { e.preventDefault(); copyPaths(J.jsonPath, 'path'); } else if (!String(getSelection())) { e.preventDefault(); copySel(); } }
  else if (mod && k.toLowerCase() === 'a') { e.preventDefault(); pick([V.root], V.root); }
  else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); if (n) duplicate(n); }
  else if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); if (n) shift(n, k === 'ArrowUp' ? -1 : 1); }
  else if (!mod && !e.altKey && /^[1-9]$/.test(k)) openLevels(+k);
  else if (act[k] && !mod) { e.preventDefault(); getSelection().removeAllRanges(); act[k](); }
});

function nodeMenu(at) {
  const n = V.cur, top = topSel(), many = top.length > 1; if (!n) return;
  const i = n.p ? n.p.v.indexOf(n) : 0, box = isBox(n), off = { off: !!viewer.err };
  menu(at, [
    many ? ['Copy selected as JSON', () => copySel('json'), { key: MOD + 'C' }] : ['Copy' + (n.t === 'string' ? ' text' : ''), () => copySel(), { key: MOD + 'C' }],
    n.t === 'string' && !many && ['Copy with quotes', () => copySel('json')],
    (many || box) && ['Copy minified', () => copySel('min')],
    n.p?.k && ['Copy with key', copyPair],
    !many && n.p?.k && ['Copy key', () => copy(n.p.k[i], 'key')],
    ['Copy path', () => copyPaths(J.jsonPath, 'path'), { key: MAC ? '⇧⌘C' : 'Ctrl+Shift+C' }],
    ['Copy path for code', () => copyPaths(J.jsPath, 'path')], ['Copy JSON Pointer', () => copyPaths(J.pointer, 'pointer')],
    'Copy as', { pack: [['YAML', 'yaml'], ['CSV', 'csv'], ['JavaScript', 'js'], ['Python', 'python'], ['Escaped string', 'string']].map(([l, f]) => [l, () => copySel(f)]) },
    '-',
    !many && [box ? 'Edit as JSON…' : 'Edit value', () => edit(n), { key: 'Enter', ...off }],
    !many && n.p?.k && ['Rename key', () => inline(n, true), { key: 'F2', ...off }],
    !many && box && [n.k ? 'Add a key…' : 'Add an item…', () => add(n), off],
    !many && n.p && ['Duplicate', () => duplicate(n), { key: MOD + 'D', ...off }],
    !many && n.p && n.p.v.length > 1 && ['Move up', () => shift(n, -1), { key: 'Alt ↑', off: off.off || !i }],
    !many && n.p && n.p.v.length > 1 && ['Move down', () => shift(n, 1), { key: 'Alt ↓', off: off.off || i === n.p.v.length - 1 }],
    !many && box && ['Sort keys here', () => swap(n, J.sortKeys(n), 'Sorted keys'), off],
    !many && n.t === 'string' && /^\s*[[{"]/.test(n.s) && ['Unpack JSON inside this text', () => unpack(n), off],
    !many && box && ['Pack into text', () => swap(n, J.str(print(n, '')), 'Packed into text'), off],
    ['Delete', removeSel, { key: 'Del', risk: true, ...off }],
    !many && '-',
    !many && box && ['Expand all inside', () => toggle(n, true, true)], !many && box && ['Collapse all inside', () => { toggle(n, false, true); }],
    !many && box && ['Open as a table', () => { openTable(n); setView('table'); }],
    !many && ['Compare: use as left', () => toCompare(n, A)], !many && ['Compare: use as right', () => toCompare(n, B)],
  ]);
}

/* ---------- Editing in the tree ---------- */

const locked = () => { if (viewer.err) toast('Fix the error in the text first, then edit here.'); return !!viewer.err; };
function edited(cur, msg) {
  viewer.put(V.root, true);
  pick(cur ? [cur] : [], cur, { show: false }); redraw();
  if (cur && reveal(cur)) build(); if (cur) tree.show(rowOf(cur));
  pick(cur ? [cur] : [], cur, { show: false });
  $('tree').focus({ preventScroll: true });
  if (msg) toast(msg, ['Undo', () => viewer.ed.step(-1)]);
}
function swap(n, m, msg) {
  if (locked()) return;
  if (isBox(m) && m.open === undefined) { if (isBox(n) && n !== m) carryOpen(n, m); else openSome(m, 200); }
  if (!n.p) { V.root = m; m.p = null; } else { n.p.v[n.p.v.indexOf(n)] = m; m.p = n.p; }
  if (V.table === n) V.table = m;
  edited(m, msg);
}
function removeSel() {
  if (locked()) return;
  const top = topSel().filter(n => n.p); if (!top.length) return;
  const p = top[0].p, at = p.v.indexOf(top[0]);
  for (const n of top) { const b = n.p, i = b.v.indexOf(n); b.v.splice(i, 1); if (b.k) b.k.splice(i, 1); }
  edited(p.v[Math.min(at, p.v.length - 1)] || p, top.length > 1 ? `Deleted ${top.length} values` : 'Deleted');
}
function duplicate(n) {
  if (locked() || !n.p) return;
  const p = n.p, i = p.v.indexOf(n), m = J.clone(n);
  m.p = p; carryOpen(n, m); p.v.splice(i + 1, 0, m);
  if (p.k) { let k = p.k[i] + ' copy', x = 2; while (p.k.includes(k)) k = `${p.k[i]} copy ${x++}`; p.k.splice(i + 1, 0, k); }
  edited(m, 'Duplicated');
}
function shift(n, by) {
  if (locked() || !n.p) return;
  const p = n.p, i = p.v.indexOf(n), j = i + by; if (j < 0 || j >= p.v.length) return;
  for (const l of [p.v, p.k]) if (l) [l[i], l[j]] = [l[j], l[i]];
  edited(n);
}
function unpack(n) { let r; try { r = J.parse(n.s).root; } catch (e) { return toast('That text isn’t valid JSON: ' + e.message); } swap(n, r, 'Unpacked'); }
/* Typed text becomes the JSON it spells, or plain text if it isn't JSON. */
const typed = s => {
  try { return J.parse(s).root; } catch { /* not JSON as it stands */ }
  // "say "hi"" : the outer quotes are the string's own, the inner ones just weren't escaped.
  if (/^"[^]*"$/.test(s) && s.length > 1) try { return J.str(JSON.parse('"' + s.slice(1, -1).replace(/\\.|"/g, m => m === '"' ? '\\"' : m) + '"')); } catch { return J.str(s.slice(1, -1)); }
  return J.str(s);
};
const strict = s => { try { return J.parse(s).root; } catch (e) { throw new Error(`Line ${e.line}, column ${e.col}: ${e.message}`); } };
function edit(n) {
  if (locked()) return;
  if (!isBox(n) && lit(n).length < 200) return inline(n);
  ask(`Edit ${nameOf(n)}`, [{ id: 'val', label: 'JSON', value: print(n, prefs.indent), big: true }], 'Save', v => swap(n, strict(v.val), 'Saved'));
}
function add(n) {
  const obj = !!n.k;
  ask(obj ? `Add a key to ${nameOf(n)}` : `Add an item to ${nameOf(n)}`, [...(obj ? [{ id: 'key', label: 'Key' }] : []), { id: 'val', label: 'Value: JSON, or plain text', value: '', big: true }], 'Add', v => {
    if (obj && n.k.includes(v.key)) throw new Error('This object already has that key.');
    const m = typed(v.val); m.p = n; n.v.push(m); if (obj) n.k.push(v.key); n.open = true; openSome(m, 60);
    edited(m, 'Added');
  });
}
function inline(n, key) {
  if (locked()) return;
  const i = rowOf(n); if (i < 0) return;
  tree.show(i); tree.paint(); hideFab();
  const row = tree.win.querySelector(`[data-i="${i}"]`), span = row?.querySelector(key ? '.k' : '.v'); if (!span) return;
  const at = key && n.p.v.indexOf(n), was = key ? n.p.k[at] : lit(n), box = document.createElement('input');
  box.className = 'inline'; box.value = was; box.spellcheck = false; box.setAttribute('aria-label', key ? 'Key' : 'Value');
  box.style.left = span.offsetLeft - 7 + 'px'; box.style.top = i * RH + 'px'; box.style.width = Math.max(160, Math.min(560, span.offsetWidth + 40)) + 'px';
  let done = false;
  const end = ok => {
    if (done) return; done = true; const s = box.value; box.remove(); $('tree').focus({ preventScroll: true });
    if (!ok || s === was) return;
    if (!key) return swap(n, typed(s));
    if (n.p.k.includes(s)) return toast('This object already has that key.');
    n.p.k[at] = s; edited(n);
  };
  box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
  box.onblur = () => end(true);
  tree.size.append(box); box.focus({ preventScroll: true });
  if (n.t === 'string' && !key) box.setSelectionRange(1, was.length - 1); else box.select();
}

/* ---------- Search ---------- */

V.isHit = new Set();
function search(jump) {
  const q = $('q').value, out = $('q-n');
  V.hits = []; V.re = null; V.keep = null; out.className = ''; out.textContent = '';
  if (q.trim() && V.root) try {
    if (q.trim()[0] === '$') V.hits = J.query(V.root, q);
    else {
      V.re = new RegExp(QO.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), QO.case ? 'g' : 'gi');
      const test = s => { V.re.lastIndex = 0; return V.re.test(s); };
      (function go(n, key) {
        if (QO.keys && key !== undefined && test(key) || QO.values && !isBox(n) && test(n.t === 'string' ? n.s : lit(n))) V.hits.push(n);
        if (isBox(n)) n.v.forEach((c, i) => go(c, n.k ? n.k[i] : undefined));
      })(V.root);
    }
    if (QO.filter) { V.keep = new Set(); for (const h of V.hits) for (let p = h.p; p && !V.keep.has(p); p = p.p) V.keep.add(p); }
    if (!V.hits.length) out.textContent = 'No matches';
  } catch (e) { out.className = 'bad'; out.textContent = e.message.replace(/^Invalid regular expression: /, ''); }
  V.isHit = new Set(V.hits);
  V.hit = Math.min(V.hit, V.hits.length - 1);
  if (V.hits.length) { if (jump || V.hit < 0) V.hit = 0; count(); }
  else V.hit = -1;
}
const count = () => $('q-n').textContent = `${(V.hit + 1).toLocaleString()} of ${V.hits.length.toLocaleString()}`;
function hop(by) { if (!V.hits.length) return; V.hit = (V.hit + by + V.hits.length) % V.hits.length; count(); if (V.view !== 'tree') setView('tree'); const n = V.hits[V.hit]; pick([n], n); }
const find1 = later(() => { search(true); build(); if (V.hits.length) hop(0); else paintSel(); }, 160);
$('q').addEventListener('input', find1);
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hop(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { $('q').value = ''; find1(); } });
$('q-next').onclick = () => hop(1); $('q-prev').onclick = () => hop(-1);
$('q-more').onclick = () => {
  const flip = k => () => { QO[k] = !QO[k]; search(true); build(); paintSel(); };
  menu($('q-more'), ['Search in', ['Keys', flip('keys'), { check: QO.keys }], ['Values', flip('values'), { check: QO.values }], '-', ['Match capital letters', flip('case'), { check: QO.case }], ['Regular expression', flip('regex'), { check: QO.regex }], ['Show only matches', flip('filter'), { check: QO.filter }],
    '-', ['Select all matches', () => { if (V.hits.length) { pick(V.hits, V.hits[0]); $('tree').focus(); } }, { off: !V.hits.length }], ['Copy matches as a list', () => copy(print(J.arr(V.hits.map(J.clone)), prefs.indent), plural(V.hits.length, 'match', 'matches')), { off: !V.hits.length }],
    'Path examples', ...['$..price', '$.items[0]', '$.items[?(@.qty > 1)].title'].map(p => [p, () => { $('q').value = p; find1(); }])]);
};

/* ---------- Table and Convert ---------- */

function setView(v) {
  V.view = v;
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === v);
  for (const x of ['tree', 'table', 'convert']) $('v-' + x).hidden = x !== v;
  if (v === 'tree') { build(); if (V.cur) { if (reveal(V.cur)) build(); tree.show(rowOf(V.cur)); } paintSel(); }
  if (v === 'table') { if (V.cur && V.cur !== V.root) openTable(isBox(V.cur) ? V.cur : V.cur.p); else drawTable(); }
  if (v === 'convert') drawConvert();
}
$('views').onclick = e => { if (e.target.dataset.view) setView(e.target.dataset.view); };
function openTable(n) { V.table = n; V.sort = null; V.page = 0; if (V.view === 'table') drawTable(); }
const PAGE = 200;
let cells = [];
/* Mark the picked cell or row, but not every cell when the whole table is picked. */
const inPick = x => { for (; x && x !== (V.table || V.root); x = x.p) if (V.sel.has(x)) return true; return false; };
function drawTable() {
  const host = $('v-table');
  let n = V.table || V.root;
  if (!n || !isBox(n)) { host.innerHTML = `<div class="tools">${n ? 'A single value has no table.' : 'Paste some JSON to see it as a table.'}</div>`; return; }
  const list = !n.k && n.v.length && n.v.filter(c => c.k).length >= n.v.length / 2;
  let cols = [], more = 0;
  if (list) { const s = new Set(); for (const r of n.v) if (r.k) for (const k of r.k) s.add(k); cols = [...s]; more = Math.max(0, cols.length - 80); cols.length = Math.min(cols.length, 80); }
  const heads = list ? cols : ['Value'], cell = (r, c) => list ? r.k ? r.v[r.k.lastIndexOf(cols[c])] : c ? undefined : r : r;
  const order = n.v.map((_, i) => i);
  if (V.sort) {
    const [c, up] = V.sort, val = i => { if (c < 0) return n.k ? n.k[i] : i; const x = cell(n.v[i], c); return !x || x.t === 'null' ? null : x.t === 'number' ? +x.raw : x.t === 'string' ? x.s : isBox(x) ? x.v.length : String(x.yes); };
    const vals = order.map(val);
    order.sort((a, b) => { const x = vals[a], y = vals[b]; if (x === null || y === null) return (x === null) - (y === null); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * (up ? 1 : -1); });
  }
  const pages = Math.ceil(order.length / PAGE); V.page = Math.max(0, Math.min(V.page, pages - 1));
  cells = [];
  const td = x => {
    if (!x) return '<td></td>';
    const i = cells.push(x) - 1;
    return `<td data-c="${i}"${inPick(x) ? ' class="sel"' : ''}>${isBox(x) ? x.v.length ? `<button type="button" data-into="${i}">${sizeOf(x)}</button>` : brackets(x) : x.t === 'string' ? `<span class="str">${esc(x.s.slice(0, CUT))}${x.s.length > CUT ? '…' : ''}</span>` : valueHtml(x)}</td>`;
  };
  const sortMark = c => V.sort && V.sort[0] === c ? V.sort[1] ? ' ↑' : ' ↓' : '', aria = c => V.sort && V.sort[0] === c ? ` aria-sort="${V.sort[1] ? 'ascending' : 'descending'}"` : '';
  const top = host.querySelector('.sheet')?.scrollTop || 0;
  host.innerHTML = `<div class="tools">${sizeOf(n)}${more ? `, first 80 of ${more + 80} columns` : ''}<i></i>${pages > 1 ? `<button type="button" data-t="prev"${V.page ? '' : ' disabled'}>Previous</button> ${V.page * PAGE + 1} to ${Math.min(order.length, (V.page + 1) * PAGE)} <button type="button" data-t="next"${V.page < pages - 1 ? '' : ' disabled'}>Next</button>` : ''}${n.p ? '<button type="button" data-t="up">Up a level</button>' : ''}<button type="button" data-t="tsv">Copy for a spreadsheet</button><button type="button" data-t="csv">Copy CSV</button><button type="button" data-t="md">Copy Markdown</button></div>
    <div class="sheet" tabindex="0" role="region" aria-label="Table">${order.length ? `<table><thead><tr><th class="x"${aria(-1)}><button type="button" data-s="-1">${n.k ? 'Key' : '#'}${sortMark(-1)}</button></th>${heads.map((h, c) => `<th${aria(c)}><button type="button" data-s="${c}">${esc(h)}${sortMark(c)}</button></th>`).join('')}</tr></thead><tbody>${order.slice(V.page * PAGE, (V.page + 1) * PAGE).map(i => `<tr><td class="x" data-c="${cells.push(n.v[i]) - 1}">${n.k ? `<span class="k">${esc(n.k[i])}</span>` : i}</td>${heads.map((_, c) => td(cell(n.v[i], c))).join('')}</tr>`).join('')}</tbody></table>` : '<div class="tools">Nothing in here.</div>'}</div>`;
  host.querySelector('.sheet').scrollTop = top;
}
$('v-table').addEventListener('click', e => {
  const d = e.target.closest('button')?.dataset || {}, n = V.table || V.root;
  if (d.into) { const x = cells[d.into]; openTable(x); return pick([x], x, { show: false }); }
  if (d.s) { const c = +d.s; V.sort = V.sort && V.sort[0] === c ? V.sort[1] ? [c, false] : null : [c, true]; return drawTable(); }
  if (d.t === 'up') { openTable(n.p); return pick([n.p], n.p, { show: false }); }
  if (d.t === 'next' || d.t === 'prev') { V.page += d.t === 'next' ? 1 : -1; $('v-table').querySelector('.sheet').scrollTop = 0; return drawTable(); }
  if (d.t) return copy(d.t === 'md' ? J.markdown(n) : J.csv(n, d.t === 'tsv' ? '\t' : ','), `${nameOf(n)} as a table`);
  const c = e.target.closest('td')?.dataset.c;
  if (c && !String(getSelection())) { const x = cells[c]; pick([x], x, { show: false }); for (const t of $('v-table').querySelectorAll('td')) t.classList.toggle('sel', !!t.dataset.c && inPick(cells[t.dataset.c])); }
});
$('v-table').addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && !String(getSelection())) { e.preventDefault(); copySel(); } });

const FMT = { yaml: ['YAML', 'yaml', n => J.yaml(n)], csv: ['CSV', 'csv', n => J.csv(n)], xml: ['XML', 'xml', n => J.xml(n)], ts: ['TypeScript', 'ts', n => J.typescript(n)], schema: ['JSON Schema', 'json', n => print(J.schema(n), prefs.indent)], js: ['JavaScript', 'js', n => J.code(n)], py: ['Python', 'py', n => J.code(n, true)], md: ['Markdown table', 'md', n => J.markdown(n)] };
function drawConvert() {
  const host = $('v-convert'), n = V.whole ? V.root : V.cur || V.root;
  if (!host.firstChild) {
    host.innerHTML = `<div class="tools"><div class="pack chips">${Object.entries(FMT).map(([k, f]) => `<button type="button" data-fmt="${k}">${f[0]}</button>`).join('')}</div><i></i><label class="pick">From <select id="conv-from"><option value="all">the whole document</option><option value="sel">the selection</option></select></label><button type="button" class="go" data-c="copy">Copy</button><button type="button" data-c="save" data-save>Download</button></div><textarea id="conv" readonly spellcheck="false" wrap="off" aria-label="Converted text"></textarea>`;
    host.onclick = e => { const d = e.target.dataset; if (d.fmt) { V.fmt = d.fmt; drawConvert(); } if (d.c === 'copy' && $('conv').value) copy($('conv').value, FMT[V.fmt][0]); if (d.c === 'save') save(`data${V.fmt === 'schema' ? '.schema' : ''}.${FMT[V.fmt][1]}`, $('conv').value); };
    $('conv-from').onchange = e => { V.whole = e.target.value === 'all'; drawConvert(); };
    showSaves();
  }
  for (const b of host.querySelectorAll('[data-fmt]')) { b.setAttribute('aria-pressed', b.dataset.fmt === V.fmt); b.classList.toggle('go', b.dataset.fmt === V.fmt); b.style.textDecoration = 'none'; }
  let t = ''; if (n) try { t = FMT[V.fmt][2](n); } catch (e) { t = e.message; }
  $('conv').value = t;
}

/* ---------- Compare ---------- */

const C = { res: null, rows: [], where: null, show: { added: true, removed: true, changed: true }, opened: new Map(), cur: null, side: 'l', list: [], at: -1 };
const A = textPane($('pa'), { id: 'text-left', name: 'left', label: 'Left JSON text', title: 'Left', sample: SAMPLE, onchange: () => compare() });
const B = textPane($('pb'), { id: 'text-right', name: 'right', label: 'Right JSON text', title: 'Right', sample: SAMPLE_B, onchange: () => compare() });
const diffs = new List($('diff'), drawDiff);
const WORD = { added: ['+', 'added'], removed: ['−', 'removed'], changed: ['~', 'changed'] };
const phone = matchMedia('(max-width: 760px)');
const oneCol = () => prefs.one || phone.matches;

function toCompare(n, side) { side.load(print(n, prefs.indent)); location.hash = 'compare'; toast(`Sent to the ${side === A ? 'left' : 'right'} side`); }
const keyOf = d => d.up ? keyOf(d.up) + '/' + (d.l ? 'l' + d.lk : 'r' + d.rk) : '';
const segsOf = d => d.up ? [...segsOf(d.up), d.l ? d.lk : d.rk] : [];
const canOpen = d => ['same', 'mixed', 'added', 'removed'].includes(d.s) && isBox(d.l || d.r) && (d.l || d.r).v.length > 0 || d.s === 'mixed';
const isOpen = d => { const o = C.opened.get(keyOf(d)); return o !== undefined ? o : d.s === 'mixed' || (d.s === 'added' || d.s === 'removed') && !d.inner && (d.l || d.r).v.length <= 12; };

function compare() {
  const was = C.cur && keyOf(C.cur);
  C.res = null; C.cur = null; C.rows = []; C.list = [];
  const blank = $('d-blank'), ready = A.root && B.root && !A.err && !B.err;
  if (ready) {
    const o = { ...prefs, ignore: prefs.ignore.split(',').map(s => s.trim()).filter(Boolean) };
    C.res = J.diff(A.root, B.root, o);
    if (was) (function seek(d) { if (keyOf(d) === was) C.cur = d; else if (d.s === 'mixed' && was.startsWith(keyOf(d))) C.res.kids(d).forEach(seek); })(C.res.root);
  }
  const equal = ready && !C.res.changes.length;
  blank.hidden = ready && !equal;
  if (!ready) {
    const bad = A.err ? [A, 'left'] : B.err ? [B, 'right'] : null;
    blank.innerHTML = bad ? `<h2>The ${bad[1]} side has an error on line ${bad[0].err.line}</h2><p></p><pre></pre><div class="acts"><button type="button" class="go" data-a="repair">Repair it</button></div>`
      : '<h2>Put JSON on both sides to compare them</h2><p>Key order and formatting never count as differences.</p><div class="acts"><button type="button" class="go" data-a="sample">Compare two samples</button></div>';
    if (bad) { blank.querySelector('p').textContent = bad[0].err.message; excerpt(blank.querySelector('pre'), bad[0]); }
    blank.onclick = e => { const a = e.target.dataset.a; if (a === 'repair') bad[0].repair(); if (a === 'sample') { A.load(SAMPLE); B.load(SAMPLE_B); } };
  } else if (equal) {
    const opts = prefs.ignoreCase || prefs.ignoreSpace || prefs.loose || prefs.ignore.trim() || prefs.arrays === 'any' || prefs.arrays === 'key';
    blank.innerHTML = `<h2>Both sides hold the same data</h2><p>${opts ? 'They match under the options you picked.' : 'Only formatting or key order may differ.'}</p>`; blank.onclick = null;
  }
  for (const b of ['d-prev', 'd-next', 'd-export']) $(b).disabled = !ready || equal;
  buildDiff(); detail();
}
const visible = d => d.s === 'mixed' ? C.show.added && d.add || C.show.removed && d.del || C.show.changed && d.mod : d.s === 'same' || d.s === 'ignored' ? !prefs.only : C.show[d.s];
function buildDiff() {
  const rows = [], R = C.res; C.where = null;
  if (R) (function walk(d, depth) {
    if (d !== R.root && !visible(d)) return;
    const open = canOpen(d) && isOpen(d);
    if (d.s === 'changed' && oneCol()) rows.push({ d, depth, side: 'l' }, { d, depth, side: 'r' });
    else rows.push({ d, depth, open });
    if (open) { for (const c of R.kids(d)) walk(c, depth + 1); rows.push({ d, depth, end: true }); }
  })(R.root, 0);
  C.rows = rows;
  C.list = R ? R.changes.filter(d => C.show[d.s]) : [];
  C.at = C.cur ? C.list.indexOf(C.cur) : -1;
  $('counts').innerHTML = [['added', R?.add], ['removed', R?.del], ['changed', R?.mod]].map(([k, n]) => `<button type="button" class="${k}" data-k="${k}" data-m="${WORD[k][0]}" aria-pressed="${C.show[k]}" title="Show or hide ${k}">${(n || 0).toLocaleString()} ${k}</button>`).join('');
  hopLabel(); $('dfab').hidden = true; diffs.set(rows.length);
}
const hopLabel = () => $('d-n').textContent = C.list.length ? `${C.at + 1 || '–'} of ${C.list.length.toLocaleString()}` : '';
$('counts').onclick = e => { const k = e.target.dataset.k; if (k) { C.show[k] = !C.show[k]; buildDiff(); } };

/* The part of two strings that differs, with its shared start and end. */
function split2(a, b) {
  let s = 0, e = 0; const m = Math.min(a.length, b.length);
  while (s < m && a[s] === b[s]) s++;
  while (e < m - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return [s, e];
}
function litDiff(n, o, side) {
  const cls = { string: 'str', number: 'num', boolean: 'boo', null: 'nul' }[n.t];
  if (n.t !== o.t || n.t === 'boolean' || lit(n).length > 5e4) return `<span class="${cls}"><mark>${esc(lit(n).slice(0, CUT))}</mark></span>`;
  const a = lit(n), [s, e] = split2(a, lit(o)), from = s > 80 ? s - 40 : 0;
  return `<span class="${cls}">${from ? '…' : ''}${esc(a.slice(from, s))}<mark>${esc(a.slice(s, a.length - e).slice(0, CUT))}</mark>${esc(a.slice(a.length - e).slice(0, CUT))}</span>`;
}
function cell(r, side) {
  const { d, depth, open, end } = r, n = side === 'l' ? d.l : d.r, other = side === 'l' ? d.r : d.l;
  if (!n) return `<div class="cell none" data-side="${side}"></div>`;
  const tone = d.s === 'added' || d.s === 'removed' ? d.s : d.s === 'changed' ? r.side ? side === 'l' ? 'removed' : 'added' : 'changed' : d.s === 'ignored' ? 'ignored' : '';
  let h = `<div class="cell ${tone}${C.cur === d && C.side === side ? ' at' : ''}" data-side="${side}" style="--d:${depth}" data-m="${end || !WORD[tone] ? '' : WORD[tone][0]}">`;
  if (end) return h + brackets(n)[1] + '</div>';
  if (canOpen(d)) h += `<button type="button" class="tw${open ? ' on' : ''}" tabindex="-1" aria-label="${open ? 'Collapse' : 'Expand'}"></button>`;
  const k = side === 'l' ? d.lk : d.rk;
  if (typeof k === 'string') h += `<span class="k">${esc(JSON.stringify(k.slice(0, CUT)))}</span>: `; else if (typeof k === 'number') h += `<span data-x="${k}"></span>`;
  if (isBox(n)) h += !n.v.length ? brackets(n) : open ? `<span data-y="${sizeOf(n)}">${brackets(n)[0]}</span>` : `<span data-y="${sizeOf(n)}${d.s === 'mixed' ? ', ' + plural(d.add + d.del + d.mod, 'difference') : ''}">${brackets(n)[0]}…${brackets(n)[1]}</span>`;
  else h += d.s === 'changed' && !isBox(other) ? litDiff(n, other) : valueHtml(n);
  return h + '</div>';
}
function drawDiff(i) {
  const r = C.rows[i], d = r.d, one = oneCol();
  const body = r.side ? cell(r, r.side) : one ? cell(r, d.l ? 'l' : 'r') : cell(r, 'l') + cell(r, 'r');
  return `<div class="duo${one ? ' one' : ''}${C.cur === d ? ' sel' : ''}" id="d${i}" data-i="${i}" role="${r.end ? 'presentation' : 'treeitem'}"${r.end ? '' : ` aria-level="${r.depth + 1}" aria-selected="${C.cur === d}"${canOpen(d) ? ` aria-expanded="${!!r.open}"` : ''}`}>${body}</div>`;
}
const dRow = d => { if (!C.where) { C.where = new Map(); C.rows.forEach((r, i) => { if (!r.end && !C.where.has(r.d)) C.where.set(r.d, i); }); } return C.where.get(d) ?? -1; };
function pickDiff(d, side, show) {
  C.cur = d; if (side) C.side = side;
  if (d) { if (!(C.side === 'l' ? d.l : d.r)) C.side = d.l ? 'l' : 'r'; C.at = C.list.indexOf(d); }
  hopLabel();
  detail();
  if (show && d) { let ch = false; for (let p = d.up; p; p = p.up) if (!isOpen(p)) { C.opened.set(keyOf(p), true); ch = true; } if (ch || dRow(d) < 0) buildDiff(); C.at = C.list.indexOf(d); hopLabel(); diffs.show(dRow(d)); }
  for (const el of diffs.win.children) { const on = C.rows[el.dataset.i].d === d; el.classList.toggle('sel', on); for (const c of el.children) c.classList.toggle('at', on && c.dataset.side === C.side); }
  $('diff').setAttribute('aria-activedescendant', d && dRow(d) >= 0 ? 'd' + dRow(d) : '');
  if (d) for (const [doc, n] of [[A, d.l], [B, d.r]]) if (n && n.b !== undefined) doc.ed.mark(n.a, n.b, true); else { doc.ed.band = null; doc.ed.paint(); }
}
function flipDiff(d, open) { C.opened.set(keyOf(d), open); buildDiff(); if (C.cur) pickDiff(C.cur); }
function hopDiff(by) { if (!C.list.length) return; C.at = C.at < 0 ? by > 0 ? 0 : C.list.length - 1 : (C.at + by + C.list.length) % C.list.length; pickDiff(C.list[C.at], null, true); }
$('d-next').onclick = () => hopDiff(1); $('d-prev').onclick = () => hopDiff(-1);
const sideNode = () => C.cur && (C.side === 'l' ? C.cur.l || C.cur.r : C.cur.r || C.cur.l);
const copyDiff = (how = 'value') => { const n = sideNode(); if (n) copyNode(n, how, `${nameOf(n)} from the ${n === C.cur.l ? 'left' : 'right'}`); };
$('diff').addEventListener('pointerdown', e => {
  if (e.button) return;
  const r = C.rows[diffs.rowAt(e.clientY)]; if (!r) return;
  if (e.target.closest('.tw')) return flipDiff(r.d, !r.open);
  if (e.target.closest('a')) return;
  pickDiff(r.d, e.target.closest('.cell')?.dataset.side);
});
$('diff').addEventListener('dblclick', e => { const r = C.rows[diffs.rowAt(e.clientY)]; if (r && canOpen(r.d) && !e.target.closest('.tw')) flipDiff(r.d, !isOpen(r.d)); });
$('diff').addEventListener('keydown', e => {
  if (!C.res) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key, i = C.cur ? dRow(C.cur) : -1;
  const go = by => { let j = i + by; while (C.rows[j] && (C.rows[j].end || C.rows[j].d === C.cur)) j += by; if (C.rows[j]) pickDiff(C.rows[j].d, null, true); };
  const act = { ArrowDown: () => go(1), ArrowUp: () => go(-1), n: () => hopDiff(1), p: () => hopDiff(-1), Escape: () => pickDiff(null),
    ArrowRight: () => C.cur && canOpen(C.cur) && !isOpen(C.cur) ? flipDiff(C.cur, true) : C.cur?.r && pickDiff(C.cur, 'r'), ArrowLeft: () => C.side === 'r' && C.cur?.l && !oneCol() ? pickDiff(C.cur, 'l') : C.cur && canOpen(C.cur) && isOpen(C.cur) ? flipDiff(C.cur, false) : C.cur?.up && pickDiff(C.cur.up, null, true) };
  if (mod && k.toLowerCase() === 'c') { if (e.shiftKey) { e.preventDefault(); if (C.cur) copy(J.jsonPath(segsOf(C.cur)), 'path'); } else if (!String(getSelection())) { e.preventDefault(); copyDiff(); } }
  else if (!mod && act[k]) { e.preventDefault(); act[k](); }
});
let dfabRow = -1;
$('diff').addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const i = diffs.rowAt(e.clientY), f = $('dfab'), r = C.rows[i];
  if (!r) return f.hidden = true;
  if (i === dfabRow && !f.hidden) return;
  dfabRow = i;
  f.innerHTML = (r.d.l ? '<button type="button" data-f="l">Copy left</button>' : '') + (r.d.r ? '<button type="button" data-f="r">Copy right</button>' : '');
  f.hidden = false; f.style.transform = `translateY(${i * RH - $('diff').scrollTop}px)`;
});
diffs.onscroll = () => $('dfab').hidden = true;
$('dfab').parentElement.addEventListener('pointerleave', () => $('dfab').hidden = true);
$('dfab').onclick = e => { const s = e.target.dataset.f, r = C.rows[dfabRow]; if (s && r) { pickDiff(r.d, s); copyDiff(); } };

function detail() {
  const d = C.cur, host = $('detail');
  host.hidden = !d; if (!d) return;
  const mine = d.s !== 'same' && d.s !== 'ignored' && !d.inner;
  host.innerHTML = `<div class="tools"><code>${esc(J.jsonPath(segsOf(d)))}</code>
    ${d.l ? '<button type="button" data-g="cl">Copy left</button>' : ''}${d.r ? '<button type="button" data-g="cr">Copy right</button>' : ''}<button type="button" data-g="path">Copy path</button>
    ${mine ? `<button type="button" data-g="r" title="Make the right side match the left here">${d.l ? 'Left → right' : 'Remove from right'}</button><button type="button" data-g="l" title="Make the left side match the right here">${d.r ? 'Right → left' : 'Remove from left'}</button>` : ''}<button type="button" data-g="x">Close</button></div>
    ${isBox(d.l || d.r) && d.s === 'mixed' ? '' : `<div class="sides"><pre class="removed"></pre><pre class="added"></pre></div>`}`;
  const pres = host.querySelectorAll('pre'); if (!pres.length) return;
  const show = n => { if (!n) return null; const t = asText.value(n); return t.length > 20000 ? t.slice(0, 20000) + '…' : t; };
  const l = show(d.l), r = show(d.r), both = d.s === 'changed' && !isBox(d.l) && !isBox(d.r) && d.l.t === d.r.t, [s, e] = both ? split2(l, r) : [0, 0];
  [l, r].forEach((t, i) => { pres[i].innerHTML = t === null ? '<em>Not on this side</em>' : t === '' ? '<em>Empty text</em>' : both ? `${esc(t.slice(0, s))}<mark>${esc(t.slice(s, t.length - e))}</mark>${esc(t.slice(t.length - e))}` : esc(t); });
}
$('detail').addEventListener('click', e => {
  const g = e.target.dataset.g, d = C.cur; if (!g || !d) return;
  if (g === 'x') return pickDiff(null);
  if (g === 'path') return copy(J.jsonPath(segsOf(d)), 'path');
  if (g[0] === 'c') { C.side = g[1]; return copyDiff(); }
  const doc = g === 'r' ? B : A, at = C.list.indexOf(d);
  doc.put(J.take(C.res, d, g));
  if (C.list.length) { C.at = Math.max(0, Math.min(at, C.list.length - 1)); pickDiff(C.list[C.at], null, true); } else pickDiff(null);
  toast(`Updated the ${g === 'r' ? 'right' : 'left'} side`, ['Undo', () => doc.ed.step(-1)]);
});

function tuned() { savePrefs(); $('o-key-box').hidden = prefs.arrays !== 'key'; compare(); }
$('o-arrays').value = prefs.arrays; $('o-key').value = prefs.key; $('o-key-box').hidden = prefs.arrays !== 'key';
$('o-arrays').onchange = e => { prefs.arrays = e.target.value; tuned(); };
const tunedSoon = later(tuned, 250);
$('o-key').oninput = e => { prefs.key = e.target.value.trim(); tunedSoon(); };
$('d-opts').onclick = () => {
  const flip = (k, f = tuned) => () => { prefs[k] = !prefs[k]; f(); }, view = () => { savePrefs(); buildDiff(); };
  menu($('d-opts'), ['Show', ['Only differences', flip('only', view), { check: prefs.only }], !phone.matches && ['One column', flip('one', view), { check: prefs.one }], '-', 'Treat as equal',
    ['Different capital letters', flip('ignoreCase'), { check: prefs.ignoreCase }], ['Different spacing in text', flip('ignoreSpace'), { check: prefs.ignoreSpace }], ['Numbers in quotes, "1" and 1', flip('loose'), { check: prefs.loose }], '-',
    { field: 'Ignore these keys everywhere', id: 'o-ignore', hint: 'updatedAt, etag', value: prefs.ignore, set: v => { prefs.ignore = v; tunedSoon(); } }]);
};
const short = n => { const s = print(n, ''); return s.length > 120 ? s.slice(0, 120) + '…' : s; };
const report = () => C.list.map(d => `- ${d.s[0].toUpperCase() + d.s.slice(1)} \`${J.jsonPath(segsOf(d))}\`: ` + (d.s === 'changed' ? `${short(d.l)} → ${short(d.r)}` : short(d.l || d.r))).join('\n');
$('d-export').onclick = () => {
  const patch = () => print(J.patch(C.res), prefs.indent);
  menu($('d-export'), [['Copy list of differences', () => copy(report(), plural(C.list.length, 'difference'))], ['Copy JSON Patch (left to right)', () => copy(patch(), 'JSON Patch')],
    canSave() && '-', canSave() && ['Download list of differences', () => save('differences.md', report())], canSave() && ['Download JSON Patch', () => save('patch.json', patch())]]);
};
$('d-swap').onclick = () => { const a = A.ed.text, b = B.ed.text; C.opened.clear(); C.cur = null; A.ed.set(b); B.ed.set(a); };
const shutInputs = () => { $('compare').classList.toggle('shut', prefs.shut); $('d-inputs').textContent = prefs.shut ? 'Show inputs' : 'Hide inputs'; };
$('d-inputs').onclick = () => { prefs.shut = !prefs.shut; savePrefs(); shutInputs(); };
phone.addEventListener('change', () => buildDiff());

/* ---------- Page ---------- */

function splitter(el, box, name, pref, tall) {
  const set = v => { v = Math.max(12, Math.min(82, v)); prefs[pref] = v; box.style.setProperty(name, v + '%'); };
  if (prefs[pref]) set(prefs[pref]);
  const at = e => { const r = box.getBoundingClientRect(); return tall ? (e.clientY - r.top) / r.height * 100 : (e.clientX - r.left) / r.width * 100; };
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => { if (el.hasPointerCapture(e.pointerId)) set(at(e)); });
  el.addEventListener('pointerup', savePrefs);
  el.addEventListener('dblclick', () => { prefs[pref] = null; box.style.removeProperty(name); savePrefs(); });
  el.addEventListener('keydown', e => { const by = { ArrowLeft: -3, ArrowUp: -3, ArrowRight: 3, ArrowDown: 3 }[e.key]; if (by) { e.preventDefault(); const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); set((tall ? (r.top - b.top) / b.height : (r.left - b.left) / b.width) * 100 + by); savePrefs(); } });
}
splitter($('split-v'), $('viewer'), '--x', 'vx'); splitter($('split-c'), $('compare').querySelector('.inputs'), '--x', 'cx'); splitter($('split-h'), $('compare'), '--y', 'cy', true);

function showPane(mode, p) { const m = $(mode); m.dataset.show = p; for (const b of m.querySelectorAll('[data-pane]')) b.setAttribute('aria-pressed', b.dataset.pane === p); }
for (const m of ['viewer', 'compare']) { showPane(m, $(m).dataset.show); $(m).querySelector('.phone').onclick = e => e.target.dataset.pane && showPane(m, e.target.dataset.pane); }

function route() {
  const cmp = location.hash === '#compare';
  $('viewer').hidden = cmp; $('compare').hidden = !cmp;
  for (const [id, on] of [['to-viewer', !cmp], ['to-compare', cmp]]) if (on) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current');
  shutMenu(false); $('toast').className = '';
}
addEventListener('hashchange', route);

/* Documents live in this tab only: they survive a reload and go when the tab closes. */
const keepDocs = later(() => { const d = { v: viewer.ed.text, a: A.ed.text, b: B.ed.text }; if (d.v.length + d.a.length + d.b.length < 4e6) store('sessionStorage', 'json-docs', d); else try { sessionStorage.removeItem('json-docs'); } catch { /* storage is off */ } }, 300);

for (const s of document.querySelectorAll('[data-indent]')) { s.value = prefs.indent; s.onchange = () => { prefs.indent = s.value; savePrefs(); document.querySelectorAll('[data-indent]').forEach(x => x.value = s.value); const doc = [viewer, A, B].find(d => d.ed.host.contains(s)); if (doc.root && !doc.err) doc.put(doc.root); if (V.view === 'convert') drawConvert(); }; }

addEventListener('paste', e => {
  if (e.target.closest?.('input,textarea') || $('ask').open) return;
  const t = e.clipboardData.getData('text'); if (!t.trim()) return;
  if ($('compare').hidden) { e.preventDefault(); viewer.load(t); toast('Pasted', ['Undo', () => viewer.ed.step(-1)]); }
});
addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if ($('ask').open) return;
  if (mod && k === 'f' && $('viewer').hidden === false && !e.shiftKey) { e.preventDefault(); showPane('viewer', 'b'); $('q').focus(); $('q').select(); }
  else if (mod && k === 'z' && !e.target.closest?.('input,textarea')) { e.preventDefault(); if ($('compare').hidden) viewer.ed.step(e.shiftKey ? 1 : -1); }
});
$('help').onclick = () => ask('Shortcuts', [], '', null, `<dl>${[['Click', 'Select a value with everything inside it'], ['Drag, or Shift click', 'Select several rows'], [`${MOD}click`, 'Add or remove one value'], [`${MOD}C`, 'Copy the selection as valid JSON'], [MAC ? '⇧⌘C' : 'Ctrl+Shift+C', 'Copy its path'], ['Right click', 'All ways to copy, edit and move'], ['Double click', 'Edit a value or a key, or open a row'], ['Arrows', 'Move, open and close; add Shift to select'], ['1 to 9', 'Open that many levels'], ['Enter, F2, Del', 'Edit value, rename key, delete'], [`${MOD}D, Alt ↑ ↓`, 'Duplicate, move'], [`${MOD}F, ${MOD}Z`, 'Search, undo'], ['N and P', 'Next and previous difference, in Compare']].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`);

matchMedia('(pointer: coarse)').addEventListener('change', () => { RH = cssPx('--rh'); build(); buildDiff(); });

dress(document);
document.body.classList.add(HOSTED ? 'hosted' : 'local');
shutInputs();
route();
setView('tree');
{
  const d = store('sessionStorage', 'json-docs') || { v: SAMPLE, a: SAMPLE, b: SAMPLE_B };
  A.ed.set(d.a || ''); B.ed.set(d.b || ''); viewer.ed.set(d.v || '');
  for (const x of [viewer, A, B]) { x.ed.past = [x.ed.text]; x.ed.at = 0; x.ed.onhistory(); }
}
showSaves();
if (HOSTED) window.claude?.use('downloads').then(d => { saver = d; showSaves(); }, () => {});
}
