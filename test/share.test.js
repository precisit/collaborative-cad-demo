// A page joins a room only when others may have the link: a part that has not been shared takes no room, and sharing it
// later carries everything made so far to the first guest. SYNTHETIC, but for the last test, which reads the page's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { START, World, calm, sleep, until } from './helpers/browsers.js';
import { cutOff, hashOf, isUnshared, joins, roomIn, roomName, shareLink } from '../src/rules.js';

const names = (p) => p.app.d.features.map((f) => f.name), alone = { online: false };
/** As the page does after opening a part (main.js, openRoom). */
const asThePage = async (browser, room, how = {}) => { const p = await browser.visit(room, { ...how, ...alone }); if (p.r.shared) p.r.connect(); return p; };

test('the address of a part says whether it has been shared; the link is the room and nothing else', () => {
  const room = roomName(); assert.equal(hashOf(room, true), '#' + room); assert.equal(roomIn(hashOf(room, true)), room); assert.equal(roomIn(hashOf(room, false)), room);
  assert.ok(isUnshared(hashOf(room, false))); assert.ok(!isUnshared(hashOf(room, true))); assert.equal(shareLink('http://localhost:8080/demo/?test=1' + hashOf(room, false), room), 'http://localhost:8080/demo/#' + room);
  for (const bad of ['', '#', '#unshared/', '#unshared/short', '#unshared/' + room + '/x', 'unshared/' + room, room]) assert.equal(roomIn(bad), null, bad);
});

test('alone: no room, also after closing and opening again; then sharing carries all of it to the first guest', async () => {
  const w = new World(); try {
    const ada = w.browser('Ada'), a = await asThePage(ada, 'room', { design: START }); assert.equal(a.r.shared, false); assert.equal(a.r.mode, 'live');
    a.hole(1); await until('one edit', () => w.made.length === 1); a.hole(2); await until('two edits', () => w.made.length === 2); await a.close();
    const a2 = await asThePage(ada, 'room'); assert.equal(a2.r.shared, false); assert.equal(a2.r.mode, 'live'); assert.deepEqual(names(a2), ['Box1', 'Hole1', 'Hole2']); a2.hole(3); await until('three', () => w.made.length === 3); await sleep(150);
    assert.equal(w.hubs.size, 0, 'nobody has joined a room so far'); assert.equal(a2.r.line, null);
    a2.r.share(); assert.equal(a2.r.shared, true); a2.r.share(); await until('Ada to be in the room', () => a2.r.line); assert.equal(w.hubs.size, 1); await sleep(50); assert.equal(a2.r.others().size, 0, 'pressed twice, joined once');
    const b = await asThePage(w.browser('Bo'), 'room'); await until('Bo to be at work', () => b.r.mode === 'live'); assert.ok(await calm([a2, b])); assert.deepEqual(names(b), ['Box1', 'Hole1', 'Hole2', 'Hole3']);
    assert.deepEqual(new Set(b.r.merger.log.ops.keys()), new Set(a2.r.merger.log.ops.keys())); assert.equal(b.r.merger.log.hash, a2.r.merger.log.hash); for (const id of w.made) assert.ok(b.r.merger.log.ops.has(id));
    b.hole(4); a2.hole(5); assert.ok(await calm([a2, b])); await until('both edits on both sides', () => names(a2).length === 6 && names(b).length === 6); assert.deepEqual(names(a2), names(b));
  } finally { await w.end(); }
});

test('a guest who comes while the host is still joining gets the part too', async () => {
  const w = new World('official', { delayMs: [20, 60] }); try {
    const a = await asThePage(w.browser('Ada'), 'room', { design: START }); a.hole(1); await until('an edit', () => w.made.length === 1);
    const b = await asThePage(w.browser('Bo'), 'room'); await sleep(200); assert.equal(b.r.mode, 'nothing', 'not shared yet, so nothing to see'); a.r.share();
    await until('Bo to be at work', () => b.r.mode === 'live'); assert.ok(await calm([a, b])); assert.deepEqual(names(b), ['Box1', 'Hole1']);
  } finally { await w.end(); }
});

test('once shared, it stays shared: the host joins again by itself, also after a crash and with an empty list; a guest always joins', async () => {
  const w = new World(); try {
    const ada = w.browser('Ada'), bo = w.browser('Bo'), a = await asThePage(ada, 'room', { design: START }); a.r.share(); const b = await asThePage(bo, 'room'); await until('Bo', () => b.r.mode === 'live'); await calm([a, b]);
    await a.crash(); ada.parts = {}; b.hole(1); await sleep(60); const a2 = await asThePage(ada, 'room'); assert.equal(a2.r.shared, true); assert.ok(a2.r.standing.host); assert.ok(await calm([a2, b])); assert.deepEqual(names(a2), ['Box1', 'Hole1']);
    await a2.close(); await b.close(); const b2 = await asThePage(bo, 'room'); assert.equal(b2.r.shared, true); assert.equal(b2.r.mode, 'look'); assert.ok(b2.r.wanted);
    const c = await asThePage(w.browser('Cy'), 'elsewhere'); assert.equal(c.r.shared, true, 'whoever comes by a link joins, whatever is there'); assert.ok(c.r.wanted);
  } finally { await w.end(); }
});

