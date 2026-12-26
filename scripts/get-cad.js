// Gets SolidCraft's official web release, checks it, and unpacks it into cad/:   npm run cad
// The demo runs with these files as they are. They are not part of this repository and stay out of git.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const VERSION = '0.69.2';
const SHA256 = '14f0d6300f0b9bb408e80ad034a47ba99a0ced17409aaeecba95ef20a84da563'; // as in the release's SHA256SUMS.txt
const REPO = 'tangency-labs/solidcraft';
const cad = fileURLToPath(new URL('../cad', import.meta.url));
const folder = join(cad, `solidcraft-web-${VERSION}`);

const get = async (url) => {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
};

if (existsSync(join(folder, 'build.json'))) {
  console.log(`SolidCraft ${VERSION} is there already: ${folder}`);
} else {
  await mkdir(cad, { recursive: true });
  console.log(`Getting SolidCraft ${VERSION} (114 MB) …`);
  const zip = await get(`https://github.com/${REPO}/releases/download/v${VERSION}/solidcraft-web-${VERSION}.zip`);
  const sum = createHash('sha256').update(zip).digest('hex');
  if (sum !== SHA256) throw new Error(`the file is not the release: its SHA-256 is ${sum}`);
  const file = join(cad, 'solidcraft-web.zip');
  await writeFile(file, zip);
  // unzip on Linux; the tar of macOS and Windows reads zip files as well
  if (process.platform === 'linux') execFileSync('unzip', ['-q', '-o', file, '-d', cad]);
  else execFileSync(process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : '/usr/bin/tar', ['-xf', file, '-C', cad]);
  // The licence for its name and icons is not in the web release. It belongs beside every copy.
  await writeFile(join(folder, 'LICENSE-BRAND'), await get(`https://raw.githubusercontent.com/${REPO}/v${VERSION}/LICENSE-BRAND`));
  console.log(`Checked and unpacked: ${folder}`);
}
