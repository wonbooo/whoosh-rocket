import { useEffect, useMemo, useState } from 'react';
import { formatKingdeeError } from '@/apis/kingdee/client';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { withBoardFilters } from './boardScope';
import { boardPalette, columnHeaders } from './chartPresentation';
import { readCatalogCache } from './catalogCache';
import { ChartView, type ColumnHeader } from './ChartView';
import { DETAIL_PAGE_SIZE } from './merge';
import {
  beginCatalogLoad,
  runMerged,
  runQuery,
  type QueryChartResult,
} from './query';
import type { BoardTheme } from './themes';
import type { ChartType, Dataset, Filter } from './types';

interface Props {
  dataset: Dataset;
  chartType: ChartType;
  sources: Dataset[];
  filters: Filter[];
  theme: BoardTheme;
}
type Page = { page: number; pageSize: number };

// 变更任一来源或身份即卸载旧结果。查询键不包含凭据和会话令牌。
export function WidgetChart({
  dataset,
  chartType,
  sources,
  filters,
  theme,
}: Props) {
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const scope = useKingdeeStore(connectionKey);
  const day = useBusinessDay();
  const spec = JSON.stringify({ dataset, chartType, sources, filters });
  if (!connected)
    return (
      <p className="text-sm" style={{ color: theme.textMuted }}>
        请先点击右上角「连接金蝶」完成登录。
      </p>
    );
  return (
    <PagedQuery
      key={JSON.stringify([scope, day, spec])}
      spec={spec}
      theme={theme}
    />
  );
}
function PagedQuery({ spec, theme }: { spec: string; theme: BoardTheme }) {
  const options = useMemo(
    () => JSON.parse(spec) as Omit<Props, 'theme'>,
    [spec],
  );
  const [paging, change] = useState<Page>({
    page: 0,
    pageSize: DETAIL_PAGE_SIZE,
  });
  return (
    <QueryResult
      key={JSON.stringify(paging)}
      options={options}
      theme={theme}
      paging={paging}
      change={change}
    />
  );
}
function QueryResult({
  options,
  theme,
  paging,
  change,
}: {
  options: Omit<Props, 'theme'>;
  theme: BoardTheme;
  paging: Page;
  change: (page: Page) => void;
}) {
  const { dataset, sources, filters, chartType } = options;
  const { page, pageSize } = paging;
  const [result, setResult] = useState<QueryChartResult | null>(null);
  const [failed, setFailed] = useState('');
  const [attempt, retry] = useState(0);
  const [headers, setHeaders] = useState<ColumnHeader[]>();
  const palette = useMemo(() => boardPalette(theme), [theme]);
  const detail = !sources.length && dataset.columns.length > 0;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { serverUrl, acctName } = useKingdeeStore.getState();
    const scope = { serverUrl, acctName };
    setResult(null);
    setFailed('');
    if (detail) {
      setHeaders(
        columnHeaders(readCatalogCache(scope, dataset.formId), dataset),
      );
      void beginCatalogLoad(scope, dataset.formId, { signal })
        .fresh.then((catalog) => {
          if (!signal.aborted) setHeaders(columnHeaders(catalog, dataset));
        })
        .catch(() => undefined);
    }
    const effective = (source: Dataset) => withBoardFilters(source, filters);
    const run = async () => {
      const value = sources.length
        ? await runMerged(
            [dataset, ...sources].map((source) => ({
              dataset: effective(source),
              legend: source.name,
            })),
            undefined,
            signal,
          )
        : await runQuery(effective(dataset), { page, pageSize, signal });
      if (!signal.aborted) setResult(value);
    };
    void run().catch((e: unknown) => {
      if (!signal.aborted) setFailed(formatKingdeeError(e) || '请求失败');
    });
    return () => controller.abort();
  }, [dataset, sources, filters, detail, page, pageSize, attempt]);

  if (failed)
    return (
      <div className="space-y-2 text-sm" role="alert">
        <p>查询失败。{failed}</p>
        <button className="underline" onClick={() => retry((n) => n + 1)}>
          重试查询
        </button>
        {page > 0 ? (
          <button
            className="ml-3 underline"
            onClick={() => change({ page: page - 1, pageSize })}
          >
            返回上页
          </button>
        ) : null}
      </div>
    );
  if (!result)
    return (
      <p className="text-sm" style={{ color: theme.textMuted }}>
        查询中...
      </p>
    );
  if (
    !result.problem &&
    !(
      chartType === 'kpi' &&
      (result.billTotal != null || dataset.aggregation === 'count')
    ) &&
    !result.queryTruncated &&
    !result.rows.length &&
    !result.detail.length &&
    !page
  )
    return (
      <p className="text-sm" style={{ color: theme.textMuted }}>
        没有可绘制的数据。
      </p>
    );
  return (
    <ChartView
      dataset={dataset}
      chartType={chartType}
      result={result}
      headers={headers}
      palette={palette}
      dark={theme.dark}
      page={page}
      pageSize={pageSize}
      hasNext={result.queryTruncated}
      busy={false}
      onPage={detail ? (value) => change({ page: value, pageSize }) : undefined}
      onPageSize={
        detail ? (size) => change({ page: 0, pageSize: size }) : undefined
      }
    />
  );
}
