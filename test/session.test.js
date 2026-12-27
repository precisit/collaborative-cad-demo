// People, their SolidCraft (a stand-in) and a room (y-jsflow's own test hub, with loss), all in one process. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { Hub } from './helpers/hub.js';
import { soon, box, calm, hole, messages, names, person, sleep } from './helpers/person.js';
import { Compare } from '../src/cad/session.js';
import { MAX_SAY, doingText, inMySketch, selectedNames, toolName, toolText, toolWords, withNames } from '../src/cad/doing.js';
import { COLOURS, freeColour } from '../src/colours.js';

test('three people edit at once over a lossy room: everybody ends with every edit and the same part', async () => {
  const hub = new Hub({ loss: 0.3, delayMs: [1, 15] }), ps = [await person('a', hub), await person('b', hub), await person('c', hub)];
  box(ps[0]); assert.ok(await calm(ps));
  for (let i = 0; i < 30; i++) { hole(ps[i % 3], i); await sleep(Math.random() * 25); }
  assert.ok(await calm(ps, 8000), JSON.stringify(ps.map((p) => p.app.d.features.length)));
  for (const p of ps) { assert.equal(p.app.d.features.length, 31); assert.equal(p.s.solid, ps[0].s.solid); assert.equal(p.events.filter((e) => ['trouble', 'pageError'].includes(e.type)).length, 0); }
  assert.ok(ps[1].app.opened < 28, 'versions in between were skipped: ' + ps[1].app.opened);
  await Promise.all(ps.map((p) => p.stop()));
});

test('while a dialog is open nothing is taken away; it says what is waiting, and then it comes', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)];
  box(a); await calm([a, b]);
  b.app.dialog = { title: 'FILLET' }; const opened = b.app.opened; await sleep(30);
  hole(a, 1); hole(a, 2); await sleep(150);
  assert.equal(b.app.opened, opened); assert.deepEqual(b.app.dialog, { title: 'FILLET' });
  assert.ok(b.s.waiting >= 1); assert.equal(b.s.heldBy, 'dialog');
  b.app.camera.yaw = 0.5; hole(b, 3); b.app.dialog = null;
  assert.ok(await calm([a, b])); assert.equal(names(b), 'Box1,Hole1,Hole2,Hole3'); assert.equal(b.app.camera.yaw, 0.5, 'the view is where it was'); assert.equal(b.s.waiting, 0);
  await a.stop(); await b.stop();
});

const VIEW = { yaw: 0.5, pitch: 0.2, roll: 0.3, distance: 70, target: [1, 2, 3] };
test('the view goes along with the part that is opened: no picture is drawn in another one', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)]; box(a); await calm([a, b]);
  Object.assign(b.app.camera, VIEW); b.app.drawn = []; const opened = b.app.opened; for (let i = 1; i <= 4; i++) { hole(a, i); assert.ok(await calm([a, b])); }
  assert.ok(b.app.opened >= opened + 4); assert.equal(b.app.drawn.length, b.app.opened - opened); for (const v of [...b.app.drawn, b.app.camera]) assert.deepEqual(v, VIEW);
  // Who turns the part between two changes keeps that view.
  b.app.camera.yaw = 1.5; hole(a, 5); assert.ok(await calm([a, b])); assert.deepEqual(b.app.drawn.at(-1), { ...VIEW, yaw: 1.5 }); await a.stop(); await b.stop();
});
test('who has just come has no view yet: the first part opens in the one SolidCraft gives it', async () => {
  const hub = new Hub(), a = await person('a', hub); box(a); await calm([a]); const b = await person('b', hub); assert.ok(await calm([a, b])); assert.ok(!b.app.asked.slice(0, b.app.asked.indexOf('document.import')).includes('ui.camera')); assert.equal(b.app.drawn[0].yaw, 9); await a.stop(); await b.stop();
});
test('a view that is asked for while a part opens is the one that stays', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)]; box(a); await calm([a, b]); const ask = b.app.request.bind(b.app); let looks = 0;
  b.app.request = (m, p) => { const answer = ask(m, p); if (m === 'document.import') setTimeout(() => { looks++; ask('ui.camera', { ...VIEW, yaw: 2 }); }, 0); return answer; }; hole(a, 1); assert.ok(await calm([a, b])); await sleep(10); assert.ok(looks); assert.equal(b.app.camera.yaw, 2); await a.stop(); await b.stop();
});
test('the design has to wait and the view does not: it is put back all the same', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)]; box(a); await calm([a, b]); Object.assign(b.app.camera, VIEW); b.app.slow = 12; hole(a, 1); assert.ok(await calm([a, b])); await sleep(10); assert.deepEqual(b.app.camera, VIEW); await a.stop(); await b.stop();
});
test('the view is refused, or never answered: the part is open all the same', async () => {
  for (const answer of [() => Promise.reject(new Error('no camera')), () => new Promise(() => {})]) {
    const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)]; box(a); await calm([a, b]); const ask = b.app.request.bind(b.app); b.app.request = (m, p) => (m === 'ui.camera' ? answer() : ask(m, p));
    hole(a, 1); assert.ok(await calm([a, b])); hole(b, 2); assert.ok(await calm([a, b])); assert.equal(names(a), 'Box1,Hole1,Hole2'); assert.equal(names(b), names(a)); assert.equal(b.s.refused, null); await a.stop(); await b.stop();
  }
});

