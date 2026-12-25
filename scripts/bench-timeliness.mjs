import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
esbuild.buildSync({
  entryPoints: ['src/features/supplier/timeliness.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'node_modules/.cache/timeliness-bench.cjs',
  minify: true,
});
const {
  evaluateTimeliness,
} = require('../node_modules/.cache/timeliness-bench.cjs');
function run(n, repeat) {
  let i = 0;
  const lines = Array.from({ length: n }, (_, idx) => ({
    supplier: 'S',
    entryId: 'L' + idx,
    materialNumber: 'M',
    materialName: 'material',
    billNo: 'PO' + idx,
    orderQty: 10,
    deliveryDate: '2026-12-18',
    excluded: false,
    closed: false,
    amount: 100,
  }));
  const receipts = lines.map((l) => ({
    entryId: l.entryId,
    billNo: l.billNo,
    materialNumber: 'M',
    date: '2026-12-16',
    qty: 10,
    amount: 100,
  }));
  const elapsed = [];
  while (i++ < repeat) {
    const start = performance.now();
    const result = evaluateTimeliness({
      lines,
      receipts,
      graceDays: 0,
      today: '2026-12-24',
    });
    if (result.suppliers[0].onTimeQty !== 10 * n)
      throw new Error('incorrect output');
    elapsed.push(Math.round((performance.now() - start) * 10) / 10);
  }
  elapsed.sort((a, b) => a - b);
  console.log(
    JSON.stringify({ n, elapsed, median: elapsed[Math.floor(repeat / 2)] }),
  );
}
run(100, 5);
run(250, 5);
run(500, 5);
run(1000, 5);
run(2000, 7);
run(10000, 3);
