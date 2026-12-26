// Writes the demo as plain files into dist/: any static file server can serve them.
//   npm run build -- [--cad <unpacked web build>] [--base /examples/cad/] [--formats brotli,gzip] [--privacy <address>]
//   … --signal https://signal.example.com   another jsflow service, for tests
//   … --share https://jsflow.com/examples/cad/   only for jsflow.com: the page's one address, for search engines and for the card that a link to it shows
//   … --signal http://localhost:8792       a service on this computer, for tests: the folder is dist-local/ then
// The app's publishable key comes from JSFLOW_KEY or from the file .jsflow-key (not in git).
// --base makes all addresses absolute, for a server that also answers without the last slash. Without it they are relative,
// and the folder works anywhere. Packing the program with Brotli takes about ten minutes the first time; the result is kept in cad/packed.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';
import { build } from 'esbuild';
import { NAME, PREFIX } from '../src/name.js';
import { trouble } from './check-output.js';

/** SHA-256 of the program in SolidCraft's own web release 0.69.2: a build with it is called SolidCraft on the page. */
const RELEASED = '2345c73734ee584779006ae7ea705880950d11b82b3618220a67454304681b6f';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (name) => readFile(join(root, 'src', name), 'utf8');
const arg = (name, otherwise = null) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? otherwise : process.argv[i + 1];
};
const stop = (why) => {
  console.error(why);
  process.exit(2);
};

const signal = arg('signal', '');
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(signal);
if (signal && !local && !/^https:\/\/[\w.-]+$/.test(signal)) stop('--signal is an address without a path, with https unless it is on this computer');
const out = arg('out', join(root, local ? 'dist-local' : 'dist'));
const cad = arg('cad', join(root, 'cad/solidcraft-web-0.69.2'));
const base = arg('base', './');
const privacy = arg('privacy', '');
const share = arg('share', '');
if (base !== './' && !/^\/([\w-]+\/)*$/.test(base)) stop('--base begins and ends with a slash, such as /examples/cad/');
if (share && !/^https:\/\/[\w.-]+\/([\w-]+\/)*$/.test(share)) stop('--share is the full address of the page, such as https://jsflow.com/examples/cad/');
if (!existsSync(join(cad, 'build.json'))) stop(`no web build of the CAD program in ${cad}: run "npm run cad" first`);
const key = (process.env.JSFLOW_KEY ?? (await readFile(join(root, '.jsflow-key'), 'utf8').catch(() => ''))).trim();
if (!/^pk_[A-Za-z0-9_-]{8,}$/.test(key)) stop('no publishable key: set JSFLOW_KEY, or write it into the file .jsflow-key');

// What the two pages may load and contact. No response headers are needed, but a server's own policy must allow as much.
// jsflow's rule: the general name, and every name under it (the regions).
const service = signal || 'https://signal.jsflow.com';
const jsflow = local ? service : `${service} ${service.replace('://', '://*.')}`;
const PAGE = `default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ${jsflow}; frame-src 'self'; base-uri 'none'; form-action 'none'`;
// The CAD program may talk to its own server and to nobody else: no usage statistics, no look for updates.
const FRAME = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data:; base-uri 'none'; form-action 'none'";
const policy = (text) => `<meta http-equiv="Content-Security-Policy" content="${text}">`;

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'program'), { recursive: true });

// ---- the CAD program: its files as they are, but without its start page, its offline worker, and what only those two use
const names = await readdir(cad);
const one = (re) => {
  const found = names.filter((n) => re.test(n));
  if (found.length !== 1) throw new Error(`${re}: ${found.length} files in ${cad}`);
  return found[0];
};
const script = one(/^solidcraft-web-[0-9a-f]+\.js$/);
const wasm = one(/_bg\.wasm$/);
const style = one(/^loading-.*\.css$/);
const listed = JSON.parse(await readFile(join(cad, 'build.json'), 'utf8'));
const sum = listed.files.find((f) => f.file === wasm).sha256;
const version = listed.version.split('-')[0];
const released = sum === RELEASED;
const hash = createHash('sha256');
for await (const chunk of createReadStream(join(cad, wasm))) hash.update(chunk);
if (hash.digest('hex') !== sum) throw new Error('the program is not the one its build.json lists');
const LEFT_OUT = [wasm, 'index.html', 'sw.js', 'build.json', 'manifest.webmanifest', 'README.md', 'icons', 'solidcraft-mark.svg', 'favicon.svg', 'logo-light.svg'];
for (const name of names.filter((n) => !LEFT_OUT.includes(n))) {
  // Some servers take a name without an ending for a page: licence files get one.
  const plain = !extname(name) && (await stat(join(cad, name))).isFile();
  await cp(join(cad, name), join(out, 'program', plain ? `${name}.txt` : name), { recursive: true });
}

