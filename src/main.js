// Several people design one 3D part, live, from browser to browser.
//   - SolidCraft, unchanged, runs in a frame and does the CAD. cad/session.js turns finished edits into changes and
//     opens what the others made; the rest of cad/ puts everybody's changes together and says what needs a person.
//   - Yjs keeps the changes, y-jsflow brings them to the others in a jsflow room, y-indexeddb keeps them in the browser.
//   - Who keeps the part and who may work on it: rules.js and room.js. There is no server of ours.
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { join } from 'jsflow-sdk';
import { backText } from './cad/check.js';
import { readDesign } from './cad/design.js';
import { canonical, hashText } from './cad/hash.js';
import { emptyDesign } from './cad/session.js';
import { doingText, inMySketch, selectedNames, withNames } from './cad/doing.js';
import { Pointing } from './pointing.js';
import { PartRoom, random } from './room.js';
import { KEEP, plainText } from './chat.js';
import { ours } from './colours.js';
import { editable, tips } from './panel.js';
import { eventText, inBrackets, woven } from './people.js';
import { ago, hashOf, isUnshared, joins, joinText, names, parseShelf, refOf, roomIn, roomName, shareLink, shelfList, Slowness, slowText, titleOf, withRef } from './rules.js';
import { Start } from './start.js';
import { encode, toSvg } from './qr.js';
import { NAME, PREFIX } from './name.js';

const KEY = __JSFLOW_KEY__;                                              // the app's publishable key, put in by scripts/build.js
const SIGNAL = __SIGNAL__;                                               // empty: jsflow's own service. Tests can be built for a local one
const FILES = __FILES__;                                                 // { worker, embed, start }: named after their contents, so that a browser never mixes two builds
const q = new URLSearchParams(location.search), testing = q.has('test');
const $ = (id) => document.getElementById(id), sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const a of document.querySelectorAll('a[href="https://jsflow.com"]')) a.href = withRef(a.href, refOf(location.search));      // who came with a label takes it along to jsflow's own page

const events = [], note = (type, detail = {}) => { if (testing) { events.push({ t: Date.now(), type, ...detail }); if (events.length > 20_000) events.splice(0, 5000); } };
addEventListener('error', (e) => note('pageError', { text: String(e.message) })); addEventListener('unhandledrejection', (e) => note('pageError', { text: String(e.reason?.stack ?? e.reason) }));
const refused = []; addEventListener('securitypolicyviolation', (e) => refused.push({ what: e.violatedDirective, where: e.blockedURI }));

// ---- this browser: its parts, and me
const stored = (store) => ({ get: (k) => { try { return store.getItem(k); } catch { return null; } }, set: (k, v) => { try { store.setItem(k, v); } catch { /* a private window: not kept */ } } });
const browser = stored(localStorage), tab = stored(sessionStorage);
const DATABASE = `${PREFIX}-part-`;                                       // one IndexedDB for each part
const readShelf = () => parseShelf(browser.get(`${PREFIX}-parts`)), writeShelf = (s) => browser.set(`${PREFIX}-parts`, JSON.stringify(s));
const shelf = {
  get: (room) => readShelf()[room] ?? null,
  put: (room, fields) => { const all = readShelf(), was = all[room]; writeShelf({ ...all, [room]: { created: Date.now(), ...was, ...fields, edited: was && fields.edits === was.edits ? was.edited : Date.now() } }); },
  forget: (room) => { const { [room]: _, ...rest } = readShelf(); writeShelf(rest); try { indexedDB.deleteDatabase(DATABASE + room); } catch { /* none */ } },
};
/**
 * The person: the same in every window of this browser and on every visit, but another one in every room, so that nobody can tell
 * from it that two rooms have the same visitor. Worked out from a secret that never leaves the browser.
 */
const secret = browser.get(`${PREFIX}-secret`) ?? tab.get(`${PREFIX}-secret`) ?? random(32); browser.set(`${PREFIX}-secret`, secret); tab.set(`${PREFIX}-secret`, secret);
async function whoAmI(room) {
  const mixed = async (...of) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(of.join(' ')))), h = await mixed(secret, room);
  // The window's number goes into the room too, so it is another one in every room as well.
  return { id: roomName(h.slice(0, 16)), window: roomName((await mixed(secret, room, await thisWindow)).slice(0, 10)), name: browser.get(`${PREFIX}-name`) || (testing && q.get('as')) || `Guest ${100 + ((h[16] * 256 + h[17]) % 900)}`, typed: (browser.get(`${PREFIX}-name`) && Number(browser.get(`${PREFIX}-named`))) || 0 };
}
/** The window: Undo takes back what was done in it, also after a reload. A duplicated tab brings a copy of the number along and gets one of its own. */
const thisWindow = (async () => {
  const taken = (id) => new Promise((ok) => { if (!navigator.locks) return ok(false); navigator.locks.request(`${PREFIX}-window-${id}`, { signal: AbortSignal.timeout(1500) }, () => { ok(false); return new Promise(() => {}); }).catch(() => ok(true)); });
  let id = tab.get(`${PREFIX}-window`); if (!id || (await taken(id))) { id = random(10); taken(id); } tab.set(`${PREFIX}-window`, id); return id;
})();
let me = null;

