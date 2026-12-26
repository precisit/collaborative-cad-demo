// The surface of a body that SolidCraft leaves out of its answers, and what a pointer does with it. SYNTHETIC: a stand-in for SolidCraft
// that skips the bodies of a preview as 0.69.2 does (view_pick.rs), a case with a lid over it, and a hole in the lid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { enters, reach, surfaceOf } from '../src/surface.js';
import { distance } from '../src/view.js';

/** A block as triangles, with SolidCraft's own words for them. */
const block = ([x0, y0, z0], [x1, y1, z1]) => ({ positions: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], triangles: [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]] });
const together = (...l) => l.reduce((a, b) => ({ positions: [...a.positions, ...b.positions], triangles: [...a.triangles, ...b.triangles.map((t) => t.map((i) => i + a.positions.length))] }));
const boxOf = (m) => ({ min: [0, 1, 2].map((i) => Math.min(...m.positions.map((p) => p[i]))), max: [0, 1, 2].map((i) => Math.max(...m.positions.map((p) => p[i]))) });
// As the sensor box: a case with a floor and walls, open at the top, and a lid of 4 mm on it with a hole of 6 by 6 mm in one corner.
const CASE = together(block([-40, -30, 0], [40, 30, 2]), block([-40, -30, 0], [-38, 30, 25]), block([38, -30, 0], [40, 30, 25]), block([-40, -30, 0], [40, -28, 25]), block([-40, 28, 0], [40, 30, 25]));
const LID = together(block([-40, -30, 25], [27, 30, 29]), block([33, -30, 25], [40, 30, 29]), block([27, -30, 25], [33, -23, 29]), block([27, -17, 25], [33, 30, 29]));

test('a ray meets the nearest triangle, goes through a hole, and past everything', () => {
  const lid = surfaceOf(LID, boxOf(LID)), down = (x, y) => ({ from: [x, y, 100], dir: [0, 0, -1] }); assert.equal(lid.n, 48);
  assert.equal(reach(lid, down(0, 0), true), 71); assert.equal(reach(lid, down(30, -20), true), null, 'through the hole'); assert.equal(reach(lid, down(50, 0), true), null);
  assert.equal(reach(lid, { from: [0, 0, 27], dir: [0, 0, -1] }, false), 2, 'from inside, in perspective: what is in front of the eye'); assert.equal(reach(lid, { from: [0, 0, 27], dir: [0, 0, -1] }, true), -2, 'in parallel: the top, wherever the line begins');
  for (const [x, y] of [[-40, -30], [27, -23], [0, 0], [40, 30]]) assert.equal(reach(lid, down(x, y), true), 71, `${x}, ${y}: on a seam or an edge`);
});
test('a round face is as near as its triangles are', () => {
  const N = 64, r = 10, m = { positions: [], triangles: [] }; for (let i = 0; i < N; i++) for (const z of [0, 20]) m.positions.push([r * Math.cos((2 * Math.PI * i) / N), r * Math.sin((2 * Math.PI * i) / N), z]); for (let i = 0; i < N; i++) { const a = 2 * i, b = 2 * ((i + 1) % N); m.triangles.push([a, b, b + 1], [a, b + 1, a + 1]); }
  const s = surfaceOf(m, { min: [-r, -r, 0], max: [r, r, 20] }), sag = r * (1 - Math.cos(Math.PI / N)); for (let k = 0; k < 40; k++) { const a = k * 0.157, dir = [-Math.cos(a), -Math.sin(a), 0], t = reach(s, { from: [50 * Math.cos(a), 50 * Math.sin(a), 7], dir }, false); assert.ok(t >= 40 - 1e-9 && t <= 40 + sag + 1e-9, `${t}`); }
});
test('triangles that cannot be relied on make no surface', () => {
  const box = boxOf(LID); assert.ok(surfaceOf(LID, box)); assert.ok(surfaceOf({ positions: LID.positions.flat(), triangles: LID.triangles.flat() }, box), 'as one list each');
  for (const bad of [null, {}, { positions: [], triangles: [] }, { positions: LID.positions, triangles: [[0, 1, 99]] }, { positions: [[0, 0, NaN]], triangles: [[0, 0, 0]] }, { positions: LID.positions, triangles: [[0, 1]] }]) assert.equal(surfaceOf(bad, box), null);
  assert.equal(surfaceOf(LID, { min: [60, -30, 25], max: [140, 30, 29] }), null, 'a component that was put somewhere else'); assert.equal(surfaceOf(LID, undefined), null); assert.ok(surfaceOf(LID, { min: box.min.map((x) => x - 0.3), max: box.max }), 'a box with a little room is the same box');
});
test('into a box, or past it', () => {
  const b = { min: [0, 0, 0], max: [10, 10, 10] }; assert.equal(enters(b, { from: [5, 5, 30], dir: [0, 0, -1] }, false), 20); assert.equal(enters(b, { from: [5, 11, 30], dir: [0, 0, -1] }, false), null); assert.equal(enters(b, { from: [5, 10.5, 30], dir: [0, 0, -1] }, false, 1), 19); assert.equal(enters(b, { from: [5, 5, -30], dir: [0, 0, -1] }, false), null, 'behind the eye'); assert.equal(enters(b, { from: [5, 5, -30], dir: [0, 0, -1] }, true), -40);
});

