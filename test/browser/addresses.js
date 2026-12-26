// Every address the browsers of a test contacted, from Chrome's own network logs: node test/browser/addresses.js <folder with net-*.json>
// Requests made by our pages (their initiator is the page's address) are kept apart from what Chrome does for itself.
// Writes requests.json beside them: every request of every browser, by who started it, without what follows a "?".
// Exit 1 if a page asked anybody but its own server and jsflow.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [dir, own = 'http://localhost:8080', local = null] = process.argv.slice(2),      // local: a jsflow service on this computer, for tests
  bump = (m, k, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const pages = new Map(), chrome = new Map(), names = new Map(), sockets = new Map(), all = []; let logs = 0, broken = 0;
for (const f of (await readdir(dir)).filter((n) => /^net-.*\.json$/.test(n)).sort()) {
  const lines = (await readFile(join(dir, f), 'utf8')).split('\n'); logs++;
  const seen = new Map(), types = {}; try { const head = lines[0].replace(/,\s*$/, ''); const c = JSON.parse(head.startsWith('{"constants"') ? head + '}' : head).constants; for (const [k, v] of Object.entries(c.logEventTypes)) types[v] = k; } catch { broken++; continue; }
  for (const line of lines.slice(1)) {
    let e; try { e = JSON.parse(line.replace(/^"events": \[/, '').replace(/[,\]}\s]*$/, (x) => (x.includes('}') ? x.slice(0, x.lastIndexOf('}') + 1) : ''))); } catch { try { e = JSON.parse(line.replace(/,\s*$/, '')); } catch { continue; } }
    const t = types[e.type], p = e.params ?? {};
    if (t === 'URL_REQUEST_START_JOB' && p.url && /^(https?|wss?):/.test(p.url)) {
      bump(seen, `${p.initiator ?? 'none'} ${p.method ?? 'GET'} ${p.url.split('?')[0]}`);
      const u = new URL(p.url), mine = p.initiator === own || (p.initiator === 'not an origin' && u.origin === own);     // the first page load has no initiator
      bump(mine ? pages : chrome, u.origin === own ? own : `${u.origin}${mine ? '' : ' (' + (p.initiator ?? 'no initiator') + ')'}`);
    }
    if (/^HOST_RESOLVER_(MANAGER|SYSTEM|DNS)?_?(REQUEST|JOB)$/.test(t) && p.host) bump(names, String(p.host).replace(/^https?:\/\//, ''));
    if ((t === 'UDP_BYTES_SENT' || t === 'UDP_CONNECT' || t === 'TCP_CONNECT_ATTEMPT' || t === 'TCP_CONNECT') && p.address) bump(sockets, `${t.startsWith('UDP') ? 'udp' : 'tcp'} ${p.address.replace(/:\d+$/, '')}`);
  }
  all.push({ log: f, requests: Object.fromEntries(seen) });
}
await writeFile(join(dir, 'requests.json'), JSON.stringify(all));
const show = (title, m) => { console.log(`\n${title}`); for (const [k, n] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 60)) console.log(`${String(n).padStart(7)}  ${k}`); if (!m.size) console.log('         none'); };
console.log(`${logs} logs${broken ? `, ${broken} without a readable head` : ''}`);
show('asked for by our pages', pages); show('asked for by Chrome itself', chrome); show('names looked up', names); show('network addresses', sockets);
const wrong = [...pages.keys()].filter((k) => k !== own && k !== local && !/^https:\/\/([a-z0-9-]+\.)*jsflow\.com$/.test(k)); console.log(wrong.length ? `\nNOT ALLOWED: ${wrong.join(', ')}` : `\nour pages asked only their own server and ${local ? 'the local jsflow service' : 'jsflow'}`); process.exit(wrong.length || !pages.size ? 1 : 0);
