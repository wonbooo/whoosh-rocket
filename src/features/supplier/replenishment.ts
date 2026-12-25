import type { ArrivalReceipt, ArrivalSource, PurchaseLine } from './timeliness';

/** 补料数量与退料数量的含义不同，不能把所有退料当作负入库。 */
export interface Replenishment {
  date: string;
  billNo: string;
  entryId: string;
  materialNumber: string;
  qty: number;
  unit?: string;
  receiptNo?: string;
  receiptEntry?: string;
  mode: string;
}

export function cumulativeQuantity(line: PurchaseLine, source: ArrivalSource) {
  return source === 'instock' ? line.stockInQty : line.receivedQty;
}

export function sameQuantity(left: number, right: number) {
  return Math.abs(left - right) <= 1e-7;
}

export function pendingQuantity(
  line: PurchaseLine,
  source: ArrivalSource,
  byEvents: number,
) {
  const remaining =
    source === 'instock' ? line.remainingStockQty : line.remainingReceiveQty;
  if (remaining != null && Number.isFinite(remaining))
    return { qty: Math.max(0, remaining), basis: '订单剩余量' };
  const total = cumulativeQuantity(line, source);
  if (total != null && Number.isFinite(total))
    return { qty: Math.max(0, line.orderQty - total), basis: '订单累计量推算' };
  return { qty: Math.max(0, byEvents), basis: '实收事件推算' };
}

/**
 * 仅用来源分录、物料和单位一致，且能唯一解释订单累计差额的一组实际补料事件。
 * 不预设某一套账的枚举值。无法对平的分录交由调用方单列，不虚构日期或收货。
 */
export function confirmedReturns(
  line: PurchaseLine,
  source: ArrivalSource,
  receipts: ArrivalReceipt[],
  events: Replenishment[],
): ArrivalReceipt[] {
  const target = cumulativeQuantity(line, source);
  if (target == null || !events.length || !line.entryId || line.entryId === '0')
    return [];
  const delta = receipts.reduce((sum, r) => sum + r.qty, 0) - target;
  if (delta <= 1e-7) return [];
  const candidates = events.filter(
    (e) =>
      e.entryId === line.entryId &&
      (!e.billNo || e.billNo === line.billNo) &&
      e.materialNumber === line.materialNumber &&
      !!line.unit &&
      e.unit === line.unit &&
      e.qty > 0,
  );
  const reconciles = (list: Replenishment[]) =>
    sameQuantity(
      list.reduce((sum, e) => sum + e.qty, 0),
      delta,
    );
  let applicable = candidates;
  if (!reconciles(candidates)) {
    const groups = new Map<string, Replenishment[]>();
    for (const row of candidates) {
      const group = groups.get(row.mode) ?? [];
      group.push(row);
      groups.set(row.mode, group);
    }
    const unique = [...groups.values()].filter(reconciles);
    if (unique.length !== 1) return [];
    applicable = unique[0];
  }
  return applicable.map((row) => ({
    ...row,
    qty: -row.qty,
    replenishment: true,
    match: '退料补料冲减',
  }));
}
