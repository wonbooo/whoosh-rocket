// Run with Bun so these files use the same TypeScript templates and parsers as the app.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { workbookBytes } from '../src/lib/downloadWorkbook';
import { orderTemplate } from '../src/features/orders/templates';
import { inspectOrder, resolveOwner } from '../src/features/orders/preflight';
import { groupLines, quantityText } from '../src/features/orders/types';
import {
  monthDifference,
  parseAftersaleQualityWorkbook,
  paymentComparison,
  saveAftersaleMonths,
} from '../src/features/supplier/aftersaleQuality';

const base = resolve('src-tauri/target/acceptance');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'excel-'));
const save = (name, sheet) => {
  const path = join(dir, name + '.xlsx');
  writeFileSync(path, new Uint8Array(workbookBytes(sheet)), { flag: 'wx' });
  return readFileSync(path);
};
const order = (kind, name, rows) => {
  const template = orderTemplate(kind);
  const header = template.rows.map((r) => [...r]);
  header.at(-1).push('单位');
  return inspectOrder(
    kind,
    save(name, { ...template, rows: [...header, ...rows] }),
    name + '.xlsx',
  );
};
const date = '2027/01/15';
const detail = [
  'TEST-S1',
  'TEST-P1',
  'TEST-H1',
  'TEST-M1',
  'TEST-W1',
  10,
  'TEST-H1',
  date,
  'TEST-K1',
  '件',
];
const pack = order('packaging', '01-包材-相同表头与同料多行', [
  detail,
  detail.with(5, 20),
]);
assert.deepEqual(pack.issues, []);
assert.deepEqual(
  groupLines(pack.lines).map((g) => g.rows.length),
  [2],
);
assert.equal(quantityText(pack.lines), '30件');
const conflict = order('packaging', '02-包材-第5行待确认', [
  detail,
  detail.with(0, 'TEST-S2').with(5, 20),
  ['', '', '', 'TEST-M2', 'TEST-W1', 30, 'TEST-H1', date, 'TEST-K1', '件'],
]);
assert.deepEqual(
  conflict.issues.map((i) => i.row),
  [5],
);
const options = conflict.issues[0].candidates;
assert.equal(options.length, 2);
assert.deepEqual(
  options.map((c) =>
    groupLines(resolveOwner(conflict, 5, c.id, '预检').lines).map((g) =>
      quantityText(g.rows),
    ),
  ),
  [
    ['40件', '20件'],
    ['10件', '50件'],
  ],
);
const wrong = order('packaging', '03-包材-坏行与非法日期', [
  detail,
  detail.with(5, 0),
  detail.with(7, '2027/02/29'),
  detail.with(3, ''),
]);
assert.deepEqual(
  wrong.issues.map((i) => i.row),
  [4, 5, 6],
);
assert.equal(wrong.lines.length, 1);
const badHeader = save('04-包材-缺少申请数量列', {
  rows: [
    ['供应商', '采购员', '货主', '物料编码', '收货仓库', '预计入库时间'],
    ['TEST-S1', 'TEST-P1', 'TEST-H1', 'TEST-M1', 'TEST-W1', date],
  ],
});
assert.throws(() => inspectOrder('packaging', badHeader), /申请数量/);
const outsource = order('subcontract', '05-委外-按采购员分单', [
  ['样品甲', 'TEST-M1', 12, date, 'TEST-S1', 'TEST-P1', 'TEST-W1', '件'],
  ['样品乙', 'TEST-M2', 8, date, 'TEST-S1', 'TEST-P2', 'TEST-W1', '箱'],
]);
assert.deepEqual(outsource.issues, []);
assert.deepEqual(
  groupLines(outsource.lines).map((g) => g.rows[0].purchaser),
  ['TEST-P1', 'TEST-P2'],
);
assert.equal(quantityText(outsource.lines), '12件、8箱');
const aftersale = order('aftersale', '06-售后包材-建议供应商', [
  ['000123', 2, date, 'TEST-S1', 'TEST-P1', 'TEST-W1', '件'],
  ['000124', 8, date, 'TEST-S1', 'TEST-P2', 'TEST-W2', '件'],
  ['000125', 5, date, 'TEST-S2', 'TEST-P1', 'TEST-W1', '件'],
]);
assert.deepEqual(aftersale.issues, []);
assert.equal(aftersale.lines[0].materialNumber, '000123');
assert.deepEqual(
  groupLines(aftersale.lines).map((g) => quantityText(g.rows)),
  ['10件', '5件'],
);

