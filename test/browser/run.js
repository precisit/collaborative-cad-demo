// The demo with real browsers: headless Chromes, each person with a profile of their own.
//   node test/browser/run.js --page http://localhost:8080/ [--plan two,share,…] [--out <folder>] [--plans <file>]
// Keep to one or two rooms at a time: jsflow's service has other users. `full` needs an app that allows one room.
// --plans: a module of your own with more plans, `export const plans = (tools) => ({ name: async (run) => { … } })`.
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SLOW, open } from './chrome.js';
import { panelPlans } from './panel.js';
import { pointerPlans } from './pointers.js';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const PAGE = arg('page', 'http://localhost:8080/'), OUT = arg('out', new URL('./results/run', import.meta.url).pathname), STANDING_MS = 6000 * SLOW;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), cmd = (command, params = {}) => ({ command, params });
const CHATTER = arg('chatter', '1') === '1', MORE = arg('plans', null);
const mid = (xs, q = 0.5) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
await mkdir(OUT, { recursive: true });
let launches = 0;

class Person {
  constructor(run, name, opts = {}) { Object.assign(this, { run, name, user: name.toLowerCase(), opts, events: [], page: null, wire: [], logs: [] }); }
  /** Opens a link in this person's browser: `room` null is the bare address. */
  async come({ room = null, net = null, wait = 'ready', phone = false, block = null, before = null } = {}) {
    this.profile ??= await mkdtemp(join(tmpdir(), 'cad-demo-'));
    // The languages of this person's browser, as in its settings.
    if (this.languages) { const f = join(this.profile, 'Default', 'Preferences'); if (!(await access(f).then(() => true, () => false))) { await mkdir(join(this.profile, 'Default'), { recursive: true }); await writeFile(f, JSON.stringify({ intl: { accept_languages: this.languages, selected_languages: this.languages } })); } }
    const log = join(OUT, `net-${String(++launches).padStart(3, '0')}-${this.run.name}-${this.user}.json`); this.logs.push(log); this.wire = [];
    const requests = new Map();
    this.page = await open(`${PAGE}?${new URLSearchParams({ test: '1', as: this.name, ...this.opts })}${room ? '#' + room : ''}`, {
      profile: this.profile, limitMs: 60_000, asUsual: this.asUsual, args: [`--log-net-log=${log}`, '--window-size=1440,900', ...(this.args ?? [])],
      prepare: async (send) => { await send('Network.enable', { maxTotalBufferSize: 1e6, maxResourceBufferSize: 1e6 }); if (block) await send('Network.setBlockedURLs', { urls: block }); if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: before }); if (net) await send('Network.emulateNetworkConditions', { offline: false, latency: net.latency ?? 20, downloadThroughput: net.mbit * 125_000, uploadThroughput: net.mbit * 125_000 }); if (phone) { await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true }); } this.begun = Date.now(); },
      onEvent: (d) => { if (d.method === 'Network.requestWillBeSent') requests.set(d.params.requestId, d.params.request.url); if (d.method === 'Network.loadingFinished') this.wire.push([requests.get(d.params.requestId), d.params.encodedDataLength]); },
    });
    this.browser = { tabs: 1 }; if (this.run.over) { await this.close(); throw new Error('the plan was over before the page was there'); }
    if (wait) await this.until(wait === 'ready' ? 'the page to be ready' : wait, wait === 'ready' ? 'cad.events.some((e) => e.type === "ready")' : `cad.room?.mode === ${JSON.stringify(wait)} && cad.s?.shown && cad.s.shown === cad.merger.result().set`, 90_000);
    return this;
  }
  async js(expression, limit) { if (!this.page) throw new Error(this.name + ' is not there'); return this.page.run(expression, limit); }
  async until(what, expression, limit = 20_000) { const ms = limit * SLOW, t = Date.now(); for (;;) { if (await this.js(`Boolean(window.cad && (${expression}))`).catch(() => false)) return Date.now() - t; if (Date.now() - t > ms) throw new Error(`${this.name} waited ${ms / 1000} s for ${what}. ${await this.js('JSON.stringify([document.getElementById("load-text").textContent, document.getElementById("state").textContent, document.getElementById("card-title").textContent, window.cad?.events.slice(-4)])').catch((e) => e.message)} ${this.page?.broken[0] ?? ''}`); await sleep(60); } }
  act(...commands) { return this.js(`cad.act(${JSON.stringify(commands)})`); }
  app(method, params = {}) { return this.js(`cad.app.request(${JSON.stringify(method)}, ${JSON.stringify(params)})`); }
  /** As a person: waits until the button can be pressed. */
  async click(label) { await this.until(`the button ${label}`, `[...document.querySelectorAll('button')].some((b) => [b.textContent, b.dataset.tip].includes(${JSON.stringify(label)}) && b.offsetParent && !b.disabled && b.getAttribute('aria-disabled') !== 'true')`, 5000); return this.js(`(() => { const b = [...document.querySelectorAll('button')].find((b) => [b.textContent, b.dataset.tip].includes(${JSON.stringify(label)}) && b.offsetParent); if (!b) throw new Error('no button ' + ${JSON.stringify(label)}); b.click(); })()`); }
  async state() { return this.js(`({ room: cad.room.room, mode: cad.room.mode, host: cad.room.standing.host, lost: cad.room.lost, shown: cad.s.shown, solid: cad.s.solid, log: cad.merger.log.hash, n: cad.merger.log.size, ids: [...cad.merger.log.ops.keys()], features: cad.merger.result().design.features.length, waiting: cad.s.waiting,
    line: cad.room.line?.state ?? null, status: document.getElementById('state').textContent, kept: document.getElementById('kept').textContent, card: document.getElementById('card').hidden ? null : [document.getElementById('card-title').textContent, document.getElementById('card-text').textContent, ...[...document.querySelectorAll('#card-buttons button')].map((b) => b.textContent)],
    messages: [...document.querySelectorAll('#messages li')].map((x) => x.firstChild.textContent), people: [...document.querySelectorAll('#people li')].map((x) => x.textContent) })`); }
  /** Real mouse and keys, through the browser. */
  async press(selector) { const [x, y] = await this.js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); return this.pressAt(x, y); }
  async pressAt(x, y) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }); await sleep(60); }
  async key(key, { modifiers = 0, commands = [] } = {}) {
    const letter = key.length === 1, named = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ' ': 32 }[key], code = letter && /[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : key === ' ' ? 'Space' : named ? key : '', vk = named ?? (letter && /[a-z0-9]/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0), text = modifiers & 6 ? undefined : key === 'Enter' ? '\r' : letter ? key : undefined;
    await this.page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers, text, commands }); await this.page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
  }
  async write(text, { enter = true, gap = 0 } = {}) { await this.press('#chat-text'); for (const c of text) { await this.key(c); if (gap) await sleep(gap); } const there = await this.js('document.getElementById("chat-text").value'); if (!there.endsWith(text)) throw new Error(`${this.name} wrote "${text}", the field has "${there}"`); if (enter) await this.key('Enter'); }
  /** The log, and what the page shows of it: each message with the name that stands over it, and the small lines between them. */
  said() { return this.js(`(() => { let name = null; const all = [...document.querySelectorAll('#chat-list li')].map((li) => { if (li.className.includes('event')) { name = null; return ['', li.textContent]; } const b = li.firstChild; if (!b.hidden) name = [b.children[1].textContent, b.children[2]?.textContent].filter(Boolean).join(' '); return [li.dataset.id, li.lastChild.textContent, name]; }); return { log: cad.chat.log.all().map((m) => [m.id, m.text]), shown: all.filter((x) => x[0]), events: all.filter((x) => !x[0]).map((x) => x[1]), all: all.map((x) => (x[0] ? x[2] + ': ' + x[1] : x[1])) }; })()`); }
  /** Changes a text in the panel as a person does: click on it, write, Enter. `box`: #name or #title. */
  async rename(box, text, { enter = true } = {}) { await this.until('the pen', `!document.querySelector('${box} button').disabled`, 3000); await sleep(100); await this.press(`${box} button`); await this.until('the field', `document.activeElement === document.querySelector('${box} input')`, 3000); for (const c of text) await this.key(c); if (enter) await this.key('Enter'); }
  async collect() { if (!this.page) return; const more = await this.js('cad.events.splice(0)', 8000).catch(() => []); this.events.push(...(more ?? [])); this.refused = await this.js('cad.refused()', 5000).catch(() => this.refused ?? []); }
  /** Another window of this person's browser, in the same room. `copy`: a duplicated tab. In the records it is "Ada'". */
  async window({ copy = false, room = null } = {}) {
    const w = new Person(this.run, this.name, this.opts); w.as = this.as ?? this.name; w.name = w.as + "'".repeat(++this.windows || (this.windows = 1)); w.browser = this.browser; this.browser.tabs++; this.run.people.push(w);
    w.page = await this.page.another(`${PAGE}?${new URLSearchParams({ test: '1', as: w.as, ...this.opts })}#${room ?? (await this.js('cad.room.room'))}`, { copy, prepare: async (send) => { await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 813, deviceScaleFactor: 1, mobile: false }); } });
    await w.until('the other window', 'cad.room?.mode === "live" && cad.s?.shown && cad.s.shown === cad.merger.result().set', 40_000); return w;
  }
  /** Closes the tab, as a person does, and only then, when it was the last one, the browser: jsflow has to hear that somebody left, or it counts the room for a while longer. */
  async close() { await this.collect(); if (this.page) { await Promise.race([this.page.send('Page.close'), sleep(1500)]); await sleep(700); if (--this.browser.tabs < 1) await this.page.close(); } this.page = null; }
  async crash() { await this.collect(); await this.page.crash(); this.page = null; }
  async shoot(name) { const r = await this.page.send('Page.captureScreenshot', { format: 'png' }); await writeFile(join(OUT, `${name}.png`), Buffer.from(r.data, 'base64')); }
}

