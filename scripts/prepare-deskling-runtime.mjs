import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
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
  'matte.ts',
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
if (process.platform === 'darwin') {
  // Include both slices even when an Intel Mac builds the universal application.
  const stage = mkdtempSync(join(tmpdir(), 'whoosh-hevc-'));
  try {
    const slices = ['arm64', 'x86_64'].map((arch) => {
      const out = join(stage, arch);
      execFileSync(
        'xcrun',
        [
          '--sdk',
          'macosx',
          'swiftc',
          '-O',
          '-target',
          arch + '-apple-macosx13.5',
          join(root, 'src-tauri', 'macos', 'hevc-alpha.swift'),
          '-o',
          out,
        ],
        { stdio: 'inherit' },
      );
      return out;
    });
    execFileSync('xcrun', ['lipo', '-create', ...slices, '-output', hevc]);
    execFileSync('codesign', ['--force', '--sign', '-', hevc]);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
} else if (!existsSync(hevc)) {
  writeFileSync(hevc, '');
}

console.log('deskling runtime pipeline ready');
