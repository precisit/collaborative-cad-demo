// Edits of any shape: what does not fit is left out by every page, and everything else stays as it was. `fixtures/edits.json`: parts made
// with the version of 26 December 2026 and the real SolidCraft, with what that version made of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import { capture, forApp, lowNumbers } from '../src/cad/design.js';
import { attention, backText, NOTHING, sight } from '../src/cad/check.js';
import { LogMerger } from '../src/cad/merger.js';
import { YjsMerger, dropTooDeep } from '../src/cad/yjs-log.js';
import { between, Compare, EVER, MOST, Session } from '../src/cad/session.js';
import { COLOURS } from '../src/colours.js';
import { doingText, inMySketch, toolText } from '../src/cad/doing.js';
import { presence } from '../src/people.js';
import { goodEdit } from '../src/cad/shape.js';
import { canonical, hashText, rng } from '../src/cad/hash.js';
import { FakeApp } from './helpers/fake-app.js';
import { START, World, calm, sleep, until } from './helpers/browsers.js';

const PARTS = JSON.parse(readFileSync(new URL('./fixtures/edits.json', import.meta.url), 'utf8'));
const box = { id: 1, name: 'Box1', type: 'box', corner: [0, 0, 0], length: '60', width: '40' }, base = { format: 'solidcraft/98', name: 'part', units: 'mm', params: [], features: [box], next_id: 2 };
const op = (b, more = {}) => ({ a: 'odd', s: 1, l: 3, u: 'odd', b, ...more }), change = (c, more = {}) => ({ op: 'change', change: { params: [], features: [], rest: [], ...c }, ...more });
const rest = (path, to) => change({ rest: [{ do: 'set', path, from: null, to }] }), feature = (f) => change({ features: [f] }), param = (p) => change({ params: [p] }), field = (path, to, from = null) => feature({ do: 'set', id: 1, path, from, to });
const nested = (n) => { let v = 1; for (let i = 0; i < n; i++) v = [v]; return v; }, note = rest(['note'], 1);
/** Reads an update as y-jsflow does from 0.2.2 on: a value nested deeper than 200 levels, and nothing of the update is taken. */
const levels = (v) => { let n = 0; for (let at = [v]; (at = at.filter((x) => x !== null && typeof x === 'object' && !(x instanceof Uint8Array))).length; n++) at = at.flatMap((x) => Object.values(x)); return n; }, checked = (v) => { if (levels(v) > 200) throw new Error('too deep'); return v; };
class Checked extends Y.UpdateDecoderV1 { readAny() { return checked(super.readAny()); } readJSON() { return checked(super.readJSON()); } }
const reader = (part, ops, session = 'reader') => { const m = new LogMerger({ base: part, session, user: session }); m.take(ops); return m; };
/** Everything a page works out from the edits. */
const all = (m) => { const r = m.result(); return canonical({ ...r, log: undefined, settled: [...r.settled], app: forApp(r.design, 'someone', r.highest), says: attention({ result: r, built: NOTHING }) }); };
const hole = (d, id, x) => ({ ...d, features: [...d.features, { id, name: 'Hole' + x, type: 'hole', position: [x, 1, 1], size: '5' }] });

test('every edit of an earlier version counts, and gives the same part', () => {
  let n = 0;
  for (const { base: part, ops, set, result } of PARTS) {
    for (const x of ops) assert.ok(goodEdit(x), JSON.stringify(x).slice(0, 300));
    const m = reader(part, ops), r = m.result(); assert.equal(r.set, set); assert.equal(hashText(canonical({ ...r, settled: [...r.settled], log: undefined, left: undefined, uncounted: undefined })), result); n += ops.length;
  }
  assert.ok(n > 60, `only ${n} edits`);
});

const ODD = {
  'no table': [null, 'x', 5, [], op(null), op('x'), op([]), op({ op: 'x' })],
  'lists': [op(param(null)), op(feature(null)), op(change({ rest: [null] })), op(change({ features: {} })), op(change({ features: [[]] }))],
  'what its maker saw': [{}, 5, [], { broke: null, lost: null, made: null, bodies: null, gone: null }, { broke: [], lost: [], made: { 1: null }, bodies: {}, gone: [] }, { broke: ['x'], lost: [], made: {}, bodies: {}, gone: [] }].map((seen) => op(change(note.change, { seen }))),
  'what its maker had': [op(change(note.change, { had: { a: 'x' } })), op(change(note.change, { had: { 'a b': 1 } })), op(change(note.change, { means: { 1: {} } }))],
  'values': [5n, new Uint8Array(3), NaN, Infinity, nested(100), nested(3000), { a: { id: 2 ** 60 } }].map((v) => op(rest(['note'], v))),
  'fields': [op(rest([], 1)), op(rest(['a', 5], 1)), op(rest(Array(5000).fill('a'), 1)), op(rest(['features'], [])), op(rest(['marker'], 1)), op(change({ rest: [{ do: 'set', path: ['note'] }] })), op(field(['id'], 7, 1)), op(field(['name'], 5)), op(field(['name', 'x'], 1)), op(field(['type'], null)), op(param({ do: 'set', name: 'p', path: ['name'], from: 'p', to: 'q' }))],
  'features and parameters': [op(feature({ do: 'x', id: 1 })), op(feature({ do: 'add', id: 5 })), op(feature({ do: 'add', id: 5, value: { ...box, id: 6 }, after: null })), op(feature({ do: 'add', id: -5, value: { ...box, id: -5 }, after: null })), op(feature({ do: 'add', id: 5, value: { id: 5, name: {}, type: 'box' }, after: null })), op(feature({ do: 'del', id: 1 })), op(feature({ do: 'order', ids: [null] })), op(param({ do: 'add', name: 'p' })), op(param({ do: 'add', name: 'p', value: { name: 'p', expr: 5 } }))],
  'who and when': [op(note, { a: '__proto__' }), op(note, { a: '' }), op(note, { s: 0 }), op(note, { l: 2 ** 52 }), op(note, { l: 1.5 }), op(note, { u: null }), op(note, { more: 5n })],
};
for (const [what, list] of Object.entries(ODD)) test(`an edit of another shape is left out: ${what}`, () => {
  const mine = new LogMerger({ base, session: 'ada' }); mine.change(capture(base, hole(base, 5, 1))); const good = [...mine.log.ops.values()], want = all(reader(base, good));
  for (const x of list) {
    assert.ok(!goodEdit(x)); const m = reader(base, [good[0], x]); assert.equal(all(m), want);
    m.change(capture(m.result().design, hole(m.result().design, 6, 2))); assert.equal(m.result().design.features.length, 3);
  }
});