// The program is packed here, because servers do not pack a file of this size. If the server sends the Brotli file with
// "Content-Encoding: br", the browser unpacks it on the way; the gzip file the page unpacks itself.
const whole = (await stat(join(cad, wasm))).size;
const packed = join(root, 'cad/packed');
await mkdir(packed, { recursive: true });
const PACK = {
  gzip: () => createGzip({ level: 9 }),
  brotli: () =>
    createBrotliCompress({
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: whole },
    }),
};
async function pack(format) {
  const kept = join(packed, `${sum.slice(0, 12)}.${format}`);
  if (!existsSync(kept)) {
    const began = Date.now();
    const part = `${kept}.${process.pid}`;
    await pipeline(createReadStream(join(cad, wasm)), PACK[format](), createWriteStream(part));
    await rename(part, kept);
    console.log(`${format}: ${Math.round((Date.now() - began) / 1000)} s to pack`);
  }
  // Not named .gz or .br: some servers would unpack or relabel it on the way.
  const file = `program-${sum.slice(0, 12)}-${format}.bin`;
  await copyFile(kept, join(out, 'program', file));
  return { format, file, size: (await stat(kept)).size };
}
const forms = (await Promise.all(arg('formats', 'brotli,gzip').split(',').map(pack))).sort((a, b) => a.size - b.size);

