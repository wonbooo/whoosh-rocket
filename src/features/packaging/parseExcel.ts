import type { WorkSheet } from 'xlsx';
import {
  checkedLines,
  inspectOrder,
  inspectOrderSheet,
} from '@/features/orders/preflight';
import { groupLines, type OrderImport } from '@/features/orders/types';
import type { PackagingGroup, PackagingDetail } from './types';

function grouped(data: OrderImport): PackagingGroup[] {
  return groupLines(checkedLines(data) as PackagingDetail[]).map(
    ({ key, supplier, rows }) => ({
      basic: {
        id: key,
        supplier,
        purchaser: rows[0].purchaser,
        owner: rows[0].owner,
      },
      details: rows,
    }),
  );
}
export function parsePackagingSheet(sheet: WorkSheet) {
  return grouped(inspectOrderSheet('packaging', sheet));
}
export function parsePackagingWorkbook(data: ArrayBuffer | Uint8Array) {
  return grouped(inspectOrder('packaging', data));
}
export function flattenPackagingDetails(groups: PackagingGroup[]) {
  return groups.flatMap((g) => g.details);
}
export function groupPackagingBySupplier(details: PackagingDetail[]) {
  return groupLines(details).map(({ supplier, rows }) => ({
    supplier,
    details: rows,
  }));
}
