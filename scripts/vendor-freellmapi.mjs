import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const VERSION = '1.2.12';
const SHA256 =
  'bf31675b30cb2afb3559f5b65bf92a20651fa7bd0586c268716dca987bb49554';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'src-tauri', 'resources', 'freellmapi');
const marker = path.join(dest, '.vendor-version');
const entry = path.join(dest, 'server-dist', 'index.js');

async function ready() {
  try {
    const version = (await readFile(marker, 'utf8')).trim();
    await readFile(entry);
    return version === VERSION;
  } catch {
    return false;
  }
}

if (await ready()) {
  process.exit(0);
}

const urls = [
  `https://registry.npmmirror.com/dsh-freellmapi/-/dsh-freellmapi-${VERSION}.tgz`,
  `https://registry.npmjs.org/dsh-freellmapi/-/dsh-freellmapi-${VERSION}.tgz`,
];

const stage = path.join(os.tmpdir(), `whoosh-freellmapi-${VERSION}`);
const archive = path.join(stage, 'dsh-freellmapi.tgz');
await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });

let downloaded = false;
let lastError = '没有可用的下载地址';
for (const url of urls) {
  try {
    console.log(`下载 FreeLLMAPI ${VERSION}：${url}`);
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }
    await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
    downloaded = true;
    break;
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.error(`下载失败：${lastError}`);
  }
}
if (!downloaded) {
  console.error(`准备 FreeLLMAPI 失败：${lastError}`);
  process.exit(1);
}

const hash = createHash('sha256')
  .update(await readFile(archive))
  .digest('hex');
if (hash !== SHA256) {
  console.error(`FreeLLMAPI sha256 不匹配（期望 ${SHA256}，实际 ${hash}）`);
  process.exit(1);
}

const unpacked = path.join(stage, 'unpacked');
await mkdir(unpacked, { recursive: true });
const extracted = spawnSync('tar', ['-xzf', archive, '-C', unpacked], {
  stdio: 'inherit',
});
if (extracted.status !== 0) {
  console.error('解压 FreeLLMAPI 失败');
  process.exit(extracted.status ?? 1);
}

const vendor = path.join(unpacked, 'package', 'vendor');
try {
  await readFile(path.join(vendor, 'server-dist', 'index.js'));
} catch {
  console.error('FreeLLMAPI 包结构不完整（缺少 vendor/server-dist/index.js）');
  process.exit(1);
}

await rm(dest, { recursive: true, force: true });
await cp(vendor, dest, { recursive: true });
await writeFile(
  path.join(dest, 'package.json'),
  '{\n  "name": "whoosh-freellmapi-vendor",\n  "private": true,\n  "type": "module"\n}\n',
);
const license = path.join(unpacked, 'package', 'LICENSE');
try {
  await cp(license, path.join(dest, 'LICENSE.dsh-freellmapi'));
} catch {
  // The wrapper license is optional.
}
await writeFile(marker, `${VERSION}\n`);
await writeFile(path.join(dest, '.gitkeep'), '');
await rm(stage, { recursive: true, force: true });
console.log(`FreeLLMAPI ${VERSION} 已放到 src-tauri/resources/freellmapi`);
