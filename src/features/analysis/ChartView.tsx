import { useEffect, useRef } from 'react';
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
  maximumFractionDigits: 2,
});

function columnSum(rows: { cells: string[] }[], index: number): number {
  return rows.reduce(
    (sum, row) => sum + (cellNumber(row.cells[index]) ?? 0),
    0,
  );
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
  chartType,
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
  const container = useRef<HTMLDivElement>(null);
  const total = result.rows.reduce((sum, row) => sum + row.value, 0);
  const split = seriesNames(result.rows).length > 0;

  useEffect(() => {
    const node = container.current;
    if (
      !node ||
      chartType === 'kpi' ||
      dataset.columns.length > 0 ||
      typeof document === 'undefined'
    ) {
      return;
    }
    let chart: Chart | null = null;
    const render = () => {
      const compact = node.clientHeight < 220 || node.clientWidth < 320;
      chart?.destroy();
      chart = new Chart({ container: node, autoFit: true });
      chart.options(
        chartSpec(
          chartType,
          chartData(result.rows, split),
          split,
          legendLabel(dataset),
          compact,
          palette,
          chartTheme(dark),
          dataset.id,
        ),
      );
      void chart.render();
    };
    render();
    const observer = new ResizeObserver(render);
    observer.observe(node);
    return () => {
      observer.disconnect();
      chart?.destroy();
    };
  }, [chartType, dark, dataset, palette, result, split]);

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
                        {column.sum
                          ? numberFormat.format(columnSum(result.detail, index))
                          : ''}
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
        <div className="flex h-full min-h-16 items-center justify-center">
          <div className="text-[clamp(1rem,6cqh,2.25rem)] font-semibold leading-none tracking-tight">
            {numberFormat.format(total)}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1" ref={container} />
      )}
    </div>
  );
}
