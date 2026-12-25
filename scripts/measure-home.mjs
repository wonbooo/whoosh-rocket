import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

// Only static JS import edges count. CSS, fonts, workers and native boot time are separate.
const bundle = await build({
  logLevel: 'error',

  build: { write: false },
});
const chunks = new Map(
  (Array.isArray(bundle) ? bundle : [bundle])
    .flatMap((x) => x.output)
    .filter((x) => x.type === 'chunk')
    .map((x) => [x.fileName, x]),
);
function group(roots) {
  const seen = new Set();
  function visit(file) {
    if (seen.has(file) || !chunks.has(file)) return;
    seen.add(file);
    for (const d of chunks.get(file).imports) visit(d);
  }
  for (const name of roots) {
    const chunk = [...chunks.values()].find((x) => x.name === name);
    if (!chunk) throw new Error('No chunk named ' + name);
    visit(chunk.fileName);
  }
  const selected = [...seen].map((f) => chunks.get(f));
  return {
    names: selected.map((c) => c.name),
    deferredDependencies: selected
      .flatMap((c) => Object.keys(c.modules))
      .filter((id) =>
        /node_modules[\\/](xlsx|three)[\\/]|BuzzScene\.tsx$|orders[\\/]OrderWorkspace\.tsx$/.test(
          id,
        ),
      ),
    bytes: selected.reduce((x, c) => x + Buffer.byteLength(c.code), 0),
    gzip: selected.reduce((x, c) => x + gzipSync(c.code).length, 0),
  };
}

const lightHome = group(['main', 'Home']);
assert.deepEqual(
  lightHome.deferredDependencies,
  [],
  'Keep the scene and workbook out of the light homepage',
);
const result = {
  entry: group(['main']),
  lightHome,
  darkHome: group(['main', 'Home', 'BuzzScene']),
  orders: group(['main', 'Orders']),
  allJS: [...chunks.values()].reduce(
    (sum, c) => sum + Buffer.byteLength(c.code),
    0,
  ),
};
console.log(
  JSON.stringify(
    result,
    (key, value) => (key === 'deferredDependencies' ? undefined : value),
    2,
  ),
);
