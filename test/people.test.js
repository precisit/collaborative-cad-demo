// Who is called what, and who comes and goes: first with a clock of our own, then with whole pages over y-jsflow's test hub. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AWAY_MS, Comings, GRACE_MS, LOST_MS, QUIET_MS, eventText, inBrackets, marks, withMark, woven } from '../src/people.js';
import { START, World, sleep, until } from './helpers/browsers.js';

/** A page of Ada's, looked at every half second. `here`: who is there now, id -> { name, hidden }. */
class Page {
  constructor() { this.c = new Comings({ me: 'ada' }); this.t = 1e6; this.line = 1; this.clock = 0; this.here = {}; this.name = 'Ada'; this.look(); }
  look() { this.c.update([{ id: 'ada', name: this.name, label: this.name }, ...Object.entries(this.here).map(([id, p]) => ({ id, label: p.name, peers: p.peers ?? [p.peer ?? id], hidden: false, ...p }))], { line: this.line, clock: this.clock, now: this.t }); }
  pass(ms) { for (let k = 0; k < ms; k += 500) { this.t += 500; this.look(); } return this; }
  get said() { return this.c.events.map(eventText); }
}
const settled = (here = {}) => { const p = new Page(); p.here = here; return p.pass(QUIET_MS + 500); };

test('who was here before me is not announced, who comes later is, once', () => {
  const alone = new Comings({ me: 'ada' }), ada = { id: 'ada', name: 'Ada', label: 'Ada' }; alone.update([ada], { line: 1, first: true, now: 0 }); alone.update([ada, { id: 'bo', name: 'Bo', label: 'Bo', peers: [2] }], { line: 1, first: true, now: 1000 }); assert.deepEqual(alone.events.map(eventText), ['Bo joined'], 'I was the first: at once');
  const p = settled({ bo: { name: 'Bo' } }); assert.deepEqual(p.said, []); p.here.cy = { name: 'Cy' }; p.pass(60_000); assert.deepEqual(p.said, ['Cy joined']);
});
test('a goodbye is "left", but only after the time a reload may take', () => {
  const p = settled({ bo: { name: 'Bo', peer: 7 } }); delete p.here.bo; p.c.down(7, { left: true, at: p.t }); p.pass(GRACE_MS - 1000); assert.deepEqual(p.said, []); p.here.bo = { name: 'Bo', peer: 8 }; p.pass(60_000); assert.deepEqual(p.said, [], 'a reload says nothing');
  delete p.here.bo; p.c.down(8, { left: true, at: p.t }); p.pass(GRACE_MS + 1000); assert.deepEqual(p.said, ['Bo left']); p.pass(LOST_MS * 2); assert.deepEqual(p.said, ['Bo left']); p.here.bo = { name: 'Bo', peer: 9 }; p.pass(1000); assert.deepEqual(p.said, ['Bo joined'], 'the last state');
});
test('who takes their presence back while the connection stands has said goodbye too; who fades out has not', () => {
  const p = settled({ bo: { name: 'Bo', peer: 7 } }); delete p.here.bo; p.pass(1000); p.c.down(7, { left: false, at: p.t }); p.pass(GRACE_MS); assert.deepEqual(p.said, ['Bo left']);
  const q = settled({ bo: { name: 'Bo', peer: 7 } }); delete q.here.bo; q.c.update([{ id: 'ada', name: 'Ada', label: 'Ada' }], { line: 1, faded: true, now: q.t }); q.pass(GRACE_MS + 500); assert.deepEqual(q.said, ['Bo is away']);
});
test('without a goodbye: away first, left after five minutes; back in time is "back"', () => {
  const p = settled({ bo: { name: 'Bo' } }); p.c.down('bo', { left: false, at: p.t - 3000 }); delete p.here.bo; p.pass(GRACE_MS - 4000); assert.deepEqual(p.said, []); p.pass(2000); assert.deepEqual(p.said, ['Bo is away']); p.clock = 1; p.c.up('bo'); p.here.bo = { name: 'Bo' }; p.pass(1000); assert.deepEqual(p.said, ['Bo is away', 'Bo is back']);
  p.clock = 2; p.c.down('bo', { left: false, at: p.t - 3000 }); delete p.here.bo; p.pass(LOST_MS - 4000); assert.equal(p.said.at(-1), 'Bo is away'); p.clock = 3; p.pass(2000); assert.deepEqual(p.said.slice(-2), ['Bo is away', 'Bo left']);
});
test('the ten seconds count from when the connection broke, not from when the presence ran out; a line that recovers starts anew', () => {
  const p = settled({ bo: { name: 'Bo', peer: 7 } }); p.c.down(7, { left: false, at: p.t }); p.pass(4000); delete p.here.bo; p.pass(5000); assert.deepEqual(p.said, []); p.pass(1500); assert.deepEqual(p.said, ['Bo is away']);
  const q = settled({ bo: { name: 'Bo', peer: 7 } }); q.c.down(7, { left: false, at: q.t }); q.pass(2000); q.c.up(7); q.pass(60_000); q.c.down(7, { left: false, at: q.t }); q.pass(3000); delete q.here.bo; q.pass(6000); assert.deepEqual(q.said, []); q.pass(1500); assert.deepEqual(q.said, ['Bo is away']);
});
test('a hidden page is away after a minute; a look at another tab says nothing', () => {
  const p = settled({ bo: { name: 'Bo' } }); p.here.bo.hidden = true; p.pass(AWAY_MS - 1000); p.here.bo.hidden = false; p.pass(5000); assert.deepEqual(p.said, []);
  p.here.bo.hidden = true; p.pass(AWAY_MS + 1000); assert.deepEqual(p.said, ['Bo is away']); p.pass(LOST_MS * 2); assert.deepEqual(p.said, ['Bo is away'], 'hidden for long is still away'); p.clock++; p.here.bo.hidden = false; p.pass(1000); assert.deepEqual(p.said, ['Bo is away', 'Bo is back']);
  p.here.bo.hidden = true; p.pass(AWAY_MS + 1000); p.c.down('bo', { left: false, at: p.t - 3000 }); delete p.here.bo; p.pass(GRACE_MS * 2); assert.deepEqual(p.said, ['Bo is away', 'Bo is away'], 'hidden, then cut off: said once'); });
