import { expect, it } from 'vitest';
import {
  order,
  product,
  used,
  day,
  due,
  settings,
} from './procurementFixtures';
import {
  allocationProgress,
  followLines,
  followSheet,
  reminders,
  type LinkProof,
  type Progress,
  type Traced,
} from '@/features/procurement/tracking';
import {
  seriesOf,
  statistics,
  groupLines,
} from '@/features/procurement/statistics';
import { asLine } from '@/features/procurement/ticket';
import { key, shift } from '@/features/procurement/model';
import type { OrderBatch } from '@/features/orders/batches';
import type { Purchase } from '@/features/procurement/evidence';
const sample = (kind: OrderBatch['kind'] = 'purchase'): OrderBatch => {
  const id = key(),
    now = new Date().toISOString(),
    request = kind !== 'purchase';
  return {
    id,
    scope: 'mock',
    sheet: 'mock',
    createdAt: now,
    kind,
    operator: 'TEST',
    documentDate: day,
    digest: '',
    corrections: [],
    excluded: [],
    sourceRows: 1,
    filename: 'mock',
    items: [
      {
        id: id + '-1',
        action: 'audit',
        stage: 'audited',
        status: 'done',
        verified: true,
        attempts: [],
        entries: [request ? '33' : '111'],
        message: '',
        lines: [asLine(id, 'mock', 1, product(), kind)],
        bills: [
          {
            key: id,
            supplier: 'S01',
            billId: request ? '7' : '77',
            billNo: request ? 'REQ-7' : 'PO0007',
          },
        ],
      },
    ],
  };
};
const data = (po: Purchase[] = [order()]): Progress => ({
  at: new Date().toISOString(),
  org: '28',
  po,
  issues: [],
  source: [],
  links: [],
});
const source = (patch: Partial<Traced> = {}): Traced => ({
  org: '28',
  kind: 'request',
  id: '7',
  entry: '33',
  bill: 'REQ-7',
  material: 'M01',
  supplier: 'S01',
  unit: 'PCS',
  qty: 10,
  approved: true,
  closed: false,
  ordered: 10,
  open: 0,
  ...patch,
});
const ref = (patch: Partial<LinkProof> = {}): LinkProof => ({
  org: '28',
  order: '77',
  line: '111',
  parent: '7',
  parentLine: '33',
  form: 'PUR_REQUISITION',
  material: 'M01',
  unit: 'PCS',
  ...patch,
});
const follow = (b: OrderBatch, s: Progress) =>
  followLines([b], settings(), s, day);
