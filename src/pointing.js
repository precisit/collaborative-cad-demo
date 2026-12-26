// Pointers on the part, "See what Bo sees" and "Look here", on this page: between SolidCraft in its frame, the room
// (pointers.js) and a layer of ours above the frame. A pointer is a point of the part, so everybody draws it from their own
// side; a mouse that is on nothing has no pointer, and the one it had fades out on its last spot. SolidCraft is only asked,
// never changed: `ui.pick` for what is under the mouse, `ui.camera` and `ui.worldToScreen` for the view (view.js), `ui.handles`
// for where its menus and panels are, `model.mesh` for a body that `ui.pick` leaves out while a tool is open (surface.js).
// Nobody else here: nothing is asked and nothing is drawn.
import { inkOn, ours } from './colours.js';
import { toolText } from './cad/doing.js';
import { glide, paced, strength } from './pointers.js';
import { enters, reach, surfaceOf } from './surface.js';
import { View, cleanCamera, crossFor, distance, fitCamera, planeOf, sameCamera } from './view.js';

/** Somebody's colour, and the colour of a text on it. */
const paint = (el, colour) => { el.style.setProperty('--who', colour); el.style.setProperty('--ink', inkOn(colour)); };

/** 25 a second at most, and never more than half of the time waiting for SolidCraft's answer. One slow answer does not count: after a value that kept SolidCraft busy for seconds the pointer is where the mouse is at once. */
export const RATE_MS = 40;
const TURNING_MS = 400, BEHIND_MS = 200, MENUS_MS = 600, RING_MS = 6000, GONE_MS = 10_000, FAR = 0.6, HAND_MS = 3000, FINE_MM = 0.05;

/**
 * Where SolidCraft's menus and panels lie over the picture of the part, from the places of their buttons (`ui.handles`): its
 * viewport is the whole window, and it does not say what covers it. Boxes [left, top, right, bottom].
 */
export function menuBoxes(handles, { width, height }) {
  const of = (re, more = () => true) => (Array.isArray(handles) ? handles : []).filter((h) => re.test(h?.name) && Number.isFinite(h.x) && Number.isFinite(h.y) && more(h)), xs = (l) => l.map((h) => h.x), ys = (l) => l.map((h) => h.y), out = [];
  const around = (l, left, top, right, bottom) => { if (l.length) out.push([Math.min(...xs(l)) - left, Math.min(...ys(l)) - top, Math.max(...xs(l)) + right, Math.max(...ys(l)) + bottom]); };
  const top = of(/^(ribbon|tab|panel|toolbar|button):/, (h) => h.y < 220), low = of(/^(history|timeline):/, (h) => h.y > height - 160);
  if (top.length) out.push([0, 0, width, Math.max(...ys(top)) + 14]); if (low.length) out.push([0, Math.min(...ys(low)) - 22, width, height]);
  const tree = of(/^(browser|indent|fold|radio|row|eye):/, (h) => h.x < 420); if (tree.length) out.push([0, Math.min(...ys(tree)) - 16, Math.max(...xs(tree)) + 24, Math.max(...ys(tree)) + 14]);
  const at = (name) => of(new RegExp(`^${name}$`))[0], card = at('dialog:card'), close = at('dialog:close');
  if (card && close) out.push([2 * card.x - close.x - 18, close.y - 20, close.x + 18, Math.max(2 * card.y - close.y + 20, Math.max(...ys(of(/^dialog:/))) + 14)]); else around(of(/^dialog:/), 84, 20, 24, 24);
  around(of(/^nav:/), 20, 18, 20, 18); around(of(/^(axis_view|navigator):/), 16, 16, 16, 16); around(of(/^dropdown/), 110, 14, 110, 14); around(of(/^(prefs|params|menu|marking|context|review|shortcut:search|palette:search)/, (h) => h.y > 120), 60, 24, 60, 24); return out;
}
/** The picture without the bands at the top and the bottom and the tree at the left: there an arrow at the edge is seen, and a pointer does not lie on a menu. */
export function freeBox(boxes, { left, top, width, height }) {
  let [l, t, r, b] = [left, top, left + width, top + height]; for (const [x0, y0, x1, y1] of boxes) if (x0 <= left && x1 >= left + width) { if (y0 <= top) t = Math.max(t, y1); else b = Math.min(b, y0); } else if (x0 <= left && y1 - y0 > 0.3 * height && x1 < left + 0.4 * width) l = Math.max(l, x1);
  return r - l > 200 && b - t > 150 ? { left: l, top: t, width: r - l, height: b - t } : { left, top, width, height };
}
const within = ([l, t, r, b], x, y) => x >= l && x <= r && y >= t && y <= b;
/** From `ui.inspect`: a tool or dialog is open, or a preview in any state. Then `ui.pick` may leave a body out. */
const working = (ui) => Boolean(ui.dialog || ui.tool || ui.preview?.active || ui.preview?.busy || ui.preview?.error || ui.preview?.replaced?.length);
/** The bodies of which something is picked in the open dialog. */
const pickedIn = (ui) => (ui.dialog?.inputs ?? []).flatMap((i) => i?.items ?? []).map((x) => x?.body).filter((b) => typeof b === 'string');

