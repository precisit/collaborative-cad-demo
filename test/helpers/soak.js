// Four people do everything at random for a while, over a room that loses a third of its broadcasts. SYNTHETIC.
// Used by soak.test.js.
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { Hub } from './hub.js';
import { box, calm, hole, person, sleep } from './person.js';
import { Compare } from '../../src/cad/session.js';
import { rng } from '../../src/cad/hash.js';

export async function soak(seed, { trace = false } = {}) {
  const lines = [], inexact = [], t0 = Date.now(); let step = -1;
  const r = rng(seed), hub = new Hub({ loss: 0.33, dup: 0.1, delayMs: [0, 25], seed }), names = ['a', 'b', 'c', 'd'], ps = [], all = [], did = {};
  const come = async (name, doc) => { const p = await person(name, hub, { doc }); all.push(p); p.compare = new Compare({ session: p.s, emit: (type) => p.events.push({ type }) }); if (trace) follow(p); return p; };
  // Right after an edit, before anything else can run: the shared design, and what its maker has on the screen.
  const follow = (p) => { const emit = p.s.emit, at = () => ({ ms: Date.now() - t0, step }), brief = (d) => d.features.map((f) => `${f.name}#${f.id % 1000}${f.type === 'box' ? ` ${f.length} at ${f.corner[0]}` : ''}`).join(', ');
    p.s.emit = (type, d) => { emit(type, d); if (['edit', 'shown', 'waiting'].includes(type)) lines.push({ ...at(), who: p.name, type, id: d.id, set: d.set, complete: d.complete, exact: d.exact, cold: d.cold, n: d.n, why: d.why, screen: brief(p.app.d), log: brief(p.merger.result().design) });
      if (type === 'edit' && d.complete && !d.exact) inexact.push({ ...at(), who: p.name, id: d.id, screen: structuredClone(p.app.d), shared: structuredClone(p.merger.result().design), edits: p.merger.log.inOrder().slice(-12) }); };
    for (const what of ['undo', 'redo']) { const f = p.merger[what].bind(p.merger); p.merger[what] = (o) => { const r = f(o); if (!o?.dryRun) lines.push({ ...at(), who: p.name, type: what, takes: r?.takesBack ?? r?.id ?? r, log: brief(p.merger.result().design), screen: brief(p.app.d) }); return r; }; } };
  try {
  for (const n of names) ps.push(await come(n));
  box(ps[0]); assert.ok(await calm(ps));
  const compare = () => { for (const p of ps) p.compare.against(new Map(ps.filter((q) => q !== p).map((q) => [q.name, q.s.digest()]))); };
  for (let i = 0; i < 120; i++) {
    const k = r.int(ps.length), p = ps[k], x = r(), what = x < 0.4 ? 'hole' : x < 0.5 ? 'resize' : x < 0.57 ? 'move' : x < 0.63 ? 'delete' : x < 0.73 ? 'undo' : x < 0.78 ? 'redo' : x < 0.88 ? 'dialog' : x < 0.9 ? 'reload' : 'wait';
    did[what] = (did[what] ?? 0) + 1; step = i; if (trace) lines.push({ ms: Date.now() - t0, step, who: p.name, type: 'does', what });
    const plate = (f) => p.app.edit((d) => { const b = d.features.find((q) => q.type === 'box'); if (b) f(b, d); });
    if (what === 'hole') hole(p, i);
    if (what === 'resize') plate((b) => { b.length = String(50 + r.int(50)); });
    if (what === 'move') plate((b) => { b.corner = [r.int(30), 0, 0]; });
    if (what === 'delete') p.app.edit((d) => { const at = 1 + r.int(d.features.length); if (d.features[at]) d.features.splice(at, 1); });
    if (what === 'undo') p.s.undo({ sure: true }); if (what === 'redo') p.s.redo();
    if (what === 'dialog') p.app.dialog = p.app.dialog ? null : { title: 'X' };
    if (what === 'reload') { p.app.dialog = null; for (let n = 0; n < 200 && p.s.revision !== p.app.revision; n++) await sleep(5); p.drop(); p.s.stopped = true; await p.running; const doc = new Y.Doc(); Y.applyUpdate(doc, Y.encodeStateAsUpdate(p.doc)); ps[k] = await come(p.name, doc); }
    if (i % 10 === 0) compare();
    await sleep(r.int(18));
  }
  for (const p of ps) p.app.dialog = null;
  assert.ok(await calm(ps, 10_000), 'not calm: ' + JSON.stringify(ps.map((p) => [p.s.waiting, p.s.heldBy, p.merger.log.size, p.app.d.features.length])));
  compare(); await sleep(60);
  const made = all.flatMap((p) => p.events.filter((e) => e.type === 'edit'));
  return { seed, did, made: made.length, wrong: all.flatMap((p) => p.events.filter((e) => ['trouble', 'differs'].includes(e.type)).map((e) => `${p.name} ${e.type} ${e.text ?? ''}`)), solids: new Set(ps.map((p) => p.s.solid)).size,
    lacking: ps.flatMap((p) => made.filter((e) => !p.merger.log.ops.has(e.id)).map((e) => `${p.name} lacks ${e.id}`)), notExact: made.filter((e) => e.complete && !e.exact).map((e) => e.id), inexact, lines };
  } finally { await Promise.all(ps.map((p) => p.stop())); }
}