test('what waits behind a dialog has not been seen: moving what another has meanwhile resized is told', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)];
  box(a); await calm([a, b]);
  b.app.dialog = { title: 'MOVE' }; await sleep(30);
  a.app.edit((d) => { d.features[0].length = '80'; }); await soon(() => b.s.waiting === 1); assert.equal(b.s.waiting, 1);
  b.app.edit((d) => { d.features[0].corner = [20, 0, 0]; }); b.app.dialog = null;
  assert.ok(await calm([a, b])); assert.deepEqual(messages(a), ['pulled-apart']); assert.deepEqual(messages(b), ['pulled-apart']);
  assert.equal(b.app.d.features[0].length, '80');
  a.app.edit((d) => { d.features[0].corner = [25, 0, 0]; }); await calm([a, b]); assert.deepEqual(messages(b), [], 'somebody who saw both has put it right');
  await a.stop(); await b.stop();
});

test('undo is mine: it never takes what another did, asks before it breaks their work, and can be redone', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)];
  box(a); await calm([a, b]); hole(a, 1); await calm([a, b]); hole(b, 2, a.app.d.features[1].id); await calm([a, b]);
  const r = await a.s.undo(); assert.equal(r.ask.length, 1); assert.equal(names(b), 'Box1,Hole1,Hole2', 'nothing happened yet');
  await a.s.undo({ sure: true }); await calm([a, b]);
  assert.equal(names(b), 'Box1,Hole2'); assert.deepEqual(messages(b), ['error']); assert.match(b.s.messages[0].text, /`Hole1`/, 'names what is gone'); assert.deepEqual(messages(a), ['error']);
  await a.s.redo(); await calm([a, b]); assert.equal(names(a), 'Box1,Hole1,Hole2'); assert.deepEqual(messages(a), []);
  await b.s.undo(); await calm([a, b]); assert.equal(names(a), 'Box1,Hole1');
  assert.ok((await b.s.undo()).empty);
  await a.stop(); await b.stop();
});

test('undo takes my edit off my screen also when something of another\'s that changes nothing has just come in', async () => {
  const [a, b] = [await person('a', new Hub()), await person('b', new Hub())]; box(a); assert.ok(await calm([a])); Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc)); assert.ok(await calm([b]));
  hole(b, 1); assert.ok(await calm([b])); await b.s.undo(); assert.equal(names(b), 'Box1');
  // All in one step of Ada's page: Bo's hole and its undo arrive, she finishes a hole of her own, and takes it back.
  const undone = a.s.between(async () => { Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc)); hole(a, 2); }).then(() => 1); a.s.undo(); await undone; await sleep(60);
  for (const t = Date.now(); names(a) !== 'Box1' && Date.now() - t < 4000;) await sleep(10);      // a busy computer needs more than 60 ms; a fault would never get there
  assert.deepEqual(a.merger.result().design.features.map((f) => f.name), ['Box1']); assert.equal(names(a), 'Box1', 'and not on the screen either'); Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc)); await soon(() => a.s.shown === b.s.shown && a.s.solid === b.s.solid); assert.equal(a.s.shown, b.s.shown); assert.equal(a.s.solid, b.s.solid);
  hole(a, 3); assert.ok(await calm([a])); assert.equal(names(a), 'Box1,Hole3'); await a.stop(); await b.stop();
});

