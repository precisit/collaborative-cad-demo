// Who keeps a part, and who may work on it. Plain functions, tested without a browser.
//
// The way of this demo ("official"): the browser a part was made in, the host's, has the part. Everybody else's browser keeps a
// safety copy, which is only ever used in the same room. As long as somebody is working on the part, everybody who comes
// can work on it too, also when the host has left. Somebody who comes when nobody is there sees the last version, and
// chooses: wait, or make a copy of their own, in a new room. So two versions of a part are always somebody's choice.
//
// This is good order, not security: anybody with the link can take part, and another program could ignore these rules.

import { oneLine } from './cad/doing.js';

export const WAYS = {
  /** Every browser keeps the part, and everybody may always work on what they have. */
  everyone: { guestKeeps: true, aloneMayEdit: true },
  /** Only the host's browser keeps the part. */
  host: { guestKeeps: false, aloneMayEdit: false },
  official: { guestKeeps: true, aloneMayEdit: false },
};

/**
 * What a page may do in a room. "live": work on the part. "look": see the last version. "nothing": there is nothing to see yet.
 * Once live, a page stays live until it is closed, also alone and also without a connection.
 */
export class Standing {
  constructor({ way = WAYS.official, host = false }) { Object.assign(this, { way, host, live: false, mode: 'nothing' }); }
  /**
   * `size`: edits I have. `others`: what the others say of themselves, { live, size, entries }. `entries`: with those that do not count (cad/shape.js).
   * An older page does not know the difference and says all of them.
   */
  update({ size, entries = size, others = [] }) {
    if (!this.live) {
      const withThem = others.some((o) => o.live && (o.entries === undefined ? entries : size) >= (o.size ?? 0));             // and I have what they have
      this.live = size > 0 ? this.host || this.way.aloneMayEdit || withThem : this.way.aloneMayEdit || withThem;
    }
    return (this.mode = this.live ? 'live' : size > 0 ? 'look' : 'nothing');
  }
}

/**
 * Somebody was in the room when this page came, and none of them has ever been reached: the connection does not come through. That is not an
 * empty room. `line`: the jsflow room; `reached`: whether a link to anybody was up since. What jsflow does not know is no reason to say it.
 */
export const cutOff = (line, reached) => Boolean(line) && !reached && !line.peers().length && (line.peersAtJoin?.present ?? 0) > 0;

/** A name nobody can guess: 128 random bits. */
export const roomName = (random = crypto.getRandomValues(new Uint8Array(16))) => btoa(String.fromCharCode(...random)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/**
 * The address of a part. One that has not been shared is on this browser only, and its address says so: whoever gets that address from
 * the address bar is told what is missing, instead of waiting for a part that does not come. The page of a shared part has the link itself.
 */
const UNSHARED = '#unshared/';
export const isUnshared = (hash) => hash.startsWith(UNSHARED);
export const roomIn = (hash) => { const room = hash.slice(isUnshared(hash) ? UNSHARED.length : 1); return /^#/.test(hash) && /^[A-Za-z0-9_-]{16,64}$/.test(room) ? room : null; };
export const hashOf = (room, shared) => (shared ? '#' : UNSHARED) + room;
/**
 * Whether opening this address takes the page into a room with others, who then see its IP address: said before it joins. `part`: what this
 * browser knows of the part. One's own part takes no room until it is shared; anybody else's always does, also before its maker has shared it.
 */
export const joins = (hash, part, madeHere = false) => (!roomIn(hash) ? false : part?.role === 'host' ? part.shared ?? !isUnshared(hash) : !madeHere);

/** The address to share: this page and the room, nothing else. */
export function shareLink(href, room) { const u = new URL(href); u.search = ''; u.hash = room; return u.href; }

/** The label somebody came with (`?ref=hn`), if it has the shape jsflow.com takes; otherwise null. */
export const refOf = (search) => { const ref = new URLSearchParams(search).get('ref') ?? ''; return /^[a-z0-9-]{1,32}$/.test(ref) ? ref : null; };
/** A link with that label, and nothing else of this page's address. */
export const withRef = (href, ref) => { const u = new URL(href); if (ref) u.searchParams.set('ref', ref); return u.href; };

// ---- the parts this browser knows of: { room: { role, title, hostName, created, edited, edits, others, shared } }

/** The name of a part, and of a person, as this page shows them: plain text, one line, not long. */
export const titleOf = (title) => oneLine(title, 40) || 'Part';
export function parseShelf(text) {
  try {
    const o = JSON.parse(text ?? '{}');
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o).filter(([room, p]) => roomIn('#' + room) && p && ['host', 'guest'].includes(p.role) && Number.isFinite(p.edited))
      .map(([room, p]) => [room, { ...p, title: titleOf(p.title), hostName: oneLine(p.hostName, 24) || null, ...(p.others !== undefined && { others: [p.others].flat().filter((x) => typeof x === 'string') }) }]));
  } catch { return {}; }
}
export const shelfList = (shelf) => Object.entries(shelf).map(([room, p]) => ({ room, ...p })).sort((a, b) => b.edited - a.edited);

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, (now - ms) / 1000), n = (k, unit) => `${k} ${unit}${k === 1 ? '' : 's'} ago`;
  return s < 60 ? 'just now' : s < 3600 ? n(Math.floor(s / 60), 'minute') : s < 86400 ? n(Math.floor(s / 3600), 'hour') : s < 172800 ? 'yesterday' : n(Math.floor(s / 86400), 'day');
}
export const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

