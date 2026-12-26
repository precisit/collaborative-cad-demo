// The same log, carried by Yjs: every edit is one entry of a Y.Map that is only ever added to. Yjs and
// y-jsflow bring the entries to everybody, repair losses, and keep them in the browser. What the
// edits mean stays the log's business.
import * as Y from 'yjs';
import { opId } from './log.js';
import { LogMerger } from './merger.js';

export class YjsMerger extends LogMerger {
  constructor({ doc = new Y.Doc(), ...rest }) {
    super(rest);
    this.doc = doc; this.edits = doc.getMap('edits');
    // An entry counts under its own name only: so there is one for each edit, the same one for everybody.
    const own = (k, op) => typeof op?.a === 'string' && typeof op.s === 'number' && k === opId(op);
    this.edits.observe((e) => { if (e.transaction.origin !== this) this.take([...e.keysChanged].filter((k) => own(k, this.edits.get(k))).map((k) => this.edits.get(k))); });
    doc.on('update', (update, origin) => { if (origin === this) this.onUpdate(update); });
    this.take([...this.edits].filter(([k, op]) => own(k, op)).map(([, op]) => op));
  }
  share(ops) { this.doc.transact(() => { for (const op of ops) this.edits.set(opId(op), op); }, this); }
  receive(update) { try { Y.applyUpdate(this.doc, update, 'other'); } catch { /* not an update */ } }
  state() { return Y.encodeStateVector(this.doc); }
  missing(state) {
    const update = Y.encodeStateAsUpdate(this.doc, state);
    return update.length > 2 ? [update] : [];                  // two bytes: nothing new, nothing deleted
  }
}
