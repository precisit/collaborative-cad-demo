// A SolidCraft design is JSON: a list of features, a list of parameters, and little else that matters
// here. This file turns "the design before" and "the design after" into a change that stands on
// its own, however the edit was made, and puts such changes back into a design.

import { canonical, hashText } from './hash.js';

/** A design as everyone will hold it. SolidCraft writes -0 in directions, and JSON would turn it into 0 on the way to the others. */
export const readDesign = (text) => JSON.parse(JSON.stringify(JSON.parse(text)));

export const same = (x, y) => canonical(x ?? null) === canonical(y ?? null);
const copy = (v) => (v === undefined ? undefined : structuredClone(v));

/** Not part of what people make together: SolidCraft's counters, one's own history marker, and what the file is called. */
export const PERSONAL = ['next_id', 'next_component_color_index', 'marker', 'name'];
const APART = new Set([...PERSONAL, 'features', 'params']);
/** Kept whole when it changes. A sketch's curves name their points by position in a list, so half of one sketch and half of another is nonsense. */
const WHOLE = new Set(['sketch']);

// ---------------------------------------------------------------- numbers and names nobody else hands out

/**
 * SolidCraft numbers features (and folders, joints, notes) from a counter saved in the design, and on opening
 * raises that counter above every number it finds. So a fixed range per person fails as soon as someone
 * else's numbers are higher. Instead everybody's 4,095 numbers come back in every round of 2^32, and a person
 * goes on in the first round that lies above every number there is.
 */
const BLOCK = 2 ** 12, ROUND = 2 ** 32;
const blockOf = (session) => parseInt(hashText('numbers:' + session).slice(0, 5), 16);      // one of 2^20
export function numberFor(session, above) {
  const start = (round) => round * ROUND + blockOf(session) * BLOCK + 1;
  let round = Math.max(1, Math.floor(above / ROUND));
  if (start(round) <= above) round++;
  if (start(round) + BLOCK > Number.MAX_SAFE_INTEGER) throw new RangeError('out of feature numbers');
  return start(round);
}
const madeBy = (id, session) => id >= ROUND && Math.floor((id % ROUND) / BLOCK) === blockOf(session);

/** No number gets this high by work alone. */
const HIGH = 2 ** 45;
/**
 * A copy or a file may bring numbers from near the end of the range, which would leave few for those who work on it. They get new
 * ones, after the highest of the others. One so high stands for a single thing, so it is changed wherever it occurs.
 */
export function lowNumbers(design) {
  const high = new Set(); let top = 0;
  const look = (v) => { if (!v || typeof v !== 'object') return; if (Number.isSafeInteger(v.id)) { if (v.id < HIGH) top = Math.max(top, v.id); else high.add(v.id); } Object.values(v).forEach(look); }; look(design);
  if (!high.size) return design;
  const to = new Map([...high].sort((a, b) => a - b).map((id, i) => [id, top + 1 + i])), key = (k) => (/^\d{14,16}$/.test(k) ? String(to.get(Number(k)) ?? k) : k);
  const low = (v) => typeof v === 'number' ? to.get(v) ?? v : typeof v === 'string' ? v.replace(/\bF(\d{14,16}):/g, (m, n) => `F${to.get(Number(n)) ?? n}:`) : Array.isArray(v) ? v.map(low) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [key(k), low(x)])) : v;
  return { ...low(design), next_id: top + high.size + 1 };
}

/** The highest number anything in the design carries. */
export function highestNumber(design) {
  let top = 0;
  const walk = (v) => { if (!v || typeof v !== 'object') return; if (Number.isSafeInteger(v.id)) top = Math.max(top, v.id); Object.values(v).forEach(walk); };
  walk(design);
  return top;
}

/**
 * The shared design as this person's copy of SolidCraft should get it. `highest` is the highest number ever used,
 * also by what has since been deleted: a number is never given out again.
 */
export function forApp(design, session, highest = 0) {
  const d = copy(design), top = Math.max(highest, highestNumber(design));
  d.next_id = madeBy(top, session) && madeBy(top + 1, session) ? top + 1 : numberFor(session, top);
  delete d.marker;
  return d;
}

/**
 * SolidCraft calls the dimensions of new features d4, d5, … and new bodies Body1, Body2, … in every copy
 * alike. Give those that features of this session made names no other session can make, and use the new
 * name wherever the old one stands. A body its maker named keeps that name.
 */