class Run {
  constructor(name) { Object.assign(this, { name, people: [], worst: 0, compared: 0, since: new Map(), notes: [], checks: [], samples: [], finals: [], rows: {}, chats: [], quiet: false }); }
  async join(name, opts = {}, how = {}) { const p = new Person(this, name, opts); this.people.push(p); await p.come(how); return p; }
  get here() { return this.people.filter((p) => p.page); }
  check(what, ok, detail = '') { this.checks.push({ what, ok: Boolean(ok), detail: String(detail).slice(0, 900) }); console.log(`   ${ok ? 'ok  ' : 'FAIL'} ${what}${detail === '' ? '' : ': ' + String(detail).slice(0, 260)}`); }
  say(text) { this.notes.push(text); console.log('   ' + text); }
  watch() {
    this.watching = true;
    this.watcher = (async () => { while (this.watching) {
      const was = this.since; this.since = new Map(); const now = Date.now(), ps = this.here, xs = await Promise.all(ps.map((p) => p.js('({ room: cad.room.room, shown: cad.s.shown, solid: cad.s.solid })', 20_000).catch(() => null)));
      this.samples.push([now, Object.fromEntries(ps.map((p, i) => [p.name, xs[i] && [xs[i].room, xs[i].shown, xs[i].solid]]))]);
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = xs[i], b = xs[j]; if (!a?.shown || !b?.shown || a.room !== b.room || a.shown !== b.shown) continue; this.compared++;
        if (a.solid === b.solid) continue; const key = ps[i].name + '-' + ps[j].name; this.since.set(key, was.get(key) ?? now); this.worst = Math.max(this.worst, now - this.since.get(key) + 250);
      }
      await sleep(250);
    } })();
  }
  async calm(ps = this.here, limit = 25_000) { const ms = limit * SLOW, t = Date.now(); while (Date.now() - t < ms) { const xs = await Promise.all(ps.map((p) => p.state().catch(() => null))); if (xs.every((x) => x && x.log === xs[0].log && x.shown === x.log && x.waiting === 0)) return Date.now() - t; await sleep(100); } return null; }
  async same(label, ps = this.here) {
    const took = await this.calm(ps), xs = await Promise.all(ps.map((p) => p.state()));
    this.check(`${label}: everybody has every edit`, took !== null, took === null ? JSON.stringify(xs.map((x) => [x.n, x.features, x.waiting, x.mode, x.line])) : `${took} ms after the last one`);
    if (took !== null) this.check(`${label}: the same part to the last bit`, new Set(xs.map((x) => x.solid)).size === 1, `${xs[0].features} features, ${ps.length} people`);
    return xs;
  }
  /** Everybody writes a message now and then until the plan is over: the chat must not disturb the part. */
  talk() { if (!CHATTER || this.quiet) return; let k = 0; this.talking = (async () => { while (!this.over && !this.quiet) { for (const w of this.here) { const n = k++; if (this.renames !== undefined && n % 5 === 4) { this.renames++; await w.js(`(() => { document.querySelector('#name button').click(); const f = document.querySelector('#name input'); f.value = ${JSON.stringify(`${w.name} ${n}`)}; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`, 5000).catch(() => {}); } await w.js(`cad.chat.send(${JSON.stringify(`${w.name} says ${n}`)}) && 1`, 5000).catch(() => {}); await sleep(120 + Math.random() * 200); } await sleep(20); } })(); }
  /** The same chat for all of these people: every message once, one order, and the page shows what the log has. */
  async sameChat(label, ps = this.here) {
    this.quiet = true; await this.talking; const t = Date.now(); let xs;
    for (;;) { xs = await Promise.all(ps.map((w) => w.said())); if (xs.every((x) => JSON.stringify(x.log) === JSON.stringify(xs[0].log) && x.shown.length === x.log.length)) break; if (Date.now() - t > 15_000) break; await sleep(150); }
    if (this.renames) { await sleep(1200); xs = await Promise.all(ps.map((w) => w.said())); }
    const n = xs[0].log.length, names = new Set(xs.map((x) => JSON.stringify(x.shown.map((m) => m[2])))).size === 1, all = xs.every((x) => JSON.stringify(x.log) === JSON.stringify(xs[0].log)), once = xs.every((x) => new Set(x.log.map((m) => m[0])).size === x.log.length), shown = xs.every((x) => JSON.stringify(x.shown.map((m) => m.slice(0, 2))) === JSON.stringify(x.log));
    this.chats.push({ label, people: ps.map((w) => w.name), pages: xs });
    this.check(`${label}: the same chat for everybody, every message once, in one order, under the same names`, all && once && shown && names && n > 0, `${xs.map((x) => x.log.length).join(', ')} messages${all ? '' : ', not the same'}${once ? '' : ', some twice'}${shown ? '' : ', the page shows something else'}${names ? '' : ', the names differ'}${this.renames ? `, ${this.renames} new names meanwhile` : ''}`); return xs[0].log;
  }
  /** Every edit made in this room has to be in the log of these people. */
  async nothingLost(label, ps = this.here, room = null) {
    await Promise.all(this.here.map((p) => p.collect())); const xs = await Promise.all(ps.map((p) => p.state())), at = room ?? xs[0].room;
    const made = this.people.flatMap((p) => { let r = null; return p.events.flatMap((e) => { if (e.type === 'ready') r = e.room; return e.type === 'edit' && (e.room ?? r ?? at) === at ? [e.id] : []; }); });
    const missing = xs.flatMap((x, i) => made.filter((id) => !x.ids.includes(id)).map((id) => `${ps[i].name} lacks ${id}`)); this.check(`${label}: nobody lost an edit`, !missing.length, missing.length ? missing.slice(0, 5).join(', ') : `${made.length} edits`);
  }
  latency() {
    const out = [];
    for (const p of this.people) { let acted = null; for (const e of p.events) { if (e.type === 'acted') acted = e.t; if (e.type === 'edit' && acted) { for (const o of this.people) if (o !== p) { const s = o.events.find((x) => x.type === 'shown' && x.fresh?.includes(e.id)); if (s && o.events.some((x) => x.type === 'ready' && x.t < acted)) out.push(s.t - acted); } acted = null; } } }
    return out;
  }
  async finish() {
    this.over = true; this.watching = false; await Promise.race([this.watcher, sleep(10_000)]); await Promise.all(this.here.map((p) => p.collect()));
    this.finals = await Promise.all(this.here.map(async (p) => ({ name: p.name, ...(await p.js(`(async () => ({ room: cad.room.room, mode: cad.room.mode, host: cad.room.standing.host, shown: cad.s.shown, solid: cad.s.solid, log: cad.merger.log.hash, ids: [...cad.merger.log.ops.keys()].sort(), design: cad.merger.result().design, measured: (await cad.app.request('document.inspect', { measure: true })).bodies, shelf: cad.shelf() }))()`, 15_000).catch((e) => ({ failed: String(e.message) }))) })));
    if (this.name === 'full') this.refusedOnPurpose = true;
    const trouble = this.people.flatMap((p) => p.events.filter((e) => ['trouble', 'pageError', ...(this.refusedOnPurpose ? [] : ['refused'])].includes(e.type)).map((e) => `${p.name}: ${e.type} ${e.code ?? ''} ${e.text ?? ''}`));
    if (!this.expectsApart) { this.check(`no difference stood longer than ${STANDING_MS / 1000} s`, this.worst <= STANDING_MS, `longest ${this.worst} ms, ${this.compared} comparisons`); this.check('no page reported another part', !this.people.some((p) => p.events.some((e) => e.type === 'differs'))); }
    this.check('no errors in the pages, and jsflow refused nobody', !trouble.length, [...new Set(trouble)].slice(0, 4).join(' | '));
    await Promise.all(this.people.map(async (p) => { await p.close().catch(() => {}); if (p.profile) await rm(p.profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}); }));
    const l = this.latency(); if (l.length) this.say(`from one screen to another: median ${mid(l)} ms, 95% within ${mid(l, 0.95)} ms, longest ${Math.max(...l)} ms (n=${l.length})`);
    return { plan: this.name, ok: this.checks.every((c) => c.ok), checks: this.checks, notes: this.notes, rows: this.rows, chats: this.chats, latency: l, worstDifferenceMs: this.worst, compared: this.compared, finals: this.finals, samples: this.samples, people: this.people.map((p) => ({ name: p.name, opts: p.opts, refused: p.refused ?? [], logs: p.logs.map((x) => x.split('/').pop()), events: p.events })) };
  }
}

const p = (name, v) => cmd('parameters.change', { name, expression: `${v} mm` }), hole = (x, y, d = 3) => cmd('solid.hole', { position: [x, y, 0], diameter: d, depth: 10 });
let spot = 0; const drill = (d) => { const i = spot++; return hole(-20 + (i % 5) * 9, -14 + (Math.floor(i / 5) % 4) * 9, d); };       // in the floor of the box
/** The room, for others to come to: so the part is shared first, as with the button. */
const roomOf = (x) => x.js('(cad.room.share?.(), cad.room.room)');
/** Ada makes a part, the others come by its link. */
const begin = async (run, names, opts = {}) => { spot = 0; const a = await run.join(names[0], opts, { wait: 'live' }), room = await roomOf(a), rest = []; for (const n of names.slice(1)) rest.push(await run.join(n, opts, { room, wait: 'live' })); await run.calm(); run.watch(); run.talk(); return [a, ...rest]; };
const turn = (who, name, v) => who.act(p(name, v));
const looks = (x) => `${x.mode}${x.host ? ' (host)' : ''}, ${x.features} features`;

