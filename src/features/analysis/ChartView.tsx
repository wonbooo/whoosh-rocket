import { SheetSwitch } from '../sheets/SheetSwitch';
import { supplierDimension } from './sourceRules';
import { SupplierRanking } from './SupplierRanking';
import { useMemo } from 'react';
import { MetricGauge } from './MetricGauge';
import { G2Plot } from './G2Plot';
import { chartShape } from './presentation';
import { numericDistribution } from './moreCharts';
import { defaultChartStyle, styledPalette } from './chartStyles';
import type { ChartPalette } from '@/features/analysis/chartSpec';
import { legendLabel } from './chartSpec';
import { cellNumber } from './model';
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

export function ChartView({
  dataset,
  chartType: requestedType,
  result,
  headers,
  palette: basePalette,
  dark = false,
  page = 0,
  pageSize = DETAIL_PAGE_SIZE,
  hasNext = false,
  busy = false,
  onPage,
  onPageSize,
  onPoint,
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
  onPoint?: (dimension: string, series?: string) => void;
}) {
  // 不同单据的金额不能相加；同一张单据也可能出现在多个分组。
  const look = dataset.chartStyle ?? defaultChartStyle;
  const palette = useMemo(
    () => styledPalette(basePalette, look, dark),
    [basePalette, look, dark],
  );
  const split = useMemo(
    () => result.rows.some((row) => Object.keys(row.series).some(Boolean)),
    [result.rows],
  );
  const groupedTotal = useMemo(
    () => result.rows.reduce((sum, row) => sum + row.value, 0),
    [result.rows],
  );
  const independent =
    result.comparisonOnly ||
    (result.billTotal != null && (split || groupedTotal > result.billTotal));
  const extraSeries =
    split &&
    ['share', 'sequence', 'distribution'].includes(chartShape(requestedType));
  const noSamples = requestedType === 'boxplot' && !result.samples;
  const chartType =
    noSamples ||
    extraSeries ||
    (independent &&
      ![
        'bar',
        'bar-horizontal',
        'line',
        'point',
        'line-points',
        'smooth-line',
        'step-line',
        'bubble',
        'bubble-matrix',
        'lollipop',
        'range',
        'dumbbell',
        'rank',
      ].includes(requestedType) &&
      !(
        ['kpi', 'liquid', 'gauge', 'cell', 'heatmap'].includes(requestedType) &&
        !result.comparisonOnly
      ))
      ? 'bar'
      : requestedType;
  const total = result.billTotal ?? groupedTotal;
  const ranking =
    chartType === 'bar-horizontal' &&
    !split &&
    supplierDimension(dataset) &&
    look.finish === 'classic';
  const detailModel = useMemo(() => {
    const names = new Map(headers?.map((h) => [h.field, h.label]));
    return {
      headers: dataset.columns.map((c) => names.get(c.field) ?? c.field),
      rows: result.detail.map((r) => r.cells),
      offset: page * pageSize,
    };
  }, [dataset.columns, headers, page, pageSize, result.detail]);
  const sums = useMemo(
    () =>
      dataset.columns.map((col, index) =>
        col.sum ? columnSum(result.detail, index) : '',
      ),
    [dataset.columns, result.detail],
  );
  if (result.problem)
    return (
      <p
        data-chart-state="failed"
        role="alert"
        className="p-3 text-sm text-amber-700 dark:text-amber-400"
      >
        {result.problem}
      </p>
    );
  if (!dataset.columns.length && result.queryTruncated)
    return (
      <p
        data-chart-state="failed"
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
          <SheetSwitch
            key={dataset.tableView}
            model={detailModel}
            compact
            initial={dataset.tableView}
            hint={'本页 ' + result.detail.length + ' 行'}
            summary={
              sums.some(Boolean) ? (
                <div className="flex max-h-20 flex-wrap gap-x-3 overflow-auto border-t py-1 text-xs">
                  <strong>{page > 0 || hasNext ? '本页合计' : '合计'}</strong>
                  {sums.map(
                    (v, i) =>
                      v && (
                        <span key={i}>
                          {detailModel.headers[i]} · {v}
                        </span>
                      ),
                  )}
                </div>
              ) : null
            }
          >
            {() => (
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
                      {dataset.columns.map((_, index) => (
                        <th
                          key={index}
                          className="sticky top-0 px-2 py-1.5 font-medium"
                          style={{
                            background:
                              (dark ? palette?.panel : palette?.panelAlt) ??
                              '#ECF5F4',
                          }}
                        >
                          {detailModel.headers[index]}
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
                        {dataset.columns.map((_, index) => (
                          <td
                            key={index}
                            className="sticky bottom-0 px-2 py-1.5 tabular-nums"
                            style={{ background: palette?.panel ?? '#ffffff' }}
                          >
                            {sums[index]}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            )}
          </SheetSwitch>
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
          <div
            style={{
              color: look.palette === 'auto' ? undefined : palette?.colors[0],
            }}
            className="text-[clamp(1rem,6cqh,2.25rem)] font-semibold leading-none tracking-tight"
          >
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
          {chartType !== requestedType && !noSamples && (
            <p className="text-xs" style={{ color: palette?.muted }}>
              {extraSeries
                ? '这类图只支持一个系列，已切换为并排柱状图。'
                : '当前分组不能相加，已切换为柱状图。'}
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
                {chartType === 'ecdf'
                  ? '纵轴 · 累计占比'
                  : numericDistribution(chartType)
                    ? '纵轴 · 行数'
                    : '单位 · 行'}
              </p>
            )}
          {result.unit && !ranking && !result.comparisonOnly ? (
            <p className="text-xs" style={{ color: palette?.muted }}>
              {numericDistribution(chartType) ? '横轴单位' : '单位'} ·{' '}
              {result.unit}
            </p>
          ) : null}
          {result.billTotal != null ? (
            <p className="text-xs" style={{ color: palette?.muted }}>
              共 {numberFormat.format(total)} 张 · 各组分别去重
            </p>
          ) : null}
          {ranking ? (
            <SupplierRanking
              onPoint={onPoint}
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
            <G2Plot
              rows={chartType === 'boxplot' ? result.samples! : result.rows}
              type={chartType}
              split={split}
              palette={palette}
              dark={dark}
              legend={legendLabel(dataset)}
              seed={dataset.id}
              look={look}
              onPoint={onPoint}
            />
          )}
        </>
      )}
    </div>
  );
}