// ---- the note on changes that take long. What is measured: how long opening the shared design stops the CAD program here.
export const SLOW_MS = 2000, QUICK_MS = 1600;
/** From this size on, a part takes about two seconds also on a fast computer with nothing else to do (measured). */
export const isLarge = ({ features, faces }) => features >= 60 || faces >= 150;
/**
 * Three slow openings in a row, all within two minutes, make the note come. Two quick ones in a row, or a minute without a slow one, make it go.
 */
export class Slowness {
  constructor() { this.recent = []; this.on = false; }
  opened(ms, now = Date.now()) { this.recent = [...this.recent, { ms, now }].slice(-3); return this.look(now); }
  look(now = Date.now()) {
    const r = this.recent, slow = r.filter((x) => x.ms > SLOW_MS);
    if (r.length === 3 && slow.length === 3 && now - r[0].now < 120_000) this.on = true;
    if (r.slice(-2).every((x) => x.ms < QUICK_MS) || !slow.length || now - slow.at(-1).now > 60_000) this.on = false;
    return this.on;
  }
  get seconds() { return Math.max(1, Math.round([...this.recent].sort((a, b) => a.ms - b.ms)[Math.floor(this.recent.length / 2)].ms / 1000)); }
}
/** True whether the part or the computer is the reason. Fewer holes are advised only for a part that really is large. */
export const slowText = (seconds, size) => `Changes from others take about ${seconds} second${seconds === 1 ? '' : 's'} to show on this computer right now. ${isLarge(size) ? `This part is large (${size.features} features): fewer holes and copies make it quicker. A busy computer adds to it.` : 'A busy computer can cause that, and so can a large part.'}`;

/** jsflow has no place for us at the moment: that passes by itself, and asking often makes it worse. */
export const isBusy = (e) => ['too_many_rooms', 'server_full', 'rate', 'too_many_streams', 'quota', 'room_full'].includes(e?.code);
/** Why jsflow does not let us in, in plain words. */
export function joinText(e) {
  switch (e?.code) {
    case 'too_many_rooms': case 'server_full': return 'Too many rooms are open in this demo right now, so browsers cannot find each other in a new one.';
    case 'rate': case 'too_many_streams': return 'Very many people are using this demo right now.';
    case 'quota': return 'This demo has used up what it may use this month.';
    case 'room_full': return 'This room is full.';
    case 'origin': case 'unknown_app': return `This address may not use the demo's jsflow key (${e.code}).`;
    case 'unsupported_browser': return 'This browser is too old. It needs Chrome or Edge 137, Safari 17 or Firefox 130.';
    default: return 'jsflow cannot be reached.';
  }
}
