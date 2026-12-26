// What must not be in a folder that gets published: a home folder's path, a server on this computer, and source maps.
//   node scripts/check-output.js dist
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `local`: a build for tests, which may name a server on this computer. */
export async function trouble(folder, { local = false } = {}) {
  const wrong = [];
  for (const file of (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())) {
    const path = join(file.parentPath, file.name);
    const name = path.slice(folder.length + 1);
    const packed = /\.bin$/.test(name); // the packed program: not looked into
    const text = packed ? '' : (await readFile(path)).toString('latin1');
    const say = (what) => wrong.push(`${name}: ${what}`);
    if (/\.map$/.test(name)) say('a source map');
    if (/\/(Users|home)\/[a-z]/.test(text)) say('the path of a home folder');
    if (!local && /\.(js|html|json)$/.test(name) && !name.startsWith('program/solidcraft') && /\/\/(localhost|127\.0\.0\.1)/.test(text)) say('a server on this computer');
  }
  return [...new Set(wrong)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wrong = await trouble(process.argv[2] ?? 'dist', { local: process.argv.includes('--local') });
  console.log(wrong.length ? wrong.join('\n') : 'nothing in it that must not be there');
  process.exit(wrong.length ? 1 : 0);
}