test('a copy of one\'s own is not shared, whatever the part it was made from was', async () => {
  const w = new World(); try {
    const bo = w.browser('Bo'), a = await asThePage(w.browser('Ada'), 'room', { design: START }); a.r.share(); const b = await asThePage(bo, 'room'); await until('Bo', () => b.r.mode === 'live'); const design = structuredClone(b.r.merger.result().design); await b.close();
    const c = await asThePage(bo, 'copy', { design }); await sleep(100); assert.equal(c.r.shared, false); assert.deepEqual([...w.hubs.keys()], ['room']);
  } finally { await w.end(); }
});

test('a part from before this rule has no note of it: it joins as it always did', async () => {
  const w = new World(); try {
    const ada = w.browser('Ada'), a = await asThePage(ada, 'room', { design: START }); a.r.info.delete('shared'); await sleep(20); assert.equal(a.r.shared, true); await a.close(); const a2 = await asThePage(ada, 'room'); assert.equal(a2.r.shared, true); assert.ok(a2.r.wanted);
  } finally { await w.end(); }
});

test('the page has one way into a room of its own accord, and it asks whether the part is shared', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8'), calls = main.match(/^.*\.connect\(\).*$/gm);
  assert.equal(calls.length, 2, calls.join('\n')); assert.match(calls[0], /if \(r\.shared\) r\.connect\(\); else/); assert.match(calls[1], /windows\.onmessage/); assert.match(main, /\$\('share'\)\.onclick = \(\) => \{\s+here\.share\(\);/);
});

test('somebody is there but cannot be reached: that is not an empty room, and it is over as soon as a link is up', async () => {
  const line = (present, peers = []) => ({ peers: () => peers, peersAtJoin: present === null ? null : { present, away: 0 } });
  assert.equal(cutOff(null, false), false); assert.equal(cutOff(line(0), false), false); assert.equal(cutOff(line(null), false), false, 'an older service does not say who is there');
  assert.equal(cutOff(line(1), false), true); assert.equal(cutOff(line(1, ['p']), false), false); assert.equal(cutOff(line(1), true), false, 'they were here and have left');
  const w = new World(); try {
    const a = await asThePage(w.browser('Ada'), 'room', { design: START }); a.r.share(); await until('Ada to be in the room', () => a.r.line); assert.equal(a.r.cutOff, false);
    // Bo's network lets nothing through at first: jsflow counts Ada, but no link comes up.
    const b = await w.browser('Bo').visit('room', alone), hub = w.room('room'), join = b.r.join; let through = false;
    b.r.join = async (room) => { const l = await join(room), peers = l.peers.bind(l); l.peers = () => (through ? peers() : []); l.peersAtJoin = { present: 1, away: 0 }; return l; };
    b.r.connect(); await until('Bo to be in the room', () => b.r.line); assert.equal(b.r.cutOff, true); assert.equal(b.r.mode, 'nothing');
    through = true; const ada = [...hub.rooms.keys()].find((id) => id !== b.r.line.id); b.r.line._emit('peer', ada, true); assert.equal(b.r.cutOff, false);
    await until('Bo to have the part', () => b.r.mode === 'live'); await a.close(); await until('Ada to be gone', () => !b.r.line.peers().length); assert.equal(b.r.cutOff, false, 'she has left: no fault of the connection');
  } finally { await w.end(); }
});

test('which addresses lead into a room with others: said before the page joins', async () => {
  const room = roomName(), link = hashOf(room, true), own = hashOf(room, false), host = (shared) => ({ role: 'host', shared });
  assert.equal(joins('', null), false); assert.equal(joins(link, null), true); assert.equal(joins(link, { role: 'guest' }), true, 'also when it was open here before');
  assert.equal(joins(own, null), true, 'somebody else\'s part that is not shared yet: the page waits in its room'); assert.equal(joins(own, null, true), false, 'a part begun in this window');
  for (const hash of [link, own]) { assert.equal(joins(hash, host(false)), false, 'the list has every part under its plain address'); assert.equal(joins(hash, host(true)), true); }
  assert.equal(joins(link, host(undefined)), true, 'a list from before this rule'); assert.equal(joins(own, host(undefined)), false);
  const w = new World(); try {
    const ada = w.browser('Ada'), a = await asThePage(ada, 'room', { design: START }); assert.equal(ada.parts.room.shared, false); a.r.share(); assert.equal(ada.parts.room.shared, true);
    const bo = w.browser('Bo'), b = await asThePage(bo, 'room'); await until('Bo to be at work', () => b.r.mode === 'live'); b.hole(1); await until('it to be in his list', () => bo.parts.room); assert.equal(bo.parts.room.role, 'guest'); assert.ok(joins(link, bo.parts.room));
  } finally { await w.end(); }
});
