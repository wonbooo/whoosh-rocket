// Run before building the installer. Check code paths as well as the capability files.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const read = (file) => readFileSync(file, 'utf8');
const config = JSON.parse(read('src-tauri/tauri.conf.json'));
const capabilities = globSync('src-tauri/capabilities/*.json').map((p) =>
  JSON.parse(read(p)),
);
const strings = (s) => Array.from(s.matchAll(/"([\w-]+)"/g), (m) => m[1]);
const manifest = strings(read('src-tauri/command_names.rs'));
const permissions = new Map();
for (const file of globSync('src-tauri/permissions/*.toml')) {
  for (const section of read(file).split('[[permission]]').slice(1)) {
    const name = section.match(/identifier\s*=\s*"([\w-]+)"/)?.[1];
    const allow = section.match(/commands\.allow\s*=\s*\[([^\]]*)\]/)?.[1];
    assert.ok(name && allow && !permissions.has(name), file);
    permissions.set(name, strings(allow));
  }
}
const roles = new Map(
  capabilities.map((c) => [
    c.identifier,
    new Set(
      c.permissions.flatMap((id) => {
        if (id.includes(':')) return [];
        assert.ok(permissions.has(id), 'Unknown permission ' + id);
        return permissions.get(id);
      }),
    ),
  ]),
);

test('every registered command must be gated in the Tauri app manifest', () => {
  const commands = read('src-tauri/src/lib.rs')
    .match(/tauri::generate_handler!\[([\s\S]*?)\]/)[1]
    .split(',')
    .map((name) => name.trim().split('::').at(-1))
    .filter(Boolean);
  assert.deepEqual(commands.sort(), [...manifest].sort());
  assert.equal(new Set(commands).size, commands.length);
  assert.match(
    read('src-tauri/build.rs'),
    /\.commands\(include!\("command_names\.rs"\)\)/,
  );
  for (const allow of permissions.values())
    for (const name of allow) assert.ok(commands.includes(name), name);
});

test('only the main window starts in office mode, all labels have a single local capability', () => {
  const windows = config.app.windows;
  assert.deepEqual(
    windows.filter((w) => w.create !== false).map((w) => w.label),
    ['main'],
  );
  assert.deepEqual(
    capabilities.flatMap((c) => c.windows).sort(),
    windows.map((w) => w.label).sort(),
  );
  for (const c of capabilities) {
    assert.ok(!c.remote && !c.webviews);
    assert.ok(
      c.windows.every(
        (label) =>
          label === c.identifier ||
          (c.identifier === 'pet' && /^pet-[23]$/.test(label)),
      ),
    );
    assert.ok(
      !c.permissions.some(
        (id) =>
          id === 'core:default' || id.startsWith('http:') || id.includes('*'),
      ),
    );
    if (c.identifier !== 'main') {
      assert.ok(!c.permissions.some((id) => /^(updater|process):/.test(id)));
      for (const name of roles.get(c.identifier))
        assert.doesNotMatch(
          name,
          /^(db_|kingdee_|freelm_|freellmapi_|desktop_)|license|machine_id/,
        );
    }
  }
});

test('WebViews have no blanket network or microphone permission', () => {
  for (const csp of [config.app.security.csp, config.app.security.devCsp]) {
    assert.match(csp, /default-src 'self';/);
    assert.match(csp, /script-src 'self';/);
    assert.doesNotMatch(csp, /\*|unsafe-eval|connect-src[^;]*\shttps?:[ ;]/);
  }
  assert.doesNotMatch(read('src-tauri/Cargo.toml'), /tauri-plugin-http/);
  for (const file of globSync('src-tauri/src/**/*.rs'))
    assert.doesNotMatch(
      read(file),
      /SetPermissionState|COREWEBVIEW2_PERMISSION_STATE_ALLOW/,
    );
});

function rolesUsing(file) {
  if (!file.startsWith('src/deskling/')) return ['main'];
  if (file.includes('/history/')) return ['history'];
  if (file.includes('/setup/')) return ['setup'];
  if (/\/(config|settings\/useSettings)\.ts$/.test(file))
    return ['settings', 'pet'];
  if (file.includes('/settings/')) return ['settings'];
  return ['pet'];
}
test('every literal invoke resolves for the UI that uses it', () => {
  const checked = new Set();
  for (const p of globSync('src/**/*.{ts,tsx}')) {
    const file = p.replaceAll('\\', '/');
    if (file.includes('.test.') || file.includes('/__tests__/')) continue;
    const source = read(p);
    if (!source.includes('invoke')) continue;
    const tree = ts.createSourceFile(p, source, ts.ScriptTarget.Latest);
    function check(node) {
      if (
        ts.isCallExpression(node) &&
        /(^|\.)invoke$/.test(node.expression.getText(tree))
      ) {
        const arg = node.arguments[0];
        if (
          arg &&
          ts.isStringLiteralLike(arg) &&
          !arg.text.startsWith('plugin:')
        ) {
          for (const role of rolesUsing(file))
            assert.ok(
              roles.get(role).has(arg.text),
              file + ' requires ' + role + ' -> ' + arg.text,
            );
          checked.add(arg.text);
        }
      }
      ts.forEachChild(node, check);
    }
    check(tree);
  }
  assert.ok(checked.size >= 45, 'Too few UI commands inspected');
});
