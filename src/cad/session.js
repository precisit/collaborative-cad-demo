// One person's place in a shared part: their SolidCraft, the shared log, and the rules between them.
//   - A finished edit in SolidCraft becomes a change in the log.
//   - What others did is held back while this person is in a dialog or a sketch, or has a mouse button down;
//     then the newest shared design is opened, versions in between are skipped, and the view is put back.
//   - Undo is the log's: it takes back this person's last change and nobody else's.
//   - Everybody's part is compared by a hash of what was built from the same edits.
//   - An edit with which SolidCraft does not open the shared design is left out, on every page the same one.
// Everything happens in one loop, one step at a time, so that opening a design never races with an edit.
import { capture, forApp, lowNumbers, ownNames, PERSONAL, readDesign, same } from './design.js';
import { attention, NOTHING, observe, partHash, sight } from './check.js';
import { canonical, hashText } from './hash.js';
import { toolName, toolWords } from './doing.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The start of every room: SolidCraft's own empty design, without what belongs to one person. */
export function emptyDesign(design) {
  const d = { ...readDesign(JSON.stringify(design)), units: 'mm', params: [], features: [] };
  for (const k of PERSONAL) delete d[k];
  return { ...d, name: 'part', next_id: 1 };
}
const shared = (d) => { const x = { ...d }; for (const k of PERSONAL) delete x[k]; return x; };

/** The edits of so many people are looked for and left out, and so many edits in all. When the design still does not open, as much as opens is there to look at. */
export const MOST = 8, EVER = 16;
/** The number between two others that can be halved most often: so a longer list is asked at the same places. */
export function between(a, b) { for (let step = 2 ** 30; ; step /= 2) { const n = Math.floor((b - 1) / step) * step; if (n > a) return n; } }
/**
 * SolidCraft has read the text and says that this is no design: always the same answer for the same text. That it is busy with a file, that it has
 * no memory left or that it broke off says nothing about the design.
 */
const isNo = (e) => e?.name === 'Error' && !/^a file is being opened or saved/.test(e.message);

export class Session {
  /**
   * @param app        { request, execute } of window.solidcraft
   * @param merger     any merger (merger.js)
   * @param block      (on) => void: keep mouse and keys away from SolidCraft while a design is opened
   * @param hands      () => { down, at }: whether a mouse button is down, and when the last input was
   * @param emit       (type, detail) => void: what happened, for the page and for the tests
   * @param seen       (ui) => void: SolidCraft's `ui.inspect`, every time it is asked, some eight times a second
   * @param spoil      for a test only: changes this person's copy of the design, so that a difference has to be found
   */
  constructor({ app, merger, block = () => {}, hands = () => ({ down: false, at: 0 }), emit = () => {}, sendResolved = true, everyMs = 120, restMs = 700, retryMs = 500, againMs = 10_000, spoil = null, seen = () => {}, now = () => Date.now() }) {
    Object.assign(this, { app, merger, block, hands, emit, sendResolved, everyMs, restMs, retryMs, againMs, spoil, seen, now });
    Object.assign(this, { before: null, revision: null, view: NOTHING, shown: null, shownText: null, shownEdits: new Set(), front: null, solid: null, refusedFor: null, design: null, messages: [], bodies: new Map(),
      locked: false, opened: 0, openMs: 0, cold: false, refused: null, doing: null, sketch: null, waiting: 0, heldBy: null, behind: null, stopped: false, queue: [], result: null, stuck: null, answers: new Map(), sure: new Set(), numbers: new Map(), anew: false });
  }

  /** `design`: what a new part begins with. It is put down to "start", so that nobody's undo takes it back. */
  async start(design = null) {
    if (design) {
      await this.app.request('document.import', { text: JSON.stringify(lowNumbers(design)), name: 'part' });
      const { design: put } = await this.#read(), change = capture(this.merger.result().design, put), view = await this.#look();
      if (change) this.merger.change(change, sight(view, NOTHING, change), this.merger.front(), 'start');
    }
    await this.#open();
  }
  async run() {
    while (!this.stopped) {
      try { await this.step(); } catch (e) { this.emit('trouble', { text: String(e?.stack ?? e) }); await sleep(500); }
      await sleep(this.everyMs);
    }
  }
  /** Runs `f` between two steps, when nothing is being opened. */
  between(f) { return new Promise((ok, no) => this.queue.push(async () => { try { ok(await f()); } catch (e) { no(e); } })); }

