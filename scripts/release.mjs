import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const read = (file) => readFileSync(file, 'utf8').trim();
const json = (file) => JSON.parse(read(file));
const sums = 'SHA256SUMS.txt';
const digest = (base, file) =>
  createHash('sha256')
    .update(readFileSync(path.join(base, file)))
    .digest('hex');
function assets(version, repo) {
  assert.match(
    version,
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    'Only stable versions may update latest',
  );
  assert.match(repo, /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);
  const windows = `whoosh-rocket_${version}_x64-setup.exe`;
  const mac = `whoosh-rocket_${version}_macos-universal`;
  const macos = Object.fromEntries(
    ['dmg', 'app.zip', 'app.tar.gz'].map((ext) => [
      `whoosh-rocket-universal.${ext}`,
      `${mac}.${ext}`,
    ]),
  );
  const linux = {
    deb: `whoosh-rocket_${version}_amd64.deb`,
    rpm: `whoosh-rocket-${version}-1.x86_64.rpm`,
    appimage: `whoosh-rocket_${version}_amd64.AppImage`,
  };
  // The updater resolves the native bundle type first. Never use an AppImage
  // as a generic fallback for an unknown Linux installation.
  const targets = {
    'windows-x86_64': windows,
    'darwin-x86_64': macos['whoosh-rocket-universal.app.tar.gz'],
    'darwin-aarch64': macos['whoosh-rocket-universal.app.tar.gz'],
    'linux-x86_64-deb': linux.deb,
    'linux-x86_64-rpm': linux.rpm,
    'linux-x86_64-appimage': linux.appimage,
  };
  const updates = [...new Set(Object.values(targets))];
  const all = [
    'latest.json',
    windows,
    ...Object.values(macos),
    ...Object.values(linux),
    ...updates.map((file) => file + '.sig'),
  ].sort();
  return {
    windows,
    macos,
    linux: Object.values(linux),
    targets,
    updates,
    all,
    baseUrl: `https://github.com/${repo}/releases/download/v${version}/`,
  };
}

function platforms(output, { targets, baseUrl }) {
  return Object.fromEntries(
    Object.entries(targets).map(([target, file]) => {
      const signature = read(path.join(output, file + '.sig'));
      assert.ok(signature, 'Missing signature for ' + file);
      return [target, { url: baseUrl + file, signature }];
    }),
  );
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

function signPackage(file, version) {
  assert.ok(
    process.env.TAURI_SIGNING_PRIVATE_KEY,
    'Missing updater signing key',
  );
  const cli = fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js'));
  execFileSync(
    process.execPath,
    [cli, 'signer', 'sign', '--app-version', version, path.resolve(file)],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

export function prepare(
  source,
  output,
  version,
  repo,
  macDir,
  linuxDir,
  sign = signPackage,
) {
  const release = assets(version, repo);
  const { windows, macos, linux, updates, all } = release;
  const files = readdirSync(source).filter((f) =>
    f.endsWith('_' + version + '_x64-setup.exe'),
  );
  assert.equal(
    files.length,
    1,
    'Expected one x64 NSIS bundle matching the tag',
  );
  const binary = path.join(source, files[0]);
  for (const file of [binary, binary + '.sig']) {
    const info = lstatSync(file);
    assert.ok(info.isFile() && info.size > 0, 'Invalid Windows asset ' + file);
  }
  checkPackages(macDir, Object.keys(macos));
  checkPackages(linuxDir, linux);
  mkdirSync(output, { recursive: true });
  assert.deepEqual(readdirSync(output), [], 'Staging directory must be empty');
  copyFileSync(binary, path.join(output, windows));
  copyFileSync(binary + '.sig', path.join(output, windows + '.sig'));
  for (const [source, target] of Object.entries(macos))
    copyFileSync(path.join(macDir, source), path.join(output, target));
  for (const file of linux)
    copyFileSync(path.join(linuxDir, file), path.join(output, file));
  // NSIS is signed by tauri build. Only the trusted release job signs the
  // verified Unix artifacts, once per file even for a universal application.
  for (const file of updates)
    if (file !== windows) sign(path.join(output, file), version);
  const manifest = {
    version,
    pub_date: new Date().toISOString(),
    platforms: platforms(output, release),
  };
  writeFileSync(
    path.join(output, 'latest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  writeFileSync(
    path.join(output, sums),
    checksums(output, all).join('\n') + '\n',
  );
}

export function verifyDesktopRelease(output, version, repo, original) {
  const release = assets(version, repo);
  const { all, updates } = release;
  checkFiles(output, [...all, sums], original);
  const manifest = json(path.join(output, 'latest.json'));
  assert.equal(manifest.version, version);
  assert.ok(Number.isFinite(Date.parse(manifest.pub_date)));
  assert.deepEqual(manifest.platforms, platforms(output, release));
  assert.equal(
    readFileSync(path.join(output, sums), 'utf8'),
    checksums(output, all).join('\n') + '\n',
    'Invalid release checksum list',
  );
  return updates.map((file) => path.join(output, file));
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
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  assert.equal(
    read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
    version,
  );
  assert.deepEqual(config.plugins.updater.endpoints, [
    'https://github.com/' + repo + '/releases/latest/download/latest.json',
  ]);
  if (action === 'prepare') {
    assert.ok(input && linux, 'Expected both macOS and Linux packages');
    prepare(
      'src-tauri/target/release/bundle/nsis',
      folder,
      version,
      repo,
      input,
      linux,
    );
    delete process.env.TAURI_SIGNING_PRIVATE_KEY;
    delete process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  } else {
    assert.ok(
      action === 'verify' && input,
      'Expected prepare or verify and original asset directory',
    );
  }
  const installers = verifyDesktopRelease(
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
      ...installers.flatMap((file) => [file, file + '.sig']),
    ],
    { stdio: 'inherit' },
  );
}
