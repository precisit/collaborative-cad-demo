import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Start } from '../src/start.js';

const wait = (s, seconds) => { for (let i = 0; i < seconds; i++) s.second(); return s.stands; };

test('a start that goes on says nothing, however long it takes', () => {
  const s = new Start();
  for (let i = 0; i < 20; i++) { assert.equal(wait(s, 20), false); s.at('load'); }     // a slow line: something arrives every 20 seconds
  s.at('start'); assert.equal(wait(s, 20), false);
  s.preparing(70); s.at('empty'); assert.equal(s.step, 'graphics'); assert.equal(s.long, false); assert.equal(wait(s, 100), false); s.preparing(69); assert.equal(s.long, true);
  s.preparing(0); assert.equal(s.step, 'empty'); assert.equal(s.long, false); s.at('part'); s.over = true;
  assert.equal(wait(s, 1000), false);
});

test('a step that stands still is named, and forgotten when it goes on after all', () => {
  const s = new Start(); s.at('start');
  assert.equal(wait(s, 29), false); assert.equal(wait(s, 1), true);
  assert.equal(s.message, 'This takes longer than it should. It is at step 2 of 5, starting the CAD program.');
  s.at('empty'); assert.equal(s.stands, false);
  s.preparing(3); assert.equal(wait(s, 119), false); assert.equal(wait(s, 1), true); assert.match(s.message, /step 3 of 5, preparing the graphics\.$/);
});

test('after an error it waits only a moment, because the start may go on all the same', () => {
  const s = new Start(); s.at('start'); s.trouble('RangeError: Length out of range of buffer');
  assert.equal(wait(s, 4), false); assert.equal(wait(s, 1), true);
  assert.equal(s.message, 'The CAD program did not start. It stopped at step 2 of 5, starting the CAD program: RangeError: Length out of range of buffer.');
  s.at('empty'); assert.equal(wait(s, 20), false);          // it went on: the error is no longer the reason for anything
  const t = new Start(); t.at('start'); t.trouble('ResizeObserver loop completed with undelivered notifications.'); assert.equal(wait(t, 20), false);
  const u = new Start(); u.stop('404'); assert.equal(u.stands, true); u.trouble('Uncaught Error: 404, seen once more'); assert.match(u.message, /step 1 of 5, loading the CAD program: 404\.$/);
});
