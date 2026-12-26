import { z } from 'zod';
import { scenarioSchema } from '../scenarios/settings';
import { insightSchema } from '../insights/registry';
const field = z.string().min(1).max(220);
export const calculations = {
  sum: '合计',
  count: '行数',
  distinct: '去重计数',
  avg: '平均值',
  min: '最小值',
  max: '最大值',
  difference: '差额',
  share: '列内占比',
  rate: '比率',
  completion: '完成率',
};
const Source = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('excel') }),
  z.object({ kind: z.literal('scenario'), options: scenarioSchema }),
  z.object({ kind: z.literal('live'), options: insightSchema }),
]);
const measure = z.object({
  name: z.string().max(80),
  field,
  operation: z.enum([
    'sum',
    'count',
    'distinct',
    'avg',
    'min',
    'max',
    'difference',
    'share',
    'rate',
    'completion',
  ]),
  other: field.optional(),
  target: z.number().finite().optional(),
  warning: z.enum(['below', 'above']).optional(),
  threshold: z.number().finite().optional(),
});
export const pivotSchema = z.object({
  left: Source,
  right: Source.optional(),
  keys: z.array(z.object({ left: field, right: field })).max(6),
  rows: z.array(field).max(4),
  columns: z.array(field).max(3),
  values: z.array(measure).min(1).max(6),
  filter: z
    .object({ field, value: z.string().max(200), exact: z.boolean() })
    .optional(),
  date: field.optional(),
  grain: z.enum(['day', 'month', 'quarter', 'year']).optional(),
  chart: z.enum(['bars', 'line', 'heat', 'table']),
  showTotals: z.boolean(),
});
export type Pivot = z.infer<typeof pivotSchema>;
export type Value = z.infer<typeof measure>;
export type SourceSpec = z.infer<typeof Source>;
export const blankPivot = (): Pivot => ({
  left: { kind: 'excel' },
  rows: [],
  columns: [],
  keys: [],
  values: [{ name: '', field: '*', operation: 'count' }],
  chart: 'bars',
  showTotals: true,
});
