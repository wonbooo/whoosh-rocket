import { z } from 'zod';
import { chartStyleSchema } from '../analysis/chartStyles';
const k = z.string().max(96);
const clause = z.string().max(1024);
const metric = z.enum(['metric', 'documents', 'rows', 'attention']);
export const modes = ['单图', '双图联动', '双轴对比'] as const;
export const labConfig = z
  .object({
    id: k,
    group: k,
    measure: metric,
    partition: clause,
    series: k,
    chart: k,
    style: chartStyleSchema.strict(),
    limit: z.number().int().min(1).max(200),
    period: z.enum([
      'today',
      'week',
      'month',
      'last30',
      'quarter',
      'next7',
      'next30',
      'year',
      'custom',
    ]),
    start: z.string().max(10).optional(),
    end: z.string().max(10).optional(),
    horizon: z.number().int().min(1).max(365).optional(),
    query: clause,
    source: k,
    category: clause,
    exact: clause,
    only: z.boolean(),
    filters: z
      .object({
        supplier: clause.optional(),
        item: clause.optional(),
        customer: clause.optional(),
        warehouse: clause.optional(),
      })
      .strict(),
    mode: z.enum(modes),
    other: k,
    otherMeasure: metric,
    otherUnit: clause,
    otherChart: k,
    drill: k,
  })
  .strict();
export const labRecord = z
  .object({ name: z.string().min(1).max(80), config: labConfig })
  .strict();
export type LabConfig = z.infer<typeof labConfig>;
export type LabRecord = z.infer<typeof labRecord>;
