import type { Grid } from '../office/workbooks';
import type { ChartType, Dataset } from './types';
import type { QueryChartResult } from './merge';
import { cellNumber, type AggregatedRow } from './model';
import { fieldNeeds } from './presentation';
import { numericDistribution } from './moreCharts';
import { chartName } from './chartGuide';

export const studioExample: Grid = {
  title: '采购趋势 · 虚构示例',
  headers: ['月份', '渠道', '物料', '采购金额', '到货量', '库存净变化'],
  rows: [
    '一月',
    '二月',
    '三月',
    '四月',
    '五月',
    '六月',
    '七月',
    '八月',
  ].flatMap((month, i) =>
    ['华东', '华南'].flatMap((area, j) =>
      ['外箱', '标签', '胶带'].map((item, k) => {
        const base = [
          [52, 36, 71, 47, 68, 78, 64, 98],
          [34, 56, 39, 60, 42, 50, 80, 58],
        ][j][i];
        const units = Math.round(base * (3 - k) * 1.5) + i * 4;
        return [
          month,
          area,
          item,
          units * [12, 4, 7][k],
          units,
          Math.round((base - 49) * (0.75 + (i % 2))),
        ];
      }),
    ),
  ),
};
export interface StudioMapping {
  x: number;
  y: number;
  series: number;
  split: boolean;
  aggregation: 'sum' | 'count' | 'avg' | 'max' | 'min';
}
export function initialMapping(grid: Grid): StudioMapping {
  if (grid === studioExample)
    return { x: 0, y: 3, series: 1, split: false, aggregation: 'sum' };
  const y = grid.headers.findIndex((_, i) =>
    grid.rows.slice(0, 40).every((r) => cellNumber(r[i]) !== null),
  );
  const x = grid.headers.length > 1 && y === 0 ? 1 : 0;
  const second = grid.headers.findIndex((_, i) => i !== x && i !== y);
  return {
    x,
    y: y < 0 ? 0 : y,
    series: second >= 0 ? second : grid.headers.findIndex((_, i) => i !== x),
    split: false,
    aggregation: y < 0 ? 'count' : 'sum',
  };
}
export const aggregateNames = {
  sum: '求和',
  avg: '平均',
  count: '行数',
  min: '最小值',
  max: '最大值',
};
const ref = (field: string) => ({ field, display: 'value' as const });
type Bucket = { size: number; value: number };
export function studioData(grid: Grid, type: ChartType, m: StudioMapping) {
  const needs = fieldNeeds('chart', type);
  const split = needs.series && (m.split || needs.seriesRequired);
  const distribution = numericDistribution(type);
  const box = type === 'boxplot';
  const count = m.aggregation === 'count' && !box && !distribution;
  const measure = grid.headers[m.y];
  const x = grid.headers[m.x];
  const series = grid.headers[m.series];
  const label = count
    ? '行数'
    : distribution || box
      ? measure
      : measure + ' · ' + aggregateNames[m.aggregation];
  const name = chartName(type);
  const dataset: Dataset = {
    id: 'studio',
    name,
    formId: '',
    filters: [],
    columns: [],
    limit: 0,
    aggregation: count || distribution ? 'count' : 'sum',
    chartType: type,
    dimension: ref(distribution ? measure : needs.dimension ? x : ''),
    measure: ref(label),
    series: split ? ref(series) : null,
    seriesCases: [],
  };
  const result: QueryChartResult = {
    rows: [],
    detail: [],
    fetched: grid.rows.length,
    truncated: false,
    queryTruncated: false,
    skipped: 0,
  };
  const error = (problem: string) => ({
    dataset,
    result: { ...result, problem },
  });
  if (!grid.rows.length) return error('工作表中没有数据，请选择带明细的文件。');
  if (split && (!series || m.x === m.series))
    return error('请给分类和系列选择两个不同的字段。');
  if (
    ['avg', 'max', 'min'].includes(m.aggregation) &&
    ([
      'percent-bar',
      'percent-area',
      'percent-horizontal',
      'sankey',
      'chord',
      'sunburst',
      'stacked-horizontal',
      'ring-stack',
      'pareto',
      'cumulative',
      'waterfall',
      'waffle',
      'pie',
      'donut',
      'rose',
      'semi-donut',
      'treemap',
      'pack',
    ].includes(type) ||
      (split && ['bar-stacked', 'area-stacked'].includes(type)))
  )
    return error(
      '平均值、最小值或最大值不能直接累加。请使用求和或行数，或换成并排柱状图。',
    );
  if (!count && !measure) return error('请选择数值字段。');
  if (!count) {
    const unitIndex = grid.headers.findIndex(
      (h) =>
        (/^(币别|币种|货币|结算币别|currency)$/i.test(h) &&
          /(额|价|款|费用|金额|amount|price|cost)/i.test(measure)) ||
        (/^(单位|计量单位|库存单位|基本单位|unit)$/i.test(h) &&
          /(数量|件数|库存|到货量|qty|quantity)/i.test(measure)),
    );
    if (unitIndex >= 0) {
      const unit = String(grid.rows[0][unitIndex] ?? '').trim();
      if (
        !unit ||
        grid.rows.some((r) => String(r[unitIndex] ?? '').trim() !== unit)
      )
        return error(
          '数值的单位或币种不唯一或为空，请先在工作表中筛选同一口径。',
        );
      result.unit = unit;
    }
  }
  const byGroup = new Map<string, Map<string, Bucket>>();
  const samples: AggregatedRow[] = [];
  let invalid = 0,
    cells = 0;
  for (const r of grid.rows) {
    const n = count ? 1 : cellNumber(r[m.y]);
    if (n == null) {
      invalid++;
      continue;
    }
    const dimension = distribution
      ? String(n)
      : needs.dimension
        ? String(r[m.x] ?? '').trim() || '（空白）'
        : '合计';
    const group = split ? String(r[m.series] ?? '').trim() || '（空白）' : '';
    if (box) samples.push({ dimension, series: { [group]: n }, value: n });
    let groups = byGroup.get(dimension);
    if (!groups) byGroup.set(dimension, (groups = new Map()));
    let bucket = groups.get(group);
    if (!bucket) {
      groups.set(group, (bucket = { size: 0, value: 0 }));
      cells++;
    }
    if (cells > 20000 && !distribution)
      return error('分组超过 20,000 项，请减少分类或先在透视表中汇总。');
    const value = distribution ? 1 : n;
    bucket.value =
      bucket.size === 0
        ? value
        : m.aggregation === 'min' && !distribution && !box
          ? Math.min(bucket.value, value)
          : m.aggregation === 'max' && !distribution && !box
            ? Math.max(bucket.value, value)
            : bucket.value + value;
    if (!Number.isFinite(bucket.value))
      return error('分组的数值超出可计算范围，请缩小范围或检查源文件。');
    bucket.size++;
  }
  if (invalid)
    return error(
      '「' +
        measure +
        '」有 ' +
        invalid +
        ' 个空白或非数字单元格，请改选数值列或修正源文件。',
    );
  if (box) result.samples = samples;
  for (const [dimension, groups] of byGroup) {
    const series = Object.fromEntries(
      [...groups].map(([s, b]) => [
        s,
        !distribution && !box && m.aggregation === 'avg'
          ? b.value / b.size
          : b.value,
      ]),
    );
    result.rows.push({
      dimension,
      series,
      value: Object.values(series).reduce((s, v) => s + v, 0),
    });
  }
  return { dataset, result };
}
export function recommendedMapping(type: ChartType, m: StudioMapping) {
  const categories = [
    'funnel',
    'pyramid',
    'waffle',
    'word-cloud',
    'pack',
    'treemap',
    'pie',
    'donut',
    'rose',
    'semi-donut',
    'radial',
  ];
  const graph = [
    'sankey',
    'chord',
    'sunburst',
    'bubble-matrix',
    'heatmap',
    'cell',
  ].includes(type);
  return {
    ...m,
    x: graph || categories.includes(type) ? 2 : 0,
    series: 1,
    y: ['waterfall', 'diverging'].includes(type) ? 5 : 3,
    aggregation: 'sum' as const,
    split: [
      'area-stacked',
      'bar-stacked',
      'radar-area',
      'line-points',
    ].includes(type),
  };
}
