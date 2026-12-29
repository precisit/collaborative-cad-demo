// One part and the room it lives in: the shared log (Yjs), the copy in this browser, the connection (jsflow), the
// session with SolidCraft, and who may work on it (rules.js). No page and no buttons here, so it is tested in Node too.
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { JsflowProvider } from 'y-jsflow';
import { YjsMerger, dropTooDeep } from './cad/yjs-log.js';
import { Compare, Session } from './cad/session.js';
import { freeColour } from './colours.js';
import { Pointers } from './pointers.js';
import { Standing, WAYS, cutOff, isBusy, titleOf } from './rules.js';
import { Chat, plainText } from './chat.js';
import { Comings, marks, presence, withMark } from './people.js';

const HOLD_MS = 3000;                                                     // for how long somebody whose connection broke is still shown
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const random = (n = 8) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');

export class PartRoom {
  /**
   * @param room    the room's name
   * @param me      { id, window, name, typed }. `id`: the person, the same in every window of this browser and on every visit, for names, the chat
   *                and who comes and goes. `window`: this window, also after a reload; Undo takes back what was done in it. `typed`: when I wrote this name, 0 for one that was given
   * @param app     SolidCraft's window.solidcraft; `base`: its empty design (cad/session.js `emptyDesign`)
   * @param keep    (room, doc) => { whenSynced, get(key), set(key, value), destroy() }: this browser's copy (y-indexeddb)
   * @param shelf   { get(room), put(room, fields) }: what this browser knows of its parts
   * @param join    (room) => a joined jsflow room
   * @param emit    (type, detail) => void
   * @param pointed (what, peer) => void: somebody's pointer or view has changed (pointers.js), up to 25 times a second for each
   */
  constructor({ room, me, app, base, keep, shelf, join, emit = () => {}, pointed = () => {}, way = WAYS.official, session = {}, provider = {} }) {
    me.window ??= me.id; Object.assign(this, { room, me, app, base, keep, shelf, join, emit, pointed, way, options: { session, provider }, doc: new Y.Doc(), line: null, provider: null, kept: null, closed: false, synced: false, selected: [], welcomed: false, refusal: null, hidden: false, follows: null, last: new Map(), comings: new Comings({ me: me.id, hold: provider.leaveHoldMs ?? HOLD_MS }) });
  }

