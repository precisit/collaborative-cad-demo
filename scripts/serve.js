// Serves dist/ on this computer:   npm start -- [folder] [port]
// It sends the Brotli file as a real server should: with "Content-Encoding: br".
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.otf': 'font/otf', '.ttf': 'font/ttf' };

/** `at`: the folder's address on this server, such as /examples/cad/. */
export function serve(folder, port, at = '/') {
  const top = resolve(folder);
  const server = createServer(async (request, answer) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const file = path.startsWith(at) ? normalize(join(top, path.slice(at.length) || 'index.html')) : null;
    const found = file?.startsWith(top + sep) && (await stat(file).catch(() => null));
    if (!found || !found.isFile()) return answer.writeHead(404).end('not here');
    const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': found.size, 'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable' };
    if (file.endsWith('-brotli.bin')) headers['content-encoding'] = 'br';
    answer.writeHead(200, headers);
    return request.method === 'HEAD' ? answer.end() : createReadStream(file).pipe(answer);
  });
  return new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', () => ok(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder = 'dist', port = '8080'] = process.argv.slice(2);
  await serve(folder, Number(port)).then(() => console.log(`http://localhost:${port}/`), (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Something else uses port ${port} on this computer. Another one: npm start -- ${folder} 8081. The app's key has to allow http://localhost:8081 then.` : e.message);
    process.exitCode = 1;
  });
}
