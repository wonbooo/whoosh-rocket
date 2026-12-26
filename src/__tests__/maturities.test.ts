import { describe, it, expect, vi, afterEach } from 'vitest';
import * as read from '@/features/insights/read';
import type { DataSet, Line } from '@/features/insights/lines';
import {
  intervals,
  loadMaturities,
  maturitySheets,
  pairPlans,
  planTotal,
  validatePeriod,
  type Side,
} from '@/features/insights/maturities';
const today = '2026-12-30',
  range = { from: today, to: '2027-01-07' };
const line = (
  entry: string,
  due: string,
  amount: number,
  currency = 'CNY',
  org = '1',
): Line => ({
  org,
  entry,
  fid: '1',
  bill: 'DEMO',
  date: today,
  due,
  id: entry,
  scheduled: amount + 20,
  settled: 20,
  amount,
  currency,
});
function dataset(id: Side, rows: Line[], prior = false): DataSet {
  return {
    id,
    source: id,
    range: { from: prior ? '1900-01-01' : range.from, to: range.to },
    rows,
    notes: [],
    at: 0,
  };
}
const ar = dataset('receivable', [
  line('1', today, 36.11),
  line('2', '2027-01-03', 12.43),
  line('3', today, 20, 'USD'),
]);
const ap = dataset('payable', [
  line('1', today, 50.54),
  line('2', '2027-01-04', 45),
  line('3', today, 15, 'USD'),
]);
afterEach(() => vi.restoreAllMocks());
describe('收付对照', () => {
  it('按币别隔离，同内码不同方向保留，差额按分期日期计算', () => {
    const plan = pairPlans(ar, ap, range, today, false);
    expect(plan.groups).toHaveLength(2);
    const group = plan.groups[0];
    expect(planTotal(group.lines)).toMatchObject({
      income: 48.54,
      expense: 95.54,
      delta: -47,
      issues: 0,
    });
    expect(() => planTotal(plan.groups.flatMap((g) => g.lines))).toThrow(
      '不能合计',
    );
    expect(
      intervals(group, plan, 'week').map((p) => [p.label, p.delta]),
    ).toEqual([
      ['2026-12-30 至 2027-01-03', -2],
      ['2027-01-04 至 2027-01-07', -45],
    ]);
    expect(intervals(group, plan, 'month').map((p) => p.label)).toEqual([
      '2026-12',
      '2027-01',
    ]);
    expect(intervals(group, plan, 'day')).toHaveLength(3);
    const sheets = maturitySheets(group, plan, 'day');
    expect(JSON.stringify(sheets)).not.toContain('USD');
    expect(sheets[1].rows).toHaveLength(5);
  });
  it('收付对照按分期行筛选，汇总说明和警告保留在筛选区上方', () => {
    const plan = pairPlans(ar, ap, range, today, false);
    for (const warnings of [[], ['提示甲', '提示乙']]) {
      const [sheet] = maturitySheets(
        plan.groups[0],
        { ...plan, warnings },
        'day',
      );
      const index = sheet.headerRow! - 1;
      expect(sheet.rows[index][0]).toBe('分期到期日');
      expect(sheet.rows.slice(4, index)).toEqual(warnings.map((s) => [s]));
      expect(sheet.rows.slice(index + 1)).toHaveLength(3);
      expect(sheet.rows.slice(index + 1).every((r) => r.length === 6)).toBe(
        true,
      );
    }
  });
  it('闭合区间允许某一侧无正数余额，逾期单列，金额异常只影响对应时段', () => {
    const r = dataset(
      'receivable',
      [{ ...line('1', '2026-01-03', 46), settled: 19 }, line('2', today, 12)],
      true,
    );
    const plan = pairPlans(r, dataset('payable', [], true), range, today, true);
    const periods = intervals(plan.groups[0], plan, 'week');
    expect(periods[0]).toMatchObject({
      label: '历史逾期',
      delta: undefined,
      income: 46,
      issues: 1,
    });
    expect(periods[1]).toMatchObject({ delta: 12, expense: 0, issues: 0 });
  });
  it('阻断日期越界、重复分期、缺失金额、来源混用和组织混算', () => {
    expect(() => validatePeriod(range, '2026-12-31', true)).toThrow('今天');
    expect(() =>
      validatePeriod({ from: '2024-01-01', to: '2025-01-01' }, today, false),
    ).toThrow('366');
    expect(() =>
      pairPlans(ar, dataset('payable', [], true), range, today, false),
    ).toThrow('范围不一致');
    expect(() =>
      pairPlans(ar, { ...ap, demo: true }, range, today, false),
    ).toThrow('来源不一致');
    for (const rows of [
      [...ar.rows, ar.rows[0]],
      [{ ...ar.rows[0], amount: NaN }],
      [line('4', '2027-01-08', 43)],
      [line('1', today, -9)],
    ]) {
      expect(() =>
        pairPlans(dataset('receivable', rows), ap, range, today, false),
      ).toThrow();
    }
    const p = pairPlans(
      ar,
      dataset('payable', [line('1', today, 8, 'CNY', '2')]),
      range,
      today,
      false,
    );
    expect(p.groups).toHaveLength(3);
  });
  it('模拟数据不触网，真实模式任何一侧失败不补零，已取消则不再读取', async () => {
    const fetch = vi
      .spyOn(read, 'readData')
      .mockResolvedValueOnce(ar)
      .mockRejectedValueOnce(new Error('无权限'));
    const c = new AbortController();
    expect(
      (await loadMaturities(range, today, false, true, c.signal)).groups.length,
    ).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
    await expect(
      loadMaturities(range, today, false, false, c.signal),
    ).rejects.toThrow('无权限');
    expect(fetch).toHaveBeenCalledTimes(2);
    c.abort();
    await expect(
      loadMaturities(range, today, false, false, c.signal),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