test('some fields only look like fields', () => {
  for (const path of [['toString'], ['hasOwnProperty'], ['corner', 'length'], ['corner', '0', 'x']]) for (const to of [-1, 4e9, 'x']) {
    const m = reader(base, [op(field(path, to))]); assert.deepEqual(m.result().design.features[0].corner, [0, 0, 0]); all(m); JSON.stringify(m.result().design);
  }
});

const told = (m, user) => attention({ result: m.result(), built: NOTHING }).filter((x) => x.rule === 'uncounted' && x.for === user).map((x) => x.text);
const more = (m, n) => { for (let i = 0; i < n; i++) { const d = m.result().design, id = forApp(d, m.session, m.result().highest).next_id; m.change(capture(d, hole(d, id, id))); } return m.result().design.features.length; };
test('clocks and feature numbers do not run out', () => {
  const far = [op(note, { l: 2 ** 51 }), op(note, { l: 2 ** 40 + 2 ** 21 }), op(feature({ do: 'add', id: 2 ** 53 - 1, value: { ...box, id: 2 ** 53 - 1 }, after: null })), op(rest(['folders'], [{ id: 2 ** 53 - 1 }]))];
  for (const x of far) { const m = reader(base, [x], 'ada'); assert.ok(goodEdit(x)); assert.deepEqual(m.result().edits, []); assert.equal(m.result().set, reader(base, []).result().set); assert.equal(more(m, 5), 6); assert.equal(told(m, 'odd').length, 1); assert.equal(told(m, 'ada').length, 0); }
});
test('work of an earlier version counts, whatever clock or number it had reached', () => {
  // As that version numbered them: on from the highest there was.
  for (const [l, id] of [[2 ** 40 - 1000, 5], [3, 2 ** 52 + 2 ** 40], [3, 2 ** 52 - 1]]) {
    const first = op(feature({ do: 'add', id, value: { ...box, id, name: 'First' }, after: null }), { l }), work = Array.from({ length: 18 }, (_, i) => op(feature({ do: 'add', id: id + 2 ** 32 + i, value: { ...box, id: id + 2 ** 32 + i, name: 'Ada' + i }, after: null, last: true }), { a: 'ada', u: 'ada', s: i + 1, l: l + 1 + i }));
    const m = reader(base, [...work, first], 'cy'); assert.equal(m.result().design.features.length, 20); assert.deepEqual(m.result().uncounted, []); assert.equal(more(m, 3), 23);
  }
});
test('who made an edit that does not count is told, in one line', () => {
  const m = reader(base, Array.from({ length: 4 }, (_, i) => op(feature({ do: 'add', id: 50 + i, value: { ...box, id: 50 + i, name: 'Part' + i }, after: null }), { a: 'bo', u: 'bo', s: i + 1, l: 2 ** 45 + i })));
  assert.deepEqual(told(m, 'bo'), ["4 changes of yours (Part0, Part1 and more) are not in the part, because the numbers in them do not follow on those of the others. Everything else is there. Make them again."]);
});
test('an edit that comes before those it follows on counts as soon as they are here', () => {
  const steps = Array.from({ length: 600 }, (_, i) => op(rest(['n' + i], i), { s: i + 1, l: 2 ** 40 + i * 2 ** 19 })), late = reader(base, steps.slice(300)); assert.ok(late.result().edits.length < 5); late.take(steps.slice(0, 300)); assert.equal(late.result().edits.length, 600); assert.equal(all(late), all(reader(base, steps)));
});
test('a copy or a file with very high numbers begins with low ones, and all that names them follows', () => {
  const a = 2 ** 52 + 5, b = 2 ** 53 - 2 ** 49, old = { ...base, note: { id: b + 1 }, looks: { [a]: 'red', 12: 'blue' }, params: [{ name: 'd' + a, expr: '5' }], features: [box, { id: 7, name: 'Low', type: 'sketch' }, { id: b, name: 'Cut', type: 'extrude', sketch: a, faces: [`F${b}:side`, `F${a}:top|F1:+z`, 'F7:x'], length: `d${a}`, size: 60 }, { id: a, name: 'Sketch', type: 'sketch' }], timeline_groups: [{ id: 12, name: 'G', features: [a, b] }] };
  const d = lowNumbers(old), [cut, sketch] = d.features.slice(2); assert.deepEqual([sketch.id, cut.id, d.note.id, d.next_id], [13, 14, 15, 16]); assert.deepEqual([cut.sketch, cut.faces, cut.length, cut.size], [13, ['F14:side', 'F13:top|F1:+z', 'F7:x'], 'd' + a, 60]); assert.deepEqual(d.looks, { 12: 'blue', 13: 'red' }); assert.deepEqual(d.timeline_groups[0].features, [13, 14]); assert.equal(d.params[0].name, 'd' + a);
  for (const x of [START, { ...base, features: [{ ...box, id: 2 ** 44 }] }]) assert.equal(lowNumbers(x), x, 'numbers that work alone has made stay');
});
test('when the start of a part does not count, everybody is told; when it does, nobody', () => {
  const high = op(feature({ do: 'add', id: 2 ** 53 - 1, value: { ...box, id: 2 ** 53 - 1 }, after: null }), { u: 'start' }), says = (m) => attention({ result: m.result(), built: NOTHING }).filter((x) => x.rule === 'uncounted');
  assert.deepEqual(says(reader(base, [high])).map((x) => [x.for, x.text.slice(0, 38)]), [[undefined, 'What this part began with is not in it']]); assert.deepEqual(says(reader(base, [high, op(note, { a: 'ada', u: 'start', l: 1 })])), []);
});
test('an edit may be large', () => {
  const m = reader(base, Array.from({ length: 40 }, (_, k) => op(change({ features: Array.from({ length: 5000 }, () => ({ do: 'add', id: 1, value: box, after: null })) }), { s: k + 1, l: k + 1 }))); assert.equal(m.result().design.features.length, 1); assert.equal(m.result().highest, 1);
});
test('an entry counts under its own name only', () => {
  const doc = new Y.Doc(), edits = doc.getMap('edits'), mine = op(rest(['n'], 'mine')), other = op(rest(['n'], 'other')); edits.set('0', other); edits.set('odd.1', mine); edits.set('zz', other); edits.set('odd.7', op(note, { s: { toString: 5 } }));
  const m = new YjsMerger({ doc, base, session: 'cy' }); assert.equal(m.result().design.n, 'mine'); assert.equal(m.log.size, 1); edits.set('later', { ...other, s: 2 }); assert.equal(m.log.size, 1); edits.set('odd.2', { ...other, s: 2, l: 9 }); assert.equal(m.result().design.n, 'other');
});
test('names that every object has are names like others', () => {
  const was = { ...base, looks: {} }, now = { ...base, looks: { constructor: 'steel', toString: 'red', hasOwnProperty: { a: 1 } } }, m = new LogMerger({ base: was, session: 'ada' }); m.change(capture(was, now)); const { looks } = m.result().design; assert.equal(canonical(looks), canonical(now.looks));
  assert.equal(capture(m.result().design, was).rest.length, 3); const part = { features: {}, bodies: { constructor: { shells: 1 } }, faces: [] }, s = sight(part, NOTHING); assert.deepEqual(s.bodies, { constructor: 1 });
  assert.deepEqual(attention({ result: m.result(), built: { ...NOTHING }, base: s }).map((x) => x.rule), ['body-gone']); assert.deepEqual(attention({ result: m.result(), built: part, base: s }), []);
});
test('names in messages are short', () => {
  const m = reader(base, [op(field(['name'], 'n'.repeat(1e5)))]), says = attention({ result: m.result(), built: { features: { 1: { name: 'n'.repeat(1e5), error: 'x'.repeat(1e5), warning: null } }, bodies: { ['b'.repeat(1e5)]: { shells: 1 } }, faces: [] } }); assert.ok(says.length > 1 && says.every((x) => x.text.length <= 500));
});

