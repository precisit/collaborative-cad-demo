// Who is called what, and who comes and goes. No page and no timers of its own, so it is tested without a browser.
//
// Everything hangs on a person's id, never on the name: a name is whatever somebody typed. That keeps people from being
// mistaken for each other. It is no protection against a changed page, which could say it is anybody.

import { ours } from './colours.js';

export const QUIET_MS = 5000;                                             // after my own connection: who appears now was here before me
export const GRACE_MS = 10_000;                                           // gone for less: a reload or a short drop, nothing is said
export const AWAY_MS = 60_000;                                            // page hidden for this long: "is away"
export const LOST_MS = 300_000;                                           // cut off without a goodbye for this long: "left"

/** What another page says of itself in its presence: exactly our fields, each of its kind. Null when it does not say who it is. */
export function presence(x) {
  const u = x?.user; if (typeof u?.id !== 'string') return null;
  const number = (v, other) => (Number.isFinite(v) ? v : other), text = (v) => (typeof v === 'string' ? v : null), table = (v) => (v && typeof v === 'object' ? v : null), d = table(x.doing), g = table(x.digest), c = table(x.chat);
  return {
    user: { id: u.id, name: text(u.name) ?? '', typed: number(u.typed, 0), since: number(u.since, 0), colour: ours(u.colour) }, window: text(x.window), came: number(x.came, 0), peer: ['string', 'number'].includes(typeof x.peer) ? x.peer : null,
    chat: c && { n: number(c.n, 0), hash: text(c.hash) }, host: Boolean(x.host), live: Boolean(x.live), hidden: x.hidden === true, size: number(x.size, 0), entries: x.entries === undefined ? undefined : number(x.entries, 0), points: x.points ? 1 : 0, follows: text(x.follows), base: text(x.base),
    doing: d && { ...(text(d.dialog) !== null && { dialog: d.dialog }), ...(text(d.say) !== null && { say: d.say }), ...(Number.isFinite(d.sketch) && { sketch: d.sketch }) }, selected: Array.isArray(x.selected) ? x.selected.filter((s) => typeof s === 'string').slice(0, 8) : [],
    digest: g && { set: text(g.set), log: text(g.log) ?? undefined, design: text(g.design), solid: text(g.solid), cold: g.cold === true, n: number(g.n, 0) },
  };
}

const alike = (name) => name.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * What to put after a name that more than one person goes by, or nothing. Of those who are here, the one who took the name first
 * keeps it bare, the next is "2". Who has left is "left". The same on every screen.
 * @param people [{ id, name, since, here }]  @returns Map id -> '' | '2' | 'left' | 'left, 2'
 */
export function marks(people) {
  const same = new Map(), out = new Map(), later = (a, b) => (a.since ?? 0) - (b.since ?? 0) || (a.id < b.id ? -1 : 1);
  for (const p of people) { const k = alike(p.name); same.set(k, [...(same.get(k) ?? []), p]); }
  for (const all of same.values()) {
    const here = all.filter((p) => p.here).sort(later), gone = all.filter((p) => !p.here).sort((a, b) => (a.id < b.id ? -1 : 1));
    here.forEach((p, i) => out.set(p.id, i ? String(i + 1) : ''));
    gone.forEach((p, i) => out.set(p.id, all.length === 1 ? '' : i ? `left, ${i + 1}` : 'left'));
  }
  return out;
}
export const inBrackets = (...marks) => (marks.some(Boolean) ? `(${marks.filter(Boolean).join(', ')})` : '');
export const withMark = (name, mark) => (mark ? `${name} ${inBrackets(mark)}` : name);

const WORDS = { joined: 'joined', left: 'left', away: 'is away', back: 'is back' };
export const eventText = (e) => (e.kind === 'renamed' ? `${e.from} renamed to ${e.name}` : `${e.name} ${WORDS[e.kind]}`);

/** Works out from the presence what to tell of people: joined, left, is away, is back, renamed. Every page for itself; nothing of it is sent. */
export class Comings {
  /** `hold`: for how long the presence of somebody whose connection broke is kept (y-jsflow's leaveHoldMs). */
  constructor({ me, hold = 3000, keep = 100 }) { Object.assign(this, { me, hold, keep, known: new Map(), downs: new Map(), events: [], n: 0, line: null, at: null, quiet: 0 }); }