export function ownNames(design, session, { told = () => {} } = {}) {
  const rename = new Map(), bodies = new Map();
  for (const f of design.features) {
    if (!madeBy(f.id, session)) continue;
    (f.param_names ?? []).forEach((n, i) => { if (/^d\d+$/.test(n)) rename.set(n, `d${f.id}_${i + 1}`); });
    for (const n of f.body_names ?? []) if (/^Body\d+$/.test(n) && !(f.requested_body_names ?? []).includes(n)) bodies.set(n, `Body ${f.id}`);
  }
  told(bodies);
  if (!rename.size && !bodies.size) return design;
  const word = /[A-Za-z_][A-Za-z0-9_]*/g;
  const walk = (v, key) => {
    if (typeof v === 'string' && BODY_KEYS.has(key)) return bodies.get(v) ?? v;
    if (typeof v === 'string') return TEXT_KEYS.has(key) ? v : v.replace(word, (w) => rename.get(w) ?? w);
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return { ...design, features: design.features.map((f) => walk(f, '')), params: walk(design.params ?? [], '') };
}
const BODY_KEYS = new Set(['body_names', 'body', 'bodies', 'target', 'targets', 'tools']);
/** Fields that hold names or fixed words, never a formula. */
const TEXT_KEYS = new Set(['name', 'body_names', 'requested_body_names', 'edge_names', 'face_names', 'body', 'bodies', 'target', 'targets', 'tools', 'operation', 'type', 'id', 'text']);

// ---------------------------------------------------------------- before and after -> a change

/**
 * `null` when nothing people share has changed. SolidCraft solves sketches again when a value they use changes,
 * and writes the new places into the design. With `resolved: false` those are left out, as everybody's
 * copy works them out again.
 */
export function capture(before, after, { resolved: withResolved = true } = {}) {
  const c = { params: [], features: [], rest: [] };
  const was = new Map((before.params ?? []).map((p) => [p.name, p])), now = new Map((after.params ?? []).map((p) => [p.name, p]));
  for (const [n, p] of now) if (!was.has(n)) c.params.push({ do: 'add', name: n, value: copy(p) });
  for (const [n, p] of now) if (was.has(n)) for (const s of differences(was.get(n), p)) c.params.push({ do: 'set', name: n, ...s });
  for (const n of was.keys()) if (!now.has(n)) c.params.push({ do: 'del', name: n });

  const fw = new Map(before.features.map((f) => [f.id, f])), fn = new Map(after.features.map((f) => [f.id, f]));
  after.features.forEach((f, i) => {
    if (fw.has(f.id)) for (const s of differences(fw.get(f.id), f)) c.features.push({ do: 'set', id: f.id, ...s, ...(resolved(s, f, c, after) && { derived: true }) });
    else c.features.push({ do: 'add', id: f.id, value: copy(f), after: after.features[i - 1]?.id ?? null, last: after.features.slice(i).every((g) => !fw.has(g.id)) });
  });
  for (const [id, f] of fw) if (!fn.has(id)) c.features.push({ do: 'del', id, was: hashText(canonical(f)) });
  const stay = (list, other) => list.map((f) => f.id).filter((id) => other.has(id));
  const order = stay(after.features, fw);
  if (!same(stay(before.features, fn), order)) c.features.push({ do: 'order', ids: order });

  // Everything else by path, so that two people adding to one table (names of deleted features, looks of
  // bodies) do not get in each other's way.
  const rest = (d, e) => Object.fromEntries(Object.keys({ ...d, ...e }).filter((k) => !APART.has(k)).map((k) => [k, (Object.hasOwn(d, k) ? d[k] : null) ?? (table(e[k]) ? {} : undefined)]).filter(([, v]) => v !== undefined));
  const table = (v) => v && typeof v === 'object' && !Array.isArray(v);
  for (const s of differences(rest(before, after), rest(after, before))) c.rest.push({ do: 'set', ...s });
  if (!withResolved) c.features = c.features.filter((f) => !f.derived);
  return c.params.length + c.features.length + c.rest.length ? c : null;
}

/** The fields in which two versions of one item differ. Lists and sketches count as one value. */
function differences(x, y, path = []) {
  // Names of bodies and the like are keys too, so only what is really there counts, never what every object has. `__proto__` is no name.
  const out = [], own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined), deep = (v) => v && typeof v === 'object' && !Array.isArray(v);
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const a = own(x, k), b = own(y, k); if (k === '__proto__' || (same(a, b) && Object.hasOwn(x, k) === Object.hasOwn(y, k))) continue;
    if (deep(a) && deep(b) && !WHOLE.has(k) && a.type === b.type) for (const d of differences(a, b, [...path, k])) out.push(d);
    else out.push({ path: [...path, k], from: copy(a) ?? null, to: copy(b) ?? null });
  }
  return out;
}

