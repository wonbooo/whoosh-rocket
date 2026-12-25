import type { WorkSheet } from 'xlsx';
import {
  checkedLines,
  inspectOrder,
  inspectOrderSheet,
} from '@/features/orders/preflight';
import { groupLines } from '@/features/orders/types';
import type { AftersaleRow, AftersaleSupplierGroup } from './types';
export { AFTERSALE_COLUMNS } from '@/features/orders/preflight';
export {
  excelSerialToYmd,
  normalizeArrivalDate,
  toYmd,
} from '@/lib/businessDate';
export function parseAftersaleSheet(sheet: WorkSheet) {
  return checkedLines(inspectOrderSheet('aftersale', sheet)) as AftersaleRow[];
}
export function parseAftersaleWorkbook(data: ArrayBuffer | Uint8Array) {
  return checkedLines(inspectOrder('aftersale', data)) as AftersaleRow[];
}
export function groupAftersaleBySupplier(
  rows: AftersaleRow[],
): AftersaleSupplierGroup[] {
  return groupLines(rows).map(({ supplier, rows }) => ({ supplier, rows }));
}
