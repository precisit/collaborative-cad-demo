// The chat without a browser: rooms are y-jsflow's test hub. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK, CHAT, HISTORY, ChatLog, KEEP, MAX_TEXT, clean, plainText } from '../src/chat.js';
import { START, World, calm, sleep, until } from './helpers/browsers.js';

const raw = (o) => (o instanceof Uint8Array ? o : new TextEncoder().encode(typeof o === 'string' ? o : JSON.stringify(o)));
const ids = (p) => p.r.chat.log.all().map((m) => m.id), texts = (p) => p.r.chat.log.all().map((m) => m.text);
const alike = (what, ps, n) => until(what, () => ps.every((p) => ids(p).length === n && ids(p).join() === ids(ps[0]).join()), 8000);
const good = (more = {}) => ({ id: 'abcdefgh-123456', clock: 1, at: 1, user: 'eve1', name: 'Eve', colour: '#2e86ab', text: 'hi', ...more });
const start = async (names, hub) => { const w = new World('official', hub), ps = [await w.browser(names[0]).visit('room', { design: START })]; for (const n of names.slice(1)) ps.push(await w.browser(n).visit('room')); await until('all here', () => ps.every((p) => p.r.mode === 'live' && p.r.line.peers().length === ps.length - 1)); return [w, ...ps]; };

test('three people write at the same moment: every message once, in one order, and none of it touches the part', async () => {
  const [w, a, b, c] = await start(['Ada', 'Bo', 'Cy'], { delayMs: [0, 40], loss: 0.2 }); try {
    await calm([a, b, c]); await sleep(300); const was = [a, b, c].map((p) => [p.r.merger.log.hash, p.app.opened, p.browser.disk.get('room').length]);
    for (let i = 0; i < 20; i++) { for (const p of [a, b, c]) p.r.chat.send(`${p.browser.name} ${i}`); await sleep(5); }
    await alike('60 messages', [a, b, c], 60); assert.equal(new Set(ids(a)).size, 60); assert.deepEqual(texts(b), texts(c)); await sleep(100);
    for (const n of ['Ada', 'Bo', 'Cy']) assert.deepEqual(texts(c).filter((t) => t.startsWith(n)), Array.from({ length: 20 }, (_, i) => `${n} ${i}`), 'each one\'s own in the order written');
    assert.deepEqual([a, b, c].map((p) => [p.r.merger.log.hash, p.app.opened, p.browser.disk.get('room').length]), was); await a.r.session.undo(); assert.equal(ids(a).length, 60);
  } finally { await w.end(); }
});

test('who comes late gets the earlier ones; coming back does not double them; when all have left, they are gone', async () => {
  const [w, a, b] = await start(['Ada', 'Bo']); try {
    a.r.chat.send('one'); await alike('one', [a, b], 1); b.r.chat.send('two'); await alike('two', [a, b], 2); const c = await w.browser('Cy').visit('room'); await alike('Cy has them', [a, b, c], 2);
    await b.close(); a.r.chat.send('three'); const b2 = await b.browser.visit('room'); await alike('Bo is back', [a, c, b2], 3); b2.r.chat.send('four'); await alike('four', [a, c, b2], 4); await sleep(300); assert.deepEqual(texts(a), ['one', 'two', 'three', 'four']);
    for (const p of [a, b2, c]) await p.close(); const a2 = await a.browser.visit('room'); await sleep(300); assert.equal(a2.r.mode, 'live'); assert.equal(ids(a2).length, 0);
  } finally { await w.end(); }
});

test('what was written while a line was down, or alone, comes later; a long history comes in parts', async () => {
  const [w, a, b] = await start(['Ada', 'Bo']); try {
    a.r.line.held = true; a.r.chat.send('nobody hears this'); await sleep(50); assert.equal(ids(b).length, 0); a.r.line.held = false; await alike('it came', [a, b], 1);
    await b.r.disconnect(); b.r.chat.send('from Bo, away'); a.r.chat.send('from Ada, meanwhile'); await b.r.connect(); await alike('both', [a, b], 3);
    for (let i = 0; i < KEEP + 30; i++) a.r.chat.send(i + 'é'.repeat(900)); await alike('the newest 200', [a, b], KEEP); const c = await w.browser('Cy').visit('room'); await alike('and for Cy, over 64 KB', [a, b, c], KEEP); assert.equal(texts(c).at(-1).slice(0, 3), String(KEEP + 29));
  } finally { await w.end(); }
});

test('who only looks can write too; a copy of one\'s own begins with an empty chat', async () => {
  const [w, a, b, c] = await start(['Ada', 'Bo', 'Cy']); try {
    for (const p of [a, b, c]) await p.close(); const b2 = await b.browser.visit('room'), c2 = await c.browser.visit('room'); await until('both look', () => b2.r.mode === 'look' && c2.r.mode === 'look' && b2.r.line.peers().length === 1);
    b2.r.chat.send('Is Ada coming?'); await alike('Cy hears it', [b2, c2], 1); assert.equal(b2.r.mode, 'look'); const own = await b.browser.visit('copy', { design: b2.r.merger.result().design }); await sleep(200); assert.equal(ids(own).length, 0); assert.equal(ids(b2).length, 1);
  } finally { await w.end(); }
});

