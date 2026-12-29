// Starts a headless Chrome on one page and runs JavaScript in it. For a machine whose screen may be
// locked: requestAnimationFrame is a 16 ms timer there.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** For a computer without a graphics card: SLOW=4 makes every time limit four times as long. CHROME_ARGS: more switches, such as --no-sandbox. */
export const SLOW = Number(process.env.SLOW ?? 1);
const EXTRA = (process.env.CHROME_ARGS ?? '').split(' ').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TIMER = 'window.requestAnimationFrame=(f)=>setTimeout(()=>f(performance.now()),16);window.requestAnimationFrame.isTimer=true;window.cancelAnimationFrame=(i)=>clearTimeout(i);';

/** Every Chrome started here ends with this process, whatever ends it (SIGKILL excepted). */
const started = new Set(), endAll = (how) => { for (const p of started) p.kill(how); };
process.on('exit', () => endAll('SIGKILL'));
// Stopped early: Chrome is asked to quit, and has 5 s for it.
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, async () => { endAll('SIGTERM'); for (let i = 0; started.size && i < 50; i++) await sleep(100); process.exit(1); });

/** `prepare(send)`: before the page is opened. `onEvent`: everything Chrome reports. `args`: more switches.
 *  `asUsual`: with the slow timers Chrome gives a page nobody sees; otherwise every page is served as if it were in front.
 *  `profile`: a folder to keep between runs, as a person's browser would; otherwise a new one that is removed. */
export async function open(url, { chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', size = '1400,900', profile = null, startMs = 30_000 * SLOW, limitMs = 0, args = [], prepare = null, onEvent = null, asUsual = false } = {}) {
  const dir = profile ?? await mkdtemp(join(tmpdir(), 'cad-chrome-'));
  const p = spawn(chrome, ['--headless=new', '--no-first-run', `--window-size=${size}`, '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    ...(asUsual ? [] : ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']), '--disable-background-networking', '--mute-audio',
    '--disable-features=WebRtcHideLocalIpsWithMdns,MacAppCodeSignClone', ...EXTRA, ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  started.add(p);
  const over = new Promise((r) => p.once('exit', () => { started.delete(p); r(true); })); p.once('error', () => started.delete(p));
  const close = async () => { p.kill(); if (!(await Promise.race([over, sleep(5000)]))) { p.kill('SIGKILL'); await Promise.race([over, sleep(5000)]); } if (!profile) await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}); };
  /** As when the power goes: no goodbye, nothing written that was not written already. */
  const crash = async () => {
    // Its crash reporter outlives it, and nothing in its command line says whose it is.
    let kids = []; try { kids = execFileSync('/usr/bin/pgrep', ['-P', String(p.pid)], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number); } catch { /* none */ }
    p.kill('SIGKILL'); await Promise.race([over, sleep(5000)]); await sleep(300);
    for (const k of kids) try { process.kill(k, 'SIGTERM'); } catch { /* gone already */ }
  };
  try {
    const port = await new Promise((ok, no) => {
      let text = ''; const t = setTimeout(() => no(new Error('Chrome did not start')), startMs);
      p.once('error', no); p.once('exit', () => no(new Error('Chrome ended at once: ' + text.slice(-300))));
      p.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/[\d.]+:(\d+)\//); if (m) { clearTimeout(t); ok(m[1]); } });
    });
    const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
    const attach = async (target, prepare, onEvent) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0; const waiting = new Map(), broken = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      waiting.get(d.id)?.(d.result ?? { failed: d.error }); waiting.delete(d.id);
      if (d.method) onEvent?.(d);
      if (d.method === 'Runtime.exceptionThrown') broken.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    };
    let gone = false;
    ws.onclose = () => { gone = true; for (const f of waiting.values()) f({ failed: { message: 'Chrome is gone' } }); waiting.clear(); };
    const send = (method, params = {}) => new Promise((r) => { if (gone) return r({ failed: { message: 'Chrome is gone' } }); waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    /** The value of an expression in the page, awaited. Throws what the page throws, or that there was no answer within `limit` ms. */
    const run = async (expression, most = limitMs) => {
      const limit = most * SLOW;
      const asked = send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      let t; const r = await (limit ? Promise.race([asked, new Promise((ok) => { t = setTimeout(() => ok({ failed: { message: `no answer within ${limit / 1000} s: ${expression.slice(0, 80)}` } }), limit); })]) : asked);
      clearTimeout(t);
      if (r?.failed) throw new Error(r.failed.message);
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? String(r.exceptionDetails.exception?.value ?? r.exceptionDetails.text));
      return r?.result?.value;
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: TIMER });
    await prepare?.(send);
    /** Puts another tab in front of this page, or this page back in front. */
    const front = async (mine) => { const at = `http://127.0.0.1:${port}/json/`; if (mine) await fetch(`${at}activate/${target.id}`); else await fetch(`${at}new?about:blank`, { method: 'PUT' }).then((r) => r.json()).then((t) => fetch(`${at}activate/${t.id}`)); };
    /** Another tab in the same browser. `copy`: made from this page, so that it starts with a copy of its session storage, as a duplicated tab does. */
    const another = async (url, { copy = false, prepare = null, onEvent = null } = {}) => {
      const were = new Set((await pages()).map((t) => t.id)); if (copy) await send('Runtime.evaluate', { expression: "window.open('about:blank') && 1", userGesture: true }); else await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
      let made; for (let i = 0; !(made = (await pages()).find((t) => !were.has(t.id))); i++) { if (i > 50) throw new Error('no new tab'); await sleep(100); }
      const tab = await attach(made, prepare, onEvent); await tab.send('Page.navigate', { url }); return tab;
    };
    return { send, run, close, crash, broken, sleep, front, another };
    };
    const page = await attach(target, prepare, onEvent); await page.send('Page.navigate', { url }); return page;
  } catch (e) { await close(); throw e; }
}