const PLANS = {
  async two(run) {
    run.renames = 0; const [a, b] = await begin(run, ['Ada', 'Bo']);
    const x = await b.state(); run.check('Bo is a guest and can work', x.mode === 'live' && !x.host, looks(x)); run.check('each sees the other', x.people.length === 2 && x.people.some((t) => /^Ada.*has the part/.test(t)), x.people.join(' | '));
    for (const [who, n, v] of [[a, 'board_w', 65], [b, 'height', 30], [a, 'wall', 2.5], [b, 'board_w', 70]]) { await turn(who, n, v); await sleep(1800); }
    for (let i = 0; i < 6; i++) { await (i % 2 ? a : b).act(drill(2 + (i % 3))); await sleep(900); }
    await run.same('one after the other');
    await Promise.all([a, b].map(async (w, k) => { for (let i = 0; i < 5; i++) { await (i % 2 ? turn(w, k ? 'height' : 'board_w', (k ? 30 : 70) + 5 * (i % 4)) : w.act(drill(2 + k))); await sleep(200 + Math.random() * 500); } }));
    await run.same('both at once'); await run.nothingLost('two'); await run.sameChat('two');
    // A pointer, and how it goes: on the part, then beside it.
    const move = (x, y) => b.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }), mark = () => a.js('(() => { const e = document.querySelector("#marks .mark3:not([hidden]):not(.ring)"), m = e && /translate3d\\(([-\\d.]+)px, ([-\\d.]+)px/.exec(e.style.transform); return e && { x: +m[1], y: +m[2], left: +(/opacity\\(([\\d.]+)/.exec(e.style.filter)?.[1] ?? 1) }; })()'); await move(690, 330); await move(695, 330); await sleep(1200);
    const hit = (await b.app('ui.pick', { pixels: [[695, 330]], edges: false })).hits[0]?.point, m = await mark(), [at] = hit ? await a.app('ui.worldToScreen', { points: [hit] }) : [null]; run.check('Bo points at the part: Ada sees his pointer on that spot', m && at && Math.hypot(m.x - at[0], m.y - at[1]) <= 2, m && at ? `${Math.hypot(m.x - at[0], m.y - at[1]).toFixed(2)} pixels` : 'no pointer'); await move(330, 590); const t = Date.now(), seen = []; let gone = null; while (Date.now() - t < 5000 && gone === null) { const k = await mark(); if (k) seen.push(k.left); else gone = Date.now() - t; await sleep(40); } run.check('beside the part it fades out', gone >= 1200 && gone <= 2400 && seen.every((v, i) => !i || v <= seen[i - 1] + 1e-3), `gone after ${gone} ms, ${seen.length} looks`);
  },
  /** Must be found. If it is not, none of the others counts. */
  async control(run) {
    run.expectsApart = true; run.renames = 0; const a = await run.join('Ada', {}, { wait: 'live' }), b = await run.join('Eve', { spoil: '1' }, { room: await roomOf(a), wait: 'live' }); run.watch(); run.talk(); await sleep(1500); const t = Date.now(); await turn(a, 'height', 30); let seen = null;
    while (Date.now() - t < 15_000 && seen === null) { await sleep(150); const [x, y] = [await a.state(), await b.state()]; if (x.messages.some((m) => /not the same as Eve/.test(m)) && y.messages.some((m) => /not the same as Ada/.test(m))) seen = Date.now() - t; }
    run.check('a secretly different part is found and told on both sides within 6 s', seen !== null && seen <= STANDING_MS, seen === null ? 'never' : `${seen} ms after an edit`); await sleep(1500); run.check('the measurement from outside sees it too', run.worst > 1000, `${run.worst} ms so far`);
  },
  async four(run) {
    run.renames = 0; const ps = await begin(run, ['Ada', 'Bo', 'Cy', 'Di']);
    await Promise.all(ps.map(async (w, k) => { for (let i = 0; i < 5; i++) { await (i % 2 ? turn(w, ['board_w', 'height', 'wall', 'board_w'][k], [70, 35, 2.5, 75][k] + i) : w.act(drill(2 + (k % 3)))); await sleep(600 + Math.random() * 1500); } }));
    await run.same('four at once'); await run.nothingLost('four'); await run.sameChat('four');
  },
  // ---- who keeps the part: each row of the table in docs/how-it-works.md
  async hostReturns(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']), room = await roomOf(a); await a.act(drill(3)); await run.calm(); await a.close(); await sleep(1500);
    await b.act(drill(4)); await turn(b, 'height', 35); let x = await b.state(); run.check('Bo goes on without the host', x.mode === 'live' && /Ada has the part/.test(x.kept), `${looks(x)}; ${x.status}; ${x.kept}`);
    await a.come({ room, wait: 'live' }); const [y] = await run.same('Ada is back'); run.check('Ada is still the host', y.host, looks(y)); await a.until('the message', 'document.getElementById("messages").textContent.includes("While you were away: 2 changes by Bo")').catch(() => {}); y.messages = (await a.state()).messages; run.check('and is told what came in', /While you were away: 2 changes by Bo/.test(y.messages.join()), y.messages.join(' | ')); await run.nothingLost('host away'); await run.sameChat('host away');
    run.rows['host closes and returns'] = { host: looks(y), guest: looks(x), lost: 0 };
  },
  async hostCrashes(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']), room = await roomOf(a); await a.act(drill(3)); await sleep(600); await run.calm(); await a.app('ui.start', { command: 'solid.fillet' }); await sleep(300); await a.crash();
    await b.act(drill(4)); await b.act(drill(5)); await sleep(500); const n = (await b.state()).features; await b.close();
    await a.come({ room, wait: 'live' }); await sleep(3500); let x = await a.state(); run.check('Ada has what was there at the crash, and can work', x.mode === 'live' && x.features === n - 2, looks(x)); run.check('and is told that Bo was still there', /Bo was still here when you left/.test(x.messages.join()), x.messages.join(' | ')); const alone = looks(x);
    await a.act(drill(2)); await b.come({ room, wait: 'live' }); const [y, z] = await run.same('Bo opens the link again'); run.check('Bo\'s two holes are in the part now', y.features === n + 1, looks(y)); await run.nothingLost('host crash'); await run.sameChat('host crash');
    run.rows['host crashes, guest goes on and leaves, host returns alone'] = { host: alone, 'when the guest is back': looks(y), guest: looks(z), lost: 0 };
  },
  async hostGone(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']), room = await roomOf(a); await a.close(); await sleep(500); await b.act(drill(4)); await sleep(500); const last = await b.state(); await b.close();
    await b.come({ room, wait: 'look' }); await b.until('the choice', '[...document.querySelectorAll("#card-buttons button")].length === 2'); let x = await b.state(); run.check('Bo sees the last version, read-only, with two buttons', x.mode === 'look' && x.solid === last.solid && x.card?.[2] === 'Wait for Ada' && x.card?.[3] === 'Make my own copy', x.card?.join(' | ')); await b.shoot('look');
    // Trying to change it with the mouse and the keyboard: nothing may happen.
    const at = await b.app('ui.at', { world: [0, 0, 20] }), [mx, my] = Array.isArray(at) ? at : [at.x, at.y], camera = JSON.stringify((await b.app('ui.inspect')).camera), mouse = (type, more = {}) => b.page.send('Input.dispatchMouseEvent', { type, x: mx, y: my, button: 'left', clickCount: 1, ...more });
    for (const [kx, ky] of [[312, 60], [375, 60], [mx, my]]) { await mouse('mousePressed', { x: kx, y: ky }); await mouse('mouseReleased', { x: kx, y: ky }); } await b.page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }); await sleep(600);
    const ui = await b.app('ui.inspect'), y = await b.state(); run.check('clicks and keys change nothing', !ui.dialog && y.n === x.n && y.solid === x.solid, `${y.n} edits, dialog ${ui.dialog?.command ?? 'none'}`);
    await mouse('mousePressed'); await mouse('mouseMoved', { x: mx + 60, y: my + 20, buttons: 1 }); await mouse('mouseReleased', { x: mx + 60, y: my + 20 }); await sleep(300); run.check('but the part can be turned', JSON.stringify((await b.app('ui.inspect')).camera) !== camera);
    run.rows['host never returns, guest comes back'] = { guest: looks(x), card: x.card, lost: 0 };
    await b.click('Make my own copy'); await b.until('a new room', `cad.room && cad.room.room !== ${JSON.stringify(room)} && cad.room.mode === 'live' && cad.s.shown`); const z = await b.state(); run.check('the copy is a new room with the same part, and Bo is its host', z.host && z.room !== room && z.features === last.features && z.solid === last.solid, looks(z));
    await b.act(drill(5)); await a.come({ room, wait: 'live' }); await sleep(3000); const w = await a.state(); run.check('Ada\'s room knows nothing of the copy', w.features === last.features - 1 && !w.people.some((t) => /^Bo/.test(t)), `${looks(w)}; ${w.people.join(' | ')}`); run.rows['guest makes a copy'] = { copy: looks(z), 'the host\'s part': looks(w) };
  },
  async guestOffline(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']); await b.js('cad.room.disconnect()'); await b.act(drill(4)); await turn(b, 'height', 40); await a.act(drill(3)); await turn(a, 'board_w', 75); const x = await b.state(); run.check('without a connection Bo can go on', x.mode === 'live', `${looks(x)}; ${x.status}`);
    await sleep(1500); await b.js('cad.room.connect()'); const [y, z] = await run.same('Bo is back'); const d = await a.js('Object.fromEntries(cad.merger.result().design.params.map((p) => [p.name, p.expr]))'); run.check('both sides\' work is there', d.height === '40 mm' && d.board_w === '75 mm', `${d.height}, ${d.board_w}`); await run.nothingLost('offline'); await run.sameChat('offline'); run.check('and nobody is warned for nothing', !z.messages.length, z.messages.join(' | ')); run.rows['guest works offline and returns'] = { host: looks(y), guest: looks(z), lost: 0 };
  },
  async nextDay(run) {
    const a = await run.join('Ada', {}, { wait: 'live' }), room = await roomOf(a); await a.act(drill(3)); await sleep(400); await a.close();
    const c = await run.join('Cy', {}, { room }); await c.until('the card', 'document.getElementById("card-title").textContent === "This part is not here yet"'); const x = await c.state(); run.check('a new guest is told that the part is not here, and cannot make a second one by accident', x.mode === 'nothing' && x.n === 0, x.card?.join(' | ')); await c.shoot('not-here');
    await a.come({ room, wait: 'live' }); const t = await c.until('the part', 'cad.room.mode === "live" && cad.s.solid && document.getElementById("card").hidden'); run.watch(); const [y, z] = await run.same('the host comes'); run.check('Cy can work as soon as Ada is there', z.mode === 'live', looks(z)); run.rows['a new guest opens the link the next day'] = { guest: looks(x), card: x.card, 'when the host comes': looks(z), lost: 0 }; await run.nothingLost('next day');
  },
  async secondComputer(run) {
    const a = await run.join('Ada', {}, { wait: 'live' }), room = await roomOf(a); await a.until('to be in the room', 'cad.room.line', 10_000); // closed a moment earlier, nobody would tell jsflow that Ada is gone
    await a.close(); const s = new Person(run, 'Ada2'); run.people.push(s); await s.come({ room }); await s.until('the card', 'document.getElementById("card-title").textContent === "This part is not here yet"'); const x = await s.state();
    run.check('on a second computer the host is a guest like any other', !x.host && x.mode === 'nothing', x.card?.join(' | ')); await a.come({ room, wait: 'live' }); await s.until('the part', 'cad.room.mode === "live"'); const [, z] = await run.same('the first computer is there'); run.rows['host on a second computer'] = { host: looks(x), 'when the first is open': looks(z), lost: 0 };
  },
  async cleared(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']), room = await roomOf(a); await a.act(drill(3)); await run.calm(); await b.close(); await a.collect();
    await a.js('cad.room.disconnect()'); await a.page.send('Page.navigate', { url: 'about:blank' }); await sleep(400); const origin = new URL(PAGE).origin; await a.page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }); await a.close();
    await a.come({ room }); await a.until('the card', 'document.getElementById("card-title").textContent === "This part is not here yet"'); const x = await a.state(); run.check('the host has nothing any more and is a guest', !x.host && x.n === 0, x.card?.join(' | '));
    await b.come({ room, wait: 'look' }); await a.until('Bo\'s safety copy', 'cad.room.mode === "look" && cad.merger.result().design.features.length === 22', 25_000); const [y, z] = await run.same('Bo comes with the safety copy'); run.check('both see it, neither works in the old room', y.mode === 'look' && z.mode === 'look', `${looks(y)}; ${looks(z)}`);
    await a.until('the choice', '[...document.querySelectorAll("#card-buttons button")].length === 2'); await a.click('Make my own copy'); await a.until('a new room', `cad.room && cad.room.room !== ${JSON.stringify(room)} && cad.room.mode === 'live' && cad.s.shown`); const w = await a.state(); run.check('Ada goes on in a copy', w.host && w.features === 22, looks(w)); run.rows['host\'s storage cleared'] = { host: looks(x), 'when a guest comes': looks(y), guest: looks(z), 'the host\'s own copy': looks(w), lost: 0 };
  },
  async lostCopy(run) {
    const [a, b] = await begin(run, ['Ada', 'Bo']), room = await roomOf(a); await run.calm(); await b.close(); await a.collect(); await a.js('cad.room.disconnect()'); await a.page.send('Page.navigate', { url: new URL('LICENSES.txt', PAGE).href }); await sleep(500);
    await a.js('new Promise((ok) => { const r = indexedDB.deleteDatabase("collaborative-cad-part-" + ' + JSON.stringify(room) + '); r.onsuccess = r.onerror = r.onblocked = () => ok(); })'); await a.close(); await a.come({ room }); await a.until('the card', 'document.getElementById("card-title").textContent === "This browser no longer has your part"'); const x = await a.state(); run.check('the host is told, instead of getting an empty part', x.host && x.lost && x.mode === 'nothing', x.card?.join(' | '));
    await b.come({ room }); await a.until('the part', 'cad.room.mode === "live"', 25_000); await b.until('to work', 'cad.room.mode === "live"', 25_000); await run.same('Bo\'s safety copy brings it back'); run.rows['only the part is gone from the host\'s browser'] = { host: looks(x), 'when a guest comes': looks(await a.state()), lost: 0 };
  },
  // ---- the page itself
  /** A part that has not been shared takes no room. Sharing it carries everything made so far to the first guest. */
  async alone(run) {
    run.quiet = true; const page = (w) => w.js('({ hash: location.hash, wanted: Boolean(cad.room.wanted), line: cad.room.line?.state ?? null, tries: cad.events.filter((e) => ["line", "refused"].includes(e.type)).length })'), title = (t) => `document.getElementById("card-title").textContent === ${JSON.stringify(t)} && !document.getElementById("card").hidden`;
    const a = await run.join('Ada', {}, { wait: 'live' }), room = await a.js('cad.room.room'); await a.act(drill(3)); await turn(a, 'height', 40); await sleep(5000); let x = await a.state(), y = await page(a);
    run.check('alone, the page does not even try to join a room, and does not complain', !y.wanted && !y.line && !y.tries && x.status === '' && !x.messages.length, `${JSON.stringify(y).replace(room, '<room>')} [${x.status}] ${x.messages.join(' | ')}`);
    run.check('the address and the panel say that it is not shared', y.hash === '#unshared/' + room && /nobody else can see it until you share it/.test(x.kept), x.kept); await a.shoot('alone');
    // Somebody gets the address from the address bar instead of the link: jsflow says from outside that nobody is there.
    const c = await run.join('Cy', {}, { room: 'unshared/' + room }); await c.until('the card', title('This part has not been shared yet'), 25_000); const z = await c.state(); run.check('who gets that address is told what is missing', z.mode === 'nothing' && z.n === 0, z.card?.join(' | ')); await c.shoot('alone-guest');
    const there = await c.js('cad.room.line?.peersAtJoin ?? null'); run.check('and jsflow knows of nobody in that room', there?.present === 0, JSON.stringify(there));
    await a.collect(); await a.js('void (window.cad = null)'); await a.page.send('Page.reload'); await sleep(500); await a.until('to be back', 'cad.room?.mode === "live" && cad.s?.shown', 40_000); await sleep(3000); const again = await a.state(); y = await page(a); run.check('after a reload the part is there and still not in a room', again.features === x.features && !y.wanted && !y.tries && y.hash === '#unshared/' + room, looks(again));
    await a.act(drill(4)); await a.click('Share this part'); await a.until('the link in the address bar', `location.hash === ${JSON.stringify('#' + room)}`, 3000); await a.click('Close'); run.watch();
    await c.until('the part', 'cad.room.mode === "live" && document.getElementById("card").hidden'); const [p1, p2] = await run.same('shared', [a, c]); run.check('the first guest has all that was made before', p2.features === x.features + 1 && p1.solid === p2.solid && !p2.host, looks(p2)); run.check('and the link in the address bar', (await page(c)).hash === '#' + room);
    await c.act(drill(5)); await a.act(drill(5)); await run.same('and both work on', [a, c]); await run.nothingLost('alone', [a, c], room);
    await a.close(); await a.come({ room: 'unshared/' + room, wait: 'live' }); await a.until('to be in the room', 'cad.room.line', 10_000); run.check('an old address of a part that has been shared since still opens it, in its room', (await page(a)).hash === '#' + room); await run.same('Ada is back', [a, c]); await c.close(); await a.close();
    // Two windows of one browser with the same part: one part, although it is not shared.
    const e = await run.join('Eve', {}, { wait: 'live' }), own = await e.js('cad.room.room'); await e.act(drill(3)); const e2 = await e.window({ room: 'unshared/' + own }); await e.act(drill(4)); await e2.act(drill(5)); const [w1, w2] = await run.same('two windows of one browser', [e, e2]); run.check('both show both\'s work, and it is still not shared', w1.features === w2.features && w2.features === 24 && (await page(e)).hash === '#unshared/' + own && (await page(e2)).hash === '#unshared/' + own, `${looks(w1)}; ${looks(w2)}`);
  },
  /** A start that does not go on says so, names the step, and "Try again" begins once more. The first visit in Safari: first-visit.js. */
  async stands(run) {
    run.quiet = true; const cover = (w) => w.js('({ shown: !document.getElementById("load").hidden, text: document.getElementById("load-text").textContent, again: !document.getElementById("load-again").hidden, shared: document.getElementById("load-shared").hidden ? null : document.getElementById("load-shared").textContent })');
    const a = await run.join('Ada', {}, { wait: null, block: ['*/program-*.bin'] }); await a.page.run('new Promise((ok) => { const i = setInterval(() => { if (!document.getElementById("load-again").hidden) { clearInterval(i); ok(1); } }, 50); })', 20_000); const x = await cover(a);
    run.check('the program does not come: said, with the step, and a button', x.shown && x.again && /^The CAD program did not start\. It stopped at step 1 of 5, loading the CAD program: /.test(x.text), x.text); run.check('nothing about others in a room, because this address has none', x.shared === null); await a.shoot('stands');
    await a.page.send('Network.setBlockedURLs', { urls: [] }); await a.page.run('void setTimeout(() => document.getElementById("load-again").click(), 50)'); await sleep(500); await a.until('the part', 'cad.room?.mode === "live" && cad.s?.shown', 60_000); const y = await cover(a); run.check('"Try again" begins once more, and the part is there', !y.shown && !y.again);
  },
  /** What others see of a person tells them nothing about other rooms: neither the person's number nor the window's. In one room both stay the same. */
  async numbers(run) {
    run.quiet = true; const mine = (w) => w.js('[cad.me.id, cad.me.window]'), a = await run.join('Ada', {}, { wait: 'live' }), first = await a.js('cad.room.room'), one = await mine(a); await a.act(drill(3)); await a.until('the edit', 'cad.merger.log.size === 2');
    await a.collect(); await a.js('void (window.cad = null)'); await a.page.send('Page.reload'); await sleep(500); await a.until('to be back', 'cad.room?.mode === "live" && cad.s?.shown', 40_000); run.check('the same after a reload', JSON.stringify(await mine(a)) === JSON.stringify(one)); const n = (await a.state()).features;
    await a.js('cad.undo().then(() => 1)'); await a.until('Undo', `cad.merger.result().design.features.length === ${n - 1}`); run.check('so Undo still takes back what was done before it', true);
    await a.click('List browser local parts'); await sleep(200); await a.click('Start a new part'); await a.until('another room', `cad.room && cad.room.room !== ${JSON.stringify(first)} && cad.room.mode === 'live' && cad.s.shown`); const two = await mine(a);
    run.check('in another room, in the same tab, both are others', one.every((x) => !two.includes(x)) && two.every((x) => /^[\w-]{14,22}$/.test(x)), 'two numbers in each room, none twice'); const kept = await a.js('JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])');
    run.say(`kept outside the parts: ${await a.js('[...Object.keys(localStorage), ...Object.keys(sessionStorage).map((k) => k + " (this tab)")].sort().join(", ")')}; databases: ${await a.js('indexedDB.databases().then((l) => l.map((d) => d.name.replace(/part-.*/, "part-<room>")).sort().join(", "))')}; caches: ${await a.js('caches.keys().then((k) => k.join(", "))')}`);
    run.check('the number of the tab itself is not what others see', !JSON.parse(kept)[1].some(([k, v]) => /-window$/.test(k) && [...one, ...two].includes(v)));
  },
  /** A shared link pasted into a window where the page is open already, and a shared part from the list: the line about the IP address comes before the page joins, as on a visit. */
  async pasted(run) {
    run.quiet = true; const [a, b] = [await run.join('Ada', {}, { wait: 'live' }), await run.join('Bo', {}, { wait: 'live' })], room = await roomOf(a), own = await b.js('cad.room.room'); await a.until('to be in the room', 'cad.room.line', 10_000);
    const into = async (w, hash, what, text) => {
      await w.collect(); await w.js(`(window.cad = null, location.hash = ${JSON.stringify(hash)}, 1)`);
      const seen = await w.page.run('new Promise((ok) => { const i = setInterval(() => { const e = document.getElementById("load-shared"); if (e && !e.hidden && e.offsetParent) { clearInterval(i); ok({ text: e.textContent, joined: Boolean(window.cad?.room?.line) }); } }, 5); setTimeout(() => ok(null), 15000); })', 20_000).catch(() => null)
        ?? await w.page.run('({ text: document.getElementById("load-shared").textContent, hidden: document.getElementById("load-shared").hidden, joined: Boolean(window.cad?.room?.line) })');
      run.check(what, seen && !seen.joined && !seen.hidden && seen.text.startsWith(text), JSON.stringify(seen)); await w.until('the part', `cad.room?.room === ${JSON.stringify(room)} && cad.room.mode === 'live' && cad.s.shown`, 60_000);
    };
    await into(b, '#' + room, 'a link pasted into an open window', 'This opens a part that somebody shared. Others in the room can see your IP address.'); await run.same('and Bo has the part');
    await b.js(`(location.hash = ${JSON.stringify('#' + own)}, 1)`); await b.until('his own part', `cad.room?.room === ${JSON.stringify(own)} && cad.s?.shown`); run.check('his own part, not shared: opened at once, without a room and without the line', await b.js('document.getElementById("load").hidden && !cad.room.line && !cad.room.wanted'));
    await into(b, '#' + room, 'back to the shared one from there', 'This opens a part that somebody shared. '); await run.same('and once more', [a, b]);
  },
  /**
   * Five minutes of work for two, with every connection written down: `relayed` through jsflow's relay only (needs a service that has one),
   * `direct` as it comes. For comparing the two, and for seeing whether a link that works is set up again and again.
   */
  async relayed(run, only = true) {
    run.quiet = true; const spy = `window.__links = []; window.__pcs = []; { const note = (...x) => window.__links.push([Date.now(), ...x]), R = RTCPeerConnection, set = (c) => (${only} ? { ...c, iceTransportPolicy: 'relay' } : c);
      window.RTCPeerConnection = class extends R { constructor(c) { super(set(c)); const i = window.__pcs.push(this); note('connection', i, 'new');
        this.addEventListener('icecandidate', (e) => note('connection', i, 'candidate', ...(!e.candidate ? ['end'] : e.candidate.type === 'relay' ? ['relay', e.candidate.relayProtocol, e.candidate.url ?? e.url] : [e.candidate.type]))); for (const [ev, k] of [['icegatheringstatechange', 'iceGatheringState'], ['connectionstatechange', 'connectionState']]) this.addEventListener(ev, () => note('connection', i, k, this[k])); }
        setConfiguration(c) { note('connection', window.__pcs.indexOf(this) + 1, 'setConfiguration'); super.setConfiguration(set(c)); } restartIce() { note('connection', window.__pcs.indexOf(this) + 1, 'restartIce'); super.restartIce(); } close() { note('connection', window.__pcs.indexOf(this) + 1, 'close'); super.close(); } }; }`;
    const a = await run.join('Ada', {}, { wait: 'live', before: spy }), room = await roomOf(a); await a.until('to be in the room', 'cad.room.line', 20_000); const b = await run.join('Bo', {}, { room, wait: 'live', before: spy }), two = [a, b]; await run.calm();
    for (const w of two) await w.js(`(() => { const l = cad.room.line, note = (...x) => window.__links.push([Date.now(), ...x]); for (const e of ['peer', 'path', 'state']) l.on(e, (...x) => note('room', e, ...x.slice(e === 'state' ? 0 : 1).map((y) => (typeof y === 'object' ? JSON.stringify(y) : y)))); note('room', 'path now', l.path(l.peers()[0])); note('room', 'my id', l.id); })()`);
    const path = (w) => w.js('cad.room.line.peers().map((p) => cad.room.line.path(p)).join()'), want = only ? 'relay' : 'direct'; for (let i = 0; i < 40 && !(await Promise.all(two.map(path))).every((x) => x === want); i++) await sleep(500);
    const first = await Promise.all(two.map(path)); run.check(`both reach each other by ${want}`, first.every((x) => x === want), first.join(' | ')); run.watch();
    const began = Date.now(), minutes = Number(arg('minutes', 5)); run.say(`work begins ${new Date(began).toISOString()}`);
    let n = 0, seen = 0, looks = 0; const moving = (async () => { for (let k = 0; Date.now() - began < minutes * 60_000; k++) { const w = two[Math.floor(k / 60) % 2], o = two[1 - Math.floor(k / 60) % 2]; await w.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 560 + 180 * Math.sin(k / 9), y: 400 + 60 * Math.cos(k / 7), button: 'none' }).catch(() => {}); if (k % 60 === 40) { looks++; if (await o.js('document.querySelectorAll("#marks > *").length').catch(() => 0)) seen++; } await sleep(70); } })();
    while (Date.now() - began < minutes * 60_000 - 8000) { const w = two[n % 2]; await w.js(`cad.chat.send('${w.name} says ${n}') && 1`); if (n % 2) await turn(w, 'height', 34 + (n % 9)); else if (n < 40) await w.act(drill(3)); n++; await sleep(10_000); }
    await moving; const over = Date.now(); run.say(`work ends ${new Date(over).toISOString()}`); await run.same(`${minutes} minutes ${want}`, two); await run.nothingLost(want, two); await run.sameChat(want, two); run.check('each sees the pointer of the other', seen >= looks - 1, `${seen} of ${looks} looks`);
    const last = await Promise.all(two.map(path)); run.check(`still by ${want}`, last.every((x) => x === want), last.join(' | '));
    // One of the two, normally the one with the lower id, is ready for newcomers: new connections there are no fault. The other one makes none once its
    // link is up, and on neither side does the link itself change.
    const ids = await Promise.all(two.map((w) => w.js('cad.room.line.id'))), lower = [...ids].sort()[0]; await Promise.all(two.map((w) => w.collect()));
    for (const [k, w] of two.entries()) {
      const l = await w.js('window.__links'), during = l.filter((x) => x[0] >= began && x[0] <= over), s = await w.js(`Promise.all(window.__pcs.filter((p) => p.connectionState === 'connected').map(async (p) => { const r = [...(await p.getStats()).values()], t = r.find((x) => x.type === 'transport'), c = r.find((x) => x.id === t?.selectedCandidatePairId), at = (id) => r.find((x) => x.id === id); return { local: at(c?.localCandidateId)?.candidateType, by: at(c?.localCandidateId)?.relayProtocol ?? null, remote: at(c?.remoteCandidateId)?.candidateType, rtt: Math.round(1000 * c?.currentRoundTripTime), sent: c?.bytesSent, received: c?.bytesReceived }; }))`);
      run.rows[w.name] = { links: l.map(([t, ...x]) => [t - began, ...x]), stats: s }; run.say(`${w.name}: ${JSON.stringify(s)}`);
      run.say(`${w.name}, while they worked: ${during.length ? during.slice(0, 40).map(([t, ...x]) => `${Math.round((t - began) / 1000)} s ${x.join(' ')}`).join('; ') : 'no connection was made, ended or changed'}`);
      const metrics = w.events.filter((e) => e.type === 'metric' && !['rtt'].includes(e.name)).map((e) => [e.t - began, e.name, e.value, e.detail]); run.rows[w.name].id = ids[k]; run.rows[w.name].metrics = metrics;
      const count = {}; for (const [t, name] of metrics) if (t >= 0 && t <= over - began) count[name] = (count[name] ?? 0) + 1; const rounds = during.filter((x) => x.includes('new')).map((x) => Math.round((x[0] - began) / 1000));
      run.say(`${w.name}, ${ids[k] === lower ? 'the lower id, keeps the offer' : 'the higher id'}: new connections at ${rounds.join(', ') || 'no time'} s; the SDK's own words: ${JSON.stringify(count)}`);
      run.check(`${w.name}: the link that works is left alone`, !during.some((x) => x.includes('restartIce') || (x[1] === 'room' && ['peer', 'path', 'state'].includes(x[2]))), `${during.length} notes while they worked`);
      if (ids[k] !== lower) run.check(`${w.name}: no new connections beside it`, !rounds.length, `at ${rounds.join(', ')} s`);
    }
  },
  direct: (run) => PLANS.relayed(run, false),
  /** Bo's network lets no browser through to another, and there is no relay here: that is not an empty room, and it is said. Before that, what the others will see. */
  async cutOff(run) {
    run.quiet = true; const a = await run.join('Ada', {}, { wait: 'live' }), room = await roomOf(a); await a.until('to be in the room', 'cad.room.line', 10_000);
    const b = new Person(run, 'Bo', {}); run.people.push(b);
    await b.come({ room, wait: null, before: 'window.RTCPeerConnection = class extends RTCPeerConnection { constructor(c) { super({ ...c, iceTransportPolicy: "relay" }); } };' });
    const note = await b.page.run('new Promise((ok) => { const i = setInterval(() => { const e = document.getElementById("load-shared"); if (e && !e.hidden) { clearInterval(i); ok({ text: e.textContent, joined: Boolean(window.cad?.room?.line) }); } }, 5); setTimeout(() => ok(null), 15000); })', 20_000);
    run.check('while it loads: others can see the IP address, said before the page joins', note && !note.joined && /^This opens a part that somebody shared\. Others in the room can see your IP address\./.test(note.text), JSON.stringify(note));
    await b.until('the card', 'document.getElementById("card-title").textContent === "The connection does not come through"', 30_000); const x = await b.state(); run.check('somebody is there but cannot be reached: said as such', x.mode === 'nothing' && x.card?.includes('Try again'), x.card?.join(' | ')); run.say(`what jsflow says: ${JSON.stringify(await b.js('cad.room.line?.peersAtJoin ?? null'))}`); await b.shoot('cut-off');
    await a.close(); await b.close();
  },
  async share(run) {
    const a = await run.join('Ada', { ref: 'hn' }, { wait: 'live' }), room = await a.js('cad.room.room'), seen = (id) => a.js(`!document.getElementById('${id}').hidden`); await a.click('Share this part'); await sleep(400); await a.shoot('share');
    run.check('somebody alone is told how to try it', await seen('share-alone')); const home = await a.js(`document.querySelector('#about-dialog a[href*="//jsflow.com"]').href`); run.check('the label Ada came with goes along to jsflow\'s own page', home === 'https://jsflow.com/?ref=hn', home);
    const link = await a.js('document.getElementById("link").textContent'); run.check('the link is this page and a room of 128 random bits', link === `${PAGE}#${room}` && /^[\w-]{22}$/.test(room), link.replace(room, '<room>'));
    // Read from a picture of the screen, as a phone would: the code itself was right once while its colours were not.
    const shot = (await a.page.send('Page.captureScreenshot', { format: 'png' })).data; const read = await a.js(`(async () => { if (!('BarcodeDetector' in window)) return null; const i = new Image(); i.src = 'data:image/png;base64,${shot}'; await i.decode(); return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(i)).map((x) => x.rawValue); })()`);
    run.check('the QR code says the same', read?.[0] === link, read === null ? 'this Chrome cannot read QR codes' : `${read?.length} code read`); await a.click('Close');
    const b = await run.join('Bo', {}, { room: link.split('#')[1], wait: 'live' }); await b.app('ui.start', { command: 'solid.fillet' }); await turn(a, 'height', 35); await turn(a, 'board_w', 70); await sleep(1200); await b.shoot('waiting'); const x = await b.js('document.getElementById("held").textContent'); run.check('behind an open dialog, changes wait and that is said', /^2 changes from others/.test(x), x); await b.app('ui.key', { key: 'Escape' }); await run.same('after it is closed'); await a.shoot('together'); await a.click('Share this part'); await sleep(700); run.check('with Bo there, that line is gone', !(await seen('share-alone'))); await a.shoot('share-again'); await a.click('Close');
  },
  async parts(run) {
    const a = await run.join('Ada', {}, { wait: 'live' }), first = await a.js('cad.room.room'); await a.click('List browser local parts'); await sleep(200); await a.click('Start a new part'); await a.until('another room', `cad.room && cad.room.room !== ${JSON.stringify(first)} && cad.room.mode === 'live' && cad.s.shown`); const n = await a.js('Object.keys(cad.shelf()).length'); run.check('two parts in the list', n === 2, n); await a.js('localStorage.removeItem("collaborative-cad-parts")'); await a.close();      // the list lost, as when a browser is killed; the parts are not
    await a.come({ wait: null }); await a.until('the list', 'document.querySelectorAll("#card-parts li").length === 2'); await a.shoot('parts'); await a.js(`document.querySelector('#card-parts a[href="#${first}"]').click()`); await a.until('the first part', `cad.room?.room === ${JSON.stringify(first)} && cad.room.mode === 'live'`); const x = await a.state(); run.check('the bare address shows the list, and a part opens from it', x.host && x.features === 21, looks(x));
    await a.rename('#title', 'My box'); await sleep(200); run.check('it can be renamed', (await a.js(`cad.shelf()[${JSON.stringify(first)}].title`)) === 'My box'); await a.js('cad.undo().then(() => 1)'); run.check('the starting part cannot be undone away', (await a.state()).features === 21);
  },
  /** jsflow refuses a new room (here: a local service that allows one room): said in plain words, the work is safe, and it joins by itself later. */
  async chat(run) {
    run.quiet = true; const [a, b, c] = await begin(run, ['Ada', 'Bo', 'Cy']), shownBefore = await a.js('cad.events.filter((e) => e.type === "shown").length'), edits = (await a.state()).n, opened = await b.js('cad.s.opened');
    await a.write('Hello, shall we make it higher?'); await b.write('Yes, 40 mm'); await c.write('And a thicker wall'); await run.sameChat('typed by three people');
    for (let i = 0; i < 10; i++) await Promise.all([a, b, c].map((w) => w.js(`cad.chat.send('${w.name} at once ${i}') && 1`))); const log = await run.sameChat('thirty at the same moments'); run.check('none is missing', log.length === 33, log.length); run.say(`the small lines between them, Ada's page: ${(await a.said()).events.join(' | ')}`);
    const evil = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script><b>bold</b> &amp;'; await b.write(evil); await a.until('it', 'cad.chat.log.all().at(-1).text.startsWith("<img") && document.querySelectorAll("#chat-list li:not(.event)").length === 34', 5000).catch(() => {}); const seen = await a.js(`({ last: [...document.querySelectorAll('#chat-list li:not(.event)')].at(-1).lastChild.textContent, elements: document.querySelectorAll('#chat-list img, #chat-list script, #chat-list li span *').length, hacked: window.hacked ?? null })`); run.check('HTML and a script are shown as text', seen.last === evil && seen.elements === 0 && seen.hacked === null, JSON.stringify(seen));
    run.check('and none of it touched the part', (await a.state()).n === edits && (await a.js('cad.events.filter((e) => e.type === "shown").length')) === shownBefore && (await b.js('cad.s.opened')) === opened, `${edits} edits before and after, nothing opened again`);
    const colours = await a.js(`[...document.querySelectorAll('#people li')].map((li) => [li.querySelector('.text').textContent, li.querySelector('i').style.background]).concat([...document.querySelectorAll('#chat-list li.first')].map((li) => [li.querySelector('b .text').textContent, li.querySelector('b i').style.background]))`); run.check('everybody has the colour of "In this room"', new Set(colours.map((x) => x.join())).size === 3, [...new Set(colours.map((x) => x.join(' ')))].join(' | '));
    const d = await run.join('Di', {}, { room: await roomOf(a), wait: 'live' }); await run.sameChat('Di came late'); await b.collect(); await b.js('void (window.cad = null)'); await b.page.send('Page.reload'); await sleep(500); await b.until('to be back', 'cad.room?.mode === "live" && cad.s?.shown', 40_000); await d.write('Welcome back'); await run.sameChat('Bo reloaded the page');
    // Reading further up: nobody is pulled down.
    await a.js('document.getElementById("chat-list").scrollTop = 40'); await sleep(100); await b.write('Something new'); await sleep(500); const up = await a.js('({ top: document.getElementById("chat-list").scrollTop, all: document.getElementById("chat-list").scrollHeight })'); await a.js('document.getElementById("chat-list").scrollTop = 1e6'); await sleep(100); await b.write('And again'); await sleep(500); const end = await a.js('(() => { const l = document.getElementById("chat-list"); return l.scrollHeight - l.scrollTop - l.clientHeight; })()'); run.check('who reads further up stays there, who is at the end sees the newest', up.top === 40 && up.all > 300 && end < 2, `${up.top} of ${up.all}; ${end} from the end`);
    await a.shoot('chat'); await a.page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 560, deviceScaleFactor: 1, mobile: false }); await sleep(600); await a.shoot('chat-low'); const box = await a.js('(() => { const l = document.getElementById("chat-list").getBoundingClientRect(), t = document.getElementById("chat-text").getBoundingClientRect(); return { list: Math.round(l.height), field: Math.round(t.bottom), window: innerHeight }; })()'); run.check('in a low window the chat can still be read and written in', box.list >= 100 && box.field <= box.window, JSON.stringify(box)); await a.page.send('Emulation.clearDeviceMetricsOverride');
  },
  /** Keys: what is written in the chat stays there, and SolidCraft's own keys come back with a click in the drawing. */
  async chatKeys(run) {
    run.quiet = true; const [a, b] = await begin(run, ['Ada', 'Bo']); const cmds = await a.js('cad.app.request("engine.commands").then((r) => (Array.isArray(r) ? r : r.commands).filter((c) => /^[A-Z]$/i.test(c.shortcut ?? "")).map((c) => [c.id, c.shortcut]))'); run.say(`SolidCraft's single keys: ${cmds.map((x) => x.join(' ')).join(', ')}`);
    const canvas = await a.app('ui.at', { world: [0, 0, 25] }), [cx, cy] = Array.isArray(canvas) ? canvas : [canvas.x, canvas.y], ui = () => a.app('ui.inspect').then((u) => JSON.stringify([u.dialog?.command ?? null, u.tool ?? null, u.windows ?? null])), n = (await a.state()).n, fillet = cmds.find((x) => x[0] === 'solid.fillet') ?? cmds.find((x) => /^solid\./.test(x[0]));
    await a.pressAt(cx, cy); await a.key(fillet[1].toLowerCase()); await sleep(500); const first = (await a.app('ui.inspect')).dialog?.command; run.check(`in the drawing, ${fillet[1]} starts ${fillet[0]}`, first === fillet[0], first); await a.key('Escape'); await sleep(400); await a.key('Escape'); await sleep(300); const before = await ui();
    const letters = 'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 ?/.,'; await a.write(letters, { enter: false }); await sleep(400); const field = await a.js('document.getElementById("chat-text").value'); run.check('every letter written in the chat arrives there, and SolidCraft does nothing', field === letters && (await ui()) === before, `"${field}"; ${before}`);
    await a.key('z', { modifiers: 4, commands: ['undo'] }); await sleep(300); const undone = await a.js('document.getElementById("chat-text").value'); run.check('Cmd+Z there takes back writing, not the part', undone.length < letters.length && (await a.state()).n === n, `${letters.length} letters, then ${undone.length}; ${n} edits`);
    await a.key('Escape'); await a.js('document.getElementById("chat-text").value = ""'); await a.pressAt(cx, cy); await a.key(fillet[1].toLowerCase()); await sleep(500); const again = (await a.app('ui.inspect')).dialog?.command; run.check('after a click in the drawing its keys work again', again === fillet[0], again); await a.key('Escape'); await sleep(400); await a.key('Escape'); await sleep(300);
    // The other one works while this one writes: opening a design must not take the keys away from the chat.
    await a.pressAt(cx, cy); const text = 'the quick brown fox jumps over the lazy dog, several times'; let done = false; const others = (async () => { let i = 0; while (!done) { await turn(b, 'height', 30 + (i++ % 4) * 5); await sleep(150); } return i; })(); await sleep(700); await a.write(text, { enter: false, gap: 60 }); const at = await a.js('({ value: document.getElementById("chat-text").value, focus: document.activeElement.id })'); done = true; const k = await others, dialog = (await a.app('ui.inspect')).dialog; run.check(`nothing is lost while ${k} changes arrive, and the field keeps the keys`, at.value === text && at.focus === 'chat-text' && !dialog, JSON.stringify(at)); await a.key('Enter'); await run.same('and the part'); await run.sameChat('and the chat');
    run.say(`${await a.js('cad.events.filter((e) => e.type === "shown" && e.cold).length')} times a design was opened on this page`);
  },
  /** Who only looks can write; a copy of one's own begins empty; when all have left, the chat is gone. */
  async chatLook(run) {
    run.quiet = true; const [a, b, c] = await begin(run, ['Ada', 'Bo', 'Cy']), room = await roomOf(a); await a.write('I have to go'); await run.sameChat('all three'); await a.close(); await b.close(); await c.close(); await b.come({ room, wait: 'look' }); run.check('when everybody has left, the chat is gone', (await b.said()).log.length === 0); await c.come({ room, wait: 'look' }); await sleep(2500);
    await b.write('Is Ada coming?'); await sleep(300); await c.write('Tomorrow, I think'); const log = await run.sameChat('two who only look'), x = await b.state(); run.check('they can write but not work', log.length === 2 && x.mode === 'look', x.mode); await b.shoot('chat-look');
    await b.click('Make my own copy'); await b.until('a new room', `cad.room && cad.room.room !== ${JSON.stringify(room)} && cad.room.mode === 'live' && cad.s.shown`); const own = await b.said(); run.check('the copy begins with an empty chat', own.log.length === 0 && own.shown.length === 0); run.check('and Cy still has the old one', (await c.said()).log.length === 2);
  },
  /** A Swedish and an English browser on one part: SolidCraft is English in both. */
  async language(run) {
    run.quiet = true;
    // SolidCraft's own answers are English in every language: only the picture shows which one it speaks. The same places are compared pixel by pixel.
    const places = { 'the toolbar and the menus': [0, 0, 980, 116], 'the tree': [0, 118, 249, 200], 'the timeline': [0, 658, 100, 40], 'a dialog': [874, 238, 262, 410] }, picture = async (w, [x, y, width, height]) => (await w.page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } })).data;
    const who = {}, looks = {}, made = {}, told = {}; let room = null, k = 0;
    for (const [name, languages] of [['Sven', 'sv-SE,sv,en-US,en'], ['Emma', 'en-US,en']]) { const w = new Person(run, name); w.languages = languages; run.people.push(w); await w.come({ room, wait: 'live' }); room ??= await roomOf(w); who[name] = w; }
    run.say(`SolidCraft has stored ${await who.Sven.js('JSON.stringify(Object.keys(localStorage).filter((k) => /solidcraft/i.test(k)))')} in Sven's browser`);
    // Even if a Swedish choice were stored there, it must not win.
    { const w = who.Sven; await w.js('localStorage.setItem("solidcraft.prefs", JSON.stringify({ language: "sv" }))'); await w.collect(); await w.js('void (window.cad = null)'); await w.page.send('Page.reload'); await sleep(600); await w.until('to be back', 'cad.room?.mode === "live" && cad.s?.shown', 40_000); }
    await run.calm(Object.values(who)); await sleep(1500);
    for (const [name, w] of Object.entries(who)) {
      told[name] = await w.js('[navigator.languages.join(), document.getElementById("cad").contentWindow.navigator.languages.join()]'); await w.app('ui.view', { view: 'iso' }); await w.app('ui.view', { view: 'fit' }); await w.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 560, button: 'none' }); await sleep(700);
      looks[name] = {}; for (const p of ['the toolbar and the menus', 'the tree', 'the timeline']) looks[name][p] = await picture(w, places[p]); await w.app('ui.start', { command: 'solid.fillet' }); await sleep(700); looks[name]['a dialog'] = await picture(w, places['a dialog']); await w.shoot(`language-${name}-dialog`); await w.app('ui.key', { key: 'Escape' }); await sleep(300);
    }
    for (const [name, w] of Object.entries(who)) {
      const x = k++ * 60 + 100, before = await w.js('cad.merger.result().design.features.map((f) => f.id)');
      await w.act(cmd('solid.box', { corner: [x, 0, 0], length: 30, width: 20, height: 10 }), cmd('sketch.create', { plane: 'XY' }), cmd('sketch.circle.center', { center: [x + 10, 10], radius: 2.5 }), cmd('sketch.finish'), cmd('solid.extrude', { distance: 14.5, operation: 'join' }), cmd('solid.hole', { position: [x + 24, 5, 10], diameter: 2.5, depth: 4 }));
      // And by hand, in the dialog, with a number typed as people there write it.
      await w.app('ui.view', { view: 'iso' }); await w.app('ui.camera', { target: [x + 25, 10, 5], distance: 130 }); await sleep(500); await w.app('ui.start', { command: 'solid.fillet' }); await sleep(600); const at = await w.app('ui.at', { world: [x + 15, 0, 10] }), [px, py] = Array.isArray(at) ? at : [at.x, at.y]; await w.pressAt(px, py); await sleep(600);
      const picked = (await w.app('ui.inspect')).dialog?.inputs?.[0]?.items?.length, field = (await w.app('ui.handles', {})).find((h) => h.name === 'dialog:Radius'); if (field) { await w.pressAt(field.x, field.y); await w.key('a', { modifiers: 4, commands: ['selectAll'] }); await sleep(150); for (const c of name === 'Sven' ? '1,5' : '1.5') { await w.key(c); await sleep(60); } } await sleep(500); await w.shoot(`language-${name}-typed`);
      for (let i = 0; i < 4 && (await w.app('ui.inspect')).dialog; i++) { await w.key('Enter'); await sleep(450); } const left = (await w.app('ui.inspect')).dialog; if (left) for (let i = 0; i < 3; i++) { await w.app('ui.key', { key: 'Escape' }); await sleep(200); } await w.js('cad.s.taken()'); await run.calm(Object.values(who));
      const button = (await w.app('ui.handles', {})).find((h) => /^(button|toolbar):solid\.fillet$/.test(h.name)); if (button) { await w.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: button.x, y: button.y, button: 'none' }); await sleep(1700); await w.shoot(`language-${name}-tooltip`); await w.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 560, button: 'none' }); }
      made[name] = await w.js(`(() => { const d = cad.merger.result().design, was = new Set(${JSON.stringify(before)}); return { features: d.features.filter((f) => !was.has(f.id)).map((f) => [f.type, f.name, f.body_names ?? [], ...['length', 'height', 'distance', 'extent', 'diameter', 'depth', 'radius', 'size', 'sets'].filter((x) => x in f).map((x) => x + '=' + JSON.stringify(f[x]))]), units: d.units }; })()`); made[name].volume = await w.js(`cad.app.request('document.inspect', { measure: true }).then((r) => r.bodies.filter((b) => b.bbox.min[0] >= ${x - 1} && b.bbox.max[0] <= ${x + 31}).map((b) => b.volume_mm3))`); made[name].dialog = { picked, field: field?.name ?? null, left: left ? left.error ?? 'still open' : null };
    }
    const typed = (m) => m.features.at(-1).at(-1), near = (a, b) => a.length === 1 && b.length === 1 && Math.abs(a[0] - b[0]) < 1e-6, bare = (m) => JSON.stringify(m.features.map((f) => f.filter((v) => v !== typed(m))).map((f) => f.flat().map((v) => String(v).replace(/\d{6,}/g, '#').replace(/^([A-Za-zåäö]+)\d+$/, '$1N')))), other = Object.keys(places).filter((p) => looks.Sven[p] !== looks.Emma[p]);
    run.rows.language = { told, made, 'looks different in': other }; run.say(`Sven's browser asks for ${told.Sven[0]}, SolidCraft is told ${told.Sven[1]}`); for (const n of ['Sven', 'Emma']) run.say(`   ${n}: ${bare(made[n])}; typed ${typed(made[n])}, volume ${made[n].volume.map((v) => v.toFixed(6))}; dialog ${JSON.stringify(made[n].dialog)}`);
    run.check('SolidCraft looks the same in both, pixel by pixel', other.length === 0 && told.Sven[1] === 'en-US,en', other.join(', ') || Object.keys(places).join(', '));
    run.check(`names, values and units in the shared part do not depend on the language`, bare(made.Sven) === bare(made.Emma) && made.Sven.units === made.Emma.units); run.check(`1,5 and 1.5 make the same rounding`, near(made.Sven.volume, made.Emma.volume), `${typed(made.Sven)} ${made.Sven.volume}, ${typed(made.Emma)} ${made.Emma.volume}`);
    {
      // Somebody chooses Swedish inside SolidCraft: that holds until the page is loaded again, and the others see nothing of it.
      const w = who.Emma, bar = places['the toolbar and the menus'], english = await picture(w, bar), others = await picture(who.Sven, bar); await w.app('ui.prefs', { language: 'sv' }); await sleep(900); const swedish = await picture(w, bar), still = await picture(who.Sven, bar); await w.shoot('language-chosen'); await w.collect(); await w.js('void (window.cad = null)'); await w.page.send('Page.reload'); await sleep(600); await w.until('to be back', 'cad.room?.mode === "live" && cad.s?.shown', 40_000); await w.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 560, button: 'none' }); await sleep(1500); const after = await picture(w, bar);
      run.check('a language chosen inside SolidCraft holds until the next load, for that person only', swedish !== english && still === others && after === english, `changed ${swedish !== english}, the other one ${still === others ? 'unchanged' : 'changed'}, English again ${after === english}`);
    }
    await run.same('a Swedish and an English browser', Object.values(who));
  },
  async full(run) {
    const z = await run.join('Zed', {}, { wait: 'live' }); await roomOf(z); await z.until('Zed to be connected', 'cad.room.line', 10_000); const a = await run.join('Ada', {}, { wait: 'live' }); await sleep(3000); run.check('as long as Ada has not shared, full rooms are none of Ada\'s business', !(await a.state()).messages.length);
    await a.click('Share this part'); await a.until('the note', '/^Others cannot join yet/.test(document.getElementById("share-note").textContent)', 15_000).catch(() => {}); run.check('the share window says that the link does not work yet', /^Others cannot join yet/.test(await a.js('document.getElementById("share-note").textContent'))); await a.shoot('full'); await a.click('Close'); await a.until('the message', 'document.getElementById("messages").textContent.includes("Too many rooms are open")', 15_000);
    const x = await a.state(); run.check('Ada is told in plain words, and can work', x.mode === 'live' && /Your part is safe in this browser/.test(x.messages.join()), `${x.messages.join(' | ')} [${x.status}]`); await turn(a, 'height', 40); await a.act(drill(3)); const n = (await a.state()).features;
    const room = await roomOf(a);
    const c = await run.join('Cy', {}, { room }); await c.until('the card', 'document.getElementById("card-title").textContent === "No connection to the others yet"', 15_000); const y = await c.state(); run.check('Cy, who follows the link, is told too, and gets no empty part', y.mode === 'nothing' && y.n === 0, y.card?.join(' | ')); await c.shoot('full-guest');
    await a.close(); await a.come({ room, wait: 'live' }); const w = await a.state(); run.check('Ada\'s work is still there after closing the page, and Ada is still the host', w.features === n && w.host, looks(w));
    await z.close(); const t = Date.now(); await a.until('a place', 'cad.room.line', 120_000); await c.until('the part', 'cad.room.mode === "live"', 60_000); run.say(`joined by itself ${((Date.now() - t) / 1000).toFixed(0)} s after the other room was left`); await run.same('when there is room', [a, c]); run.check('the messages are gone', !(await a.state()).messages.length && !(await c.state()).card); await run.nothingLost('full', [a, c], room); run.refusedOnPurpose = true;
  },
  async loading(run) {
    const a = new Person(run, 'Ada'); run.people.push(a); await a.come({ net: { mbit: 50 }, wait: null }); await sleep(5000); const text = await a.js('document.getElementById("load-text").textContent'); await a.shoot('loading'); run.check('while it loads, the page says how far it is', /^Loading the CAD program: \d+ of \d+ MB\. Only the first time\.$/.test(text), text); const panel = () => a.js('document.querySelector("aside").innerText.trim()'), first = await panel(); run.check('and the panel shows only the line about the CAD program', /^[^\n]*SolidCraft[^\n]*About$/.test(first), first); await a.until('to be able to draw', 'cad.room?.mode === "live" && cad.s?.shown', 60_000); const then = await panel(); run.check('then all of the panel is there', ['Share this part', 'Only you', 'SolidCraft', 'Chat'].every((x) => then.includes(x)), then.replace(/\s+/g, ' '));
    const words = (w) => w.js('document.getElementById("load-text").textContent'), asks = async (w, what) => { await sleep(3000); const asked = await words(w), got = w.wire.reduce((s, x) => s + x[1], 0) / 1e6; run.check(`${what}: it asks before the large download`, /made for a computer/.test(asked) && /memory/.test(asked) && got < 2, `${asked.trim()} (${got.toFixed(2)} MB so far)`); };
    const b = new Person(run, 'Phone'); run.people.push(b); await b.come({ wait: null, phone: true }); await asks(b, 'on a phone'); await b.shoot('phone');
    // An iPad with a trackpad or a pencil: the first pointer is a finger, and there is a fine one too. Its owner reads for longer than a start may stand still, and the network is slow to answer.
    const c = new Person(run, 'Tablet'); run.people.push(c); await c.come({ wait: null, net: { mbit: 50, latency: 1500 }, before: 'if (window === top) { const as = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer: (coarse|fine)/.test(q) ? { matches: q !== "(pointer: fine)" } : as(q)); }' }); await sleep(4000); await asks(c, 'on a tablet with a trackpad'); await sleep(32_000); await c.js('([...document.querySelectorAll("#load button")].find((x) => x.textContent === "Try it here all the same").click(), 1)');
    const said = new Set(); for (let i = 0; i < 40; i++) { said.add(await words(c)); await sleep(150); } run.check('after the answer it starts, and calls nothing late', [...said].some((x) => /^(Loading|Starting)/.test(x)) && ![...said].some((x) => /longer than it should/.test(x)), [...said].join(' | ')); await c.until('to be able to draw', 'cad.room?.mode === "live" && cad.s?.shown', 90_000);
  },
  /** The pages asked nobody they should not have. But would they have been kept from it? An address that does not exist, asked for in both pages. */
  async policy(run) {
    const a = await run.join('Ada', {}, { wait: 'live' });
    for (const [what, where] of [['the SolidCraft frame', 'document.getElementById("cad").contentWindow'], ['our page', 'window']]) {
      const said = await a.js(`${where}.fetch('https://statistics.invalid/x', { method: 'POST', body: '1' }).then(() => 'sent', (e) => String(e))`), beacon = await a.js(`(() => { const w = ${where}; w.navigator.sendBeacon('https://beacon.invalid/x', '1'); return 1; })()`); await sleep(200);
      const refused = await a.js(where === 'window' ? 'cad.refused().map((x) => x.where)' : 'document.getElementById("cad").contentWindow.refused.map((x) => x.where)'); run.check(`${what} is kept from other addresses`, said !== 'sent' && ['statistics.invalid', 'beacon.invalid'].every((h) => refused.some((x) => x.includes(h))), `${said}; refused: ${refused.join(', ')}`);
    }
  },
  /** How long a change from another stops the CAD program, for parts of several sizes, at full speed and with a slowed-down processor. Measured, no bar. */
  async weight(run) {
    run.quiet = true; const [a, b] = await begin(run, ['Ada', 'Bo']); let v = 30, holes = 0; const all = [];
    const times = async (label, rate) => { await a.page.send('Emulation.setCPUThrottlingRate', { rate }); await a.collect(); const from = a.events.length; for (let i = 0; i < 5; i++) { await turn(b, 'height', (v = v === 30 ? 32 : 30)); await run.calm(run.here, 60_000); await sleep(300); } await a.collect(); await a.page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const ms = a.events.slice(from).filter((e) => e.type === 'shown' && e.cold), size = await a.js('({ features: cad.merger.result().design.features.length, faces: cad.s.view.faces.length })'), row = { label, rate, ...size, ms: ms.map((e) => e.ms), import: ms.map((e) => e.importMs) }; all.push(row); run.say(`${label}, processor 1/${rate}: ${size.features} features, ${size.faces} faces: ${mid(row.ms)} ms (${row.ms.join(', ')}), of which SolidCraft's opening ${mid(row.import)} ms`); };
    for (const rate of [1, 4, 8, 16]) await times('the sensor box as it is', rate);
    await b.act(cmd('solid.box', { corner: [200, 0, 0], length: 200, width: 200, height: 5 }));
    for (const more of [20, 20, 20, 20]) { const c = []; for (let i = 0; i < more; i++, holes++) c.push(cmd('solid.hole', { position: [206 + (holes % 20) * 9, 6 + Math.floor(holes / 20) * 9, 5], diameter: 3 })); await b.act(...c); await run.calm(run.here, 60_000); await times(`with ${holes} more holes`, 1); }
    run.rows.weight = all;
  },
  // ---- how large, how long
  async size(run, rows = [['no limit', 'gzip', null], ['no limit', 'plain', null], ['100 Mbit/s', 'gzip', { mbit: 100 }], ['100 Mbit/s', 'plain', { mbit: 100 }], ['25 Mbit/s', 'gzip', { mbit: 25 }], ['25 Mbit/s', 'plain', { mbit: 25 }]]) {
    for (const [label, form, net] of rows) {
      const row = { net: label, form };
      const p = new Person(run, `V${Object.keys(run.rows).length}`, { program: form }); run.people.push(p);
      let room = null;
      for (const visit of ['first', 'second']) {
        await p.come({ net, room, wait: 'live' }); room = await roomOf(p); const e = await p.js('cad.events.map((e) => ({ type: e.type, ms: e.ms, kept: e.kept, format: e.format, stored: e.stored, t: e.t }))'); if (visit === 'first') await p.until('the program to be kept', 'cad.events.some((e) => e.type === "program" && e.stored)', 30_000).catch(() => {});
        const pageEvents = await p.js('cad.events.filter((e) => e.type === "program" && (e.stored !== undefined || e.kept))'); await sleep(500);
        row[visit] = { MB: +(p.wire.reduce((s, w) => s + w[1], 0) / 1e6).toFixed(2), requests: p.wire.length, readyMs: e.find((x) => x.type === 'ready')?.ms, programMs: e.find((x) => x.type === 'program ready')?.ms, stored: pageEvents.some((x) => x.stored), kept: pageEvents.some((x) => x.kept), form: (await p.js('cad.events.find((e) => e.type === "program" && e.format)?.format')) ?? null, largest: p.wire.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([u, b]) => [u?.split('/').pop(), b]) }; await p.close();
      }
      run.rows[`${label}, ${form}`] = row; run.say(`${label}, ${form}: first visit ${row.first.MB} MB, ${(row.first.readyMs / 1000).toFixed(1)} s until you can draw; second ${row.second.MB} MB, ${(row.second.readyMs / 1000).toFixed(1)} s`); if (row.form !== 'plain') run.check(`second visit does not download the program (${label}, ${form})`, row.second.MB < 5, `${row.second.MB} MB`);
    }
  },
};
/** The program packed with Brotli and unpacked by the browser itself: only where the server sends Content-Encoding (`npm start` does). */
PLANS.sizeBr = (run) => PLANS.size(run, [['no limit', 'brotli', null], ['100 Mbit/s', 'brotli', { mbit: 100 }], ['25 Mbit/s', 'brotli', { mbit: 25 }]]);
const TOOLS = { begin, roomOf, drill, turn, looks, sleep, Person, mid, cmd, p };
Object.assign(PLANS, panelPlans(TOOLS), pointerPlans(TOOLS), MORE && (await import(pathToFileURL(resolve(MORE)))).plans(TOOLS));
const LIMITS = { relayed: 560, direct: 560, raw: 400, pointer: 300, label: 200, preview: 1200, follow: 300, both: 420, spot: 300, crowd: 300, cost: 420, ghost: 200, weight: 420, person: 260, slow: 400, events: 560, fields: 260, names: 200, looks: 200, language: 240, alone: 240, full: 260, sizeBr: 300,  size: 420, two: 200,}, wanted = arg('plan', 'alone,share,parts,two,hostReturns,hostCrashes,hostGone,guestOffline,nextDay,secondComputer,cleared,lostCopy,four,person,names,looks').split(','), all = [];
for (const name of wanted) {
  console.log(`\n== ${name}`); const run = new Run(name), t = Date.now(), limit = Number(arg('limit', (LIMITS[name] ?? 150) * SLOW)); let r, timer;
  try { const plan = PLANS[name](run); plan.catch(() => {}); await Promise.race([plan, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`time limit of ${limit} s`)), limit * 1000); })]); r = await run.finish(); }
  catch (e) { run.check('the plan ran to its end', false, e.stack ?? e); r = await run.finish().catch((x) => ({ plan: name, ok: false, checks: run.checks, failed: String(x) })); } finally { clearTimeout(timer); }
  // jsflow's limit on open rooms is shared with others: a pause lets the last ones close, and one refusal ends the whole series.
  if (r.checks.some((c) => !c.ok && /refused (too_many|rate|quota)/.test(c.detail))) { console.log('jsflow refuses more rooms: stopping'); wanted.length = 0; } else if (name !== wanted.at(-1)) await sleep(Number(arg('pause', 20)) * 1000);
  r.tookMs = Date.now() - t; all.push(r); await writeFile(join(OUT, `${name}.json`), JSON.stringify(r));
}
console.log('\nplan            result  longest difference'); for (const r of all) console.log(`${r.plan.padEnd(15)} ${r.ok ? 'pass' : 'FAIL'}    ${r.worstDifferenceMs ?? '-'} ms   ${r.checks.filter((c) => !c.ok).map((c) => c.what).join('; ')}`);
process.exit(all.every((r) => r.ok) ? 0 : 1);
