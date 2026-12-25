import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  cpSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepare, verify, platform } from './release.mjs';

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
