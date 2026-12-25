import { supplierDimension } from './sourceRules';
import { SupplierRanking } from './SupplierRanking';
import { useEffect, useRef, useState } from 'react';
import { MetricGauge } from './MetricGauge';
import { Chart } from '@antv/g2';
import type { ChartPalette } from '@/features/analysis/chartSpec';
import {
  chartData,
  chartSpec,
  legendLabel,
} from '@/features/analysis/chartSpec';
import { chartTheme } from '@/features/analysis/chartTheme';
import { cellNumber, type AggregatedRow } from '@/features/analysis/model';
import { DETAIL_PAGE_SIZE, DETAIL_PAGE_SIZES } from '@/features/analysis/merge';
import type { QueryChartResult } from '@/features/analysis/query';
import type { ChartType, Dataset } from '@/features/analysis/types';

export interface ColumnHeader {
  field: string;
  label: string;
}

const numberFormat = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 6,
});

function columnSum(rows: QueryChartResult['detail'], index: number): string {
  const groups = new Map<string, number>();
  let missing = 0;
  for (const row of rows) {
    const value = cellNumber(row.cells[index]);
    const unit = row.units?.[index];
    if (value == null || unit === '') {
      missing++;
      continue;
    }
    const key = unit ?? '';
    groups.set(key, (groups.get(key) ?? 0) + value);
  }
  const text = Array.from(
    groups,
    ([u, n]) => numberFormat.format(n) + (u ? ' ' + u : ''),
  ).join(' / ');
  return missing ? '已知 ' + (text || '—') + '（缺 ' + missing + ' 行）' : text;
}

function seriesNames(rows: AggregatedRow[]): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    for (const name of Object.keys(row.series)) {
      if (name) {
        names.add(name);
      }
    }
  }
  return [...names];
}

