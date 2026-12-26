// The CAD program's start in WebKit, with a stand-in for WebGPU. The real thing: test/browser/first-visit.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareInTheBackground } from '../src/graphics.js';

const soon = (ms = 5) => new Promise((r) => setTimeout(r, ms));
/** A window with WebGPU in it. `finish()` ends the programs that are being made, in the order they were asked for. */
function windowWith({ bad = [] } = {}) {
  const log = [], open = []; let frames = new Map(), n = 0;
  class GPUDevice {
    createRenderPipeline(d) { log.push(`made ${d.label}`); return { real: d.label }; }
    createRenderPipelineAsync(d) { log.push(`begun ${d.label}`); return new Promise((ok, no) => open.push(() => (bad.includes(d.label) ? no(new Error('a mistake in it')) : ok({ real: d.label })))); }
    createComputePipeline(d) { return this.createRenderPipeline(d); }
    createComputePipelineAsync(d) { return this.createRenderPipelineAsync(d); }
  }
  class GPURenderPassEncoder { setPipeline(p) { log.push(`used ${p.real}`); } }
  class ResizeObserver { constructor(f) { this.f = f; } disconnect() { this.gone = true; } }
  const w = { GPUDevice, GPURenderPassEncoder, ResizeObserver, requestAnimationFrame: (f) => { frames.set(++n, f); return n; }, cancelAnimationFrame: (i) => frames.delete(i) };
  return { w, log, finish: async () => { for (const f of open.splice(0)) f(); await soon(); await soon(); }, frame: () => { const now = frames; frames = new Map(); for (const f of now.values()) f(1); }, asked: () => frames.size };
}

test('programs are made in the background, and the first picture waits for all of them', async () => {
  const { w, log, finish, frame, asked } = windowWith(), told = []; assert.equal(prepareInTheBackground(w, (n) => told.push(n)), true);
  const device = new w.GPUDevice(), pass = new w.GPURenderPassEncoder(), drawn = [], sizes = [];
  w.requestAnimationFrame(() => drawn.push('asked before'));                       // the browser has this one already
  const a = device.createRenderPipeline({ label: 'a' }), b = device.createComputePipeline({ label: 'b' });
  const gone = w.requestAnimationFrame(() => drawn.push('cancelled')); w.requestAnimationFrame(() => { drawn.push('first'); pass.setPipeline(a); pass.setPipeline(b); }); w.cancelAnimationFrame(gone);
  const seen = new w.ResizeObserver((e) => sizes.push(e)); seen.f('small', seen); seen.f('large', seen);
  frame(); assert.deepEqual([drawn, sizes, asked()], [[], [], 0]);
  await finish(); assert.deepEqual(sizes, ['large']); assert.deepEqual(told, [1, 2, 1, 0]);
  frame(); assert.deepEqual(drawn, ['asked before', 'first']);
  assert.deepEqual(log, ['begun a', 'begun b', 'used a', 'used b']);               // none made twice
  seen.f('later', seen); assert.deepEqual(sizes, ['large', 'later']);
  // from here on as the CAD program asks for it: one that is wanted now
  pass.setPipeline(device.createRenderPipeline({ label: 'c' })); assert.deepEqual(log.slice(-2), ['made c', 'used c']);
});

test('more programs while the first are being made: the picture waits for those too', async () => {
  const { w, finish, frame } = windowWith(), drawn = []; prepareInTheBackground(w);
  const device = new w.GPUDevice(); device.createRenderPipeline({ label: 'a' }); w.requestAnimationFrame(() => drawn.push(1));
  const first = finish(); device.createRenderPipeline({ label: 'b' }); await first; frame(); assert.deepEqual(drawn, []);
  await finish(); frame(); assert.deepEqual(drawn, [1]);
});

test('a program that is needed before it is ready, or has a mistake in it, is made the usual way', async () => {
  const { w, log, finish } = windowWith({ bad: ['wrong'] }); prepareInTheBackground(w);
  const device = new w.GPUDevice(), pass = new w.GPURenderPassEncoder(), early = device.createRenderPipeline({ label: 'early' }), wrong = device.createRenderPipeline({ label: 'wrong' });
  pass.setPipeline(early); await finish(); pass.setPipeline(early); pass.setPipeline(wrong);
  assert.deepEqual(log, ['begun early', 'begun wrong', 'made early', 'used early', 'used early', 'made wrong', 'used wrong']);
});

test('frames that go by before the first program do not end the start', async () => {
  const { w, log, finish, frame } = windowWith(), drawn = []; prepareInTheBackground(w);
  w.requestAnimationFrame(() => drawn.push('a page that is loading')); frame(); assert.equal(drawn.length, 1);
  new w.GPUDevice().createRenderPipeline({ label: 'a' }); assert.deepEqual(log, ['begun a']); await finish();
});

test('without WebGPU nothing is touched', () => {
  const w = { requestAnimationFrame() {} }, was = { ...w }; assert.equal(prepareInTheBackground(w), false); assert.deepEqual(w, was);
});
