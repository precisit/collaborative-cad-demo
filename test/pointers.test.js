// Pointers and views over y-jsflow's test hub, with losses and delays. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from './helpers/hub.js';
import { FADE_MS, POINT, Pointers, glide, paced, strength } from '../src/pointers.js';
import { START, World, sleep, until } from './helpers/browsers.js';

const cam = (yaw = 0) => ({ target: [0, 0, 0], yaw, pitch: 0.5, roll: 0, distance: 100 });
const room = (n, hub = new Hub(), more = {}) => { const ps = Array.from({ length: n }, (_, i) => { const heard = [], p = new Pointers({ window: 'w' + i, changed: (what, peer) => heard.push([what, peer]), ...more }); p.heard = heard; return p; }); for (const p of ps) { p.room = hub.join(); p.attach(p.room); } return ps; };
const end = (ps) => ps.forEach((p) => p.detach());

test('a pointer arrives at everybody, the last place also when datagrams get lost, and goes when it goes', async () => {
  const ps = room(3, new Hub({ loss: 0.4, dup: 0.1, delayMs: [0, 30] })), [a, b, c] = ps; try {
    for (let i = 0; i < 40; i++) { a.point([i, 0, 0]); await sleep(4); } a.point([99, 1, 2]); await until('the last one', () => [b, c].every((p) => p.at.get(a.room.id)?.p[0] === 99), 3000); a.off(); await until('gone', () => !b.at.size && !c.at.size); assert.equal(b.heard.at(-1)[0], 'off');
    const sent = a.sent; for (let i = 0; i < 20; i++) { assert.equal(a.off(), false); await sleep(80); } assert.equal(a.sent, sent, 'said once, however long the mouse moves over nothing');
  } finally { end(ps); }
});
test('nothing is sent when alone; a mouse at rest says so twice more and then rarely; who comes later gets the place', async () => {
  const hub = new Hub(), [a] = room(1, hub); try { assert.equal(a.point([1, 2, 3]), false); assert.equal(a.sent, 0); const [b] = room(1, hub); a.point([1, 2, 3]); assert.equal(a.point([1, 2, 3]), false); await sleep(2000); assert.equal(a.sent, 3); assert.equal(hub.sent.broadcast, 3); const [c] = room(1, hub); await until('there', () => c.at.get(a.room.id)?.p[2] === 3); b.detach(); c.detach(); } finally { a.detach(); }
});
test('a mouse that rests on the part stays for as long as it rests; when its "off" gets lost, it goes all the same', async () => {
  const [a, b, c] = room(3, new Hub(), { stillMs: 300, silentMs: 1200 }), id = a.room.id, hear = b.receive.bind(b); b.receive = (from, data) => { if (JSON.parse(new TextDecoder().decode(data)).k !== 'off') hear(from, data); }; try {
    a.point([1, 2, 3]); await until('seen', () => b.at.has(id) && c.at.has(id)); const n = b.heard.length; await sleep(2600); assert.ok(b.at.has(id) && c.at.has(id), 'twice as long as anybody waits for a word'); assert.equal(b.heard.length, n, 'the same place again is no news: nothing is drawn or asked'); assert.ok(a.sent >= 4 && a.sent <= 10, String(a.sent));
    a.off(); const t = Date.now(); await until('c has heard it', () => !c.at.has(id), 200); assert.ok(b.at.has(id), 'b has not'); await until('and lets it go', () => !b.at.has(id), 3000); assert.ok(Date.now() - t <= 1800, `${Date.now() - t} ms`); assert.deepEqual(b.heard.at(-1), ['off', id]); const sent = a.sent; await sleep(800); assert.equal(a.sent, sent);
  } finally { end([a, b, c]); }
});
test('somebody whose page is killed, or whose line breaks, leaves no pointer behind', async () => {
  const ps = room(3), [a, b, c] = ps; try { a.point([1, 2, 3]); await until('seen', () => b.at.size && c.at.size); clearInterval(a.timer); a.room.drop(); await until('gone', () => !b.at.size && !c.at.size); assert.equal(b.heard.at(-1)[0], 'off'); } finally { end(ps); }
});
test('beside an older page: its points beside the part are none, its mouse at rest stays, and it understands us', async () => {
  const [a, b] = room(2, new Hub(), { stillMs: 200, silentMs: 500 }), say = (o) => b.room.sendReliable(a.room.id, new TextEncoder().encode(JSON.stringify(o)), { channel: POINT }), id = b.room.id; try {
    await say({ k: 'at', n: 1, p: [5, 5, 5], b: 1 }); await sleep(40); assert.equal(a.at.size, 0); assert.deepEqual(a.heard, []); await say({ k: 'at', n: 2, p: [1, 2, 3] }); await until('on the part', () => a.at.has(id)); await sleep(1200); assert.ok(a.at.has(id), 'it says nothing while it rests, as before'); await say({ k: 'at', n: 3, p: [9, 9, 9], b: 1 }); await until('beside it', () => !a.at.has(id)); assert.deepEqual(a.heard.map(([w]) => w), ['at', 'off']); assert.ok(a.used.get(id) > 0, 'but it is the window in use');
    const got = []; b.room.on('message', (from, data) => got.push(JSON.parse(new TextDecoder().decode(data)))); a.point([1, 1, 1]); await sleep(300); a.off(); await sleep(40); assert.ok(got.length >= 2 && got.every((o) => (o.k === 'at' && Array.isArray(o.p) && o.p.length === 3 && !('b' in o)) || o.k === 'off'), JSON.stringify(got)); assert.ok(got.every((o, i) => !i || o.n > got[i - 1].n));
  } finally { end([a, b]); }
});
test('how a pointer fades: hardly at first, gone after a second and a half', () => {
  assert.equal(strength(-5), 1); assert.equal(strength(0), 1); assert.ok(strength(150) >= 0.98, 'a hole crossed quickly does not show'); assert.ok(strength(750) > 0.7 && strength(750) < 0.8); assert.equal(strength(FADE_MS), 0); assert.equal(strength(1e9), 0); for (let t = 0, was = 1; t <= FADE_MS; t += 20) { assert.ok(strength(t) <= was); was = strength(t); } assert.ok(FADE_MS >= 1000 && FADE_MS <= 2000);
});
test('a view goes only to those who watch, and stops when they stop or are gone', async () => {
  const ps = room(3), [a, b, c] = ps; try {
    a.show(cam(0), 1.6); assert.equal(a.sent, 0); b.watch(a.room.id); await until('told', () => a.heard.some(([w]) => w === 'watched')); a.show(cam(0), 1.6); await until('seen', () => b.seen?.c.yaw === 0); assert.equal(b.seen.origin, 'w0'); assert.equal(b.seen.a, 1.6); assert.equal(c.seen, null);
    a.show(cam(0.3), 1.6); await until('moved', () => b.seen.c.yaw === 0.3); assert.equal(a.show(cam(0.3), 1.6), false, 'the same view is not sent again'); assert.equal(a.show(cam(0.3), 1.6, 'w7'), true, 'but it is when it is another one\'s'); await until('whose it is', () => b.seen.origin === 'w7'); a.show(cam(0.3), 1.6); await until('mine again', () => b.seen.origin === 'w0'); b.watch(null); await until('left alone', () => !a.watchers.size); const n = a.sent; a.show(cam(0.6), 1.6); assert.equal(a.sent, n); assert.equal(b.seen, null);
    c.watch(a.room.id); await until('told', () => a.watchers.size === 1); c.room.drop(); await until('forgotten', () => !a.watchers.size);
  } finally { end(ps); }
});
test('nothing from outside is trusted', async () => {
  const ps = room(2), [a, b] = ps, say = (o) => b.room.sendReliable(a.room.id, o instanceof Uint8Array ? o : new TextEncoder().encode(typeof o === 'string' ? o : JSON.stringify(o)), { channel: POINT }); try {
    a.watch(b.room.id); for (const o of ['', '{', 'null', '5', '[]', {}, { k: 'at' }, { k: 'at', n: 1 }, { k: 'at', n: 2, p: [1, 2] }, { k: 'at', n: 3, p: [1, 2, 'x'] }, { k: 'at', n: 1.5, p: [1, 2, 3] }, { k: 'at', n: -4, p: [1, 2, 3] }, { k: 'at', n: 2 ** 50, p: [1, 2, 3] }, { k: 'view', n: 4, c: cam(), a: 1.6, o: '<img>' }, { k: 'view', n: 5, c: { ...cam(), distance: -1 }, a: 1.6, o: 'w1' }, { k: 'view', n: 6, c: cam(), a: 1e9, o: 'w1' }, 'x'.repeat(5000)]) await say(o);
    await sleep(60); assert.equal(a.at.size, 0); assert.equal(a.seen, null); await say({ k: 'at', n: 10, p: [1, 2, 3], evil: 1 }); await until('a good one', () => a.at.size === 1); assert.deepEqual(Object.keys(a.at.get(b.room.id)).sort(), ['at', 'p', 'rests']); await say({ k: 'at', n: 9, p: [7, 7, 7] }); await sleep(30); assert.deepEqual(a.at.get(b.room.id).p, [1, 2, 3], 'late ones do not count');
  } finally { end(ps); }
});
test('paced: the first at once, the last always, never two at the same time, and as slow as the work', async () => {
  const got = []; let now = 0, going = 0; const f = paced(async (v) => { assert.equal(++going, 1); await sleep(15); got.push(v); going--; }, 40), began = Date.now(); for (let i = 0; i < 50; i++) { f(i); await sleep(2); } const took = Date.now() - began; for (const t = Date.now(); got.at(-1) !== 49 && Date.now() - t < 4000;) await sleep(5); assert.equal(got[0], 0); assert.equal(got.at(-1), 49); assert.ok(got.length >= 2 && got.length <= 3 + took / 40, `${got} in ${took} ms`); const g = paced(() => { now++; }, 20); g(1); g(2); g.drop(); await sleep(40); assert.equal(now, 1); const bad = paced(async () => { now++; throw new Error('busy'); }, 1); bad(1); await sleep(5); bad(2); await sleep(5); assert.equal(now, 3);
  assert.deepEqual(glide(null, [1, 2, 3], 16, 100), [1, 2, 3]); assert.deepEqual(glide([0, 0, 0], [500, 0, 0], 16, 100), [500, 0, 0]); const half = glide([0, 0, 0], [10, 0, 0], 45, 100)[0]; assert.ok(half > 6 && half < 7); let p = [0, 0, 0]; for (let i = 0; i < 60; i++) p = glide(p, [10, 0, 0], 16, 100); assert.deepEqual(p, [10, 0, 0], 'and arrives');
});
test('"look here" is a message with a place: checked, kept, given to who comes later, and plain text for a page that does not know it', async () => {
  const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'); try {
    await until('both', () => b.r.mode === 'live' && a.r.others().size === 1); const rang = []; b.r.pointed = (what, m) => rang.push([what, m.text]); const look = { p: [1, 2, 3.00001], c: { ...cam(1), fov: 0, up: 'z', frame: null }, a: 1.6286 }; a.r.chat.send('Look here: Lid', look); a.r.chat.send('and a word'); await until('there', () => b.r.chat.log.byId.size === 2);
    const m = b.r.chat.log.all()[0]; assert.deepEqual(m.look, { p: [1, 2, 3], c: cam(1), a: 1.629 }); assert.equal(m.text, 'Look here: Lid'); assert.equal('look' in b.r.chat.log.all()[1], false); const c = await w.browser('Cy').visit('room'); await until('Cy too', () => c.r.chat.log.byId.size === 2); assert.deepEqual(c.r.chat.log.all()[0].look, m.look);
    a.r.chat.send('broken', { p: [1, 2], c: cam() }); await until('there', () => b.r.chat.log.byId.size === 3); assert.equal('look' in b.r.chat.log.all()[2], false); const { look: _, ...plain } = m; const log = new (await import('../src/chat.js')).ChatLog(); log.add(plain); assert.equal(log.add(structuredClone(m)), true, 'the place comes after a page that did not know it'); assert.ok(log.all()[0].look); assert.equal(log.byId.size, 1);
  } finally { await w.end(); }
});
test('a room has pointers of its own: they come with the connection and go with it', async () => {
  const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'); try {
    await until('both', () => a.r.others().size === 1 && b.r.others().size === 1); b.r.pointers.point([1, 1, 1]); await until('seen', () => a.r.pointers.at.get(b.r.line.id)); assert.equal([...a.r.others().values()][0].peer, b.r.line.id); const said = a.r.said; await sleep(50); assert.equal(a.r.said, said, 'the presence knows nothing of it'); await b.close(); await until('gone', () => !a.r.pointers.at.size); assert.equal([a, b].flatMap((p) => p.events).filter((e) => e.type === 'trouble').length, 0);
  } finally { await w.end(); }
});
