// Where a point of the part is on this screen, and what lies under a pixel. SolidCraft says where a few points are
// (`ui.worldToScreen`); from seven of them the whole view follows, in perspective and in parallel, so that every other
// point is worked out here without asking. No page and no SolidCraft in this file: it is tested without either.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const n = Math.hypot(...a); return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : null; };
/** x with row[i] · x = right[i], or null. */
function solve3([a, b, c], [p, q, r]) { const bc = cross(b, c), ca = cross(c, a), ab = cross(a, b), det = dot(a, bc); return Math.abs(det) > 1e-300 ? [0, 1, 2].map((i) => (bc[i] * p + ca[i] * q + ab[i] * r) / det) : null; }
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), between = (a, b, k) => plus(a, sub(b, a), k);

/** The points to ask for: a small cross near what the camera looks at, beside the middle of the picture, where no line of it runs into the eye. */
export function crossFor({ target, distance }) {
  const a = distance * 0.2, o = plus(target, [distance * 0.13, distance * 0.17, distance * 0.11]);
  return { o, a, points: [o, ...[0, 1, 2].flatMap((i) => [1, -1].map((s) => { const p = [...o]; p[i] += s * a; return p; }))] };
}

export class View {
  /**
   * With q = p - o: x = (u + X·q) / w, y = (v + Y·q) / w, w = 1 + W·q. W is nothing in a parallel view.
   * @param at where the points of `crossFor` are on the screen. Returns null when that does not make a view.
   */
  static from({ o, a }, at) {
    if (!Array.isArray(at) || at.length !== 7 || !at.every((p) => Array.isArray(p) && p.every(Number.isFinite))) return null;
    const [[u, v]] = at, X = [], Y = [], W = [];
    for (let i = 0; i < 3; i++) {
      const [up, vp] = at[1 + 2 * i], [um, vm] = at[2 + 2 * i], du = up - um, dv = vp - vm, su = up + um - 2 * u, sv = vp + vm - 2 * v, n = du * du + dv * dv;
      const w = n > 0.01 ? -(du * su + dv * sv) / (a * n) : 0;              // from both points of this line. Less than a tenth of a pixel apart: a parallel view along it, and the rest is rounding
      W.push(w); X.push((du + a * w * (up + um)) / (2 * a)); Y.push((dv + a * w * (vp + vm)) / (2 * a));
    }
    const parallel = Math.hypot(...W) * a < 1e-5; if (parallel) W.fill(0);
    const forward = unit(parallel ? cross(X, Y) : W); return forward ? new View({ o, u, v, X, Y, W, parallel, forward }) : null;
  }
  constructor(fields) { Object.assign(this, fields); if (!this.parallel) this.eye = plus(this.o, solve3([this.X, this.Y, this.W], [-this.u, -this.v, -1]) ?? [NaN, NaN, NaN]); }

  /** { x, y, front, U, V, w }: `front` is false behind the eye, where x and y mean nothing. */
  see(p) { const q = sub(p, this.o), w = 1 + dot(this.W, q), U = this.u + dot(this.X, q), V = this.v + dot(this.Y, q); return { x: U / w, y: V / w, front: w > 1e-9, U, V, w }; }
  /** How far away, along the direction of looking. Only differences mean something. */
  depth(p) { return dot(this.forward, sub(p, this.o)); }
  /** Everything under a pixel: a point and a direction. */
  ray(x, y) {
    const A = plus(this.X, this.W, -x), B = plus(this.Y, this.W, -y); let dir = unit(cross(A, B)); if (!dir) return null; if (dot(dir, this.forward) < 0) dir = dir.map((c) => -c);
    const q = this.parallel ? solve3([this.X, this.Y, this.forward], [x - this.u, y - this.v, 0]) : null; return { from: this.parallel ? q && plus(this.o, q) : this.eye, dir };
  }
  /** Where that hits a plane, or null when it runs along it, or away from it. */
  onPlane(x, y, point, normal) { const r = this.ray(x, y), n = unit(normal); if (!r?.from || !n) return null; const c = dot(n, r.dir); if (Math.abs(c) < 1e-6) return null; const t = dot(n, sub(point, r.from)) / c; return this.parallel || t > 0 ? plus(r.from, r.dir, t) : null; }

  /** The point so far along a ray. */
  along(ray, t) { return plus(ray.from, ray.dir, t); }

  /** Inside the picture { left, top, width, height }: the place. Outside: the place at the edge to show an arrow, and the way it points. */
  place(p, box, margin = 18) {
    const s = this.see(p), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    if (s.front && s.x >= box.left && s.x <= box.left + box.width && s.y >= box.top && s.y <= box.top + box.height) return { x: s.x, y: s.y, inside: true };
    // Also right for what is behind the eye, where the picture is upside down.
    let dx = s.U - cx * s.w, dy = s.V - cy * s.w; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n; if (!Number.isFinite(dx + dy) || (dx === 0 && dy === 0)) { dx = 0; dy = 1; }
    const k = Math.min(Math.max(1, box.width / 2 - margin) / Math.abs(dx || 1e-9), Math.max(1, box.height / 2 - margin) / Math.abs(dy || 1e-9)); return { x: cx + dx * k, y: cy + dy * k, inside: false, angle: Math.atan2(dy, dx) };
  }
}

// ---- cameras, as `ui.camera` gives and takes them

const num = (x, max) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max, round = (x, d = 1e4) => Math.round(x * d) / d;
/** A point from outside, or null. */
export const cleanPoint = (p) => (Array.isArray(p) && p.length === 3 && p.every((x) => num(x, 1e7)) ? p.map((x) => round(x)) : null);
/** What makes a view, from outside or from SolidCraft, with exactly our fields: never `fov` and `up`, which belong to one's own settings. */
export function cleanCamera(c) {
  const target = cleanPoint(c?.target); if (!target || !num(c.yaw, 1e4) || !num(c.pitch, 1.5708) || !num(c.distance, 1e8) || c.distance <= 1e-6) return null;
  const out = { target, yaw: round(c.yaw, 1e6), pitch: round(c.pitch, 1e6), roll: num(c.roll, 1e4) ? round(c.roll, 1e6) : 0, distance: round(c.distance) }, f = c.frame;
  if (f && typeof f === 'object') { const front = cleanPoint(f.front), top = cleanPoint(f.top); if (front && top) out.frame = { front, top }; } return out;
}
const turned = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
/** The same view, but for what nobody can see. */
export const sameCamera = (a, b, eps = 2e-3) => Boolean(a && b) && distance(a.target, b.target) <= eps * b.distance && Math.abs(a.distance - b.distance) <= eps * b.distance && turned(a.yaw, b.yaw) <= eps && Math.abs(a.pitch - b.pitch) <= eps && turned(a.roll ?? 0, b.roll ?? 0) <= eps;
/** So that everything in the other's picture is in mine too. The height of the picture is what the camera fixes; a narrower window has to stand further back. */
export const fitCamera = (c, theirs, mine) => (theirs > 0 && mine > 0 && theirs > mine ? { ...c, distance: (c.distance * Math.min(theirs, 10)) / mine } : c);

/** SolidCraft's own answer about a sketch's plane, in any of the forms it may have: { origin, normal }, or null. */
export function planeOf(p) {
  if (!p || typeof p !== 'object') return null;
  const o = cleanPoint(p.origin), x = cleanPoint(p.x_dir), y = cleanPoint(p.y_dir), n = cleanPoint(p.normal) ?? (x && y ? cross(x, y) : null); return o && n && Math.hypot(...n) > 0 ? { origin: o, normal: n } : p.plane ? planeOf(p.plane) : null;
}
