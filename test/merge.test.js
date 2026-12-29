// The merge step without SolidCraft. The tests on `Merger` run on the log alone and on the log carried by Yjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { capture, apply, forApp, highestNumber, numberFor, ownNames, uses, readDesign } from '../src/cad/design.js';
import { LogMerger } from '../src/cad/merger.js';
import { goodEdit } from '../src/cad/shape.js';
import { YjsMerger } from '../src/cad/yjs-log.js';
import { attention, NOTHING, sight } from '../src/cad/check.js';
import { Watcher, Builder } from '../src/cad/watch.js';
import { canonical, rng } from '../src/cad/hash.js';

const box = (more = {}) => ({ id: 1, name: 'Box1', type: 'box', corner: [0, 0, 0], length: '60', width: '40', height: '20', param_names: ['d1', 'd2', 'd3'], body_names: ['Case'], ...more });
const hole = (id, x, more = {}) => ({ id, name: 'Hole' + id, type: 'hole', position: [x, 20, 20], direction: [0, 0, -1], diameter: '5', face_names: ['F1:+z'], ...more });
const design = (features = [box()], params = []) => ({ format: 'solidcraft/98', name: 'part', units: 'mm', params, features, next_id: 9 });
const edit = (d, f) => { const e = structuredClone(d); f(e); return e; };
/** What SolidCraft does with the counter when it opens a design (crates/doc/src/format.rs, `next_id`). */
const opened = (d) => ({ ...structuredClone(d), next_id: Math.max(d.next_id, highestNumber(d) + 1) });

test('what is captured, put back, gives the design that was edited', () => {
  const start = design([box(), hole(2, 10), hole(3, 20)], [{ name: 't', expr: '5 mm' }]);
  const edits = [
    (d) => d.features.push(hole(4, 30)), (d) => d.features.splice(1, 0, hole(4, 30)), (d) => d.features.splice(1, 1), (d) => { d.features[0].length = '80'; },
    (d) => { d.params[0].expr = '6 mm'; }, (d) => d.params.push({ name: 'u', expr: '1 mm' }), (d) => d.params.pop(), (d) => { d.features[1].extent = { type: 'blind', distance: '4' }; },
    (d) => d.features.reverse(), (d) => { d.materials = { Case: 'steel' }; }, (d) => { d.features[1].position = [11, 20, 20]; delete d.features[2].face_names; },
  ];
  for (const f of edits) { const after = edit(start, f), back = structuredClone(start); assert.deepEqual(apply(back, JSON.parse(JSON.stringify(capture(start, after)))), []); assert.deepEqual(back, after); }
  assert.equal(capture(start, { ...start, next_id: 99, marker: 1 }), null);
});

test('-0, which JSON does not keep, is no difference between peers', () => {
  const d = readDesign('{"features":[{"id":1,"direction":[0,0,-0.0]}],"params":[]}');
  assert.ok(Object.is(d.features[0].direction[2], 0));
  const a = new LogMerger({ base: design(), session: 'a' }), b = new LogMerger({ base: design(), session: 'b' });
  a.onUpdate = (u) => b.receive(u);
  a.change(capture(design(), edit(design(), (e) => e.features.push(hole(2, 10, { direction: [0, -0, -1] })))));
  assert.equal(canonical(a.result()), canonical(b.result()));
});

test('numbers stay apart through 300 exchanges, and SolidCraft never has to raise the counter', () => {
  const seen = new Set(), people = ['a', 'b', 'c', 'd'], r = rng(5);
  let d = design(), highest = 0;
  for (let i = 0; i < 300; i++) {
    const added = [];
    for (const p of people) {
      const put = forApp(d, p, highest), app = opened(put);
      assert.equal(app.next_id, put.next_id);
      for (let k = 0; k <= r.int(3); k++) added.push(app.next_id + k);
    }
    for (const id of added) { assert.ok(!seen.has(id), `${id} given out twice`); seen.add(id); highest = Math.max(highest, id); }
    d = design([box(), ...added.filter(() => r() < 0.3).map((id) => hole(id, 1))]);           // most are deleted again
  }
  assert.ok(numberFor('a', 0) >= 2 ** 32 && numberFor('a', numberFor('b', 0)) > numberFor('b', 0));
});

