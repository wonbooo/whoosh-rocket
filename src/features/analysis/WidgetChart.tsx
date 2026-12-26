import { pageSheet } from './drill';
import { ChartTools } from './ChartTools';
import { saveSheets } from '../office/files';
import { useAction } from '../office/useAction';
import { Notice } from '../office/Common';
import { LinkCharts, filtersFor, type Drill } from './drill';
import { useEffect, useMemo, useState, useCallback, useContext } from 'react';
import { formatKingdeeError } from '@/apis/kingdee/client';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { withBoardFilters } from './boardScope';
import { boardPalette, columnHeaders, queryFields } from './chartPresentation';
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
type Appearance = Pick<Dataset, 'chartStyle' | 'tableView'>;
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
  const { link } = useContext(LinkCharts);
  const filtered = (d: Dataset) =>
    queryFields(withBoardFilters(d, filtersFor(link, d)));
  const spec = JSON.stringify({
    dataset: filtered(dataset),
    chartType,
    sources: sources.map(filtered),
    filters,
  });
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
      chartStyle={dataset.chartStyle}
      tableView={dataset.tableView}
      theme={theme}
    />
  );
}
function PagedQuery({
  spec,
  theme,
  chartStyle,
  tableView,
}: { spec: string; theme: BoardTheme } & Appearance) {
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
      chartStyle={chartStyle}
      tableView={tableView}
      theme={theme}
      paging={paging}
      change={change}
    />
  );
}
function QueryResult({
  options,
  chartStyle,
  tableView,
  theme,
  paging,
  change,
}: {
  options: Omit<Props, 'theme'>;
  theme: BoardTheme;
  paging: Page;
  change: (page: Page) => void;
} & Appearance) {
  const { dataset, sources, filters, chartType } = options;
  const { page, pageSize } = paging;
  const [result, setResult] = useState<QueryChartResult | null>(null);
  const [failed, setFailed] = useState('');
  const [attempt, retry] = useState(0);
  const [headers, setHeaders] = useState<ColumnHeader[]>();
  const palette = useMemo(() => boardPalette(theme), [theme]);
  const detail = !sources.length && dataset.columns.length > 0;
  const [point, select] = useState<Drill>();
  const onPoint = useCallback(
    (dimension: string, series?: string) => select({ dimension, series }),
    [],
  );
  const all = useMemo(
    () => [dataset, ...sources].map((d) => withBoardFilters(d, filters)),
    [dataset, sources, filters],
  );
  const { run, busy, error } = useAction();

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
      <div className="space-y-2 text-sm" role="alert" data-chart-state="failed">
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
      <p
        data-chart-state="loading"
        className="text-sm"
        style={{ color: theme.textMuted }}
      >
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
    <div className="wo-chart-host h-full">
      {!result.problem && (detail || !result.queryTruncated) && (
        <div
          className="wo-chart-toolbar"
          data-no-export=""
          onMouseDown={(e) => e.stopPropagation()}
        >
          {detail && (
            <button
              className="wo-btn sm"
              disabled={!!busy}
              onClick={() =>
                run('导出', () =>
                  saveSheets(dataset.name + '本页', [
                    pageSheet(dataset, headers, result),
                  ]),
                )
              }
            >
              本页 Excel
            </button>
          )}
          <button
            className="wo-btn sm"
            onClick={() => select({ dimension: '' })}
          >
            {detail ? '全部明细' : '下钻 / 导出'}
          </button>
          <Notice>{error}</Notice>
        </div>
      )}
      {point && (
        <ChartTools
          sources={all}
          result={result}
          select={point}
          choose={select}
          close={() => select(undefined)}
        />
      )}
      <ChartView
        onPoint={onPoint}
        dataset={{ ...dataset, chartStyle, tableView }}
        chartType={chartType}
        result={result}
        headers={headers}
        palette={palette}
        dark={theme.dark}
        page={page}
        pageSize={pageSize}
        hasNext={result.queryTruncated}
        busy={false}
        onPage={
          detail ? (value) => change({ page: value, pageSize }) : undefined
        }
        onPageSize={
          detail ? (size) => change({ page: 0, pageSize: size }) : undefined
        }
      />
    </div>
  );
}
