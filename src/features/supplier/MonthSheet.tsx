import { useMemo, useState } from 'react';
import { RangePager } from '@/components/shared/RangePager';
import { aftersalePreview, type AftersaleMonth } from './aftersaleQuality';

const WIDE_HEADERS = ['问题描述', '问题凭证', '其他情况', '备注'];

function wideColumn(header: string): string {
  return WIDE_HEADERS.some((name) => header.includes(name))
    ? 'min-w-64 max-w-md whitespace-normal break-all'
    : 'whitespace-nowrap';
}

export function MonthSheet({ item }: { item: AftersaleMonth }) {
  const preview = useMemo(() => aftersalePreview(item), [item]);
  const [page, setPage] = useState(0);
  const current = Math.max(
    0,
    Math.min(page, Math.ceil(preview.rows.length / 50) - 1),
  );
  return (
    <>
      <RangePager
        page={current}
        size={50}
        count={preview.rows.length}
        label="售后记录"
        onPage={setPage}
      />
      <div
        key={current}
        className="max-h-[38vh] overflow-auto border-t border-zinc-200 dark:border-zinc-800"
      >
        <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              {preview.headers.map((header, index) => (
                <th
                  key={`${header}-${index}`}
                  className={`data-head sticky px-3 py-2 text-left font-medium ${
                    index === 0 ? 'left-0 z-20' : 'z-10'
                  } ${wideColumn(header)}`}
                >
                  {header || '—'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rows
              .slice(current * 50, (current + 1) * 50)
              .map((row, rowIndex) => (
                <tr key={`${item.month}-${rowIndex}`}>
                  {preview.headers.map((header, column) => (
                    <td
                      key={`${item.month}-${rowIndex}-${column}`}
                      className={`bg-card px-3 py-1.5 align-top dark:bg-zinc-950 ${
                        column === 0
                          ? 'sticky left-0 z-10 whitespace-nowrap'
                          : ''
                      } ${wideColumn(header)}`}
                    >
                      {row[column] || '—'}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
