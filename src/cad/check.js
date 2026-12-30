// What needs a person's attention in a merged design. Worked out from the merger's result and the built part;
// every peer gets the same answer from the same edits, and nothing is written into the design.
//
//   stop   something is wrong, or two wishes cannot both hold. Shown to everybody until it is dealt with.
//   look   one person placed something by coordinates on what another was changing. Shown to that person only.
// `for`: only that person sees it; `except`: everybody but that person.

import { canonical, hashText } from './hash.js';
import { uses } from './design.js';
import { isPlace, saw } from './merger.js';

/** What a page can say about the design it has built. `app` is SolidCraft's window.solidcraft. */
export async function observe(app) {
  const seen = await app.request('document.inspect', { measure: true });
  const bodies = {}, faces = [];
  for (const b of seen.bodies) {
    bodies[b.name] = { volume: b.volume_mm3, area: b.area_mm2, box: b.bbox, faces: b.faces, shells: b.kernel?.shells, closed: b.closed };
    if (b.faces) for (const f of (await app.execute('model.faces', { body: b.name })).faces) faces.push({ body: b.name, name: f.name, area: f.area, at: f.centroid, type: f.surface_type });
  }
  const features = Object.fromEntries(seen.timeline.map((t) => [t.id, { name: t.name, error: t.error, warning: t.warning }]));
  return { features, bodies, faces };
}
export const NOTHING = { features: {}, bodies: {}, faces: [] };

/** One short text for the part that was built, to the last bit: every body's volume, area and box, every face's area and place. */
export function partHash(o) {
  const faces = [...o.faces].map((f) => canonical(f)).sort(), bad = Object.entries(o.features).filter(([, f]) => f.error).map(([id]) => id).sort();
  return hashText(canonical({ bodies: o.bodies, faces, bad }));
}

const bad = (f) => (f?.error ? 'error' : f?.warning ? 'warning' : null);
/** feature -> [how many faces on the part it made, their area]. */
function made(o) {
  const n = {};
  for (const f of o.faces) { const id = /^F(\d+):/.exec(f.name)?.[1]; if (id) { n[id] ??= [0, 0]; n[id][0]++; n[id][1] += f.area ?? 0; } }
  return n;
}

/**
 * What an edit did in front of its maker, small enough to send along: what it broke, what lost its last face,
 * how many faces its own features made and how large, and which bodies came, changed in number of pieces, or went.
 */
export function sight(now, before, change = null) {
  const a = made(before), b = made(now), out = { broke: [], lost: [], made: {}, bodies: {}, gone: [] };
  for (const [id, f] of Object.entries(now.features)) if (bad(f) && bad(before.features[id]) !== bad(f)) out.broke.push(Number(id));
  for (const id of Object.keys(a)) if (!b[id] && now.features[id]) out.lost.push(Number(id));
  for (const f of change?.features ?? []) if (f.do === 'add' || (f.do === 'set' && !f.derived)) out.made[f.id] = b[f.id] ?? [0, 0];
  for (const [n, x] of Object.entries(now.bodies)) if ((x.shells ?? 0) !== (Object.hasOwn(before.bodies, n) ? before.bodies[n].shells ?? -1 : -1)) out.bodies[n] = x.shells ?? 0;
  for (const n of Object.keys(before.bodies)) if (!Object.hasOwn(now.bodies, n)) out.gone.push(n);
  return out;
}

const about = (features) => { const n = [...new Set(features)].map(brief), some = n.slice(0, 2).join(n.length > 2 ? ', ' : ' and '); return n.length ? ` (${some}${n.length > 2 ? ' and more' : ''})` : ''; };
/** For whoever made them: `edits` were left out, as `attention` told, and are in the part since something else has changed. */
export const backText = (edits) => { const one = edits.length === 1; return `${one ? 'A change' : `${edits.length} changes`} of yours${about(edits.flatMap((x) => x.features))} ${one ? 'is' : 'are'} in the part after all: the CAD program can open it now. If you have made ${one ? 'it again since, take one of the two away' : 'them again since, take the extra ones away'}.`; };

/**
 * @param result  a merger's result
 * @param built   what the merged design looks like, or { refused: why } when SolidCraft would not open it
 * @param base    the `sight` of the design everybody started from
 */