test('somebody with two windows is there until the last one is closed', () => {
  const p = settled({ bo: { name: 'Bo', peers: [7, 8] } }); p.here.bo.peers = [8]; p.c.down(7, { left: true, at: p.t }); p.pass(60_000); assert.deepEqual(p.said, []); delete p.here.bo; p.c.down(8, { left: true, at: p.t }); p.pass(GRACE_MS + 500); assert.deepEqual(p.said, ['Bo left']);
  const q = settled({ bo: { name: 'Bo', peers: [7, 8] } }); q.here.bo.peers = [7]; q.c.down(8, { left: true, at: q.t }); q.pass(1000); q.c.down(7, { left: false, at: q.t - 3000 }); delete q.here.bo; q.pass(GRACE_MS); assert.deepEqual(q.said, ['Bo is away'], 'the last one broke off');
});
test('nothing is said of the others while I have no connection myself, or slept', () => {
  const p = settled({ bo: { name: 'Bo' }, cy: { name: 'Cy' } }); p.line = null; p.here = {}; p.pass(LOST_MS * 2); assert.deepEqual(p.said, []); p.line = 2; p.pass(3000); p.here = { bo: { name: 'Bo' }, cy: { name: 'Cy' }, di: { name: 'Di' } }; p.pass(60_000); assert.deepEqual(p.said, []);
  p.here = {}; p.pass(1000); p.t += 3_600_000; p.pass(GRACE_MS - 1500); assert.deepEqual(p.said, []); p.here = { bo: { name: 'Bo' }, cy: { name: 'Cy' }, di: { name: 'Di' } }; p.pass(60_000); assert.deepEqual(p.said, []);
});
test('new names, also my own; several in a row become one, and back to the first one none', () => {
  const p = settled({ bo: { name: 'Bo' } }); p.here.bo.name = 'Bob'; p.pass(500); p.here.bo.name = 'Robert'; p.pass(500); assert.deepEqual(p.said, ['Bo renamed to Robert']); p.here.bo.name = 'Bo'; p.pass(500); assert.deepEqual(p.said, []);
  p.name = 'Ann'; p.look(); assert.deepEqual(p.said, ['Ada renamed to Ann']); p.here.bo.name = 'Ada'; p.pass(500); assert.deepEqual(p.said, ['Ada renamed to Ann', 'Bo renamed to Ada']); p.name = 'Eve'; p.look(); assert.deepEqual(p.said, ['Ada renamed to Ann', 'Bo renamed to Ada', 'Ann renamed to Eve'], 'somebody else\'s in between: both stay');
  const q = settled(); q.here.cy = { name: 'Guest 412' }; q.pass(1000); q.here.cy.name = 'Cy'; q.pass(1000); assert.deepEqual(q.said, ['Guest 412 joined', 'Guest 412 renamed to Cy']); delete q.here.cy; q.c.down('cy', { left: true, at: q.t }); q.pass(GRACE_MS + 1000); assert.deepEqual(q.said, ['Guest 412 renamed to Cy', 'Cy left']);
});
test('two of the same name: who had it first keeps it bare, and the messages of somebody who left are not taken for theirs', () => {
  const of = (...l) => Object.fromEntries(marks(l)), p = (id, name, since, here = true) => ({ id, name, since, here });
  assert.deepEqual(of(p('b', 'Ada', 5), p('a', 'Bo', 1)), { a: '', b: '' }); assert.deepEqual(of(p('b', 'Ada', 5), p('a', ' ada', 9)), { b: '', a: '2' }); assert.deepEqual(of(p('b', 'Ada', 5), p('a', 'Ada', 5)), { a: '', b: '2' }); assert.deepEqual(of(p('b', 'Ada', 5), p('a', 'A\u200bda', 9), p('c', 'ＡDA', 10)), { b: '', a: '2', c: '3' });
  assert.deepEqual(of(p('b', 'Ada', 5), p('a', 'Ada', undefined, false), p('c', 'Ada', undefined, false)), { b: '', a: 'left', c: 'left, 2' }); assert.deepEqual(of(p('a', 'Ada', undefined, false)), { a: '' });
  assert.equal(inBrackets('2', 'you'), '(2, you)'); assert.equal(inBrackets('', 'you'), '(you)'); assert.equal(inBrackets('', ''), ''); assert.equal(withMark('Ada', '2'), 'Ada (2)'); assert.equal(withMark('Ada', ''), 'Ada');
});
test('events stand between the messages of their time, and go when those go', () => {
  const m = (clock) => ({ clock, id: 'm' + clock }), e = (clock, n) => ({ clock, id: 'e' + n }), order = (...a) => woven(...a).map((x) => (x.message ?? x.event).id).join(' ');
  assert.equal(order([m(1), m(2), m(2), m(3)], [e(0, 1), e(2, 2), e(2, 3), e(9, 4)]), 'e1 m1 m2 m2 e2 e3 m3 e4'); assert.equal(order([], [e(0, 1)]), 'e1'); assert.equal(order([m(5), m(6)], [e(2, 1), e(5, 2)], true), 'm5 e2 m6');
});