test('nothing from outside is trusted: kinds, sizes, borrowed names, unasked histories, clocks at the end of time', async () => {
  for (const x of [null, 1, [], {}, good({ id: 5 }), good({ id: '<b>' }), good({ user: '' }), good({ user: {} }), good({ clock: 0 }), good({ clock: 1.5 }), good({ clock: 2 ** 41 }), good({ clock: '1' }), good({ at: -1 }), good({ text: 5 }), good({ text: '' }), good({ text: ' \n ' }), good({ text: 'x'.repeat(MAX_TEXT + 1) }), good({ text: ['a'] })]) assert.equal(clean(x), null, JSON.stringify(x)?.slice(0, 80));
  assert.deepEqual(Object.keys(clean({ ...good(), extra: 1 })).sort(), ['at', 'clock', 'colour', 'id', 'name', 'text', 'user']); assert.equal(clean(good({ colour: 'url(x)' })).colour.length, 7); assert.equal(clean(good({ name: 'x'.repeat(99) })).name.length, 24); assert.equal(plainText('a\u202Eb\u0007c\nd', 99), 'ab c d'); assert.equal(clean(good({ text: '<script>1</script>' })).text, '<script>1</script>');
  const [w, a, b] = await start(['Ada', 'Bo']); try {
    const say = (channel, o) => b.r.line.sendReliable(a.r.line.id, raw(o), { channel });
    for (const o of ['', '{', 'null', '[1]', new Uint8Array(60_000), good({ text: 5 }), good({ id: 'x' })]) for (const ch of [CHAT, HISTORY, ASK]) await say(ch, o);
    await say(CHAT, { ...good({ text: 'y' }), extra: 'x'.repeat(20_000) }); await say(HISTORY, { items: [good()], last: true }); await sleep(60); assert.equal(ids(a).length, 0, 'nothing of that is shown'); assert.equal(a.events.filter((e) => e.type === 'trouble').length, 0);
    await say(CHAT, good({ user: a.r.me.id, name: 'Ada', clock: 2 ** 40 })); await until('shown', () => ids(a).length === 1); const m = a.r.chat.log.all()[0]; assert.equal(m.name, 'Bo', 'under the name of who sent it'); assert.equal(m.user, b.r.me.id);
    a.r.chat.send('still works'); a.r.chat.send('and again'); await sleep(100); assert.ok(texts(b).includes('still works') && texts(b).includes('and again'));
    b.r.line.broadcast(raw(good({ id: 'broadcast-12345' })), { channel: CHAT }); await sleep(50); assert.ok(!ids(a).includes('broadcast-12345'));
  } finally { await w.end(); }
});

test('somebody who always claims to have something else is asked three times, not for ever', async () => {
  const [w, a, b] = await start(['Ada', 'Bo']); try {
    let asked = 0, t = Date.now(); const send = a.r.line.sendReliable.bind(a.r.line); a.r.line.sendReliable = (to, d, o) => { if (o.channel === ASK) asked++; return send(to, d, o); };
    b.r.chat.detach(); a.r.chat.send('x'); a.r.chat.hears = () => {}; a.r.chat.others = [{ peer: b.r.line.id, n: 3, hash: 'liar' }]; a.r.chat.now = () => (t += 4000); for (let i = 0; i < 20; i++) a.r.chat.check(); assert.equal(asked, 3);
  } finally { await w.end(); }
});

test('a page from before the chat is left alone, and the part still goes over', async () => {
  const [w, a, b] = await start(['Ada', 'Bo']); try {
    b.r.chat.detach(); b.r.chat.log.digest = () => undefined; b.r.tell(true); a.r.chat.send('hello?'); a.hole(4); await until('the part goes over', () => b.app.d.features.length === 2); await sleep(900); assert.equal(a.events.filter((e) => e.type === 'trouble').length, 0); assert.equal(ids(a).length, 1);
  } finally { await w.end(); }
});

test('the log keeps the newest and one order, whatever comes first', () => {
  const all = Array.from({ length: 12 }, (_, i) => clean(good({ id: `message-${String(i).padStart(4, '0')}`, clock: 1 + (i >> 1), at: 9 }))), x = new ChatLog(8), y = new ChatLog(8); for (const m of all) x.add(m); for (const m of [...all].reverse()) y.add(m); assert.deepEqual(x.all(), y.all()); assert.equal(x.all().length, 8); assert.equal(x.add(all[11]), false); assert.equal(x.add(all[0]), false); assert.deepEqual(x.digest(), y.digest());
});
