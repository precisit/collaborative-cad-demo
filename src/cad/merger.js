// The merge step, behind an interface small enough for our own log and for Yjs to carry it.
//
//   new LogMerger({ base, session, user })  `base`: the design everybody starts from, the same everywhere
//   .onUpdate = (update) => …               called with what the others need, after each local change
//   .change(change, seen, front) -> id      a finished change (design.js `capture`), what its maker saw (check.js `sight`),
//                                           and the `front()` of when their screen last took in the others' edits
//   .undo({ dryRun }) / .redo()             takes back my last change that still counts, and only mine
//   .settle(key)                            somebody looked at a note and wants the part as it is
//   .receive(update)                        an update from anyone, in any order, any number of times
//   .state() / .missing(state) -> [update]  what I have / what someone with `state` lacks
//   .result() -> { design, notes, edits, highest, maker, names, settled, set, log, left, uncounted }
//   .all() / .list()                        the edits that count, in order / those of them in the design; `.result(some)`: what some of them give
//   .leaveOut(ops)                          SolidCraft does not open the design with these in it (session.js); `left` tells of them
//
// Two mergers that have received the same updates give the same result, whatever the order. `notes` say what
// did not go as its maker saw it. `highest` is the highest number ever used, for `forApp`; `set` names the
// set of edits in the design, `log` everything that is here. The merger never repairs a design: every peer works out for itself what no longer
// fits (check.js), and nothing about that is written into the design. An edit that does not count (shape.js, log.js, `all`)
// counts for none of them; `uncounted` tells whose it was.

import { follows, OpLog, opId } from './log.js';
import { canonical, xorHex } from './hash.js';
import { apply, highestNumber, uses } from './design.js';

/** Where a feature is, against how big it is. Two people who each change one of these pull it apart. */
const PLACE = new Set(['corner', 'center', 'position', 'base', 'origin', 'direction', 'axis', 'plane', 'translate']);
const NOT_SHAPE = new Set(['name', 'suppressed', 'param_names', 'body_names', 'requested_body_names', 'edge_names', 'edge_refs', 'face_names', 'name_kept_by', 'body', 'component']);

export class LogMerger {
  constructor({ base, session, user = session }) {
    Object.assign(this, { base: JSON.parse(JSON.stringify(base)), session, user, log: new OpLog(), n: 0, told: {}, undone: [], onUpdate: () => {}, onChange: () => {}, cached: null, counted: null, out: new Map(), outFor: null, numbers: new Map() });
  }

