import { identityKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { businessDay } from '@/lib/businessDate';
import { kingdeeApi } from '@/apis/kingdee/api';
import { parseCatalog, type FieldCatalog } from '@/features/analysis/catalog';
import {
  readCatalogCache,
  writeCatalogCache,
  type CatalogScope,
} from '@/features/analysis/catalogCache';
import type { PersistedRecord } from '@/lib/persistedRecord';
import {
  queryChart,
  queryMerged,
  type QueryFn,
} from '@/features/analysis/merge';
import type { QueryChartResult } from '@/features/analysis/merge';
import { cellText } from '@/features/analysis/model';
import type { Dataset } from '@/features/analysis/types';
import type { BillQueryParams } from '@/types/kingdee';

export type { QueryChartResult };

const defaultQuery: QueryFn = (params) => kingdeeApi.queryBill<unknown>(params);

export async function runQuery(
  dataset: Dataset,
  options: {
    query?: QueryFn;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  } = {},
): Promise<QueryChartResult> {
  return queryChart(
    dataset,
    (p) => {
      options.signal?.throwIfAborted();
      return (options.query ?? defaultQuery)(
        options.signal ? { ...p, signal: options.signal } : p,
      );
    },
    new Date(businessDay() + 'T12:00:00'),
    options.page ?? 0,
    options.pageSize,
  );
}

export async function runMerged(
  sources: { dataset: Dataset; legend: string }[],
  query: QueryFn = defaultQuery,
  signal?: AbortSignal,
): Promise<QueryChartResult> {
  return queryMerged(
    sources,
    (p) => {
      signal?.throwIfAborted();
      return query(signal ? { ...p, signal } : p);
    },
    new Date(businessDay() + 'T12:00:00'),
  );
}

type MetadataFn = (formId: string) => Promise<unknown>;

export interface LookupMatch {
  number: string;
  name: string;
}

type LookupQuery = (params: BillQueryParams) => Promise<{ rows: unknown[] }>;

export async function searchLookup(
  formId: string,
  keyword: string,
  query: LookupQuery = (params) => kingdeeApi.queryBill(params),
  signal?: AbortSignal,
): Promise<LookupMatch[]> {
  const trimmed = keyword.trim();
  if (!trimmed) {
    return [];
  }
  const escaped = trimmed.replaceAll("'", "''");
  const page = await query({
    formId,
    fieldKeys: 'FNumber,FName',
    filterString: `(FNumber like '%${escaped}%' OR FName like '%${escaped}%')`,
    topCount: 20,
    ...(signal ? { signal } : {}),
  });
  const matches: LookupMatch[] = [];
  for (const row of page.rows) {
    if (!Array.isArray(row)) {
      continue;
    }
    const number = cellText(row[0]).trim();
    const name = cellText(row[1]).trim();
    if (!number && !name) {
      continue;
    }
    matches.push({ number: number || name, name: name || number });
  }
  return matches;
}

export async function loadCatalog(
  formId: string,
  metadata: MetadataFn = (id) => kingdeeApi.queryMetadata(id),
): Promise<FieldCatalog> {
  return parseCatalog(formId, await metadata(formId));
}

export function beginCatalogLoad(
  scope: CatalogScope,
  formId: string,
  options: {
    force?: boolean;
    signal?: AbortSignal;
    metadata?: MetadataFn;
    record?: PersistedRecord;
  } = {},
): { cached: FieldCatalog | null; fresh: Promise<FieldCatalog> } {
  const lockedScope = {
    ...scope,
    identity: scope.identity ?? identityKey(useKingdeeStore.getState()),
  };
  const cached = options.force
    ? null
    : readCatalogCache(lockedScope, formId, options.record);
  const metadata =
    options.metadata ??
    ((id: string) => kingdeeApi.queryMetadata(id, options.signal));
  const fresh = loadCatalog(formId, metadata).then((catalog) => {
    options.signal?.throwIfAborted();
    writeCatalogCache(lockedScope, formId, catalog, options.record);
    return catalog;
  });
  return { cached, fresh };
}
