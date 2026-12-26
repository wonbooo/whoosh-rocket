import { describe, expect, it } from 'vitest';
import {
  chartData,
  chartSpec,
  CHART_TYPES,
  type ChartDatum,
} from '@/features/analysis/chartSpec';
import { collection } from '@/features/analysis/moreCharts';
import { chartExamples } from '@/features/analysis/chartGuide';
import {
  bySeries,
  plotWarning,
  runningData,
  waffleData,
} from '@/features/analysis/extraSpec';
import { queryFields } from '@/features/analysis/chartPresentation';
import {
  chartColors,
  chartControls,
  chartStyleSchema,
  defaultChartStyle,
  finishes,
  paletteNames,
  styleSpec,
} from '@/features/analysis/chartStyles';
import { verifyWorkspace } from '@/features/analysis/validation';
import {
  initialMapping,
  recommendedMapping,
  studioData,
  studioExample,
} from '@/features/analysis/studioData';
import type { Grid } from '@/features/office/workbooks';

const book: Grid = {
  title: '练习',
  headers: ['区间', '系列', '含税金额', '币别'],
  rows: [
    ['乙', '南', 2, '元'],
    ['乙', '北', 7, '元'],
    ['甲', '北', 1, '元'],
    ['乙', '南', 4, '元'],
  ],
};
const mapping = {
  x: 0,
  y: 2,
  series: 1,
  split: false,
  aggregation: 'sum' as const,
};
const raw = (...values: number[]): ChartDatum[] =>
  values.map((value, i) => ({ dimension: String(i), series: '', value }));
const matrix: ChartDatum[] = ['一', '二'].flatMap((dimension, j) =>
  [1 + j, 2, 2].map((value, i) => ({ dimension, series: String(i), value })),
);