test('a number of mine that somebody else has used is passed over', () => {
  const m = new LogMerger({ base, session: 'ada' }); m.take([op(note, { a: 'ada' })]); m.change(capture(m.result().design, hole(m.result().design, 7, 1)));
  assert.deepEqual([...m.log.ops.keys()], ['ada.1', 'ada.2']);
});

/** One value somewhere in the edit becomes something else, or goes. */
function spoilt(edit, r) {
  const x = structuredClone(edit), places = []; const walk = (v) => { if (v && typeof v === 'object') for (const k of Object.keys(v)) { places.push([v, k]); walk(v[k]); } }; walk(x);
  for (let n = 1 + r.int(3); n > 0; n--) { const [v, k] = r.pick(places), to = r.pick([null, {}, [], 'x', '', -1, 0, 1.5, 2 ** 53 - 1, 2 ** 45 + 5, [null], { a: 1 }, 'F5:x', '__proto__', 'length', undefined]); if (to === undefined) delete v[k]; else v[k] = structuredClone(to); }
  return x;
}
test('edits spoilt at random, in any order: every page has the same part, and the work of the others is in it', () => {
  const r = rng(Number(process.env.SEED ?? 7)); let counted = 0, left = 0;
  for (let round = 0; round < Number(process.env.ROUNDS ?? 60); round++) {
    const { base: part, ops } = PARTS[round % PARTS.length], odd = Array.from({ length: 12 }, (_, i) => ({ ...spoilt(r.pick(ops), r), a: 'odd' + i })).map((x) => (r.int(3) ? { ...x, s: 1 } : x));
    const pages = [0, 1, 2].map((k) => { const m = new LogMerger({ base: part, session: 'p' + k, user: 'p' + k }), list = [...ops, ...odd].map((x) => [r(), x]).sort((x, y) => x[0] - y[0]).map(([, x]) => structuredClone(x)); while (list.length) m.take(list.splice(0, 1 + r.int(5))); return m; });
    const [one, ...others] = pages.map(all); for (const x of others) assert.equal(x, one); const r0 = pages[0].result(), ids = new Set(r0.edits.map((e) => e.id));
    for (const x of ops) if (x.b.op === 'change') assert.ok(ids.has(`${x.a}.${x.s}`) || ops.some((y) => y.b.op === 'undo') || odd.some((y) => y.b?.op === 'undo'), 'an edit of somebody else is missing');
    const id = pages[0].change(capture(r0.design, hole(r0.design, 77_000_000 + round, 3))); assert.ok(pages[0].result().edits.some((e) => e.id === id)); counted += pages[0].list().length - ops.length - 1; left += pages[0].log.size < ops.length + 13 ? 1 : 0;
  }
  assert.ok(counted > 50 && left > 10, `${counted} counted, ${left} rounds with one left out: the test tests nothing`);
});