export function ChartView({
  dataset,
  chartType: requestedType,
  result,
  headers,
  palette,
  dark = false,
  page = 0,
  pageSize = DETAIL_PAGE_SIZE,
  hasNext = false,
  busy = false,
  onPage,
  onPageSize,
}: {
  dataset: Dataset;
  chartType: ChartType;
  result: QueryChartResult;
  headers?: ColumnHeader[];
  palette?: ChartPalette;
  dark?: boolean;
  page?: number;
  pageSize?: number;
  hasNext?: boolean;
  busy?: boolean;
  onPage?: (page: number) => void;
  onPageSize?: (pageSize: number) => void;
}) {
  // 不同单据的金额不能相加；同一张单据也可能出现在多个分组。
  const split = seriesNames(result.rows).length > 0;
  const independent =
    result.comparisonOnly || (result.billTotal != null && split);
  const noSamples = requestedType === 'boxplot' && !result.samples;
  const chartType =
    noSamples ||
    (independent &&
      !['bar', 'bar-horizontal', 'line', 'point'].includes(requestedType) &&
      !(
        ['kpi', 'liquid', 'gauge', 'cell', 'heatmap'].includes(requestedType) &&
        !result.comparisonOnly
      ))
      ? 'bar'
      : requestedType;
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<QueryChartResult | null>(null);
  const total =
    result.billTotal ?? result.rows.reduce((sum, row) => sum + row.value, 0);
  const ranking =
    chartType === 'bar-horizontal' && !split && supplierDimension(dataset);

  useEffect(() => {
    const node = container.current;
    if (
      !node ||
      ranking ||
      chartType === 'kpi' ||
      chartType === 'gauge' ||
      chartType === 'liquid' ||
      dataset.columns.length > 0 ||
      typeof document === 'undefined'
    ) {
      return;
    }
    const data = chartData(
      chartType === 'boxplot' ? result.samples! : result.rows,
      split,
    );
    let chart: Chart | null = null;
    let width = 0,
      height = 0;
    const render = () => {
      if (
        !node.clientWidth ||
        !node.clientHeight ||
        (width === node.clientWidth && height === node.clientHeight)
      )
        return;
      width = node.clientWidth;
      height = node.clientHeight;
      const compact = height < 220 || width < 320;
      chart?.destroy();
      const current = new Chart({ container: node, width, height });
      chart = current;
      try {
        current.options(
          chartSpec(
            chartType,
            data,
            split,
            legendLabel(dataset),
            compact,
            palette,
            chartTheme(dark),
            dataset.id,
          ),
        );
        void current
          .render()
          .then(() => {
            if (chart === current) setFailed(null);
          })
          .catch(() => {
            if (chart === current) setFailed(result);
          });
      } catch {
        setFailed(result);
      }
    };
    render();
    const observer = new ResizeObserver(render);
    observer.observe(node);
    return () => {
      observer.disconnect();
      chart?.destroy();
      chart = null;
    };
  }, [chartType, dark, dataset, palette, result, split, ranking]);

  if (result.problem)
    return (
      <p
        role="alert"
        className="p-3 text-sm text-amber-700 dark:text-amber-400"
      >
        {result.problem}
      </p>
    );
  if (!dataset.columns.length && result.queryTruncated)
    return (
      <p
        role="alert"
        className="p-3 text-sm text-amber-700 dark:text-amber-400"
      >
        数据不完整 · 已读取 {result.fetched.toLocaleString('zh-CN')}{' '}
        行。请缩小范围，已暂停合计与排名。
      </p>
    );
  return (
    <div
      className="flex h-full flex-col"
      style={{ color: palette?.text, fontSize: '0.875rem' }}
    >
      {dataset.columns.length > 0 ? (
        <>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr
                  className="border-b text-left text-xs"
                  style={{
                    borderColor: palette?.grid,
                    color: palette?.muted,
                  }}
                >
                  <th
                    className="sticky top-0 w-12 px-2 py-1.5 text-right font-medium"
                    style={{
                      background:
                        (dark ? palette?.panel : palette?.panelAlt) ??
                        '#ECF5F4',
                    }}
                  >
                    #
                  </th>
                  {dataset.columns.map((column, index) => (
                    <th
                      key={index}
                      className="sticky top-0 px-2 py-1.5 font-medium"
                      style={{
                        background:
                          (dark ? palette?.panel : palette?.panelAlt) ??
                          '#ECF5F4',
                      }}
                    >
                      {headers?.find((header) => header.field === column.field)
                        ?.label ?? column.field}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.detail.map((row, index) => (
                  <tr
                    key={index}
                    className="border-b"
                    style={{
                      borderColor: palette?.grid,
                      background:
                        index % 2 === 1
                          ? (palette?.panelAlt ?? '#f4f4f5')
                          : 'transparent',
                    }}
                  >
                    <td
                      className="px-2 py-1.5 text-right tabular-nums"
                      style={{ color: palette?.muted }}
                    >
                      {page * pageSize + index + 1}
                    </td>
                    {row.cells.map((cell, cellIndex) => (
                      <td key={cellIndex} className="px-2 py-1.5">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {dataset.columns.some((column) => column.sum) ? (
                <tfoot>
                  <tr
                    className="border-t font-medium"
                    style={{ borderColor: palette?.grid }}
                  >
                    <td
                      className="sticky bottom-0 px-2 py-1.5 text-right"
                      style={{
                        background: palette?.panel ?? '#ffffff',
                        color: palette?.muted,
                      }}
                    >
                      {page > 0 || hasNext ? '本页合计' : '合计'}
                    </td>
                    {dataset.columns.map((column, index) => (
                      <td
                        key={index}
                        className="sticky bottom-0 px-2 py-1.5 tabular-nums"
                        style={{ background: palette?.panel ?? '#ffffff' }}
                      >
                        {column.sum ? columnSum(result.detail, index) : ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          {onPage ? (
            <div
              className="flex shrink-0 items-center justify-end gap-2 border-t px-2 py-1.5"
              style={{ borderColor: palette?.grid, color: palette?.muted }}
            >
              {onPageSize ? (
                <label className="mr-auto flex items-center gap-1 text-xs">
                  每页
                  <select
                    aria-label="分页大小"
                    className="rounded-md border bg-transparent px-1 py-0.5 text-xs"
                    style={{
                      borderColor: palette?.grid,
                      color: palette?.text,
                      background: palette?.panel ?? '#ffffff',
                    }}
                    value={pageSize}
                    disabled={busy}
                    onChange={(event) => onPageSize(Number(event.target.value))}
                  >
                    {DETAIL_PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button
                type="button"
                className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: palette?.grid, color: palette?.text }}
                disabled={page <= 0 || busy}
                onClick={() => onPage(page - 1)}
              >
                上一页
              </button>
              <span className="text-xs tabular-nums">第 {page + 1} 页</span>
              <button
                type="button"
                className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: palette?.grid, color: palette?.text }}
                disabled={!hasNext || busy}
                onClick={() => onPage(page + 1)}
              >
                下一页
              </button>
            </div>
          ) : null}
        </>
      ) : chartType === 'kpi' ? (
        <div className="flex h-full min-h-16 flex-col items-center justify-center">
          <div className="text-[clamp(1rem,6cqh,2.25rem)] font-semibold leading-none tracking-tight">
            {numberFormat.format(total)}
            {result.billTotal != null
              ? ' 张'
              : dataset.aggregation === 'count'
                ? ' 行'
                : ''}
          </div>
          {result.billTotal != null ? (
            <p className="text-xs" style={{ color: palette?.muted }}>
              命中 {numberFormat.format(result.matched ?? 0)} 行 · 按单据去重
            </p>
          ) : result.unit ? (
            <p className="text-xs">{result.unit}</p>
          ) : null}
        </div>
      ) : chartType === 'gauge' || chartType === 'liquid' ? (
        <MetricGauge
          type={chartType}
          seed={dataset.id}
          palette={palette}
          value={total}
          unit={
            result.billTotal != null
              ? '张'
              : dataset.aggregation === 'count'
                ? '行'
                : (result.unit ?? '')
          }
        />
      ) : (
        <>
          {failed === result && (
            <p
              role="alert"
              className="p-3 text-sm text-amber-700 dark:text-amber-400"
            >
              图表绘制失败，请检查字段或重新预览。
            </p>
          )}
          {noSamples && (
            <p className="text-xs" style={{ color: palette?.muted }}>
              缺少逐行样本，暂按分组汇总展示。请在配置中选择箱线图的数值字段。
            </p>
          )}
          {result.comparisonOnly && (
            <p className="text-xs" style={{ color: palette?.muted }}>
              各来源分别展示，不相加{result.unit ? ' · ' + result.unit : ''}
            </p>
          )}
          {!result.comparisonOnly &&
            dataset.aggregation === 'count' &&
            !ranking && (
              <p className="text-xs" style={{ color: palette?.muted }}>
                {chartType === 'histogram' ? '纵轴 · 行数' : '单位 · 行'}
              </p>
            )}
          {result.unit && !ranking && !result.comparisonOnly ? (
            <p className="text-xs" style={{ color: palette?.muted }}>
              {chartType === 'histogram' ? '横轴单位' : '单位'} · {result.unit}
            </p>
          ) : null}
          {result.billTotal != null ? (
            <p className="text-xs" style={{ color: palette?.muted }}>
              共 {numberFormat.format(total)} 张 · 各组分别去重
            </p>
          ) : null}
          {ranking ? (
            <SupplierRanking
              historical={
                dataset.origin?.templateId === 'purchase-inbound' &&
                !dataset.filters.some((f) => /Date$/i.test(f.field))
              }
              rows={result.rows}
              palette={palette}
              unit={
                result.unit ??
                (result.billTotal != null
                  ? '张'
                  : dataset.aggregation === 'count'
                    ? '行'
                    : '')
              }
            />
          ) : (
            <div className="min-h-0 flex-1" ref={container} />
          )}
        </>
      )}
    </div>
  );
}
