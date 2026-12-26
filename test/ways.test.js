// Three ways to keep a part, in the same situations. What comes out for the way of this demo is the table in docs/how-it-works.md. SYNTHETIC.
//   TABLE=1 node --test test/ways.test.js     prints it
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { START, World, calm, sleep, until } from './helpers/browsers.js';

/** Edits nobody can get back any more: on no disk and on no open page. */
function lost(w, browsers) {
  const have = new Set();
  for (const b of browsers) for (const u of b.disk.values()) { const d = new Y.Doc(); Y.applyUpdate(d, u); for (const k of d.getMap('edits').keys()) have.add(k); }
  for (const p of w.pages) if (!p.gone) for (const k of p.r.merger.log.ops.keys()) have.add(k);
  return w.made.filter((id) => !have.has(id)).length;
}
const says = (p) => `${p.r.mode}, ${p.app.d.features.length}`;                                       // what it may do, and how many features it shows
const meet = async (w) => { const [ada, bo] = [w.browser('Ada'), w.browser('Bo')], a = await ada.visit('room', { design: START }), b = await bo.visit('room'); await until('Bo has it', () => b.r.mode === 'live'); await until('Ada sees that', () => [...a.r.others().values()].some((x) => x.live)); await calm([a, b]); return { ada, bo, a, b }; };
const work = async (p, ...xs) => { for (const x of xs) { p.hole(x); await sleep(40); } };

const SITUATIONS = {
  async 'the host closes, the guest goes on, the host returns'(w) {
    const { ada, bo, a, b } = await meet(w); await a.close(); await work(b, 1, 2); const a2 = await ada.visit('room'); await calm([a2, b]);
    return { host: says(a2), guest: says(b), lost: lost(w, [ada, bo]) };
  },
  async 'the host\'s browser crashes, the guest goes on and leaves, the host returns alone'(w) {
    const { ada, bo, a, b } = await meet(w); await a.crash(); await work(b, 1, 2); await b.close(); const a2 = await ada.visit('room'); await sleep(200);
    const alone = says(a2), told = ada.parts.room?.others?.join() ?? '', gone = lost(w, [ada, bo]); const b2 = await bo.visit('room'); await until('Bo is back', () => b2.r.mode === 'live'); await calm([a2, b2]);
    return { host: alone, told, then: says(a2), guest: says(b2), lost: gone };
  },
  async 'the host never returns, the guest comes back the next day'(w) {
    const { ada, bo, a, b } = await meet(w); await a.close(); await work(b, 1); await b.close(); const gone = lost(w, [bo]), b2 = await bo.visit('room'); await sleep(250); b2.hole(9); await sleep(80);
    return { guest: says(b2), lost: gone };
  },
  async 'the guest works without a connection while the host works on'(w) {
    const { ada, bo, a, b } = await meet(w); await b.r.disconnect(); await work(b, 1, 2); await work(a, 3); await b.r.connect(); await calm([a, b]);
    return { host: says(a), guest: says(b), lost: lost(w, [ada, bo]) };
  },
  async 'somebody new opens the link the next day, nobody is there; then the host comes'(w) {
    const { ada, bo, a, b } = await meet(w); await b.close(); await a.close(); const cy = w.browser('Cy'), c = await cy.visit('room'); await sleep(250); const alone = says(c);
    const a2 = await ada.visit('room'); await until('Cy has it', () => c.app.d.features.length > 0 || c.r.mode === 'live'); await calm([a2, c]); return { guest: alone, then: says(c), lost: lost(w, [ada, bo, cy]) };
  },
  async 'both open the link on different days and work'(w) {
    const { ada, bo, a, b } = await meet(w); await a.close(); await b.close(); const a2 = await ada.visit('room'); await work(a2, 1); await a2.close(); const b2 = await bo.visit('room'); await sleep(250); await work(b2, 2); const alone = says(b2); await b2.close();
    const a3 = await ada.visit('room'); await sleep(200); return { host: says(a3), guest: alone, apart: a3.shows().some((n) => !b2.shows().includes(n)) && b2.shows().some((n) => !a3.shows().includes(n)), lost: lost(w, [ada, bo]) };
  },
  async 'the host opens the link on a second computer, the first is closed'(w) {
    const { ada, bo, a, b } = await meet(w); await b.close(); await a.close(); const second = w.browser('Ada'), p = await second.visit('room'); await sleep(250); const alone = says(p);
    const a2 = await ada.visit('room'); await calm([a2, p]); return { host: alone, then: says(p), lost: lost(w, [ada, bo, second]) };
  },
  async 'the host\'s storage is cleared (or the window was private), then the guest comes'(w) {
    const { ada, bo, a, b } = await meet(w); await work(a, 1); await calm([a, b]); await b.close(); await a.close(); ada.clear(); const gone = lost(w, [ada, bo]), a2 = await ada.visit('room'); await sleep(250); const alone = says(a2);
    const b2 = await bo.visit('room'); await sleep(400); return { host: alone, then: says(a2), guest: says(b2), lost: gone };
  },
};

