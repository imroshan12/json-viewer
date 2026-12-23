// Run with: node tests/core.test.js
const J = require('../public/core.js'), assert = require('node:assert/strict');
let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 12).join('\n   ')); process.exitCode = 1; } };
const P = s => J.parse(s).root, min = x => J.print(x, ''), fix = s => min(J.repair(s).root);
let seed = 7; const rnd = k => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff, (seed >>> 9) % k);
const gen = d => { const r = rnd(d > 3 ? 5 : 8); return r === 0 ? null : r === 1 ? !!rnd(2) : r === 2 ? rnd(5) : r === 3 ? 'abcde'[rnd(5)] : r === 4 ? rnd(100) / 4
  : r < 7 ? Object.fromEntries(Array.from({ length: rnd(5) }, () => ['kxyz~/'[rnd(6)] + rnd(3), gen(d + 1)])) : Array.from({ length: rnd(6) }, () => gen(d + 1)); };
const mutate = x => rnd(6) === 0 ? gen(2) : Array.isArray(x) ? x.flatMap(v => rnd(6) === 0 ? [] : rnd(6) === 0 ? [mutate(v), gen(3)] : [mutate(v)])
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => rnd(7) === 0 ? [] : [[k, mutate(v)]]).concat(rnd(4) === 0 ? [['new' + rnd(3), gen(3)]] : [])) : x;
function apply(doc, ops) {
  for (const { op, path, value } of ops) {
    const p = path.split('/').slice(1).map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    if (!p.length) { doc = structuredClone(value); continue; }
    const k = p.pop(), at = p.reduce((o, s) => o[s], doc);
    if (Array.isArray(at)) { if (op === 'add') { assert(+k <= at.length); at.splice(+k, 0, structuredClone(value)); } else { assert(+k < at.length); op === 'remove' ? at.splice(+k, 1) : at[+k] = structuredClone(value); } }
    else { if (op !== 'add') assert(k in at, 'missing ' + path); op === 'remove' ? delete at[k] : at[k] = structuredClone(value); }
  }
  return doc;
}

t('exact round trip', () => { const s = '{"b":12345678901234567890,"1":1.0,"a":1e5,"a":2,"__proto__":{"x":null},"u":"é\\n😀"}'; assert.equal(min(P(s)), s); });
t('matches JSON.parse', () => { for (let i = 0; i < 3000; i++) { const x = gen(0), s = JSON.stringify(x, null, rnd(3)); assert.equal(J.print(P(s), '  '), JSON.stringify(x, null, 2)); assert.equal(min(P(s)), JSON.stringify(x)); } });
t('accepts and rejects the same text as JSON.parse', () => {
  const chars = '{}[],:"\\01-.eE tnu\n/'; let ok = 0;
  for (let i = 0; i < 60000; i++) {
    let s = JSON.stringify(gen(1)); for (let j = 0; j <= rnd(3); j++) { const at = rnd(s.length + 1); s = s.slice(0, at) + chars[rnd(chars.length)] + s.slice(at + rnd(2)); }
    let a, b; try { a = JSON.stringify(JSON.parse(s)); } catch { a = null; } try { b = JSON.stringify(JSON.parse(min(P(s)))); } catch (e) { b = null; assert(e instanceof J.JsonError, s + ' ' + e.stack); }
    assert.equal(b, a, JSON.stringify(s)); ok += a !== null;
  } assert(ok > 1000); });
