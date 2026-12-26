import { numericDistribution } from './moreCharts';
import type { QueryChartResult } from './query';
import { createContext } from 'react';
import { kingdeeApi } from '@/apis/kingdee/api';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { businessDay } from '@/lib/businessDate';
import { addMonths, move } from '../insights/dates';
import type { Sheet } from '../office/files';
import {
  aggregate,
  cellText,
  compileFilters,
  fieldKeys,
  queryKey,
  resolveRelativeDate,
  type AggregateResult,
} from './model';
import type { Dataset, Filter, RelativeDate } from './types';
import { supplierDimension, sourceFor } from './sourceRules';
import { columnHeaders } from './chartPresentation';
export interface Drill {
  dimension: string;
  series?: string;
}
export interface Linked {
  form: string;
  title: string;
  filters: Filter[];
  supplier: boolean;
}
export const LinkCharts = createContext<{
  link?: Linked;
  set?: (value?: Linked) => void;
}>({});
export function filtersFor(link: Linked | undefined, d: Dataset) {
  if (!link) return [];
  if (link.form.toUpperCase() === d.formId.toUpperCase()) return link.filters;
  const target = sourceFor(d.formId);
  if (!target || !link.supplier) return [];
  return link.filters.map((f) =>
    f.field === 'FSupplierId.FNumber' ? f : { ...f, field: target.purchase },
  );
}
export function crossFilter(
  d: Dataset,
  dimension: string,
  keys: string[],
  row: string[],
): Linked | undefined {
  const source = sourceFor(d.formId);
  if (
    !dimension ||
    dimension === '（空）' ||
    !d.dimension.field ||
    numericDistribution(d.chartType) ||
    d.columns.length
  )
    return;
  const eq = (field: string, value: string): Filter => ({
    field,
    value,
    operator: 'eq',
  });
  if (supplierDimension(d) && source) {
    const code = row[keys.indexOf('FSupplierId.FNumber')],
      org = row[keys.indexOf(source.purchase)];
    if (!code || !org) return;
    return {
      form: d.formId,
      title: dimension,
      supplier: true,
      filters: [eq('FSupplierId.FNumber', code), eq(source.purchase, org)],
    };
  }
  const field = queryKey(d.dimension);
  const filters: Filter[] = [];
  if (d.dimension.groupByMonth) {
    if (!/^\d{4}-\d\d$/.test(dimension)) return;
    const day = dimension + '-01';
    filters.push(
      { field, operator: 'gt', value: move(day, -1) },
      { field, operator: 'lt', value: addMonths(day, 1) },
    );
  } else filters.push(eq(field, dimension));
  return {
    form: d.formId,
    title: field + ' · ' + dimension,
    filters,
    supplier: false,
  };
}
export function chartSheet(
  name: string,
  result: AggregateResult & { comparisonOnly?: boolean },
): Sheet {
  const series = Array.from(
    new Set(result.rows.flatMap((v) => Object.keys(v.series).filter(Boolean))),
  );
  const split = result.comparisonOnly;
  const headers = [
    '分组',
    ...(!split
      ? ['数值' + (result.unit ? '（' + result.unit + '）' : '')]
      : []),
    ...series,
  ];
  return {
    name,
    rows: [
      headers,
      ...result.rows.map((r) => [
        r.dimension,
        ...(!split ? [r.value] : []),
        ...series.map((s) => r.series[s]),
      ]),
    ],
  };
}
export function sliceDetail(
  d: Dataset,
  keys: string[],
  rows: unknown[],
  select: Drill,
  today: Date,
) {
  const indices = fieldKeys(d)
    .split(',')
    .map((k) => keys.indexOf(k));
  const include = keys.map((_, i) => i);
  const data: string[][] = [];
  const linked: { value?: Linked } = {};
  const original = new Map<unknown[], unknown[]>();
  const input = rows.map((r) => {
    if (!Array.isArray(r) || r.length !== keys.length)
      throw new Error('明细返回字段与预期不符');
    const cells = indices.map((i) => r[i]);
    original.set(cells, r);
    return cells;
  });
  const values = aggregate(input, d, today, (cells, dimension, series) => {
    if (
      (select.dimension && select.dimension !== dimension) ||
      (select.series && select.series !== series)
    )
      return;
    const actual = original.get(cells)!;
    const row = include.map((i) => cellText(actual[i]));
    if (!data.length && select.dimension)
      linked.value = crossFilter(d, dimension, keys, row);
    data.push(row);
  });
  if (values.problem) throw new Error(values.problem);
  const refs = keys.map((k) => ({
    field: k.split('.')[0],
    display: 'value' as const,
  }));
  const headers = columnHeaders(null, { ...d, columns: refs }).map((h, i) =>
    h.label === h.field
      ? keys[i]
      : h.label +
        (keys[i].includes('.')
          ? keys[i].endsWith('.FNumber')
            ? '编码'
            : '名称'
          : ''),
  );
  return {
    headers,
    keys,
    data,
    values,
    linked: linked.value,
    name: d.name,
    form: d.formId,
  };
}
export async function drillDown(
  d: Dataset,
  select: Drill,
  signal: AbortSignal,
) {
  const check = queryGuard(signal),
    today = new Date(businessDay() + 'T12:00:00');
  const keys = fieldKeys(d).split(',');
  if (sourceFor(d.formId))
    for (const k of ['FID', 'FBillNo', 'FDate'])
      if (!keys.some((v) => v.toLowerCase() === k.toLowerCase())) keys.push(k);
  const rows = await completeQuery(
    (p) => kingdeeApi.queryBill(p),
    d.formId,
    compileFilters(d.filters, today),
    keys.join(','),
    signal,
  );
  check();
  return sliceDetail(d, keys, rows, select, today);
}
export function priorDataset(d: Dataset, year: boolean, today: Date): Dataset {
  let dates = 0;
  const filters = d.filters.flatMap((f): Filter[] => {
    if (f.valueMode === 'relativeDate') {
      const range = resolveRelativeDate(f.value as RelativeDate, today);
      const months = year
        ? -12
        : f.value === 'thisYear'
          ? -12
          : f.value === 'last6Months'
            ? -6
            : -1;
      const shift = (v: string) =>
        !year && f.value === 'today' ? move(v, -1) : addMonths(v, months);
      const start = shift(range.start),
        end =
          move(range.end, 1).endsWith('-01') && f.value !== 'today'
            ? move(shift(move(range.end, 1)), -1)
            : shift(range.end);
      if (f.operator === 'neq') throw new Error('排除期间不支持自动比较');
      dates++;
      if (f.operator === 'eq')
        return [
          { field: f.field, value: move(start, -1), operator: 'gt' },
          { field: f.field, value: move(end, 1), operator: 'lt' },
        ];
      return [
        {
          field: f.field,
          value: f.operator === 'lt' ? start : end,
          operator: f.operator,
        },
      ];
    }
    if (
      (!f.valueMode || f.valueMode === 'literal') &&
      /^\d{4}-\d\d-\d\d$/.test(f.value)
    ) {
      dates++;
      const months = year ? -12 : -1;
      const value =
        f.operator === 'gt'
          ? move(addMonths(move(f.value, 1), months), -1)
          : addMonths(f.value, months);
      return [{ ...f, value }];
    }
    return [f];
  });
  if (!dates) throw new Error('请先给图表应用日期筛选，再查看上期或同期');
  return { ...d, filters };
}

export function pageSheet(
  dataset: Dataset,
  headers: { label: string }[] | undefined,
  r: QueryChartResult,
): Sheet {
  return {
    name: '本页',
    rows: [
      headers?.map((h) => h.label) ?? dataset.columns.map(queryKey),
      ...r.detail.map((row) => row.cells),
    ],
  };
}
