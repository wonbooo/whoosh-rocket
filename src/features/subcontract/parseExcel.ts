import type { WorkSheet } from 'xlsx';
import {
  checkedLines,
  inspectOrder,
  inspectOrderSheet,
} from '@/features/orders/preflight';
import { groupLines } from '@/features/orders/types';
import type { SubcontractRow, SubcontractSupplierGroup } from './types';
export { SUBCONTRACT_COLUMNS } from '@/features/orders/preflight';

export function parseSubcontractSheet(sheet: WorkSheet) {
  return checkedLines(
    inspectOrderSheet('subcontract', sheet),
  ) as SubcontractRow[];
}
export function parseSubcontractWorkbook(data: ArrayBuffer | Uint8Array) {
  return checkedLines(inspectOrder('subcontract', data)) as SubcontractRow[];
}
export function groupSubcontractBySupplier(
  rows: SubcontractRow[],
): SubcontractSupplierGroup[] {
  return groupLines(rows).map(({ supplier, rows }) => ({ supplier, rows }));
}
