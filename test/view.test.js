// The view worked out from seven points, against cameras of our own; and the boxes of SolidCraft's menus. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { View, cleanCamera, cleanPoint, crossFor, distance, fitCamera, planeOf, sameCamera } from '../src/view.js';
import { freeBox, menuBoxes } from '../src/pointing.js';

const rng = (s) => () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
/** A camera as SolidCraft describes it: yaw 0 looks along +Y, pitch is the elevation, roll turns the picture; fov 0 is parallel. */
function camera({ target, yaw, pitch, roll = 0, distance: d, fov = 0 }, { left = 0, top = 0, width = 1140, height = 700 } = {}) {
  const f = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)], r0 = [Math.cos(yaw), -Math.sin(yaw), 0], u0 = [r0[1] * f[2] - r0[2] * f[1], r0[2] * f[0] - r0[0] * f[2], r0[0] * f[1] - r0[1] * f[0]];
  const c = Math.cos(roll), s = Math.sin(roll), r = r0.map((x, i) => x * c + u0[i] * s), u = u0.map((x, i) => x * c - r0[i] * s), eye = target.map((x, i) => x - f[i] * d), dot = (a, b) => a.reduce((q, x, i) => q + x * b[i], 0), k = height / 2 / Math.tan((fov || 0.7) / 2);
  return { f, eye, to: (p) => { const q = p.map((x, i) => x - eye[i]), z = dot(q, f), w = fov ? z : d; if (fov && z <= 1e-9) return null; return [Math.fround(left + width / 2 + (k * dot(q, r)) / w), Math.fround(top + height / 2 - (k * dot(q, u)) / w)]; } };
}
const some = (r) => ({ target: [r() * 100 - 50, r() * 100 - 50, r() * 60], yaw: r() * 6.28 - 3.14, pitch: r() * 3 - 1.5, roll: r() < 0.5 ? 0 : r() * 2 - 1, distance: 5 + r() * 900 });
/** With the rounding of numbers with seven digits, as SolidCraft answers. */
const noise = rng(5), viewOf = (c, box) => { const cam = camera(c, box), k = crossFor(c); return [View.from(k, k.points.map((p) => cam.to(p)?.map((x) => x + (noise() - 0.5) * 1.2e-4))), cam]; };

