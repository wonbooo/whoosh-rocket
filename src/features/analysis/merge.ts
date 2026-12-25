import {
  aggregate,
  compileFilters,
  fieldKeys,
} from '@/features/analysis/model';
import type { AggregateResult } from '@/features/analysis/model';
import { aggregationProblem, sourceFor } from './sourceRules';
import type { Dataset } from '@/features/analysis/types';

export interface QueryChartResult extends AggregateResult {
  /** 跨单据或分来源的计数只能分别展示，禁用合计或堆叠。 */
  comparisonOnly?: boolean;
  fetched: number;
  queryTruncated: boolean;
}

export const DETAIL_PAGE_SIZES = [20, 50, 100, 200, 500] as const;

export type DetailPageSize = (typeof DETAIL_PAGE_SIZES)[number];

export const DETAIL_PAGE_SIZE: DetailPageSize = 20;

export function detailPageSize(value: number | undefined): DetailPageSize {
  return (DETAIL_PAGE_SIZES as readonly number[]).includes(value ?? -1)
    ? (value as DetailPageSize)
    : DETAIL_PAGE_SIZE;
}

export interface QuerySource {
  signal?: AbortSignal;
  formId: string;
  fieldKeys: string;
  filterString: string;
  topCount: number;
  startRow?: number;
  limit?: number;
  orderString?: string;
}

export interface QueryPage {
  rows: unknown[];
  truncated: boolean;
}

export type QueryFn = (params: QuerySource) => Promise<QueryPage>;

export interface MergeSource {
  dataset: Dataset;
  legend: string;
}

import {
  collectPages,
  queryGuard,
  stableOrder,
  uniqueEntry,
} from '@/apis/kingdee/pagination';

function detailOrder(fieldKeys: string): string {
  return fieldKeys
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length > 0)
    .map((key) => `${key} ASC`)
    .join(',');
}

export async function queryChart(
  dataset: Dataset,
  query: QueryFn,
  today: Date = new Date(),
  page = 0,
  pageSize?: number,
): Promise<QueryChartResult> {
  const problem = aggregationProblem(dataset);
  if (problem) throw new Error(problem);
  const keys = fieldKeys(dataset);
  const pageIndex = Number.isInteger(page) && page > 0 ? page : 0;
  const size = detailPageSize(pageSize);
  const base = {
    formId: dataset.formId.trim(),
    fieldKeys: keys,
    filterString: compileFilters(dataset.filters, today),
    topCount: 0,
  };
  const detail = dataset.columns.length > 0;
  const requested = detail
    ? await query({
        ...base,
        startRow: pageIndex * size,
        limit: size,
        orderString: uniqueEntry(keys) ? stableOrder(keys) : detailOrder(keys),
      })
    : await collectPages(
        (startRow, limit) =>
          query({ ...base, startRow, limit, orderString: stableOrder(keys) }),
        {
          source: base.formId,
          check: queryGuard(),
          identity: uniqueEntry(keys),
        },
      );
  const incomplete =
    'exhausted' in requested ? !requested.exhausted : requested.truncated;
  return {
    ...aggregate(!detail && incomplete ? [] : requested.rows, dataset, today),
    fetched: requested.rows.length,
    queryTruncated: incomplete,
  };
}

export async function queryMerged(
  sources: MergeSource[],
  query: QueryFn,
  today: Date = new Date(),
): Promise<QueryChartResult> {
  const legends = sources.map((s) => s.legend.trim());
  if (legends.some((name) => !name) || new Set(legends).size !== legends.length)
    throw new Error('合并图表的来源名称必须非空且不同，请先重命名数据集。');
  const knownForms = new Set(
    sources
      .filter((s) => sourceFor(s.dataset.formId))
      .map((s) => s.dataset.formId.toUpperCase()),
  );
  const comparisonOnly =
    knownForms.size > 1 ||
    sources.some((s) => s.dataset.aggregation === 'billCount');
  const pages = await Promise.all(
    sources.map((source) => queryChart(source.dataset, query, today)),
  );
  if (pages.some((p) => p.queryTruncated))
    return {
      rows: [],
      detail: [],
      skipped: 0,
      truncated: false,
      queryTruncated: true,
      fetched: pages.reduce((n, p) => n + p.fetched, 0),
    };
  const units = new Set(pages.map((p) => p.unit).filter(Boolean));
  const error =
    pages.find((page) => page.problem)?.problem ??
    (units.size > 1 ? '来源的单位或币别不同，不能合并金额或数量。' : undefined);
  if (error)
    return {
      rows: [],
      detail: [],
      skipped: pages.reduce((n, p) => n + p.skipped, 0),
      truncated: false,
      queryTruncated: false,
      problem: error,
      fetched: pages.reduce((n, p) => n + p.fetched, 0),
    };
  const combined = new Map<string, Record<string, number>>();
  for (const [index, page] of pages.entries()) {
    const legend = sources[index]?.legend ?? `来源${index + 1}`;
    for (const row of page.rows) {
      const bucket =
        combined.get(row.dimension) ??
        (Object.create(null) as Record<string, number>);
      bucket[legend] = (bucket[legend] ?? 0) + row.value;
      combined.set(row.dimension, bucket);
    }
  }
  const rows = [...combined.entries()]
    .map(([dimension, series]) => ({
      dimension,
      series,
      value: Object.values(series).reduce((sum, item) => sum + item, 0),
    }))
    .sort((a, b) => a.dimension.localeCompare(b.dimension));
  return {
    rows,
    ...(comparisonOnly ? { comparisonOnly: true } : {}),
    detail: [],
    ...(units.size === 1 ? { unit: [...units][0] } : {}),
    skipped: pages.reduce((sum, page) => sum + page.skipped, 0),
    truncated: pages.some((page) => page.truncated),
    fetched: pages.reduce((sum, page) => sum + page.fetched, 0),
    queryTruncated: pages.some((page) => page.queryTruncated),
  };
}
