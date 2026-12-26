import { describe, it, expect } from 'vitest';
import { demoBook, sampleOrder } from '../features/operations/demo';
import {
  createBook,
  type Row,
  type TableId,
  type Book,
} from '../features/operations/model';
import { normalizeRow } from '../features/operations/workbook';
import {
  inventoryReport,
  planDefaults,
  stockDetails,
} from '../features/operations/inventory';
import { warehouseSlots, rackLayout } from '../features/operations/warehouse';
import { purchaseChain, fromTrace } from '../features/operations/chain';
import { graphPages, layoutGraph } from '../features/operations/graph';
import {
  diagnose,
  priceTests,
  tradeDefaults,
  totalsByCurrency,
  relationGraph,
} from '../features/operations/trade';
import { move } from '../features/insights/dates';
const day = '2026-12-26';
const stock = () => demoBook('replenishment', day);
const chain = () => demoBook('procurement', day);
const plan = (book: Book) => inventoryReport(book, planDefaults);
function firstItem() {
  const data = stock();
  data.tables.stock = data.tables.stock!.slice(0, 4);
  data.tables.policy = data.tables.policy!.slice(0, 1);
  data.tables.moves = data.tables.moves!.slice(0, 5);
  data.tables.locations = data.tables.locations!.slice(0, 4);
  data.tables.incoming = [];
  return data;
}
describe('预留和独立限制逐条核实', () => {
  it('正负抵消、限制恰好相符也不会自动解锁可用量', () => {
    const d = firstItem(),
      s = d.tables.stock!;
    s[0].available! -= 2;
    s[1].available! += 2;
    d.tables.locations![0].frozen = 2;
    const result = plan(d);
    expect(result.details[0]).toMatchObject({
      held: 2,
      residual: 0,
      status: '与独立限制吻合，待确认',
    });
    expect(result.details[1]).toMatchObject({
      delta: -2,
      status: '来源可用量偏高',
    });
    expect(result.byItem[0].plan.suggestion).toBeUndefined();
  });
  it('限制量不完整不计算残差，完成核对前不出采购建议', () => {
    const d = firstItem();
    Object.assign(d.tables.locations![0], { testing: 2, other: undefined });
    expect(stockDetails(d)[0]).toMatchObject({
      held: undefined,
      residual: undefined,
      status: '独立限制未核全',
    });
    expect(plan(d).byItem[0].plan.free).toBeUndefined();
  });
  it('数量相等仍须关注受限状态和大于库存的预留', () => {
    const d = firstItem();
    d.tables.stock![0].reserved = 40;
    d.tables.stock![1].stockState = '待检';
    expect(
      stockDetails(d)
        .slice(0, 2)
        .map((v) => v.status),
    ).toEqual(['基础数量异常', '库存状态待核对']);
  });
  it('库位只通过同组织的库存内码关联', () => {
    const d = firstItem();
    d.tables.locations![0].org = '200';
    expect(stockDetails(d)[0].loc).toBeUndefined();
    expect(plan(d).notes[0]).toContain('1 条库位');
  });
});
describe('补货和 FIFO', () => {
  it('原始手算为结存 36、可用 31、日耗 2.8、目标 92、缺口 61、整包装 72', () => {
    const g = plan(firstItem()).byItem[0];
    expect(g.qty).toBe(36);
    expect(g.plan).toMatchObject({
      daily: 2.8,
      free: 31,
      inbound: 0,
      safety: 36,
      target: 92,
      gap: 61,
      suggestion: 72,
      firstRisk: '2027-01-07',
    });
    expect(g.flow?.layers).toMatchObject([
      {
        qty: 36,
        days: 41,
        bucket: '30–59 天',
        ref: 'RK-301 / 1',
        idle: false,
        value: 82.8,
      },
    ]);
  });
  it('只计覆盖期内到货，覆盖期末有余量仍提示首次缺货', () => {
    const d = firstItem(),
      p = d.tables.policy![0];
    d.tables.incoming = [
      { ...p, due: move(day, 21), qty: 300 },
      { ...p, due: move(day, 20), qty: 90 },
    ];
    expect(plan(d).byItem[0].plan).toMatchObject({
      inbound: 90,
      suggestion: 0,
      firstRisk: move(day, 12),
      status: '到货前有缺口',
    });
    d.tables.incoming[1].due = move(day, 12);
    expect(plan(d).byItem[0].plan).toMatchObject({
      suggestion: 0,
      firstRisk: undefined,
    });
    d.tables.incoming[1].due = day;
    expect(plan(d).byItem[0].plan.issues.join()).toContain('到期');
  });
  it('缺在途、缺流水、窗口不全均停算，核全的空表才是零', () => {
    const d = firstItem();
    delete d.tables.incoming;
    expect(plan(d).byItem[0].plan.inbound).toBeUndefined();
    delete d.tables.moves;
    expect(plan(d).byItem[0].issue).toContain('未提供');
    d.tables.moves = [];
    Object.assign(d.tables.policy![0], { date: move(day, -27), opening: 36 });
    expect(plan(d).byItem[0].plan.issues.join()).toContain('消耗窗口不足');
  });
  it('未匹配的同品流水或在途阻断估算', () => {
    const d = firstItem();
    d.tables.incoming = [
      { ...d.tables.policy![0], qty: 4, unit: '袋', due: move(day, 1) },
    ];
    expect(plan(d).byItem[0].plan.suggestion).toBeUndefined();
    d.tables.moves!.push({ ...d.tables.moves![0], warehouse: 'X' });
    expect(plan(d).byItem[0].issue).toContain('未匹配');
  });
  it('同日混合方向必须有唯一顺序，且不能先超发再入库', () => {
    const d = firstItem(),
      m = d.tables.moves!;
    m[0].date = m[1].date;
    expect(plan(d).byItem[0].issue).toContain('同日顺序');
    m[0].priority = 1;
    m[1].priority = 2;
    expect(plan(d).byItem[0].flow?.balance).toBe(36);
    m[0].priority = 3;
    m[1].qty = 71;
    expect(plan(d).byItem[0].issue).toContain('超过当时结存');
  });
  it('期初未知库龄不估值为零，其他出库不视为需求', () => {
    const d = stock(),
      groups = plan(d).byItem;
    expect(groups[3]).toMatchObject({ idle: 360, idleValue: 1551.6 });
    expect(groups[8]).toMatchObject({
      idle: undefined,
      idleValue: undefined,
      idleUnknown: true,
    });
    expect(groups[19].issue).toContain('不符');
    const a = firstItem();
    a.tables.moves![1].kind = '其他出库';
    expect(plan(a).byItem[0].flow).toMatchObject({ balance: 36, consumed: 63 });
  });
  it('采购周期和安全量保护', () => {
    expect(() =>
      inventoryReport(stock(), { ...planDefaults, history: 0 }),
    ).toThrow();
    const d = firstItem();
    delete d.tables.policy![0].threshold;
    d.tables.stock![0].threshold = 42;
    expect(plan(d).byItem[0].plan.issues.join()).toContain('安全量');
    expect(
      inventoryReport(d, { ...planDefaults, safety: 0 }).byItem[0].plan
        .suggestion,
    ).toEqual(48);
  });
});
const purchase = {
  org: '1',
  vendor: '000013',
  item: 'M01',
  spec: '600ml',
  currency: 'CNY',
  unit: '瓶',
  date: day,
  entry: '1',
  fid: '5',
  bill: 'CG5',
  qty: 10,
  amount: 120,
};
const line = (t: TableId, v: Partial<Row> = {}) =>
  normalizeRow(t, { ...purchase, ...v });
