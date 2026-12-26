// Where the others have their mouse, and whose view somebody follows: small, frequent and worth nothing a moment later. So it
// goes over the room as datagrams on a channel of its own, beside the presence and the part, and hardly anything while nothing moves.
// Nothing of it is kept. Points and cameras from others are checked here; the page never sees anything else of them.
//
//   { k: 'at', n, p: [x, y, z], h }     my mouse is on this point of the part, or of the sketch I am in. h: while it rests there I say so
//                                       again every three seconds, so who hears nothing for nine may let it go
//   { k: 'off', n }                     it is on nothing: beside the part, over a menu, outside, or the page is hidden (reliable, said once)
//   { k: 'watch', on }                  I want to see what you see, said again every two seconds (reliable)
//   { k: 'view', n, c, a, o }           what I see: the camera, how wide my picture is, and in whose window this view was made
//
// `n` counts up for every page, so what overtakes on its way is dropped. A lost datagram does not matter while others follow;
// the last one is said twice more. An older page may send points beside the part, marked b; they count as 'off'.
import { cleanCamera, cleanPoint } from './view.js';

export const POINT = 4;                                                   // channel; the chat has 1 to 3, y-jsflow 13
const WATCH_MS = 2000, FORGET_MS = 7000, AGAIN_MS = [350, 1200], STILL_MS = 3000, SILENT_MS = 9000, MAX_BYTES = 1000;
const enc = (o) => new TextEncoder().encode(JSON.stringify(o)), dec = (b) => { try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; } };
const isId = (x) => typeof x === 'string' && /^[\w-]{1,32}$/.test(x);

