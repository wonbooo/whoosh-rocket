import type { ReceiptAllocation } from './receiptAllocation';
import type { ArrivalReceipt } from './timeliness';

/** 金额直接归属于入库原单，旧来源缺少供应商时才使用已核对过的采购关联。 */
export function instockLedger(
  rows: ArrivalReceipt[],
  allocation: ReceiptAllocation,
  today: string,
) {
  const linked = new Map<ArrivalReceipt, string>();
  for (const [supplier, items] of allocation.bySupplier)
    for (const item of items) linked.set(item, supplier);
  const bySupplier = new Map<string, ArrivalReceipt[]>();
  const unassigned: ArrivalReceipt[] = [];
  const directOnly = new Set<ArrivalReceipt>();
  for (const item of rows) {
    if (
      item.date > today ||
      item.replenishment ||
      item.sourceType?.toUpperCase() === 'SAL_OUTSTOCK'
    )
      continue;
    const supplier = item.supplier || linked.get(item);
    if (!supplier) {
      unassigned.push(item);
      continue;
    }
    if (!linked.has(item)) directOnly.add(item);
    const own = bySupplier.get(supplier);
    if (own) own.push(item);
    else bySupplier.set(supplier, [item]);
  }
  return { bySupplier, unassigned, directOnly };
}

export function billKey(
  row: { billId?: string; orgId?: string },
  number: string | undefined,
) {
  if (row.billId && row.billId !== '0') return 'id:' + row.billId;
  return number ? JSON.stringify([row.orgId ?? '', number]) : undefined;
}

interface Money {
  amount?: number | null;
  currency?: string;
}
/** 保留原始有符号行，不对显示金额或相同物料去重。 */
export function ledgerAmount(rows: Money[]) {
  if (!rows.length) return null;
  let total = 0,
    correction = 0;
  const currency = rows[0].currency;
  for (const row of rows) {
    if (
      currency !== row.currency ||
      currency === '' ||
      row.amount == null ||
      !Number.isFinite(row.amount)
    )
      return null;
    const value = row.amount - correction;
    const sum = total + value;
    correction = sum - total - value;
    total = sum;
  }
  return Number.isFinite(total) ? total : null;
}