// ---- in the room, with pages
const entry = (doc, x, key = 'odd.1') => doc.transact(() => doc.getMap('edits').set(key, x), 'elsewhere');
const add = async (p, x) => { const n = p.r.merger.result().edits.length; p.hole(x); await until('the edit', () => p.r.merger.result().edits.length > n); };
test('a part with such edits in it opens again, with all the work, and can be worked on', async () => {
  const w = new World(), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }); await add(a, 1);
  // As a page keeps them that does not know them for what they are.
  const names = Object.values(ODD).flat().filter((x) => x?.b && typeof x.l === 'number'); names.push(op(note, { l: 2 ** 40 - 1 }), op(rest(['folders'], [{ id: 2 ** 53 - 1 }]))); names.forEach((x, i) => entry(a.r.doc, { ...x, a: 'odd' + i }, `odd${i}.${x.s}`));
  await sleep(50); await a.close(); const doc = new Y.Doc(); Y.applyUpdate(doc, ada.disk.get('room')); assert.equal(doc.getMap('edits').size, 2 + names.length);
  const again = await ada.visit('room'), left = again.r.doc.getMap('edits'), at = names.findIndex((x) => levels(x.b.change?.rest?.[0]?.to) === 3000); assert.ok(at >= 0); assert.equal(left.has(`odd${at}.${names[at].s}`), false, 'one is taken out: nobody would be let in with it'); assert.equal(left.size, 1 + names.length);
  const bo = await w.browser('Bo').visit('room'); await until('Bo has it', () => bo.r.mode === 'live'); await add(bo, 2); await add(again, 3); assert.ok(await calm([again, bo]));
  assert.deepEqual(again.shows(), ['Box1', 'Hole1', 'Hole2', 'Hole3']); assert.equal([again, bo].flatMap((p) => p.events).filter((e) => e.type === 'trouble').length, 0); await w.end();
});

test('what is nested too deep for y-jsflow is taken out when a part is opened, wherever it is, and nothing else', () => {
  const doc = new Y.Doc(), edits = doc.getMap('edits'), people = doc.getMap('people'), list = doc.getArray('a list'), text = doc.getText('a text'); let tables = 1; for (let i = 0; i < 201; i++) tables = { x: tables };
  for (const [k, v] of Object.entries({ fits: nested(200), deep: nested(201), 'very-deep': nested(3000), tables, bytes: new Uint8Array(1000), none: null, text: 'x', inside: new Y.Map([['fine', 1], ['deep', nested(300)]]) })) edits.set(k, v);
  people.set('ada', 'Ada'); people.set('odd', nested(500)); list.push(['first']); list.push([new Y.Array()]); list.push([nested(201)]); list.get(1).push([new Y.Text('t')]); list.get(1).push([{ a: nested(200) }]);
  text.insert(0, 'words'); text.insertEmbed(5, { deep: nested(200) }); text.format(0, 2, { odd: nested(201) }); doc.getMap('documents').set('one', new Y.Doc({ meta: nested(200) }));
  const read = (d) => { const doc = new Y.Doc(); Y.applyUpdateV2(doc, Y.encodeStateAsUpdate(d), null, Checked); return doc; }; assert.throws(() => read(doc), /too deep/, 'as y-jsflow refuses it');
  const next = new Y.Doc(); Y.applyUpdate(next, Y.encodeStateAsUpdate(doc)); assert.equal(dropTooDeep(next), 10); const all = read(next);
  assert.deepEqual([...all.getMap('edits').keys()].sort(), ['bytes', 'fits', 'inside', 'none', 'text']); assert.deepEqual([all.getMap('edits').get('inside').toJSON(), all.getMap('people').toJSON(), all.getArray('a list').toJSON(), all.getText('a text').toDelta().map((x) => x.insert).join(''), all.getMap('documents').size], [{ fine: 1 }, { ada: 'Ada' }, ['first', ['t']], 'words', 0]);
  const before = Y.encodeStateAsUpdate(next); assert.equal(dropTooDeep(next), 0); assert.deepEqual(Y.encodeStateAsUpdate(next), before, 'the second time there is nothing to do'); assert.equal(dropTooDeep(new Y.Doc()), 0);
  Y.applyUpdate(doc, before); read(doc);      // and it goes from the other copies too
});

