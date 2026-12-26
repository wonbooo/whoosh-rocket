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
        { field: 'metric', name: '结果' },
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
