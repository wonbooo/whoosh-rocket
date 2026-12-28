import { it, describe, expect } from 'vitest';
import {
  costPeriod,
  costExample,
  decompose,
  costIssue,
  saveTarget,
} from '../features/management/cost';
import {
  costFromFile,
  costFile,
  costResult,
} from '../features/management/costSources';
const period = costPeriod('2026-12-27', '2026-12', '月度');
const sample = () => costExample(period);
describe('采购降本分析', () => {
  it('年初、季度、闰年整月与未完成月的对照期', () => {
    expect(period.previous).toEqual({ from: '2026-11-01', to: '2026-11-27' });
    expect(costPeriod('2026-01-31', '2024-02', '月度').previous.to).toBe(
      '2024-01-31',
    );
    expect(costPeriod('2026-01-31', '2026-01', '季度')).toMatchObject({
      period: '2026-Q1',
      previous: { from: '2025-10-01', to: '2025-10-31' },
    });
    expect(costPeriod('2026-01-31', '2024-09', '年度')).toMatchObject({
      period: '2024',
      previous: { from: '2023-01-01', to: '2023-12-31' },
    });
  });
  it('仅有本期或基期成交时，不把整期缺失当作新增或停购节省', () => {
    const data = sample();
    for (const date of [period.current.from, period.previous.from]) {
      const set = { ...data, lines: data.lines.filter((v) => v.date === date) };
      const b = decompose(set, '含税成交')[0];
      expect(b.missing).toContain('没有成交记录');
      expect(b.parts.every((p) => p.status === '单期待核')).toBe(true);
      expect(b.ready).toBe(false);
      const output = costResult(set, b, '含税成交', false);
      expect(output[0].rows.find((r) => r[0] === '合计变动')?.[1]).toBeNull();
    }
  });
  it('同品换供方，量价分离，停购不计作降本', () => {
    const [cny, usd] = decompose(sample(), '含税成交');
    expect(cny).toMatchObject({
      old: 30100,
      actual: 29800,
      change: -300,
      volume: 0,
      saving: 700,
      added: 2500,
      ceased: 2100,
      ready: true,
      residual: 0,
    });
    expect(cny.parts.find((p) => p.r.item === 'MAT-001')).toMatchObject({
      vendors: 2,
      price: -1500,
      volume: 2000,
      contractImpact: -1500,
    });
    expect(usd).toMatchObject({ saving: 8, ready: false, comparable: 1 });
    expect(usd.rejected[0].problem).toContain('低价');
    expect(decompose(sample(), '含税成交', true)[0]).toMatchObject({
      saving: 100,
      added: 4900,
      residual: 0,
    });
  });
  it('附加费不能当零，分摊不能重复，税额与含税合计不一致不出目标', () => {
    const data = sample(),
      v = data.lines[0];
    expect(decompose(data, '含税到货')[0].actual).toBe(29800 + 8 + 8 + 14 + 26);
    v.freight = undefined;
    expect(decompose(data, '含税到货')[0].rejected).toHaveLength(3);
    expect(decompose(data, '未税成交')[0].rejected).toHaveLength(0);
    v.netAmount! += 10;
    expect(costIssue(v, '含税成交')).toContain('价税');
    v.voucher = data.lines[1].voucher;
    expect(() => decompose(data, '含税到货')).toThrow('分摊');
  });
  it('工作簿往返，金蝶采购行补录时拒绝修改来源和重复键', () => {
    const data = sample();
    const [h, ...rows] = costFile(data.lines)[0].rows;
    const grid = {
      title: '成本',
      headers: h.map(String),
      rows: rows.map((r) =>
        r.map((v) => (v == null ? '' : (v as string | number))),
      ),
    };
    const copy = costFromFile(grid, period);
    expect(decompose(copy, '含税到货')[0].actual).toBe(
      decompose(data, '含税到货')[0].actual,
    );
    const live = { ...data, source: '金蝶' as const };
    expect(costFromFile(grid, period, live).lines).toHaveLength(
      data.lines.length,
    );
    grid.rows[0][h.indexOf('含税金额')] = 200;
    expect(() => costFromFile(grid, period, live)).toThrow('已有的含税金额');
    expect(() =>
      costFromFile({ ...grid, rows: [...grid.rows, grid.rows[1]] }, period),
    ).toThrow('重复');
  });
  it('目标按期间、组织、币别与成本口径分别保存，零可清除指定目标', () => {
    const t = {
      period: '2026',
      currency: 'CNY',
      org: '100',
      basis: '含税成交',
      goal: 33,
    };
    const a = saveTarget([t], { ...t, basis: '含税到货' });
    const b = saveTarget(a, { ...t, currency: 'EUR' });
    expect(saveTarget(b, { ...t, goal: 0 })).toHaveLength(2);
    expect(saveTarget(b, { ...t, goal: 12 })).toHaveLength(3);
    expect(() => saveTarget(b, { ...t, goal: -10 })).toThrow('金额');
  });
});
