import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  cpSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepare, verifyDesktopRelease } from './release.mjs';

const version = '1.2.3',
  repo = 'sample/rocket';
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'whoosh-release-test-'));
  t.after(() => {
    const resolved = path.resolve(root);
    assert.equal(path.dirname(resolved), path.resolve(tmpdir()));
    assert.match(
      path.basename(resolved),
      /^whoosh-release-test-[a-zA-Z0-9]{6}$/,
    );
    rmSync(resolved, { recursive: true, force: true });
  });
  const input = path.join(root, 'in'),
    output = path.join(root, 'out'),
    download = path.join(root, 'check');
  mkdirSync(input);
  const exe = path.join(input, '咻咻小火箭_1.2.3_x64-setup.exe');
  writeFileSync(exe, 'simulated package');
  writeFileSync(exe + '.sig', 'simulated signature');
  return { exe, input, output, download };
}
const macFiles = [
  'whoosh-rocket-universal.dmg',
  'whoosh-rocket-universal.app.zip',
  'whoosh-rocket-universal.app.tar.gz',
];
const linuxFiles = [
  'whoosh-rocket_1.2.3_amd64.deb',
  'whoosh-rocket-1.2.3-1.x86_64.rpm',
  'whoosh-rocket_1.2.3_amd64.AppImage',
];
const windows = 'whoosh-rocket_1.2.3_x64-setup.exe';
const macUpdate = 'whoosh-rocket_1.2.3_macos-universal.app.tar.gz';
const unixUpdates = [macUpdate, ...linuxFiles];
const targets = {
  'windows-x86_64': windows,
  'darwin-x86_64': macUpdate,
  'darwin-aarch64': macUpdate,
  'linux-x86_64-deb': linuxFiles[0],
  'linux-x86_64-rpm': linuxFiles[1],
  'linux-x86_64-appimage': linuxFiles[2],
};

function desktopFixture(t) {
  const { input, output, download, exe } = fixture(t);
  function packages(os, files) {
    const folder = path.join(input, os);
    mkdirSync(folder);
    const lines = files.map((name) => {
      const content = 'sample ' + name;
      writeFileSync(path.join(folder, name), content);
      return createHash('sha256').update(content).digest('hex') + '  ' + name;
    });
    writeFileSync(path.join(folder, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
    return folder;
  }
  const mac = packages('macos', macFiles);
  const linux = packages('linux', linuxFiles);
  const signed = [];
  const sign = (file, appVersion) => {
    assert.equal(appVersion, version);
    signed.push(path.basename(file));
    writeFileSync(file + '.sig', 'signature for ' + path.basename(file) + '\n');
  };
  const stage = (signer = sign) =>
    prepare(input, output, version, repo, mac, linux, signer);
  return { input, exe, output, download, mac, linux, stage, signed };
}

it('signs each Unix update once and preserves the original Windows channel', (t) => {
  const { output, download, stage, signed } = desktopFixture(t);
  stage();
  assert.deepEqual(signed.sort(), [...unixUpdates].sort());
  const files = [
    'latest.json',
    windows,
    windows + '.sig',
    'whoosh-rocket_1.2.3_macos-universal.dmg',
    'whoosh-rocket_1.2.3_macos-universal.app.zip',
    ...unixUpdates.flatMap((file) => [file, file + '.sig']),
  ].sort();
  assert.deepEqual(
    readdirSync(output).sort(),
    ['SHA256SUMS.txt', ...files].sort(),
  );
  const manifest = JSON.parse(
    readFileSync(path.join(output, 'latest.json'), 'utf8'),
  );
  assert.equal(manifest.version, version);
  assert.deepEqual(
    Object.keys(manifest.platforms).sort(),
    Object.keys(targets).sort(),
  );
  for (const [target, file] of Object.entries(targets)) {
    assert.deepEqual(manifest.platforms[target], {
      url: 'https://github.com/sample/rocket/releases/download/v1.2.3/' + file,
      signature:
        file === windows ? 'simulated signature' : 'signature for ' + file,
    });
  }
  const lines = files.map((file) => {
    const bytes = readFileSync(path.join(output, file));
    return createHash('sha256').update(bytes).digest('hex') + '  ' + file;
  });
  assert.equal(
    readFileSync(path.join(output, 'SHA256SUMS.txt'), 'utf8'),
    lines.join('\n') + '\n',
  );
  cpSync(output, download, { recursive: true });
  const verified = verifyDesktopRelease(download, version, repo, output);
  assert.deepEqual(
    verified.map((p) => path.basename(p)).sort(),
    [windows, ...unixUpdates].sort(),
  );
  for (const file of [...files, 'SHA256SUMS.txt']) {
    const target = path.join(download, file);
    const bytes = readFileSync(target);
    writeFileSync(target, 'changed');
    assert.throws(
      () => verifyDesktopRelease(download, version, repo, output),
      /changed after upload/,
    );
    writeFileSync(target, bytes);
  }
});

it('uses the Tauri CLI to bind the app version to all Unix update signatures with a throwaway key', (t) => {
  const { input, output, mac, linux } = desktopFixture(t);
  const cli = fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js'));
  const key = path.join(input, 'fixture.key');
  execFileSync(
    process.execPath,
    [cli, 'signer', 'generate', '--ci', '-w', key],
    { stdio: 'ignore' },
  );
  // Only the isolated subprocess receives this disposable key.
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      "import { prepare } from './scripts/release.mjs'; prepare(...process.argv.slice(1))",
      input,
      output,
      version,
      repo,
      mac,
      linux,
    ],
    {
      env: {
        ...process.env,
        TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, 'utf8').trim(),
        TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
      },
    },
  );
  verifyDesktopRelease(output, version, repo);
  for (const file of unixUpdates) {
    const signature = readFileSync(path.join(output, file + '.sig'), 'utf8');
    const comment = Buffer.from(signature, 'base64')
      .toString('utf8')
      .split('\n')[2];
    assert.match(comment, /^trusted comment: .*\tversion:1\.2\.3$/);
    assert.ok(comment.includes('\tfile:' + file + '\t'));
  }
});

