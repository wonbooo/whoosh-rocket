import { useEffect, useMemo, useRef, useState } from 'react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { formatKingdeeError } from '@/apis/kingdee/client';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { runQuery, type QueryChartResult } from './query';
import { fieldKeys, compileFilters } from './model';
import { ChartView } from './ChartView';
import { boardPalette, columnHeaders, queryFields } from './chartPresentation';
import type { BoardTheme } from './themes';
import type { FieldCatalog } from './catalog';
import type { Dataset, Filter } from './types';
import { scopedDataset, withBoardFilters, type BoardScope } from './boardScope';
import { sourceFor } from './sourceRules';

interface Result {
  key: string;
  page: number;
  data?: QueryChartResult;
  error?: string;
}

// 真实数据仅由预览按钮和明细翻页触发，退出预览或改字段均取消在途请求。
export function useGuidePreview(
  draft: Dataset,
  catalog: FieldCatalog | null,
  theme: BoardTheme,
  boardScope?: BoardScope,
  filters?: Filter[],
) {
  const day = useBusinessDay();
  const scope = useKingdeeStore(connectionKey);
  const dataset = useMemo(
    () =>
      withBoardFilters(
        boardScope ? scopedDataset(draft, boardScope, day) : draft,
        filters,
      ),
    [draft, boardScope, day, filters],
  );
  const scopeNote = [
    dataset !== draft ? '预览会沿用当前看板的筛选范围。' : '',
    boardScope?.organization && !sourceFor(draft.formId)
      ? '此表单不支持看板的组织筛选。'
      : '',
  ].join('');
  const key = JSON.stringify([day, scope, queryFields(dataset)]);
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    setResult(null);
    return () => active.current?.abort();
  }, [key]);
  const close = () => {
    active.current?.abort();
    setResult(null);
  };
  const run = async (page = 0) => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setResult({ key, page });
    try {
      const data = await runQuery(dataset, { page, signal: request.signal });
      if (!request.signal.aborted) setResult({ key, page, data });
    } catch (e) {
      if (!request.signal.aborted)
        setResult({ key, page, error: formatKingdeeError(e) });
    }
  };
  const palette = useMemo(() => boardPalette(theme), [theme]);
  if (result?.key !== key)
    return { run, close, content: null, busy: false, scopeNote };
  const { data, page, error } = result;
  const busy = !data && !error;
  const content = error ? (
    <p className="text-sm text-destructive" role="alert">
      查询失败 · {error}
    </p>
  ) : !data ? (
    <p className="py-16 text-center text-sm" role="status">
      正在读取预览数据…
    </p>
  ) : (
    <div className="space-y-3">
      <div className="h-72 min-w-0">
        {data.problem ||
        data.rows.length ||
        data.queryTruncated ||
        data.detail.length ||
        page > 0 ? (
          <ChartView
            dataset={dataset}
            chartType={dataset.chartType}
            result={data}
            headers={columnHeaders(catalog, dataset)}
            palette={palette}
            dark={theme.dark}
            page={page}
            hasNext={data.queryTruncated}
            busy={busy}
            onPage={dataset.columns.length ? (n) => void run(n) : undefined}
          />
        ) : (
          <div
            className="grid h-full place-items-center text-center text-sm"
            role="status"
          >
            {data.fetched
              ? '没有可绘制的数值，请检查字段和统计方式。'
              : '没有符合条件的数据，请检查表单和筛选条件。'}
          </div>
        )}
      </div>
      <details className="text-xs leading-5" style={{ color: theme.textMuted }}>
        <summary className="cursor-pointer">
          实际预览 · 已读取 {data.fetched} 行 ·{' '}
          {data.queryTruncated
            ? dataset.columns.length
              ? '仅当前页，仍有下一页'
              : '未取完，暂停合计'
            : '此范围已取完'}{' '}
          · 跳过 {data.skipped} 行
        </summary>
        <p className="break-all">
          业务日 {day} · 来源 {dataset.formId} · {fieldKeys(dataset)}
        </p>
        <p className="break-all">
          生效条件 ·{' '}
          {compileFilters(dataset.filters, new Date(day + 'T12:00:00')) ||
            '全部记录'}
        </p>
      </details>
    </div>
  );
  return { run, close, busy, content, scopeNote };
}
