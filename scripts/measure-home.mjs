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
        /node_modules[\\/](xlsx|three|@antv[\\/](s2|g2|g-plugin-rough-canvas-renderer))[\\/]|(BuzzScene|SettingsDialog|IssueLicenseDialog)\.tsx$|orders[\\/]OrderWorkspace\.tsx$|management[\\/](?:\w+Page|PlanningPanel|SceneStudio|LinkedPlot)\.tsx$/.test(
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
  'Keep 3D, XLSX, AntV, settings and license generation off the light homepage',
);
// HomeSummary loads as soon as the landing page renders, even before a click.
const workbench = group(['main', 'Home', 'HomeSummary']);
assert.deepEqual(
  workbench.deferredDependencies,
  [],
  'Keep report, management, chart and Excel engines off the role shortcuts',
);
// The default route immediately opens the center. The three legacy import modes
// and the analytics and workbook engines must stay out of that import graph.
const orders = group(['main', 'Orders', 'Center']);
assert.deepEqual(
  orders.deferredDependencies,
  [],
  'Keep legacy order import, chart engines and workbooks off the order center',
);
const quickImport = group(['main', 'Orders', 'OrderWorkspace']);
assert.deepEqual(
  quickImport.deferredDependencies.filter(
    (file) => !file.endsWith('OrderWorkspace.tsx'),
  ),
  [],
  'Load Excel only when the user imports or downloads a workbook',
);
const supplier = group(['main', 'SupplierEvaluationPage']);
assert.deepEqual(
  supplier.deferredDependencies,
  [],
  'Keep chart engines and Excel parsing off the supplier page until required',
);
const supply = group(['main', 'SupplyPage']);
assert.deepEqual(
  supply.deferredDependencies,
  [],
  'Keep chart engines, 3D and Excel parsing off the supply workspace until required',
);
const result = {
  entry: group(['main']),
  lightHome,
  workbench,
  darkHome: group(['main', 'Home', 'BuzzScene']),
  orders,
  quickImport,
  supplier,
  supply,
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