it.each([
  [-1, '已逾期'],
  [0, '今日到期'],
  [3, '即将到期'],
  [4, '未到期'],
] as const)('相对业务日 %s 的交期提示为 %s', (delta, status) => {
  const rows = follow(
    sample(),
    data([order({ due: shift(day, delta), changed: shift(day, -8) })]),
  );
  expect(rows[0]).toMatchObject({
    verified: true,
    ordered: 10,
    received: 4,
    stocked: 2,
    pending: 8,
    reminder: status,
  });
  expect(rows[0].flags).toEqual(
    expect.arrayContaining(['部分收料', '长期无更新', '交期已调整']),
  );
  const chase = reminders([...rows, ...rows]);
  expect(chase).toHaveLength(1);
  expect(chase[0].rows).toHaveLength(1);
  expect(chase[0].text).toContain('剩余入库 8 PCS');
  expect(followSheet(rows).rows[1]).toContain('PO0007');
});
it.each([
  { active: false },
  { approved: false },
  { pending: -1 },
  { pending: 0, stocked: 10 },
  { pending: 11 },
  { entry: '110' },
  { org: '19' },
  { supplier: '其他' },
  { unit: '箱' },
  { due: '' },
])('非执行中、未核或异常的进度不生成催单 %#', (p) => {
  expect(reminders(follow(sample(), data([order(p)])))).toEqual([]);
});
it('部分转单按唯一的来源分录汇总，已申请、已转单、入库及未转单不混算', () => {
  const b = sample('request');
  const snapshot = data([
    order({ qty: 4, pending: 2 }),
    order({ entry: '112', qty: 3, pending: 1, received: 3 }),
  ]);
  snapshot.source = [source({ ordered: 7, open: 3 })];
  snapshot.links = [ref(), ref({ line: '112' })];
  const rows = follow(b, snapshot);
  expect(rows).toHaveLength(2);
  expect(
    rows.every((v) => v.verified && v.flags.includes('申请部分转单')),
  ).toBe(true);
  const progress = allocationProgress(rows);
  const record = used({
    batch: b.id,
    item: b.items[0].id,
    line: 1,
    qty: 10,
    kind: 'request',
  });
  expect(progress([record])).toEqual({
    requested: 10,
    ordered: 7,
    pending: 3,
    received: 7,
    stocked: 4,
    returned: 0,
  });
  expect(progress([{ ...record, qty: 5 }]).received).toBeUndefined();
  snapshot.links.push(ref({ parent: '113' }));
  const ambiguous = follow(b, snapshot);
  expect(ambiguous[0].verified).toBe(false);
  expect(reminders(ambiguous)).toEqual([]);
});
it('已核申请未转单、原单未审核和关联不足分别显示', () => {
  const b = sample('request'),
    s = data();
  s.source = [source({ ordered: 0, open: 10 })];
  expect(follow(b, s)[0]).toMatchObject({
    status: '尚未转单',
    verified: true,
    pending: 10,
    ordered: 0,
  });
  s.source = [source({ approved: false })];
  expect(follow(b, s)[0].flags).toContain('原单未审核');
  s.source = [source()];
  s.links = [ref({ parentLine: '34' })];
  expect(follow(b, s)[0].verified).toBe(false);
  s.source = [source({ open: 3 })];
  expect(follow(b, s)[0].flags).toContain('原单数量不平');
  s.source = [source({ kind: 'subcontract' })];
  expect(follow(b, s)[0].flags).toContain('来源分录无法唯一匹配');
});
it('包材按入库余额跟踪，委外只追踪经单号、物料、申请分录验证的采购订单', () => {
  const s = data();
  s.source = [
    source({ kind: 'packaging', ordered: undefined, open: 6, stocked: 4 }),
  ];
  expect(follow(sample('packaging'), s)[0]).toMatchObject({
    verified: true,
    pending: 6,
    stocked: 4,
    status: '待入库',
  });
  s.source = [
    source({ kind: 'subcontract', ordered: undefined, open: 6, stocked: 4 }),
  ];
  s.links = [ref({ form: 'SUB_SUBREQORDER' })];
  const b = sample('subcontract');
  b.items[0].targetBills = ['PO0007'];
  b.items[0].stage = 'pushed';
  expect(follow(b, s)[0]).toMatchObject({
    verified: true,
    po: 'PO0007',
    stage: 'pushed',
  });
  b.items[0].targetBills = ['其他'];
  expect(follow(b, s)[0].verified).toBe(false);
});
it('退料、超收及关闭余额保留异常说明，不用退料量臆算未入库量', () => {
  const [v] = follow(
    sample(),
    data([
      order({
        received: 11,
        returned: 1,
        stocked: 5,
        pending: 5,
        active: false,
      }),
    ]),
  );
  expect(v.flags).toEqual(
    expect.arrayContaining([
      '超收或超入',
      '退料后待核补货',
      '关闭或冻结仍有余额',
    ]),
  );
  expect(v.pending).toBe(5);
  expect(v.reminder).toBe('');
});
it('统计按周一和自然月分组，未核回执和缺价申请不产生虚假金额或节省', () => {
  const b = sample('request');
  b.documentDate = '2026-12-27';
  const other = sample();
  other.items[0].verified = false;
  const value = statistics([b, other], '周');
  expect(value.verified).toBe(1);
  expect(value.summary[0]).toMatchObject({
    period: '2026-12-21',
    amount: 0,
    unpriced: 1,
    comparable: 0,
  });
  expect(statistics([b], '月').summary[0].period).toBe('2026-12');
  expect(value.lines[0].due).toBe(due);
  expect(seriesOf(value.lines, '节省瀑布', 'CNY')).toHaveLength(0);
  expect(seriesOf(value.lines, '采购流向', '')).toEqual([
    { dimension: 'B01', series: { S01: 1 }, value: 1 },
  ]);
  expect(seriesOf(value.lines, '采购热力', '')[0].series).toEqual({ B01: 1 });
});

it('未决回执暂不参与已核统计，透视下钻遵循原汇总的期间、经办人、单位和币别', () => {
  const b = sample(),
    p = sample(),
    s = sample();
  p.items[0].status = 'unknown';
  s.items[0].status = 'sending';
  const a = statistics([b, p, s], '日');
  expect(a.verified).toBe(1);
  expect(a.buyers[0].count).toBe(1);
  const r = a.lines[0];
  const others = [
    { period: '其他' },
    { buyer: 'B02' },
    { unit: 'kg' },
    { currency: '币种不同' },
  ].map((x) => ({ ...r, ...x }));
  expect(groupLines([r, ...others], a.summary[0])).toEqual([r]);
});