export class Pointers {
  /** @param changed (what, peer) => void: 'at' or 'off' of somebody, 'view' from the one I watch, 'watched' when somebody starts to watch me */
  constructor({ window = '', changed = () => {}, now = () => Date.now(), stillMs = STILL_MS, silentMs = SILENT_MS } = {}) {
    Object.assign(this, { window, changed, now, stillMs, silentMs, line: null, n: 0, at: new Map(), used: new Map(), last: new Map(), mine: null, view: null, watching: null, watchers: new Map(), seen: null, sent: 0 });
    this.hear = (from, data, info) => { if (info.channel === POINT) this.receive(from, data); };
    this.peer = (peer, up) => { if (up) this.#greet(peer); else this.gone(peer); };
  }
  attach(line) { this.detach(); this.line = line; line.on('message', this.hear); line.on('peer', this.peer); this.timer = setInterval(() => this.beat(), 250); }
  detach() { clearInterval(this.timer); this.line?.off('message', this.hear); this.line?.off('peer', this.peer); this.line = null; for (const p of [...this.at.keys()]) this.gone(p); this.last.clear(); this.used.clear(); this.watchers.clear(); }

  #cast(o) { this.sent++; try { this.line?.broadcast(enc(o), { channel: POINT }); } catch { /* the line has ended */ } }
  #quick(peer, o) { if (!this.line?.send) return this.#sure(peer, o); this.sent++; try { this.line.send(peer, enc(o), { channel: POINT }); } catch { /* the line has ended */ } }
  #sure(peer, o) { this.sent++; try { this.line?.sendReliable(peer, enc(o), { channel: POINT })?.catch?.(() => {}); } catch { /* the line has ended */ } }
  get alone() { return !this.line?.peers().length; }

  // ---- mine
  /** My mouse is on this point. */
  point(p) {
    p = cleanPoint(p); if (!p || this.alone) return false; if (this.mine && this.mine.p.every((x, i) => x === p[i])) return false;
    const at = this.now(); this.mine = { p, at, again: 0, next: at + AGAIN_MS[0] }; this.#cast(this.#myPlace()); return true;
  }
  #myPlace() { return { k: 'at', n: ++this.n, p: this.mine.p, h: 1 }; }
  /** It is on nothing. Said once, however long it stays there. */
  off() { if (!this.mine) return false; this.mine = null; const o = { k: 'off', n: ++this.n }; for (const p of this.line?.peers() ?? []) this.#sure(p, o); return true; }
  /** What I see, for those who watch me. `origin`: the window whose hand made this view, mine or that of the one I follow. */
  show(camera, aspect, origin = this.window) {
    const c = cleanCamera(camera); if (!c || !(aspect > 0)) return false; const text = JSON.stringify([c, aspect, origin]); if (this.view?.text === text) return false;
    this.view = { text, c, a: Math.round(aspect * 1000) / 1000, o: origin, at: this.now(), again: 0 }; if (!this.watchers.size) return false; for (const p of this.watchers.keys()) this.#quick(p, this.#mySight()); return true;
  }
  #mySight() { return { k: 'view', n: ++this.n, c: this.view.c, a: this.view.a, o: this.view.o }; }
  #greet(peer) { if (this.mine) this.#sure(peer, this.#myPlace()); if (this.watching === peer) this.#ask(); }

  // ---- whose view I follow
  watch(peer) { if (this.watching === peer) return; if (this.watching !== null) this.#sure(this.watching, { k: 'watch', on: 0 }); this.watching = peer; this.seen = null; if (peer !== null) this.#ask(); }
  #ask() { this.asked = this.now(); this.#sure(this.watching, { k: 'watch', on: 1 }); }

  /** Four times a second: the last word again, whom nobody has heard of any more, and who still watches. */
  beat() {
    const now = this.now(); if (!this.line) return;
    const m = this.mine, v = this.watchers.size ? this.view : null;
    if (m && !this.alone && now >= m.next) { m.again++; m.next = m.again < AGAIN_MS.length ? m.at + AGAIN_MS[m.again] : now + this.stillMs; this.#cast(this.#myPlace()); }
    if (v && !this.alone && v.again < AGAIN_MS.length && now - v.at >= AGAIN_MS[v.again]) { v.again++; for (const p of this.watchers.keys()) this.#quick(p, this.#mySight()); }
    for (const [p, a] of this.at) if (a.rests && now - a.at > this.silentMs) this.#away(p);          // its 'off' got lost, or its page hangs
    for (const [p, t] of this.watchers) if (now - t > FORGET_MS) this.watchers.delete(p);
    if (this.watching !== null && now - this.asked >= WATCH_MS) this.#ask();
  }

  // ---- the others
  #away(peer) { if (this.at.delete(peer)) this.changed('off', peer); }
  gone(peer) { this.last.delete(peer); this.used.delete(peer); this.watchers.delete(peer); this.#away(peer); }
  receive(from, data) {
    const o = data.length <= MAX_BYTES ? dec(data) : null; if (!o || typeof o !== 'object') return;
    if (o.k === 'watch') { const was = this.watchers.has(from); if (o.on === 1) this.watchers.set(from, this.now()); else this.watchers.delete(from); if (o.on === 1 && !was) { this.view = null; this.changed('watched', from); } return; }      // the page looks and says what it sees, to everybody who watches
    const kind = o.k === 'view' ? 1 : 0, last = this.last.get(from) ?? [0, 0]; if (!Number.isSafeInteger(o.n) || o.n <= last[kind] || o.n > 2 ** 40) return; last[kind] = o.n; this.last.set(from, last);
    if (o.k === 'off' || o.k === 'at') this.used.set(from, this.now()); if (o.k === 'off' || (o.k === 'at' && o.b === 1)) return this.#away(from);
    if (o.k === 'at') { const p = cleanPoint(o.p), was = this.at.get(from), at = this.now(); if (!p) return; if (was?.p.every((x, i) => x === p[i])) return void (was.at = at); this.at.set(from, { p, rests: o.h === 1, at }); return this.changed('at', from); }
    if (o.k === 'view' && from === this.watching) { const c = cleanCamera(o.c), a = typeof o.a === 'number' && o.a > 0.05 && o.a < 50 ? o.a : null; if (c && a && isId(o.o)) { this.seen = { c, a, origin: o.o, at: this.now() }; this.changed('view', from); } }
  }
}

/** Calls f with the newest value, at most every `ms`: the first at once, the last always. `f` may take its time: it is never called twice at once. */
export function paced(f, ms, { now = () => performance.now(), later = (g, t) => setTimeout(g, t) } = {}) {
  let last = -Infinity, waiting = false, busy = false, has = false, value;
  const go = async () => { waiting = false; if (busy || !has) return; busy = true; has = false; last = now(); try { await f(value); } catch { /* SolidCraft had no time, or the room is gone: the next one */ } finally { busy = false; if (has) next(); } };
  const next = () => { if (waiting || busy) return; const wait = last + (typeof ms === 'function' ? ms() : ms) - now(); if (wait <= 0) go(); else { waiting = true; later(go, wait); } };
  const t = (v) => { value = v; has = true; next(); }; t.drop = () => { has = false; }; return t;
}
/** How long a pointer that is on nothing any more is still seen, on its last spot; and how much of it is left `ms` after it went. Slow at first, so that a hole crossed quickly does not show. */
export const FADE_MS = 1500;
export const strength = (ms) => Math.max(0, 1 - (Math.max(0, ms) / FADE_MS) ** 2);
/** A pointer glides from place to place, but a far jump lands at once. About 63 % of the way in `tau` ms. (As in jsflow's whiteboard demo.) */
export function glide(cur, target, dt, far, tau = 45) {
  if (!cur) return [...target]; const d = Math.hypot(target[0] - cur[0], target[1] - cur[1], target[2] - cur[2]); if (d > far || d < far * 1e-4) return [...target];
  const k = 1 - Math.exp(-dt / tau); return cur.map((x, i) => x + (target[i] - x) * k);
}
