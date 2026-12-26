// Four people do everything at random for a while (helpers/soak.js). SYNTHETIC.
//   SEEDS=20 FROM=100 node --test test/soak.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { soak } from './helpers/soak.js';

const from = Number(process.env.FROM ?? 1), seeds = Number(process.env.SEEDS ?? 3);
for (let seed = from; seed < from + seeds; seed++) test(`seed ${seed}`, async () => {
  const r = await soak(seed);
  assert.deepEqual(r.wrong, []); assert.equal(r.solids, 1); assert.deepEqual(r.lacking, []);
  assert.deepEqual(r.notExact, [], 'the shared form of an edit differs from its maker\'s own copy');
  assert.ok(r.made > 15 && r.did.undo > 3 && r.did.dialog > 3, JSON.stringify(r.did));
});