  #mine(said, user = this.user) {
    // Exactly what the others will read. JSON turns -0 into 0, and SolidCraft writes directions with -0 in them.
    const b = JSON.parse(JSON.stringify(said));
    let s = this.n + 1; while (this.log.ops.has(`${this.session}.${s}`)) s++;         // nobody else should use my numbers, but nothing keeps them from it
    const op = { a: this.session, s, l: this.log.clock + 1, u: user, b };
    if (this.log.add(op) !== 'new') throw new Error('not a change');
    this.n = s; this.cached = this.counted = null;
    this.share([op]);
    this.onChange([opId(op)]);
    return opId(op);
  }
  /** Hands my new edits to whatever carries them. */
  share(ops) { this.onUpdate(JSON.stringify(ops)); }

  /**
   * Besides the change itself, the edit says whose features it leans on (a number alone could come to mean
   * another one) and which edits its maker had seen (`had`, only what is new since their last edit). Seen,
   * not received: what waits behind an open dialog has not been seen. `as`: another user to put it down to, for the
   * design a part begins with, which nobody's undo takes back.
   */
  change(change, seen = null, front = this.front(), as = this.user) {
    const mine = change.features.filter((f) => f.do === 'add').map((f) => f.id), means = {};
    for (const f of change.features) {
      const whole = f.do === 'add' ? f.value : f.do === 'set' ? { id: f.id, [f.path[0]]: f.to } : null;
      if (whole) for (const on of uses(whole).features) means[on] = mine.includes(on) ? this.session : front.maker[on] ?? (front.ids.has(on) ? 'base' : null);
    }
    const had = Object.fromEntries(Object.entries(front.vector).filter(([a, n]) => a !== this.session && this.told[a] !== n));
    const id = this.#mine({ op: 'change', change, means, had, ...(seen && { seen }) }, as);
    this.told = front.vector; this.undone = [];
    for (const n of mine) { front.maker[n] ??= this.session; front.ids.add(n); }
    return id;
  }
  /** What is on the screen of someone who has just opened `result()`. */
  front(result = this.result(), vector = this.log.vector()) { const { maker, design } = result; return { vector, maker: { ...maker }, ids: new Set(design.features.map((f) => f.id)) }; }

  /**
   * What undo takes back is decided before anything is sent, and told: `nothing` when others have since
   * replaced every value it set, `builtOn` for what others have made with what goes: features by number, parameters by name.
   */
  undo({ dryRun = false } = {}) {
    const { off } = this.#folded();
    const target = this.list().filter((op) => op.u === this.user && op.b.op === 'change' && !off.has(opId(op))).at(-1);
    if (!target) return { id: null, takesBack: null, nothing: true, builtOn: [] };
    // Tried before, and SolidCraft does not open the part without it.
    if ([...this.out.values()].some((op) => op.b.op === 'undo' && op.u === this.user && op.b.target === opId(target))) return { id: null, takesBack: null, nothing: true, builtOn: [], needed: true };
    const now = this.result().design, without = this.#fold(new Set([opId(target)])).design;
    const going = new Set(now.features.map((f) => f.id).filter((id) => !without.features.some((f) => f.id === id)));
    const author = new Map(this.list().flatMap((op) => (op.b.change?.features ?? []).filter((f) => f.do === 'add').map((f) => [f.id, op.u])));
    const names = new Set((now.params ?? []).map((p) => p.name).filter((n) => !(without.params ?? []).some((p) => p.name === n))), leans = (x) => [...uses(x).params].some((n) => names.has(n));
    // Whose formula it is, not whose feature: they may have typed the name into one of mine.
    const theirs = new Set(names.size ? this.list().filter((op) => op.u !== this.user && op.b.op === 'change' && !off.has(opId(op))).flatMap((op) => [...op.b.change.params.map((p) => [p.name, p]), ...op.b.change.features.filter((f) => !f.derived).map((f) => [f.id, f])]).filter(([, x]) => leans({ now: x.value ?? x.to })).map(([key]) => key) : []);
    const told = {
      takesBack: opId(target), nothing: canonical(now) === canonical(without),
      builtOn: [...without.features.filter((f) => (author.get(f.id) !== this.user && [...uses(f).features].some((x) => going.has(x))) || (theirs.has(f.id) && leans(f))).map((f) => f.id),
        ...(without.params ?? []).filter((p) => theirs.has(p.name) && leans({ expr: p.expr })).map((p) => p.name)],
    };
    if (dryRun) return { id: null, ...told };
    const id = this.#mine({ op: 'undo', target: opId(target) });
    this.undone.push(id);
    return { id, ...told };
  }

  /** Brings back what my last undo took, if I have changed nothing since. */
  redo() {
    const target = this.undone.pop();
    return target ? this.#mine({ op: 'undo', target }) : null;
  }

  settle(key) { return this.#mine({ op: 'settle', about: key }); }

  receive(update) {
    let ops; try { ops = JSON.parse(update); } catch { return; }
    this.take(ops);
  }
  take(ops) {
    if (!Array.isArray(ops)) return;
    const fresh = ops.filter((op) => this.log.add(op) === 'new');
    if (fresh.length) { this.cached = this.counted = null; this.onChange(fresh.map(opId)); }
  }

  state() { return JSON.stringify(this.log.vector()); }
  missing(state) { const ops = this.log.since(JSON.parse(state)); return ops.length ? [JSON.stringify(ops)] : []; }

  result(some = null) { return some ? this.#fold(new Set(), some) : (this.cached ??= this.#fold()); }

  /** What not to put into the design, found for one log (`log`: its hash). With another one it has to be asked again. */
  leaveOut(ops, log = this.log.hash) { this.out = new Map(ops.map((op) => [opId(op), op])); this.outFor = log; this.cached = null; }
  get outKnown() { return this.outFor === this.log.hash; }
  /** The edits that count, in the one order. A feature number may not leap to the end of the range (log.js `follows`). */
  all() {
    if (this.counted) return this.counted;
    let top = highestNumber(this.base);
    return (this.counted = this.log.inOrder().filter((op) => {
      const id = opId(op); if (!this.numbers.has(id)) this.numbers.set(id, highestNumber(op.b)); const n = this.numbers.get(id);
      if (!follows(n, top, 2 ** 53 - 2 ** 50, 2 ** 36)) return false;
      top = Math.max(top, n); return true;
    }));
  }
  /** Those of them that go into the design. */
  list() { return this.out.size ? this.all().filter((op) => !this.out.has(opId(op))) : this.all(); }

  #uncounted(names) { if (this.all().length === this.log.size) return []; const counts = new Set(this.all()); return this.#told([...this.log.ops.values()].filter((op) => !counts.has(op)), names); }
  /** For a message: whose it was, what it was about, and whether it was an undo. */
  #told(ops, names) { return ops.map((op) => ({ id: opId(op), user: op.u, undo: op.b.op === 'undo', features: (op.b.change?.features ?? []).map((f) => f.value?.name ?? names[f.id]).filter(Boolean) })); }

  /** The name of a set of edits: only of those that count, so that nobody compares a part with one made from others. */
  #set(ops) {
    if (ops.length === this.log.size) return this.log.hash;
    const here = new Set(ops.map(opId)); let hash = this.log.hash; for (const [id, sum] of this.log.sums) if (!here.has(id)) hash = xorHex(hash, sum); return hash;
  }

  #folded(extra = new Set(), ops = this.list()) {
    const off = new Set(extra), by = new Map(ops.map((op) => [opId(op), op]));
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (op.b.op === 'undo' && !off.has(opId(op)) && by.get(op.b.target)?.u === op.u) off.add(op.b.target);
    }
    return { ops, off };
  }

  /** `careful`: one that fails must not leave half of itself behind. That takes a copy for every edit, so only once one has failed. */
  #fold(extra, some, careful = false) {
    const { ops, off } = this.#folded(extra, some);
    let design = structuredClone(this.base), notes = [], edits = [], undone = new Set(), maker = {}, settled = new Set();
    const names = Object.fromEntries(design.features.map((f) => [f.id, f.name])), shapes = new Map();   // shapes: feature -> what each edit changed about it
    const knew = new Map();                    // session -> { session: number }, what its maker had seen so far
    const wrote = new Map(), gone = new Map(); // "feature 5.length" -> the edit that set it last; what -> the edit that deleted it
    for (const op of ops) {
      if (op.b.op === 'settle') { settled.add(op.b.about); continue; }
      if (op.b.op !== 'change') continue;
      const id = opId(op), had = { ...knew.get(op.a), ...op.b.had };
      knew.set(op.a, had);
      for (const f of op.b.change.features) if (f.do === 'add') names[f.id] ??= f.value.name;     // also of what has been taken back: messages speak of it
      if (off.has(id)) { for (const s of [...op.b.change.params, ...op.b.change.features]) if (s.do === 'set') undone.add(canonical(s.to)); continue; }
      const e = { id, a: op.a, s: op.s, user: op.u, change: op.b.change, seen: op.b.seen ?? null, had };
      const added = e.change.features.filter((f) => f.do === 'add' && !design.features.some((g) => g.id === f.id)), was = careful ? structuredClone(design) : null; let said;
      try { said = apply(design, e.change, (v) => undone.has(canonical(v))); } catch { if (!careful) return this.#fold(extra, some, true); design = was; continue; }
      for (const f of added) maker[f.id] = op.a;
      for (const f of e.change.features) if (f.do === 'add') names[f.id] = f.value.name; else if (f.do === 'set' && f.path[0] === 'name' && f.path.length === 1) names[f.id] = f.to;
      for (const n of said) {
        const thing = what(n), other = n.type === 'gone' ? gone.get(thing) : (n.field && wrote.get(`${thing}.${n.field}`)) ?? wrote.get(thing);
        notes.push({ ...n, edit: id, user: op.u, with: other?.id ?? null, other_user: other?.user ?? null });
      }
      for (const c of [...e.change.params, ...e.change.features]) {
        const thing = what(c.name !== undefined ? { param: c.name } : { feature: c.id });
        if (c.do === 'del') gone.set(thing, e);
        if (c.do === 'set' && !c.derived) wrote.set(`${thing}.${c.path.join('.')}`, e);
        if (c.do !== 'order') wrote.set(thing, e);
      }
      edits.push(e);
    }
    let highest = highestNumber(this.base); for (const op of ops) for (const f of op.b.change?.features ?? []) if (f.do === 'add') highest = Math.max(highest, f.id);
    for (const { id, user } of edits) {
      const { change, means = {} } = this.log.ops.get(id).b;
      for (const [on, whose] of Object.entries(means)) {
        if (design.features.some((g) => g.id === Number(on)) && (maker[on] ?? 'base') !== whose) notes.push({ type: 'other-feature', feature: change.features.find((f) => f.do !== 'del' && (f.value ? uses(f.value).features.has(Number(on)) : true))?.id, on: Number(on), edit: id, user, with: null });
      }
    }
    // One moved a feature while another, unaware, changed its size: each half is there, the whole is nobody's.
    for (const e of edits) for (const [id, x] of shaped(e)) {
      const before = shapes.get(id) ?? [];
      for (const { e: d, y } of before) {
        if (d.user !== e.user && !saw(e, d) && ((x.place && y.size) || (x.size && y.place))) notes.push({ type: 'pulled-apart', feature: id, edit: e.id, user: e.user, with: d.id, other_user: d.user });
      }
      shapes.set(id, [...before, { e, y: x }]);
    }
    // A note is dealt with once somebody who had seen both edits touches the thing again, or says it may stay.
    const at = new Map(edits.map((e, i) => [e.id, i]));
    const open = notes.map((n) => ({ ...n, key: [n.type, what(n), n.field ?? '', n.edit, n.with ?? ''].join('|') })).filter((n) => !settled.has(n.key) && !edits.slice((at.get(n.edit) ?? 0) + 1).some((e) =>
      touches(e, n) && saw(e, edits[at.get(n.edit)]) && (!at.has(n.with) || saw(e, edits[at.get(n.with)]))));
    return { design, notes: open, edits, highest, maker, names, settled, set: this.#set(ops), log: this.log.hash, left: this.#told([...this.out.values()].filter((x) => !ops.some((op) => op.b.op === 'undo' && op.b.target === opId(x) && op.u === x.u)), names), uncounted: this.#uncounted(names) };
  }
}

const what = (n) => (n.param !== undefined ? 'param ' + n.param : n.feature !== undefined ? 'feature ' + n.feature : 'design');
/** Whether the maker of `e` had `d` in front of them. */
export const saw = (e, d) => e.a === d.a ? e.s > d.s : (e.had[d.a] ?? 0) >= d.s;
const touches = (e, n) => (n.param !== undefined ? e.change.params.some((p) => p.name === n.param) : e.change.features.some((f) => f.id === n.feature && !f.derived));
/** feature -> { place, size }: what an edit changed about features that were there. */
function shaped(e) {
  const out = new Map();
  for (const f of e.change.features) {
    if (f.do !== 'set' || f.derived || NOT_SHAPE.has(f.path[0])) continue;
    const x = out.get(f.id) ?? {}; x[PLACE.has(f.path[0]) ? 'place' : 'size'] = true; out.set(f.id, x);
  }
  return out;
}
export const isPlace = (key) => PLACE.has(key);
