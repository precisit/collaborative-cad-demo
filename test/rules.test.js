import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Slowness, Standing, WAYS, ago, names, parseShelf, refOf, roomIn, roomName, shareLink, shelfList, slowText, withRef } from '../src/rules.js';
import { MAX_VERSION, byteCapacity, encode, toSvg } from '../src/qr.js';

test('who may work: the host with the part, anybody who joins somebody at work, and from then on also alone', () => {
  const guest = new Standing({}); assert.equal(guest.update({ size: 0 }), 'nothing'); assert.equal(guest.update({ size: 5 }), 'look');
  assert.equal(guest.update({ size: 5, others: [{ live: false, size: 9 }] }), 'look', 'two who only look do not start each other');
  assert.equal(guest.update({ size: 5, others: [{ live: true, size: 6 }] }), 'look', 'not before what they have is here');
  assert.equal(guest.update({ size: 6, others: [{ live: true, size: 6 }] }), 'live'); assert.equal(guest.update({ size: 6, others: [] }), 'live');
  assert.equal(new Standing({ host: true }).update({ size: 0 }), 'nothing', 'a host whose copy is gone'); assert.equal(new Standing({ host: true }).update({ size: 1 }), 'live');
  assert.equal(new Standing({ way: WAYS.everyone }).update({ size: 0 }), 'live');
});
test('rooms cannot be guessed, links carry the room and nothing else, and fit a QR code', () => {
  const all = new Set(Array.from({ length: 1000 }, () => roomName())); assert.equal(all.size, 1000); for (const r of all) { assert.match(r, /^[A-Za-z0-9_-]{22}$/); assert.equal(roomIn('#' + r), r); }
  assert.equal(roomIn('#short'), null); assert.equal(roomIn('#' + 'a'.repeat(20) + '<script>'), null);
  const link = shareLink('http://localhost:8080/demo/?test=1&user=ada#old', roomName()); assert.match(link, /^http:\/\/localhost:8080\/demo\/#[\w-]{22}$/);
  assert.ok(byteCapacity(MAX_VERSION) >= 'https://jsflow.com/examples/cad/'.length + 23); assert.match(toSvg(encode(link), 'QR'), /^<svg/);
});
test('the link to jsflow takes along the label somebody came with, only one of the right shape, and nothing else of the address', async () => {
  const room = roomName(), from = (address) => { const { search } = new URL(address); return withRef('https://jsflow.com', refOf(search)); }, page = 'https://jsflow.com/examples/cad/';
  assert.equal(from(`${page}?ref=hn#${room}`), 'https://jsflow.com/?ref=hn'); assert.equal(from(`${page}?test=1&ref=x-ad&utm_source=x&as=Ada#${room}`), 'https://jsflow.com/?ref=x-ad');
  for (const none of ['', '?ref=', '?ref=HN', '?ref=a%20b', '?ref=a_b', '?ref=https%3A%2F%2Fx.example', '?ref=hn%0A', `?ref=${'a'.repeat(33)}`, '?utm_source=hn', '?REF=hn']) assert.equal(from(`${page}${none}#${room}`), 'https://jsflow.com/', none);
  assert.equal(from(`${page}#ref=hn`), 'https://jsflow.com/', 'the part after # stays here'); assert.equal(shareLink(`${page}?ref=hn#${room}`, room), `${page}#${room}`, 'whoever is invited came by nobody\'s label');
  const src = new URL('../src/', import.meta.url), html = await readFile(new URL('index.html', src), 'utf8'), main = await readFile(new URL('main.js', src), 'utf8'); assert.equal(html.split('href="https://jsflow.com"').length, 2); assert.ok(main.includes(`querySelectorAll('a[href="https://jsflow.com"]')`), 'the page finds its link by this address');
});
test('a broken list is an empty one', () => {
  const r = roomName(); for (const t of [null, '', '[]', '{"x":1}', '{', `{"${r}":{"role":"king","edited":1}}`]) assert.deepEqual(parseShelf(t), {});
  assert.deepEqual(shelfList(parseShelf(JSON.stringify({ [r]: { role: 'host', edited: 5 } }))), [{ room: r, role: 'host', edited: 5, title: 'Part', hostName: null }]);
  const odd = parseShelf(JSON.stringify({ [r]: { role: 'guest', edited: 5, title: { a: 1 }, hostName: ['x'], others: ['Bo', 5] } }))[r]; assert.deepEqual([odd.title, odd.hostName, odd.others], ['Part', null, ['Bo']]); assert.equal(parseShelf(JSON.stringify({ [r]: { role: 'guest', edited: 5, title: 'x'.repeat(99) } }))[r].title.length, 40);
  assert.equal(names(['A', 'B', 'C']), 'A, B and C'); assert.equal(ago(0, 7.3e6), '2 hours ago'); assert.equal(ago(0, 60e3), '1 minute ago');
});

test('the note on slow changes: three in a row make it come, two quick ones or a quiet minute make it go', () => {
  const s = new Slowness(), say = (...l) => l.map(([ms, now]) => s.opened(ms, now * 1000));
  assert.deepEqual(say([5000, 0], [700, 5], [700, 10], [5000, 15], [5000, 20]), [false, false, false, false, false]); assert.deepEqual(say([2500, 25]), [true]); assert.equal(s.seconds, 5); assert.deepEqual(say([700, 30]), [true], 'one quick one may be chance'); assert.deepEqual(say([700, 35]), [false]);
  assert.deepEqual(say([3000, 40], [3000, 45], [3000, 50]), [false, false, true]); assert.equal(s.look(109_000), true); assert.equal(s.look(111_000), false); assert.deepEqual(say([3000, 200], [3000, 270], [3000, 330]), [false, false, false], 'slow, but over two minutes apart: not "right now"');
  assert.match(slowText(2, { features: 21, faces: 94 }), /^Changes from others take about 2 seconds to show on this computer right now\. A busy computer/); assert.doesNotMatch(slowText(2, { features: 21, faces: 94 }), /holes/); assert.match(slowText(1, { features: 82, faces: 160 }), /about 1 second to show .* This part is large \(82 features\): fewer holes/);
});
