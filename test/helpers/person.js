// One person for the tests: a stand-in for SolidCraft, a session, and a place in a room of y-jsflow's test hub.
import * as Y from 'yjs';
import { JsflowProvider } from 'y-jsflow';
import { EMPTY, FakeApp } from './fake-app.js';
import { Session, emptyDesign } from '../../src/cad/session.js';
import { YjsMerger } from '../../src/cad/yjs-log.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits for something that has to come, however busy the computer is; whoever asks checks it afterwards. */
export const soon = async (is, ms = 4000) => { for (const t = Date.now(); !is() && Date.now() - t < ms;) await sleep(5); };
export async function person(name, hub, { doc = new Y.Doc(), session = name + Math.random().toString(36).slice(2, 7), app = new FakeApp(), ...opts } = {}) {
  const p = { name, app, doc, events: [] };
  p.merger = new YjsMerger({ doc, base: emptyDesign(EMPTY), session, user: name });
  p.s = new Session({ app, merger: p.merger, everyMs: 4, restMs: 0, block: (on) => app.lock(on), emit: (type, d) => { p.events.push({ type, ...d }); if (type === 'shown') p.told?.(); }, ...opts });
  p.join = () => { p.room = hub.join(); p.provider = new JsflowProvider(p.room, doc, { resyncMs: 120, syncTimeoutMs: 100, leaveHoldMs: 100 }); };
  p.drop = () => { p.provider._stop(); p.provider.awareness.destroy(); p.room.drop(); };
  await p.s.start(); p.running = p.s.run(); p.join();
  p.stop = async () => { p.s.stopped = true; await p.running; p.provider.destroy(); p.room.leave(); };
  return p;
}
export const box = (p, more = {}) => p.app.edit((d, id) => d.features.push({ id: id(), name: 'Box1', type: 'box', corner: [0, 0, 0], length: '60', width: '40', ...more }));
export const hole = (p, x, on = p.app.d.features[0]?.id) => p.app.edit((d, id) => { const n = id(); d.features.push({ id: n, name: 'Hole' + x, type: 'hole', position: [x, 1, 1], size: '5', face_names: [`F${on}:top`] }); });
export const calm = async (ps, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (new Set(ps.map((p) => p.s.shown)).size === 1 && ps.every((p) => p.s.shown === p.merger.result().set && p.s.revision === p.app.revision)) return true; return false; };
export const names = (p) => p.app.d.features.map((f) => f.name).sort().join();
export const messages = (p) => (p.s.messages ?? []).map((m) => m.rule);
