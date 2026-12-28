import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import type { BillQueryParams } from '@/types/kingdee';

export const PAGE_SIZE = 2000;
export const QUERY_BUDGET = 100_000;
export class IncompleteQueryError extends Error {
  readonly count: number;
  readonly source: string;
  constructor(count: number, source: string, reason = '已达到读取上限') {
    super(
      source +
        ' 数据不完整，已读取 ' +
        count.toLocaleString('zh-CN') +
        ' 行。' +
        reason +
        '，请缩小查询范围后重试。',
    );
    this.name = 'IncompleteQueryError';
    this.count = count;
    this.source = source;
  }
}
function sourceEntryKey(keys: string[]) {
  return (
    keys.find((k) => /_FEntryID$/i.test(k)) ??
    keys.find((k) => /^FEntryID$/i.test(k))
  );
}

export function stableOrder(fields: string) {
  const keys = fields
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const entry = sourceEntryKey(keys);
  const ordering = new Set(['FID', ...(entry ? [entry] : keys)]);
  return Array.from(ordering, (key) => key + ' ASC').join(',');
}
interface Page<T> {
  rows: T[];
  truncated: boolean;
  nextStartRow?: number;
}
export async function collectPages<T>(
  read: (start: number, size: number) => Promise<Page<T>>,
  options: {
    pageSize?: number;
    maxRows?: number;
    source?: string;
    identity?: (row: T) => string;
    check?: () => void;
    verifyEnd?: boolean;
  } = {},
) {
  const size = options.pageSize ?? PAGE_SIZE;
  const max = options.maxRows ?? QUERY_BUDGET;
  const source = options.source || '金蝶';
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    !Number.isSafeInteger(max) ||
    max < 1
  )
    throw new Error('分页大小或读取上限无效');
  const rows: T[] = [];
  const seen = new Set<string>();
  for (;;) {
    options.check?.();
    // 满页后探测下一行，恰好达到预算也可能是完整结果。
    const limit = Math.min(size, max + 1 - rows.length);
    const page = await read(rows.length, limit);
    options.check?.();
    if (!page.rows.length)
      return { rows, exhausted: !page.truncated, nextStartRow: rows.length };
    if (options.identity) {
      const pageIds = new Set<string>();
      for (const row of page.rows) {
        const id = options.identity(row);
        if (!id) continue;
        if (seen.has(id) || pageIds.has(id))
          throw new IncompleteQueryError(
            rows.length,
            source,
            seen.has(id) ? '跨页出现重复分录' : '同页出现重复分录',
          );
        pageIds.add(id);
      }
      for (const id of pageIds) seen.add(id);
    }
    for (const row of page.rows) {
      if (rows.length === max)
        return { rows, exhausted: false, nextStartRow: max };
      rows.push(row);
    }
    if (
      page.nextStartRow != null &&
      page.truncated &&
      page.nextStartRow !== rows.length
    )
      throw new IncompleteQueryError(rows.length, source, '分页位置不连续');
    if (page.rows.length < limit && (!options.verifyEnd || page.truncated))
      return { rows, exhausted: !page.truncated, nextStartRow: rows.length };
  }
}

export function uniqueEntry(fields: string) {
  const keys = fields.split(',').map((key) => key.trim());
  const entry = sourceEntryKey(keys);
  if (!entry) return undefined;
  const entryIndex = keys.indexOf(entry);
  const fidIndex = keys.findIndex((k) => /^FID$/i.test(k));
  return (item: unknown) => {
    const cell = (n: number) =>
      String(
        (Array.isArray(item)
          ? item[n]
          : (item as Record<string, unknown>)?.[keys[n]]) ?? '',
      ).trim();
    const id = cell(entryIndex);
    if (!id || id === '0') return '';
    // 只有同一来源单据的同一分录重复才是分页错误。关联采购分录号可重复。
    const bill = fidIndex < 0 ? '' : cell(fidIndex);
    return bill && bill !== '0' ? JSON.stringify([bill, id]) : id;
  };
}
export function queryGuard(signal?: AbortSignal) {
  const { generation } = useKingdeeStore.getState();
  return () => {
    signal?.throwIfAborted();
    assertGeneration(generation);
  };
}
export async function completeQuery(
  query: (params: BillQueryParams) => Promise<Page<unknown>>,
  formId: string,
  filterString: string,
  fieldKeys: string,
  signal?: AbortSignal,
  verifyEnd = false,
) {
  const label =
    formId +
    ' ' +
    (filterString.match(/\d{4}-\d{2}-\d{2}/g)?.join(' 至 ') || '');
  const result = await collectPages(
    (startRow, limit) =>
      query({
        formId,
        ...(signal ? { signal } : {}),
        filterString,
        fieldKeys,
        orderString: stableOrder(fieldKeys),
        topCount: 0,
        startRow,
        limit,
      }),
    {
      source: label,
      verifyEnd,
      identity: uniqueEntry(fieldKeys),
      check: queryGuard(signal),
    },
  );
  if (!result.exhausted)
    throw new IncompleteQueryError(result.rows.length, label);
  return result.rows;
}
