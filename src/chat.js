// The chat of a room, after jsflow's reliable-chat example: every message goes to each person with sendReliable, has an
// id, so that a repeat is ignored, and a clock, so that everybody shows the same order. It lives beside the part and never
// touches it: other channels of the same connection, no Yjs, nothing stored. Who comes later gets what the others still have.
//
// One difference from the example: everybody's presence says which messages they have (a hash). Who sees another hash for more
// than a moment asks one of the others for all of them. That covers the late joiner, and also a message sent while a link was down.
import { hashText } from './cad/hash.js';
import { COLOURS } from './colours.js';
import { oneLine } from './cad/doing.js';
import { cleanCamera, cleanPoint } from './view.js';

export const CHAT = 1, HISTORY = 2, ASK = 3;                              // channels; y-jsflow has 13
export const MAX_TEXT = 1000, KEEP = 200;
const MAX_BYTES = 8 * 1024, PART_BYTES = 48 * 1024, LAST_CLOCK = 2 ** 40;
const enc = (o) => new TextEncoder().encode(JSON.stringify(o)), dec = (b) => { try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; } };

/** One line of text without control characters and without the signs that turn the direction of writing around. */
export const plainText = oneLine;

/** "Look here": the place on the part, and how it was looked at. { p, c, a }, or null. */
export function cleanLook(l) { const p = cleanPoint(l?.p), c = cleanCamera(l?.c); return p && c ? { p, c, a: typeof l.a === 'number' && l.a > 0.05 && l.a < 50 ? Math.round(l.a * 1000) / 1000 : 1 } : null; }

/** What came from outside, as a message of ours with exactly our fields, or null. It is only ever shown as text. */
export function clean(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const { id, clock, at, user, name, colour, text } = m;
  if (typeof id !== 'string' || !/^[\w-]{12,40}$/.test(id) || typeof user !== 'string' || !/^[\w-]{1,32}$/.test(user)) return null;
  if (!Number.isSafeInteger(clock) || clock < 1 || clock > LAST_CLOCK || !Number.isSafeInteger(at) || at < 0) return null;
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  const words = plainText(text, MAX_TEXT), look = m.look === undefined ? null : cleanLook(m.look); if (!words) return null;
  return { ...(look && { look }), id, clock, at, user, name: plainText(name, 24) || 'Someone', colour: COLOURS.includes(colour) ? colour : COLOURS[0], text: words };
}

/** The conversation: one order everywhere (clock, then time, then id), at most KEEP messages, the newest. */
export class ChatLog {
  constructor(keep = KEEP) { this.keep = keep; this.byId = new Map(); this.clock = 0; this.sorted = null; }
  add(m) {
    const known = this.byId.get(m.id); if (known) { if (m.look && !known.look) { known.look = m.look; return true; } return false; }      // an older page passes a message on without its place
    this.byId.set(m.id, m); this.clock = Math.max(this.clock, m.clock); this.sorted = null;
    while (this.byId.size > this.keep) { this.byId.delete(this.all()[0].id); this.sorted = null; }
    return this.byId.has(m.id);
  }
  all() { return (this.sorted ??= [...this.byId.values()].sort((a, b) => a.clock - b.clock || a.at - b.at || (a.id < b.id ? -1 : 1))); }
  next() { return Math.min(LAST_CLOCK, this.clock + 1); }
  digest() { return { n: this.byId.size, hash: this.byId.size ? hashText(this.all().map((m) => m.id).join()) : '' }; }
}

export class Chat {
  /**
   * @param me      () => { id, name, colour }
   * @param who     (peer) => { id, name, colour } of the person at that end, from their presence, or null
   * @param changed () => void: there is something new to show, and to say in the presence
   * @param heard   (message) => void: somebody has just written this; not for what comes from the history
   * @param named   (message) => what its writer is called now: that is what somebody who comes later gets
   */
  constructor({ me, who = () => null, named = (m) => m.name, heard = () => {}, changed = () => {}, now = () => Date.now(), everyMs = 700 }) {
    Object.assign(this, { me, who, named, heard, changed, now, everyMs, log: new ChatLog(), line: null, others: [], asked: new Map(), waiting: null, seen: new Map(), answered: new Map() });
    this.hear = (from, data, info) => this.receive(from, data, info);
  }
  attach(line) { this.line = line; this.waiting = null; line.on('message', this.hear); this.timer = setInterval(() => this.check(), this.everyMs); }
  detach() { clearInterval(this.timer); this.line?.off('message', this.hear); this.line = null; this.others = []; this.seen.clear(); this.answered.clear(); }