// ---- what only SolidCraft can judge
const odd = (n, more = {}) => op(feature({ do: 'add', id: 2 ** 33 + n, value: { ...box, id: 2 ** 33 + n, name: 'Odd' + n, odd: 'missing field' }, after: null, last: true }), { s: n, u: 'odd' + n, ...more });
async function page(ops, more = {}) {
  const app = new FakeApp(), events = [], me = more.me ?? 'ada', merger = new LogMerger({ base: { ...base, features: [] }, session: me, user: me }); app.upset = more.upset ?? null; merger.take(structuredClone(ops));
  const s = new Session({ app, merger, everyMs: 1, restMs: 0, retryMs: 2, againMs: 20, now: more.now ?? (() => Date.now()), emit: (type, d) => events.push({ type, ...d }) }), p = { app, s, merger, events, names: () => app.d.features.map((f) => f.name).join(), out: () => [...merger.out.keys()].sort().join(), says: () => s.messages.map((m) => m.text) };
  p.steps = async (n = 4) => { for (let i = 0; i < n; i++) await s.step(); }; p.edit = async (f) => { app.edit(f); await p.steps(); }; await s.start(); return p;
}
const everything = (p) => [...p.merger.log.ops.values()], swap = async (...ps) => { for (const p of ps) for (const q of ps) if (p !== q) q.merger.take(structuredClone(everything(p))); for (const p of ps) await p.steps(); };
const box4 = async () => { const a = await page([]), b = await page([], { me: 'bo' }); for (let i = 1; i <= 4; i++) await a.edit((d, id) => d.features.push({ ...box, id: id(), name: 'F' + i })); await swap(a, b); return [a, b]; }, folder = (...at) => (d) => { d.timeline_groups = [{ id: 999, name: 'Folder', features: at.map((i) => d.features[i].id) }]; };
/** Everybody who has these edits has the same part, also somebody who comes now. */
async function alike(...ps) { const c = await page(everything(ps[0]), { me: 'late' }); for (const p of ps) { assert.equal(p.names(), c.names()); assert.equal(p.out(), c.out()); assert.equal(p.s.shown, c.s.shown); assert.equal(p.s.solid, c.s.solid); assert.deepEqual(p.s.digest().log, c.s.digest().log); } return c; }
const work = (n, from = 1) => { const m = new LogMerger({ base: { ...base, features: [] }, session: 'bo' }); for (let i = 0; i < n; i++) m.change(capture(m.result().design, hole(m.result().design, 100 + i, i + from))); return [...m.log.ops.values()]; };

test('an edit SolidCraft does not open the part with is left out: the same on every page, everything else stays', async () => {
  const good = work(40), bad = [odd(1, { l: 7 }), odd(2, { l: 23 }), odd(3, { l: 39 })], pages = [await page([...good, ...bad]), await page([...bad, ...good].reverse(), { me: 'cy' })];
  for (const p of pages) { assert.equal(p.app.d.features.length, 40); assert.equal(p.s.refused, null); assert.equal(p.s.stuck, null); assert.equal(p.out(), 'odd.1,odd.2,odd.3'); assert.ok(p.app.imports < 40, `${p.app.imports} times opened`); } await alike(...pages);
  const m = pages[0].s.messages.filter((x) => x.rule === 'left-out'); assert.equal(m.length, 6); assert.ok(m.some((x) => x.except === 'odd1' && /^A change from \{odd1\} was left out/.test(x.text)) && m.some((x) => x.for === 'odd1' && /^A change of yours \(Odd1\) is not in the part/.test(x.text)));
  // The next edit costs little more than ever, and a message that is put away stays away.
  const [p] = pages, opened = p.app.opened; p.merger.take(work(41).slice(40)); await p.steps(); assert.ok(p.app.opened <= opened + 2, `${p.app.opened - opened} times opened again`); assert.equal(p.app.d.features.length, 41); const now = p.app.opened; p.s.settle(m[0].key); await p.steps(); assert.equal(p.s.messages.filter((x) => x.rule === 'left-out').length, 5); assert.equal(p.app.opened, now, 'the same part is not opened again'); await alike(p);
});

