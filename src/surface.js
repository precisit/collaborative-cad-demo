// The outside of a body as triangles of our own. While a tool is open and shows its preview, SolidCraft's `ui.pick` leaves out the
// body the preview stands in for and answers with what lies behind it; then the place under the mouse comes from here. The triangles
// are read once with `model.mesh`, and every question after that is answered without SolidCraft. Round faces and holes are in them,
// as near to the true surface as was asked for. No page and no SolidCraft in this file: it is tested without either.

/** SolidCraft gives at most 16384 of them. */
const MAX = 20_000;

/** Whether two boxes { min, max } are the same one, but for the roundness that triangles cut off. */
function sameBox(a, b) {
  if (![a, b].every((x) => [x?.min, x?.max].every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))) return false;
  const slack = 0.2 + 0.01 * Math.hypot(...b.max.map((x, i) => x - b.min[i])); return [0, 1, 2].every((i) => Math.abs(a.min[i] - b.min[i]) <= slack && Math.abs(a.max[i] - b.max[i]) <= slack);
}

/**
 * @param mesh  what `model.mesh` says: { positions, triangles }, in the frame of the component the body belongs to
 * @param box   where the part has that body. A component that was put somewhere else has its triangles in another place than its body: no surface
 * @returns { n, of }: `of` has nine numbers for each triangle, a corner and the two sides from it. Null when it cannot be relied on
 */
export function surfaceOf(mesh, box) {
  const at = Array.isArray(mesh?.positions) ? mesh.positions.flat() : [], by = Array.isArray(mesh?.triangles) ? mesh.triangles.flat() : [], n = by.length / 3;
  if (!n || n > MAX || !Number.isInteger(n) || at.length % 3 || !at.every(Number.isFinite) || !by.every((i) => Number.isInteger(i) && i >= 0 && 3 * i < at.length)) return null;
  const own = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, of = new Float64Array(9 * n);
  for (let k = 0; k < by.length; k++) for (let i = 0; i < 3; i++) { const x = at[3 * by[k] + i]; own.min[i] = Math.min(own.min[i], x); own.max[i] = Math.max(own.max[i], x); }
  if (!sameBox(own, box)) return null;
  for (let t = 0; t < n; t++) for (let i = 0; i < 3; i++) { const o = at[3 * by[3 * t] + i]; of[9 * t + i] = o; of[9 * t + 3 + i] = at[3 * by[3 * t + 1] + i] - o; of[9 * t + 6 + i] = at[3 * by[3 * t + 2] + i] - o; }
  return { n, of };
}

/** How far along a ray { from, dir } it meets the surface first, or null. In a parallel view `from` is anywhere on the line, so what is nearest may lie behind it. */
export function reach({ n, of }, { from: [ox, oy, oz], dir: [dx, dy, dz] }, parallel) {
  let best = null; const E = 1e-9;                                        // a ray through the seam of two triangles meets one of them
  for (let k = 0; k < 9 * n; k += 9) {
    const ax = of[k + 3], ay = of[k + 4], az = of[k + 5], bx = of[k + 6], by = of[k + 7], bz = of[k + 8], px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz; if (Math.abs(det) < 1e-12) continue;
    const sx = ox - of[k], sy = oy - of[k + 1], sz = oz - of[k + 2], u = (sx * px + sy * py + sz * pz) / det; if (u < -E || u > 1 + E) continue;
    const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) / det; if (v < -E || u + v > 1 + E) continue;
    const t = (bx * qx + by * qy + bz * qz) / det; if ((parallel || t > 0) && (best === null || t < best)) best = t;
  }
  return best;
}

/** How far along a ray it comes into a box { min, max }, or null when it passes by. Cheap: most bodies are done with after this. */
export function enters({ min, max }, { from, dir }, parallel, slack = 0) {
  let a = -Infinity, b = Infinity;
  for (let i = 0; i < 3; i++) {
    const lo = min[i] - slack, hi = max[i] + slack; if (Math.abs(dir[i]) < 1e-12) { if (from[i] < lo || from[i] > hi) return null; continue; }
    const p = (lo - from[i]) / dir[i], q = (hi - from[i]) / dir[i]; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
  }
  return a <= b && (parallel || b > 0) ? a : null;
}
