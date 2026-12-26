import { chartStyleSchema } from '../analysis/chartStyles';
import { z } from 'zod';
import { move, type Range } from '../insights/dates';
import { type Scenario, systemFields } from './definition';
import { sceneById } from './registry';
import { sources } from './sources';
import { checkRange } from './plan';

export const periods = {
  today: '今天',
  week: '近 7 天',
  month: '本月',
  last30: '近 30 天',
  quarter: '近 90 天',
  next7: '未来 7 天',
  next30: '未来 30 天',
  year: '今年',
  custom: '自定义',
};
export const charts = {
  'bar-horizontal': '条形图',
  bar: '柱状图',
  line: '折线图',
  area: '面积图',
  point: '散点图',
};
export const measures = {
  metric: '业务指标',
  rows: '记录数',
  documents: '单据 / 档案数',
  attention: '关注行数',
};
export const dated = (s: Scenario) => s.sources.some((id) => sources[id].date);
export const fieldOf = (s: Scenario, k: string) =>
  systemFields[k] ?? sources[s.sources[0]].fields[k];
export function labelOf(s: Scenario, k: string) {
  if (k === 'calculated') return s.check?.calculated ?? s.metric.label;
  if (k === 'date')
    return s.sources.length === 1
      ? (sources[s.sources[0]].dateLabel ?? '业务日期')
      : '业务日期';
  if (k === 'bill' && s.sources.every((id) => sources[id].mode === 'master'))
    return '档案编码';
  if (k === 'bill' && s.sources.length === 1 && s.sources[0] === 'stock')
    return '库存内码';
  if (s.sources.length > 1 && !Object.hasOwn(systemFields, k)) {
    const labels = new Set(
      s.sources.map((id) => sources[id].fields[k]?.label).filter(Boolean),
    );
    if (labels.size > 1) return [...labels].join(' / ');
  }
  return fieldOf(s, k)?.label ?? k;
}
export const dimensions = (s: Scenario) => [
  ...new Set([
    s.group,
    ...(s.check ? ['status'] : []),
    ...(s.sources.length > 1 ? ['form'] : []),
    ...s.columns.filter((k) => fieldOf(s, k)?.kind !== 'number'),
    ...(dated(s) ? ['month', 'date'] : []),
    'bill',
  ]),
];
export const detailKeys = (s: Scenario) => [
  ...new Set([
    'bill',
    ...(s.sources.length > 1 ? ['form'] : []),
    ...(dated(s) ? ['date'] : []),
    ...(s.check ? ['status'] : []),
    ...(s.check?.calculated ? ['calculated'] : []),
    ...s.columns,
    ...(!s.header && s.sources.some((id) => sources[id].entry)
      ? ['entry']
      : []),
  ]),
];
const isoDay = z.string().regex(/^\d{4}-\d\d-\d\d$/);
export const scenarioSchema = z
  .object({
    id: z.string().max(96),
    period: z
      .enum([
        'today',
        'week',
        'month',
        'last30',
        'quarter',
        'next7',
        'next30',
        'year',
        'custom',
      ])
      .optional(),
    start: isoDay.optional(),
    end: isoDay.optional(),
    horizon: z.number().int().min(1).max(365).optional(),
    group: z.string().max(64).optional(),
    measure: z.enum(['metric', 'rows', 'documents', 'attention']).optional(),
    chart: z
      .enum(['bar', 'bar-horizontal', 'line', 'point', 'area'])
      .optional(),
    style: chartStyleSchema.strict().optional(),
    table: z.enum(['plain', 's2']).optional(),
    only: z.boolean().optional(),
  })
  .strict()
  .superRefine((o, ctx) => {
    const scene = sceneById(o.id);
    const issue = (message: string) =>
      ctx.addIssue({ code: 'custom', message });
    if (!scene) return issue('未知的业务场景');
    if (o.group && !dimensions(scene).includes(o.group))
      issue('场景不支持此分组字段');
    if (o.period === 'custom' || o.start || o.end) {
      if (!o.start || !o.end || o.period !== 'custom')
        return issue('请填写完整起止日期');
      try {
        checkRange({ from: o.start, to: o.end });
      } catch {
        issue('日期范围无效，单次最多 366 天');
      }
    }
  });
export type ScenarioSettings = z.infer<typeof scenarioSchema>;
export function sceneRange(o: ScenarioSettings, today: string): Range {
  const period = o.period ?? 'last30';
  if (period === 'next7' || period === 'next30')
    return checkRange({
      from: today,
      to: move(today, period === 'next7' ? 6 : 29),
    });
  const from =
    period === 'today'
      ? today
      : period === 'week'
        ? move(today, -6)
        : period === 'month'
          ? today.slice(0, 7) + '-01'
          : period === 'year'
            ? today.slice(0, 4) + '-01-01'
            : period === 'quarter'
              ? move(today, -89)
              : period === 'custom'
                ? (o.start ?? '')
                : move(today, -29);
  return checkRange({ from, to: period === 'custom' ? (o.end ?? '') : today });
}
export function scopeText(s: Scenario) {
  const modes = new Set(s.sources.map((id) => sources[id].mode));
  return [
    modes.has('bill') ? '已审核且未作废' : '',
    modes.has('register') ? '已审核' : '',
    modes.has('master') ? '当前档案，含禁用项' : '',
    modes.has('inventory') || modes.has('lock') ? '当前库存快照' : '',
    modes.has('voucher') ? '排除作废，含未过账' : '',
    modes.has('draft') ? '未通过审核且未作废' : '',
  ]
    .filter(Boolean)
    .join('、');
}
export function grainOf(s: Scenario) {
  if (
    s.sources.every((id) => sources[id].mode === 'master') &&
    (s.header || s.sources.every((id) => !sources[id].entry))
  )
    return '每档一行';
  if (s.sources.every((id) => ['inventory', 'lock'].includes(sources[id].mode)))
    return '每条记录一行';
  if (s.header || s.sources.every((id) => !sources[id].entry))
    return '每单一行';
  if (s.sources.some((id) => sources[id].detail)) return '每个子项一行';
  return '每条分录一行';
}