// ---- whole pages
const rename = (p, name) => { Object.assign(p.r.me, { name, typed: Date.now() }); p.r.look(); };
const written = (p) => p.r.chat.log.all().map((m) => { const { name, mark } = p.r.named().get(m.user); return `${withMark(name, mark)}: ${m.text}`; });
const all = (what, ps, want) => until(what, () => ps.every((p) => written(p).join('|') === want.join('|')), 6000).catch(() => assert.deepEqual(ps.map(written), ps.map(() => want), what));

test('a message belongs to a person: a new name changes the old ones too, for everybody, also after leaving and for who comes late', async () => {
  const w = new World('official', { delayMs: [0, 20], loss: 0.1 }), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }), b = await w.browser('Bo').visit('room'); try {
    await until('both', () => b.r.mode === 'live' && a.r.line.peers().length === 1); a.r.chat.send('one'); await all('one', [a, b], ['Ada: one']); b.r.chat.send('two'); await all('two', [a, b], ['Ada: one', 'Bo: two']);
    rename(a, 'Ann'); await all('Ada is Ann', [a, b], ['Ann: one', 'Bo: two']); rename(b, 'Ada'); await all('Bo takes the name Ada', [a, b], ['Ann: one', 'Ada: two']);
    rename(a, 'Ada'); await all('both are Ada', [a, b], ['Ada (2): one', 'Ada: two']); rename(a, 'Ann'); await all('and not any more', [a, b], ['Ann: one', 'Ada: two']);
    const c = await w.browser('Cy').visit('room'); await all('Cy, who came late', [a, b, c], ['Ann: one', 'Ada: two']);
    await a.close(); await sleep(300); await all('Ann has left', [b, c], ['Ann: one', 'Ada: two']); const d = await w.browser('Di').visit('room'); await all('Di never saw Ann', [b, c, d], ['Ann: one', 'Ada: two']);
    rename(b, 'Ann'); await all('Bo takes the name of somebody who is not here', [d], ['Ann (left): one', 'Ann: two']); assert.equal(b.events.filter((e) => e.type === 'trouble').length, 0);
  } finally { await w.end(); }
});
const count = (p) => p.r.here().size, list = (p) => [...p.r.here().values()].map((x) => `${x.name}${x.windows.length > 1 ? ' ' + x.windows.length : ''} ${x.colour}`).sort().join('|');
test('who comes back in the same browser is the same person: old messages, the list, and no mark for themselves', async () => {
  const w = new World('official'), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }), bo = w.browser('Bo'), b = await bo.visit('room'); try {
    await until('both', () => b.r.mode === 'live' && a.r.line.peers().length === 1); b.r.chat.send('one'); await all('one', [a, b], ['Bo: one']); const since = a.r.names.get(b.r.me.id).since; await b.close(); await sleep(200); const b2 = await bo.visit('room'); b2.r.chat.send('two'); await all('two', [a, b2], ['Bo: one', 'Bo: two']);
    assert.equal(b2.r.me.id, b.r.me.id); assert.notEqual(b2.r.me.window, b.r.me.window); assert.equal(a.r.names.get(b2.r.me.id).since, since, 'has had the name since the first visit'); assert.equal(count(a), 2);
    const c = await w.browser('Bo').visit('room'); c.r.chat.send('three'); await all('another Bo', [a, b2, c], ['Bo: one', 'Bo: two', 'Bo (2): three']); await b2.close(); await sleep(200); const b3 = await bo.visit('room'); await until('here', () => count(b3) === 3); await all('and back again: still the first', [a, b3, c], ['Bo: one', 'Bo: two', 'Bo (2): three']);
    const copy = await bo.visit('another room', { design: START }); assert.notEqual(copy.r.me.id, b.r.me.id, 'in another room nobody can tell');
  } finally { await w.end(); }
});
test('two windows of one browser are one person with one name and one colour; undo and what is asked belong to the window', async () => {
  const w = new World('official', { delayMs: [0, 10] }), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }), bo = w.browser('Bo'), b = await bo.visit('room'), b2 = await bo.visit('room'), c = await w.browser('Cy').visit('room'); try {
    await until('all', () => [a, b, b2, c].every((p) => p.r.mode === 'live' && p.r.others().size === 3 && count(p) === 3)); await until('one colour each, the same everywhere', () => new Set([a, b, b2, c].map(list)).size === 1 && new Set(list(a).split('|').map((x) => x.split(' ').at(-1))).size === 3); assert.match(list(a), /Bo 2 #/);
    const a2 = await ada.visit('room'); await until('and with two of Ada\'s', () => new Set([a, a2, b, b2, c].map(list)).size === 1 && count(a) === 3 && new Set(list(a).split('|').map((x) => x.split(' ').at(-1))).size === 3); await a2.close();
    b.hole(2); await until('there', () => [a, b, b2, c].every((p) => p.shows().includes('Hole2'))); assert.deepEqual(await b2.r.session.undo(), { empty: true }, 'the other window has nothing to undo'); assert.equal((await b.r.session.undo()).nothing, false); await until('gone', () => [a, b, b2, c].every((p) => !p.shows().includes('Hole2')));
    b.hole(3); await until('there', () => [a, b, b2, c].every((p) => p.shows().includes('Hole3'))); const maker = (p) => p.r.merger.result().edits.at(-1).user; assert.equal(a.r.nameOf(maker(a)), 'Bo'); assert.equal(b.r.nameOf(maker(b)), 'you'); assert.equal(b2.r.nameOf(maker(b2)), 'your other window'); assert.deepEqual([b, b2, a].map((p) => p.r.isForMe(b.r.me.window)), [true, false, false]);
    rename(b, 'Bert'); await until('in every window', () => b2.r.me.name === 'Bert' && [a, b, b2, c].every((p) => list(p).includes('Bert 2') && [...p.r.others().values()].every((x) => x.user.name !== 'Bo'))); assert.ok(b2.events.some((e) => e.type === 'me')); a.r.notice(); assert.deepEqual(a.r.comings.events.map(eventText).filter((t) => /renamed/.test(t)), ['Bo renamed to Bert']);
    await b.close(); await until('one window left', () => [a, b2, c].every((p) => p.r.others().size === 2)); assert.equal(count(a), 3); assert.deepEqual([b2, a].map((p) => p.r.isForMe(b.r.me.window)), [true, false], 'asked in the window that is left'); assert.equal(b2.r.nameOf(b.r.me.window), 'you'); assert.equal(a.r.nameOf(b.r.me.window), 'Bert');
    assert.equal([a, b, b2, c].flatMap((p) => p.events).filter((e) => e.type === 'trouble' || e.type === 'differs').length, 0);
  } finally { await w.end(); }
});
test('a new name stays, also when another window still says the old one', async () => {
  const w = new World('official', { delayMs: [5, 5] }), a = await w.browser('Ada').visit('room', { design: START }), bo = w.browser('Bo'), b = await bo.visit('room'), b2 = await bo.visit('room'), { id } = b.r.me; try {
    await until('both windows', () => a.r.here().get(id)?.windows.length === 2 && b2.r.others().size === 2); const heard = [], hear = () => heard.push(a.r.called(id)); a.r.awareness.on('change', hear); a.r.people.observe(hear);      // the two ways a name comes
    rename(b, 'Bert'); assert.equal(b2.r.me.name, 'Bo', 'it has not heard of it yet'); b2.r.tell(true); await until('in every window', () => b2.r.me.name === 'Bert' && [...a.r.others().values()].every((x) => x.user.name === 'Bert')); await sleep(30);
    assert.deepEqual([...new Set(heard.slice(heard.indexOf('Bert')))], ['Bert']); rename(b2, 'Bea'); await until('and from the other window', () => a.r.called(id) === 'Bea'); await until('there too', () => b.r.me.name === 'Bea'); assert.equal(a.r.called(id), 'Bea');
  } finally { await w.end(); }
});
test('of two names of mine the one written last counts, also when the browser has lost it', async () => {
  const w = new World('official'), ada = w.browser('Ada'), a = await ada.visit('room', { design: START }); try {
    rename(a, 'Ann'); await sleep(20); await a.close(); const a2 = await ada.visit('room'); assert.equal(a2.r.me.name, 'Ann', 'given by the part'); await a2.close(); ada.typed = ['Eve', Date.now()]; const a3 = await ada.visit('room'); assert.equal(a3.r.called(a3.r.me.id), 'Eve', 'written in another room meanwhile'); assert.equal(a3.r.names.get(a3.r.me.id).name, 'Eve');
  } finally { await w.end(); }
});
test('nobody\'s colour changes because somebody comes', async () => {
  for (let i = 0; i < 4; i++) {
    const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }); try {
      const colour = (p) => p.r.awareness.getLocalState().user.colour, adas = colour(a); assert.ok(adas);
      const b = await w.browser('Bo').visit('room'); await until('two colours', () => a.r.others().size === 1 && b.r.others().size === 1 && colour(a) !== colour(b)); assert.equal(colour(a), adas); await sleep(150); const bos = colour(b);
      const c = await w.browser('Cy').visit('room'); await until('three', () => [a, b, c].every((p) => p.r.others().size === 2) && new Set([a, b, c].map(colour)).size === 3); await sleep(150); assert.deepEqual([colour(a), colour(b)], [adas, bos]); assert.equal(new Set([a, b, c].map(list)).size, 1);
    } finally { await w.end(); }
  }
});
test('closing a page is a goodbye, a crash is not', async () => {
  const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'), c = await w.browser('Cy').visit('room'); try {
    await until('all', () => a.r.others().size === 2 && [b, c].every((p) => p.r.mode === 'live')); a.r.notice(); await b.close(); await c.crash(); await until('both gone', () => a.r.others().size === 0, 6000); await sleep(50); const of = (p) => { const { bye, goneAt } = a.r.comings.known.get(p.r.me.id); return [bye, goneAt !== null]; }; assert.deepEqual(of(b), [true, true]); assert.deepEqual(of(c), [false, true]);
  } finally { await w.end(); }
});
test('also of somebody who only looked: the history says what they were called last', async () => {
  const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }), bo = w.browser('Bo'), cy = w.browser('Cy'), b = await bo.visit('room'), c = await cy.visit('room'); try {
    await until('all', () => [b, c].every((p) => p.r.mode === 'live')); for (const p of [a, b, c]) await p.close(); const b2 = await bo.visit('room'), c2 = await cy.visit('room'); await until('two who look', () => b2.r.line.peers().length === 1 && c2.r.others().size === 1); assert.equal(b2.r.mode, 'look');
    b2.r.chat.send('hello'); await all('hello', [b2, c2], ['Bo: hello']); rename(b2, 'Bert'); await all('Bert', [b2, c2], ['Bert: hello']); await b2.close(); await sleep(300); const d = await w.browser('Di').visit('room'); await all('and for Di', [c2, d], ['Bert: hello']);
  } finally { await w.end(); }
});
test('presence from outside: names of any kind and length do no harm', async () => {
  const w = new World('official'), a = await w.browser('Ada').visit('room', { design: START }), b = await w.browser('Bo').visit('room'); try {
    await until('both', () => b.r.mode === 'live' && a.r.others().size === 1); b.r.chat.send('hi'); await all('hi', [a], ['Bo: hi']);
    for (const [name, want] of [['x'.repeat(500), 'x'.repeat(24)], ['a\u202Eb\nc', 'ab c'], ['', 'Someone'], [{}, 'Someone'], [null, 'Someone']]) { rename(b, name); await until(`it is ${want}`, () => written(a)[0] === `${want}: hi`); }
    assert.equal(a.events.filter((e) => e.type === 'trouble').length, 0);
  } finally { await w.end(); }
});