test('what is left out depends on the edits alone, not on who was here when', async () => {
  // Ada puts F2 and F3 into a folder while Bo drags F4 between them.
  const [a, b] = await box4(); a.app.edit(folder(1, 2)); await a.steps(); await b.edit((d) => { d.features.splice(2, 0, d.features.pop()); }); await swap(a, b); assert.equal(a.names(), 'F1,F2,F3,F4'); assert.equal(a.out(), 'bo.1'); assert.ok(b.s.messages.some((m) => m.for === 'bo')); await alike(a, b);
  // The folder goes: nothing speaks against Bo's edit any more.
  await a.edit((d) => { delete d.timeline_groups; }); await swap(a, b); assert.equal(a.names(), 'F1,F2,F4,F3'); assert.equal(a.out(), ''); assert.deepEqual(b.says(), []); const told = (p) => p.events.filter((e) => e.type === 'back').map((e) => e.edits.map((x) => [x.id, x.user]));
  for (const p of [a, b]) assert.deepEqual(told(p), [[['bo.1', 'bo']]], 'it is told once that Bo\'s edit is back, and whose it is'); const c = await alike(a, b); assert.deepEqual(told(c), [], 'not to somebody who comes later'); await c.edit((d, id) => d.features.push({ ...box, id: id(), name: 'F5' })); await swap(a, b, c); await alike(a, b, c);
});
test('one mended later, and another after it: the same for every length of the list, all at once or one by one', async () => {
  const good = work(70), list = good.flatMap((x) => (x.l === 10 ? [x, odd(1, { l: 10 })] : x.l === 21 ? [x, op(feature({ do: 'set', id: 2 ** 33 + 1, path: ['odd'], from: 'missing field', to: null }), { a: 'mend', u: 'mend', l: 21 })] : x.l === 30 ? [x, odd(3, { l: 30 })] : [x]));
  const one = await page([]); for (const [i, x] of list.entries()) { one.merger.take([structuredClone(x)]); await one.steps(2); if (i % 9 === 0 || i === list.length - 1) await alike(one); } assert.equal(one.out(), 'odd.3'); assert.match(one.names(), /Odd1/);
  assert.deepEqual([between(0, 40), between(0, 44), between(32, 40), between(4, 6), between(0, 2)], [32, 32, 36, 5, 1]);
});
test('what is said when an edit is back', () => {
  const x = (...features) => ({ id: 'a.1', user: 'a', features }); assert.equal(backText([x('Box4')]), 'A change of yours (Box4) is in the part after all: the CAD program can open it now. If you have made it again since, take one of the two away.');
  assert.match(backText([x('Box4', 'Box4'), x('Cut'), x()]), /^3 changes of yours \(Box4 and Cut\) are in the part after all: .* If you have made them again since, take the extra ones away\.$/); assert.match(backText([x()]), /^A change of yours is in the part/);
});
test('while it is looked for, the view stays where it is', async () => {
  const p = await page(work(12)), view = { yaw: 0.5, pitch: 0.2, roll: 0, distance: 70, target: [1, 2, 3] }; Object.assign(p.app.camera, view); p.app.drawn = []; p.merger.take([odd(1, { l: 5 })]); await p.steps(); assert.equal(p.out(), 'odd.1'); assert.ok(p.app.drawn.length > 2, 'the test tests nothing'); for (const v of [...p.app.drawn, p.app.camera]) assert.deepEqual(v, view);
});
test('its maker takes it back, or an edit that belongs before it arrives', async () => {
  const good = work(10), p = await page([...good.filter((x) => x.l !== 3), odd(1, { l: 5 })]); assert.equal(p.out(), 'odd.1'); p.merger.take(good); await p.steps(); assert.equal(p.out(), 'odd.1'); assert.equal(p.app.d.features.length, 10); await alike(p);
  p.merger.take([op({ op: 'undo', target: 'odd.1' }, { u: 'odd1', s: 2, l: 50 })]); await p.steps(); assert.equal(p.out(), ''); assert.equal(p.app.d.features.length, 10); assert.ok(!p.s.messages.some((m) => m.rule === 'left-out')); assert.ok(!p.events.some((e) => e.type === 'back'), 'taken back is not back'); await alike(p);
});
test('harmless alone, but a later edit does not go with it: the later one is left out, and its maker is told', async () => {
  const first = op(feature({ do: 'add', id: 500, value: { ...box, id: 500, name: 'First' }, after: null, last: true }), { l: 1 }), bo = new LogMerger({ base: { ...base, features: [] }, session: 'bo' });
  bo.take([first]); bo.change(capture(bo.result().design, { ...bo.result().design, features: bo.result().design.features.map((f) => ({ ...f, odd: 'the two together' })) })); bo.change(capture(bo.result().design, hole(bo.result().design, 501, 1)));
  const p = await page([...bo.log.ops.values()]); assert.equal(p.out(), 'bo.1'); assert.equal(p.names(), 'First,Hole1'); assert.ok(p.s.messages.some((m) => m.for === 'bo')); await alike(p);
});
test('work after an edit that is left out later stays, also when that one had a high number', async () => {
  const id = 2 ** 53 - 2 ** 50 - 1, high = op(feature({ do: 'add', id, value: { ...box, id, name: 'High' }, after: null, last: true }), { l: 5 }), a = await page([...work(1), high]); for (let i = 1; i <= 3; i++) await a.edit((d, n) => d.features.push({ ...box, id: n(), name: 'Ada' + i }));
  a.merger.take([op(feature({ do: 'set', id, path: ['odd'], from: null, to: 'now it is' }), { a: 'late', u: 'late', l: 6 })]); await a.steps(); assert.match(a.names(), /Ada1,Ada2,Ada3/); assert.deepEqual(a.merger.result().uncounted, []); await alike(a);
});
test('an undo without which the part does not open stays undone, and pressing again locks nobody out', async () => {
  const [a, b] = await box4(); await a.edit((d) => { d.features.splice(1, 0, d.features.pop()); }); await swap(a, b); await b.edit(folder(0, 1)); await swap(a, b); assert.equal(a.names(), 'F1,F4,F2,F3');
  const press = async () => { const u = a.s.undo({ sure: true }); await a.steps(); return u; }; assert.equal((await press()).takesBack, 'ada.5'); assert.equal(a.out(), 'ada.6'); assert.equal(a.names(), 'F1,F4,F2,F3'); assert.ok(a.s.messages.some((m) => m.for === 'ada' && /^Your undo is not in the part/.test(m.text)));
  for (let i = 0; i < 12; i++) assert.deepEqual(await press(), { needed: true }); assert.equal(a.merger.log.size, 7); assert.equal(a.s.stuck, null); await swap(a, b); assert.ok(b.s.messages.every((m) => m.for === 'ada')); await alike(a, b);
});

test('SolidCraft is busy: asked again, and nothing is left out', async () => {
  let n = 0; const some = await page([...work(20), odd(1, { l: 9 })], { upset: () => ++n % 4 === 0 }); assert.ok(['', 'odd.1'].includes(some.out()));
  let on = true, at = Date.now(); const p = await page(work(5), { upset: () => on, now: () => at }); assert.match(p.says()[0], /does not open: a file is being opened/); assert.equal(p.out(), ''); const tried = p.app.imports; await p.steps(3); assert.equal(p.app.imports, tried, 'not without a pause'); on = false; at += 30; await p.steps(); assert.equal(p.app.d.features.length, 5); assert.equal(p.s.refused, null); assert.ok(!p.says().some((t) => /does not open/.test(t)));
});

test('more of them than are looked for: as much as opens is there to look at and to copy, and nobody loses work', async () => {
  for (const [u, n] of [[(i) => 'odd' + i, MOST + 1], [() => 'one', EVER + 1]]) {
    const good = work(40), bad = Array.from({ length: n }, (_, i) => odd(i + 1, { u: u(i), l: 4 + 2 * i })), p = await page([...good, ...bad]), at = 4 + 2 * (n - 1); assert.equal(p.merger.out.size, n - 1); assert.ok(p.s.stuck && p.s.still); assert.equal(p.app.d.features.length, at); assert.equal(p.s.result.design.features.map((f) => f.name).join(), p.names());
    const tried = p.app.imports; await p.steps(3); assert.equal(p.app.imports, tried, 'it does not go on searching'); const undo = p.s.undo(); await p.steps(1); assert.deepEqual(await undo, { busy: 'locked' }); assert.equal(p.merger.log.size, 40 + n); await alike(p);
  }
});