describe('图表实验室', () => {
  it('图表库中所有选项都能用内置示例绘制，不遗漏或重复类型', () => {
    const keys = CHART_TYPES.map(({ value }) => value);
    const visible = collection.flatMap(([, types]) => [...types]);
    expect(new Set(visible).size).toBe(54);
    expect([...visible].sort()).toEqual([...keys].sort());
    for (const type of keys) {
      const { dataset, result } = studioData(
        studioExample,
        type,
        recommendedMapping(type, initialMapping(studioExample)),
      );
      expect(result.problem, type).toBeUndefined();
      expect(chartExamples[type], type).toBeTruthy();
      const rows = chartData(result.samples ?? result.rows, !!dataset.series);
      expect(rows.length, type).toBeGreaterThan(0);
      expect(plotWarning(type, rows, !!dataset.series), type).toBe('');
      if (type === 'kpi' || type === 'gauge' || type === 'liquid') continue;
      expect(
        chartSpec(type, rows, !!dataset.series, '数量').type,
        type,
      ).toBeTruthy();
    }
  });
  it('各统计方式按原表顺序分组，空白、0、负数和缺测有区别', () => {
    for (const [aggregation, value] of [
      ['sum', 13],
      ['avg', 13 / 3],
      ['max', 7],
      ['min', 2],
      ['count', 3],
    ] as const) {
      const { result } = studioData(book, 'bar', { ...mapping, aggregation });
      expect(result.rows.map((r) => [r.dimension, r.value])).toEqual([
        ['乙', value],
        ['甲', 1],
      ]);
    }
    const rows = [
      ['', '北', '-1,200.50', '元'],
      ['', '南', 0, '元'],
    ];
    expect(
      studioData({ ...book, rows }, 'bar', mapping).result.rows[0],
    ).toMatchObject({ dimension: '（空白）', value: -1200.5 });
    expect(
      studioData({ ...book, rows: [['甲', '北', '', '元']] }, 'line', mapping)
        .result.problem,
    ).toContain('空白');
    expect(
      studioData({ ...book, rows: [] }, 'bar', mapping).result.problem,
    ).toContain('没有数据');
  });
  it('缺少系列、不同单位、非可加指标给出修正提示', () => {
    expect(
      studioData(book, 'sankey', { ...mapping, series: 0 }).result.problem,
    ).toContain('不同');
    expect(
      studioData(
        { ...book, rows: [...book.rows, ['甲', '北', 15, '美元']] },
        'kpi',
        mapping,
      ).result.problem,
    ).toContain('币种');
    expect(
      studioData(book, 'percent-bar', { ...mapping, aggregation: 'avg' }).result
        .problem,
    ).toContain('不能直接累加');
    expect(
      studioData(book, 'bar', { ...mapping, split: true, aggregation: 'avg' })
        .result.rows[0].series,
    ).toEqual({ 南: 3, 北: 7 });
    expect(
      studioData(book, 'kpi', { ...mapping, aggregation: 'avg' }).result.rows[0]
        .value,
    ).toBe(3.5);
  });
  it('箱线图保留逐行样本，分布图按实际频数而非去重后样本数累计', () => {
    expect(
      studioData(book, 'boxplot', mapping).result.samples?.map((s) => s.value),
    ).toEqual([2, 7, 1, 4]);
    const { result } = studioData(
      { ...book, rows: [...book.rows, ...book.rows.slice(0, 1)] },
      'ecdf',
      mapping,
    );
    const spec = chartSpec(
      'ecdf',
      chartData(result.rows, false),
      false,
      '行数',
    );
    expect(spec.data).toMatchObject([
      { x: 1, share: 20 },
      { x: 2, share: 60 },
      { x: 4, share: 80 },
      { x: 7, share: 100 },
    ]);
  });
  it('旧看板可加载，新样式、图形和明细视图可往返且不改变查询内容', () => {
    const { dataset } = studioData(book, 'rank', mapping);
    const base = {
      ...dataset,
      dimension: { field: 'FDate', display: 'value' as const },
      series: { field: 'FOrg', display: 'value' as const },
      measure: { field: 'FAmount', display: 'value' as const },
    };
    const state = { datasets: [base], dashboards: [] };
    expect(verifyWorkspace(state).datasets[0].chartStyle).toBeUndefined();
    const styled = {
      ...base,
      chartStyle: {
        palette: 'porcelain' as const,
        finish: 'sketch' as const,
        grid: false,
      },
      tableView: 's2' as const,
    };
    expect(
      verifyWorkspace({ ...state, datasets: [styled] }).datasets[0],
    ).toEqual(styled);
    expect(queryFields(styled)).toEqual(base);
    expect(styled.chartStyle.finish).toBe('sketch');
    expect(() =>
      verifyWorkspace({
        ...state,
        datasets: [{ ...styled, tableView: 'custom' }],
      }),
    ).toThrow();
    expect(() =>
      verifyWorkspace({
        ...state,
        datasets: [{ ...styled, chartStyle: { finish: 'custom' } }],
      }),
    ).toThrow();
  });
});
describe('业务图形计算', () => {
  it('瀑布图按顺序累计正负值，三组移动均值不预填前两项', () => {
    const d = raw(6, -3, 9, -6);
    const rows = runningData('waterfall', d);
    expect(rows.map((v) => [v.start, v.running])).toEqual([
      [0, 6],
      [6, 3],
      [3, 12],
      [12, 6],
    ]);
    expect(runningData('moving-average', d).map((v) => v.average)).toEqual([
      undefined,
      undefined,
      4,
      0,
    ]);
    expect(runningData('deviation', d).map((v) => v.diff)).toEqual([
      4.5, -4.5, 7.5, -7.5,
    ]);
    expect(plotWarning('moving-average', raw(2, 3), false)).toContain('至少');
  });
  it('帕累托排序和华夫图整数配额不改变输入，合计始终为 100', () => {
    const d = raw(1, 6, 3);
    expect(
      runningData('pareto', d).map((v) => [v.value, v.cumulativeShare]),
    ).toEqual([
      [6, 60],
      [3, 90],
      [1, 100],
    ]);
    expect(d.map((r) => r.value)).toEqual([1, 6, 3]);
    const cells = waffleData(raw(1, 1, 1, 0));
    expect(new Set(cells.map((c) => [c.column, c.row].join('-'))).size).toBe(
      100,
    );
    expect(
      ['0', '1', '2', '3'].map(
        (key) => cells.filter((c) => c.dimension === key).length,
      ),
    ).toEqual([34, 33, 33, 0]);
  });
  it('按分类分别计算占比和竞赛排名，并列第一后为第三', () => {
    expect(bySeries('rank', matrix).map((m) => m.rank)).toEqual([
      3, 1, 1, 1, 1, 1,
    ]);
    expect(
      bySeries('percent-bar', matrix)
        .slice(0, 3)
        .map((m) => m.share),
    ).toEqual([20, 40, 40]);
    expect(plotWarning('dumbbell', matrix, true)).toContain('两个系列');
    expect(
      plotWarning(
        'percent-area',
        matrix.map((d) => (d.dimension === '二' ? { ...d, value: 0 } : d)),
        true,
      ),
    ).toContain('合计为零');
    expect(plotWarning('pie', raw(4, -1), false)).toContain('非负');
    expect(plotWarning('sankey', raw(1), false)).toContain('第二个分类');
    expect(plotWarning('pie', raw(Infinity), false)).toContain('无效');
  });
  it('同名起点和终点不碰撞，零流量不伪造连接', () => {
    const { data } = chartSpec(
      'sankey',
      [
        { dimension: '甲', series: '甲', value: 7 },
        { dimension: '甲', series: '乙', value: 0 },
      ],
      true,
      '到货量',
    );
    expect(data).toEqual({
      value: { links: [{ source: '出 · 甲', target: '入 · 甲', value: 7 }] },
    });
  });
  it('画笔仅应用于当前图表，纹理与减少动态效果均停用入场动画', () => {
    const data = raw(1, 2, 3);
    const spec = chartSpec('cumulative', data, false, '到货量');
    for (const palette of paletteNames)
      for (const finish of finishes) {
        const style = chartStyleSchema.parse({
          palette,
          finish,
          grid: false,
          animation: true,
        });
        const colors = chartColors(palette, true);
        expect(colors.every((c) => /^#[a-f0-9]{6}$/i.test(c))).toBe(true);
        expect(styleSpec(spec, style, colors, true, true)).toMatchObject({
          animate: false,
          axis: { y: { grid: false } },
        });
      }
    expect(
      styleSpec(
        spec,
        { ...defaultChartStyle, animation: true },
        [],
        false,
        false,
      ),
    ).not.toHaveProperty('animate');
    expect(
      styleSpec(
        spec,
        { ...defaultChartStyle, finish: 'sketch', animation: true },
        [],
        false,
        false,
      ),
    ).toMatchObject({
      animate: false,
      children: [
        { style: { roughness: 1.25 } },
        { style: { roughness: 1.25 } },
      ],
    });
    expect(chartControls('pie', defaultChartStyle).grid).toBe(false);
    expect(chartControls('sankey', defaultChartStyle).labels).toBe(false);
    expect(JSON.stringify(spec)).toEqual(
      JSON.stringify(chartSpec('cumulative', data, false, '到货量')),
    );
  });
});
