// Who is here and what they are doing: carried by Yjs awareness, shown as information, never a lock.
const DIALOG = (title) => title.toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** A plain length or angle as a person would say it. A formula is not said: only its maker knows what it means. */
function amount(v, unit) { const m = /^\s*(-?\d{1,7}(?:[.,]\d{1,4})?)\s*(mm|cm|m|in|ft|deg|°)?\s*$/.exec(typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4) : typeof v === 'string' ? v : ''); if (!m) return null; const u = m[2] ?? unit; return u === '°' || u === 'deg' ? `${m[1]}°` : `${m[1]} ${u}`.trim(); }
const mm = (v) => amount(v, 'mm'), times = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 1e4 ? String(Number(v)) : null), sized = (p) => (p.diameter !== undefined ? mm(p.diameter) && `${mm(p.diameter)} wide` : mm(p.radius) && `radius ${mm(p.radius)}`);
/** The values that matter most, for the tools whose values we know how to say. Every other tool is only named. */
const VALUES = {
  'solid.fillet': (p) => [mm(p.radius)], 'solid.chamfer': (p) => [mm(p.distance)], 'solid.shell': (p) => [mm(p.thickness)], 'solid.offset_face': (p) => [mm(p.distance)], 'solid.press_pull': (p) => [mm(p.distance)],
  'solid.extrude': (p) => [p.through_all ? 'through all' : p.to_next ? 'to the next' : mm(p.distance)], 'solid.revolve': (p) => [amount(p.angle, '°')], 'solid.draft': (p) => [amount(p.angle, '°')],
  'solid.hole': (p) => [mm(p.diameter), mm(p.depth) && `${mm(p.depth)} deep`], 'solid.box': (p) => { const v = [p.length, p.width, p.height].map(mm); return v.every((x) => x?.endsWith(' mm')) ? [`${v.map((x) => x.slice(0, -3)).join(' × ')} mm`] : []; },
  'solid.cylinder': (p) => [sized(p), mm(p.height) && `${mm(p.height)} high`], 'solid.cone': (p) => [sized(p), mm(p.height) && `${mm(p.height)} high`], 'solid.sphere': (p) => [sized(p)],
  'solid.pattern.rectangular': (p) => [times(p.count1) && (times(p.count2) ? `${times(p.count1)} × ${times(p.count2)}` : `${times(p.count1)} times`)], 'solid.pattern.circular': (p) => [times(p.count) && `${times(p.count)} times`], 'construct.plane.offset': (p) => [mm(p.offset)],
};
const THINGS = { edge: 'edges', face: 'faces', body: 'bodies', profile: 'profiles', vertex: 'vertices', feature: 'features', sketch: 'sketches' };
/** The longest text about somebody that is ever shown. */
export const MAX_SAY = 60;
/** What SolidCraft's open dialog is about: "Fillet 3 mm, 2 edges". `dialog`: as `ui.inspect` tells it; its values are there once OK could be pressed. */
export function toolWords(dialog) {
  const name = DIALOG(String(dialog?.title ?? dialog?.command ?? '')).slice(0, 30); if (!name) return '';
  const run = dialog.commands?.[0], inner = run?.params?.params && run.params.command ? run.params : run; let values = []; try { values = (VALUES[inner?.command] ?? (() => []))(inner.params ?? {}).filter(Boolean); } catch { /* values of another kind than we know */ }
  const n = {}; for (const i of dialog.inputs ?? []) for (const x of i.items ?? []) if (THINGS[x?.type]) n[x.type] = (n[x.type] ?? 0) + 1;
  const counts = Object.entries(n).slice(0, 2).map(([t, k]) => `${k} ${k === 1 ? t : THINGS[t]}`); return `${[name, ...values.slice(0, 1)].join(' ')}${[...values.slice(1), ...counts].map((x) => `, ${x}`).join('')}`.slice(0, MAX_SAY);
}

/** A tool without a dialog, such as Measure, by its command: only named. */
export const toolName = (id) => (typeof id === 'string' && !/^(view|ui|select)/.test(id) ? DIALOG(id.split('.').at(-1).replace(/_/g, ' ')).slice(0, 30) : '');

/** Text from another page: one line, without control characters and signs that turn the writing around, and not long. Shown as text only. */
export const oneLine = (s, max = MAX_SAY) => (typeof s === 'string' ? s.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');
/** The tool somebody has open, in plain words, or nothing. At the pointer and in the list alike. `sketchName(id)` names a sketch of the shared design. */
export function toolText(state, sketchName = () => 'a sketch') {
  const d = state?.doing; if (!d) return '';
  if (d.sketch !== undefined) return oneLine(`working in ${(Number.isFinite(d.sketch) && oneLine(sketchName(d.sketch))) || 'a sketch'}`);
  return oneLine(d.say) || (typeof d.dialog === 'string' && d.dialog ? oneLine(DIALOG(d.dialog)) : '');
}
/** For the list: also what they have selected, when no tool is open. */
export function doingText(state, sketchName) {
  const tool = toolText(state, sketchName), s = Array.isArray(state?.selected) ? state.selected.map((x) => oneLine(x, 40)).filter(Boolean) : []; if (tool || !s.length) return tool;
  return `has ${s.slice(0, 2).join(' and ')}${s.length > 2 ? ` and ${s.length - 2} more` : ''} selected`;
}

/** Others who have the sketch open that I have open. */
export const inMySketch = (states, me, sketch) => (sketch === null || sketch === undefined ? [] : [...states].filter(([id, s]) => id !== me && s?.doing?.sketch === sketch).map(([, s]) => s.user?.name ?? 'Someone'));

/** Selected things, named as a person would. */
export function selectedNames(items, designNames) {
  const out = [];
  for (const i of items ?? []) {
    const n = i.type === 'feature' ? designNames(i.id) ?? i.name : i.type === 'body' ? i.body ?? i.name : ['face', 'edge', 'vertex'].includes(i.type) ? `${i.type === 'edge' ? 'an' : 'a'} ${i.type}${i.body ? ' of ' + i.body : ''}` : i.sketch !== undefined ? 'part of a sketch' : null;
    if (n && !out.includes(n)) out.push(String(n).slice(0, 40));
  }
  return out;
}

/** Put names in for `{user}`. */
export const withNames = (text, nameOf) => text.replace(/\{([^{}]+)\}/g, (_, id) => nameOf(id));
