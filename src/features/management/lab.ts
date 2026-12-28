import { group } from '../insights/lines';
import { sceneById, scenarios } from '../scenarios/registry';
import {
  dated,
  dimensions,
  labelOf,
  scenarioSchema,
  fieldOf,
} from '../scenarios/settings';
import { matchesValues } from '../scenarios/flowContext';
import { groupOf, aggregate, type Summary } from '../scenarios/aggregate';
import { gridOf, rangeText, notesFor } from '../scenarios/output';
import type { Run } from '../scenarios/run';
import type { ScenarioRow } from '../scenarios/rows';
import type { Scenario } from '../scenarios/definition';
import { defaultChartStyle } from '../analysis/chartStyles';
import { CHART_TYPES } from '../analysis/chartSpec';
import { studioData } from '../analysis/studioData';
import { chartShape, fieldNeeds } from '../analysis/presentation';
import type { ChartType } from '../analysis/types';
import type { Sheet } from '../office/files';
import { labConfig, type LabConfig } from './labRecord';
import type { LabTransfer } from './labTransfer';
export const typeOf = (v: string) =>
  CHART_TYPES.find((t) => t.value === v)?.value ?? 'bar';
export const compatibleFields = [
  'supplier',
  'customer',
  'item',
  'owner',
  'warehouse',
  'month',
  'date',
  'shop',
  'buyer',
  'currency',
  'unit',
  'team',
];
export function pairing(a: Scenario, b: Scenario, field: string) {
  if (
    !dimensions(a).includes(field) ||
    !dimensions(b).includes(field) ||
    dated(a) !== dated(b)
  )
    return false;
  if (a.id === b.id) return true;
  if (!compatibleFields.includes(field)) return false;
  return fieldOf(a, field)?.kind === fieldOf(b, field)?.kind;
}
export function defaultLab(scene: Scenario, transfer?: LabTransfer): LabConfig {
  const view = transfer?.view,
    opts = transfer?.options,
    from = transfer?.run.options;
  const group = opts?.group ?? scene.group;
  const drill =
    dimensions(scene).find(
      (v) =>
        v !== group &&
        [
          'supplier',
          'item',
          'customer',
          'month',
          'status',
          'warehouse',
          'bill',
        ].includes(v),
    ) ?? '';
  return {
    id: scene.id,
    group,
    measure: opts?.measure ?? 'metric',
    series: '',
    partition: opts?.partition ?? '',
    limit: 24,
    chart:
      view?.chart ??
      (['month', 'date'].includes(group) ? 'line-points' : 'bar-horizontal'),
    style: view?.style ?? defaultChartStyle,
    period: from?.period ?? 'last30',
    start: from?.start,
    end: from?.end,
    horizon: from?.horizon,
    source: opts?.source ?? '',
    only: !!opts?.only,
    exact: transfer?.run.exact ?? '',
    query: opts?.search ?? '',
    filters: opts?.filters ?? {},
    category: opts?.category ?? '',
    mode: '单图',
    other: scene.id,
    otherMeasure: 'rows',
    otherUnit: '',
    otherChart: 'bar',
    drill,
  };
}
export function settings(c: LabConfig, id = c.id) {
  return scenarioSchema.parse({
    id,
    period: c.period,
    start: c.start,
    end: c.end,
    horizon: c.horizon,
  });
}
export function validateLab(o: unknown) {
  const c = labConfig.parse(o),
    s = sceneById(c.id);
  if (!s || !dimensions(s).includes(c.group))
    throw new Error('未找到对应场景或分组');
  settings(c);
  if (c.source && !s.sources.some((v) => v === c.source))
    throw new Error('该场景没有相应来源');
  if (Object.keys(c.filters).some((k) => !s.columns.includes(k)))
    throw new Error('筛选字段与来源不符');
  if (c.series && (!dimensions(s).includes(c.series) || c.series === c.group))
    throw new Error('请更换第二维度');
  if (typeOf(c.chart) !== c.chart || typeOf(c.otherChart) !== c.otherChart)
    throw new Error('图表类型已失效');
  const b = sceneById(c.other);
  if (c.mode !== '单图' && (!b || !pairing(s, b, c.group)))
    throw new Error('请使用两个场景共有的可比字段');
  return c;
}
export function usable(id: string) {
  return sceneById(id) ?? sceneById('biz-purchase-tax') ?? scenarios[0];
}
export function sliceScene(
  c: LabConfig,
  run: Run,
  second = false,
  primary?: Summary,
) {
  const id = second ? c.other : c.id;
  const s = usable(id);
  if (run.options.id !== id) throw new Error('场景已变更，请重新读取');
  const same = c.id === id;
  const filters = Object.fromEntries(
    Object.entries(c.filters).filter(([k]) => s.columns.includes(k)),
  );
  const rows = Object.values(filters).some(Boolean)
    ? run.rows.filter((r) => matchesValues(r, filters))
    : run.rows;
  const measure = second ? c.otherMeasure : c.measure;
  const firstUnit = !same ? '' : c.partition;
  const options = {
    group: c.group,
    measure,
    only: same && c.only,
    source: same ? c.source : '',
    search: same ? c.query : '',
    partition: second ? c.otherUnit || undefined : firstUnit || undefined,
  };
  // The secondary count must describe the same physical rows as the scoped amount.
  const follow =
    second &&
    same &&
    c.measure === 'metric' &&
    !!s.metric.unit &&
    measure !== 'metric';
  const base = follow
    ? (primary ??
      aggregate(s, rows, {
        ...options,
        measure: 'metric',
        partition: c.partition || undefined,
      }))
    : undefined;
  const preliminary = aggregate(s, base?.visible ?? rows, options);
  const subset = c.category
    ? preliminary.visible.filter((r) =>
        inGroup(r, c.group, c.category, second && !same),
      )
    : preliminary.visible;
  const narrowed = c.category
    ? aggregate(s, subset, {
        group: c.group,
        measure,
        partition: preliminary.unit,
      })
    : preliminary;
  const scopeUnit = narrowed.unit || base?.unit;
  const label =
    narrowed.metric.label +
    (narrowed.metric.kind === 'rate' ? ' %' : '') +
    (scopeUnit ? ' · ' + scopeUnit : '');
  return {
    scene: s,
    run,
    measure,
    label,
    partitions: preliminary.partitions,
    categories: preliminary.groups,
    summary: narrowed,
    rows: narrowed.visible,
    filters,
  };
}
export type LabSlice = ReturnType<typeof sliceScene>;
export function recommend(summary: Summary, dim: string): ChartType[] {
  const { groups, metric } = summary;
  if (!groups.length) return ['bar'];
  if (groups.length === 1) return ['kpi', 'bar', 'lollipop'];
  const comparable = ['rate', 'documents'].includes(metric.kind);
  if (['date', 'month', 'due', 'until', 'created', 'posted'].includes(dim))
    return comparable
      ? ['line-points', 'line', 'bar']
      : ['line-points', 'area', 'moving-average', 'bar'];
  if (comparable) return ['bar-horizontal', 'point', 'lollipop'];
  if (groups.some((r) => (r.value ?? 0) < 0))
    return ['bar-horizontal', 'waterfall', 'point'];
  if (groups.length <= 6) return ['bar', 'donut', 'rose', 'treemap'];
  return ['bar-horizontal', 'pareto', 'treemap', 'lollipop'];
}
export function inGroup(
  r: ScenarioRow,
  dimension: string,
  value: string,
  external = false,
) {
  return (
    !value ||
    (!(external && value === '（未填）') && groupOf(r, dimension) === value)
  );
}
export function compareSlices(a: LabSlice, b: LabSlice, dim: string) {
  if (
    a.run.demo !== b.run.demo ||
    a.run.org !== b.run.org ||
    a.run.generation !== b.run.generation ||
    a.run.single ||
    b.run.single
  )
    throw new Error('两组数据的来源、组织或登录身份不同');
  if (
    !pairing(a.scene, b.scene, dim) ||
    rangeText(a.scene, a.run) !== rangeText(b.scene, b.run) ||
    a.run.day !== b.run.day
  )
    throw new Error('两组数据的维度或日期范围不匹配，请一起重查');
  const m = new Map(b.summary.groups.map((g) => [g.name, g]));
  const pairs = a.summary.groups.map((g) => {
    const other =
      g.name === '（未填）' && a.scene.id !== b.scene.id
        ? undefined
        : m.get(g.name);
    if (other) m.delete(g.name);
    return {
      name: g.name,
      left: g.value,
      right: other?.value ?? null,
      match: !!other,
    };
  });
  return {
    pairs,
    unmatchedLeft: pairs.filter((g) => !g.match).length,
    unmatchedRight: m.size,
    onlyRight: Array.from(m.values()),
  };
}
export function plotGrid(
  s: LabSlice,
  dim: string,
  chart: ChartType,
  limit: number,
  series = '',
  selected?: ScenarioRow[],
) {
  const needs = fieldNeeds('chart', chart);
  const rows = selected ?? s.rows;
  const summary = selected
    ? aggregate(s.scene, rows, { group: dim, measure: s.measure })
    : s.summary;
  const groups = summary.groups.slice(0, limit);
  const missing = summary.groups.filter((g) => g.value == null).length;
  const shape = chartShape(chart);
  const addable = ['rows', 'sum'].includes(summary.metric.kind);
  const split = needs.series && series && series !== dim ? series : '';
  const legend = labelOf(s.scene, dim);
  const headers = [
    legend,
    s.label,
    split ? labelOf(s.scene, split) : '第二维度',
  ];
  const values: (string | number)[][] = [];
  if (!needs.dimension) {
    if (summary.stats.value != null)
      values.push(['合计', summary.stats.value, '']);
  } else if (split) {
    const by = group(rows, (r) => groupOf(r, dim));
    for (const g of groups) {
      const sub = aggregate(s.scene, by.get(g.name) ?? [], {
        group: split,
        measure: s.measure,
      });
      for (const b of sub.groups)
        if (b.value != null) values.push([g.name, b.value, b.name]);
    }
  } else
    for (const g of groups)
      if (g.value != null) values.push([g.name, g.value, '']);
  const result = studioData(
    { title: s.scene.name, headers, rows: values },
    chart,
    { x: 0, y: 1, series: 2, split: !!split, aggregation: 'sum' },
  );
  const problem =
    needs.seriesRequired && !split
      ? '此图需要第二维度，请选择不同于主分组的字段。'
      : !addable &&
          (shape === 'share' ||
            shape === 'sequence' ||
            (!!split &&
              [
                'bar-stacked',
                'area-stacked',
                'sankey',
                'chord',
                'sunburst',
                'percent-bar',
                'percent-area',
                'percent-horizontal',
                'ring-stack',
                'stacked-horizontal',
              ].includes(chart)))
        ? '比率和去重单据数不支持这种累加方式，请改用并排柱、折线或散点图。'
        : values.length > 1600
          ? '图中数据点超过 1,600 个，请缩小分组数或细分范围。'
          : !values.length
            ? '筛选结果没有可绘制数值，请检查分组、币别、单位及缺失项。'
            : result.result.problem;
  result.dataset.measure.field =
    shape === 'distribution' ? '分组频数' : s.label;
  result.result.problem = problem;
  result.result.unit = summary.metric.kind === 'rate' ? '%' : summary.unit;
  return {
    ...result,
    groups,
    missing,
    total: summary.groups.length,
    split,
    values,
    headers,
    shape,
  };
}
export function eligibleScenes(s: Scenario, d: string) {
  return scenarios.filter((b) => pairing(s, b, d));
}
export function labSheets(
  c: LabConfig,
  a: LabSlice,
  b?: LabSlice,
  pick = '',
  series = '',
): Sheet[] {
  const base: Sheet = {
    name: '查询口径',
    rows: [
      ['设置', '内容'],
      ['标题', a.scene.name],
      ['来源', a.run.demo ? '虚构示例' : '当前组织 ' + a.run.org],
      ['范围', rangeText(a.scene, a.run)],
      ['度量', a.label],
      ['分组', labelOf(a.scene, c.group)],
      ['选中类别', c.category],
      ['精确单号', c.exact],
      ['行内搜索', c.query],
      ['限定来源', c.source],
      ['只含关注', c.only],
      ['筛选条件', JSON.stringify(c.filters)],
      ['依据', notesFor(a.scene)],
      ['明细下钻', pick],
      ['系列', series],
      ['对照场景', b?.scene.name],
      ['对照指标', b?.label],
      ['对照筛选', b ? JSON.stringify(b.filters) : ''],
      [
        '对照说明',
        b
          ? a.scene.id === b.scene.id
            ? '同场景计数沿用主指标的计量口径。两项业务指标可单独选择各自口径。'
            : '按相同维度的完整显示文本分别汇总，不拼接原始分录。第二场景只沿用共同字段筛选和分组选择。'
          : '',
      ],
    ],
  };
  const details = [a, ...(b ? [b] : [])].map((s, i) => {
    const rows = s.rows.filter(
      (r) =>
        inGroup(r, c.group, pick, i === 1 && a.scene.id !== s.scene.id) &&
        (!series || i === 1 || groupOf(r, c.series) === series),
    );
    const g = gridOf(s.scene, rows);
    return {
      name: (i ? '对照' : '主图') + '明细',
      rows: [g.headers, ...g.rows],
    };
  });
  const chart: Sheet = {
    name: '全量分组',
    rows: [
      [labelOf(a.scene, c.group), a.label, '明细行', '无效行'],
      ...a.summary.groups.map((r) => [r.name, r.value, r.rows, r.skipped]),
    ],
  };
  const sheets = [base, chart, ...details];
  if (c.series) {
    const grid = plotGrid(a, c.group, typeOf(c.chart), c.limit, c.series);
    if (grid.split)
      sheets.push({ name: '图示系列', rows: [grid.headers, ...grid.values] });
  }
  if (b) {
    const join = compareSlices(a, b, c.group);
    sheets.push({
      name: '对照',
      rows: [
        ['维度', a.label, b.label, '匹配结果'],
        ...join.pairs.map((p) => [
          p.name,
          p.left,
          p.right,
          p.match ? '同名维度' : '仅主图',
        ]),
        ...join.onlyRight.map((r) => [r.name, null, r.value, '仅对照']),
      ],
    });
  }
  return sheets;
}
