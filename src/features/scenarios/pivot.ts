import { type Pivot, blankPivot } from '../office/pivotSchema';
import type { Grid } from '../office/workbooks';
import type { Run } from './run';
import { sceneById } from './registry';
import {
  detailKeys,
  fieldOf,
  labelOf,
  scenarioSchema,
  type ScenarioSettings,
} from './settings';
import { gridOf, rangeText } from './output';
import { sources } from './sources';

export function scenePivot(options: ScenarioSettings): Pivot {
  const input = scenarioSchema.parse(options);
  const s = sceneById(input.id)!;
  const { id, period, start, end, horizon, only } = input;
  const field = labelOf(s, options.group ?? s.group);
  const measures = s.metric;
  const by = measures.unit
    ? ['book', measures.unit]
        .filter((k) => s.columns.includes(k))
        .map((k) => labelOf(s, k))
    : [];
  const rows = [...new Set([field, ...by])];
  const v =
    measures.kind === 'sum' && measures.field
      ? {
          field: labelOf(s, measures.field),
          operation: 'sum' as const,
          name: measures.label,
        }
      : { field: '*', operation: 'count' as const, name: '记录数' };
  return {
    ...blankPivot(),
    left: {
      kind: 'scenario',
      options: { id, period, start, end, horizon, only },
    },
    rows,
    values: [v],
    showTotals: !measures.unit,
  };
}
export function sceneGrid(run: Run) {
  const scene = sceneById(run.options.id)!;
  const selected = run.options.only
    ? run.rows.filter((r) => r.attention)
    : run.rows;
  if (!selected.length)
    throw new Error(scene.name + ' 没有符合条件的明细，请检查日期和关注筛选');
  const { headers, rows } = gridOf(scene, selected);
  if (selected.some((r) => r.values.month) && !headers.includes('业务月')) {
    headers.push('业务月');
    rows.forEach((row, i) => row.push(selected[i].values.month));
  }
  if (new Set(headers).size !== headers.length)
    throw new Error('字段重名，已停止读取');
  const guards: Record<string, string[]> = {};
  const protectedFields: string[] = [];
  const keys = detailKeys(scene);
  for (const k of keys) {
    if (fieldOf(scene, k)?.kind !== 'number') continue;
    const name = labelOf(scene, k);
    const price = /价格|价$|成本价|单价|最低限价|报价/.test(name);
    if (
      price ||
      /用量分[子母]|距截止|间隔|天数|周期/.test(name) ||
      scene.id === 'biz-breakdown'
    )
      protectedFields.push(name);
    const money =
      k === scene.metric.field
        ? scene.metric.unit === 'currency'
        : /额|税|成本|折扣|收款|付款|货补|运费|合计|单价|价差|售价|保证金/.test(
            name,
          );
    const quantity =
      (k === scene.metric.field &&
        (scene.metric.unit === 'unit' || scene.metric.unit === 'priceUnit')) ||
      /数量|实发|实收量|基本库存|余额|待发|在途|已领|库存量|余量|合格数/.test(
        name,
      );
    guards[name] = [
      'book',
      ...(money || price || !quantity ? ['currency'] : []),
      ...(price || quantity || !money ? ['unit', 'priceUnit'] : []),
    ]
      .filter(
        (x) =>
          keys.includes(x) &&
          !(x === 'book' && !scene.sources.includes('voucher')),
      )
      .map((x) => labelOf(scene, x));
  }
  const grid: Grid = {
    title: (run.demo ? '虚构示例 · ' : '') + scene.name,
    headers,
    rows: rows.map((row) => row.map((x) => x ?? '')),
    guards,
    protectedFields,
    demo: run.demo,
  };
  return {
    grid,
    notes: [
      run.demo ? '虚构示例' : '当前组织 ' + run.org,
      rangeText(scene, run),
      scene.sources.map((id) => sources[id].label).join('、'),
      run.options.only ? '仅看关注' : '全部明细',
      '单价等参数请用最小、最大或平均值',
    ].join(' · '),
  };
}