// ---- SolidCraft
const frame = $('cad'), win = () => frame.contentWindow, began = performance.now();
const input = { down: false, at: 0 }; let hadFocus = false, app = null, base = null, baseHash = null, program = {}, begun = false;
const block = (on) => { if (on) hadFocus = document.activeElement === frame; frame.inert = on || $('shield').hidden === false; if (!frame.inert && hadFocus && [null, document.body].includes(document.activeElement)) frame.focus(); };      // not from somebody who has begun to write in the chat meanwhile
addEventListener('program', ({ detail: d }) => {
  Object.assign(program, d); note('program', d.got && !d.all ? { got: d.got } : d);
  if (d.failed) startup.stop(d.failed);
  if (d.error) startup.trouble(d.error);
  if (d.graphics !== undefined) startup.preparing(d.graphics);
  if (d.size) startup.at(d.all ? 'start' : 'load');
  paintStart();
});
/** What the cover says until the part is there. */
const startup = new Start(), made = new Set();                            // made: rooms of parts begun in this window
function paintStart() {
  const { got = 0, size = 0, kept } = program, mb = (n) => (n / 1e6).toFixed(0), loading = startup.main === 'load';
  $('load').hidden = startup.over; if (size) $('load-bar').style.width = `${Math.min(100, (100 * got) / size)}%`; $('load-bar').className = loading || startup.stands ? '' : 'busy';
  $('load-text').textContent = startup.stands ? startup.message
    : startup.long ? 'Preparing the graphics. This browser does it once, and it can take a minute.'
      : loading && !kept ? (size ? `Loading the CAD program: ${mb(got)} of ${mb(size)} MB. Only the first time.` : 'Loading…') : `Starting the CAD program${kept ? ', kept from your last visit' : ''}…`;
  $('load-again').hidden = !startup.stands;
  // Before this page joins a room, and from the first moment on: what the others will see.
  const room = roomIn(location.hash), part = room && shelf.get(room), others = joins(location.hash, part, made.has(room)); $('load-shared').hidden = !others;
  if (others) $('load-shared').firstChild.textContent = `This opens a part that ${part?.role === 'host' ? 'you have shared' : isUnshared(location.hash) ? 'somebody else made' : 'somebody shared'}. `;
}
const ticking = setInterval(() => { if (startup.over) return clearInterval(ticking); if (!document.hidden) startup.second(); if (begun) paintStart(); }, 1000);
/** Once more from the beginning. A program from this browser's own copy that does not start is loaded again. */
$('load-again').onclick = async () => { if (program.kept && startup.step === 'start') await caches.delete(`${PREFIX}-program`).catch(() => {}); location.reload(); };
const started = () => { startup.over = true; document.querySelector('aside').classList.remove('starting'); paintStart(); };
async function loadSolidCraft() {
  begun = true;
  frame.src = FILES.embed + '?embed=editor' + (testing && q.get('program') ? '&program=' + encodeURIComponent(q.get('program')) : '');
  while (!win()?.solidcraft) await sleep(40);
  app = win().solidcraft; startup.at('empty');
  await app.execute('file.new', { name: 'part' });
  base = emptyDesign(readDesign((await app.request('document.export')).text)); baseHash = hashText(canonical(base)); startup.at('part');
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'keydown']) win().addEventListener(type, (e) => { input.at = Date.now(); if (type.startsWith('pointer')) input.down = type !== 'pointercancel' && e.buttons > 0; }, { capture: true, passive: true });
  // Undo is ours, except inside a sketch or a dialog, where nothing has been shared yet.
  win().addEventListener('keydown', (e) => {
    const s = here?.session; if (!s || !(e.metaKey || e.ctrlKey) || e.altKey || !/^[zy]$/i.test(e.key) || s.doing?.dialog !== undefined || s.sketch !== null) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (/y/i.test(e.key) || e.shiftKey) s.redo(); else undo();
  }, true);
  pointing = new Pointing({ app, frame, stage: $('stage'), room: () => here, redraw: draw, say: (text) => brief('follow', text),
    els: { marks: $('marks'), aim: $('aim'), hint: $('hint'), follow: $('follow'), followText: $('follow').firstChild, shield: $('shield'), panel: document.querySelector('aside'), mark: $('t-mark'), ring: $('t-ring') } });
  // K, when SolidCraft has nothing on it and nobody is writing: "look here". Esc gives it up, and SolidCraft does not hear of it.
  let free = null; const isFree = () => (free ??= app.request('engine.commands').then((l) => !(Array.isArray(l) ? l : l.commands).some((c) => /^k$/i.test(c.shortcut ?? '')), () => false));
  const keys = (e) => {
    if (e.key === 'Escape' && pointing.aiming) { e.preventDefault(); e.stopImmediatePropagation(); return pointing.aim(false); }
    if (e.key.toLowerCase() !== 'k' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || !here?.session?.shown || here.session.doing) return; const at = e.view?.document?.activeElement; if (at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return;
    e.preventDefault(); e.stopImmediatePropagation(); isFree().then((yes) => { if (yes) pointing.aim(); });
  };
  for (const w of [win(), window]) w.addEventListener('keydown', keys, true);
  note('program ready', { ms: Math.round(performance.now() - began) });
}

