import { it, expect } from 'vitest';
import { rehearsal } from '@/features/supply/demo';
import { parseBook, parseData, importRows } from '@/features/supply/records';
import {
  buildPlan,
  planDraft,
  substitutes,
  transfers,
  standard,
} from '@/features/supply/planning';
import {
  activeBids,
  allocate,
  assignedRows,
  customize,
  strategies,
} from '@/features/supply/allocation';
import {
  bidding,
  tracking,
  impact,
  reconcile,
  rfqSheets,
} from '@/features/supply/business';
import { ratings, risks, grade } from '@/features/supply/suppliers';
import { shift } from '@/features/procurement/model';
import { asGrid } from '@/features/office/workbooks';
import { excelBytes } from '@/features/office/files';
const day = '2026-12-28';
it('逐日保留早于到货的真实缺口并按批量取整，缺资料时阻止转单', () => {
  const b = parseBook(rehearsal(day));
  const p = buildPlan(b, day, standard)[0];
  expect(p.timeline[4].left).toBe(-70);
  expect(p.qty).toBe(270);
  expect(p.atRisk).toBeTruthy();
  expect(p.backtest?.n).toBe(77);
  expect(planDraft(p, day).origin).toMatchObject({ max: 270, inbound: 100 });
  b.data.stock[0].horizon = '';
  expect(() => planDraft(buildPlan(b, day, standard)[0], day)).toThrow();
  expect(() => buildPlan(b, day, { ...standard, days: 0 })).toThrow();
  expect(() => parseData('stock', { ...b.data.stock[0], free: 100 })).toThrow();
});
it('调拨需要同货主且保护调出仓安全量，替代需双确认', () => {
  const b = rehearsal(day),
    p = buildPlan(b, day, standard);
  expect(transfers(p, p[0], b)[0]).toMatchObject({
    qty: 120,
    remaining: 150,
    total: 932,
  });
  expect(substitutes(p, p[0], b, day)[0].qty).toBe(70);
  b.data.substitutes[0].quality = '待核';
  expect(substitutes(p, p[0], b, day)).toHaveLength(0);
  b.data.stock[1].owner = '另一货主';
  expect(transfers(p, p[0], b)).toHaveLength(0);
});
it.each(strategies)('分配按数量、阶梯和供应能力约束 %s', (strategy) => {
  const b = rehearsal(day),
    bids = activeBids(b, day),
    p = buildPlan(b, day, standard)[0],
    choice = allocate(bids, 270, day, p.due, strategy, 60);
  expect(choice.filled).toBe(270);
  expect(
    choice.parts.every(
      (t) => t.qty <= 162 && t.qty <= t.bid.max && t.qty % 5 === 0,
    ),
  ).toBe(true);
  expect(
    assignedRows(planDraft(p, day), choice.parts, day).every(
      (r) => r.offerId && r.origin.split?.qty === 270,
    ),
  ).toBe(true);
  if (strategy === '总价最低') expect(choice.amount).toBe(1632);
  expect(() =>
    customize(bids, { [bids[0].id]: 270 }, 270, day, p.due, 100),
  ).toThrow();
});
it('新一轮未核准不回退旧报价，回填文件不可自行核准', async () => {
  const b = rehearsal(day);
  const first = b.data.quotes[0];
  b.data.quotes.push({ ...first, round: 2, approved: '待核', id: 'two' });
  expect(activeBids(b, day)).toHaveLength(2);
  expect(bidding(b, day).extras).toHaveLength(1);
  expect(() => rfqSheets(b.data.invitations)).toThrow();
  const [q] = rfqSheets([b.data.invitations[0]]);
  const cols = q.rows[0];
  const { columns } = await import('@/features/supply/catalog');
  q.rows[1] = columns('quotes').map((f) => first[f.key]);
  const bytes = await excelBytes([q]);
  const grid = asGrid('供方回报.xlsx', new Uint8Array(bytes).buffer);
  expect(grid.headers).toEqual(cols);
  expect(importRows('quotes', grid, 'test')[0].approved).toBe('待核');
});
it('变更核对和承诺日期分别作用于原交期及最新交期', () => {
  const b = rehearsal(day),
    v = b.data.orders[0];
  v.arrived = shift(day, -1);
  v.due = shift(day, -3);
  v.status = '已完成';
  expect(tracking(b, day)[0]).toMatchObject({ original: false, agreed: true });
  const result = impact(b, { ...b.data.changes[0], kind: '取消' });
  expect(result.issues.length).toBeGreaterThan(0);
});
it('对账不跨币种、汇总不抵消重复行或跨月差异', () => {
  const b = rehearsal(day);
  const v = b.data.statement[0];
  let r = reconcile(b, '2026-12', '')[0];
  expect(r.delta).toBe(-10);
  b.data.statement.push({ ...v, id: '2' });
  r = reconcile(b, '2026-12', '')[0];
  expect(r.delta).toBeUndefined();
  expect(r.issues).toContain('重复凭证');
  b.data.statement.pop();
  v.date = '2027-01-01';
  v.currency = 'USD';
  expect(reconcile(b, '2026-12', '')[0].issues).toEqual(
    expect.arrayContaining(['跨月', '币别差异']),
  );
});
it('供方评价缺少样本不填零，风险保留可复核的供方物料', () => {
  const b = rehearsal(day);
  expect(grade([undefined, 80], [50, 50])).toMatchObject({
    score: 80,
    coverage: 50,
  });
  expect(grade([undefined], [100]).score).toBeUndefined();
  expect(ratings(b, '2026-12', day)).toHaveLength(3);
  expect(
    risks(b, day).some((v) => v.code === '质量' && v.item === 'T-101'),
  ).toBe(true);
});