export function attention({ result, built, base = null }) {
  const { design, notes, edits, settled } = result, out = [], sights = [base, ...edits.map((e) => e.seen)].filter(Boolean);
  const name = (id) => brief(design.features.find((f) => f.id === Number(id))?.name ?? result.names[id] ?? 'a feature');
  const say = (level, rule, key, text, more = {}) => { if (!settled.has(key) && !out.some((x) => x.key === key)) out.push({ level, rule, key, text: text.length > 500 ? `${text.slice(0, 499)}…` : text, ...more }); };
  const lastEdit = (id) => edits.filter((e) => e.change.features.some((f) => f.id === Number(id) && !f.derived && f.do !== 'order')).at(-1), last = (id) => lastEdit(id)?.id ?? 'base';

  // An edit with which SolidCraft does not open the part (session.js): one line for everybody, and another for whoever made it.
  for (const { id, user, undo, features } of result.left ?? []) {
    if (undo) { say('stop', 'left-out', `left-out|${id}|mine`, 'Your undo is not in the part: the CAD program cannot open the part without what it takes back. Everything else is there.', { for: user }); continue; }
    say('stop', 'left-out', `left-out|${id}`, `A change from {${user}} was left out, because the CAD program cannot read it.`, { except: user });
    say('stop', 'left-out', `left-out|${id}|mine`, `A change of yours${about(features)} is not in the part: the CAD program cannot open the part with it. Everything else is there. Make the change again, another way if need be.`, { for: user });
  }
  // One whose numbers do not follow on the others' (merger.js `all`). Our own pages make none, but older ones may have.
  const theirs = new Map(); for (const x of result.uncounted ?? []) { if (!theirs.has(x.user)) theirs.set(x.user, []); theirs.get(x.user).push(x); }
  // What the part began with is nobody's (session.js `start`): then everybody has to know.
  if (theirs.delete('start') && !edits.some((e) => e.user === 'start')) say('stop', 'uncounted', 'uncounted|start', 'What this part began with is not in it, because the numbers in it are too high. Begin again, with a copy or the file.');
  for (const [user, xs] of theirs) say('stop', 'uncounted', `uncounted|${user.slice(0, 64)}|${xs.length}`, `${xs.length === 1 ? 'A change' : `${xs.length} changes`} of yours${about(xs.flatMap((x) => x.features))} ${xs.length === 1 ? 'is' : 'are'} not in the part, because the numbers in ${xs.length === 1 ? 'it' : 'them'} do not follow on those of the others. Everything else is there. Make ${xs.length === 1 ? 'it' : 'them'} again.`, { for: user });
  for (const n of notes) say('stop', n.type, n.key, noteText(n, name), { feature: n.feature, param: n.param, users: [n.user, n.other_user].filter(Boolean) });
  if (built.refused) { say('stop', 'refused', 'refused|' + result.set, `The shared design does not open: ${built.refused}`); return out; }

  const faces = made(built), lost = new Set(sights.flatMap((s) => s.lost));
  // Known to be broken: it was in the start, or the person whose feature it is saw it break.
  const known = (id) => base?.broke.includes(Number(id)) || edits.some((e) => e.seen?.broke.includes(Number(id)) && e.user === lastEdit(id)?.user);
  for (const [id, f] of Object.entries(built.features)) {
    if (bad(f) && !known(id)) say('stop', bad(f), [bad(f), id, last(id), hashText(f.error ?? f.warning)].join('|'), f.error ? `${brief(f.name)} no longer works. ${plain(f.error, name)}` : `${brief(f.name)}: ${plain(f.warning, name)}`, { feature: Number(id) });
    const had = sights.map((s) => s.made[id]).filter((n) => n !== undefined).at(-1);
    if (!bad(f) && had?.[0] > 0 && !faces[id] && !lost.has(Number(id))) say('stop', 'no-trace', `no-trace|${id}|${last(id)}`, `${brief(f.name)} leaves nothing on the part any more.`, { feature: Number(id) });
  }
  const pieces = Object.create(null), gone = new Set(sights.flatMap((s) => s.gone));
  for (const s of sights) for (const [n, k] of Object.entries(s.bodies)) pieces[n] = Math.max(pieces[n] ?? 0, k);
  for (const [n, b] of Object.entries(built.bodies)) {
    if (!(n in pieces)) say('stop', 'new-body', `new-body|${n}`, `There is a body "${brief(n)}" that nobody made.`);
    else if ((b.shells ?? 0) > pieces[n]) say('stop', 'pieces', `pieces|${n}|${b.shells}`, `"${brief(n)}" is now in ${b.shells} separate pieces.`);
  }
  for (const n of Object.keys(pieces)) if (!Object.hasOwn(built.bodies, n) && !gone.has(n)) say('stop', 'body-gone', `body-gone|${n}`, `The body "${brief(n)}" is not there any more.`);

  // Placed by plain coordinates on something another person was resizing or moving: it stays where it was put,
  // which may not be where it was meant. No check can know that, so only its maker is asked.
  for (const e of edits) for (const f of e.change.features) {
    const now = design.features.find((x) => x.id === f.id);
    // Something added to the part that now sticks out less than its maker saw, because another resized or moved
    // what it stands on: it has sunk in.
    if (now?.operation === 'join' && lastEdit(f.id) === e && e.seen?.made[f.id]?.[1] > 0 && faces[f.id]?.[1] < e.seen.made[f.id][1] * (1 - 1e-6)) {
      const d = edits.find((d) => apartFrom(e, d) && (d.change.features.some((x) => x.do === 'set' && !x.derived && x.id !== f.id) || d.change.params.some((p) => p.do === 'set')));
      if (d) say('stop', 'sunk-in', `sunk-in|${f.id}|${e.id}|${d.id}`, `Less of ${name(f.id)} sticks out than {${e.user}} made, because {${d.user}} changed what it stands on at the same time.`, { feature: f.id, users: [e.user, d.user] });
    }
    if (!now || !(f.do === 'add' || (f.do === 'set' && isPlace(f.path[0]))) || now.references || !Object.keys(now).some((k) => isPlace(k) && Array.isArray(now[k]) && now[k].every((x) => typeof x === 'number'))) continue;
    for (const on of uses(now).features) {
      const ground = design.features.find((x) => x.id === on);
      if (!ground) continue;
      const params = uses(ground, design).params;
      const d = edits.find((d) => apartFrom(e, d) && (d.change.features.some((x) => x.id === on && x.do === 'set' && !x.derived) || d.change.params.some((p) => p.do === 'set' && params.has(p.name))));
      if (d) say('look', 'moved-ground', `moved-ground|${f.id}|${e.id}|${d.id}`, `${name(on)} was changed while you placed ${name(f.id)} on it. Is it still where you want it?`, { feature: f.id, for: e.user, users: [d.user] });
    }
  }
  return out;
}

