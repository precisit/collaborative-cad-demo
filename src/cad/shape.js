// Whether an edit has the shape the rest of this folder reads. It may come from a page that is not ours. An edit of
// another shape is left out by every page, also when a part is opened again.
//
// The answer depends on the edit alone, never on what this page has seen, so that everybody leaves out the same. What
// depends on the other edits is judged on the whole set: numbers that run out in log.js and merger.js, a design that
// SolidCraft does not open in session.js. The check is only as strict as the code that reads an edit needs it. An edit that `capture`
// makes always passes, whatever was in the design before.

/** How deep a value may lie in a design. SolidCraft's own reader stops at 128; its designs need about ten. */
const DEEP = 60;
const AUTHOR = /^(?!__proto__$)[A-Za-z0-9_-]{1,32}$/;
/** What `capture` never puts into the rest of a design: it has lists of its own, or belongs to one person. */
const NOT_REST = /^(features|params|next_id|next_component_color_index|marker|name)$/;

const table = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => typeof v === 'string';
const whole = (v) => Number.isSafeInteger(v) && v >= 0;
const list = (v, ok) => Array.isArray(v) && Array.from(v).every(ok);               // `from`: a hole in a list counts too
const entries = (v, ok) => table(v) && Object.entries(v).every(([k, x]) => ok(x, k));
const maybe = (v, ok) => v === undefined || ok(v);
const amount = (v) => v === null || Number.isFinite(v);

/** Nothing but what JSON can say, not too deep, and with numbers of features that can be counted on from. */
export function plain(v, left = DEEP) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v !== 'object' || left <= 0) return false;
  if (Array.isArray(v)) { for (const x of v) if (!plain(x, left - 1)) return false; return true; }
  if (Object.getPrototypeOf(v) !== Object.prototype) return false;
  for (const k of Object.keys(v)) if (k === '__proto__' || (k === 'id' && typeof v[k] === 'number' && !Number.isSafeInteger(v[k])) || !plain(v[k], left - 1)) return false;
  return true;
}

/** A field that gets another value. `path`: names from the item inwards; the value counts as lying where it is put. */
const set = (s) => list(s.path, (k) => text(k) && k !== '__proto__') && s.path.length > 0 && s.path.length < DEEP
  && [s.from, s.to].every((v) => v !== undefined && plain(v, DEEP - s.path.length));
/** SolidCraft opens no design in which one of these is missing or something else than text. */
const keeps = (s, fields) => !fields.includes(s.path[0]) || (s.path.length === 1 && text(s.to));

const param = (p) => table(p) && text(p.name) && (p.do === 'del'
  || (p.do === 'add' && table(p.value) && plain(p.value) && p.value.name === p.name && text(p.value.expr))
  || (p.do === 'set' && set(p) && p.path[0] !== 'name' && keeps(p, ['expr'])));
const feature = (f) => table(f) && (f.do === 'order' ? list(f.ids, whole) : whole(f.id) && (
  (f.do === 'add' && table(f.value) && plain(f.value) && f.value.id === f.id && text(f.value.name) && text(f.value.type) && (f.after === null || whole(f.after)))
  || (f.do === 'set' && set(f) && f.path[0] !== 'id' && keeps(f, ['name', 'type']))
  || (f.do === 'del' && text(f.was))));
const rest = (r) => table(r) && r.do === 'set' && set(r) && !NOT_REST.test(r.path[0]);

/** What its maker saw (check.js `sight`). */
const sight = (s) => table(s) && list(s.broke, whole) && list(s.lost, whole) && list(s.gone, text)
  && entries(s.made, (x) => list(x, amount)) && entries(s.bodies, amount);

/** What an edit does. */
function goodChange(b) {
  if (b.op === 'undo') return text(b.target);
  if (b.op === 'settle') return text(b.about) && b.about.length < 400;
  return b.op === 'change' && table(b.change) && list(b.change.params, param) && list(b.change.features, feature) && list(b.change.rest, rest)
    && maybe(b.means, (m) => entries(m, (x) => x === null || text(x))) && maybe(b.had, (h) => entries(h, (x, k) => AUTHOR.test(k) && whole(x))) && maybe(b.seen, sight);
}

/** Same answer on every peer for the same bytes. */
export function goodEdit(op) {
  return table(op) && text(op.a) && AUTHOR.test(op.a) && Number.isSafeInteger(op.s) && op.s > 0
    && Number.isSafeInteger(op.l) && op.l > 0 && op.l < 2 ** 52 && text(op.u) && op.u.length <= 64
    && table(op.b) && plain(op, DEEP + 8) && goodChange(op.b);
}
