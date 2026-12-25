/**
 * 脱机核对。只用虚构行、内存工作簿和项目的计算函数。
 * 在项目根目录运行 bun --no-env-file scripts/check-accuracy.ts --strict
 * --strict 在任一对照项仍有差异时返回 1。对照项是业务建议，不替代已确认的验收规则。
 */
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  aggregate,
  compileFilter,
  compileFilters,
  fieldKeys,
} from '@/features/analysis/model';
import { BOARD_TEMPLATES } from '@/features/analysis/templates';
import type { Dataset } from '@/features/analysis/types';
import { buildPortraits } from '@/features/supplier/portrait';
import { scoreSuppliers } from '@/features/supplier/scorecard';
import { buildRiskSignals } from '@/features/supplier/riskSignals';
import {
  evaluateTimeliness,
  type PurchaseLine,
  type ArrivalReceipt,
} from '@/features/supplier/timeliness';
import {
  monthOverallRate,
  productDetails,
  type InspectLine,
} from '@/features/supplier/aggregate';
import {
  parseAftersaleQualityWorkbook,
  supplierSummaries,
} from '@/features/supplier/aftersaleQuality';

const today = '2026-12-25';
const now = new Date(today + 'T12:00:00');
const months = [
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
];
const book = BOARD_TEMPLATES.find((t) => t.id === 'purchase-inbound')!.build();
function dataset(name: string) {
  const item = book.datasets.find((x) => x.name === name);
  assert.ok(item, '内置数据集已改名或删除，请按报告核对 ' + name);
  return item;
}
type Scalar = string | number | boolean | null;
let controls = 0,
  cases = 0,
  gaps = 0;
function baseline(title: string, actual: Scalar, expected: Scalar) {
  assert.equal(actual, expected, title);
  controls++;
  console.log('基准一致  ' + title);
}
function contrast(title: string, actual: Scalar, expected: Scalar) {
  cases++;
  const ok = actual === expected;
  if (!ok) gaps++;
  console.log(
    (ok ? '已一致    ' : '有差异    ') +
      title +
      '  当前 ' +
      String(actual) +
      '  对照 ' +
      String(expected),
  );
}

type DataRow = Record<string, Scalar>;
const base: DataRow = {
  FDocumentStatus: 'C',
  FCancelStatus: 'A',
  FCloseStatus: 'A',
  FMRPCloseStatus: 'A',
  FMRPFreezeStatus: 'A',
  FMRPTerminateStatus: 'A',
  FDeliveryDate: '2026-12-10',
  FDate: '2026-12-01',
  FID: 1,
  'FSettleCurrId.FNumber': 'CNY',
  'FUnitId.FNumber': 'BOX',
  FBillNo: '虚构单一',
  'FMaterialId.FName': '原料甲',
  'FSupplierId.FName': '虚构供应商',
  FQty: 10,
  FStockInQty: 0,
  FReceiveQty: 0,
  FRemainStockINQty: 10,
  FPOOrderEntry_FEntryID: 1,
  FAllAmount: 40,
  FBillAllAmount: 100,
};
const two = [
  base,
  {
    ...base,
    'FMaterialId.FName': '原料乙',
    FPOOrderEntry_FEntryID: 2,
    FAllAmount: 60,
  },
];
function calculate(set: Dataset, input: DataRow[]) {
  const fields = fieldKeys(set).split(',');
  return aggregate(
    input.map((r) => fields.map((f) => r[f])),
    set,
    now,
  );
}
const total = (set: Dataset, input: DataRow[]) => {
  const result = calculate(set, input);
  assert.equal(result.problem, undefined);
  return result.billTotal ?? result.rows.reduce((sum, r) => sum + r.value, 0);
};

