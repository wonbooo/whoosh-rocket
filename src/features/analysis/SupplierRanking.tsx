import { useState } from 'react';
import type { ChartPalette } from './chartSpec';
import type { AggregatedRow } from './model';

const metric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
/** 长名称、编码和精确值都可直接阅读，条形仅表示相对大小。 */
export function SupplierRanking({
  rows,
  unit,
  historical,
  onPoint,
  palette,
}: {
  rows: AggregatedRow[];
  unit: string;
  historical?: boolean;
  onPoint?: (name: string) => void;
  palette?: ChartPalette;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = rows
    .map((row, index) => ({ row, rank: index + 1 }))
    .filter(({ row }) => row.dimension.toLowerCase().includes(query));
  const max = rows.reduce((m, row) => Math.max(m, Math.abs(row.value)), 0) || 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 text-xs">
      <div
        className="flex flex-wrap items-center justify-between gap-1"
        style={{ color: palette?.muted }}
      >
        <span>
          {historical && '全部历史 · '}供应商 · 编码 / 组织内码 ·{' '}
          {query ? visible.length + ' / ' : ''}
          {rows.length} 组
        </span>
        {rows.length > 8 && (
          <input
            type="search"
            aria-label="查找供应商或编码"
            placeholder="查找供应商或编码"
            className="max-w-full rounded-md border bg-transparent px-2 py-1"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>
      <ol
        className="min-h-0 flex-1 space-y-3 overflow-auto py-1 pr-2"
        aria-label="供应商排名"
      >
        {visible.map(({ row, rank }) => (
          <li key={row.dimension} className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 leading-5">
              <span
                className="min-w-5 tabular-nums"
                style={{ color: palette?.muted }}
              >
                {rank}
              </span>
              <span className="min-w-0 flex-1 break-words">
                {onPoint ? (
                  <button
                    className="text-left hover:underline"
                    onClick={() => onPoint(row.dimension)}
                  >
                    {row.dimension}
                  </button>
                ) : (
                  row.dimension
                )}
              </span>
              <span className="whitespace-nowrap font-medium tabular-nums">
                {metric.format(row.value)} {unit}
              </span>
            </div>
            <div
              aria-hidden="true"
              className="ml-7 h-1.5 overflow-hidden rounded-full"
              style={{ background: palette?.grid }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: (Math.abs(row.value) / max) * 100 + '%',
                  background:
                    row.value < 0
                      ? '#d97706'
                      : (palette?.colors[0] ?? '#0f766e'),
                }}
              />
            </div>
          </li>
        ))}
      </ol>
      {!visible.length && <p>未找到匹配的供应商。</p>}
    </div>
  );
}