const offer = (price: number, id = 'a', edits: Partial<Row> = {}) =>
  line('offers', {
    kind: '报价',
    transaction: id,
    date: move(day, -3),
    due: day,
    qty: 0,
    price,
    ...edits,
  });
describe('历史价、报价和合同', () => {
  it('仅前 90 天同口径按数量加权，排除同日和其他品规单位币别', () => {
    const d = createBook(day, '工作簿');
    d.tables.orders = [
      line('orders'),
      line('orders', { fid: '6', amount: 10000 }),
      line('orders', { fid: '7', qty: 1, amount: 20, date: move(day, -1) }),
      line('orders', { fid: '8', qty: 9, amount: 80, date: move(day, -90) }),
      ...[
        { date: move(day, -91) },
        { unit: '千克' },
        { org: '2' },
        { vendor: '1' },
        { currency: 'USD' },
        { spec: '800ml' },
      ].map((edits, i) =>
        line('orders', {
          fid: 'M' + i,
          amount: 99999,
          date: move(day, -4),
          ...edits,
        }),
      ),
    ];
    const value = priceTests(d, { ...tradeDefaults, period: 1 }).find(
      (r) => r.r.fid === '5',
    )!;
    expect(value.tests[0]).toMatchObject({
      reference: 10,
      pct: 20,
      impact: 20,
      delta: 2,
      flag: true,
    });
    expect(value.tests[0].evidence().map((r) => r.fid)).toEqual(['8', '7']);
    expect(value.tests[1].reference).toBeUndefined();
  });
  it('起订量、有效期和最近档位一起比较，同档多价不得猜测', () => {
    const d = createBook(day, '工作簿');
    d.tables.orders = [line('orders')];
    d.tables.offers = [
      offer(1, 'old', { qty: 10, date: move(day, -6) }),
      offer(2, 'low'),
      offer(9, 'best', { qty: 9 }),
      offer(6, 'unqualified', { qty: 11 }),
      offer(3, 'expired', { due: move(day, -1) }),
      offer(11, 'contract', { kind: '合同' }),
    ];
    const read = () => priceTests(d, tradeDefaults)[0].tests;
    expect(read().map((v) => v.reference)).toEqual([undefined, 9, 11]);
    d.tables.offers.push(offer(12, 'conflict', { qty: 9 }));
    expect(read()[1]).toMatchObject({
      flag: false,
      explanation: '同档多价，待确认',
    });
    expect(read()[1].evidence()).toHaveLength(2);
  });
  it('四类异常分别追溯，退料同一单多行只记一次', () => {
    const d = demoBook('supplierRisk', day),
      all = diagnose(d, tradeDefaults);
    expect(all[0].types).toEqual(['交期', '质量', '退料', '价格']);
    for (const r of d.tables.refunds!) r.fid = '1';
    delete d.tables.inspections;
    const next = diagnose(d, tradeDefaults);
    expect(
      next.every(
        (r) =>
          r.partial && !r.types.includes('退料') && !r.types.includes('质量'),
      ),
    ).toBe(true);
  });
  it('合格率按数量加权，老化供应商只要还有逾期就保留', () => {
    const d = createBook(day, '工作簿');
    d.tables.inspections = [
      line('inspections', { inspected: 1000, good: 990, bad: 10 }),
      line('inspections', { inspected: 1, good: 0, bad: 1 }),
    ];
    d.tables.delays = [
      line('delays', {
        date: move(day, -450),
        vendor: 'other',
        due: move(day, -21),
      }),
    ];
    expect(diagnose(d, tradeDefaults).map((v) => v.types)).toEqual([
      ['交期'],
      [],
    ]);
    expect(
      diagnose(d, { ...tradeDefaults, grace: 21 }).every(
        (r) => !r.risks.length,
      ),
    ).toBe(true);
  });
});
describe('七段采购追溯', () => {
  it('保留退料，核对多笔付款及部分核销', () => {
    const report = purchaseChain(chain(), sampleOrder);
    expect(report.list.map((l) => l.active.length)).toEqual([
      2, 2, 2, 2, 1, 2, 3,
    ]);
    expect(report.reconciliation.map((r) => [r.paid, r.difference])).toEqual([
      [3900, 0],
      [850, 0],
    ]);
    expect(
      purchaseChain(chain(), sampleOrder, '112').list.map(
        (l) => l.active.length,
      ),
    ).toEqual([1, 1, 1, 1, 0, 1, 1]);
  });
  it('相同编号不同内码不能合并，未接入与缺关联区分', () => {
    const d = chain();
    delete d.tables.payments;
    expect(purchaseChain(d, sampleOrder).list[6].state).toBe('未接入');
    d.tables.steps!.filter((r) => r.stage === '采购订单')[1].fid = '999';
    expect(() => purchaseChain(d, sampleOrder)).toThrow(/多个/);
  });
  it('作废、错币、上游错误和孤立分摊不参与结算', () => {
    const d = chain();
    const p = d.tables.payments!;
    p[0].status = '已作废';
    p[1].currency = 'USD';
    p[2].parentFid = '0';
    const result = purchaseChain(d, sampleOrder);
    expect(result.list[6].active).toHaveLength(0);
    expect(result.missing).toHaveLength(1);
    expect(
      result.reconciliation.every(
        (v) => v.paid === undefined && v.difference === undefined,
      ),
    ).toBe(true);
    d.tables.payables![0].item = 'irrelevant';
    expect(purchaseChain(d, sampleOrder).list[5].active).toHaveLength(1);
  });
  it('将现有追踪的来源分录还原为单号和分录双重关联', () => {
    const rows = chain().tables.steps!.filter((r) => r.entry === '111');
    const input = rows.map((r) => ({
      stage: r.stage!,
      form: r.stage!,
      rows: [
        {
          ...r,
          parent: undefined,
          parentFid: undefined,
          parentEntry: undefined,
          source: '111',
        },
      ],
    }));
    const lines = fromTrace(input);
    expect(lines[1].parentFid).toBe('6100');
    expect(lines[2].parentFid).toBe('6200');
    expect(rows[1].parentEntry).toBe('111');
  });
});
describe('关系图和仓库分页', () => {
  it('分录仅一次入图，节点不按名称合并，两条边不能使金额重复', () => {
    const rows = demoBook('network', day).tables.orders!;
    const graph = relationGraph(rows);
    expect(graph.edges.size).toBeGreaterThan(100);
    expect(graphPages(rows).flat()).toEqual(rows);
    for (const p of graphPages(rows))
      expect(layoutGraph(p).cols.every((c) => c.length <= 8)).toBe(true);
    expect(
      totalsByCurrency([
        line('orders'),
        line('orders', { currency: 'USD' }),
      ]).map((t) => t.value),
    ).toEqual([120, 120]);
  });
  it('同位置多物料、稀疏层号、缺坐标与示意区明确区分', () => {
    const d = stock();
    d.tables.locations![1].level = 1;
    d.tables.locations![2].level = 999999;
    d.tables.locations!.splice(3, 1);
    const slots = warehouseSlots(plan(d), '一号仓');
    expect(slots).toHaveLength(63);
    expect(slots.filter((s) => !s.mapped)).toHaveLength(1);
    expect(slots[0].points).toHaveLength(2);
    const views = rackLayout(slots).flat();
    expect(views).toHaveLength(63);
    expect(views.every((p) => p.x < 10 && p.y < 6 && p.z < 6)).toBe(true);
  });
});
