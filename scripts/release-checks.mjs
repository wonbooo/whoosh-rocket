import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import {
  addDesktopPackages,
  prepare,
  verify,
  verifyDesktopRelease,
  platform,
} from './release.mjs';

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
it('keeps the product name, stages ASCII assets and checks a draft download byte for byte', (t) => {
  const { input, output, download } = fixture(t);
  prepare(input, output, version, repo);
  cpSync(output, download, { recursive: true });
  const exe = verify(download, version, repo, output);
  assert.equal(path.basename(exe), 'whoosh-rocket_1.2.3_x64-setup.exe');
  writeFileSync(exe, 'not the same');
  assert.throws(() => verify(download, version, repo, output), /changed/);
});
it('missing companion or incorrect tag fails before upload', (t) => {
  const { input, output, exe } = fixture(t);
  assert.throws(() => prepare(input, output, '1.2.4', repo));
  rmSync(exe + '.sig');
  assert.throws(() => prepare(input, output, version, repo));
});
for (const field of ['url', 'signature', 'version', 'platform'])
  it('blocks invalid ' + field, (t) => {
    const { input, output } = fixture(t);
    prepare(input, output, version, repo);
    const file = path.join(output, 'latest.json');
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (field === 'version') data.version = '0.0.1';
    else if (field === 'platform') data.platforms = {};
    else data.platforms[platform][field] = 'invalid';
    writeFileSync(file, JSON.stringify(data));
    assert.throws(() => verify(output, version, repo));
  });

const macFiles = [
  'whoosh-rocket-universal.dmg',
  'whoosh-rocket-universal.app.zip',
];
const linuxFiles = [
  'whoosh-rocket_1.2.3_amd64.deb',
  'whoosh-rocket-1.2.3-1.x86_64.rpm',
  'whoosh-rocket_1.2.3_amd64.AppImage',
];

function desktopFixture(t) {
  const { input, output, download } = fixture(t);
  prepare(input, output, version, repo);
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
  const stage = () => addDesktopPackages(output, version, repo, mac, linux);
  return { output, download, mac, linux, stage };
}

it('publishes all five Unix packages alongside an unchanged signed Windows update', (t) => {
  const { output, download, stage } = desktopFixture(t);
  const update = readFileSync(path.join(output, 'latest.json'));
  stage();
  const files = [
    'latest.json',
    'whoosh-rocket_1.2.3_x64-setup.exe',
    'whoosh-rocket_1.2.3_x64-setup.exe.sig',
    'whoosh-rocket_1.2.3_macos-universal.dmg',
    'whoosh-rocket_1.2.3_macos-universal.app.zip',
    ...linuxFiles,
  ].sort();
  assert.deepEqual(
    readdirSync(output).sort(),
    ['SHA256SUMS.txt', ...files].sort(),
  );
  assert.deepEqual(readFileSync(path.join(output, 'latest.json')), update);
  const lines = files.map((file) => {
    const bytes = readFileSync(path.join(output, file));
    return createHash('sha256').update(bytes).digest('hex') + '  ' + file;
  });
  assert.equal(
    readFileSync(path.join(output, 'SHA256SUMS.txt'), 'utf8'),
    lines.join('\n') + '\n',
  );
  cpSync(output, download, { recursive: true });
  verifyDesktopRelease(download, version, repo, output);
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

it('rejects Windows-only drafts, broken checksums and unexpected release files', (t) => {
  const { output, stage } = desktopFixture(t);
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

for (const problem of [
  'missing',
  'wrong version',
  'extra',
  'empty',
  'changed',
  'bad checksum list',
]) {
  it('stops before combining packages for ' + problem, (t) => {
    const { output, mac, linux, stage } = desktopFixture(t);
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
    verify(output, version, repo);
  });
}