// ---- the pointer: pointing.js with that stand-in for SolidCraft
const nobody = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
globalThis.document ??= { hidden: false, documentElement: nobody, addEventListener() {} }; globalThis.devicePixelRatio ??= 2; globalThis.requestAnimationFrame ??= () => 0;
const { Pointing } = await import('../src/pointing.js');
/** SolidCraft with these two bodies, looked at from a corner above (parallel), or from straight above. `skips`: what its `ui.pick` leaves out, `says`: what `ui.inspect` tells of that. */
function stand({ skips = [], says = skips, picked = [], mesh = (b) => ({ Case: CASE, Lid: LID })[b], yaw = -0.785, pitch = 0.615, revision = 1, dialog = true } = {}) {
  const f = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)], r = [Math.cos(yaw), -Math.sin(yaw), 0], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], K = 5, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const to = (p) => [570 + K * dot(p, r), 350 - K * dot(p, u)], ray = (x, y) => ({ from: [0, 1, 2].map((i) => (r[i] * (x - 570)) / K + (u[i] * (350 - y)) / K - f[i] * 500), dir: f }), asked = {}, bodies = { Case: CASE, Lid: LID }, now = { skips, says, picked, mesh, revision, dialog };
  const answers = {
    'ui.camera': () => ({ target: [0, 0, 0], yaw, pitch, distance: 200 }), 'ui.worldToScreen': ({ points }) => points.map(to), 'document.revision': () => ({ revision: now.revision }), 'document.inspect': () => ({ bodies: Object.entries(bodies).map(([name, m]) => ({ name, visible: true, bbox: boxOf(m) })) }),
    'ui.inspect': () => ({ dialog: now.dialog ? { command: 'solid.chamfer', inputs: [{ items: now.picked.map((body) => ({ type: 'face', body, index: 0 })) }] } : null, tool: null, preview: { active: now.says.length > 0, busy: false, error: null, replaced: now.says } }),
    'ui.pick': ({ pixels }) => ({ hits: pixels.map(([x, y]) => { const l = ray(x / devicePixelRatio, y / devicePixelRatio); let best = null; for (const [body, m] of Object.entries(bodies)) { if (now.skips.includes(body)) continue; const t = reach(surfaceOf(m, boxOf(m)), l, true); if (t !== null && (!best || t < best.depth)) best = { body, face: 0, depth: t, point: l.from.map((o, i) => o + l.dir[i] * t), normal: [0, 0, 1] }; } return best; }) }),
  }, count = (k) => { asked[k] = (asked[k] ?? 0) + 1; };
  const app = { request: async (k, p) => { count(k); return answers[k](p); }, execute: async (k, p) => { count(k); (asked.tolerance ??= []).push(p.tolerance); const m = now.mesh(p.body, p.tolerance); if (!m) throw new Error('mesh exceeds the plugin limit'); return m; } };
  const pointing = new Pointing({ app, frame: { contentWindow: { addEventListener() {}, document: { documentElement: nobody } } }, stage: nobody, els: { panel: nobody, shield: nobody, aim: nobody }, room: () => ({ session: { sketch: null } }), say() {}, redraw() {} }); pointing.tool = now.dialog;
  return { app, asked, now, pointing, at: async (p) => pointing.spot(...to(p)) };
}
const near = (s, p, body) => { assert.ok(s, 'there is a spot'); assert.ok(distance(s.p, p) < 0.02, `${s.p} instead of ${p}`); assert.equal(s.body, body); };

