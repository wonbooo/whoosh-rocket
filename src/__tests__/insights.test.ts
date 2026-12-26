import { describe, it, expect } from 'vitest';
import {
  ALL_TEMPLATES,
  instantiateTemplate,
  instantiateImportedBoard,
} from '@/features/analysis/templates';
import { readBoardExport, boardExport } from '@/features/analysis/normalize';
import {
  catalog,
  defaultSettings,
  subjects,
} from '@/features/insights/registry';
import { scenarios } from '@/features/scenarios/registry';
import { sampleData } from '@/features/insights/sample';
import { analyze, priceGroups, streak } from '@/features/insights/stats';
import {
  profiles,
  resolveFields,
  checkFields,
} from '@/features/insights/sources';
import { parseRows, buildQuery, prepareRows } from '@/features/insights/read';
import { dimensionKey, group } from '@/features/insights/lines';
import { rangeFor, previousRange } from '@/features/insights/dates';
import { drafts, addTickets } from '@/features/office/follow';
import { emptyOffice } from '@/features/office/book';
const day = '2026-12-26';
describe('业务模板', () => {
  it('保留原有二十一张模板并接入全部业务场景', () =>
    expect(new Set(ALL_TEMPLATES.map((i) => i.id)).size).toBe(
      21 + scenarios.length,
    ));
  it.each(subjects)('%s 配置导出不含业务记录，复制后独立', (id) => {
    const t = ALL_TEMPLATES.find((t) => t.id === id)!;
    const { dashboard, datasets } = instantiateTemplate(t);
    const raw = JSON.stringify(boardExport(dashboard, datasets));
    expect(raw).not.toContain('云杉');
    const copy = instantiateImportedBoard(readBoardExport(raw), '副本');
    expect(copy.dashboard.insight).toEqual(dashboard.insight);
    expect(copy.dashboard.insight).not.toBe(dashboard.insight);
    const data = sampleData(id, day);
    expect(data.rows.length).toBeGreaterThan(0);
    for (const rows of group(data.rows, (r) => dimensionKey(id, r)).values()) {
      const stats = analyze({ ...data, rows }, defaultSettings(id), day);
      expect(stats.metrics.length).toBeGreaterThanOrEqual(2);
      expect(stats.plots.length).toBeGreaterThan(1);
      expect(
        stats.metrics.every((m) => m.value == null || Number.isFinite(m.value)),
      ).toBe(true);
    }
  });
  it('日历跨年，分录不当成单数，草稿隔离，重复加入不增加', () => {
    const data = sampleData('arrivals', day),
      s = analyze(data, defaultSettings('arrivals'), day);
    expect(s.plots[0].points.map((p) => p.value)).toEqual([
      2, 1, 5, 3, 2, 2, 0,
    ]);
    expect(s.metrics[0].value).toBe(14);
    expect(s.plots[0].points.at(-1)?.label).toBe('2027-01-01');
    const d = drafts(s.plots[0].points[2].rows);
    expect(d).toHaveLength(3);
    expect(d[0].message).toContain('PO-104');
    expect(d[0].message).not.toContain('PO-105');
    const b = emptyOffice();
    expect(addTickets(b, data.rows)).toBe(15);
    expect(addTickets(b, data.rows)).toBe(0);
  });
  it('涨幅与贡献排序不同，无基价计入覆盖率分母', () => {
    const data = sampleData('prices', day);
    const x = priceGroups(data.rows);
    expect(x.changes[0].label).toContain('外箱');
    expect(x.cost[0].label).toContain('条码贴');
    expect(x.impact).toBeCloseTo(3080);
    expect(x.coverage).toBeCloseTo(85.13, 1);
    expect(x.changes.at(-1)?.value).toBeUndefined();
    data.rows[0].currency = 'USD';
    expect(() => analyze(data, { id: 'prices' }, day)).toThrow('币别');
  });
  it('同一退料单多条分录不多计', () => {
    const data = sampleData('returns', day);
    data.rows.push({ ...data.rows[0], entry: 'x' });
    const x = analyze(data, defaultSettings('returns'), day);
    expect(x.metrics.slice(0, 3).map((m) => m.value)).toEqual([11, 3, 7]);
  });
  it('缺失月份中断连续质量异常', () => {
    const rows = sampleData('quality', day).rows.filter((r) => r.good === 84);
    expect(streak(rows, 90)).toBe(6);
    expect(
      streak(
        rows.filter((r) => r.date !== '2026-11-01'),
        90,
      ),
    ).toBe(1);
  });
  it('无安全量、冲突安全量不推算，按仓库汇总安全量不重复', () => {
    const r = sampleData('stock', day).rows[0];
    expect(
      prepareRows('stock', [
        { ...r, qty: 2, available: 2 },
        { ...r, qty: 4, available: 4 },
      ])[0].balance,
    ).toBe(78);
    expect(
      prepareRows('stock', [r, { ...r, threshold: 1 }])[0].balance,
    ).toBeUndefined();
  });
  it('日期范围与同比环比', () => {
    expect(rangeFor({ id: 'spend', period: 'week' }, '2027-01-01').from).toBe(
      '2026-12-28',
    );
    expect(previousRange({ from: '2024-02-01', to: '2024-02-29' })).toEqual({
      from: '2024-01-01',
      to: '2024-01-31',
    });
    expect(
      previousRange({ from: '2024-02-01', to: '2024-02-29' }, true).to,
    ).toBe('2023-02-28');
  });
  it('库存与应付等扩展表单必须核对字段', () => {
    const meta = { formId: 'STK_Inventory', formName: '库存', fields: [] };
    const x = resolveFields('stock', meta);
    expect(() => checkFields('stock', x)).toThrow('可用量');
    expect(() => resolveFields('stock', meta, { qty: 'FQty;select' })).toThrow(
      '字段标识',
    );
    expect(catalog.stock.cadence).toBe('live');
  });
  it('审核状态、作废、关闭和余额均进入金蝶查询，缺列和重复行阻断', () => {
    const p = profiles.arrivals!,
      q = buildQuery(p, p.fields, { from: day, to: '2027-01-01' }, 7);
    expect(q.filterString).toContain("FDeliveryDate < '2027-01-02'");
    expect(q.filterString).toContain("FMRPFreezeStatus = 'A'");
    expect(q.filterString).toContain('FPurchaseOrgId = 7');
    expect(q.filterString).toContain('FRemainReceiveQty > 0');
    const line = q.keys.map((k) => (k.includes('Date') ? day : '1'));
    expect(() =>
      parseRows('arrivals', p, p.fields, q.keys, [line, line], day),
    ).toThrow('重复');
    expect(() =>
      parseRows('arrivals', p, p.fields, q.keys, [line.slice(1)], day),
    ).toThrow('字段清单');
  });
});