  /** Also without a connection, or alone: whoever comes later gets it. */
  send(said, look = undefined) {
    const text = plainText(said, MAX_TEXT); if (!text) return null;
    const { id: user, name, colour } = this.me(), id = `${this.now().toString(36)}-${[...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(36).padStart(2, '0')).join('')}`;
    const m = clean({ id, clock: this.log.next(), at: this.now(), user, name, colour, text, look }); if (!m) return null;
    this.log.add(m); for (const p of this.line?.peers() ?? []) this.#tell(p, CHAT, m);
    this.changed(); return m;
  }
  #tell(peer, channel, o) { try { this.line.sendReliable(peer, enc(o), { channel })?.catch?.(() => {}); } catch { /* the line has ended; the hash will show what is missing */ } }

  receive(from, data, info) {
    if (![CHAT, HISTORY, ASK].includes(info.channel) || !info.reliable) return;
    if (info.channel === ASK) {
      if (this.now() - (this.answered.get(from) ?? 0) < 500) return;
      this.answered.set(from, this.now()); return this.#history(from);
    }
    if (info.channel === CHAT) {
      if (data.length > MAX_BYTES) return;
      let m = clean(dec(data)); if (!m) return;
      // Who sent it is known from the connection. A name somebody else goes by in this room is not taken from the message.
      const p = this.who(from); if (p) m = clean({ ...m, user: p.id, name: p.name, colour: p.colour }) ?? m;
      if (this.log.add(m)) { this.heard(m); this.changed(); }
      return;
    }
    if (this.waiting?.peer !== from) return;                               // a history nobody asked for
    const h = dec(data), items = Array.isArray(h?.items) ? h.items.slice(0, KEEP) : []; let more = false;
    for (const x of items) { const m = clean(x); if (m && this.log.add(m)) more = true; }
    if (h?.last !== false) this.waiting = null;
    if (more) this.changed();
  }
  #history(to) {
    let items = [], bytes = 0; const all = this.log.all().map((m) => ({ ...m, name: this.named(m) }));
    for (const m of all) { const n = enc(m).length + 1; if (bytes + n > PART_BYTES) { this.#tell(to, HISTORY, { items, last: false }); items = []; bytes = 0; } items.push(m); bytes += n; }
    this.#tell(to, HISTORY, { items, last: true });
  }

  /** What the others say they have: [{ peer, n, hash }]. */
  hears(others) { this.others = others.filter((o) => Number.isInteger(o?.peer) && Number.isInteger(o.n) && typeof o.hash === 'string'); if (!this.log.byId.size) this.check(); }
  check() {
    if (!this.line) return;
    if (this.waiting && this.now() - this.waiting.at < 3000) return;       // one at a time; silent for 3 s: the next one
    this.waiting = null; const mine = this.log.digest(), reach = new Set(this.line.peers()), before = this.seen; this.seen = new Map();
    for (const o of this.others) {
      if (!o.n || o.hash === mine.hash || !reach.has(o.peer)) continue;
      const key = `${o.peer} ${o.hash} ${mine.hash}`; this.seen.set(key, true);
      if (mine.n && !before.has(key)) continue;                             // it may be on its way: look again in a moment
      const tries = this.asked.get(key) ?? 0; if (tries >= 3) continue;      // somebody whose hash never fits
      if (this.asked.size > 500) this.asked.clear();
      this.asked.set(key, tries + 1); this.waiting = { peer: o.peer, at: this.now() }; this.#tell(o.peer, ASK, {}); return;
    }
  }
}