test('the same edits and yet another part: worked out again from nothing, and if that does not help, both are told', async () => {
  const p = await page([...work(12), odd(1, { l: 5 })]), says = [], c = new Compare({ session: { digest: () => p.s.digest(), between: (f) => p.s.between(f), again: () => p.s.again() }, emit: (t) => says.push(t) }), other = { ...p.s.digest(), solid: 'another', set: 'another' };
  p.s.cold = false; p.app.dialog = { title: 'Fillet' }; await c.against(new Map([['bo', other]])); await p.steps(); assert.equal(p.s.digest().cold, false, 'not while a dialog is open'); p.app.dialog = null; const tried = p.app.imports; await c.against(new Map([['bo', other]])); await p.steps(); assert.ok(p.app.imports > tried + 3, 'the answers are not trusted either'); assert.equal(p.s.digest().cold, true); await c.against(new Map([['bo', other]])); assert.deepEqual(says, ['apart', 'differs']);
  await c.against(new Map([['bo', p.s.digest()]])); assert.equal(says.at(-1), 'together'); const { log, ...older } = other; await c.against(new Map([['cy', older]])); assert.equal(says.length, 3, 'an older page with other edits in its part is not compared');
  const { design, ...bodies } = p.s.digest(); await c.against(new Map([['di', { ...bodies, design: 'another' }]])); assert.equal(says.at(-2), 'apart', 'the same bodies from another design'); assert.ok(design);
});
test('four people at random, with folders, undo and edits that do not open, in any order: everybody has the same part, also a newcomer', async () => {
  const from = Number(process.env.SEED ?? 1), stands = (d) => (d.timeline_groups ?? []).every((g) => { const at = d.features.map((f, i) => (g.features.includes(f.id) ? i : -1)).filter((i) => i >= 0); return !at.length || at.at(-1) - at[0] + 1 === at.length; }); let left = 0;
  for (let seed = from; seed < from + Number(process.env.ROUNDS ?? 4); seed++) {
    const r = rng(seed), ps = []; for (const me of ['ada', 'bo', 'cy', 'di']) ps.push(Object.assign(await page([], { me }), { me, held: [] })); for (const p of ps) p.merger.onUpdate = (u) => { for (const q of ps) if (q !== p) q.held.push(u); };
    // As the real program: a change with which the part would not open again is not made.
    const edit = (p, f) => { const was = structuredClone(p.app.d); p.app.edit(f); if (!stands(p.app.d)) p.app.d = was; }, take = async (q, n) => { for (const u of q.held.splice(0).sort(() => r() - 0.5)) q.merger.receive(u); await q.steps(n); };
    for (let k = 0; k < 26; k++) {
      const p = r.pick(ps), n = p.app.d.features.length, what = r.int(8); if (what < 3) edit(p, (d, id) => d.features.push({ ...box, id: id(), name: p.me + k })); else if (what === 3 && n > 2) edit(p, (d) => { d.features.splice(r.int(n - 1), 0, d.features.splice(r.int(n), 1)[0]); });
      else if (what === 4 && n > 3) edit(p, (d) => { const i = r.int(n - 2), two = [d.features[i].id, d.features[i + 1].id]; d.timeline_groups = [...(d.timeline_groups ?? []).filter((g) => !g.features.some((x) => two.includes(x))), { id: 5000 + k, name: 'G' + k, features: two }]; });
      else if (what === 5 && p.app.d.timeline_groups?.length) edit(p, (d) => { d.timeline_groups.pop(); if (!d.timeline_groups.length) delete d.timeline_groups; }); else if (what === 6) { const u = r.int(3) ? p.s.undo({ sure: true }) : p.s.redo(); await p.s.step(); await u; }
      else if (what === 7) { const x = [odd(k, { l: 1 + r.int(p.merger.log.clock + 2), u: 'x' + r.int(3) })]; p.merger.take(structuredClone(x)); for (const q of ps) if (q !== p) q.held.push(JSON.stringify(x)); } await p.steps(2); for (const q of ps) if (r.int(3) === 0) await take(q, 2);
    }
    for (let i = 0; i < 2; i++) for (const q of ps) await take(q, 6); const c = await alike(...ps); left += c.merger.out.size; assert.ok(!ps.some((p) => p.events.some((e) => ['trouble', 'unsent'].includes(e.type))));
  }
  assert.ok(left > 1, 'the test tests nothing');
});

test('a change nobody could read is not kept on one screen alone, and its maker is told', async () => {
  const a = await page(work(2)); a.app.edit((d) => { let v = 1; for (let i = 0; i < 90; i++) v = [v]; d.features[0].deep = v; }); await a.steps(); assert.ok(a.events.some((e) => e.type === 'unsent')); assert.equal(a.app.d.features[0].deep, undefined); await a.edit((d, id) => d.features.push({ ...box, id: id(), name: 'Next' })); assert.equal(a.names(), 'Hole1,Hole2,Next'); await alike(a);
});

