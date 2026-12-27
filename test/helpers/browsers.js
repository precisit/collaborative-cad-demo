// Browsers for the tests: each has a disk (what y-indexeddb would keep), a shelf (localStorage) and pages with a stand-in
// for SolidCraft; rooms are y-jsflow's own test hub. SYNTHETIC.
import * as Y from 'yjs';
import { Hub } from './hub.js';
import { EMPTY, FakeApp } from './fake-app.js';
import { emptyDesign } from '../../src/cad/session.js';
import { PartRoom } from '../../src/room.js';
import { WAYS } from '../../src/rules.js';
import { hashText } from '../../src/cad/hash.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const START = { ...EMPTY, name: 'start', features: [{ id: 1, name: 'Box1', type: 'box', corner: [0, 0, 0], length: '60', width: '40' }], next_id: 2 };

export class World {
  constructor(way = 'official', hub = {}) { Object.assign(this, { way: WAYS[way], hubs: new Map(), pages: [], made: [], hub }); }
  room(name) { if (!this.hubs.has(name)) this.hubs.set(name, new Hub(this.hub)); return this.hubs.get(name); }
  browser(name) { return new Browser(this, name); }
  async end() { for (const p of this.pages) if (!p.gone) await p.close(); }
}
class Browser {
  constructor(world, name) { Object.assign(this, { world, name, disk: new Map(), more: new Map(), parts: {} }); }
  clear() { this.disk.clear(); this.more.clear(); this.parts = {}; this.id = null; this.typed = null; }
  async visit(room, { design = null, online = true } = {}) {
    this.id ??= this.name.toLowerCase() + Math.random().toString(36).slice(2, 6);
    const { world, disk, parts } = this, me = { id: hashText(this.id + room), window: this.id + '-' + Math.random().toString(36).slice(2, 8), name: this.typed?.[0] ?? this.name, typed: this.typed?.[1] ?? 0 }, app = new FakeApp(), events = [];
    const keep = (name, doc) => {
      if (disk.has(name)) Y.applyUpdate(doc, disk.get(name), 'disk');
      const save = () => disk.set(name, Y.encodeStateAsUpdate(doc)); doc.on('update', save); const more = this.more; return { whenSynced: Promise.resolve(), get: async (k) => more.get(name + k), set: async (k, v) => { more.set(name + k, v); }, destroy: () => doc.off('update', save) };
    };
    const page = { app, events, browser: this };
    const r = page.r = new PartRoom({ room, me, app, base: emptyDesign(EMPTY), way: world.way, keep, join: async (n) => world.room(n).join(),
      shelf: { get: (n) => parts[n] ?? null, put: (n, f) => { parts[n] = { ...parts[n], ...f, edited: Date.now() }; } },
      emit: (type, d) => { events.push({ type, ...d }); if (type === 'edit') world.made.push(d.id); }, session: { everyMs: 4, restMs: 0, block: (on) => app.lock(on) }, provider: { resyncMs: 120, syncTimeoutMs: 100, leaveHoldMs: 100 } });
    await r.open({ design, title: 'Box' }); if (online) await r.connect();
    page.close = async () => { page.gone = true; await r.close(); };
    /** As when the browser dies: no goodbye. What is on the disk stays there. The others notice it by the silence, so what was sent before has arrived by then. */
    page.crash = async () => { page.gone = true; r.session.stopped = true; r.chat.detach(); r.provider?._stop(); await sleep(30); r.line?.drop(); r.awareness.destroy(); await r.running; await r.kept?.destroy(); r.closed = true; };
    page.hole = (x) => app.edit((d, id) => { const n = id(); d.features.push({ id: n, name: 'Hole' + x, type: 'hole', position: [x, 1, 1], size: '5', face_names: [`F${d.features[0]?.id ?? 1}:top`] }); });
    page.shows = () => app.d.features.map((f) => f.name);
    world.pages.push(page); return page;
  }
}
/** Until these pages show the same and nothing is on its way. */
export async function calm(pages, ms = 4000) {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (new Set(pages.map((p) => p.r.session.shown)).size === 1 && pages.every((p) => p.r.session.shown === p.r.merger.result().set && p.r.session.revision === p.app.revision)) { await sleep(20); return true; }
  return false;
}
export async function until(what, f, ms = 4000) { for (const t = Date.now(); !f(); await sleep(10)) if (Date.now() - t > ms) throw new Error('waited in vain: ' + what); }