const month = dataset('本月采购数');
const amount = dataset('采购金额·订单');
baseline('单行含税额相加', total(amount, two), 100);
contrast(
  '同单两行按订单计数',
  total(month, two),
  new Set(two.map((r) => r.FID)).size,
);
// 含明细维度的单头金额被明确拦下，不能展示一个似乎有效的合计。
const repeated = calculate(
  {
    ...amount,
    dimension: { field: 'FMaterialId', display: 'name' },
    measure: { field: 'FBillAllAmount', display: 'value' },
  },
  two,
);
contrast(
  '单头金额按物料展开时禁止重复相加',
  repeated.rows.length === 0 && !!repeated.problem?.includes('单头金额'),
  true,
);
const settled = [
  {
    ...base,
    FCloseStatus: 'B',
    FMRPCloseStatus: 'B',
    FStockInQty: 10,
    FRemainStockINQty: 0,
  },
];
baseline('逾期卡剔除双关闭订单', total(dataset('逾期订单数'), settled), 0);
const overdue = dataset('逾期订单统计');
contrast('逾期图剔除已关闭且入库完成的订单', total(overdue, settled), 0);
contrast(
  '逾期卡剔除未关闭但已足额入库的订单',
  total(dataset('逾期订单数'), [
    { ...base, FStockInQty: 10, FRemainStockINQty: 0 },
  ]),
  0,
);
contrast(
  '同一自然日按日汇总',
  calculate(amount, [two[0], { ...two[1], FDate: '2026-12-01T16:30:00' }]).rows
    .length,
  1,
);
const literal = compileFilter(
  { field: 'FDate', operator: 'eq', value: today },
  now,
);
const dynamic = compileFilter(
  { field: 'FDate', operator: 'eq', value: 'today', valueMode: 'relativeDate' },
  now,
);
baseline(
  '固定日期使用次日零点作排他上界',
  literal.includes("FDate < '2026-12-26'"),
  true,
);
contrast('同日相对日期与固定日期编译结果一致', dynamic, literal);
const notToday = compileFilters(
  [
    { field: 'FDocumentStatus', operator: 'eq', value: 'C' },
    {
      field: 'FDate',
      operator: 'neq',
      value: 'today',
      valueMode: 'relativeDate',
    },
  ],
  now,
);
contrast(
  '复合筛选中日期 OR 条件有括号、排除整天',
  notToday,
  "FDocumentStatus = 'C' AND (FDate < '2026-12-25' OR FDate >= '2026-12-26')",
);
const invalid = [two[0], { ...two[1], FAllAmount: null }];
const partial = calculate(amount, invalid);
baseline('非数值行计入跳过数', partial.skipped, 1);
contrast('金额缺值时不保留可当作完整合计的结果行', partial.rows.length, 0);

const line: PurchaseLine = {
  supplier: '虚构供应商',
  billNo: '单一',
  entryId: '1',
  materialNumber: 'M1',
  materialName: '原料甲',
  orderQty: 10,
  unit: '箱',
  orderDate: '2026-12-01',
  deliveryDate: '2026-12-10',
  excluded: false,
  closed: false,
  amount: 100,
};
const receipt: ArrivalReceipt = {
  supplier: line.supplier,
  entryId: '1',
  billNo: line.billNo,
  receiptNo: '入一',
  materialNumber: 'M1',
  qty: 10,
  unit: '箱',
  date: '2026-12-10',
  amount: 100,
};
const timing = (lines: PurchaseLine[], receipts: ArrivalReceipt[]) =>
  evaluateTimeliness({ lines, receipts, today, months, graceDays: 2 });
const portraits = (
  lines: PurchaseLine[],
  instock: ArrivalReceipt[],
  inspect: InspectLine[] = [],
) =>
  buildPortraits({
    lines,
    instock,
    receipts: instock,
    inspect,
    months,
    today,
    graceDays: 2,
    timelinessSource: 'instock',
  });
const split = timing(
  [line],
  [
    { ...receipt, qty: 4, date: '2026-12-12' },
    { ...receipt, qty: 6, date: '2026-12-13', receiptNo: '入二' },
  ],
);
baseline('宽限截止日收 4 箱、次日收 6 箱', split.suppliers[0].rate, 0.4);
baseline(
  '同一分录分批实收保持数量守恒',
  split.suppliers[0].onTimeQty + split.suppliers[0].lateQty,
  10,
);
contrast(
  '仅业务关闭的欠量从催办清单移除',
  timing([{ ...line, excluded: true }], []).overdue.length,
  0,
);
const future = {
  ...line,
  billNo: '单二',
  entryId: '2',
  deliveryDate: '2026-12-31',
};
contrast(
  '待到期订单暂不进入到期考核',
  timing([line, future], [receipt]).suppliers[0].rate,
  1,
);
const closed = { ...line, closed: true, excluded: true };
const history = portraits([closed], [receipt])[0];
contrast('关单后保留已发生的采购额', history.purchaseAmount, 100);
contrast('关单后保留历史样本', history.orderSamples ?? null, 1);
contrast('关单后保留已发生的交付周期', history.deliveryDays, 9);
const old = {
  ...receipt,
  billNo: '上期单',
  entryId: '99',
  receiptNo: '入三',
  amount: 70,
  date: '2026-07-01',
};
const earlier = portraits([line], [receipt, old])[0];
contrast('上期交货订单在本期入库的含税额', earlier.instockAmount, 170);
contrast('上期交货订单在本期入库的单量', earlier.instockOrderCount, 2);
const replenishment = 3;
const remaining = line.orderQty - (receipt.qty - replenishment);
contrast(
  '入库后另单退料并要求补 3 箱时需跟催',
  evaluateTimeliness({
    lines: [{ ...line, stockInQty: 7, mrbQty: 3 }],
    receipts: [receipt],
    returns: [{ ...receipt, date: '2026-12-11', qty: 3, mode: '补料' }],
    source: 'instock',
    today,
    months,
    graceDays: 2,
  }).overdue.length,
  Number(remaining > 0),
);
baseline(
  '有明确负数冲回时可体现欠量',
  timing([line], [receipt, { ...receipt, qty: -3, date: '2026-12-11' }])
    .overdue[0].undeliveredQty,
  3,
);