t('positions', () => { const s = '{ "a" : [1, {"b": "x"}] }', r = P(s); assert.equal(s.slice(r.v[0].v[1].a, r.v[0].v[1].b), '{"b": "x"}'); const o = J.print(r, '  ', true); assert.equal(o.slice(r.v[0].v[1].v[0].a, r.v[0].v[1].v[0].b), '"x"'); });
t('error place', () => { try { P('{\n  "a": 1\n  "b": 2\n}'); assert.fail(); } catch (e) { assert.equal(e.line + ':' + e.col, '3:3'); assert.match(e.message, /comma is missing/); } });
t('deep nesting', () => { const r = '['.repeat(1e6); assert.throws(() => P(r), J.JsonError); });
for (const [a, b] of [
  ["{'a': 'it\\'s', b: True, c: None,}", '{"a":"it\'s","b":true,"c":null}'], ['{"a":1 "b":2}', '{"a":1,"b":2}'], ['[1,2,,3,]', '[1,2,3]'], ['{"a":[1,2', '{"a":[1,2]}'],
  ['// hi\n{"a":1 /* x */, # y\n"b":.5}', '{"a":1,"b":0.5}'], ['{"a":1}\n{"a":2}\n', '[{"a":1},{"a":2}]'], ['cb({"a":1});', '{"a":1}'], ['{_id: ObjectId("5f"), d: ISODate("2020-01-01T00:00:00Z")}', '{"_id":"5f","d":"2020-01-01T00:00:00Z"}'],
  ['```json\n{"a":1}\n```', '{"a":1}'], ['{\\"a\\":\\"b\\"}', '{"a":"b"}'], ['{“a”: “b”}', '{"a":"b"}'], ['{a: hello world, z: 007}', '{"a":"hello world","z":"007"}'], ['{"a": "say "hi" now", "b":1}', '{"a":"say \\"hi\\" now","b":1}'],
  ['{"a": , "b": 1}', '{"a":null,"b":1}'], ['{"a":"line1\nline2"}', '{"a":"line1\\nline2"}'], ['{"a":0xff,"b":+1,"c":5.}', '{"a":255,"b":1,"c":5}'], ['{"p":"C:\\dir"}', '{"p":"C:\\\\dir"}'], ['{"a":{"b":1]', '{"a":{"b":1}}'], ['{a=1, b=>2}', '{"a":1,"b":2}'],
]) t('repair ' + a, () => assert.equal(fix(a), b));
t('repair keeps valid JSON as it is and always ends', () => { for (let i = 0; i < 3000; i++) { const s = JSON.stringify(gen(0)); assert.equal(fix(s), s); const at = rnd(s.length + 1); min(P(fix(s.slice(0, at) + '{}[],:"\'(/x'[rnd(11)] + s.slice(at + 1) || '1'))); } });
const S = P('{"store":{"book":[{"t":"A","price":8,"tags":["x"]},{"t":"B","price":12},{"t":"C","price":22,"isbn":"1"}],"bike":{"price":19}}}');
for (const [q, r] of [['$.store.book[*].t', '["A","B","C"]'], ['$..price', '[8,12,22,19]'], ['$.store.book[-1].t', '["C"]'], ['$.store.book[0:2].t', '["A","B"]'], ['$.store.book[::-1].t', '["C","B","A"]'], ["$['store']['bike']['price']", '[19]'],
  ['$.store.book[?(@.price < 10)].t', '["A"]'], ['$.store.book[?(@.isbn)].t', '["C"]'], ['$.store.book[?(@.price>10 && !@.isbn)].t', '["B"]'], ["$..book[?(@.t=='A' || @.t=='C')].price", '[8,22]'], ['$..book[?(@.t =~ /^[bc]$/i)].t', '["B","C"]'], ['$..[?(@.tags.length==1)].t', '["A"]'], ['$..book[0,2].t', '["A","C"]'], ['$', null], ['$.nope', '[]']])
  t('query ' + q, () => { const g = J.query(S, q); r === null ? assert.equal(g[0], S) : assert.equal('[' + g.map(min).join() + ']', r); });
for (const q of ['$.', '$[', '$[?(', 'a', '$.a b', "$['a"]) t('bad query ' + q, () => assert.throws(() => J.query(S, q)));
t('paths find their own node', () => { const r = P('{"a b":[{"x-1":{"y":1,"q\\"":2}}],"":3,"é":[[4]]}'); (function go(n) { assert.equal(J.query(r, J.jsonPath(J.segs(n)))[0], n, J.jsonPath(J.segs(n))); n.v?.forEach(go); })(r); });
t('diff is empty only for equal JSON; patch and take rebuild the other side', () => {
  for (let i = 0; i < 4000; i++) {
    const a = gen(0), b = rnd(3) ? mutate(a) : gen(0), sa = JSON.stringify(a), sb = JSON.stringify(b);
    for (const arrays of ['align', 'index']) {
      const D = J.diff(P(sa), P(sb), { arrays }); let same = true; try { assert.deepStrictEqual(JSON.parse(sa), JSON.parse(sb)); } catch { same = false; }
      assert.equal(D.changes.length === 0, same, sa + ' ' + sb); assert.equal(D.add + D.del + D.mod, D.changes.length);
      const ops = JSON.parse(min(J.patch(D))); assert.deepStrictEqual(apply(JSON.parse(sa), ops), JSON.parse(sb), sa + ' → ' + sb + ' ' + JSON.stringify(ops));
      for (const to of ['l', 'r']) { let l = P(sa), r = P(sb), g = 0; for (;;) { const X = J.diff(l, r, { arrays }); if (!X.changes.length) break; assert(g++ < 200); const pick = X.changes[rnd(X.changes.length)]; if (to === 'r') r = J.take(X, pick, 'r'); else l = J.take(X, pick, 'l'); } assert.deepStrictEqual(JSON.parse(min(to === 'r' ? r : l)), JSON.parse(to === 'r' ? sa : sb)); }
    } } });