// ---- our own files, named after their contents: a browser may keep them for ever, and never puts an old one beside a new page
async function named(folder, name, text) {
  const file = name.replace(/\.(?=[^.]+$)/, `-${createHash('sha256').update(text).digest('hex').slice(0, 8)}.`);
  await writeFile(join(out, folder, file), text);
  return file;
}
// graphics.js stands in the same file: the frame then starts with one request less.
const graphics = (await src('graphics.js')).replace('export function', 'function').trim();
const embedScript = await named(
  'program',
  'embed.js',
  (await src('embed.js')).replace("import { prepareInTheBackground } from './graphics.js';", () => graphics).replace('__SCRIPT__', script).replace('__PACKED__', JSON.stringify(forms)).replace('__WHOLE__', String(whole)).replace('__PREFIX__', PREFIX),
);
const embedPage = await named(
  'program',
  'embed.html',
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${policy(FRAME)}
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<meta name="robots" content="noindex">
<title>The CAD program</title>
<link rel="stylesheet" href="./${style}">
<link rel="modulepreload" href="./${script}">
<script type="module" src="./${embedScript}"></script>
</head>
<body>
<canvas id="solidcraft_canvas"></canvas>
<div id="solidcraft_loading"></div>
</body>
</html>
`,
);

const files = {
  worker: base + (await named('', 'worker.js', await readFile(join(root, 'node_modules/jsflow-sdk/worker.js'), 'utf8'))),
  embed: `${base}program/${embedPage}`,
  start: base + (await named('', 'start.json', await src('start.json'))),
};
const made = await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  write: false,
  legalComments: 'none',
  define: { __JSFLOW_KEY__: JSON.stringify(key), __SIGNAL__: JSON.stringify(signal), __FILES__: JSON.stringify(files) },
});
const appScript = await named('', 'app.js', made.outputFiles[0].text);
const appStyle = await named('', 'style.css', await src('style.css'));
const put = (page, from, to) => {
  if (page.split(from).length !== 2) throw new Error(`${from} is not in index.html once`);
  return page.replace(from, to);
};
// A changed build is not called SolidCraft, only based on it.
const link = '<a href="https://solidcraft.io" target="_blank" rel="noopener">SolidCraft</a>';
const line = released ? `Runs ${link} ${version}, an open source CAD program.` : `The CAD program is based on ${link} ${version}, an open source project.`;
let page = (await src('index.html')).replaceAll('__NAME__', NAME).replaceAll('__CAD_LINE__', line);
page = put(page, '<!--policy-->', policy(PAGE));
// The icons for the browser's tab stand in the page itself. A browser that shows an SVG there takes the second.
const icon = async (file, type, more = '') => `<link rel="icon" type="${type}"${more} href="data:${type};base64,${(await readFile(join(root, 'src', file))).toString('base64')}">`;
page = put(page, '<!--icons-->', `${await icon('icon-32.png', 'image/png', ' sizes="32x32"')}\n${await icon('icon.svg', 'image/svg+xml')}`);
// Only for the page at that address: a copy somewhere else must not say that it is this one.
const summary = /name="description" content="([^"]*)"/.exec(page)[1], cardOf = () => {
  const title = `${NAME} · jsflow examples`, card = { type: 'website', site_name: 'jsflow', title, description: summary, url: share, image: new URL(`/og${new URL(share).pathname.replace(/\/$/, '')}.png`, share).href, 'image:width': 1200, 'image:height': 630, 'image:alt': `jsflow examples: ${NAME}. ${summary}` };
  return [`<link rel="canonical" href="${share}">`, ...Object.entries(card).map(([k, v]) => `<meta property="og:${k}" content="${v}">`), '<meta name="twitter:card" content="summary_large_image">'].join('\n');
};
page = put(page, '<!--share-->\n', share ? cardOf() + '\n' : '');
page = put(page, './style.css', base + appStyle);
page = put(page, './app.js', base + appScript);
page = page.replaceAll('./LICENSES.txt', `${base}LICENSES.txt`);
page = page.replaceAll('<!--privacy-->', privacy ? ` <a href="${privacy}" target="_blank" rel="noopener">Privacy notice</a>` : '');
await writeFile(join(out, 'index.html'), page);

// ---- licences
async function licence(name) {
  const folder = join(root, 'node_modules', name);
  const { version } = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
  for (const file of ['LICENSE', 'LICENSE.md']) {
    const text = await readFile(join(folder, file), 'utf8').catch(() => null);
    if (text) return `${name} ${version}\n\n${text.trim()}\n`;
  }
  throw new Error(`no licence text for ${name}`);
}
const PACKAGES = ['yjs', 'lib0', 'y-protocols', 'y-indexeddb', 'y-jsflow', 'isomorphic.js', 'jsflow-sdk'];
const about = `${NAME}

Copyright (c) 2026 Precisit AB. MIT License.

The CAD program in the folder program/ is ${released ? '' : 'a changed build, based on '}SolidCraft ${version}, an open source project
(https://solidcraft.io), MIT OR Apache-2.0.${names.includes('CHANGES.txt') ? ' What was changed is in program/CHANGES.txt.' : ''} This page is not affiliated with SolidCraft or endorsed by its makers.
The part that a new page begins with (start-….json) is made from an example of SolidCraft's, under the same licences.
The licence texts are in program/: LICENSE-MIT.txt, LICENSE-APACHE.txt, NOTICE.txt, THIRD-PARTY-LICENSES.txt${names.includes('LICENSE-BRAND') ? ', and LICENSE-BRAND.txt for its\nname and icons' : ''}.
This page starts the program in a frame of its own: the program's start page and offline worker are left out, it speaks
English here, and it may contact nobody but the server it came from.
`;
const rule = `\n${'-'.repeat(100)}\n\n`;
await writeFile(join(out, 'LICENSES.txt'), [about, await readFile(join(root, 'LICENSE'), 'utf8'), ...(await Promise.all(PACKAGES.map(licence)))].join(rule));

// ---- a last look: nothing in it that must not be there
const wrong = await trouble(out, { local });
if (wrong.length) stop(`not a folder to publish:\n${wrong.map((w) => `  ${w}`).join('\n')}`);
const sizes = await Promise.all(
  (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map(async (f) => [join(f.parentPath, f.name).slice(out.length + 1), (await stat(join(f.parentPath, f.name))).size]),
);
sizes.sort((a, b) => b[1] - a[1]);
console.log(`${out}: ${sizes.length} files, ${(sizes.reduce((n, f) => n + f[1], 0) / 1e6).toFixed(1)} MB`);
for (const [name, bytes] of sizes.slice(0, 5)) console.log(`${(bytes / 1e6).toFixed(2).padStart(8)} MB  ${name}`);