test('dimension and body names of new features get the maker\'s number, wherever they are used', () => {
  const id = forApp(design(), 'a').next_id;
  const after = ownNames(design([box(), { ...hole(id, 10), param_names: ['d4'], body_names: ['Body1'] }, { ...hole(id + 1, 10), diameter: '2 * d4 + d1', body: 'Body1', param_names: ['d5'] }]), 'a');
  assert.deepEqual(after.features[1].param_names, [`d${id}_1`]);
  assert.equal(after.features[2].diameter, `2 * d${id}_1 + d1`);
  assert.equal(after.features[2].body, 'Body ' + id);
  assert.equal(ownNames(after, 'b'), after, 'nobody renames what another made');
});

test('a sketch solved again because of a parameter is not an edit of the sketch', () => {
  const sk = (x, more = {}) => ({ id: 2, name: 'S', type: 'sketch', sketch: { points: [{ id: 'p', pos: [x, 0] }], curves: [], constraints: [{ id: 'k', type: 'length', value: x, param: 'd4' }], ...more } });
  const params = (w) => [{ name: 'w', expr: w }, { name: 'd4', expr: 'w * 2', model: true }];
  const start = design([box(), sk(4)], params('2 mm')), after = design([box(), sk(6)], params('3 mm'));
  assert.equal(capture(start, after).features[0].derived, true);
  assert.equal(capture(start, design([box(), sk(6)], params('2 mm'))).features[0].derived, undefined, 'dragged by hand');
  const other = capture(start, design([box(), sk(4, { curves: [{ id: 'c' }] })], params('2 mm')));
  const d = structuredClone(start); apply(d, other); assert.deepEqual(apply(d, capture(start, after)), []);
  assert.equal(d.features[1].sketch.curves.length, 1, 'the hand-made edit stays');
  const lip = (x) => ({ id: 4, name: 'Lip', type: 'sketch', sketch: { points: [{ id: 'q', pos: [x, 1] }], links: [{ face: 'F3:top' }] } }), lid = { id: 3, name: 'Lid', type: 'extrude', sketch: 2 };
  assert.deepEqual(capture(design([box(), sk(4), lid, lip(1)], params('2 mm')), design([box(), sk(6), lid, lip(2)], params('3 mm'))).features.map((f) => f.derived), [true, true], 'through another feature');
});

test('solved sketches can be left out, and only those', () => {
  const sk = (x) => ({ id: 2, name: 'S', type: 'sketch', sketch: { points: [{ id: 'p', pos: [x, 0] }], constraints: [{ id: 'k', type: 'length', value: x, param: 'd4' }] } });
  const params = (w) => [{ name: 'w', expr: w }, { name: 'd4', expr: 'w * 2', model: true }];
  const [x, y] = [design([box(), sk(4)], params('2 mm')), design([box({ length: '61' }), sk(6)], params('3 mm'))];
  assert.deepEqual(capture(x, y, { resolved: false }).features.map((f) => f.id), [1]);
  assert.deepEqual(capture(x, y).features.map((f) => f.id), [1, 2]);
});

test('conflicts are told: changed twice, changed and deleted', () => {
  const start = design([box(), hole(2, 10)]), to = (f) => capture(start, edit(start, f));
  const both = (f, g) => { const d = structuredClone(start); return [...apply(d, to(f)), ...apply(d, to(g))].map((n) => n.type); };
  assert.deepEqual(both((d) => { d.features[0].length = '80'; }, (d) => { d.features[0].length = '90'; }), ['both-changed']);
  assert.deepEqual(both((d) => { d.features[0].length = '80'; }, (d) => { d.features[0].length = '80'; }), []);
  assert.deepEqual(both((d) => d.features.pop(), (d) => { d.features[1].diameter = '9'; }), ['gone']);
  assert.deepEqual(both((d) => { d.features[1].diameter = '9'; }, (d) => d.features.pop()), ['lost-work']);
  assert.deepEqual(both((d) => { d.deleted_feature_names = { 7: 'x' }; }, (d) => { d.deleted_feature_names = { 8: 'y' }; }), []);
});

