import type { S2DataConfig } from '@antv/s2';
import type { Cell } from '../office/files';

export interface SheetModel {
  headers: string[];
  rows: Cell[][];
  offset?: number;
  pivot?: boolean;
}
export const showCell = (value: Cell) =>
  value == null
    ? '—'
    : typeof value === 'boolean'
      ? value
        ? '是'
        : '否'
      : value;

// Match PivotDisplay's four decimal places. Keep numbers in the data set so
// formatting never changes the exported values, source rows or aggregates.
const pivotNumber = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 4,
});
export function pivotText(value: unknown) {
  return typeof value === 'number'
    ? Number.isFinite(value)
      ? pivotNumber.format(value)
      : '—'
    : String(value ?? '—');
}

export function pivotColumnWidth(headers: string[]) {
  // Reserve space for both the period and the metric, including its unit.
  // Only the column headings take part, even on a large pivot.
  let width = 136;
  for (const header of headers.slice(1)) {
    let pixels = 28;
    for (const ch of header) {
      pixels += ch.charCodeAt(0) < 128 ? 7 : 13;
      if (pixels >= 300) return 300;
    }
    width = Math.max(width, pixels);
  }
  return width;
}

// Always use stable positional keys. Raw field labels may be duplicated, contain
// dots, or equal object prototype names. They must never be interpreted as IDs.
export function sheetConfig(model: SheetModel): S2DataConfig {
  const { headers, rows, pivot, offset = 0 } = model;
  if (pivot) {
    // Calculated by our unit-aware pivot engine. S2 must not sum rates,
    // recompute a total or merge identically named rows a second time.
    return {
      fields: {
        rows: ['rowId'],
        columns: ['colId'],
        values: ['metric'],
        valueInCols: true,
      },
      meta: [
        {
          field: 'rowId',
          name: headers[0],
          formatter: (n) => String(showCell(rows[Number(n)]?.[0])),
        },
        {
          field: 'colId',
          name: '指标',
          formatter: (n) => headers[Number(n)] ?? '',
        },
        { field: 'metric', name: '结果', formatter: pivotText },
      ],
      data: rows.flatMap((r, i) =>
        headers.slice(1).map((_, c) => ({
          rowId: String(i),
          colId: String(c + 1),
          metric: showCell(r[c + 1]),
        })),
      ),
    };
  }
  const columns = headers.map((_, i) => 'col' + i);
  return {
    fields: { columns: ['rowId', ...columns] },
    meta: [
      { field: 'rowId', name: '#' },
      ...columns.map((field, i) => ({ field, name: headers[i] })),
    ],
    data: rows.map((r, i) => {
      const record: Record<string, string | number> = { rowId: offset + i + 1 };
      columns.forEach((field, c) => {
        record[field] = showCell(r[c]);
      });
      return record;
    }),
  };
}
