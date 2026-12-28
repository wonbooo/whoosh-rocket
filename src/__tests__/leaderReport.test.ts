import { it, expect, describe } from 'vitest';
import {
  comparison,
  windows,
  periodBlocks,
  snapshotBlock,
  type Action,
} from '../features/management/briefing';
import {
  prepareReport,
  reportRange,
  reportText,
  reportSheets,
  archive,
} from '../features/office/reports';
import type { Line } from '../features/insights/lines';
const day = '2026-12-27';
const line: Line = {
  id: 'x',
  org: '1',
  bill: 'PO1',
  fid: '1',
  entry: '2',
  date: day,
  amount: 125,
  currency: 'CNY',
  vendor: 'S1',
};
const month = reportRange('经营月报', day);
describe('经营报告', () => {
  it('一号日报对昨天，周报按同一星期几比较，闰年整月含月底', () => {
    const d = reportRange('经营日报', '2027-01-01');
    expect(windows('经营日报', d)[1]).toEqual({
      from: '2026-12-31',
      to: '2026-12-31',
    });
    expect(
      windows('经营周报', reportRange('经营周报', '2027-01-01'))[1].to,
    ).toBe('2026-12-25');
    expect(
      windows('经营月报', reportRange('经营月报', '2025-03-01', true))[2].to,
    ).toBe('2024-02-29');
  });
  it('无记录、来源失败、数值为零、缺失基数各自保留，不跨币种', () => {
    const actions: Action[] = [];
    const list = periodBlocks(
      'spend',
      [
        {
          rows: [line, { ...line, amount: 0, currency: 'USD' }],
          notes: [],
          window: month,
        },
        { rows: [], window: month, notes: [] },
        { error: '模块不可用', notes: [], window: month },
      ],
      actions,
      [],
      [],
    );
    expect(list.length).toBe(2);
    expect(list[0].sheet!.rows.map((r) => r[2])).toEqual([
      '状态',
      '已计算',
      '范围内无记录',
      '读取失败',
    ]);
    expect(list[1].sheet!.rows[1].at(-1)).toBe(0);
    expect(comparison(1, 0)).toBe('基数非正');
    expect(comparison(94.8, 98, true)).toBe('-3.2 个百分点');
    expect(actions[0].role).toBe('采购主管');
  });
  it('质量按实检数量加权，拒绝缺口为负的余额，逾期与当天分开', () => {
    const items = [
      { ...line, unit: '个', inspected: 10, good: 7, bad: 3 },
      { ...line, unit: '个', inspected: 90, good: 89, bad: 1 },
    ];
    expect(
      periodBlocks(
        'quality',
        [{ rows: items, notes: [], window: month }],
        [],
        [],
        [],
      )[0].sheet?.rows[1][4],
    ).toBe(96);
    const dues = [
      { ...line, due: day },
      { ...line, due: '2026-12-26', amount: 80 },
    ];
    const pending = snapshotBlock('payable', dues, day, '2027-01-02', []);
    expect(pending.sheet?.rows[1]).toEqual(['1', 'CNY', 1, 80, 1, 125]);
    expect(() =>
      snapshotBlock(
        'payable',
        [{ ...dues[0], amount: -10 }],
        day,
        '2027-01-02',
        [],
      ),
    ).toThrow('余额');
  });
  it('演示涵盖摘要、行动、四个快照、库存和多期原始凭证，失败及演示不自动归档', async () => {
    const r = await prepareReport(
      { name: '经营月报', period: month, today: day, demo: true },
      new AbortController().signal,
    );
    expect(r.unavailable).toEqual([]);
    expect(reportText(r)).toContain('库存与呆滞');
    expect(reportSheets(r).some((s) => s.name.includes('比较凭证'))).toBe(true);
    expect(r.blocks[0].actions?.length).toBeGreaterThan(1);
    expect(r.blocks.filter((b) => b.title.includes('当前快照'))).toHaveLength(
      5,
    );
    expect(r.safe).not.toMatch(/云杉|海棠|S001|PO-|示例组织/);
    await expect(
      archive({ ...r, demo: false, unavailable: ['销售'] }, true),
    ).rejects.toThrow('暂停自动归档');
    const c = new AbortController();
    c.abort();
    await expect(
      prepareReport(
        { name: '经营月报', period: month, today: day, demo: true },
        c.signal,
      ),
    ).rejects.toThrow();
  });
});