test('gone in the middle of an edit and back with the same browser copy: nothing is lost on either side', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)];
  box(a); await calm([a, b]);
  b.drop(); hole(b, 7); await sleep(60);                 // made after the line was cut
  hole(a, 1); await sleep(60); assert.equal(names(a), 'Box1,Hole1');
  b.s.stopped = true; await b.running;                   // the page closes; its copy (the Y.Doc) stays in the browser
  const doc = new Y.Doc(); Y.applyUpdate(doc, Y.encodeStateAsUpdate(b.doc));
  const back = await person('b', hub, { doc });
  assert.ok(await calm([a, back])); assert.equal(names(a), 'Box1,Hole1,Hole7'); assert.equal(back.s.solid, a.s.solid);
  await a.stop(); await back.stop();
});

test('a late joiner gets everything; everybody reloading at once loses nothing', async () => {
  const hub = new Hub({ loss: 0.2 }), ps = [await person('a', hub), await person('b', hub)];
  box(ps[0]); await calm(ps); for (let i = 0; i < 8; i++) hole(ps[i % 2], i); await calm(ps);
  const late = await person('c', hub); assert.ok(await calm([...ps, late])); assert.equal(late.app.d.features.length, 9);
  const all = [...ps, late]; hole(late, 99); await sleep(40);
  for (const p of all) { p.drop(); p.s.stopped = true; } await Promise.all(all.map((p) => p.running));
  const again = []; for (const p of all) { const doc = new Y.Doc(); Y.applyUpdate(doc, Y.encodeStateAsUpdate(p.doc)); again.push(await person(p.name, hub, { doc })); }
  assert.ok(await calm(again)); for (const p of again) assert.equal(p.app.d.features.length, 10);
  await Promise.all(again.map((p) => p.stop()));
});

test('two in one sketch: one version stays, and both are told', async () => {
  const hub = new Hub(), [a, b] = [await person('a', hub), await person('b', hub)];
  a.app.edit((d, id) => d.features.push({ id: id(), name: 'Holes', type: 'sketch', sketch: { points: [], curves: [] } })); await calm([a, b]);
  const id = a.app.d.features[0].id; a.app.sketch = b.app.sketch = id; await sleep(20);
  for (const [p, r] of [[a, 2], [b, 3]]) p.app.edit((d) => { d.features[0].sketch = { points: [], curves: [{ id: 'c', r }] }; });
  a.app.sketch = b.app.sketch = null; assert.ok(await calm([a, b]));
  assert.deepEqual(messages(a), ['both-changed']); assert.deepEqual(messages(b), ['both-changed']); assert.equal(a.app.d.features[0].sketch.curves[0].r, b.app.d.features[0].sketch.curves[0].r);
  await a.s.settle(a.s.messages[0].key); await calm([a, b]); await sleep(50); assert.deepEqual(messages(b), []);
  await a.stop(); await b.stop();
});

test('CONTROL: a peer whose part is secretly another is found; honest peers never raise it', async () => {
  for (const spoil of [null, (d) => { for (const f of d.features) if (f.type === 'box') f.length = String(Number(f.length) * (1 + 1e-9)); return d; }]) {
    const hub = new Hub(), a = await person('a', hub), b = await person('b', hub, { spoil }), found = [];
    const look = () => { for (const [me, other] of [[a, b], [b, a]]) (me.c ??= new Compare({ session: me.s, emit: (type) => found.push(type) })).against(new Map([[1, other.s.digest()]])); };
    a.told = b.told = look;
    box(a); await calm([a, b]); hole(b, 1); await calm([a, b]); await sleep(200);
    assert.equal(found.includes('differs'), spoil !== null, String(found));
    await a.stop(); await b.stop();
  }
});

test('an edit made while the shared design is being opened is not lost', async () => {
  const hub = new Hub(), a = await person('a', hub), b = await person('b', hub);
  box(a); await calm([a, b]);
  let blocked = 0; b.s.block = (on) => { if (on && blocked++ < 3) hole(b, 50 + blocked); b.app.lock(on); };    // lands just as the page is blocked
  for (let i = 0; i < 5; i++) { hole(a, i); await sleep(40); }
  assert.ok(await calm([a, b])); assert.equal(a.app.d.features.length, 1 + 5 + 3);
  await a.stop(); await b.stop();
});

