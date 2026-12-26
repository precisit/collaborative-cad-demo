// The shared edit log. It is a set of edits plus one rule for their order, so peers that hold the
// same edits have the same sequence, whatever order the edits arrived in. Nobody is in charge.
//
// An edit: { a, s, l, u, b }
//   a  author session (new for every page load), s  its number there, from 1
//   l  Lamport clock: higher than that of every edit the author had seen
//   u  the person, who may undo their own edits also after a reload
//   b  what it does

import { canonical, hashText, xorHex, EMPTY } from './hash.js';
import { goodEdit } from './shape.js';

export const opId = (op) => op.a + '.' + op.s;

/** The one order: by clock, then author, then number. An edit always comes after what its author saw. */
export function compareOps(x, y) {
  return x.l - y.l || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.s - y.s);
}

/**
 * Clocks and the numbers of features have an end. So that they last, only what follows closely on the others counts from `free`
 * on. Below that everything does.
 */
export const follows = (n, reached, free, leap) => n < free || n <= Math.max(reached, free) + leap;
/** Older pages counted up to here, and every edit of theirs counts. */
const CLOCKS = 2 ** 40;

export class OpLog {
  constructor() {
    this.ops = new Map();       // id -> op
    this.sums = new Map();      // id -> hash of the op
    this.hash = EMPTY;          // of the whole set, whatever the arrival order
    this.upTo = new Map();      // author -> n: all of 1..n are here
    this.arrival = [];          // for a test only
    this.sorted = null;         // the edits that count, in order, and the clock they have reached
  }

  get size() { return this.ops.size; }

  /** 'new', 'known', 'invalid', or 'conflict' when two different edits carry one id. */
  add(op) {
    if (!goodEdit(op)) return 'invalid';
    const id = opId(op), sum = hashText(canonical(op));
    if (this.ops.has(id)) return this.sums.get(id) === sum ? 'known' : 'conflict';
    this.ops.set(id, op);
    this.sums.set(id, sum);
    this.hash = xorHex(this.hash, sum);
    this.arrival.push(op);
    this.sorted = null;
    let n = this.upTo.get(op.a) ?? 0;
    while (this.ops.has(op.a + '.' + (n + 1))) n++;
    this.upTo.set(op.a, n);
    return 'new';
  }

  /** Judged on the whole set, each time anew: an edit that comes before the ones it follows counts as soon as they are here. */
  #order() {
    if (this.sorted) return this.sorted;
    const ops = []; let clock = 0;
    for (const op of [...this.ops.values()].sort(compareOps)) if (follows(op.l, clock, CLOCKS, 2 ** 20)) { ops.push(op); clock = op.l; }
    return (this.sorted = { ops, clock });
  }
  inOrder() { return this.#order().ops; }
  get clock() { return this.#order().clock; }

  vector() { return Object.fromEntries([...this.upTo].filter(([, n]) => n > 0)); }

  /** Whether `vector` (another peer's) covers an edit that is missing here. */
  lacks(vector) {
    return Object.entries(vector).some(([a, n]) => n > (this.upTo.get(a) ?? 0));
  }

  /** The edits a peer with `vector` lacks. */
  since(vector) {
    return [...this.ops.values()].sort(compareOps).filter((op) => op.s > (vector[op.a] ?? 0));
  }
}