// ---- rooms
let pointing = null, here = null, opening = Promise.resolve(), next = null, waiting = false, showParts = false, arrived = null, framed = false;
const local = new Map();                                                  // messages only for me: key -> { text, level, buttons }

async function openRoom(room) {
  const start = next; next = null; waiting = false; showParts = false; local.clear(); arrived = null; framed = false;
  if (here) { const old = here; pointing.clear(); here = null; await old.close(); }
  me = await whoAmI(room);
  const r = new PartRoom({
    room, me, app, base, shelf, keep: (name, doc) => new IndexeddbPersistence(DATABASE + name, doc), join: (name) => join({ app: KEY, room: name, worker: FILES.worker, ...(SIGNAL && { server: SIGNAL }), ...(testing && { onMetric: (name, value, detail) => note('metric', { name, value, detail }) }) }), emit: (type, d) => heard(r, type, d), pointed: (what, from) => { if (r === here) pointing.pointed(what, from); },
    session: { block, hands: () => input, seen: (ui) => { if (r === here) pointing.seen(ui); }, spoil: testing && q.get('spoil') ? (d) => { const f = d.params.find((p) => p.name === 'board_w'); if (f) f.expr = `(${f.expr}) * 1.000000001`; return d; } : null },
  });
  r.baseHash = baseHash; r.slow = new Slowness(); r.hidden = document.hidden; here = r;
  await r.open(start ?? {});
  arrived = new Set(r.merger.result().edits.map((e) => e.id));
  if (r.standing.host && r.wereHere.length) local.set('left', { level: 'note', text: `${names(r.wereHere)} ${r.wereHere.length > 1 ? 'were' : 'was'} still here when you left. If the work went on without you, those changes come when ${r.wereHere.length > 1 ? 'they open' : r.wereHere[0] + ' opens'} the link.`, buttons: [['OK', () => { local.delete('left'); draw(); }]] });
  started(); note('ready', { ms: Math.round(performance.now() - began), mode: r.mode, room }); address(r); draw();
  if (r.shared) r.connect(); else windows.postMessage({ room, ask: true });
}
/** Two windows of this browser with the same part meet in its room, also when it is not shared: otherwise each would go on with a part of its own. */
const windows = new BroadcastChannel(`${PREFIX}-windows`);
windows.onmessage = ({ data }) => { if (!here?.opened || data?.room !== here.room) return; if (!here.wanted) here.connect(); if (data.ask) windows.postMessage({ room: here.room }); };
/** The address bar has the link as soon as the part is shared, and until then an address that says it is not. A visitor's stays as it is until the part is here. */
function address(r) { const hash = hashOf(r.room, r.shared); if (r === here && (r.standing.host || r.merger.log.size) && location.hash !== hash) history.replaceState(history.state, '', hash); }
/** What happens in the room, for the page. */
function heard(r, type, d) {
  note(type, d);
  if (r !== here) return;
  if (type === 'refused' && r.mode === 'live') local.set('line', { level: 'note', text: `${joinText(r.refusal)} Your part is safe in this browser, and you can keep working. The page tries again by itself.` });
  if (type === 'line' && r.line) local.delete('line');
  if (type === 'unsent') local.set('unsent', { level: 'stop', text: 'Your last change could not be sent to the others, so it is not in the part. Make it again, another way if need be.', buttons: [['OK', () => { local.delete('unsent'); draw(); }]] });
  if (type === 'back') { const mine = d.edits.filter((e) => r.isForMe(e.user)); if (mine.length) local.set('back', { level: 'note', text: backText(mine), buttons: [['OK', () => { local.delete('back'); draw(); }]] }); }
  if (type === 'info' || type === 'log') address(r);
  // The first time there is something to see, look at all of it; after that the view is the person's.
  if (type === 'shown' && !framed && r.merger.result().design.features.length) { framed = true; app.request('ui.view', { view: 'iso' }).then(() => app.request('ui.view', { view: 'fit' })).catch(() => {}); }
  if (type === 'synced') setTimeout(() => { if (r === here) welcome(r); }, 1200);
  if (type === 'shown') pointing?.again(true);
  if (type === 'shown' && d.cold && r.opened) r.slow.opened(d.ms);                                    // not the first opening, when the page itself starts
  draw();
}
/** What came in while this browser was away. */
function welcome(r) {
  if (r.welcomed || !arrived?.size || r.mode !== 'live') return; r.welcomed = true;
  const fresh = r.merger.result().edits.filter((e) => !arrived.has(e.id) && r.person(e.user) !== me.id); if (!fresh.length) return;
  const who = [...new Set(fresh.map((e) => r.nameOf(e.user)))]; local.delete('left');
  local.set('welcome', { level: 'note', text: `While you were away: ${fresh.length} change${fresh.length > 1 ? 's' : ''} by ${names(who)}. ${fresh.length > 1 ? 'They are' : 'It is'} in the part now.`, buttons: [['OK', () => { local.delete('welcome'); draw(); }]] }); draw();
}
const go = (start) => { const room = roomName(); made.add(room); next = start; location.hash = hashOf(room, false); };
const newPart = async () => go({ design: await (await fetch(FILES.start)).json(), title: 'Sensor box' });
const copyOfThis = () => { const { title } = here; go({ design: structuredClone(here.session.result.design), title: /copy$/.test(title) ? title : `${title}, copy`.slice(0, 40) }); };
/** The list is small and quick, but the parts themselves are the truth: put back what the list has lost (a browser killed within seconds). */
async function findParts() {
  for (const { name } of await indexedDB.databases?.() ?? []) {
    const room = name?.startsWith(DATABASE) ? roomIn('#' + name.slice(DATABASE.length)) : null; if (!room || readShelf()[room] || here?.room === room) continue;
    const doc = new Y.Doc(), kept = new IndexeddbPersistence(name, doc); await kept.whenSynced;
    const edits = doc.getMap('edits').size, info = doc.getMap('room'), host = (await kept.get('role')) === 'host';
    if (edits) shelf.put(room, { role: host ? 'host' : 'guest', title: titleOf(info.get('title')), hostName: host ? null : plainText(doc.getMap('people').get(info.get('host')), 24) || null, edits });
    await kept.destroy(); doc.destroy(); if (!edits) indexedDB.deleteDatabase(name);                  // opened once, with nobody there
  }
}
async function route() {
  if (!base) return;                                                      // SolidCraft is not there yet; the start calls again
  if (!roomIn(location.hash)) await findParts().catch((e) => note('trouble', { text: String(e) }));
  const room = roomIn(location.hash);
  // Into a room with others the page goes through its start, where it says what they will see: also from the list, or with a link pasted here.
  if (startup.over && here?.room !== room && joins(location.hash, shelf.get(room), made.has(room))) return location.reload();
  if (room) { if (here?.room === room) address(here); else opening = opening.then(() => openRoom(room)).catch((e) => { note('pageError', { text: String(e?.stack ?? e) }); $('state').textContent = 'Something went wrong. Reload the page.'; if (!startup.over) { startup.stop(e?.message ?? e); paintStart(); } }); }
  else if (shelfList(readShelf()).length) { showParts = true; started(); draw(); } else newPart().catch((e) => { note('pageError', { text: String(e?.stack ?? e) }); startup.stop(e?.message ?? e); paintStart(); });
}