test('every point is where the camera puts it, to a twentieth of a pixel: in perspective, in parallel, from anywhere', () => {
  const r = rng(7); let worst = 0;
  for (let i = 0; i < 600; i++) {
    const c = { ...some(r), fov: i % 2 ? 0 : 0.3 + r() * 0.9 }; if (i % 10 === 0) c.pitch = 1.570795; const [v, cam] = viewOf(c); assert.ok(v, JSON.stringify(c)); assert.equal(v.parallel, !c.fov); assert.ok(distance(v.forward, cam.f) < 1e-3, `${v.forward} ${cam.f}`);
    if (c.fov) assert.ok(distance(v.eye, cam.eye) < 2e-3 * c.distance);
    for (let k = 0; k < 6; k++) { const p = c.target.map((x) => x + (r() - 0.5) * c.distance * 0.7), at = cam.to(p), s = v.see(p); if (!at || Math.hypot(at[0] - 570, at[1] - 350) > 1500) continue; assert.ok(s.front); worst = Math.max(worst, Math.hypot(s.x - at[0], s.y - at[1])); }
  }
  assert.ok(worst < 0.05, `${worst} pixels`);
});
test('and back: the ray under a pixel goes through the point, and hits planes where they are', () => {
  const r = rng(11);
  for (let i = 0; i < 300; i++) {
    const c = { ...some(r), fov: i % 2 ? 0 : 0.7 }, [v] = viewOf(c), p = c.target.map((x) => x + (r() - 0.5) * c.distance * 0.4), s = v.see(p), q = v.onPlane(s.x, s.y, p, v.forward), n = [r() - 0.5, r() - 0.5, r() - 0.5], tilted = v.onPlane(s.x, s.y, p, n);
    assert.ok(distance(q, p) < 2e-3 * c.distance, `${q} ${p}`); if (Math.abs(n[0] * v.forward[0] + n[1] * v.forward[1] + n[2] * v.forward[2]) / Math.hypot(...n) > 0.2) assert.ok(tilted && distance(tilted, p) < 1e-2 * c.distance); const further = p.map((x, k) => x + v.forward[k] * 3); assert.ok(Math.abs(v.depth(further) - v.depth(p) - 3) < 1e-6 * c.distance + 1e-6);
  }
  const [v] = viewOf({ target: [0, 0, 0], yaw: 0, pitch: 0, distance: 100, fov: 0.7 }); assert.equal(v.onPlane(570, 350, [0, 0, 0], [0, 0, 1]), null, 'along the plane'); assert.equal(v.onPlane(570, 350, [0, -200, 0], [0, 1, 0]), null, 'behind the eye'); assert.equal(v.onPlane(1, 1, [0, 0, 0], [0, 0, 0]), null);
});
test('straight from above in a parallel view one line of the seven points is a dot: no depth is made up from rounding', () => {
  for (let i = 0; i < 50; i++) { const [v] = viewOf({ target: [-19.2, -13.7, 20], yaw: 0, pitch: Math.PI / 2 - 1e-6, distance: 162.6, fov: 0 }); assert.equal(v.parallel, true); const p = v.onPlane(350, 600, [0, 0, 2], [0, 0, 1]), s = v.see(p); assert.ok(Math.hypot(s.x - 350, s.y - 600) < 0.01 && Math.abs(p[2] - 2) < 1e-3 && Math.abs(v.forward[2] + 1) < 1e-4); }
});
test('outside the picture: an arrow at the edge that points the shortest way, also to what is behind the eye', () => {
  const box = { left: 0, top: 0, width: 1140, height: 700 };
  for (const fov of [0, 0.7]) {
    const [v] = viewOf({ target: [0, 0, 0], yaw: 0, pitch: 0, distance: 100, fov }); assert.deepEqual([v.place([0, 0, 0], box).inside, Math.round(v.place([0, 0, 0], box).x)], [true, 570]);
    const right = v.place([900, 0, 0], box), up = v.place([0, 0, 900], box); assert.ok(!right.inside && Math.abs(right.x - (1140 - 18)) < 1 && Math.abs(right.angle) < 0.05); assert.ok(!up.inside && Math.abs(up.y - 18) < 1 && Math.abs(up.angle + Math.PI / 2) < 0.05);
  }
  const [v] = viewOf({ target: [0, 0, 0], yaw: 0, pitch: 0, distance: 100, fov: 0.7 }), behind = v.place([30, -300, 0], box); assert.ok(!behind.inside && behind.x > 1100, 'behind me and to the right: right'); const exactly = v.place([0, -100, 0], box); assert.ok(Number.isFinite(exactly.x + exactly.y + (exactly.inside ? 0 : exactly.angle)), 'at the eye itself: anywhere, but somewhere');
});
test('answers that make no view, and what others may send', () => {
  const c = crossFor({ target: [0, 0, 0], distance: 10 }); for (const at of [null, [], Array(7).fill(null), Array(7).fill([1, 1]), Array(6).fill([1, 2]), Array(7).fill([1, NaN])]) assert.equal(View.from(c, at), null);
  for (const p of [null, 'abc', [1, 2], [1, 2, '3'], [1, 2, Infinity], [1, 2, 1e9], { 0: 1, 1: 2, 2: 3, length: 3 }]) assert.equal(cleanPoint(p), null); assert.deepEqual(cleanPoint([1.23456789, 0, -2]), [1.2346, 0, -2]);
  const good = { target: [1, 2, 3], yaw: 1, pitch: 0.5, roll: 0, distance: 100, fov: 0.7, up: 'z', frame: null, evil: 1 }; assert.deepEqual(cleanCamera(good), { target: [1, 2, 3], yaw: 1, pitch: 0.5, roll: 0, distance: 100 }); for (const bad of [{ pitch: 2 }, { distance: 0 }, { distance: -1 }, { yaw: 'x' }, { target: null }]) assert.equal(cleanCamera({ ...good, ...bad }), null); assert.deepEqual(cleanCamera({ ...good, frame: { front: [0, 1, 0], top: [0, 0, 1], x: 1 } }).frame, { front: [0, 1, 0], top: [0, 0, 1] });
  assert.ok(sameCamera(good, { ...good, yaw: 1 + 2 * Math.PI })); assert.ok(!sameCamera(good, { ...good, yaw: 1.01 })); assert.ok(!sameCamera(good, null)); assert.equal(fitCamera(good, 1.6, 0.8).distance, 200); assert.equal(fitCamera(good, 0.8, 1.6).distance, 100);
  assert.deepEqual(planeOf({ origin: [0, 0, 2], x_dir: [1, 0, 0], y_dir: [0, 1, 0] }), { origin: [0, 0, 2], normal: [0, 0, 1] }); assert.equal(planeOf({ type: 'origin', name: 'XY' }), null); assert.equal(planeOf('XY'), null);
});
test('SolidCraft\'s menus over the picture, from the places of its buttons (as seen in 0.69.2)', () => {
  const h = (name, x, y) => ({ name, x, y }), all = [h('ribbon:search', 1057, 15), h('tab:MODEL', 122, 15), h('button:solid.fillet', 379, 62), h('panel:MODEL:CREATE', 260, 103), h('browser:title', 125, 133), h('row:part', 125, 164), h('row:Features', 125, 606), h('eye:Bodies', 227, 268), h('nav:orbit', 399, 632), h('nav:grid', 733, 632), h('timeline:1', 286, 678), h('history:play', 182, 678), h('axis_view:z', 1078, 150), h('arrow', 600, 300)], over = (l, x, y) => menuBoxes(l, { width: 1140, height: 700 }).some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  for (const [x, y] of [[600, 60], [1100, 5], [120, 300], [245, 500], [570, 632], [600, 678], [5, 690], [1078, 160]]) assert.ok(over(all, x, y), `${x}, ${y} is a menu`); for (const [x, y] of [[600, 300], [300, 300], [120, 640], [600, 560], [1000, 330], [330, 600]]) assert.ok(!over(all, x, y), `${x}, ${y} is the part`);
  const open = [...all, h('dialog:title', 1008, 257), h('dialog:close', 1118, 257), h('dialog:card', 1009, 443), h('dialog:Radius', 1047, 407), h('dialog:ok', 1091, 623)]; for (const [x, y] of [[1000, 330], [890, 445], [1130, 640]]) assert.ok(over(open, x, y)); assert.ok(!over(open, 860, 445)); assert.deepEqual(menuBoxes(null, { width: 1, height: 1 }), []); const all0 = { left: 0, top: 0, width: 1140, height: 700 }; assert.deepEqual(freeBox(menuBoxes(open, all0), all0), { left: 251, top: 117, width: 889, height: 539 }); assert.deepEqual(freeBox([], all0), all0); assert.deepEqual(freeBox([[0, 0, 1140, 600]], all0), all0, 'too little left: the whole picture');
});