test('what a tool is doing, in words: only values we know how to say, and nothing long or odd from others', () => {
  const box = (title, command, params, items = []) => ({ title, command, commands: params && [{ command, params }], inputs: [{ label: 'x', items, active: true }], waiting: params ? null : 'select something' }), edges = (n) => Array.from({ length: n }, () => ({ type: 'edge', body: 'Case' }));
  for (const [dialog, want] of [
    [box('FILLET', 'solid.fillet', null), 'Fillet'], [box('FILLET', 'solid.fillet', null, edges(1)), 'Fillet, 1 edge'], [box('FILLET', 'solid.fillet', { radius: '3 mm' }, edges(2)), 'Fillet 3 mm, 2 edges'], [box('FILLET', 'solid.fillet', { radius: 'wall / 2' }, edges(2)), 'Fillet, 2 edges'],
    [box('HOLE', 'solid.hole', { diameter: '3', depth: '10 mm' }), 'Hole 3 mm, 10 mm deep'], [box('EXTRUDE', 'solid.extrude', { through_all: true }, [{ type: 'profile', sketch: 1 }]), 'Extrude through all, 1 profile'], [box('REVOLVE', 'solid.revolve', { angle: '90 deg' }), 'Revolve 90°'], [box('BOX', 'solid.box', { length: '20 mm', width: 10, height: '5' }), 'Box 20 × 10 × 5 mm'], [box('CYLINDER', 'solid.cylinder', { diameter: '8 mm', height: '12 mm' }), 'Cylinder 8 mm wide, 12 mm high'],
    [box('RECTANGULAR PATTERN', 'solid.pattern.rectangular', { count1: 4, count2: 2 }), 'Rectangular pattern 4 × 2'], [box('LOFT', 'solid.loft', { sections: 'anything' }), 'Loft'], [{ ...box('FILLET', 'solid.fillet', null, edges(1)), commands: [{ command: 'timeline.redefine', params: { feature: 3, command: 'solid.fillet', params: { radius: '4 mm' } } }] }, 'Fillet 4 mm, 1 edge'], [box('FILLET', 'solid.fillet', { radius: { x: 1 } }, edges(1)), 'Fillet, 1 edge'], [null, ''], [{}, ''],
  ]) assert.equal(toolWords(dialog), want);
  assert.ok(toolWords(box('X'.repeat(200), 'solid.box', null)).length <= MAX_SAY); assert.equal(toolName('inspect.measure'), 'Measure'); assert.equal(toolName('view.orbit_mode'), ''); assert.equal(toolName(null), '');
  const say = (say, more = {}) => toolText({ doing: { dialog: 'FILLET', say, ...more } }); assert.equal(say('Fillet 3 mm'), 'Fillet 3 mm'); assert.equal(say('a\u202eb\nc'), 'ab c'); assert.equal(say('y'.repeat(9999)).length, MAX_SAY); assert.equal(say({}), 'Fillet'); assert.equal(say(5, { dialog: 7 }), ''); assert.equal(toolText({ doing: { sketch: 5 } }, () => 'Sketch 2'), 'working in Sketch 2'); assert.equal(toolText({ selected: ['Case'] }), '', 'what is selected stands in the list only'); assert.equal(doingText({ selected: [{}, 'Case'] }), 'has Case selected'); assert.equal(doingText({ doing: { say: 'Measure' }, selected: ['Case'] }), 'Measure');
});

test('presence in words', () => {
  const S = (user, more = {}) => ({ user: { name: user, colour: null }, ...more });
  assert.equal(doingText(S('A', { doing: { dialog: 'FILLET' } })), 'Fillet', 'from an older page');
  assert.equal(doingText(S('A', { doing: { sketch: 5 } }), () => 'the sketch Holes'), 'working in the sketch Holes');
  assert.equal(doingText(S('A', { selected: ['Hole1', 'a face of Case', 'x'] })), 'has Hole1 and a face of Case and 1 more selected');
  assert.deepEqual(selectedNames([{ type: 'feature', id: 2 }, { type: 'edge', body: 'Case' }], (id) => 'F' + id), ['F2', 'an edge of Case']);
  assert.deepEqual(inMySketch(new Map([[1, S('A', { doing: { sketch: 5 } })], [2, S('B', { doing: { sketch: 5 } })]]), 2, 5), ['A']);
  const one = freeColour(new Set(), 1), two = freeColour(new Set([one]), 2); assert.notEqual(one, two); assert.ok(COLOURS.includes(freeColour(new Set(COLOURS), 11)));
  assert.equal(withNames('{a} and {b}', (x) => x.toUpperCase()), 'A and B');
});