  async step() {
    while (this.queue.length) await this.queue.shift()();
    const { revision } = await this.app.request('document.revision'), busy = await this.#busy();
    // Only looking: whatever was changed here all the same is not kept, the shared design is opened again.
    if (this.still && revision !== this.revision) this.before = null;     // `before`: what is open, as long as that is known
    if (!this.before) this.shown = this.shownText = this.stuck = null;
    else if (!this.still && revision !== this.revision && !busy) await this.#takeOver();
    // It could not say whether the design opens: asked again after a while, or when there is something new.
    if (this.refused && (this.now() - this.opened > this.againMs || this.refusedFor !== this.merger.log.hash)) this.refused = this.shown = this.shownText = null;
    if (this.#upToDate()) return this.#wait(0, null);
    const missing = this.merger.result().edits.filter((e) => !this.shownEdits.has(e.id)).length || 1, now = this.now();
    this.behind ??= now;
    // Opening stops SolidCraft for as long as it takes. Someone who is using it gets twice that time to themselves
    // in between; someone who only looks gets the next version at once.
    const hand = this.hands(), late = now - this.behind, rest = hand.at > this.opened && now - this.opened < Math.max(this.restMs, 2 * this.openMs);
    if (busy || (hand.down && late < 10_000) || (now - hand.at < 300 && late < 3000) || rest) return this.#wait(missing, busy);
    await this.#open();
  }
  #wait(n, why) {
    if (n === 0) this.behind = null;
    if (n !== this.waiting || why !== this.heldBy) { this.waiting = n; this.heldBy = why; this.emit('waiting', { n, why }); }
  }
  /** Nobody can work here: only looking, or not all of the part opens. */
  get still() { return this.locked || this.stuck !== null; }
  /** Also when the edits differ but the design does not: a note was settled, or an undo changed nothing. */
  #upToDate() {
    if (this.stuck !== null) return this.stuck === this.merger.log.hash;
    if (this.refused) return true;                                        // for now, see `step`
    if (this.merger.out.size && !this.merger.outKnown) return false;      // what to leave out depends on the whole log
    const result = this.merger.result();
    if ((result.set !== this.shown || result.log !== this.result?.log) && canonical(shared(result.design)) === this.shownText) this.#nowShown(result, this.merger.front());
    return result.set === this.shown;
  }

  /** What this person is in the middle of, if anything: 'dialog' or 'sketch'. Also kept for the others to see. */
  async #busy() {
    const ui = await this.app.request('ui.inspect'), { active_sketch: sketch } = await this.app.request('document.inspect', { timeline: false, bodies: false });
    this.sketch = sketch ?? null;
    this.seen(ui); this.doing = ui.dialog ? { dialog: ui.dialog.title ?? ui.dialog.command ?? '', say: toolWords(ui.dialog) } : this.sketch !== null ? { sketch: this.sketch } : toolName(ui.tool) ? { say: toolName(ui.tool) } : null;
    return ui.dialog ? 'dialog' : this.sketch !== null ? 'sketch' : null;
  }

  async #read() {
    const { text, revision } = await this.app.request('document.export');
    this.bodies = new Map();
    return { design: ownNames(readDesign(text), this.merger.session, { told: (m) => { this.bodies = m; } }), revision };
  }
  /** What is on the screen, bodies under the names everybody uses. */
  async #look() {
    const o = await observe(this.app), called = (n) => this.bodies.get(n) ?? n;
    return { features: o.features, bodies: Object.fromEntries(Object.entries(o.bodies).map(([n, b]) => [called(n), b])), faces: o.faces.map((f) => ({ ...f, body: called(f.body) })) };
  }

  /** The person finished something: into the log with it. Again, if they finished something more meanwhile. */
  async #takeOver() {
    let took = false, shows = null;                                      // the result their screen shows, if nothing from others is missing
    for (;;) {
      const { design, revision } = await this.#read(), change = capture(this.before, design, { resolved: this.sendResolved });
      if (change) {
        const view = await this.#look();
        // From here to the end of the block nothing else can run, so no edit of others can slip in unseen.
        const complete = (shows?.result.set ?? this.shown) === this.merger.result().set;
        let id; try { id = this.merger.change(change, sight(view, this.view, change), this.front); } catch (e) {
          // Nobody else could read it. Better without it here too, and told, than on this screen alone.
          this.emit('unsent', { text: String(e?.message ?? e) }); this.before = this.shownText = null; return;
        }
        const result = this.merger.result();
        this.view = view; this.cold = false; this.shownEdits.add(id); took = true;
        shows = complete ? { result, front: this.merger.front() } : null;
        this.emit('edit', { id, set: result.set, bytes: JSON.stringify(change).length, complete, exact: same(shared(result.design), shared(design)) });
      }
      this.before = design; this.revision = revision;
      if ((await this.app.request('document.revision')).revision === revision || await this.#busy()) break;
    }
    if (shows && !this.merger.out.size) this.#nowShown(shows.result, shows.front); else if (took) this.shownText = null;      // the screen shows my edit, but not something of another's: no design counts as shown until one is opened
  }

  #nowShown(result, front) {
    // Left out until now, and in the part since others have changed something: its maker was told to make it again.
    const back = (this.result?.left ?? []).filter((x) => !x.undo && result.edits.some((e) => e.id === x.id)); if (back.length) this.emit('back', { edits: back });
    this.result = result;
    const fresh = result.edits.map((e) => e.id).filter((id) => !this.shownEdits.has(id));
    Object.assign(this, { shown: result.set, front, shownEdits: new Set(result.edits.map((e) => e.id)), shownText: canonical(shared(result.design)), solid: partHash(this.view) }); this.design = hashText(this.shownText);
    this.emit('shown', { set: this.shown, solid: this.solid, edits: result.edits.length, fresh, cold: this.cold, ms: this.openMs, importMs: this.importMs });
    this.messages = attention({ result, built: this.refused ? { refused: this.refused } : this.view });
    this.emit('attention', { messages: this.messages });
  }

  /** Opens the newest shared design, unless an edit slipped in first. */
  async #open() {
    const t = this.now();
    this.block(true);
    try {
      if (this.before && !this.still) {
        if (await this.#busy()) return;                                   // also gives what was typed or clicked just before its turn
        const { design } = await this.#read();
        if (capture(this.before, design, { resolved: this.sendResolved })) { await this.#takeOver(); if (this.#upToDate()) return; }
      }
      const { result, front, cold } = await this.#putBest();
      // Something else is open than before: from here on a change to it is this person's.
      if (!this.before) {
        const read = await this.#read(); this.before = read.design; this.revision = read.revision;
        this.view = await this.#look(); this.cold = cold;
      }
      this.opened = this.now(); this.openMs = this.opened - t;
      this.#nowShown(result, front);
      this.#wait(0, null);
    } finally { this.block(false); }
  }
  /** Opens a design: true, or SolidCraft's no, which changes nothing. Anything else it says is thrown. */
  async #put({ design, highest }) {
    let put = forApp(design, this.merger.session, highest), there = false, early = false; if (this.spoil) put = this.spoil(put);
    // SolidCraft opens a design in a view of its own. The person's view goes along with it: SolidCraft does both before it draws, so the other one is never seen.
    const { camera } = this.opened ? await this.app.request('ui.inspect') : {}, t = this.now();
    const turn = () => { this.app.request('ui.camera', { yaw: camera.yaw, pitch: camera.pitch, roll: camera.roll ?? 0, distance: camera.distance, target: camera.target }).then(() => { early = !there; }, (e) => this.emit('trouble', { text: `the view: ${e?.message ?? e}` })); };
    const opening = this.app.request('document.import', { text: JSON.stringify(put), name: 'part' }); if (camera) turn();
    try { await opening; } catch (e) { if (!isNo(e)) throw e; return String(e.message); }
    there = true; if (early) turn();                                      // the design had to wait, for a file being saved, and the view did not
    this.before = null; this.importMs = this.now() - t;                  // SolidCraft's part of openMs
    const { next_id: next } = JSON.parse((await this.app.request('document.export')).text); if (next !== put.next_id) this.emit('trouble', { text: `the counter was raised from ${put.next_id} to ${next}` });
    return true;
  }
  /** What SolidCraft says to these edits: asked once, as its answer to a text is always the same. */
  async #opens(ops) {
    const key = this.#key(ops); if (!this.answers.has(key)) this.answers.set(key, await this.#put(this.merger.result(ops))); return this.answers.get(key);
  }
  #key(ops) { return ops.map((op) => { if (!this.numbers.has(op)) this.numbers.set(op, this.numbers.size); return this.numbers.get(op); }).join(); }
  /** Leaves what these edits give on the screen: true, or SolidCraft's no. */
  async #show(ops) {
    const key = this.#key(ops), result = this.merger.result(ops); if (typeof this.answers.get(key) === 'string') return this.answers.get(key);
    if (this.before && !this.anew && canonical(shared(result.design)) === (this.shownText ?? canonical(shared(this.before)))) return true;
    const answer = await this.#put(result); if (answer !== true) this.answers.set(key, answer); return answer;
  }
  /**
   * Which of these edits go into the design, so that SolidCraft opens it, and which are left out. When it says no: an empty part opens and this
   * one does not, so somewhere between them is an edit from which on it does not. Halving finds it, it is left out, and so on.
   *
   * The answer depends on the list alone. It is worked out from nothing for every new list, so that somebody who comes later finds the same as those
   * who were here all the time. Only SolidCraft's answers are kept, and a longer list is asked at the same places, so that costs little.
   */
  async #find(all) {
    const out = new Set();
    for (;;) {
      const some = all.filter((op) => !out.has(op)), why = await this.#show(some); if (why === true) return { out, some };
      if (!some.length) throw new Error(why); let yes = 0, no = some.length;
      while (no - yes > 1) { const n = between(yes, no); if (await this.#opens(some.slice(0, n)) === true) yes = n; else no = n; }
      // An edit must not go because the computer had something else to do: both once more, with the same answer.
      const key = this.#key(some.slice(0, no)); if (!this.sure.has(key)) {
        const said = await this.#put(this.merger.result(some.slice(0, no))), other = await this.#put(this.merger.result(some.slice(0, yes)));
        if (said === true || other !== true) { this.#forget(); throw new Error('SolidCraft does not give the same answer twice'); } this.sure.add(key);
      }
      const now = [...out, some[no - 1]], people = new Set(now.filter((op) => op.b.op !== 'undo').map((op) => op.u));
      if (people.size > MOST || now.length > EVER) { await this.#show(some.slice(0, yes)); return { out, some: some.slice(0, yes), stuck: true }; }
      out.add(some[no - 1]);
    }
  }
  #forget() { this.answers.clear(); this.sure.clear(); this.numbers.clear(); }
  /** Opens the shared design and returns what of it is open. */
  async #putBest() {
    this.stuck = this.refused = null; if (this.answers.size > 2000) this.#forget();
    for (let tries = 1; ; tries++) {
      // All at one moment: an edit that arrives while SolidCraft is busy is not on the screen.
      const { merger } = this, all = merger.all(), { hash: log } = merger.log, vector = merger.log.vector(), fresh = !this.answers.size, was = [...merger.out.keys()].join();
      try {
        const { out, some, stuck } = await this.#find(all); merger.leaveOut([...out], log); if (stuck) this.stuck = log; this.anew = false;
        if (stuck || [...merger.out.keys()].join() !== was) this.emit(stuck ? 'stuck' : 'left-out', { ids: [...merger.out.keys()], opened: some.length, of: all.length });
        const result = !stuck && merger.log.hash === log ? merger.result() : { ...merger.result(some), log }; return { result, front: merger.front(result, vector), cold: fresh || !out.size };
      } catch (e) { if (tries >= 4) { this.refused = String(e?.message ?? e); this.refusedFor = merger.log.hash; return { result: merger.result(), front: merger.front(), cold: false }; } await sleep(this.retryMs * tries); }
    }
  }
  /** Builds the shared design again from its text. False: not now, somebody is in the middle of something. */
  async again() { if (await this.#busy()) return false; this.#forget(); this.shown = this.stuck = null; this.anew = true; await this.#open(); return !this.anew; }

  /** `{ ask }` when others have built on what would go; call again with `sure` to do it all the same. */
  undo({ sure = false } = {}) {
    return this.between(async () => {
      const busy = this.still ? 'locked' : await this.#busy();
      if (busy) return { busy };
      if (this.before && (await this.app.request('document.revision')).revision !== this.revision) await this.#takeOver();
      const told = this.merger.undo({ dryRun: true });
      if (told.needed) return { needed: true };
      if (!told.takesBack) return { empty: true };
      if (told.builtOn.length && !sure) return { ask: told.builtOn };
      const done = this.merger.undo();
      if (!this.#upToDate()) await this.#open();
      return done;
    });
  }
  redo() { return this.between(async () => { const id = this.still ? null : this.merger.redo(); if (id && !(await this.#busy()) && !this.#upToDate()) await this.#open(); return { id }; }); }
  /** "Leave it like this": the message goes away for everybody. */
  settle(key) { this.merger.settle(key); }

  /** Until what is on the screen has been taken over, or somebody is still in the middle of something. */
  async taken() { while ((await this.app.request('document.revision')).revision !== this.revision && !(await this.#busy())) await sleep(20); }
  /** For the others: which edits I have and show, and the hashes of the design they give and of the part I built from it. */
  digest() { return { set: this.shown, log: this.result?.log, design: this.shownText ? this.design : null, solid: this.solid, cold: this.cold, n: this.shownEdits.size }; }
}

/**
 * Compares my part with the others'. Who has the same edits must have the same part, also when some of them were left out. After a
 * difference both work it out again from nothing; if it is still there, it is real, and both are told.
 */
export class Compare {
  constructor({ session, emit = () => {}, now = () => Date.now() }) { Object.assign(this, { session, emit, now, apart: new Map(), tried: new Set() }); }
  /** An older page does not say which edits it has, only which are in its part. */
  #alike(mine, d) { return typeof d.log === 'string' && mine.log ? d.log === mine.log : d.set === mine.set; }
  async against(others) {
    const mine = this.session.digest(), seen = new Set();
    for (const [who, d] of others) {
      if (!d || !mine.set || !this.#alike(mine, d) || (d.solid === mine.solid && (!d.design || !mine.design || d.design === mine.design))) continue;
      seen.add(who);
      if (!this.apart.has(who)) { this.apart.set(who, { since: this.now(), real: false }); this.emit('apart', { who, set: mine.set, mine: mine.solid, theirs: d.solid }); }
      const a = this.apart.get(who);
      if (mine.cold && d.cold && !a.real) { a.real = true; this.emit('differs', { who, set: mine.set }); }
      const now = mine.log ?? mine.set; if (!mine.cold && !this.tried.has(now)) { this.tried.add(now); this.session.between(async () => { if (await this.session.again() === false) this.tried.delete(now); }); }
    }
    for (const [who, a] of this.apart) {
      if (seen.has(who)) continue;
      const d = others.get(who);
      if (d && !this.#alike(mine, d)) continue;                            // not comparable just now
      this.apart.delete(who); this.emit('together', { who, afterMs: this.now() - a.since });
    }
  }
}