  /**
   * @param people who is here now, also me: [{ id, name, label, peers, hidden }]; `label` is the name with its mark, `peers` the connections of all
   *               their windows, `hidden`: every window is
   * @param line   the number of my connection, null while there is none: then nothing can be said of the others
   * @param first  nobody was in the room when I came: whoever appears has joined
   * @param faded  who is missing now ran out by itself (nothing heard for 30 s) and did not take leave
   * @param clock  the chat's clock: an event stands after all messages up to it
   */
  update(people, { line, first = false, faded = false, clock = 0, now = Date.now() }) {
    this.now = now;
    const mine = people.find((p) => p.id === this.me); if (mine) this.#named(mine, clock);
    if (line === null) { this.line = null; return; }
    const slept = this.at !== null && now - this.at > 5000;                 // this computer slept: what I missed is not theirs
    if (line !== this.line || slept) { for (const k of this.known.values()) { if (k.goneAt !== null) k.goneAt = now; if (k.hiddenAt !== null) k.hiddenAt = now; if (line !== this.line) k.seen = false; } if (line !== this.line) { this.quiet = first ? now : now + QUIET_MS; this.downs.clear(); } }
    this.line = line; this.at = now;
    const here = new Set([this.me]);
    for (const p of people) {
      if (here.has(p.id)) continue; here.add(p.id); let k = this.known.get(p.id);
      if (!k || k.left) { k = { name: p.name, goneAt: null, hiddenAt: null, away: false, left: false, bye: false }; this.known.set(p.id, k); if (now >= this.quiet) this.#say('joined', p.id, p.label, clock); }
      else this.#named(p, clock);
      Object.assign(k, { label: p.label, peers: p.peers, seen: true, goneAt: null, bye: false, hiddenAt: p.hidden ? k.hiddenAt ?? now : null });
      if (p.hidden && !k.away && now - k.hiddenAt >= AWAY_MS) { k.away = true; this.#say('away', p.id, p.label, clock); }
      if (!p.hidden && k.away) { k.away = false; this.#say('back', p.id, p.label, clock); }
    }
    for (const [id, k] of this.known) {
      if (id === this.me || here.has(id) || k.left) continue; const downs = (k.peers ?? []).map((p) => this.downs.get(p)), all = downs.length > 0 && downs.every(Boolean), last = all ? Math.max(...downs.map((d) => d.at)) : null;
      // Closing the page takes one's presence back at once. When the connection breaks, the presence stays for `hold` longer.
      if ((all && downs.every((d) => d.left)) || (k.goneAt === null && k.seen && !faded && !(all && now - last >= this.hold / 2))) k.bye = true; k.goneAt ??= Math.min(now, last ?? now); const gone = now - k.goneAt;
      if (gone >= (k.bye ? GRACE_MS : LOST_MS)) { k.left = true; k.away = false; this.#say('left', id, k.label, clock); }
      else if (gone >= GRACE_MS && !k.bye && !k.away) { k.away = true; this.#say('away', id, k.label, clock); }
    }
  }
  /** What jsflow says of a connection: `left`, somebody said goodbye; otherwise it broke, `at` that time. Their presence stays for some seconds longer. */
  down(peer, { left, at }) { this.downs.set(peer, { left, at }); }
  up(peer) { this.downs.delete(peer); }
  /** Here, or not reachable for so short a time that nobody has been told. */
  here(id) { const k = this.known.get(id); return id === this.me || Boolean(k && !k.left); }

  #named(p, clock) {
    const k = this.known.get(p.id); if (!k) { this.known.set(p.id, { name: p.name, label: p.label, goneAt: null, hiddenAt: null }); return; }
    if (k.name !== p.name) { const from = k.label; k.name = p.name; this.#say('renamed', p.id, p.label, clock, from); }
    k.label = p.label;
  }
  /** Directly after an event of the same person, only the last state stays; two new names in a row become one. */
  #say(kind, user, name, clock, from = null) {
    let i = this.events.length; const told = (e) => (e.kind === 'renamed') === (kind === 'renamed');
    while (i > 0 && this.events[i - 1].user === user && this.events[i - 1].clock === clock) { i--; if (told(this.events[i])) { const [was] = this.events.splice(i, 1); if (kind === 'renamed') from = was.from; } }
    if (kind === 'renamed' && from === name) return;
    this.events.push({ id: `event-${++this.n}`, at: this.now, kind, user, name, from, clock }); if (this.events.length > this.keep) this.events.shift();
  }
}

/** Messages and events in the order to show them. Events older than the oldest message still kept are gone too. */
export function woven(messages, events, full = false) {
  const out = []; let i = 0; const first = full ? messages[0]?.clock ?? 0 : 0;
  for (const e of events) { if (e.clock < first) continue; while (i < messages.length && messages[i].clock <= e.clock) out.push({ message: messages[i++] }); out.push({ event: e }); }
  while (i < messages.length) out.push({ message: messages[i++] });
  return out;
}
