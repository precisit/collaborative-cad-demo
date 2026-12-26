// Starts SolidCraft in the demo's frame, as its own index.html does, but gets the program packed: any static server can
// send the packed file, the browser unpacks it, and the page's copy of it (Cache Storage) serves the next visit.
// The build puts the names and sizes in.
import init, * as bindings from './__SCRIPT__';
import { prepareInTheBackground } from './graphics.js';

// SolidCraft takes its language from the browser. The page around it is English, so it gets English too. In this frame it neither
// reads nor writes settings of its own, so a language chosen inside it lasts until the page is loaded again.
for (const [what, value] of [['languages', Object.freeze(['en-US', 'en'])], ['language', 'en-US']]) Object.defineProperty(navigator, what, { value, configurable: true });

const PACKED = __PACKED__, WHOLE = __WHOLE__;                          // [{ format, file, size }], smallest first; bytes when unpacked
const tell = (detail) => { if (parent !== window) parent.dispatchEvent(new parent.CustomEvent('program', { detail })); };
// Every browser built on WebKit says so here, whatever it calls itself: Safari on a Mac, and all browsers on an iPad.
if (navigator.vendor === 'Apple Computer, Inc.') prepareInTheBackground(window, (n) => tell({ graphics: n }));
const unpacks = (format) => { try { return format === 'plain' || Boolean(new DecompressionStream(format)); } catch { return false; } };
const asked = new URLSearchParams(location.search).get('program');    // for measuring
/** The smallest form this browser can use: one it can unpack here, or one the server says it unpacks on the way (Content-Encoding). */
async function choose() {
  const list = asked ? PACKED.filter((p) => p.format === asked) : PACKED.filter((p) => p.format !== 'plain');
  for (const p of list) {
    if (unpacks(p.format)) return p;
    const r = await fetch(new URL(p.file, import.meta.url), { method: 'HEAD' }).catch(() => null);
    if (r?.ok && r.headers.get('content-encoding')) return { ...p, onTheWay: true };
  }
  return PACKED.find((p) => p.format === 'gzip') ?? PACKED[0];
}

async function program() {
  const cache = await caches.open('__PREFIX__-program').catch(() => null);
  let answer = null; for (const p of PACKED) if (!asked || p.format === asked) answer ??= await cache?.match(new URL(p.file, import.meta.url).href).catch(() => null);
  const kept = Boolean(answer), pick = kept ? PACKED.find((p) => answer.url.endsWith(p.file)) : await choose(), url = new URL(pick.file, import.meta.url).href;
  if (!answer) {
    answer = await fetch(url);
    if (!answer.ok) throw new Error(`${pick.file}: ${answer.status}`);
    const copy = answer.clone();
    cache?.put(url, copy).then(async () => { tell({ stored: true }); for (const old of await cache.keys()) if (old.url !== url) await cache.delete(old); }).catch((e) => tell({ stored: false, why: String(e.message) }));
  }
  const open = pick.format === 'plain' || Boolean(answer.headers.get('content-encoding')), size = open ? WHOLE : pick.size, format = pick.onTheWay ? pick.format + ', by the server' : pick.format;
  let got = 0;
  const count = new TransformStream({ transform(chunk, out) { got += chunk.byteLength; tell({ got, size, kept, format }); out.enqueue(chunk); }, flush() { tell({ got, size, kept, format, all: true }); } });
  let body = answer.body.pipeThrough(count);
  if (!open) body = body.pipeThrough(new DecompressionStream(pick.format));
  return new Response(body, { headers: { 'content-type': 'application/wasm' } });
}
// What the policy of this page keeps SolidCraft from reaching; the tests list it.
window.refused = [];
addEventListener('error', (e) => tell({ error: String(e.message) })); addEventListener('unhandledrejection', (e) => tell({ error: String(e.reason?.message ?? e.reason) }));
addEventListener('securitypolicyviolation', (e) => { window.refused.push({ what: e.violatedDirective, where: e.blockedURI }); });
try {
  const wasm = await init({ module_or_path: program() });
  window.wasmBindings = bindings;
  dispatchEvent(new CustomEvent('TrunkApplicationStarted', { detail: { wasm } }));
} catch (e) { tell({ failed: String(e?.message ?? e) }); throw e; }
