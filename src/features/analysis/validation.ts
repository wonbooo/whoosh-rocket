import { chartStyleSchema } from './chartStyles';
import { pivotSchema } from '../office/pivotSchema';
import { scenarioSchema } from '../scenarios/settings';
import { insightSchema } from '../insights/registry';
import { z } from 'zod';
import { CHART_TYPES } from './chartSpec';
import { RELATIVE_DATES, validateDataset } from './model';
import type { ChartType, Dataset, Filter, Widget } from './types';

const name = z.string().trim().min(1).max(256);
const id = z.string().min(1).max(256);
const identifier = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;
const key = z.string().trim().max(256).regex(identifier, '字段标识不正确');
const field = z.object({
  field: z.union([key, z.literal('')]),
  display: z.enum(['name', 'number', 'value']),
  sum: z.boolean().optional(),
  groupByMonth: z.boolean().optional(),
});
const filterBase = z.object({
  field: key,
  operator: z.enum(['eq', 'neq', 'contains', 'notContains', 'gt', 'lt']),
  value: z.string().max(4096),
  valueMode: z.enum(['literal', 'field', 'relativeDate', 'lookup']).optional(),
  valueLabel: z.string().max(4096).optional(),
});
function clause(item: Filter, ctx: z.RefinementCtx) {
  const value = item.value.trim();
  if (
    !value ||
    (item.valueMode === 'field' && !identifier.test(value)) ||
    (item.valueMode === 'relativeDate' &&
      value !== 'last365Days' &&
      !RELATIVE_DATES.some((date) => date === value))
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: '条件值无效或未填写',
    });
  }
}
const filters = z.array(filterBase.superRefine(clause)).max(128);
const chartType = z.custom<ChartType>(
  (v) => typeof v === 'string' && CHART_TYPES.some((c) => c.value === v),
  '不支持的图表类型',
);
const dataset = z.object({
  id,
  name,
  formId: z.union([key, z.literal('')]),
  dimension: field,
  series: field.nullish().transform((v) => v ?? null),
  seriesCases: z
    .array(filterBase.extend({ label: name }).superRefine(clause))
    .max(128)
    .default([]),
  measure: field,
  aggregation: z.enum(['sum', 'count', 'billCount']),
  followUp: z.enum(['backlog', 'recent']).optional(),
  columns: z.array(field).max(256).default([]),
  filters: filters.default([]),
  limit: z.number().int().min(0).max(100000),
  chartType: chartType.default('bar'),
  chartStyle: chartStyleSchema.optional(),
  tableView: z.enum(['plain', 's2']).optional(),
  origin: z
    .object({ templateId: id, version: z.number().int().positive().optional() })
    .optional(),
  dashboardId: id.optional(),
});
const layout = z
  .object({
    x: z.number().int().min(0).max(11),
    y: z.number().int().min(0).max(50000),
    w: z.number().int().min(1).max(12),
    h: z.number().int().min(1).max(512),
  })
  .refine((v) => v.x + v.w <= 12, '图表超出看板宽度');
const widget = z.object({
  id,
  title: z.string().max(256),
  datasetId: id,
  chartType,
  sources: z.array(id).max(64).default([]),
  layout,
});
const dashboard = z.object({
  insight: insightSchema.optional(),
  scenario: scenarioSchema.optional(),
  pivot: pivotSchema.optional(),
  review: z.literal('supplier').optional(),
  id,
  name,
  filters: filters.default([]),
  widgets: z.array(widget).max(500),
});
const template = dashboard.extend({ datasets: z.array(dataset).max(1000) });
const state = z.object({
  datasets: z.array(dataset).max(10000),
  dashboards: z.array(dashboard).max(1000),
  savedTemplates: z.array(template).max(1000).default([]),
  hiddenTemplateIds: z.array(id).max(2000).default([]),
});

function parsed<T>(r: z.SafeParseReturnType<unknown, T>) {
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new Error((issue.path.join('.') || '看板') + ' · ' + issue.message);
  }
  return r.data;
}
function unique(items: { id: string }[], path: string) {
  const ids = new Set<string>();
  items.forEach((item, i) => {
    if (ids.has(item.id)) throw new Error(path + '.' + i + '.id 重复');
    ids.add(item.id);
  });
  return ids;
}
function references(widgets: Widget[], ids: Set<string>, path: string) {
  unique(widgets, path);
  widgets.forEach((w, i) => {
    const used = new Set<string>();
    for (const id of [w.datasetId, ...w.sources]) {
      if (!ids.has(id) || used.has(id))
        throw new Error(path + '.' + i + ' 引用了不存在或重复的数据集 ' + id);
      used.add(id);
    }
  });
}
export function verifyWorkspace(raw: unknown) {
  const data = parsed(state.safeParse(raw));
  const ids = unique(data.datasets, 'datasets');
  unique(data.dashboards, 'dashboards');
  unique(data.savedTemplates, 'savedTemplates');
  data.dashboards.forEach((d, i) =>
    references(d.widgets, ids, 'dashboards.' + i + '.widgets'),
  );
  data.savedTemplates.forEach((t, i) =>
    references(
      t.widgets,
      unique(t.datasets, 'savedTemplates.' + i + '.datasets'),
      'savedTemplates.' + i + '.widgets',
    ),
  );
  return data;
}
export function verifyTemplate(raw: unknown) {
  const data = parsed(template.safeParse(raw));
  references(data.widgets, unique(data.datasets, 'datasets'), 'widgets');
  return data;
}
export function verifyFilters(items: Filter[]) {
  return parsed(filters.safeParse(items));
}
export class DatasetConfigurationError extends Error {
  readonly datasetId: string;
  constructor(dataset: Dataset, reason: string) {
    super(
      '「' +
        dataset.name +
        '」还没有配置完成。' +
        (!dataset.formId.trim() ? '请先选择表单，再按提示选择字段。' : reason),
    );
    this.datasetId = dataset.id;
  }
}

export function validateDependencies(
  items: Dataset[],
  widgets: Widget[],
  active: Filter[],
) {
  const ids = unique(items, 'datasets');
  references(widgets, ids, 'widgets');
  verifyFilters(active);
  const used = new Set(widgets.flatMap((w) => [w.datasetId, ...w.sources]));
  items.forEach((d) => {
    if (!used.has(d.id)) return;
    const result = validateDataset({
      ...d,
      filters: [...d.filters, ...active],
    });
    if (!result.valid) throw new DatasetConfigurationError(d, result.message);
  });
}
