// The same log, carried by Yjs: every edit is one entry of a Y.Map that is only ever added to. Yjs and
// y-jsflow bring the entries to everybody, repair losses, and keep them in the browser. What the
// edits mean stays the log's business.
import * as Y from 'yjs';
import { opId } from './log.js';
import { LogMerger } from './merger.js';

/** Lists and tables inside one another, more than y-jsflow takes (its README, Limits). Shared types are none of ours: not looked into. */
const DEEPEST = 200;
const tooDeep = (v, left = DEEPEST) => v !== null && typeof v === 'object' && !(v instanceof Y.AbstractType) && !ArrayBuffer.isView(v) && (left === 0 || Object.values(v).some((x) => tooDeep(x, left - 1)));
/**
 * Takes such values out of a part that is opened. No page of ours writes one and none ever counted, but whoever joins would be
 * refused the whole part because of it. The names of the entries that are gone.
 */
export function dropTooDeep(doc) {
  const gone = [];
  doc.transact(() => { for (const name of [...doc.share.keys()]) { const map = doc.getMap(name); for (const [k, v] of [...map]) if (tooDeep(v)) { map.delete(k); gone.push(k); } } }, 'too deep');
  return gone;
}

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
