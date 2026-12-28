import type { AftersaleRow } from '@/features/aftersale/types';
import type {
  PackagingDetail,
  PackagingBasic,
} from '@/features/packaging/types';
import type { SubcontractRow } from '@/features/subcontract/types';

export const orderLabels = {
  packaging: { title: '包材下单', form: '入库申请单' },
  subcontract: { title: '委外下单', form: '委外订单' },
  aftersale: { title: '售后包材下单', form: '采购申请单' },
} as const;
export type OrderKind = keyof typeof orderLabels;
export const batchLabels = {
  ...orderLabels,
  purchase: { title: '普通采购订单', form: '采购订单' },
  request: { title: '通用采购申请', form: '采购申请单' },
} as const;
export type BatchKind = keyof typeof batchLabels;
export type OrderRow = AftersaleRow | SubcontractRow | PackagingDetail;
export type OrderLine = OrderRow & { sourceRow: number; unit: string };
export interface ImportIssue {
  row: number;
  reason: string;
  candidates?: PackagingBasic[];
  line?: OrderLine;
}
export interface OrderImport {
  id: string;
  kind: OrderKind;
  filename: string;
  digest: string;
  sheet: string;
  sheetCount: number;
  empty: number;
  lines: OrderLine[];
  issues: ImportIssue[];
  corrections: {
    row: number;
    before: string;
    after: string;
    operator: string;
  }[];
}

export function groupKey(line: OrderRow) {
  if ('owner' in line)
    return JSON.stringify([line.supplier, line.purchaser, line.owner]);
  if ('planFinishDate' in line)
    return JSON.stringify([line.supplier, line.purchaser]);
  return JSON.stringify([line.supplier]);
}
export function groupLines<T extends OrderRow>(lines: T[]) {
  const ids = new Set<string>();
  const map = new Map<string, T[]>();
  for (const line of lines) {
    if (
      !line.supplier ||
      !line.materialNumber ||
      !line.id ||
      !(line.qty > 0) ||
      !Number.isFinite(line.qty)
    )
      throw new Error('下单明细不完整');
    if (ids.has(line.id)) throw new Error('同一源行不能下单两次');
    ids.add(line.id);
    const key = groupKey(line);
    const group = map.get(key);
    if (group) group.push(line);
    else map.set(key, [line]);
  }
  return Array.from(map, ([key, rows]) => ({
    key,
    supplier: rows[0].supplier,
    rows,
  }));
}
export function groupOnly(lines: OrderRow[]) {
  if (groupLines(lines).length !== 1)
    throw new Error('一张单据必须对应唯一表头');
}
export function quantityText(lines: OrderLine[]) {
  const sums = new Map<string, number>();
  for (const line of lines) {
    const unit = line.unit || '（模板未注明单位）';
    sums.set(unit, (sums.get(unit) ?? 0) + line.qty);
  }
  return (
    Array.from(
      sums,
      ([unit, total]) =>
        total.toLocaleString('zh-CN', { maximumFractionDigits: 12 }) + unit,
    ).join('、') || '0'
  );
}
export function orderDate(row: OrderRow) {
  return 'arrivalDate' in row
    ? row.arrivalDate
    : 'planFinishDate' in row
      ? row.planFinishDate
      : row.expectInDate;
}