// ---- the page
const name = editable($('name'), (said) => { const now = Date.now(); browser.set(`${PREFIX}-named`, now); browser.set(`${PREFIX}-name`, said); renamed(said, now); });
/** The name belongs to the browser: written in one window, it changes in all of them. */
const renamed = (name, typed) => { if (!me) return; Object.assign(me, { name, typed }); here?.look(); draw(); };
addEventListener('storage', (e) => { if (e.key === `${PREFIX}-name` && e.newValue) renamed(e.newValue, Number(browser.get(`${PREFIX}-named`)) || 0); });
const title = editable($('title'), (said) => here?.rename(said)), whole = (e) => { e.dataset.whole = ''; return e; };       // whole: a name that is cut shows all of itself when the mouse is on it
let due = false; const draw = () => { if (!due) { due = true; setTimeout(() => { due = false; paint(); }, 30); } };
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const button = (label, onclick, primary = false) => el('button', { textContent: label, onclick, className: primary ? 'primary' : '' });
const once = new Map(), changed = (what, value) => { const t = JSON.stringify(value); if (once.get(what) === t) return false; once.set(what, t); return true; };   // replace only what differs: a button must not vanish under a click
const sentence = (t) => t.replace(/^(.+) and \1 changed /, '$1, in two windows, changed ').replace(/^you's /, 'Your ').replace(/^your\b/, 'Your').replace(/^you\b/, 'You').replace(/\byou's\b/g, 'your').replace(/([.!?] )you\b/g, '$1You').replace(/([.!?] )your\b/g, '$1Your');

