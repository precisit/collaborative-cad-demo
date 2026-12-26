// Notices finished edits in a running SolidCraft, however they were made, and turns each into a change.
// Nothing is taken while a dialog or a sketch is open: those are not finished.
import { capture, ownNames, readDesign } from './design.js';

export class Watcher {
  constructor({ app, session, onChange, everyMs = 150 }) {
    Object.assign(this, { app, session, onChange, everyMs, revision: null, before: null, renamed: new Map(), stopped: false, looks: 0 });
  }
  async read() { return ownNames(readDesign((await this.app.request('document.export')).text), this.session); }
  /** Call after opening a design from outside, so that it is not taken for an edit. */
  async settle() { this.before = await this.read(); this.revision = (await this.app.request('document.revision')).revision; }
  /** Whether the person is in the middle of something. */
  async busy() {
    const ui = await this.app.request('ui.inspect');
    if (ui.dialog) return 'dialog';
    return (await this.app.request('document.inspect', { timeline: false, bodies: false })).active_sketch === null ? null : 'sketch';
  }
  async look() {
    this.looks++;
    const { revision } = await this.app.request('document.revision');
    if (revision === this.revision || await this.busy()) return null;
    const after = await this.read(), change = capture(this.before, after);
    this.before = after; this.revision = revision;
    if (change) this.onChange(change);
    return change;
  }
  async run() { while (!this.stopped) { await this.look(); await new Promise((r) => setTimeout(r, this.everyMs)); } }
}

/** Builds the newest design only. Designs that arrive while one is being built replace each other. */
export class Builder {
  constructor(build) { Object.assign(this, { build, next: null, working: null, built: 0, skipped: 0 }); }
  want(design) {
    if (this.next) this.skipped++;
    this.next = { design };
    this.working ??= this.#work();
    return this.working;
  }
  async #work() {
    while (this.next) { const { design } = this.next; this.next = null; await this.build(design); this.built++; }
    this.working = null;
  }
}
