import {
  copyFileSync,
  lstatSync,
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
const sums = 'SHA256SUMS.txt';
const digest = (base, file) =>
  createHash('sha256')
    .update(readFileSync(path.join(base, file)))
    .digest('hex');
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
function checkFiles(output, files, original) {
  assert.deepEqual(
    readdirSync(output).sort(),
    [...files].sort(),
    'Unexpected or missing release assets',
  );
  for (const file of files) {
    const info = lstatSync(path.join(output, file));
    assert.ok(info.isFile() && info.size > 0, 'Invalid asset ' + file);
    if (original)
      assert.equal(
        digest(output, file),
        digest(original, file),
        file + ' changed after upload',
      );
  }
}

function verifyUpdate(output, version, repo) {
  const { name, url } = meta(version, repo);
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
  return installer;
}

function assets(version, repo) {
  const { name } = meta(version, repo);
  const windows = [name, name + '.sig', 'latest.json'];
  const macos = {
    'whoosh-rocket-universal.dmg': `whoosh-rocket_${version}_macos-universal.dmg`,
    'whoosh-rocket-universal.app.zip': `whoosh-rocket_${version}_macos-universal.app.zip`,
  };
  const linux = [
    `whoosh-rocket_${version}_amd64.deb`,
    `whoosh-rocket-${version}-1.x86_64.rpm`,
    `whoosh-rocket_${version}_amd64.AppImage`,
  ];
  const all = [...windows, ...Object.values(macos), ...linux].sort();
  return { windows, macos, linux, all };
}

export function verify(output, version, repo, original) {
  checkFiles(output, assets(version, repo).windows, original);
  return verifyUpdate(output, version, repo);
}

function checksums(folder, files) {
  return files.map((file) => `${digest(folder, file)}  ${file}`);
}

function checkPackages(folder, files) {
  checkFiles(folder, [...files, sums]);
  // Derive the allowed paths from the release version, never from a checksum file.
  assert.deepEqual(
    read(path.join(folder, sums)).split(/\r?\n/).sort(),
    checksums(folder, files).sort(),
    'Installer checksums do not match ' + folder,
  );
}

export function addDesktopPackages(output, version, repo, macDir, linuxDir) {
  verify(output, version, repo);
  const { macos, linux, all } = assets(version, repo);
  checkPackages(macDir, Object.keys(macos));
  checkPackages(linuxDir, linux);
  for (const [source, target] of Object.entries(macos))
    copyFileSync(path.join(macDir, source), path.join(output, target));
  for (const file of linux)
    copyFileSync(path.join(linuxDir, file), path.join(output, file));
  writeFileSync(
    path.join(output, sums),
    checksums(output, all).join('\n') + '\n',
  );
}

export function verifyDesktopRelease(output, version, repo, original) {
  const { all } = assets(version, repo);
  checkFiles(output, [...all, sums], original);
  assert.equal(
    readFileSync(path.join(output, sums), 'utf8'),
    checksums(output, all).join('\n') + '\n',
    'Invalid release checksum list',
  );
  return verifyUpdate(output, version, repo);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , action, folder, input, linux] = process.argv;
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
  if (action === 'prepare') {
    assert.ok(input && linux, 'Expected both macOS and Linux packages');
    prepare('src-tauri/target/release/bundle/nsis', folder, version, repo);
    addDesktopPackages(folder, version, repo, input, linux);
  } else {
    assert.ok(
      action === 'verify' && input,
      'Expected prepare or verify and original asset directory',
    );
  }
  const exe = verifyDesktopRelease(
    folder,
    version,
    repo,
    action === 'verify' ? input : undefined,
  );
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