const inspect: InspectLine = {
  supplier: line.supplier,
  month: '2026-12',
  unit: '箱',
  materialName: '原料甲',
  materialNumber: 'M1',
  arrivalQty: 10,
  qualifiedQty: 9,
  remark: '破损',
};
baseline(
  '合格率用总合格数除以总检验数',
  monthOverallRate(
    [inspect, { ...inspect, arrivalQty: 90, qualifiedQty: 90 }],
    '2026-12',
  ),
  0.99,
);
contrast(
  '不合格原因使用来源计量单位',
  productDetails([inspect], '', '')[0].reasonSummary,
  '破损共计1箱',
);
const waiting = portraits([], [], [{ ...inspect, qualifiedQty: 10 }])[0];
const score = scoreSuppliers([waiting])[0];
baseline('单条检验不给参考等级', score.rating, null);
baseline('缺失其他指标时仅覆盖质量权重', score.coverage, 0.3);
contrast('样本不足的 100 分不列入综合排名', score.score, null);
const mix = [
  ['2026-10', '便宜', 90, 10],
  ['2026-10', '昂贵', 10, 100],
  ['2026-11', '便宜', 10, 9],
  ['2026-11', '昂贵', 90, 90],
] as const;
const priceOrders = mix.map(([m, key, qty, unitPrice], i) => ({
  ...line,
  orgId: '7',
  supplierNumber: 'S01',
  currency: 'CNY',
  billNo: '混合' + i,
  entryId: String(i + 1),
  materialNumber: key,
  materialName: key,
  deliveryDate: m + '-15',
  orderDate: m + '-01',
  orderQty: qty,
  amount: qty * unitPrice,
}));
const prices = portraits(priceOrders, []);
contrast(
  '两种物料均降价 10% 时不触发同品涨价预警',
  buildRiskSignals(prices).some((s) => s.kind === 'price'),
  false,
);

// 不调用月表的持久化函数。仅生成内存工作簿。
function summarize(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  const header = [
    '厂家',
    '数量（个）',
    '产品问题大类',
    '处理方案',
    '我司赔付金额',
    '厂家赔付金额',
    '登记日期',
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([header, ...rows]),
    '售后样例',
  );
  const upload = parseAftersaleQualityWorkbook(
    XLSX.write(wb, { type: 'array', bookType: 'xlsx' }),
  );
  return supplierSummaries(upload.months.flatMap((m) => m.events));
}
const complaint = (qty: string, pay: string, name = '虚构厂家') => [
  name,
  qty,
  '外观',
  '待跟进',
  pay,
  20,
  '2026-12-03',
];
const sample = summarize([complaint('2\n3', '50'), complaint('—', '30')])[0];
baseline('同一厂家计两次事件', sample.eventCount, 2);
baseline('单元格多行数量相加且排除缺值', sample.quantity, 5);
baseline('赔付率分子和分母各自汇总', sample.payRateText, '50.00%');
function rejects(rows: unknown[][]) {
  try {
    summarize(rows);
    return false;
  } catch (error) {
    if (error instanceof Error && /数量无效|金额无效/.test(error.message))
      return true;
    throw error;
  }
}
contrast(
  '数量列拒绝未换算的箱与个混加',
  rejects([complaint('2箱\n3个', '50')]),
  true,
);
contrast('金额列拒绝带数量单位的文本', rejects([complaint('1', '3箱')]), true);
contrast(
  '金额列拒绝不合法的千分位格式',
  rejects([complaint('1', '1,2')]),
  true,
);

baseline(
  '跨物料的同单两行仍保留行数',
  calculate(month, two).matched ?? null,
  2,
);
baseline('同品固定权重计价下降 10%', prices[0].priceChange, -0.1);
baseline('未评级的试算分独立保留', score.trialScore, 100);
baseline('有效欠量进入逾期图', total(overdue, two), 2);
baseline(
  '未到期订单仍计入本期进度',
  timing([line, future], [receipt]).suppliers[0].progress,
  0.5,
);
console.log(
  '基准 ' +
    controls +
    ' 项通过，对照 ' +
    cases +
    ' 项，其中 ' +
    gaps +
    ' 项存在差异。',
);
if (process.argv.includes('--strict') && gaps) process.exitCode = 1;