const header = [
  '登记日期',
  '厂家',
  '数量（个）',
  '我司赔付金额',
  '厂家赔付金额',
  '问题大类',
  '处理方案',
  '问题描述',
  '测试额外列',
];
const one = [
  '2026-09-10',
  '测试甲厂',
  2,
  25,
  12,
  '包装',
  '补发',
  '纸箱破损',
  '不应保留',
];
const two = [
  '2026-09-15',
  '测试乙厂',
  1,
  10,
  6,
  '印刷',
  '待跟进',
  '印刷模糊',
  '不应保留',
];
const v1 = parseAftersaleQualityWorkbook(
  save('07-售后月表-九月首版', { rows: [header, one, two] }),
);
const v2 = parseAftersaleQualityWorkbook(
  save('08-售后月表-九月修订与十月新增', {
    rows: [
      header,
      one.with(3, 35).with(4, 18),
      two.with(1, '测试丙厂').with(3, 50).with(4, 30),
      [
        '2026-10-03',
        '测试丁厂',
        3,
        15,
        0,
        '包装',
        '补发',
        '外箱破损',
        '不应保留',
      ],
      ['', '测试丁厂', 3, 15, 0, '包装', '补发', '无日期行', '不应保留'],
    ],
  }),
);
assert.deepEqual(
  v2.months.map((m) => m.month),
  ['2026-09', '2026-10'],
);
assert.equal(v2.skipped.noDate, 1);
assert.deepEqual(monthDifference(v1.months[0], v2.months[0]), {
  added: 1,
  removed: 1,
  changed: 1,
  repeated: 0,
});
assert.equal(
  paymentComparison(v1.months[0], v2.months[0], 'companyPay'),
  '35.00 → 85.00（+50.00）',
);
assert.equal(
  paymentComparison(v1.months[0], v2.months[0], 'factoryPay'),
  '18.00 → 48.00（+30.00）',
);
assert.ok(!JSON.stringify(v2).includes('不应保留'));
// Simulate record changes in memory only. No database, network or credentials.
const entries = new Map();
const mock = {
  get: (k) => entries.get(k) ?? null,
  set: (k, v) => {
    entries.set(k, v);
  },
  remove: (k) => {
    entries.delete(k);
  },
};
const original = await saveAftersaleMonths(mock, v1.months);
const mixed = await saveAftersaleMonths(mock, [v2.months[1]], original);
assert.equal(mixed[0].version, 1);
const replaced = await saveAftersaleMonths(mock, [v2.months[0]], mixed);
assert.equal(replaced[0].version, 2);
const restored = await saveAftersaleMonths(
  mock,
  [replaced[0].previous],
  replaced,
);
assert.deepEqual(
  restored.map((m) => m.version),
  [3, 1],
);
assert.deepEqual(restored[0].events, original[0].events);

writeFileSync(
  join(dir, '00-先读我.txt'),
  '\ufeff' +
    `咻咻小火箭 · 采购与售后验收样表

全部是虚构数据。请不要在正式账号使用，也不要用样表实际创建、提交或审核单据。
01–06 在有效应用授权下断开金蝶即可离线预检，进入“下单”并选择对应类型。
上传后选择“全选所有明细”核对数量。离线时核验和创建按钮保持禁用。

01  包材下单。同一物料两行 10 件和 20 件，合为 1 组，合计 30 件。
02  包材下单。第 5 行需选供应商。选择 TEST-S1 后两组分别为 40、20 件，选 TEST-S2 则为 10、50 件。两种选法总计均为 60 件。
03  包材下单。保留 1 行有效数据。第 4 行数量为零，第 5 行日期无效，第 6 行缺物料。可导出错误清单。
04  包材下单。先勾选 01 的明细，再切换成 04。应提示缺少申请数量，原勾选失效。点“恢复草稿”后需要重新选择。
05  委外下单。同一供应商不同采购员，分 2 组。全选后分开显示 12 件、8 箱。
06  售后包材下单。保留 000123 等物料编码的前导零，按建议供应商分组为 10、5 件。

07 和 08 需要专用测试账号和空的售后月份。确认导入会写入该账号本机月表。
先在“售后月表”选择 07，检查 2026 年 9 月共 2 行，确认导入。再选 08。
预期 9 月新增 1 行、删除 1 行、估计变更 1 行。我司赔付增加 50 元，厂家赔付增加 30 元。另有 10 月新记录 1 行、缺日期跳过 1 行。
点击“仅选新增月份”，确认后 9 月仍为 V1，10 月为 V1。再传 08，只勾 9 月。确认后 9 月为 V2。
展开 9 月，选择恢复上一版并确认。9 月应回到原始记录，版本为 V3，10 月不变。额外测试列不会出现在已保留字段中。
`.replaceAll('\n', '\r\n'),
  { flag: 'wx' },
);
console.log(dir);
