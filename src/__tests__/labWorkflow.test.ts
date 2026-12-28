import { it, describe, expect } from 'vitest';
import { scenarios } from '../features/scenarios/registry';
import { demoRun } from '../features/scenarios/demo';
import { aggregate, groupOf } from '../features/scenarios/aggregate';
import { CHART_TYPES } from '../features/analysis/chartSpec';
import { fieldNeeds } from '../features/analysis/presentation';
import { labRecord } from '../features/management/labRecord';
import {
  defaultLab,
  settings,
  validateLab,
  usable,
  compareSlices,
  plotGrid,
  labSheets,
  recommend,
  sliceScene,
} from '../features/management/lab';
import {
  releaseScene,
  takeScene,
  transferScene,
} from '../features/management/labTransfer';
const day = '2026-12-27';
const s = usable('biz-purchase-tax');
const c = defaultLab(s);
const run = demoRun(settings(c), day);
describe('业务图表实验室', () => {
  it('全部业务场景默认分组与总数沿用原口径，推荐图给出相同数值', () => {
    for (const scene of scenarios) {
      const config = validateLab(defaultLab(scene));
      const data = demoRun(settings(config), day);
      const original = aggregate(scene, data.rows, {
        group: scene.group,
        measure: 'metric',
      });
      const a = sliceScene(config, data);
      expect(a.summary.unit, scene.name).toBe(original.unit);
      expect(a.summary.stats, scene.name).toEqual(original.stats);
      const type = recommend(a.summary, config.group)[0];
      const chart = plotGrid(a, config.group, type, 24);
      if (original.stats.value != null) {
        expect(chart.result.problem, scene.name).toBeFalsy();
        if (type === 'kpi')
          expect(chart.result.rows[0].value).toBe(original.stats.value);
        else
          expect(chart.values.map((v) => v[1])).toEqual(
            original.groups
              .slice(0, 24)
              .filter((g) => g.value != null)
              .map((g) => g.value),
          );
      }
    }
  });
  it('全部可选图形都能接收原始业务分组和必要系列', () => {
    const a = sliceScene(c, run);
    for (const { value } of CHART_TYPES) {
      const chart = plotGrid(
        a,
        c.group,
        value,
        20,
        fieldNeeds('chart', value).seriesRequired ? 'item' : '',
      );
      expect(chart.result.problem, value).toBeFalsy();
      expect(chart.result.rows.length, value).toBeGreaterThan(0);
    }
  });
  it('保留选中的分组、筛选、期间和币别。不存在的条件不扩展到其它数据', () => {
    const a = sliceScene(c, run);
    const category = a.summary.groups[0].name;
    const v = defaultLab(s, {
      run,
      view: run.options,
      options: {
        partition: a.summary.unit,
        group: s.group,
        measure: 'metric',
        category,
      },
    });
    const narrowed = sliceScene(v, run);
    expect(narrowed.rows).toEqual(
      a.rows.filter((r) => groupOf(r, c.group) === category),
    );
    expect(narrowed.summary.stats.value).toBe(a.summary.groups[0].value);
    expect(sliceScene({ ...v, query: '不存在的文本' }, run).rows).toEqual([]);
    expect(sliceScene({ ...v, category: '不存在' }, run).rows).toEqual([]);
    expect(sliceScene({ ...v, partition: 'EUR' }, run).rows).toEqual([]);
    expect(
      sliceScene({ ...v, filters: { item: '未提供的物料' } }, run).rows,
    ).toEqual([]);
  });
  it('双图对照分别去重，不出现多对多关联放大或无来源补零', () => {
    const config = {
      ...c,
      mode: '双图联动' as const,
      group: 'month',
      other: 'biz-sales-book' as const,
      otherMeasure: 'metric' as const,
    };
    const one = sliceScene(config, run),
      sale = demoRun(settings(config, config.other), day);
    const other = sliceScene(config, sale, true);
    const joined = compareSlices(one, other, 'month');
    expect(joined.pairs.map((v) => v.left)).toEqual(
      one.summary.groups.map((v) => v.value),
    );
    const empty = sliceScene(config, { ...sale, rows: [] }, true);
    expect(
      compareSlices(one, empty, 'month').pairs.every((r) => r.right === null),
    ).toBe(true);
    expect(() =>
      compareSlices(one, { ...other, run: { ...sale, org: '异常' } }, 'month'),
    ).toThrow('组织');
    expect(() =>
      compareSlices(
        one,
        { ...other, run: { ...sale, day: '2026-11-01' } },
        'month',
      ),
    ).toThrow('日期');
    expect(labSheets(config, one, other).map((v) => v.name)).toContain('对照');
  });
  it('主图的口径约束同一场景的对照计数，跨币别数据不会增加行数', () => {
    const config = { ...c, mode: '双轴对比' as const, partition: 'CNY' };
    const main = sliceScene(config, run);
    expect(main.rows.length).toBeLessThan(run.rows.length);
    for (const m of ['rows', 'documents', 'attention'] as const) {
      const p = { ...config, otherMeasure: m };
      const alt = sliceScene(p, run, true, main.summary);
      expect(alt.rows).toEqual(main.rows);
      expect(alt.label).toContain('CNY');
      expect(sliceScene(p, run, true).rows).toEqual(main.rows);
      expect(compareSlices(main, alt, c.group).unmatchedRight).toBe(0);
      expect(
        labSheets(p, main, alt).find((s) => s.name === '对照明细')!.rows.length,
      ).toBe(main.rows.length + 1);
    }
  });
  it('不同场景的空白字段不作关系匹配，也不进入对照下钻导出', () => {
    const p = {
      ...c,
      mode: '双图联动' as const,
      group: 'month',
      other: 'biz-sales-book',
      otherMeasure: 'rows' as const,
    };
    const sale = demoRun(settings(p, p.other), day);
    const blank = (v: typeof sale) => ({
      ...v,
      rows: v.rows.map((r) => ({ ...r, values: { ...r.values, month: null } })),
    });
    const main = sliceScene(p, blank(run)),
      b = sliceScene(p, blank(sale), true);
    expect(compareSlices(main, b, p.group).pairs[0].match).toBe(false);
    const sheets = labSheets(p, main, b, '（未填）');
    expect(sheets.find((s) => s.name === '对照明细')!.rows.length).toBe(1);
    expect(
      sheets.find((s) => s.name === '主图明细')!.rows.length,
    ).toBeGreaterThan(1);
  });
  it('不同分组的单据数不累加，去重依据为单头，同步模板中严禁整批原始数据', () => {
    const a = sliceScene({ ...c, measure: 'documents', group: 'item' }, run);
    expect(plotGrid(a, 'item', 'kpi', 1).result.rows[0].value).toBe(
      a.summary.stats.docs,
    );
    expect(plotGrid(a, 'item', 'pie', 8).result.problem).toContain('累加');
    expect(
      plotGrid(a, 'item', 'percent-bar', 8, 'supplier').result.problem,
    ).toContain('累加');
    expect(
      labRecord.safeParse({ name: '配置', config: { ...c, rows: run.rows } })
        .success,
    ).toBe(false);
    const id = transferScene({
      run,
      view: run.options,
      options: { group: s.group, measure: 'metric' },
    });
    expect(takeScene(id)?.run).toBe(run);
    releaseScene(id);
    expect(takeScene(id)).toBeUndefined();
  });
});