  /** `design`: this browser makes a new part, beginning with it, and is the host. Without it, the part comes from the copy here or from the others. */
  async open({ design = null, title = null } = {}) {
    const known = this.shelf.get(this.room); let host = Boolean(design) || known?.role === 'host';
    if (host || this.way.guestKeeps) { this.kept = this.keep(this.room, this.doc); await this.kept.whenSynced; }
    // Being the host is kept beside the part itself: the list (localStorage) can lag seconds behind and get lost in a crash.
    if (!host) host = (await this.kept?.get('role')) === 'host'; else if (design || this.doc.getMap('edits').size) await this.kept.set('role', 'host');
    // Who was here when this browser was here last. Beside the part, for the same reason.
    this.wereHere = [(await this.kept?.get('others')) ?? known?.others].flat().filter((x) => typeof x === 'string');
    this.standing = new Standing({ way: this.way, host });
    this.info = this.doc.getMap('room');
    // Who is called what; the same for people only, with when they wrote it and since when they have it here; and whose window an edit was made in.
    this.people = this.doc.getMap('people'); this.names = this.doc.getMap('names'); this.windows = this.doc.getMap('windows'); this.came = Date.now(); this.worked = false;
    if (design) this.doc.transact(() => { for (const [k, v] of Object.entries({ host: this.me.id, title: title ?? 'Part', created: Date.now(), shared: false })) this.info.set(k, v); });
    dropTooDeep(this.doc);
    this.merger = new YjsMerger({ doc: this.doc, base: this.base, session: `${this.me.id}-${random()}`, user: this.me.window });
    /** This browser made the part but has nothing of it any more: its storage was cleared. */
    this.lost = host && !design && this.merger.log.size === 0;
    this.awareness = new Awareness(this.doc);
    // The chat goes over the same connection and is no part of the part: not in the log, not in this browser's copy.
    this.read = new WeakMap();                                               // what a page said of itself -> the same, checked
    this.colours = new Map();                                                // user -> the colour last seen, also of who has left
    this.chat = new Chat({ me: () => ({ ...this.me, colour: this.awareness.getLocalState()?.user?.colour }), changed: () => { this.tell(); this.emit('chat', { n: this.chat.log.byId.size, ids: this.chat.log.all().map((m) => m.id) }); },
      who: (peer) => { const u = [...this.others().values()].find((x) => x.peer === peer)?.user; return u ? { id: u.id, name: u.name, colour: u.colour } : null; }, named: (m) => this.called(m.user) ?? m.name, heard: (m) => { if (m.look) this.pointed('look', m); } });
    this.pointers = new Pointers({ window: this.me.window, changed: this.pointed });
    this.session = new Session({ app: this.app, merger: this.merger, ...this.options.session, emit: (type, d) => { this.emit(type, d); if (type === 'shown') { this.tell(); this.#compare(); } if (type === 'edit') { this.#remember(); if (!this.worked) { this.worked = true; this.look(); } } } });
    this.compare = new Compare({ session: this.session, emit: (type, d) => this.emit(type, d) });
    this.merger.onChange = (ids) => { this.emit('log', { n: this.merger.log.size, ids }); this.look(); };
    this.info.observe(() => { this.#remember(); this.emit('info', {}); }); this.people.observe((e) => { for (const id of e.keysChanged) { const name = this.people.get(id), n = this.#noted(id); this.#heard(id, name, n.name === name ? n.typed : 0); } this.emit('info', {}); });
    this.names.observe((e) => { if (!e.transaction.local && e.keysChanged.has(this.me.id)) queueMicrotask(() => this.look()); });      // renamed in another window of mine
    this.awareness.on('change', ({ added, updated, removed }, origin) => {
      const theirs = [...added, ...updated, ...removed].some((id) => id !== this.doc.clientID);
      this.#colour(); this.look(); this.#compare(); if (theirs && this.line?.state === 'connected') this.leaving(); for (const x of [this.awareness.getLocalState(), ...this.others().values()]) if (x?.user) { const { id, name, typed, colour } = x.user; this.colours.set(id, colour); this.#heard(id, name, typed); } this.notice({ faded: origin === 'timeout' }); this.chat.hears([...this.others().values()].map((x) => ({ peer: x.peer, ...x.chat }))); this.emit('people', {}); });
    this.session.locked = !design && this.#stand() !== 'live';
    await this.session.start(design);
    this.look(); this.#remember();
    this.running = this.session.run();
    this.opened = Date.now(); this.had = this.merger.log.size;
  }

  // ---- who may do what
  others() {
    const out = new Map(); for (const [id, said] of this.awareness.getStates()) { if (id === this.doc.clientID || !said || typeof said !== 'object') continue; if (!this.read.has(said)) this.read.set(said, presence(said)); const x = this.read.get(said); if (x) out.set(id, x); }
    return out;
  }
  #stand() { return this.standing.update({ size: this.merger.log.size, entries: this.merger.edits.size, others: [...this.others().values()].map((x) => ({ live: x.live, size: x.size, entries: x.entries })) }); }
  get mode() { return this.standing.mode === 'live' && this.session?.stuck ? 'look' : this.standing.mode; }
  /** Looks at everything again that decides what this page may do. */
  look() {
    if (this.closed || !this.session) return;
    const was = this.told, mode = this.#stand();
    this.session.locked = mode !== 'live';
    if (mode === 'live') this.lost = false;
    if (mode === 'live' || this.people.has(this.me.id) || this.people.has(this.me.window)) this.#sign();      // who only looks changes nothing but their own name
    if (was !== mode) { this.told = mode; if (mode === 'live' && this.standing.host && this.info.get('host') !== this.me.id) this.info.set('host', this.me.id);     // the host's browser, a new window 
      this.emit('mode', { mode, was: was ?? null }); }
    this.tell();
  }
  /** What the part has of a person's name: whoever wrote it, a name is text and a time is a number. */
  #noted(id) { const n = this.names?.get(id); return { name: typeof n?.name === 'string' ? n.name : null, typed: Number.isFinite(n?.typed) ? n.typed : 0, since: Number.isFinite(n?.since) ? n.since : undefined }; }
  /** What a person is called, from their presence or from the part. The name they wrote last counts, whatever arrives last: a window of theirs may still say the old one. A time ahead of us, from a clock that is wrong, holds nothing back. */
  #heard(id, name, typed) { const was = this.last.get(id)?.typed ?? 0; if (typeof name === 'string' && (typed >= was || was > Date.now() + 60_000)) this.last.set(id, { name, typed }); }
  /** The person who has the part. */
  get host() { const h = this.info?.get('host'); return typeof h === 'string' ? this.person(h) : null; }
  /** My name in the part. Of two names, from two windows of mine or from an earlier visit, the one written last counts. */
  #sign() {
    const { me } = this, { id, window } = me, was = this.#noted(id), typed = me.typed ?? 0, put = (map, k, v) => { if (map.get(k) !== v) map.set(k, v); };
    if (was.name !== me.name && was.typed > typed && was.typed < Date.now() + 60_000 && plainText(was.name, 24)) { me.name = plainText(was.name, 24); me.typed = was.typed; this.emit('me', {}); }
    this.doc.transact(() => {
      if (was.name !== me.name) this.names.set(id, { name: me.name, typed, since: Date.now() });
      put(this.people, id, me.name); if (window !== id && (this.worked || this.people.has(window))) { put(this.windows, window, id); put(this.people, window, me.name); }
    });
  }
  /** Whose window that is. Edits carry the window; older pages know nothing else. */
  person(user) { if (user === this.me.id || user === this.me.window) return this.me.id; const p = this.windows?.get(user); return typeof p === 'string' ? p : user; }
  /** The people here, me first: person -> { id, name, colour, host, live, windows: [presence, …] }, however many windows somebody has open. */
  here() {
    const out = new Map(), mine = this.awareness?.getLocalState(); if (!mine?.user) return out;
    for (const x of [mine, ...this.others().values()]) { const { id, colour } = x.user, p = out.get(id) ?? { id, name: this.called(id), colour, host: false, live: false, windows: [] }; p.windows.push(x); p.host ||= Boolean(x.host); p.live ||= Boolean(x.live); out.set(id, p); }
    return out;
  }
  /** Another window of mine that is open now. */
  isMyOther(window) { return window !== this.me.window && [...this.others().values()].some((x) => x.user.id === this.me.id && x.window === window); }
  /** What only one person is asked is asked in the window that did it, or, when that is closed, in every window of that person. */
  isForMe(user) { return user === this.me.window || (this.person(user) === this.me.id && !this.isMyOther(user)); }
  /** The one at that end, in a sentence. */
  whose(client) { const u = this.others().get(client)?.user; return !u ? 'another person' : u.id === this.me.id ? 'your other window' : this.called(u.id); }
  /** By an edit's window or by a person. */
  nameOf(user) { return this.isMyOther(user) ? 'your other window' : this.person(user) === this.me.id ? 'you' : user === 'start' ? 'the starting part' : this.called(user) ?? 'someone who has left'; }
  /** What a person is called now: the newest name heard, from their presence (quick, but one may get lost) or from the part (sure). */
  called(user) {
    user = this.person(user);
    const name = user === this.me.id ? this.me.name : this.last.get(user)?.name ?? this.people?.get(user); return name === undefined ? null : plainText(name, 24) || 'Someone';
  }
  /** Everybody to be named on this page, here or in the chat: id -> { name, mark }. The mark tells people of the same name apart. */
  named() {
    const since = (id, x) => this.#noted(id).since ?? x, out = new Map([[this.me.id, { id: this.me.id, name: this.called(this.me.id), since: since(this.me.id, this.came), here: true }]]);
    for (const x of this.others().values()) if (!out.has(x.user.id)) out.set(x.user.id, { id: x.user.id, name: this.called(x.user.id) ?? 'Someone', since: since(x.user.id, x.user.since), here: true });
    for (const m of this.chat.log.all()) { const id = this.person(m.user); if (!out.has(id)) out.set(id, { id, name: this.called(id) ?? m.name, here: this.comings.here(id) }); }
    const { host } = this; if (host && !out.has(host) && this.called(host)) out.set(host, { id: host, name: this.called(host), here: this.comings.here(host) });
    const mark = marks([...out.values()]); for (const [id, p] of out) p.mark = mark.get(id); return out;
  }
  /** Who came, left, is away or has another name: for the small lines in the chat. */
  notice({ faded = false } = {}) {
    if (this.closed || !this.chat) return; const names = this.named(), line = this.line, first = line?.peersAtJoin?.present === 0, of = (id) => names.get(id), label = (id) => withMark(of(id).name, of(id).mark), n = this.comings.n;
    this.comings.update([{ id: this.me.id, name: of(this.me.id).name, label: label(this.me.id) }, ...[...this.here().values()].filter((p) => p.id !== this.me.id).map((p) => ({ id: p.id, name: of(p.id).name, label: label(p.id), peers: p.windows.map((x) => x.peer), hidden: p.windows.every((x) => x.hidden === true) }))],
      { line: ['connected', 'suspended'].includes(line?.state) || (first && line.state === 'joining') ? line.id : null, first, faded, clock: this.chat.log.clock });
    if (this.comings.n !== n) this.emit('event', { ...this.comings.events.at(-1) });
  }
  get hostName() { const h = this.host; if (!h || h === this.me.id) return h ? 'you' : null; const p = this.named().get(h); return p?.name ? withMark(p.name, p.mark) : this.nameOf(h); }

  // ---- presence
  /** Tells the others what they may know: only when it has changed. */
  tell(force = false) {
    if (this.closed || !this.session) return;                               // a part that is still being opened has nothing to tell
    const s = this.session, state = { user: { id: this.me.id, name: this.me.name, typed: this.me.typed ?? 0, since: this.#noted(this.me.id).since ?? this.came, colour: this.#myColour() }, window: this.me.window, came: this.came,
      peer: this.line?.id ?? null, chat: this.chat.log.digest(), host: this.standing.host, live: this.standing.live, size: this.merger.log.size, entries: this.merger.edits.size, doing: s.doing, selected: this.selected, hidden: this.hidden, points: 1, follows: this.follows, digest: s.shown ? s.digest() : null, base: this.baseHash };
    const text = JSON.stringify(state);
    if (!force && text === this.said) return;
    this.said = text; this.awareness.setLocalState(state);
  }
  /**
   * One person, one colour: the window that was opened first decides (both are on one computer, by one clock). When two people
   * have the same, the host keeps it, then whoever came first, so that nobody's colour changes because somebody else comes.
   * Every page compares the same numbers, so they agree also when the clocks of two computers do not.
   */
  #myColour() {
    const mine = this.doc.clientID, first = new Map();                       // person -> [client, presence] of the window that decides
    for (const [client, x] of [...this.others()].sort(([a, x], [b, y]) => (x.came ?? 0) - (y.came ?? 0) || a - b)) if (!first.has(x.user.id)) first.set(x.user.id, [client, x]);
    const own = first.get(this.me.id); if (own && (own[1].came < this.came || (own[1].came === this.came && own[0] < mine))) return own[1].user.colour;
    first.delete(this.me.id); const people = [...first.values()], now = this.awareness.getLocalState()?.user?.colour, host = this.standing.host;
    const before = ([id, x]) => (Boolean(x.host) !== host ? !host : (x.came ?? 0) !== this.came ? (x.came ?? 0) < this.came : id < mine);
    if (now && !people.some((p) => p[1].user.colour === now && before(p))) return now;
    return freeColour(new Set(people.map(([, x]) => x.user.colour)), mine);
  }
  #colour() { const mine = this.awareness.getLocalState(); if (mine?.user && mine.user.colour !== this.#myColour()) this.tell(); }
  #compare() { this.compare?.against(new Map([...this.others()].map(([id, x]) => [id, x.digest]))); }

  // ---- what this browser remembers of the part, to list it and to tell its host what may be missing
  #remember(more = {}) {
    if (this.closed || (!this.standing.host && !this.way.guestKeeps) || this.merger.log.size === 0) return;
    this.shelf.put(this.room, { role: this.standing.host ? 'host' : 'guest', title: this.title, hostName: this.standing.host || !this.host ? null : this.called(this.host), shared: this.shared, edits: this.merger.log.size, ...more });
  }
  /** Who is at work here now: if they go on when this page is gone, this browser will not have what they do. */
  leaving() {
    const others = [...this.here().values()].filter((p) => p.live && p.id !== this.me.id).map((p) => p.name), text = others.join('\n'); this.#remember({ others });
    if (!this.closed && this.standing.host && text !== this.noted) { this.noted = text; this.kept?.set('others', others)?.catch?.(() => {}); }
  }
  /** What the part is called: from outside, so only as text and not long. */
  get title() { return titleOf(this.info?.get('title')); }
  rename(title) { this.info.set('title', title); this.#remember(); }

  // ---- the connection
  /**
   * Whether others may have the link. A part begun here is not shared until its maker says so: the page then joins no room, and jsflow hears nothing of it.
   * The note is in the part itself, so it survives what the part survives. Where it is missing (a guest's page, an older part), others may well be there.
   */
  get shared() { return !this.standing?.host || this.info.get('shared') !== false; }
  /** Others are there, but this page cannot reach them. */
  get cutOff() { return cutOff(this.line, this.reached); }
  /** From here on others can join with the link. Everything made so far is in the log already, and goes to the first who comes. */
  share() { if (!this.shared) this.info.set('shared', true); if (!this.wanted) this.connect(); }
  async connect() {
    this.wanted = true;
    for (let n = 0; this.wanted && !this.closed && !this.line; n++) {
      this.emit('line', { state: 'joining' });
      let line;
      try { line = await this.join(this.room); } catch (e) { this.refusal = e ?? {}; this.emit('refused', { code: e?.code ?? null, text: String(e?.message ?? e) }); await sleep(isBusy(e) ? 10_000 + 10_000 * Math.random() : Math.min(15_000, 2000 * 2 ** n)); continue; }
      if (!this.wanted || this.closed) { await line.leave(); return; }
      this.line = line; this.refusal = null; this.reached = line.peers().length > 0;
      this.provider = new JsflowProvider(line, this.doc, { awareness: this.awareness, resyncMs: 2000, leaveHoldMs: HOLD_MS, ...this.options.provider });
      this.provider.on('synced', () => { this.synced = true; this.emit('synced', {}); this.look(); });
      line.on('state', (state) => { this.emit('line', { state }); if (state === 'superseded' || state === 'evicted') { this.chat.detach(); this.pointers.detach(); this.line = this.provider = null; if (state === 'superseded') this.connect(); } });
      line.on('peer', (peer, up, info) => { this.emit('peer', { peer, up, why: info?.why ?? null, ms: info?.unreachableMs ?? null }); if (up) { this.reached = true; this.comings.up(peer); } else this.comings.down(peer, { left: info?.why === 'left', at: Date.now() - (info?.unreachableMs ?? 0) }); });
      this.chat.attach(line); this.pointers.attach(line); this.emit('line', { state: line.state }); this.tell(true); this.notice();
    }
  }
  async disconnect() {
    this.wanted = false; this.synced = false;
    this.pointers?.off(); this.pointers?.detach(); this.chat?.detach(); this.provider?.destroy(); const line = this.line; this.provider = this.line = null;
    for (const id of [...this.awareness.states.keys()]) if (id !== this.doc.clientID) { this.awareness.states.delete(id); this.awareness.meta.delete(id); }
    await line?.leave(); if (!this.closed) { this.said = ''; this.emit('line', { state: 'off' }); }
  }
  async close() {
    this.session.stopped = true; await this.running;
    this.closed = true; await this.disconnect();
    this.awareness.destroy(); await this.kept?.destroy(); this.doc.destroy();
  }
}