test('in the room: such an edit costs nobody anything, and with too many of them the page only looks', async () => {
  const w = new World(), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'); await until('Bo has it', () => b.r.mode === 'live'); await add(a, 1);
  const send = (n) => { const x = odd(n, { l: b.r.merger.log.clock + 1 }); entry(b.r.doc, x, 'odd.' + n); }; send(1); await until('both have left it out', () => [a, b].every((p) => p.r.merger.out.size === 1)); await add(b, 2); await add(a, 3); assert.ok(await calm([a, b])); assert.deepEqual(a.shows(), ['Box1', 'Hole1', 'Hole2', 'Hole3']); assert.equal(a.r.session.solid, b.r.session.solid);
  for (let n = 2; n <= MOST + 1; n++) send(n); await until('both only look', () => [a, b].every((p) => p.r.session.stuck && p.r.mode === 'look'), 8000); assert.deepEqual(a.shows(), ['Box1', 'Hole1', 'Hole2', 'Hole3']); assert.equal(a.r.session.result.design.features.length, 4); await w.end();
});

test('in the room: the title and the people of a part are only text', async () => {
  const w = new World(), a = await w.browser('Ada').visit('room', { design: START }), bo = w.browser('Bo'), b = await bo.visit('room'); await until('Bo has it', () => b.r.mode === 'live');
  for (const [title, is] of [[{ toString: 1 }, 'Part'], [5, 'Part'], ['x'.repeat(1e5), 'x'.repeat(40)], ['Lid\n2', 'Lid 2']]) { a.r.info.set('title', title); await until('it to arrive', () => b.r.title === is); assert.equal(bo.parts.room.title, is); }
  b.r.tell = () => {}; b.r.awareness.setLocalState({ ...b.r.awareness.getLocalState(), user: { ...b.r.awareness.getLocalState().user, colour: 'url(/x)' } }); await sleep(60); assert.ok([...a.r.here().values()].every((p) => COLOURS.includes(p.colour))); assert.ok([...a.r.colours.values()].every((c) => COLOURS.includes(c))); await w.end();
});

test('in the room: an edit with a very high number, and then a copy of the part', async () => {
  for (const u of ['odd', 'start']) for (const id of [2 ** 52 - 1, 2 ** 53 - 2 ** 50 - 1, 2 ** 53 - 2 ** 49, 2 ** 53 - 1]) {
    const w = new World(), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }), b = await w.browser('Bo').visit('room'); await until('Bo has it', () => b.r.mode === 'live'); entry(b.r.doc, op(rest(['note'], { id }), { u, l: 2 })); await sleep(30); await add(a, 1); await add(b, 2); assert.ok(await calm([a, b])); assert.deepEqual(a.shows(), ['Box1', 'Hole1', 'Hole2']);
    const c = await ada.visit('copy', { design: structuredClone(a.r.session.result.design) }); assert.deepEqual(c.shows(), a.shows()); assert.deepEqual(c.r.merger.result().uncounted, []); await add(c, 9); assert.equal(c.r.merger.result().design.features.length, 4); await w.end();
  }
});
test('in the room: what is written of people, by whomever, stops nobody', async () => {
  const T = { toString: 1 }, values = [null, 5, NaN, [], T, 'x'.repeat(1e5), { name: T, typed: T, since: T }, { name: 'Zed', typed: T, since: 1 }, { name: 'Bo', typed: 1, since: T }, { name: 'Zed', typed: 1e18, since: -1 }];
  for (const v of values) {
    const w = new World(), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }), b = await w.browser('Bo').visit('room'); await until('Bo has it', () => b.r.mode === 'live');
    b.r.doc.transact(() => { for (const id of [a.r.me.id, b.r.me.id]) { b.r.doc.getMap('names').set(id, v); b.r.doc.getMap('people').set(id, v); } for (const p of [a, b]) b.r.doc.getMap('windows').set(p.r.me.window, v); for (const k of ['host', 'title', 'created']) b.r.info.set(k, v); }, 'elsewhere'); await sleep(40);
    const use = (p) => { p.r.look(); p.r.notice(); return [...p.r.named().values()].map((x) => x.name).join() + p.r.title + p.r.hostName; }; const name = v?.name === 'Bo' ? 'Bo' : 'Ada'; assert.ok(use(a).startsWith(name), 'a name written later counts, and only if it is one'); use(b); await add(a, 1); await a.close(); const again = await ada.visit('room'); use(again); assert.deepEqual(again.shows(), ['Box1', 'Hole1']); assert.equal(again.r.me.name, name); await w.end();
  }
});
test('presence: exactly our fields, each of its kind', async () => {
  const T = { toString: 1 }, w = new World(), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'); await until('Bo has it', () => b.r.mode === 'live'); b.r.baseHash = 'x'; b.r.tell(true); const mine = structuredClone(b.r.awareness.getLocalState());
  assert.deepEqual(presence(mine), mine, 'what our pages say goes through as it is'); assert.equal(presence({ ...mine, more: 1 }).more, undefined); for (const x of [null, 5, {}, { user: 5 }, { user: { id: T } }]) assert.equal(presence(x), null);
  b.r.tell = () => {}; for (const v of [T, null, 5, 'x', NaN, [T], { sketch: T, dialog: T, say: T }, { n: T, hash: T, set: T, log: T, design: T, solid: T }]) {
    b.r.awareness.setLocalState({ ...Object.fromEntries(Object.keys(mine).map((k) => [k, v])), user: { id: mine.user.id, name: v, since: v, colour: v } }); await sleep(15); a.r.look(); a.r.notice(); a.r.tell(true); a.r.named();
    for (const p of a.r.here().values()) for (const x of p.windows) { doingText(x, (k) => ({})[k] ?? 'a sketch'); inMySketch(a.r.others(), 0, 5); }
  }
  assert.equal(toolText({ doing: { sketch: T } }, (k) => ({})[k] ?? 'x'), 'working in a sketch'); assert.equal(toolText({ doing: { sketch: 5 } }, () => 'Sketch2'), 'working in Sketch2'); await add(a, 1); await w.end();
});