for (const Merger of [LogMerger, YjsMerger]) {
  const pairUp = (base, names = ['a', 'b', 'c']) => names.map((session) => new Merger({ base, session, user: session }));
  const act = (m, f) => m.change(capture(m.result().design, edit(m.result().design, f)));

  test(`${Merger.name}: any order, any repetition, same result; and a latecomer catches up`, () => {
    for (let seed = 1; seed <= 60; seed++) {
      const start = () => design([box(), hole(2, 10)], [{ name: 't', expr: '1' }]), r = rng(seed), all = [], ms = pairUp(start());
      ms.forEach((m) => { m.onUpdate = (u) => all.push(u); });
      for (let i = 0; i < 12; i++) {
        const m = r.pick(ms), n = 100 + i;
        const f = r.pick([(d) => d.features.push(hole(n, n)), (d) => { d.features[0].length = String(n); }, (d) => { d.params[0].expr = String(n); }, (d) => { if (d.features.length > 2) d.features.pop(); else d.features.push(hole(n, 1)); }]);
        act(m, f);
        if (r() < 0.2) m.undo();
        for (const u of all) if (r() < 0.3) r.pick(ms).receive(u);
      }
      const late = new Merger({ base: start(), session: 'z' });
      for (const m of ms) for (const u of [...all, ...all].sort(() => r() - 0.5)) m.receive(u);
      for (const u of ms[0].missing(late.state())) late.receive(u);
      const want = canonical(ms[0].result());
      for (const m of [...ms, late]) assert.equal(canonical(m.result()), want, `seed ${seed}`);
      assert.deepEqual(ms[0].missing(late.state()), []);
    }
  });

  test(`${Merger.name}: undo takes back my last step only, and says when it changes nothing or others built on it`, () => {
    const [a, b] = pairUp(design(), ['a', 'b']); a.onUpdate = (u) => b.receive(u); b.onUpdate = (u) => a.receive(u);
    act(a, (d) => d.features.push(hole(2, 10))); act(a, (d) => { d.features[0].length = '80'; }); act(b, (d) => { d.features[0].length = '90'; });
    const u = a.undo();
    assert.equal(u.nothing, true); assert.equal(b.result().design.features[0].length, '90'); assert.equal(b.result().design.features.length, 2, 'the step before is not touched');
    act(b, (d) => d.features.push(hole(3, 20, { face_names: ['F2:bore'] })));
    const w = a.undo({ dryRun: true });
    assert.deepEqual(w.builtOn, [3]); assert.equal(w.id, null); assert.equal(b.result().design.features.length, 3);
    a.undo(); assert.deepEqual(b.result().design.features.map((f) => f.id), [1, 3], 'what was built on it stays, for the check to mark');
    assert.equal(b.result().highest, 3); assert.equal(canonical(a.result()), canonical(b.result()));
    a.redo(); assert.deepEqual(b.result().design.features.map((f) => f.id), [1, 2, 3]);
    act(a, (d) => { d.features[0].width = '41'; }); assert.equal(a.redo(), null, 'nothing to bring back after a new change');
  });

  test(`${Merger.name}: undo also asks when others use a parameter that would go, wherever they typed its name`, () => {
    const [a, b] = pairUp(design([box(), hole(2, 10)], [{ name: 't', expr: '5 mm' }, { name: 'mine', expr: '1 mm' }]), ['a', 'b']); a.onUpdate = (u) => b.receive(u); b.onUpdate = (u) => a.receive(u);
    const asks = () => a.undo({ dryRun: true }).builtOn;
    act(a, (d) => d.params.push({ name: 'gap', expr: '4 mm' })); assert.deepEqual(asks(), [], 'nobody uses it');
    act(b, (d) => { d.params[0].expr = 'gap * 2'; }); assert.deepEqual(asks(), ['t'], 'in another parameter');
    act(b, (d) => { d.features[1].diameter = 'gap/2'; }); assert.deepEqual(asks(), [2, 't'], 'in a feature that was there'); act(b, (d) => d.features.push(hole(3, 20, { diameter: 'gap + t' }))); assert.deepEqual(asks(), [2, 3, 't'], 'in one of their own');
    act(b, (d) => { d.params[0].expr = '6 mm'; d.features[1].diameter = '5'; }); assert.deepEqual(asks(), [3], 'no longer'); act(b, (d) => { d.features[2].diameter = 'gapless'; d.features[2].name = 'gap'; }); assert.deepEqual(asks(), [], 'another word, and a mere name');
    b.undo(); b.undo(); assert.deepEqual(asks(), [2, 3, 't'], 'as it was before'); a.undo(); assert.equal(b.result().design.params.some((p) => p.name === 'gap'), false, 'asked or not is for the page'); a.redo();
    act(b, (d) => { d.params[0].expr = '6 mm'; d.features[1].diameter = '5'; d.features[2].diameter = '5'; }); act(a, (d) => { d.params[1].expr = 'gap'; }); assert.deepEqual(asks(), []); a.undo(); assert.deepEqual(asks(), [], 'what is mine goes without a question');
  });

  test(`${Merger.name}: a number that has come to mean another feature is told`, () => {
    const [a, b] = pairUp(design(), ['a', 'b']), wire = []; a.onUpdate = (u) => wire.push([b, u]); b.onUpdate = (u) => wire.push([a, u]);
    act(b, (d) => d.features.push({ id: 2, name: 'Big', type: 'sketch', sketch: { r: 12 } }));
    act(a, (d) => d.features.push({ id: 2, name: 'Small', type: 'sketch', sketch: { r: 2 } }, { id: 3, name: 'Cut', type: 'extrude', sketch: 2 }));
    wire.forEach(([m, u]) => m.receive(u));
    assert.equal(canonical(a.result()), canonical(b.result()));
    const kinds = a.result().notes.map((n) => n.type);
    assert.ok(kinds.includes('number-taken'));
    // Whoever's sketch lost its number: only if it was the cut's own does the cut now follow another circle.
    assert.equal(kinds.includes('other-feature'), a.result().design.features[1].name === 'Big');
    const late = new Merger({ base: design(), session: '0' }); for (const u of a.missing(late.state())) late.receive(u);
    act(late, (d) => d.features.push({ id: 9, name: 'Next', type: 'extrude', sketch: 2 }));
    assert.equal(late.result().notes.filter((n) => n.type === 'other-feature' && n.feature === 9).length, 0, 'who saw the merged design meant what is in it');
  });

  test(`${Merger.name}: nonsense is ignored`, () => {
    const [a] = pairUp(design(), ['a']), before = canonical(a.result());
    if (Merger === LogMerger) for (const u of ['', '{', '[null]', '[{"a":"x","s":1,"l":1,"u":"x","b":{"op":"change"}}]', '[{"a":"x","s":1,"l":1,"u":"x","b":{"op":"change","change":{"params":[],"features":[{"do":"set","id":1,"path":["__proto__","x"],"to":1}],"rest":[]}}}]']) a.receive(u);
    else for (const u of [new Uint8Array([1, 2, 3]), new Uint8Array()]) a.receive(u);
    assert.equal(canonical(a.result()), before); assert.equal({}.x, undefined);
    assert.ok(!goodEdit({ a: 'x', s: 1, l: 1, u: 'x', b: { op: 'change', change: { params: [], features: [], rest: [{ do: 'set', path: ['features'], from: null, to: [] }] } } }));
  });
}