test('without a tool SolidCraft\'s answer counts, and nothing else is asked', async () => { const s = stand({ dialog: false }); near(await s.at([0, 0, 29]), [0, 0, 29], 'Lid'); near(await s.at([10, -30, 12]), [10, -30, 12], 'Case'); assert.equal(await s.at([200, 0, 0]), null); assert.deepEqual(s.asked, { 'ui.pick': 3 }); });
test('the lid is left out for its preview: the pointer stays on the lid, never on the case inside', async () => {
  const s = stand({ skips: ['Lid'], picked: ['Lid'] }), raw = (await s.app.request('ui.pick', { pixels: [[570 * devicePixelRatio, 350 * devicePixelRatio]] })).hits[0]; assert.equal(raw.body, 'Case', 'the stand-in answers as SolidCraft does');
  for (const [p, body] of [[[0, 0, 29], 'Lid'], [[-30, 20, 29], 'Lid'], [[12, -30, 27], 'Lid'], [[40, 3, 26], 'Lid'], [[10, -30, 12], 'Case'], [[40, 0, 20], 'Case']]) near(await s.at(p), p, body);
  assert.equal(await s.at([200, 0, 0]), null, 'beside the part'); for (let i = 0; i < 30; i++) near(await s.at([i - 15, 5, 29]), [i - 15, 5, 29], 'Lid'); assert.equal(s.asked['model.mesh'], 1); assert.equal(s.asked['document.inspect'], 1); assert.equal(s.pointing.reads.length, 1);
  s.now.revision = 2; near(await s.at([0, 0, 29]), [0, 0, 29], 'Lid'); assert.equal(s.asked['model.mesh'], 2, 'the part has changed: read again');
});
test('through a hole in it the case is seen, and the pointer is there', async () => { const s = stand({ skips: ['Lid'], yaw: 0, pitch: 1.5707 }); near(await s.at([30, -20, 29]), [30, -20, 2], 'Case'); near(await s.at([20, -20, 29]), [20, -20, 29], 'Lid'); });
test('also when `ui.inspect` does not say that it is left out, as long as something of it is picked in the dialog', async () => { const s = stand({ skips: ['Lid'], says: [], picked: ['Lid'] }); near(await s.at([0, 0, 29]), [0, 0, 29], 'Lid'); });
test('nothing is left out: the same answers as without a tool', async () => { const s = stand({ skips: [], says: ['Lid'], picked: ['Lid'] }); near(await s.at([0, 0, 29]), [0, 0, 29], 'Lid'); near(await s.at([10, -30, 12]), [10, -30, 12], 'Case'); });
test('its surface cannot be had: no pointer where it may be in front, but beside it as before', async () => {
  for (const mesh of [() => null, () => ({ positions: LID.positions.map(([x, y, z]) => [x + 100, y, z]), triangles: LID.triangles }), () => ({ something: 'else' })]) { const s = stand({ skips: ['Lid'], mesh }); assert.equal(await s.at([0, 0, 29]), null); near(await s.at([10, -30, 12]), [10, -30, 12], 'Case'); }
  const s = stand({ skips: ['Lid'], says: ['Lid', 'Someone'] }); assert.equal(await s.at([0, 0, 29]), null, 'a body it names is not there: nothing is certain');
});
test('too many triangles: once more, coarser', async () => { const s = stand({ skips: ['Lid'], mesh: (b, t) => (t > 0.1 ? LID : null) }); near(await s.at([0, 0, 29]), [0, 0, 29], 'Lid'); assert.deepEqual(s.asked.tolerance, [0.05, 0.25]); });
