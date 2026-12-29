// The same log, carried by Yjs: every edit is one entry of a Y.Map that is only ever added to. Yjs and
// y-jsflow bring the entries to everybody, repair losses, and keep them in the browser. What the
// edits mean stays the log's business.
import * as Y from 'yjs';
import { opId } from './log.js';
import { LogMerger } from './merger.js';

/** Lists and tables inside one another, more than y-jsflow takes (its README, Limits). */
const DEEPEST = 200;
const tooDeep = (v, left = DEEPEST) => v !== null && typeof v === 'object' && !(v instanceof Uint8Array) && (left === 0 || Object.values(v).some((x) => tooDeep(x, left - 1)));
/** What y-jsflow looks at in an item of Yjs: the values of a table or a list, and what may stand in a text or come with a document inside this one. */
const values = ({ arr, embed, value, opts }) => arr ?? [embed, value, opts];
/**
 * Takes such values out of a part that is opened, wherever they are. No page of ours writes one and none ever counted, but whoever
 * joins would be refused the whole part because of it. In a list, which is nothing of ours either, neighbours can go with it: Yjs
 * keeps what was added in a row as one item. How many items there were.
 */
export function dropTooDeep(doc) {
  const found = [...doc.store.clients.values()].flat().filter((x) => x instanceof Y.Item && !x.deleted && values(x.content).some((v) => tooDeep(v)));
  if (found.length) doc.transact((now) => { for (const x of found) x.delete(now); }, 'too deep');
  return found.length;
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