// ---- what needs attention
const part = (o = {}) => ({ features: {}, bodies: { Case: { volume: 1, shells: 1 } }, faces: [], ...o });
const ok = (name) => ({ name, error: null, warning: null });
/** Two people edit `start` without knowing of each other; `f` and `g` change the design. */
function apart(start, f, g, seen = [null, null]) {
  const a = new LogMerger({ base: start, session: 'a' }), b = new LogMerger({ base: start, session: 'b' }), wire = [];
  a.onUpdate = (u) => wire.push([b, u]); b.onUpdate = (u) => wire.push([a, u]);
  a.change(capture(start, edit(start, f)), seen[0]); b.change(capture(start, edit(start, g)), seen[1]);
  wire.splice(0).forEach(([m, u]) => m.receive(u));
  return { a, b, pass: () => wire.splice(0).forEach(([m, u]) => m.receive(u)) };
}
const rules = (m, built, base = sight(part({ features: { 1: ok('Box1') } }), NOTHING)) => attention({ result: m.result(), built, base }).map((x) => `${x.level} ${x.rule}` + (x.for ? ' for ' + x.for : ''));

test('one moves a feature, the other resizes it: a clear stop, on both sides, in both directions', () => {
  const built = part({ features: { 1: ok('Box1') } });
  for (const [f, g] of [[(d) => { d.features[0].corner = [20, 0, 0]; }, (d) => { d.features[0].length = '80'; }], [(d) => { d.features[0].length = '80'; }, (d) => { d.features[0].corner = [20, 0, 0]; }]]) {
    const { a, b } = apart(design(), f, g);
    assert.deepEqual(rules(a, built), ['stop pulled-apart']); assert.deepEqual(rules(b, built), ['stop pulled-apart']);
  }
  const { a } = apart(design(), (d) => { d.features[0].length = '80'; }, (d) => { d.features[0].width = '50'; });
  assert.deepEqual(rules(a, built), [], 'two sizes do not get in each other\'s way');
});