let offAt = null; const able = (id, yes) => $(id).setAttribute('aria-disabled', String(!yes));      // not `disabled`: such a button loses the keyboard and shows no hover text
function paint() {
  const r = here, mode = r?.mode, live = mode === 'live', others = r?.awareness ? r.others() : new Map(), open = Boolean(r?.session?.shown);
  document.title = open && r.info.get('title') ? `${r.title} · ${NAME}` : NAME;
  const part = open && mode !== 'nothing'; $('title-head').hidden = !part; title.show(part ? r.title : NAME, { can: live && r.standing.host });
  $('share').disabled = !part; able('undo', live && r.merger.result().edits.some((e) => e.user === me.window)); able('redo', live && r.merger.undone.length); able('save', part); able('parts', base); able('load-file', base);
  // Only when there is something to say; a line that is back within 3 s, as at every start, is not worth a word.
  const line = r?.line?.state, off = open && (r.shared || r.wanted) && !['connected', 'joining', 'away'].includes(line); offAt = off ? offAt ?? Date.now() : null;
  const state = !r ? (base ? '' : 'Starting…') : !open ? 'Starting…' : line === 'away' ? 'Away for a moment…' : off && Date.now() - offAt > 3000 ? (live ? 'Not connected yet. Your work is kept here.' : 'Not connected yet') : ''; if ($('state').textContent !== state) $('state').textContent = state;
  // people
  const [mine, ...people] = r?.chat ? r.here().values() : [], called = r?.chat ? r.named() : null; $('me').hidden = $('here').hidden = !mine;
  // Before the part is shared there is no room, only a browser.
  const alone = !r?.shared && !people.length; $('count').previousSibling.data = alone ? 'Only you' : 'In this room '; $('count').textContent = alone ? '' : `(${people.length + 1} ${people.length ? 'people' : 'person'} here)`;
  if (mine) { $('me').firstChild.style.background = mine.colour; name.show(me.name, { after: inBrackets(called.get(me.id).mark, 'you') }); $('me-does').textContent = [mine.host && !alone && 'has the part', mine.windows.length > 1 && `in ${mine.windows.length} windows`].filter(Boolean).join(', '); }
  const does = (x) => doingText(x, (k) => r.merger.result().names[k] ?? 'a sketch');
  const rows = people.map((p) => ({ id: p.id, colour: p.colour, name: called.get(p.id).name, mark: inBrackets(called.get(p.id).mark), sees: Boolean(open && mode !== 'nothing' && pointing?.canSee(p.id)), follow: pointing?.followed?.id === p.id,
    does: [p.host ? 'has the part' : '', ...(p.live ? new Set(p.windows.map(does)) : ['looking on']), p.windows.some((x) => x.follows && x.follows === me.window) ? 'sees what you see' : ''].filter(Boolean).join(', ') }));
  // A row stays the same element as long as the person is here: somebody may be writing in it, or pressing its button.
  if (changed('people', rows)) {
    const have = new Map([...$('people').children].slice(1).map((li) => [li.dataset.id, li]));
    for (const [i, p] of rows.entries()) {
      const li = have.get(p.id) ?? el('li', { className: 'other' }, el('i'), el('div', {}, el('div', { className: 'who' }, whole(el('span', { className: 'text' })), el('span', { className: 'mark' })), el('small')), Object.assign(el('button', { className: 'see', type: 'button', onclick: () => pointing.follow(p.id) }), { innerHTML: '<svg class="icon" aria-hidden="true"><use href="#i-eye"/></svg>' })); have.delete(p.id); li.dataset.id = p.id;
      const [dot, text, see] = li.children, put = (e, t) => { if (e.textContent !== t) e.textContent = t; }; dot.style.background = p.colour; put(text.querySelector('.text'), p.name); put(text.querySelector('.mark'), p.mark); put(text.lastChild, p.does);
      const tip = p.follow ? `Stop seeing what ${p.name} sees` : `See what ${p.name} sees`; see.hidden = !p.sees && !p.follow; if (see.dataset.tip !== tip) { see.dataset.tip = tip; see.setAttribute('aria-label', tip); } see.setAttribute('aria-pressed', String(p.follow));
      if ($('people').children[i + 1] !== li) $('people').insertBefore(li, $('people').children[i + 1] ?? null);
    }
    for (const li of have.values()) li.remove();
  }
  // messages
  const sketch = open ? [...new Set(inMySketch(new Map([...others].map(([id, x]) => [id, { ...x, user: { name: r.whose(id) } }])), r.doc.clientID, r.session.sketch))] : [];
  if (open && live && r.slow.look()) local.set('slow', { level: 'note', text: slowText(r.slow.seconds, { features: r.merger.result().design.features.length, faces: r.session.view.faces.length }) }); else local.delete('slow');
  const messages = !open ? [] : [
    ...[...r.compare.apart].filter(([, a]) => a.real).map(([id]) => ({ key: 'differs' + id, level: 'stop', text: `Your part is not the same as ${r.whose(id)}'s, although you both have every change. Do not trust either until this is solved.` })),
    ...[...others].filter(([, x]) => x.base && x.base !== r.baseHash).map(([id, x]) => ({ key: 'base' + id, level: 'stop', text: `${sentence(r.whose(id))} has another version of the CAD program. Reload both pages.` })),
    ...(sketch.length ? [{ key: 'sketch', level: 'note', text: `${sentence(names(sketch))} ${sketch.length > 1 ? 'have' : 'has'} this sketch open too. If you both change it, only one version stays.` }] : []),
    ...[...local].map(([key, m]) => ({ key, ...m })),
    ...(live ? r.session.messages.filter((m) => (!m.for || r.isForMe(m.for)) && !(m.except && r.isForMe(m.except))).map((m) => ({ ...m, text: sentence(withNames(m.text, (u) => r.nameOf(u))), settle: true })) : []),
  ];
  if (changed('messages', messages.map((m) => [m.key, m.text]))) {
    note('messages', { list: messages.map((m) => `${m.level}: ${m.text}`) }); $('attention').hidden = !messages.length;
    $('messages').replaceChildren(...messages.map((m) => el('li', { className: m.level }, m.text, el('div', {}, ...(m.settle ? [button('Leave it like this', () => r.session.settle(m.key))] : (m.buttons ?? []).map(([label, f]) => button(label, f)))))));
  }
  paintChat(r, open, called); if (called) pointing?.called(called); $('look').disabled = !open || mode === 'nothing'; $('look').setAttribute('aria-pressed', String(Boolean(pointing?.aiming)));
  $('kept').textContent = !open || mode === 'nothing' ? '' : r.standing.host ? (r.shared ? 'This browser has the part. Open the same link here to go on another day.' : 'Only this browser has the part, and nobody else can see it until you share it. Open the same address here to go on another day.') : `${r.hostName ?? 'The one who made it'} has the part${live ? '. This browser keeps a safety copy.' : '. You see the safety copy of this browser.'}`;
  // what waits, and what this page may not do
  $('held').hidden = !(live && r.session.waiting && r.session.heldBy); $('held').textContent = r ? `${r.session?.waiting === 1 ? 'A change' : r.session?.waiting + ' changes'} from others will show when you close the ${r.session?.heldBy ?? ''}` : '';
  const covered = !live || showParts; if ($('shield').hidden === covered) { $('shield').hidden = !covered; frame.inert = covered; }
  paintCard(r, mode, open, others); if ($('share-dialog').open) shareNote();
}

