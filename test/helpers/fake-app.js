// A stand-in for SolidCraft's window.solidcraft, as far as a session uses it, with the habits that matter: the counter is
// raised above every number on opening, opening closes dialogs, forgets undo and moves the camera, and a feature
// whose support is gone gets an error. Written from what was seen of the real program.
import { highestNumber } from '../../src/cad/design.js';

export const EMPTY = { format: 'solidcraft/98', name: 't', units: 'mm', params: [], features: [], next_id: 1, next_component_color_index: 0 };
export class FakeApp {
  constructor({ slow = 0 } = {}) { this.d = structuredClone(EMPTY); this.revision = 1000 + Math.floor(Math.random() * 1e6); this.dialog = null; this.sketch = null; this.slow = slow; this.camera = { yaw: 1, pitch: 1, distance: 100, target: [0, 0, 0] }; this.opened = 0; this.locked = false; this.later = []; this.drawn = []; this.asked = []; }
  /** What a person does: change the design in one finished step. While the page keeps their hands off, it waits. */
  edit(f) { if (this.locked) return void this.later.push(f); f(this.d, () => this.d.next_id++); this.revision++; }
  lock(on) { this.locked = on; if (!on) for (const f of this.later.splice(0)) this.edit(f); }
  seen() {
    const ids = new Set(this.d.features.map((f) => f.id)), timeline = [], faces = [];
    let volume = 0;
    for (const f of this.d.features) {
      const lost = (JSON.stringify(f).match(/F(\d+):/g) ?? []).map((x) => Number(x.slice(1, -1))).find((id) => !ids.has(id));
      const error = lost ? `${f.name}: the reference \`F${lost}:top\` no longer exists as it was picked; reselect it` : null;
      timeline.push({ id: f.id, name: f.name, error, warning: null });
      if (error) continue;
      const size = Number(this.d.params.find((p) => p.name === f.size)?.expr ?? f.size ?? 1);
      volume += f.type === 'box' ? Number(f.length) * Number(f.width) : -size / 10; faces.push({ name: `F${f.id}:side`, area: size, centroid: [0, 0, 0], surface_type: 'plane' });
    }
    return { timeline, faces, bodies: this.d.features.length ? [{ name: 'Case', volume_mm3: volume, area_mm2: 1, bbox: null, faces: faces.length, kernel: { shells: 1 }, closed: true }] : [] };
  }
  async request(method, p = {}) {
    this.asked.push(method);
    // What is asked for in one go is done in one go: SolidCraft reads all that waits before each picture.
    this.tick ??= new Promise((r) => setTimeout(() => { this.tick = null; r(); }, 1)); await this.tick;
    switch (method) {
      case 'document.revision': return { document_id: 'x', revision: this.revision };
      case 'document.export': return { text: JSON.stringify(this.d), revision: this.revision };
      case 'document.inspect': { const s = this.seen(); return { active_sketch: this.sketch, bodies: s.bodies, timeline: s.timeline }; }
      case 'ui.inspect': return { dialog: this.dialog, tool: null, camera: { ...this.camera } };
      case 'ui.camera': Object.assign(this.camera, p); return {};
      case 'document.import': {
        if (this.slow) await new Promise((r) => setTimeout(r, this.slow));
        this.imports = (this.imports ?? 0) + 1; if (this.upset?.()) throw new Error('a file is being opened or saved, or designs are being closed: try again');
        const d = JSON.parse(p.text), ids = d.features.map((f) => f.id);
        if (new Set(ids).size !== ids.length) throw new Error('damaged design: duplicate feature');
        // The features of a timeline folder stand together (crates/doc/src/format.rs).
        for (const g of d.timeline_groups ?? []) { const at = d.features.map((f, i) => (g.features.includes(f.id) ? i : -1)).filter((i) => i >= 0); if (at.length && at.at(-1) - at[0] + 1 !== at.length) throw new Error(`damaged design: timeline folder ${g.id} is not contiguous`); }
        const odd = d.features.find((f) => f.odd !== undefined); if (odd) throw new Error(`design file: ${odd.odd}`);
        this.d = { ...d, name: p.name, next_id: Math.max(d.next_id ?? 1, highestNumber(d) + 1) }; this.dialog = null; this.sketch = null; this.camera = { yaw: 9, pitch: 9, distance: 9, target: [9, 9, 9] };
        // It does everything that has been asked of it, in order, and then it draws.
        setImmediate(() => this.drawn.push({ ...this.camera })); this.revision += 3; this.opened++; return { revision: this.revision };
      }
      default: throw new Error('unknown method ' + method);
    }
  }
  async execute(command, p = {}) {
    switch (command) {
      case 'model.faces': return { faces: this.seen().faces };
      case 'file.new': this.d = structuredClone(EMPTY); this.revision++; return {};
      case 'selection.get': return { items: this.selected ?? [] };
      case 'solid.box': this.edit((d, id) => d.features.push({ id: id(), name: 'Box1', type: 'box', corner: [0, 0, 0], length: String(p.length), width: String(p.width) })); return {};
      case 'solid.hole': this.edit((d, id) => { const n = id(); d.features.push({ id: n, name: 'Hole' + d.features.length, type: 'hole', position: p.position, size: String(p.diameter), face_names: [`F${d.features[0].id}:top`] }); }); return {};
      case 'timeline.edit': { const f = this.d.features.find((x) => x.id === p.feature); if (!f) throw new Error('no feature ' + p.feature); this.edit(() => Object.assign(f, p.set)); return {}; }
      case 'parameters.change': this.edit((d) => { const q = d.params.find((x) => x.name === p.name); if (q) q.expr = p.expression; else d.params.push({ name: p.name, expr: p.expression }); }); return {};
      default: throw new Error('unknown command ' + command);
    }
  }
}