it('rejects incomplete drafts, broken checksums and unexpected release files', (t) => {
  const { output, stage } = desktopFixture(t);
  mkdirSync(output);
  assert.throws(() => verifyDesktopRelease(output, version, repo), /missing/);
  stage();
  const sums = path.join(output, 'SHA256SUMS.txt');
  writeFileSync(sums, 'not a checksum');
  assert.throws(() => verifyDesktopRelease(output, version, repo), /checksum/);
  writeFileSync(path.join(output, 'local.db'), 'unexpected');
  assert.throws(
    () => verifyDesktopRelease(output, version, repo),
    /Unexpected/,
  );
});

it('blocks missing NSIS signatures, conflicting tags, invalid versions and stale staging files', (t) => {
  const { input, output, exe, mac, linux, stage, signed } = desktopFixture(t);
  for (const bad of ['1.2.4', 'v1.2.3', '1.2.3-alpha'])
    assert.throws(() => prepare(input, output, bad, repo, mac, linux));
  mkdirSync(output);
  writeFileSync(path.join(output, 'old.sig'), 'stale');
  assert.throws(stage, /must be empty/);
  rmSync(exe + '.sig');
  assert.throws(stage, /ENOENT/);
  assert.deepEqual(signed, []);
});

it('cannot produce an update manifest when one signature is missing', (t) => {
  const { stage, output } = desktopFixture(t);
  assert.throws(
    () =>
      stage((file) => {
        if (!file.endsWith('.rpm')) writeFileSync(file + '.sig', 'present');
      }),
    /ENOENT/,
  );
  assert.ok(!readdirSync(output).includes('latest.json'));
});

for (const field of [
  'url',
  'signature',
  'version',
  'missing target',
  'wrong package',
  'Linux fallback',
  'date',
])
  it('blocks invalid manifest ' + field, (t) => {
    const { output, stage } = desktopFixture(t);
    stage();
    const file = path.join(output, 'latest.json');
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const entries = data.platforms;
    if (field === 'version') data.version = '0.0.1';
    else if (field === 'date') data.pub_date = 'invalid';
    else if (field === 'missing target') delete entries['darwin-aarch64'];
    else if (field === 'wrong package')
      entries['linux-x86_64-deb'] = entries['linux-x86_64-rpm'];
    else if (field === 'Linux fallback')
      entries['linux-x86_64'] = entries['linux-x86_64-appimage'];
    else entries['darwin-x86_64'][field] = 'invalid';
    writeFileSync(file, JSON.stringify(data));
    assert.throws(
      () => verifyDesktopRelease(output, version, repo),
      (error) =>
        error.code === 'ERR_ASSERTION' && !error.message.includes('checksum'),
    );
  });

for (const problem of [
  'missing',
  'wrong version',
  'extra',
  'empty',
  'changed',
  'bad checksum list',
]) {
  it('stops before combining packages for ' + problem, (t) => {
    const { mac, linux, stage, signed } = desktopFixture(t);
    const deb = path.join(linux, linuxFiles[0]);
    if (problem === 'missing') rmSync(path.join(linux, linuxFiles[2]));
    if (problem === 'wrong version')
      renameSync(deb, deb.replace('1.2.3_', '1.2.4_'));
    if (problem === 'extra')
      writeFileSync(path.join(mac, '.env'), 'unexpected');
    if (problem === 'empty') writeFileSync(path.join(linux, linuxFiles[1]), '');
    if (problem === 'changed')
      writeFileSync(path.join(mac, macFiles[0]), 'different');
    if (problem === 'bad checksum list')
      writeFileSync(path.join(mac, 'SHA256SUMS.txt'), 'bad  ../other');
    assert.throws(stage);
    assert.deepEqual(signed, []);
  });
}