/** Two people's edits, neither made with the other in front of them. */
const apartFrom = (e, d) => d.user !== e.user && !saw(e, d) && !saw(d, e);
const plain = (text, name) => text.replace(/^[^:]{1,40}: (?=the |its )/, '').replace(/F(\d+):[^`|\s]*/g, (_, id) => name(id)).replace(/^./, (c) => c.toUpperCase());
/** A name as it stands in a message. */
const brief = (n) => { const s = String(n); return s.length > 40 ? `${s.slice(0, 39)}…` : s; };
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? null); return s.length > 30 ? null : s; };
/** Users stand as {id} in the text; the page puts names there. */
function noteText(n, name) {
  const thing = n.param !== undefined ? `the parameter ${brief(n.param)}` : n.feature !== undefined ? name(n.feature) : 'the design', me = `{${n.user}}`, other = n.other_user ? `{${n.other_user}}` : 'someone else';
  switch (n.type) {
    case 'both-changed':
      if (n.field === 'sketch') return `${other} and ${me} changed the sketch ${thing} at the same time. Only ${me}'s version is in the part.`;
      return `${other} and ${me} changed ${thing}${n.field && n.field !== 'expr' ? ` (${n.field.replace(/_/g, ' ')})` : ''} at the same time${short(n.other) && short(n.value) ? `, to ${short(n.other)} and ${short(n.value)}` : ''}. ${me}'s value counts.`;
    case 'gone': return `${me}'s change to ${thing} is not in the part, because ${n.other_user ? `${other} deleted it` : 'it has been taken back'}.`;
    case 'lost-work': return `${me} deleted ${thing} while ${other} was changing it.`;
    case 'pulled-apart': return `${me} and ${other} changed the place and the size of ${thing} at the same time. Check where it ended up.`;
    case 'number-taken': return `A feature from ${me} was left out, because its number was already used.`;
    case 'other-feature': return `${thing} from ${me} now builds on ${name(n.on)}, which is not the one it was made for.`;
    default: return n.type;
  }
}
