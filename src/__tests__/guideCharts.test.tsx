import { cleanup, render, screen } from '@testing-library/react';
import { ChartView } from '@/features/analysis/ChartView';
import { chartData, chartSpec } from '@/features/analysis/chartSpec';
import { histogramBins } from '@/features/analysis/distributions';
import {
  aggregate,
  fieldKeys,
  validateDataset,
} from '@/features/analysis/model';
import { presentDataset } from '@/features/analysis/presentation';
import { stepCaption, stepIssue } from '@/features/analysis/chartGuide';
import { exampleCatalog } from '@/features/analysis/exampleCatalog';
import type { ChartType, Dataset } from '@/features/analysis/types';

const data = (chartType: ChartType, patch: Partial<Dataset> = {}): Dataset =>
  presentDataset({
    id: 'ds',
    name: '分布',
    formId: 'TEST',
    chartType,
    aggregation: 'sum',
    dimension: { field: 'FKind', display: 'value' },
    measure: { field: 'FQty', display: 'value' },
    series: null,
    seriesCases: [],
    columns: [],
    filters: [],
    limit: 20,
    ...patch,
  });
const histogram = data('histogram', {
  dimension: { field: 'FQty', display: 'value' },
});
afterEach(cleanup);

it('区间频次含所有重复数值，保留零和负值，最大值只计算一次', () => {
  const result = aggregate([[-1], [0], ['0.0'], [1], [2], [2], [2]], histogram);
  expect(result.rows).toHaveLength(4);
  const expected = [
    { dimension: '-1', series: '', value: 1 },
    { dimension: '0', series: '', value: 2 },
    { dimension: '1', series: '', value: 1 },
    { dimension: '2', series: '', value: 3 },
  ];
  const spec = chartSpec(
    'histogram',
    chartData(result.rows, false),
    false,
    '行数',
  );
  expect(spec).toMatchObject({
    type: 'interval',
    data: expected,
    transform: [],
  });
  expect(histogramBins([])).toEqual([]);
  expect(histogramBins([{ dimension: '-3.5', series: '', value: 5 }])).toEqual([
    { dimension: '-3.5', series: '', value: 5 },
  ]);
});
it('直方图小数区间左闭右开，末区间包含最大端点，保留空区间', () => {
  const result = aggregate([[-0.3], [-0.15], [0], [0], [0], [0.3]], histogram);
  const bins = histogramBins(chartData(result.rows, false));
  expect(bins.map((d) => d.dimension)).toEqual([
    '[-0.3, -0.15)',
    '[-0.15, 0)',
    '[0, 0.15)',
    '[0.15, 0.3]',
  ]);
  expect(bins.map((d) => d.value)).toEqual([1, 1, 3, 1]);
  expect(
    histogramBins(
      chartData(aggregate([[0], [0], [0], [10]], histogram).rows, false),
    ).map((d) => d.value),
  ).toEqual([3, 0, 1]);
});
it('直方图拒绝文本、重复单头与混合单位，避免把空值当成零', () => {
  const purchase = { ...histogram, formId: 'PUR_PurchaseOrder' };
  const catalog = exampleCatalog(purchase.formId);
  expect(
    validateDataset(
      { ...purchase, dimension: { field: 'FDate', display: 'value' } },
      'chart',
      catalog,
    ).valid,
  ).toBe(false);
  expect(aggregate([[null], [1]], histogram).problem).toContain('缺少有效数值');
  expect(fieldKeys(purchase)).toContain('FUnitId.FNumber');
  expect(
    aggregate(
      [
        [1, '箱'],
        [2, '个'],
      ],
      purchase,
    ).problem,
  ).toContain('多个币别或计量单位');
  const headers = {
    ...purchase,
    dimension: { field: 'FBillAllAmount', display: 'value' as const },
  };
  expect(
    aggregate(
      [
        [1, 5, 'CNY'],
        [1, 5, 'CNY'],
      ],
      headers,
    ).problem,
  ).toContain('重复单据');
});
it('箱线图保留各分组、系列的逐行样本和重复值，普通图仍只保留分组汇总', () => {
  const series = { field: 'FStatus', display: 'value' as const };
  const box = data('boxplot', { series });
  const rows = [
    ['组件', '已发', 2],
    ['组件', '已发', 2],
    ['组件', '未发', 9],
    ['耗材', '已发', -1],
  ];
  const result = aggregate(rows, box);
  expect(result.rows[0].value).toBe(13);
  expect(chartData(result.samples!, true)).toEqual([
    { dimension: '组件', series: '已发', value: 2 },
    { dimension: '组件', series: '已发', value: 2 },
    { dimension: '组件', series: '未发', value: 9 },
    { dimension: '耗材', series: '已发', value: -1 },
  ]);
  expect(aggregate(rows, data('bar', { series }))).not.toHaveProperty(
    'samples',
  );
  expect(stepCaption('measure', box, null)).toBe('FQty分布');
  expect(
    stepIssue(
      'measure',
      { ...box, measure: { field: '', display: 'value' } },
      null,
    ),
  ).toContain('样本');
});
it.each(['heatmap', 'cell'] as const)(
  '%s 用第二个分类作 Y 轴，以数值表示颜色',
  (chartType) => {
    const matrix = data(chartType, {
      series: { field: 'FBuyer', display: 'value' },
    });
    const result = aggregate(
      [
        ['甲', '乙', 4],
        ['甲', '乙', 5],
      ],
      matrix,
    );
    expect(
      chartSpec(chartType, chartData(result.rows, true), true, '件'),
    ).toMatchObject({
      type: 'cell',
      data: [{ dimension: '甲', series: '乙', value: 9 }],
      encode: { x: 'dimension', y: 'series', color: 'value' },
    });
    const wrong = { ...matrix, series: matrix.dimension };
    expect(stepIssue('series', wrong, null)).toContain('不同');
    expect(validateDataset(wrong).valid).toBe(false);
  },
);
it.each(['gauge', 'liquid'] as const)(
  '%s 用合计值与自动刻度，兼容负数、零、单位和去重张数',
  (chartType) => {
    const d = data(chartType);
    const view = (value: number, billTotal?: number) => (
      <ChartView
        dataset={d}
        chartType={chartType}
        result={{
          detail: [],
          rows: [{ dimension: '合计', series: {}, value }],
          billTotal,
          unit: '件',
          skipped: 0,
          truncated: false,
          fetched: 1,
          queryTruncated: false,
        }}
      />
    );
    const { rerender } = render(view(0));
    expect(screen.getByRole('img')).toHaveAccessibleName(
      '0 件，自动刻度 0 至 1',
    );
    rerender(view(-19.5));
    expect(screen.getByRole('img')).toHaveAccessibleName(
      '-19.5 件，自动刻度 -20 至 20',
    );
    rerender(view(165));
    expect(screen.getByRole('img')).toHaveAccessibleName(
      '165 件，自动刻度 0 至 200',
    );
    rerender(view(12, 3));
    expect(screen.getByRole('img')).toHaveAccessibleName(
      '3 张，自动刻度 0 至 5',
    );
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|\d%/);
  },
);