test('a note goes away when somebody who saw both sides touches the thing, or says it may stay; not before', () => {
  const built = part({ features: { 1: ok('Box1') } }), clash = () => apart(design(), (d) => { d.features[0].length = '80'; }, (d) => { d.features[0].length = '90'; });
  let { a, b, pass } = clash();
  assert.deepEqual(rules(a, built), ['stop both-changed']);
  const d = a.result().design; a.change(capture(d, edit(d, (x) => { x.features[0].length = '85'; }))); pass();
  assert.deepEqual(rules(b, built), []);
  ({ a, b, pass } = clash());
  b.settle(b.result().notes[0].key); pass();
  assert.deepEqual(rules(a, built), []); assert.equal(canonical(a.result().design), canonical(b.result().design));
});

test('broken features: told, unless the person whose feature it is saw it break', () => {
  const start = design([box(), hole(2, 10)]), broken = part({ features: { 1: ok('Box1'), 2: { name: 'Hole2', error: 'the reference `F1:+z` no longer exists', warning: null } } });
  const base = sight(part({ features: { 1: ok('Box1'), 2: ok('Hole2') } }), NOTHING);
  const one = new LogMerger({ base: start, session: 'a' });
  one.change(capture(start, edit(start, (d) => { d.features[0].height = '1'; })), { broke: [2], lost: [], made: {}, bodies: {}, gone: [] });
  assert.deepEqual(rules(one, broken, base), ['stop error'], 'it was the start\'s feature, not theirs');
  const two = new LogMerger({ base: start, session: 'a' });
  two.change(capture(start, edit(start, (d) => { d.features[1].diameter = '99'; })), { broke: [2], lost: [], made: {}, bodies: {}, gone: [] });
  assert.deepEqual(rules(two, broken, base), []);
});

test('no trace, more pieces, a body nobody made, a body gone', () => {
  const start = design(), add = (d) => d.features.push(hole(2, 10)), base = sight(part({ features: { 1: ok('Box1') } }), NOTHING);
  const { a } = apart(start, add, (d) => { d.features[0].length = '9'; }, [{ broke: [], lost: [], made: { 2: [1, 9] }, bodies: {}, gone: [] }, null]);
  const features = { 1: ok('Box1'), 2: ok('Hole2') };
  assert.ok(rules(a, part({ features }), base).includes('stop no-trace'));
  const faces = [{ body: 'Case', name: 'F2:bore' }];
  const quiet = rules(a, part({ features, faces }), base); assert.deepEqual(quiet, ['look moved-ground for a'], 'only the one who drilled is asked');
  assert.ok(rules(a, part({ features, faces, bodies: { Case: { shells: 2 } } }), base).includes('stop pieces'));
  assert.ok(rules(a, part({ features, faces, bodies: { Case: { shells: 1 }, New: { shells: 1 } } }), base).includes('stop new-body'));
  assert.ok(rules(a, part({ features, faces, bodies: {} }), base).includes('stop body-gone'));
  assert.deepEqual(rules(a, { refused: 'damaged' }, base), ['stop refused']);
});