/** A sketch solved again because a value it uses changed, not edited: only places and sizes differ, and what it leans on is why. */
function resolved(s, feature, change, design) {
  if (s.path.join('.') !== 'sketch' || !s.from || !s.to) return false;
  const frame = (sk) => ({ ...sk, points: sk.points?.map(({ pos, ...p }) => p), curves: sk.curves?.map(({ r, sweep, start, ...x }) => x),
    constraints: sk.constraints?.map(({ value, at, pos, ...k }) => (k.param ? k : { ...k, value })) });
  if (!same(frame(s.from), frame(s.to))) return false;
  const changed = new Set([...change.params.map((p) => p.name), ...change.features.filter((f) => f.do === 'set').map((f) => f.id)]);
  // Straight or through others: a lip drawn from the outline of a lid that was itself drawn from a parameter.
  const by = new Map(design.features.map((f) => [f.id, f])), seen = new Set(), todo = [feature];
  while (todo.length) {
    const u = uses(todo.pop(), design);
    if ([...u.params, ...u.features].some((x) => changed.has(x))) return true;
    for (const id of u.features) if (!seen.has(id) && by.has(id)) { seen.add(id); todo.push(by.get(id)); }
  }
  return false;
}

// ---------------------------------------------------------------- what a feature leans on

/** The features and parameters a feature names: by number, in the names of faces and edges, and in its formulas. With `design`, also the parameters those formulas use in turn. */
export function uses(feature, design = null) {
  const features = new Set(), params = new Set();
  const walk = (v, key) => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(/\bF(\d+):/g)) features.add(Number(m[1]));
      if (!TEXT_KEYS.has(key) && key !== 'convention') for (const m of v.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) params.add(m[0]);
    } else if (typeof v === 'number') { if (/^(sketch|path_sketch|feature|features|profile_sketch)$/.test(key)) features.add(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'param_names') walk(x, k);
  };
  walk(feature, '');
  features.delete(feature.id);
  if (design) {
    const formula = new Map((design.params ?? []).map((p) => [p.name, String(p.expr ?? '')]));
    for (const p of params) for (const m of (formula.get(p) ?? '').matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) params.add(m[0]);
  }
  return { features, params };
}

// ---------------------------------------------------------------- a change -> into a design

/**
 * Puts `change` into `design` (which it alters) and says what did not go as its author saw it:
 *   both-changed   someone the author had not heard of had changed the same value; the later edit counts
 *   gone           what it changes is no longer there
 *   lost-work      it deletes something another person had changed meanwhile
 *   number-taken   a feature with its number is already there
 * `forgiven(value)` tells that `value` came from an edit since undone, so it is no surprise.
 */
export function apply(design, change, forgiven = () => false) {
  const notes = [];
  const put = (item, s, where) => {
    let at = item;
    // Only fields of the design's own, never those every object has. Inside a list nothing is set, a list is one value (`differences`).
    const own = (k) => (Object.hasOwn(at, k) ? at[k] : null) ?? null; let list = false;
    for (const k of s.path.slice(0, -1)) { const v = own(k); if (Array.isArray(v)) { list = true; break; } at = at[k] = v && typeof v === 'object' ? v : {}; }
    const k = s.path.at(-1), now = list ? null : own(k);
    if (!same(now, s.from) && !same(now, s.to)) {
      if (s.derived) return;                                    // it will be solved again anyway
      if (!forgiven(now) && !forgiven(s.from)) notes.push({ type: 'both-changed', ...where, field: s.path.join('.'), other: now, value: s.to });
    }
    if (list) return;
    if (s.to === null) delete at[k]; else at[k] = copy(s.to);
  };
  design.params ??= [];
  for (const p of change.params) {
    const i = design.params.findIndex((x) => x.name === p.name);
    if (p.do === 'add') {
      if (i < 0) design.params.push(copy(p.value));
      else if (!same(design.params[i], p.value)) { notes.push({ type: 'both-changed', param: p.name, field: 'expr', other: design.params[i].expr, value: p.value.expr }); design.params[i] = copy(p.value); }
    } else if (i < 0) { if (p.do === 'set') notes.push({ type: 'gone', param: p.name }); }
    else if (p.do === 'del') design.params.splice(i, 1);
    else put(design.params[i], p, { param: p.name });
  }
  for (const f of change.features) {
    const i = design.features.findIndex((x) => x.id === f.id);
    if (f.do === 'add') {
      if (i >= 0) { notes.push({ type: 'number-taken', feature: f.id }); continue; }
      const at = f.last ? design.features.length : design.features.findIndex((x) => x.id === f.after) + 1;
      design.features.splice(f.after !== null && at === 0 ? design.features.length : at, 0, copy(f.value));
    } else if (f.do === 'order') {
      const place = new Map(f.ids.map((id, n) => [id, n]));
      const moved = design.features.filter((x) => place.has(x.id)).sort((x, y) => place.get(x.id) - place.get(y.id));
      design.features = design.features.map((x) => (place.has(x.id) ? moved.shift() : x));
    } else if (i < 0) { if (f.do === 'set' && !f.derived) notes.push({ type: 'gone', feature: f.id }); }
    else if (f.do === 'del') {
      if (hashText(canonical(design.features[i])) !== f.was) notes.push({ type: 'lost-work', feature: f.id });
      design.features.splice(i, 1);
    } else put(design.features[i], f, { feature: f.id });
  }
  for (const r of change.rest) put(design, r, {});
  return notes;
}