const D = (a, b, o) => { const d = J.diff(P(a), P(b), o); return [d.add, d.del, d.mod].join(); };
for (const [a, b, o, r] of [['[1,2,3]', '[1,3]', {}, '0,1,0'], ['[1,2,3]', '[1,3]', { arrays: 'index' }, '0,1,1'], ['[1,2,3]', '[3,1,2]', { arrays: 'any' }, '0,0,0'], ['{"a":1.0}', '{"a":1}', {}, '0,0,0'], ['12345678901234567890', '12345678901234567891', {}, '0,0,1'],
  ['[{"id":1,"v":1},{"id":2,"v":2}]', '[{"id":2,"v":2},{"id":1,"v":9}]', { arrays: 'key', key: 'id' }, '0,0,1'], ['{"a":"X  y"}', '{"a":"x y"}', { ignoreCase: 1, ignoreSpace: 1 }, '0,0,0'], ['{"a":"1","b":"true"}', '{"a":1,"b":true}', { loose: 1 }, '0,0,0'],
  ['{"a":1,"ts":5,"n":{"ts":1}}', '{"a":1,"n":{"ts":2}}', { ignore: ['ts'] }, '0,0,0'], ['{"a":1,"b":2}', '{"b":2,"a":1}', {}, '0,0,0'], ['[{"id":1,"n":"a"},{"id":2,"n":"b"}]', '[{"id":9,"n":"z"},{"id":1,"n":"a2"},{"id":2,"n":"b"}]', {}, '1,0,1'], ['[{"id":1}]', '{"id":1}', {}, '0,0,1']])
  t('diff ' + a + ' ' + b + JSON.stringify(o), () => assert.equal(D(a, b, o), r));
t('copy selection', () => { const r = P('{"a":{"x":1,"y":2},"l":[1,{"q":1,"w":2},3]}'), [a, l] = r.v; assert.equal(min(J.prune([a.v[0], l.v[1].v[1]])), '{"a":{"x":1},"l":[{"w":2}]}'); assert.equal(min(J.prune([l.v[0], l.v[2]])), '[1,3]'); assert.equal(J.prune([a, a.v[0]]), a); assert.equal(min(J.prune([a.v[0], a.v[1]])), '{"x":1,"y":2}'); });
t('flatten and back', () => { for (let i = 0; i < 1500; i++) { const x = gen(0); if (!x || typeof x !== 'object' || !Object.keys(x).length) continue; const r = P(JSON.stringify(x)); assert.equal(min(J.unflatten(J.flatten(r))), min(r)); } });
t('transforms', () => { const r = P('{"b":null,"aB":{"z":"","Y":[null,1]}}'); assert.equal(min(J.sortKeys(r)), '{"aB":{"Y":[null,1],"z":""},"b":null}'); assert.equal(min(J.dropNulls(r)), '{"aB":{"z":"","Y":[1]}}'); assert.equal(min(J.dropEmpty(r)), '{"aB":{"Y":[1]}}'); assert.equal(J.camel('user_first-name'), 'userFirstName'); assert.equal(J.snake('userIDNumber'), 'user_id_number'); assert.equal(J.camel('__'), '__'); });
t('js code runs', () => { for (let i = 0; i < 500; i++) { const x = gen(0); assert.deepStrictEqual(eval('(' + J.code(P(JSON.stringify(x))) + ')'), JSON.parse(JSON.stringify(x))); } });
t('csv', () => assert.equal(J.csv(P('[{"a":1,"b":{"c":"x,\\"y"}},{"a":null,"d":[1]}]')), 'a,b.c,d\n1,"x,""y",\n,,[1]'));
t('typescript', () => { const s = J.typescript(P('{"users":[{"id":1,"tag":null},{"id":2,"x-y":true}]}')); assert.match(s, /export interface Root \{\n  users: User\[\];/); assert.match(s, /tag\?: null;\n  "x-y"\?: boolean;/); });
t('schema', () => { const s = JSON.parse(min(J.schema(P('{"type":[{"id":1},{"id":2.5}],"required":"x"}')))); assert.deepEqual(s.required, ['type', 'required']); assert.equal(s.properties.type.items.properties.id.type, 'number'); assert.equal(s.properties.required.type, 'string'); });
if (process.argv[2]) require('fs').writeFileSync(process.argv[2], JSON.stringify(Array.from({ length: 400 }, () => { const x = gen(0); return [x, J.yaml(P(JSON.stringify(x))), J.xml(P(JSON.stringify(x))), J.code(P(JSON.stringify(x)), true)]; })));
{ const big = JSON.stringify(Array.from({ length: 60000 }, (_, i) => ({ id: i, name: 'user ' + i, tags: ['a', 'b'], ok: true }))); let a = performance.now(); const r = P(big); const p = performance.now() - a; a = performance.now(); const o = JSON.parse(big); o[500].name = 'z'; o.splice(30000, 1); const d = J.diff(r, P(JSON.stringify(o))); console.log(`${(big.length / 1e6).toFixed(1)} MB: parse ${p | 0} ms, diff ${(performance.now() - a) | 0} ms, ${d.changes.length} changes`); }
console.log(n + ' checks passed');