test('a boss that another person\'s thicker plate has swallowed is told; one that still stands is not', () => {
  const boss = (d) => d.features.push({ id: 2, name: 'Boss', type: 'cylinder', base: [30, 20, 20], radius: '3', height: '8', operation: 'join' });
  const thicker = (d) => { d.features[0].height = '25'; }, made = { broke: [], lost: [], made: { 2: [2, 179] }, bodies: {}, gone: [] };
  const built = (area) => part({ features: { 1: ok('Box1'), 2: ok('Boss') }, faces: [{ body: 'Case', name: 'F2:side', area }] });
  const { a, b } = apart(design(), boss, thicker, [made, null]);
  assert.deepEqual(rules(a, built(85)), ['stop sunk-in']); assert.deepEqual(rules(b, built(85)), ['stop sunk-in']); assert.deepEqual(rules(a, built(179)), []);
  const alone = new LogMerger({ base: design(), session: 'a' }); alone.change(capture(design(), edit(design(), boss)), made);
  const d = alone.result().design; alone.change(capture(d, edit(d, thicker))); assert.deepEqual(rules(alone, built(85)), [], 'their own doing');
});

test('a hole tied to edges, and a rounding, follow by themselves: nobody is asked', () => {
  const longer = (d) => { d.features[0].length = '100'; }, faces = [{ body: 'Case', name: 'F2:x' }], built = part({ features: { 1: ok('Box1'), 2: ok('X') }, faces });
  assert.deepEqual(rules(apart(design(), longer, (d) => d.features.push(hole(2, 10, { references: [{}] }))).a, built), []);
  assert.deepEqual(rules(apart(design(), longer, (d) => d.features.push({ id: 2, name: 'X', type: 'fillet', edges: [[1, 2, 3]], edge_names: ['F1:+x|F1:+y'], radius: '2' })).a, built), []);
});

test('the check reads and does not write, and every peer says the same', () => {
  const { a, b } = apart(design(), (d) => { d.features[0].length = '80'; }, (d) => { d.features[0].length = '90'; }), built = part({ features: { 1: ok('Box1') } });
  const before = canonical(a.result().design), x = attention({ result: a.result(), built });
  assert.deepEqual(x, attention({ result: b.result(), built })); assert.equal(canonical(a.result().design), before);
});

test('what a feature leans on, through formulas too', () => {
  const d = design([box({ length: 'd9' })], [{ name: 'd9', expr: 'w + 1' }, { name: 'w', expr: '2' }]);
  assert.ok(uses(d.features[0], d).params.has('w'));
  assert.deepEqual([...uses(hole(2, 1, { edge_names: ['F7:top|F1:+x'] })).features].sort(), [1, 7]);
});

test('the watcher waits until a dialog or sketch is closed; the builder builds the newest only', async () => {
  let doc = design(), revision = 1, ui = null; const got = [];
  const app = { request: async (m) => ({ 'document.export': { text: JSON.stringify(doc) }, 'document.revision': { revision }, 'ui.inspect': { dialog: ui }, 'document.inspect': { active_sketch: null } })[m] };
  const w = new Watcher({ app, session: 'a', onChange: (c) => got.push(c) }); await w.settle();
  doc = edit(doc, (d) => { d.features[0].length = '70'; }); revision++; ui = { command: 'x' };
  await w.look(); assert.equal(got.length, 0); ui = null; await w.look(); await w.look(); assert.equal(got.length, 1);
  const built = [], b = new Builder(async (d) => { built.push(d); await new Promise((r) => setTimeout(r, 5)); });
  let last; for (let i = 0; i < 10; i++) last = b.want(i); await last; assert.deepEqual(built, [0, 9]); assert.equal(b.skipped, 8);
});