/** What this person sees: camera, picture, and the View made of them. Asked again only when it may have changed. */
class Eye {
  constructor(app) { Object.assign(this, { app, camera: null, view: null, box: { left: 0, top: 0, width: 1, height: 1 }, key: '', stale: true, changed: 0, version: 0, busy: null }); }
  /** SolidCraft's `ui.inspect`, some eight times a second. Says whether the picture is another one. */
  seen(ui, now) {
    const [left, top, width, height] = Array.isArray(ui.viewport) ? ui.viewport : [0, 0, 1, 1], key = JSON.stringify([ui.camera, ui.viewport, ui.ui?.perspective ?? null]); if (key === this.key) return false;
    this.key = key; this.box = { left, top, width, height }; this.stale = true; this.changed = now; return true;
  }
  look() {
    return (this.busy ??= (async () => {
      try {
        for (let i = 0, base = this.camera; i < 2; i++) {
          base ??= await this.app.request('ui.camera', {}); const c = crossFor(base), [camera, at] = await Promise.all([this.app.request('ui.camera', {}), this.app.request('ui.worldToScreen', { points: c.points })]), view = View.from(c, at), far = camera.distance / base.distance;
          const same = JSON.stringify(camera) === JSON.stringify(this.camera); this.camera = camera; if (!view || far > 4 || far < 0.25) { base = camera; continue; }
          if (!same || !this.view || Math.abs(view.u - this.view.u) + Math.abs(view.v - this.view.v) > 1e-3) { this.version++; if (this.view) this.changed = performance.now(); }
          this.view = view; this.stale = false; break;
        }
      } finally { this.busy = null; } return this.view;
    })());
  }
}