const EXPECTED = {   // the way of the demo: what each may do, and the number of features on the screen
  'the host closes, the guest goes on, the host returns': { host: 'live, 3', guest: 'live, 3', lost: 0 },
  'the host\'s browser crashes, the guest goes on and leaves, the host returns alone': { host: 'live, 1', told: 'Bo', then: 'live, 3', guest: 'live, 3', lost: 0 },
  'the host never returns, the guest comes back the next day': { guest: 'look, 2', lost: 0 },
  'the guest works without a connection while the host works on': { host: 'live, 4', guest: 'live, 4', lost: 0 },
  'somebody new opens the link the next day, nobody is there; then the host comes': { guest: 'nothing, 0', then: 'live, 1', lost: 0 },
  'both open the link on different days and work': { host: 'live, 2', guest: 'look, 1', apart: false, lost: 0 },
  'the host opens the link on a second computer, the first is closed': { host: 'nothing, 0', then: 'live, 1', lost: 0 },
  'the host\'s storage is cleared (or the window was private), then the guest comes': { host: 'nothing, 0', then: 'look, 2', guest: 'look, 2', lost: 0 },
};
for (const [what, run] of Object.entries(SITUATIONS)) test(what, async () => {
  const out = {};
  for (const way of ['official', 'host', 'everyone']) { const w = new World(way); try { out[way] = await run(w); } finally { await w.end(); } }
  if (process.env.TABLE) console.log(`\n${what}\n${Object.entries(out).map(([k, v]) => `   ${k.padEnd(9)} ${JSON.stringify(v)}`).join('\n')}`);
  assert.deepEqual(out.official, EXPECTED[what]);
});

test('a copy of one\'s own is a new part with a new host, and the old room stays as it was', async () => {
  const w = new World(); try {
    const { ada, bo, a, b } = await meet(w); await work(b, 1); await calm([a, b]); await a.close(); await b.close();
    const b2 = await bo.visit('room'); await sleep(200); assert.equal(b2.r.mode, 'look'); const design = structuredClone(b2.r.merger.result().design); await b2.close();
    const c = await bo.visit('copy', { design }); await work(c, 2); assert.equal(says(c), 'live, 3'); assert.equal(bo.parts.copy.role, 'host'); assert.equal(bo.parts.room.role, 'guest');
    const undone = await c.r.session.undo(); assert.ok(undone.takesBack); assert.ok((await c.r.session.undo()).empty, 'the part it began with is nobody\'s to undo'); assert.equal(says(c), 'live, 2');
    const a2 = await ada.visit('room'); await sleep(200); assert.equal(says(a2), 'live, 2'); assert.deepEqual(a2.r.session.messages, []); await sleep(50); assert.equal(says(c), 'live, 2');
  } finally { await w.end(); }
});

test('the host\'s copy is gone but the list still knows the part: said, not opened as an empty part; a guest\'s copy brings it back', async () => {
  const w = new World(); try {
    const { ada, bo, a, b } = await meet(w); await b.close(); await a.close(); ada.disk.clear(); ada.more.clear();
    const a2 = await ada.visit('room'); await sleep(200); assert.equal(a2.r.mode, 'nothing'); assert.equal(a2.r.lost, true);
    const b2 = await bo.visit('room'); await until('both live', () => a2.r.mode === 'live' && b2.r.mode === 'live'); await calm([a2, b2]); assert.equal(says(a2), 'live, 1'); assert.equal(a2.r.lost, false);
  } finally { await w.end(); }
});

test('the list is gone but the part is there: the host is still the host', async () => {
  const w = new World(); try {
    const { ada, a, b } = await meet(w); await b.close(); await a.close(); ada.parts = {}; const a2 = await ada.visit('room'); await sleep(100);
    assert.equal(says(a2), 'live, 1'); assert.equal(ada.parts.room.role, 'host');
  } finally { await w.end(); }
});

test('only looking: a change made all the same does not stay, and nothing is sent', async () => {
  const w = new World(); try {
    const { bo, a, b } = await meet(w); await a.close(); await b.close(); const n = w.made.length, b2 = await bo.visit('room'); await sleep(200);
    b2.hole(5); await until('taken away again', () => b2.app.d.features.length === 1); assert.equal(w.made.length, n); assert.equal((await b2.r.session.undo()).busy, 'locked');
  } finally { await w.end(); }
});

test('four people over a lossy room, one after the other gone: the last one still has everything', async () => {
  const w = new World('official', { loss: 0.3, delayMs: [0, 15] }); try {
    const a = await w.browser('Ada').visit('room', { design: START }), ps = [a]; for (const n of ['Bo', 'Cy', 'Di']) ps.push(await w.browser(n).visit('room'));
    await until('all live', () => ps.every((p) => p.r.mode === 'live'), 8000);
    for (let i = 0; i < 24; i++) { ps[i % 4].hole(i); await sleep(12); } assert.ok(await calm(ps, 8000));
    for (const p of ps.slice(0, 3)) { await p.close(); ps[3].hole(100 + ps.indexOf(p)); await sleep(60); }
    await until('27 holes', () => ps[3].app.d.features.length === 28); assert.equal(ps[3].r.mode, 'live'); assert.equal(ps[3].r.session.messages.length, 0);
  } finally { await w.end(); }
});
