// What the build looks for in the finished folder before anybody publishes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trouble } from '../scripts/check-output.js';

test('a home folder, a server on this computer and a source map are found', async (t) => {
  const at = await mkdtemp(join(tmpdir(), 'cad-output-')); t.after(() => rm(at, { recursive: true, force: true }));
  await writeFile(join(at, 'a.js'), '"/Us' + 'ers/ada/x"'); await writeFile(join(at, 'b.js'), 'fetch("http://localhost:1")'); await writeFile(join(at, 'c.js.map'), '');
  assert.deepEqual((await trouble(at)).sort(), ['a.js: the path of a home folder', 'b.js: a server on this computer', 'c.js.map: a source map']);
  assert.deepEqual((await trouble(at, { local: true })).sort(), ['a.js: the path of a home folder', 'c.js.map: a source map']);
});