export class Pointing {
  /**
   * @param app    window.solidcraft; `frame` its iframe, which fills `stage`
   * @param room   () => the PartRoom that is open, or null
   * @param els    { marks, aim, hint, follow, followText, shield, panel, mark, ring }: our layer above the frame, what is said over it, and
   *               templates of a pointer and a ring
   * @param say    (text) => void: a short word to this person
   * @param redraw () => void: the panel shows something of this
   */
  constructor({ app, frame, stage, els, room, say, redraw, now = () => performance.now() }) {
    Object.assign(this, { app, frame, stage, els, room, say, redraw, now, eye: new Eye(app), mouse: null, turnedAt: -1e9, shown: new Map(), rings: [], names: new Map(), menus: [], menusAt: -1e9, plane: null, tool: false, pressedAt: -1e9, shapes: null, reads: [], followed: null, put: null, putAt: 0, setting: 0, aiming: false, showing: false, running: false, was: 0, tested: 0, asked: 0, picking: 0, pickedBefore: 0 });
    this.sample = paced((m) => this.#sample(m), () => Math.max(RATE_MS, 2 * Math.min(this.picking, this.pickedBefore)));
    this.apply = paced(() => this.#apply(), RATE_MS); this.tellView = paced(() => this.#tellView(), RATE_MS);
    const win = frame.contentWindow, turned = () => { this.turnedAt = this.now(); this.kick(); };
    // The wheel, and the middle and right button, turn and move the view: whoever does that no longer follows.
    win.addEventListener('wheel', () => this.unfollow(), { capture: true, passive: true });
    win.addEventListener('pointermove', (e) => { if (e.buttons) turned(); if (e.buttons & 6) this.unfollow(); if (e.pointerType !== 'touch') this.move(e.clientX, e.clientY); }, { capture: true, passive: true });
    win.addEventListener('wheel', turned, { capture: true, passive: true }); for (const type of ['pointerdown', 'pointerup', 'keydown']) win.addEventListener(type, () => { this.pressedAt = this.now(); turned(); }, { capture: true, passive: true });
    win.document.documentElement.addEventListener('pointerleave', () => { if (!frame.inert) this.left(); }); els.panel.addEventListener('pointerenter', () => this.left()); document.documentElement.addEventListener('pointerleave', () => this.left()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.left(); });
    for (const e of [els.shield, els.aim]) { e.addEventListener('pointermove', (m) => { if (m.pointerType !== 'touch') this.move(m.clientX - stage.getBoundingClientRect().left, m.clientY - stage.getBoundingClientRect().top); }); e.addEventListener('pointerleave', () => this.left()); }
  }

  // ---- my mouse
  /** Anybody but me here, in a room that is connected? */
  get company() { const r = this.room(); return Boolean(r?.pointers?.line && !r.pointers.alone && r.session?.shown && r.here().size > 1); }
  move(x, y) { this.mouse = { x, y }; if (this.company) this.sample(this.mouse); }
  /** The view or the part has changed under a mouse at rest: it is on another spot now. */
  again(changed = false) { if (changed) this.shapes = null; if (this.mouse && this.company) this.sample(this.mouse); }
  left() { this.mouse = null; this.sample.drop(); this.room()?.pointers?.off(); }
  async #sample({ x, y }) {
    const r = this.room(), from = this.now(); if (!this.mouse || !this.company) return;
    await this.#lookForMenus(from);
    // On nothing, whatever the reason: said once, and the others let the pointer fade.
    if (!this.aiming && this.menus.some((b) => within(b, x, y))) return void r.pointers.off();
    const at = await this.spot(x, y); this.pickedBefore = this.picking; this.picking = this.now() - from; if (!this.mouse || r !== this.room() || document.hidden) return; if (at) r.pointers.point(at.p); else r.pointers.off();
  }
  async #lookForMenus(now) { if (now - this.menusAt <= MENUS_MS) return; this.menusAt = now; this.menus = menuBoxes(await this.app.request('ui.handles', {}), this.eye.box); }
  /** What is under a pixel: in a sketch its plane, which is the same place for everybody, else the part: { p, body }. Beside the part: null. */
  async spot(x, y) {
    const sketch = this.room()?.session?.sketch ?? null; this.asked++;
    if (sketch !== null) { const plane = await this.#planeOf(sketch), p = plane && (await this.#view())?.onPlane(x, y, plane.origin, plane.normal); if (p) return { p, body: null }; }
    const [hit] = await this.#under([[x, y]]); return hit ? { p: hit.point, body: typeof hit.body === 'string' ? hit.body : null } : null;
  }
  /** Nearer to me than that by less than this is the same place. */
  get near() { return Math.max(0.05, (this.eye.camera?.distance ?? 100) * 1e-3); }
  /**
   * What is under these pixels as this person sees it: for each { point, body }, null for nothing, undefined when it cannot be known.
   * `ui.pick` leaves out a body that the preview of an open tool stands in for, and then answers with what lies behind it. So while a tool
   * is open, it is asked in the same frame what the preview stands in for, and that body's surface is looked at here. The same for a body
   * of which something is picked in the dialog, whatever the preview is doing. Where such a body lies in front, it is the answer; where
   * its surface cannot be had, there is none, and never what is behind it.
   */
  async #under(pixels) {
    const px = devicePixelRatio || 1, pick = this.app.request('ui.pick', { pixels: pixels.map(([x, y]) => [x * px, y * px]), edges: false }), seen = (hits) => pixels.map((_, i) => (hits?.[i]?.point ? hits[i] : null));
    if (!this.tool && this.now() - this.pressedAt > HAND_MS) return seen((await pick).hits);      // no tool, and no click or key that could just have opened one
    const [{ hits }, ui, { revision }] = await Promise.all([pick, this.app.request('ui.inspect', {}), this.app.request('document.revision', {})]), found = seen(hits), away = new Set(ui.preview?.replaced ?? []), ours = new Set([...away, ...pickedIn(ui)]); if (!ours.size) return found;
    const shapes = this.#shapes(revision), [boxes, view] = await Promise.all([shapes.boxes, this.#view()]); if (!view || !boxes || [...away].some((b) => !boxes.has(b))) return found.map(() => undefined);
    return Promise.all(found.map(async (hit, i) => {
      const ray = view.ray(...pixels[i]); if (!ray?.from) return undefined; let best = hit, depth = hit ? view.depth(hit.point) : Infinity;
      for (const body of ours) {
        const b = boxes.get(body); if (!b || body === hit?.body || (b.hidden && !away.has(body))) continue;
        const first = enters(b, ray, view.parallel, this.near); if (first === null || view.depth(view.along(ray, first)) > depth - this.near) continue;
        const surface = await this.#surface(shapes, body, b); if (!surface) return undefined;
        const t = reach(surface, ray, view.parallel), point = t === null ? null : view.along(ray, t), d = point ? view.depth(point) : Infinity; if (d < depth - this.near) { best = { point, body }; depth = d; }
      }
      return best;
    }));
  }
  /** The bodies of the design as it is now, read when they are first needed and kept until it changes. A preview does not change it. */
  #shapes(revision) {
    if (this.shapes?.revision !== revision) { const s = (this.shapes = { revision, surfaces: new Map(), boxes: null }); s.boxes = this.app.request('document.inspect', { timeline: false, measure: true }).then((d) => new Map(d.bodies.filter((b) => b.bbox?.min && b.bbox.max).map((b) => [b.name, { min: b.bbox.min, max: b.bbox.max, hidden: b.visible === false }]))).catch(() => { if (this.shapes === s) this.shapes = null; return null; }); }
    return this.shapes;
  }
  #surface(shapes, body, box) { let s = shapes.surfaces.get(body); if (!s) shapes.surfaces.set(body, (s = this.#read(body, box).catch(() => null))); return s; }
  /** Its triangles, once. A body with very many of them a second time, coarser: about two pixels when all of it is in the picture. */
  async #read(body, box) {
    const from = this.now(), mesh = (tolerance) => this.app.execute('model.mesh', { body, tolerance }), s = surfaceOf(await mesh(FINE_MM).catch(() => mesh(Math.max(0.25, distance(box.min, box.max) / 500))), box);
    this.reads.push({ body, ms: Math.round(this.now() - from), triangles: s?.n ?? null }); if (this.reads.length > 40) this.reads.shift(); return s;
  }
  #view() { return this.eye.view && !this.eye.stale && this.now() - this.turnedAt > TURNING_MS ? this.eye.view : this.eye.look(); }
  async #planeOf(id) {
    if (this.plane?.id === id && this.now() - this.plane.at < 5000) return this.plane.plane;
    const { sketches } = await this.app.request('document.inspect', { timeline: false, bodies: false, sketch_counts: true }); this.plane = { id, at: this.now(), plane: planeOf(sketches?.find((s) => s.id === id)?.plane) }; return this.plane.plane;
  }

  // ---- what comes from the room, and from SolidCraft's own state
  /** From pointers.js: 'at', 'off', 'view', 'watched'; from the chat: 'look'. */
  pointed(what, from) {
    if (what === 'view') this.apply(1); else if (what === 'watched') { this.eye.stale = true; this.tellView(1); } else if (what === 'look') this.ring(from, true); this.kick();
  }
  /** SolidCraft's `ui.inspect`, some eight times a second. */
  seen(ui) {
    const r = this.room(), now = this.now(), busy = JSON.stringify([ui.dialog?.command ?? null, ui.windows ?? null, r?.session?.sketch ?? null]);
    this.tool = working(ui);
    if (busy !== this.busy) { this.busy = busy; this.menusAt = -1e9; for (const p of this.shown.values()) p.tested = 0; this.kick(); this.again(); }      // a dialog has come under a mouse at rest, or the sketch it was on is closed
    const { width, height } = this.eye.box;
    if (this.eye.seen(ui, now)) { if (this.followed && (width !== this.eye.box.width || height !== this.eye.box.height)) this.apply(1); this.again(); if (this.needed) { this.kick(); if (r?.pointers?.watchers.size) this.tellView(1); } }
    if (this.followed) this.#follow(ui, now);
  }
  get needed() { const p = this.room()?.pointers; return Boolean(p && (p.at.size || this.shown.size || p.watchers.size || this.rings.length || this.followed)); }
  /** The panel has drawn: who is called what now. person -> { name, mark } */
  called(names) { this.names = names; this.kick(); }

  // ---- drawing
  kick() { if (this.running || (!this.needed && !this.shown.size)) return; this.running = true; requestAnimationFrame((t) => this.#frame(t)); }
  #frame() {
    this.running = false; const now = this.now(), dt = Math.min(200, now - this.was), r = this.room(); this.was = now;
    if (!r || !this.needed) { for (const s of this.shown.values()) s.el.remove(); this.shown.clear(); for (const g of this.rings.splice(0)) g.el.remove(); return; }
    const moving = now - this.turnedAt < TURNING_MS || now - this.eye.changed < 250; if (moving || this.eye.stale || !this.eye.view) { if (!this.eye.busy) this.eye.look().then(() => { if (this.room()?.pointers?.watchers.size) this.tellView(1); this.kick(); }, () => {}); }
    this.#lookForMenus(now).catch(() => {}); const { view } = this.eye, box = freeBox(this.menus, this.eye.box); if (!view) return; let more = moving;
    // One pointer for each person: that of the window in which the mouse was last.
    const newest = new Map(); for (const [peer, a] of r.pointers.at) { const x = [...r.others().values()].find((s) => s.peer === peer); if (!x || x.user.id === r.me.id) continue; const p = newest.get(x.user.id); if (!p || a.at > p.a.at) newest.set(x.user.id, { a, x }); }
    // Whose mouse is on nothing any more: the pointer stays on its last spot with what it said last, and fades from the strength it had.
    for (const [id, s] of this.shown) if (!newest.has(id)) {
      s.goneAt ??= now; const left = strength(now - s.goneAt); if (!left) { s.el.remove(); this.shown.delete(id); continue; }
      s.at = glide(s.at, s.target.p, dt, (this.eye.camera?.distance ?? 100) * FAR); s.el.style.filter = `opacity(${left.toFixed(3)})`; this.#put(s.el, view.place(s.at, box)); s.inside = !s.el.classList.contains('edge'); more = true;
    }
    for (const [id, { a, x }] of newest) {
      const s = this.shown.get(id) ?? this.#mark(id), next = glide(s.at, a.p, dt, (this.eye.camera?.distance ?? 100) * FAR); if (s.at && distance(next, a.p) > 0) more = true;
      if (s.target !== a) { s.target = a; s.tested = 0; } s.at = next; if (s.goneAt !== null) { s.goneAt = null; s.el.style.filter = ''; } const c = ours(x.user.colour); if (s.colour !== c) { s.colour = c; paint(s.el, c); }
      const n = this.names.get(id), name = n ? `${n.name}${n.mark ? ` (${n.mark})` : ''}` : r.called(id) ?? '', tool = toolText(x, (k) => r.merger.result().names[k] ?? 'a sketch');
      if (s.name !== name) s.el.children[2].firstChild.textContent = s.name = name; if (s.tool !== tool) { s.tool = tool; s.el.children[2].lastChild.textContent = tool ? ` · ${tool}` : ''; }
      this.#put(s.el, view.place(s.at, box)); s.inside = !s.el.classList.contains('edge');
    }
    for (const g of [...this.rings]) { if (now > g.until) { g.el.remove(); this.rings.splice(this.rings.indexOf(g), 1); continue; } this.#put(g.el, view.place(g.p, box)); more = true; }
    if (now - this.tested > BEHIND_MS) this.#behind(view, now); else if ([...this.shown.values()].some((s) => s.tested !== this.eye.version + 1)) more = true;
    if (more) this.kick();
  }
  #el(html) { const e = this.els[html].content.firstElementChild.cloneNode(true); e.hidden = true; this.els.marks.append(e); return e; }      // until it has a place
  #mark(id) { const s = { el: this.#el('mark'), at: null, target: null, tested: 0, goneAt: null }; this.shown.set(id, s); return s; }
  #put(el, at) { el.hidden = false; el.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`; el.classList.toggle('edge', !at.inside); if (!at.inside) el.children[1].style.transform = `rotate(${at.angle.toFixed(3)}rad)`; el.classList.toggle('left', at.x > this.eye.box.left + this.eye.box.width - 190); }
  /** Something of the part between the pointer and me? One question for all pointers, five times a second at most, and only after something moved. */
  async #behind(view, now) {
    const version = this.eye.version + 1, l = [...this.shown.values()].filter((s) => s.tested !== version); if (!l.length) return; this.tested = now; const ask = [];
    for (const s of l) { s.tested = version; const p = view.see(s.target.p); if (!p.front || !s.inside) s.el.classList.remove('behind'); else ask.push([s, s.target, p]); } if (!ask.length) return;
    const hits = await this.#under(ask.map(([, , p]) => [p.x, p.y])).catch(() => []);
    ask.forEach(([s, target], i) => { if (s.target === target && hits[i] !== undefined) s.el.classList.toggle('behind', Boolean(hits[i]) && view.depth(target.p) - view.depth(hits[i].point) > this.near); });      // not known: as it was
  }

  // ---- see what somebody sees
  /** The window of this person to follow: one that is in front, and of those the one the mouse was in last. */
  #windowOf(id) { const r = this.room(), at = (x) => r.pointers.used.get(x.peer) ?? 0; return (r.here().get(id)?.windows ?? []).filter((x) => x.points && x.window !== r.me.window).sort((a, b) => Number(a.hidden) - Number(b.hidden) || at(b) - at(a))[0] ?? null; }
  canSee(id) { return Boolean(this.#windowOf(id)); }
  follow(id) {
    const r = this.room(), again = this.followed?.id === id; this.unfollow(); if (!r || again) return; const x = this.#windowOf(id), name = r.called(id); if (!x) return;
    if (x.follows === r.me.window) return this.say(`${name} already sees what you see.`);
    this.followed = { id, name, window: x.window, peer: x.peer, since: this.now(), lost: null }; this.put = null; r.follows = x.window; r.tell(); r.pointers.watch(x.peer); this.els.marks.classList.add('following'); paint(this.els.marks, ours(x.user.colour)); this.els.follow.hidden = false; this.#told(); this.kick(); this.redraw();
  }
  /** What I see is my own view from now on. Whoever follows me has to hear that, also when it did not move: when two follow each other and one stops, they would else keep each other's old view. */
  unfollow(why = '') {
    if (!this.followed) return; const r = this.room(); this.followed = null; this.put = null; this.apply.drop(); if (r) { r.follows = null; r.tell(); r.pointers?.watch(null); this.tellView(1); } this.els.marks.classList.remove('following'); this.els.follow.hidden = true; if (why) this.say(why); this.redraw();
  }
  #told() { const f = this.followed, t = f.lost !== null ? `${f.name} is not here just now` : this.room().pointers.seen ? `You see what ${f.name} sees` : `Waiting for ${f.name}’s view…`; if (this.els.followText.textContent !== t) this.els.followText.textContent = t; }
  /** Eight times a second while I follow: is it still so? */
  #follow(ui, now) {
    const f = this.followed, r = this.room(); if (!r) return this.unfollow(); const all = [...r.others().values()]; let x = all.find((s) => s.window === f.window && s.user.id === f.id); if (!x && (x = this.#windowOf(f.id))) { f.window = x.window; r.follows = x.window; r.tell(); }
    f.name = r.called(f.id) ?? f.name; if (!x) { f.lost ??= now; if (now - f.lost > GONE_MS) return this.unfollow(`${f.name} has left. The view stays where it was.`); return this.#told(); }
    f.lost = null; if (x.peer !== f.peer) { f.peer = x.peer; r.pointers.watch(x.peer); }
    // Two who follow each other: one of them stops, the same one on both pages.
    if (x.follows === r.me.window && r.me.window < x.window) return this.unfollow(`${f.name} sees what you see.`);
    // Another view than the one I was given: my own hand, on the view cube or with a key. Or a change was opened, and the view has to be put back.
    if (this.put && !this.setting && now - this.putAt > 250 && !sameCamera(ui.camera, this.put)) { if (now - this.turnedAt < 1500 && !this.frame.inert) return this.unfollow(); this.apply(1); }
    this.#told();
  }
  async #apply() {
    const f = this.followed, r = this.room(), s = r?.pointers.seen; if (!f || !s || s.origin === r.me.window) return; const { width, height } = this.eye.box;
    await this.look(fitCamera(s.c, s.a, width / height), () => this.followed === f);
  }
  /** Turns SolidCraft's view, and remembers what came of it: any other view is then somebody's own hand. */
  async look(camera, still = () => true) {
    this.setting++; try { let c; try { c = await this.app.request('ui.camera', camera); } catch { const { frame, ...bare } = camera; c = await this.app.request('ui.camera', bare); } if (still()) { this.put = cleanCamera(c); this.putAt = this.now(); } this.eye.stale = true; this.eye.changed = this.now(); this.kick(); } finally { this.setting--; }
  }
  async #tellView() {
    const r = this.room(); if (!r?.pointers?.watchers.size) return; if (this.eye.stale || !this.eye.view) await this.eye.look(); const { camera, box } = this.eye, seen = r.pointers.seen;
    r.pointers.show(camera, box.width / box.height, this.followed && seen && this.put && sameCamera(camera, this.put) ? seen.origin : r.me.window);
  }
  /** My own hand has moved the view in another way than through SolidCraft. */
  myself() { this.turnedAt = this.now(); this.unfollow(); this.kick(); }

  // ---- look here
  aim(on = !this.aiming) {
    if (on && !this.room()?.session?.shown) return; const { aim, hint } = this.els; this.aiming = on; aim.hidden = hint.hidden = !on; hint.textContent = hint.dataset.ask; hint.classList.remove('miss'); if (!on) this.left(); this.redraw();
  }
  /** The click on the spot: it lands on our layer, so SolidCraft knows nothing of it. Beside the part there is nothing to show: a word, and it waits for another click. */
  async show(x, y) {
    const r = this.room(); if (!r || !this.aiming || this.showing) return null; this.showing = true; let at; try { at = await this.spot(x, y); } catch { return null; } finally { this.showing = false; }
    if (!this.aiming || r !== this.room()) return null; if (!at) { this.els.hint.textContent = this.els.hint.dataset.miss; this.els.hint.classList.add('miss'); return null; }
    this.aim(false); if (this.eye.stale || !this.eye.camera || this.now() - this.eye.changed < 500) await this.eye.look(); if (r !== this.room()) return null;
    const m = r.chat.send(`Look here${at.body ? `: ${at.body}` : ''}`, { p: at.p, c: this.eye.camera, a: this.eye.box.width / this.eye.box.height }); if (m) this.ring(m); this.redraw(); return m;
  }
  /** A ring at the place for some seconds, or an arrow at the edge that shows the way. */
  ring(m) {
    const r = this.room(); if (!m?.look || !r) return; for (const g of this.rings.filter((g) => g.id === m.id)) { g.el.remove(); this.rings.splice(this.rings.indexOf(g), 1); } const id = r.person(m.user), el = this.#el('ring'); paint(el, ours(r.colours.get(id) ?? m.colour)); el.children[2].textContent = id === r.me.id ? 'Look here' : `${r.called(id) ?? m.name}: look here`;
    this.rings.push({ id: m.id, p: m.look.p, el, until: this.now() + RING_MS }); this.eye.stale = true; this.kick();
  }
  /** From the chat back to the place, seen as it was seen then. */
  async go(m) { if (!m?.look) return; this.unfollow(); const { width, height } = this.eye.box; await this.look(fitCamera(m.look.c, m.look.a, width / height)); this.put = null; this.ring(m); }

  /** Another room, or none. */
  clear() { this.unfollow(); if (this.aiming) this.aim(false); for (const s of this.shown.values()) s.el.remove(); this.shown.clear(); for (const g of this.rings.splice(0)) g.el.remove(); this.plane = null; this.shapes = null; }
}
