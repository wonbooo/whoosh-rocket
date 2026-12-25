import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export const platform = 'windows-x86_64';
const read = (file) => readFileSync(file, 'utf8').trim();
const json = (file) => JSON.parse(read(file));
function meta(version, repo) {
  assert.match(
    version,
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    'Only stable versions may update latest',
  );
  assert.match(repo, /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);
  const name = 'whoosh-rocket_' + version + '_x64-setup.exe';
  return {
    name,
    url:
      'https://github.com/' +
      repo +
      '/releases/download/v' +
      version +
      '/' +
      name,
  };
}
export function prepare(source, output, version, repo) {
  const { name, url } = meta(version, repo);
  const files = readdirSync(source).filter((f) =>
    f.endsWith('_' + version + '_x64-setup.exe'),
  );
  assert.equal(
    files.length,
    1,
    'Expected one x64 NSIS bundle matching the tag',
  );
  const binary = path.join(source, files[0]);
  const signature = read(binary + '.sig');
  assert.ok(
    signature.length > 0 && statSync(binary).size > 0,
    'Expected a nonempty installer and signature',
  );
  mkdirSync(output, { recursive: true });
  copyFileSync(binary, path.join(output, name));
  copyFileSync(binary + '.sig', path.join(output, name + '.sig'));
  writeFileSync(
    path.join(output, 'latest.json'),
    JSON.stringify(
      {
        version,
        pub_date: new Date().toISOString(),
        platforms: { [platform]: { url, signature } },
      },
      null,
      2,
    ) + '\n',
  );
  verify(output, version, repo);
}
export function verify(output, version, repo, original) {
  const { name, url } = meta(version, repo);
  const files = [name, name + '.sig', 'latest.json'].sort();
  assert.deepEqual(
    readdirSync(output).sort(),
    files,
    'Unexpected or missing release assets',
  );
  const manifest = json(path.join(output, 'latest.json'));
  assert.equal(manifest.version, version);
  assert.ok(Number.isFinite(Date.parse(manifest.pub_date)));
  assert.deepEqual(Object.keys(manifest.platforms), [platform]);
  const entry = manifest.platforms[platform];
  assert.equal(entry.url, url);
  const installer = path.join(output, name);
  assert.ok(statSync(installer).size > 0);
  const signature = read(installer + '.sig');
  assert.ok(signature);
  assert.equal(entry.signature, signature);
  if (original) {
    const digest = (base, file) =>
      createHash('sha256')
        .update(readFileSync(path.join(base, file)))
        .digest('hex');
    for (const file of files)
      assert.equal(
        digest(output, file),
        digest(original, file),
        file + ' changed after upload',
      );
  }
  return installer;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , action, folder, original] = process.argv;
  const config = json('src-tauri/tauri.conf.json');
  const version = config.version;
  const repo = process.env.GITHUB_REPOSITORY;
  assert.equal(
    process.env.GITHUB_REF_NAME,
    'v' + version,
    'Tag must match Tauri version',
  );
  assert.equal(json('package.json').version, version);
  assert.equal(
    read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
    version,
  );
  assert.deepEqual(config.plugins.updater.endpoints, [
    'https://github.com/' + repo + '/releases/latest/download/latest.json',
  ]);
  if (action === 'prepare')
    prepare('src-tauri/target/release/bundle/nsis', folder, version, repo);
  else
    assert.ok(
      action === 'verify' && original,
      'Expected prepare or verify and original asset directory',
    );
  const exe = verify(folder, version, repo, original);
  execFileSync(
    'cargo',
    [
      'run',
      '--locked',
      '--manifest-path',
      'src-tauri/Cargo.toml',
      '--example',
      'check_update',
      '--',
      exe,
      exe + '.sig',
    ],
    { stdio: 'inherit' },
  );
}
