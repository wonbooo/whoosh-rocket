import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const dest = join(root, 'runtime', 'pipeline');
mkdirSync(dest, { recursive: true });

for (const file of [
  'cli.ts',
  'config.ts',
  'ffmpeg.ts',
  'frames.ts',
  'chroma.ts',
  'normalize.ts',
  'encode.ts',
  'check.ts',
  'pr.ts',
  'import.ts',
]) {
  cpSync(join(root, 'pipeline', file), join(dest, file));
}

const hevc = join(root, 'runtime', 'hevc-alpha');
if (!existsSync(hevc)) {
  writeFileSync(hevc, '');
}

console.log('deskling runtime pipeline ready');