const clock = (at) => { const d = new Date(at); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); };       // 16:05, whatever the browser's language
/** "Look here" in the chat: back to the place. */
const spot = (m) => { const b = button('', () => pointing.go(m)); b.className = 'spot'; b.type = 'button'; b.dataset.tip = 'Go there, and see it as it was shown'; b.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-spot"/></svg>'; b.append(m.text); return b; };
let atEnd = true; $('chat-list').onscroll = () => { const l = $('chat-list'); atEnd = l.scrollHeight - l.scrollTop - l.clientHeight < 30; }; new ResizeObserver(() => { if (atEnd) $('chat-list').scrollTop = 1e9; }).observe($('chat-list'));      // the list gets lower when the panel above grows: the newest stays in sight
/** Lines are added where they belong and stay, always as text. The name over a message is what its writer is called now. Whoever has scrolled up to read stays there. */
function paintChat(r, open, called) {
  const list = $('chat-list'), all = open ? woven(r.chat.log.all(), r.comings.events, r.chat.log.byId.size >= KEEP) : []; $('chat-text').disabled = !open;
  const look = (m) => { const id = r.person(m.user), p = called.get(id); return [ours(r.colours.get(id) ?? m.colour), p.name, inBrackets(p.mark)]; }; if (!changed('chat', [r?.room, all.map(({ message: m, event: e }) => (e ? [e.id] : [m.id, Boolean(m.look), ...look(m)]))])) return;
  const top = list.getBoundingClientRect().top, seen = atEnd ? null : [...list.children].find((li) => li.getBoundingClientRect().bottom > top), was = seen?.getBoundingClientRect().top;
  const have = new Map([...list.children].map((li) => [li.dataset.id, li])); let at = null;
  all.forEach(({ message: m, event: e }, i) => {
    const { id, at: when } = m ?? e, li = have.get(id) ?? (e ? el('li', { title: clock(when), className: 'event soft small', textContent: eventText(e) }) : el('li', { title: clock(when) }, el('b', {}, el('i'), whole(el('span', { className: 'text' })), el('span', { className: 'mark' })), el('span', {}, ...(m.look ? [spot(m)] : [m.text])))); have.delete(id); li.dataset.id = id;
    if (m?.look && !li.querySelector('.spot')) li.lastChild.replaceChildren(spot(m));
    if (m) { const before = all[i - 1]?.message, first = !before || r.person(before.user) !== r.person(m.user), [b, [colour, ...words]] = [li.firstChild, look(m)]; li.classList.toggle('first', first); b.hidden = !first; b.firstChild.style.background = colour; words.forEach((w, k) => { if (b.children[k + 1].textContent !== w) b.children[k + 1].textContent = w; }); }
    if (at ? at.nextSibling !== li : list.firstChild !== li) list.insertBefore(li, at ? at.nextSibling : list.firstChild); at = li;
  });
  for (const li of have.values()) li.remove();
  if (atEnd) list.scrollTop = list.scrollHeight; else if (seen?.isConnected) list.scrollTop += seen.getBoundingClientRect().top - was;
}

function paintCard(r, mode, open, others) {
  let card = null; const host = r?.hostName ?? 'whoever made it', cut = Boolean(r?.cutOff), found = r && open && ((r.synced && !cut) || Date.now() - (r.opened ?? Date.now()) > 10_000), again = ['Try again', () => location.reload(), true], watching = r?.chat ? [...r.here().values()].filter((p) => !p.live && p.id !== me.id).map((p) => p.name) : [];
  if (showParts) card = { middle: true, title: 'Parts in this browser', text: 'Yours are kept here and nowhere else. Of the others you have a safety copy.', parts: shelfList(readShelf()), buttons: [['Start a new part', newPart, true], ...(r ? [['Close', () => { showParts = false; draw(); }]] : [])] };
  else if (open && mode === 'nothing' && r.refusal) card = { middle: true, title: 'No connection to the others yet', text: `${joinText(r.refusal)} So this page cannot see whether somebody with the part is here. Keep it open: it tries again by itself.` };
  else if (open && mode === 'nothing') card = !found ? { middle: true, title: 'Looking for the others…', text: 'The part comes from the browser of somebody who is in this room.' }
    : cut ? { middle: true, title: 'The connection does not come through', text: 'Somebody was in this room when this page opened, but the two browsers cannot reach each other. Some networks do not allow it. Another network helps most often, such as the hotspot of a phone. Keep this page open: the part appears as soon as there is a connection.', buttons: [again, ['Start a part of my own', newPart]] }
    : r.lost ? { middle: true, title: 'This browser no longer has your part', text: 'You made it here, but the browser\'s storage has been emptied. If somebody else had the link open before, their safety copy brings it back when they open it again. Keep this page open.', buttons: [['Start a new part', newPart]] }
      : isUnshared(location.hash) ? { middle: true, title: 'This part has not been shared yet', text: 'This address was copied from the window of the person who made the part. It is not the link to the part. Ask them to press “Share this part”, and keep this page open: the part appears as soon as they have.', buttons: [['Start a part of my own', newPart]] }
      : { middle: true, title: 'This part is not here yet', text: 'It lives in the browsers of the people who work on it, and none of them is here now. Keep this page open: it appears when one of them opens the link.', buttons: [['Start a part of my own', newPart]] };
  else if (open && r.session.stuck) card = { title: 'This part does not open as a whole', text: 'You see as much of it as the CAD program can open, and nobody can work on it in this room any more. Make a copy of your own to go on from what you see: it gets a new link.', buttons: [['Make my own copy', copyOfThis, true]] };
  else if (open && mode === 'look' && r.refusal) card = { title: 'No connection to the others yet', text: `${joinText(r.refusal)} You see the last version this browser has, and it is safe here. The page tries again by itself.`, buttons: [['Make my own copy', copyOfThis]] };
  else if (open && mode === 'look' && found && cut) card = { title: 'The connection does not come through', text: 'Somebody was in this room when this page opened, but the two browsers cannot reach each other. Some networks do not allow it. Another network helps most often, such as the hotspot of a phone. Until then you see the last version this browser has.', buttons: [again, ['Make my own copy', copyOfThis]] };
  else if (open && mode === 'look' && found) card = waiting ? { title: `Waiting for ${host}…`, text: 'You can turn the part and look at it.', buttons: [['Make my own copy', copyOfThis]] }
    : { title: 'Nobody is working on this part right now', text: `You see the last version this browser has, from ${ago(shelf.get(r.room)?.edited ?? Date.now())}.${watching.length ? ` ${names(watching)} ${watching.length > 1 ? 'are' : 'is'} here too, looking on.` : ''} Wait for ${host}, and you can go on together. Or make a copy of your own: it gets a new link, and what you change there stays there.`, buttons: [[`Wait for ${host}`, () => { waiting = true; draw(); }, true], ['Make my own copy', copyOfThis]] };
  else if (open && mode === 'look') card = { title: 'Looking for the others…', text: 'Until then you see the last version this browser has.' };
  $('card').hidden = !card; if (!card || !changed('card', [card, r?.room])) return;
  $('card').className = 'card' + (card.middle ? ' middle' : ''); $('card-title').textContent = card.title; $('card-text').textContent = card.text;
  $('card-parts').replaceChildren(...(card.parts ?? []).map((p) => el('li', {}, el('a', { href: '#' + p.room, onclick: () => { if (here?.room === p.room) { showParts = false; draw(); } } }, p.title, el('small', { textContent: `${p.role === 'host' ? 'yours' : `${p.hostName ?? 'somebody'}'s, safety copy`}, changed ${ago(p.edited)}` })), button('Remove', (e) => { if (here?.room === p.room) return; if (e.target.dataset.sure) { shelf.forget(p.room); draw(); return; } e.target.dataset.sure = 1; e.target.textContent = p.role === 'host' ? 'Really? Nobody else has it' : 'Really?'; }))));
  $('card-buttons').replaceChildren(...(card.buttons ?? []).map(([label, f, primary]) => button(label, f, primary)));
}

const brief = (key, text, buttons = [], ms = 9000) => { local.set(key, { level: 'note', text, buttons }); draw(); if (ms) setTimeout(() => { if (local.get(key)?.text === text) { local.delete(key); draw(); } }, ms); };
async function undo(sure = false) {
  const r = here; if (r?.mode !== 'live') return null; local.delete('undo'); const u = await r.session.undo({ sure });
  if (u.busy) brief('undo', `Close the ${u.busy} first.`); else if (u.empty) brief('undo', 'You have nothing left to undo.');
  else if (u.ask) brief('undo', `Others have built on this: ${u.ask.slice(0, 4).map((on) => (typeof on === 'number' ? r.merger.result().names[on] : on)).join(', ')}${u.ask.length > 4 ? ' and more' : ''}. Undo it all the same?`, [['Undo it', () => undo(true)], ['Keep it', () => { local.delete('undo'); draw(); }]], 0);
  else if (u.needed) brief('undo', 'That change stays: the CAD program cannot open the part without it.');
  else if (u.nothing) brief('undo', 'Others had already replaced that change, so the part looks the same.'); else draw();
  return u;
}
document.querySelector('aside').addEventListener('input', () => { input.at = Date.now(); });               // as with a hand on the mouse: a change that arrives waits for a pause in the writing
$('chat-form').onsubmit = (e) => { e.preventDefault(); if (here?.chat?.send($('chat-text').value)) { $('chat-text').value = ''; draw(); $('chat-list').scrollTop = $('chat-list').scrollHeight; } };
const press = (id, f) => { $(id).setAttribute('aria-label', $(id).dataset.tip); $(id).onclick = () => { if ($(id).getAttribute('aria-disabled') !== 'true') f(); }; };
press('undo', () => undo()); press('redo', () => here?.session.redo().then(draw)); tips($('tip'), document.querySelector('aside'));
/** Joining begins with the button, so an answer that says no comes while the window is open. */
const shareNote = () => { const text = here?.refusal ? `Others cannot join yet. ${joinText(here.refusal)} The link will work as soon as this page is connected.` : ''; $('share-note').hidden = !text; if ($('share-note').textContent !== text) $('share-note').textContent = text; $('share-alone').hidden = (here?.here().size ?? 1) > 1; };
$('share').onclick = () => {
  here.share();
  const link = shareLink(location.href, here.room); $('link').textContent = link; $('copy').textContent = 'Copy the link'; shareNote();
  try { $('qr').innerHTML = toSvg(encode(link), 'QR code with the link to this part'); $('qr').hidden = false; } catch { $('qr').hidden = true; }
  $('share-dialog').showModal(); navigator.storage?.persist?.().catch(() => {});       // asks the browser not to empty this page's storage by itself
};
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('link').textContent); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('link')); } };
$('about-open').onclick = () => $('about-dialog').showModal(); $('about-close').onclick = () => $('about-dialog').close(); $('about-dialog').onclick = (e) => { if (e.target === $('about-dialog')) $('about-dialog').close(); };
$('share-close').onclick = () => $('share-dialog').close(); $('share-dialog').onclick = (e) => { if (e.target === $('share-dialog')) $('share-dialog').close(); };
press('parts', () => { showParts = !showParts; draw(); });
press('save', () => { const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(here.session.result.design)], { type: 'application/json' })), download: `${here.title.replace(/[^\w -]+/g, '') || 'part'}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); });
press('load-file', () => $('file').click());
$('look').setAttribute('aria-label', 'Look here'); $('look').onclick = () => pointing?.aim(); $('follow').lastChild.onclick = () => pointing?.unfollow();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  let design = null; try { design = JSON.parse(await f.text()); } catch { /* not JSON */ }
  if (!Array.isArray(design?.features)) return brief('file', 'This file is not a design saved as JSON.');
  go({ design, title: f.name.replace(/\.json$/i, '').slice(0, 40) });
};
// Turning the part while only looking: SolidCraft gets no mouse and no keys then, only a camera.
let drag = null, turning = false; const turn = async (f) => { if (turning || !app) return; turning = true; try { const { camera } = await app.request('ui.inspect'); if (camera) await app.request('ui.camera', f(camera)); } catch { /* next time */ } finally { turning = false; } };
for (const layer of [$('shield'), $('aim')]) {
  let from = null; layer.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; from = drag; layer.setPointerCapture(e.pointerId); }; layer.onpointercancel = () => { drag = from = null; };
  layer.onpointerup = (e) => { const click = from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 4; drag = from = null; const at = layer.getBoundingClientRect(); if (click && layer === $('aim') && e.button === 0) pointing.show(e.clientX - at.left, e.clientY - at.top); };
  layer.onpointermove = (e) => { if (!drag || turning || (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 4)) return; from = null; const [dx, dy] = [e.clientX - drag[0], e.clientY - drag[1]]; drag = [e.clientX, e.clientY]; pointing.myself(); turn((c) => ({ yaw: c.yaw - dx * 0.008, pitch: Math.max(-1.5, Math.min(1.5, c.pitch + dy * 0.008)) })); };
  layer.onwheel = (e) => { e.preventDefault(); pointing.myself(); turn((c) => ({ distance: c.distance * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004) })); };
}

setInterval(async () => {
  if (!here?.session?.shown) return;
  if (here.mode === 'live') try { const { items } = await app.execute('selection.get', { detail: false }); here.selected = selectedNames(items, (id) => here?.merger.result().names[id]).slice(0, 4); } catch { here && (here.selected = []); }
  here?.tell(); here?.notice(); draw();
}, 500);
document.addEventListener('visibilitychange', () => { if (here) { here.hidden = document.hidden; here.tell(); } });         // told at once: a hidden page's own timers are slow
addEventListener('hashchange', route); paint();
addEventListener('pagehide', (e) => { if (!e.persisted) here?.disconnect(); });

if (testing) window.cad = { get room() { return here; }, get s() { return here?.session; }, get merger() { return here?.merger; }, get compare() { return here?.compare; }, events, get me() { return me; }, undo, get pointing() { return pointing; }, get chat() { return here?.chat; }, shelf: readShelf, get app() { return app; }, refused: () => [...refused, ...(win()?.refused ?? [])], began,
  /** An edit by command, when a person could have made one. */
  act: (commands) => { const s = here.session; return s.between(async () => { for (const { command, params } of commands) await app.execute(command, params ?? {}); note('acted'); }).then(() => s.taken()); } };

paintStart();
/**
 * SolidCraft needs a mouse and, while it loads, 2.6 GB of memory for a moment: on a phone or a tablet, ask before anything of it is loaded.
 * Only the first pointer counts: an iPad with a trackpad or a pencil has a fine one too, and no more memory for that.
 */
if (matchMedia('(pointer: coarse)').matches) await new Promise((yes) => {
  $('load-text').textContent = 'This page is made for a computer. The CAD program needs a mouse and a lot of memory, and it is a large download. On a phone or a tablet, the browser may close the page. ';
  $('load-text').after(button('Try it here all the same', (e) => { e.target.remove(); startup.at(); yes(); }));      // at(): the time it took to answer is no delay of the start
});
try { await loadSolidCraft(); route(); } catch (e) { note('pageError', { text: String(e?.stack ?? e) }); startup.stop(e?.message ?? e); paintStart(); }
