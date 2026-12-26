// The first visit of somebody whose Safari has never seen this page, and the second visit after it. On a Mac, with its own WebKit
// (webkit/visit.swift; needs Xcode's command line tools). Not Safari itself, but the same engine from the same system.
//   node test/browser/first-visit.js <address of the page> [--visits 5] [--seconds 120] [--out <folder>] [--memory]
// A first visit is more than an empty storage: macOS also keeps the graphics programs it has translated, for each app. So every
// visit here is made by an app with a new name, and what macOS kept for it is deleted afterwards. Exit 1 if one visit fails.
// --memory: how much memory each visit takes at most, with everything macOS counts as the app's (webkit/memory.py, ten looks a second).
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, otherwise) => { const i = process.argv.indexOf('--' + name); return i < 0 ? otherwise : process.argv[i + 1]; };
const page = process.argv[2], visits = Number(arg('visits', 5)), seconds = Number(arg('seconds', 120));
if (!/^https?:/.test(page ?? '')) { console.error('the address of the page?'); process.exit(2); }
const out = arg('out', fileURLToPath(new URL(`./results/first-visit-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}`, import.meta.url)));
await mkdir(out, { recursive: true });
const own = await mkdtemp(join(tmpdir(), 'first-visit-')), tool = join(own, 'visit');
execFileSync('swiftc', ['-O', '-o', tool, fileURLToPath(new URL('./webkit/visit.swift', import.meta.url))], { stdio: ['ignore', 'ignore', 'inherit'] });
const keptFor = execFileSync('getconf', ['DARWIN_USER_CACHE_DIR'], { encoding: 'utf8' }).trim();

/** In every frame: what goes wrong, and how long the page stood still at a time. */
const WATCH = `(() => { const where = window === top ? 'page' : 'frame', say = (what, text) => { try { webkit.messageHandlers.said.postMessage({ where, what, text: String(text) }); } catch {} };
  addEventListener('error', (e) => say('error', e.message)); addEventListener('unhandledrejection', (e) => say('error', e.reason?.message ?? e.reason)); addEventListener('securitypolicyviolation', (e) => say('refused', e.violatedDirective + ' ' + e.blockedURI));
  let last = performance.now(); if (where === 'page') setInterval(() => { const now = performance.now(); if (now - last > 1000) say('still', Math.round(now - last)); last = now; }, 100); })()`;
const ASK = `(() => { const load = document.getElementById('load'), cad = document.getElementById('cad')?.contentWindow?.solidcraft; return load ? { done: load.hidden && Boolean(cad) && document.querySelectorAll('#people li').length > 0, text: load.hidden ? 'open: ' + document.getElementById('title').textContent : document.getElementById('load-text').textContent } : { done: false, text: '' }; })()`;

/** The highest sum of one look, what it was made of, and the highest value macOS itself noted for each kind of process. */
function memory(text) {
  const all = text.split('\n').filter(Boolean).map((l) => JSON.parse(l)), top = all.reduce((a, b) => (b.all > a.all ? b : a)), last = all.findLast((l) => l.all > top.all / 4), most = {}, short = (n) => n.replace('com.apple.WebKit.', '').replace(/^first-visit-.*/, 'app');
  for (const l of all) for (const [name, pid, , max] of l.each) most[`${short(name)} ${pid}`] = Math.max(most[`${short(name)} ${pid}`] ?? 0, max);
  const kinds = {}; for (const [k, max] of Object.entries(most)) (kinds[k.replace(/ \d+$/, '')] ??= []).push(max);
  return `memory: ${top.all} MB at most, ${top.at} s after the start (${Object.entries(Object.groupBy(top.each, (p) => short(p[0]))).map(([k, ps]) => `${k} ${ps.reduce((n, p) => n + p[2], 0)}${ps.length > 1 ? ` in ${ps.length}` : ''}`).join(', ')}), ${last.all} MB at the end; each at its own highest: ${Object.entries(kinds).map(([k, v]) => `${k} ${v.sort((a, b) => b - a).join('+')}`).join(', ')}; ${all.length} looks`;
}

let failed = 0;
async function visit(name, app, store) {
  const lines = [], file = join(out, name), child = spawn(app, [page, String(seconds), WATCH, ASK, store, file + '.png'], { stdio: ['ignore', 'pipe', 'inherit'] }); let text = '';
  const looks = process.argv.includes('--memory') ? spawn('python3', ['-I', fileURLToPath(new URL('./webkit/memory.py', import.meta.url)), String(child.pid)], { stdio: ['ignore', 'pipe', 'inherit'] }) : null;
  let looked = ''; looks?.stdout.on('data', (d) => { looked += d; }); const seen = looks && new Promise((r) => looks.once('close', r));
  child.stdout.on('data', (d) => { text += d; }); const code = await new Promise((r) => child.once('exit', r));
  for (const l of text.split('\n').filter(Boolean)) lines.push(JSON.parse(l)); await writeFile(file + '.jsonl', text);
  const at = (f) => lines.find(f)?.at, open = at((l) => l.page?.startsWith('open:')), loaded = at((l) => l.page && !/^(Loading|$)/.test(l.page)), errors = lines.filter((l) => l.failed || ['error', 'refused'].includes(l.said?.what)).map((l) => l.failed ?? l.said.text), still = Math.max(0, ...lines.filter((l) => l.said?.what === 'still').map((l) => Number(l.said.text)));
  const good = code === 0 && open !== undefined && !errors.length; if (!good) failed++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name}: ${open === undefined ? 'did not open' : `open after ${open.toFixed(1)} s`}${loaded === undefined ? '' : `, loaded after ${loaded.toFixed(1)} s`}, stood still for ${(still / 1000).toFixed(1)} s at most${errors.length ? ' | ' + [...new Set(errors)].join(' | ') : ''}${open === undefined ? ` | last words: ${lines.filter((l) => l.page).at(-1)?.page}` : ''}`);
  if (looks) { await seen; await writeFile(file + '.memory.jsonl', looked); console.log('     ' + memory(looked)); }
}
console.log(`${new Date().toISOString()} ${page}, macOS ${execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()}, load ${execFileSync('sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' }).trim()}`);
for (let i = 1; i <= visits; i++) {
  const id = `first-visit-${process.pid}-${i}`, app = join(own, id), store = randomUUID(); await copyFile(tool, app); execFileSync('codesign', ['-f', '-s', '-', '-i', id, app], { stdio: 'ignore' });
  await visit(`first-${i}`, app, store); if (i === 1) await visit('second', app, store);
  for (const d of [...['GPU', 'WebContent', 'Networking'].map((k) => join(keptFor, `com.apple.WebKit.${k}+${id}`)), join(keptFor, id), join(homedir(), 'Library/WebKit', id), join(homedir(), 'Library/Caches', id), app]) await rm(d, { recursive: true, force: true });
}
await rm(own, { recursive: true, force: true }); console.log(failed ? `${failed} failed` : 'all passed', '| records:', out); process.exit(failed ? 1 : 0);
