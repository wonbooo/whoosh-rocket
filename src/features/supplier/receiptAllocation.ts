import {
  confirmedReturns,
  cumulativeQuantity,
  sameQuantity,
  type Replenishment,
} from './replenishment';
import type { ArrivalReceipt, ArrivalSource, PurchaseLine } from './timeliness';
export interface ReceiptAllocation {
  byLine: Map<PurchaseLine, ArrivalReceipt[]>;
  nonPurchase: ArrivalReceipt[];
  adjustments: ArrivalReceipt[];
  differences: {
    line: PurchaseLine;
    actual: number;
    target: number;
    reason: string;
  }[];
  bySupplier: Map<string, ArrivalReceipt[]>;
  unmatched: ArrivalReceipt[];
  excess: number;
  excessByUnit: Map<string, number>;
  ambiguous: number;
  conflicts: Map<string, number>;
}
function add<K, V>(target: Map<K, V[]>, key: K, value: V) {
  const list = target.get(key);
  if (list) list.push(value);
  else target.set(key, [value]);
}
function materialKey(item: ArrivalReceipt | PurchaseLine) {
  return item.billNo && item.materialNumber
    ? JSON.stringify([item.billNo, item.materialNumber])
    : '';
}
function validDay(s: string) {
  const d = Date.parse(s);
  return Number.isFinite(d) && new Date(d).toISOString().slice(0, 10) === s;
}
const byDate = (a: ArrivalReceipt, b: ArrivalReceipt) =>
  a.date.localeCompare(b.date);
const byEntry = new Intl.Collator('en', { numeric: true });
const compare = (a: PurchaseLine, b: PurchaseLine) =>
  a.deliveryDate.localeCompare(b.deliveryDate) ||
  byEntry.compare(a.entryId, b.entryId);

// 先处理精确分录，再按交期、分录顺序消耗订单物料余额。筛选只作用于分配后的结果。
// 同一关联键的退货先冲减近期收货。金额保留原始有符号入库记录，不因拆分或超收重复计入。
export function assignReceipts(
  lines: PurchaseLine[],
  receipts: ArrivalReceipt[],
  today: string,
  source?: ArrivalSource,
  returns: Replenishment[] = [],
): ReceiptAllocation {
  const nonPurchase: ArrivalReceipt[] = [];
  const adjustments: ArrivalReceipt[] = [];
  const differences: ReceiptAllocation['differences'] = [];
  const replenishments = new Map<string, Replenishment[]>();
  for (const event of returns) {
    if (event.date <= today && validDay(event.date))
      add(replenishments, event.entryId, event);
  }
  const exact = new Map<string, PurchaseLine[]>(),
    fallback = new Map<string, PurchaseLine[]>();
  const precise = new Map<string, ArrivalReceipt[]>(),
    loose = new Map<string, ArrivalReceipt[]>();
  const available = new Map<PurchaseLine, number>();
  const excessByLine = new Map<PurchaseLine, number>();
  const byLine = new Map<PurchaseLine, ArrivalReceipt[]>(),
    bySupplier = new Map<string, ArrivalReceipt[]>();
  const unmatched: ArrivalReceipt[] = [];
  const excessByUnit = new Map<string, number>();
  const conflicts = new Map<string, number>();
  function conflict(
    candidates: PurchaseLine[],
    items: ArrivalReceipt[],
    reason: string,
  ) {
    for (const item of items) unmatched.push({ ...item, match: reason });
    ambiguous += items.length;
    for (const supplier of new Set(
      candidates.map((c) => c.supplier).filter(Boolean),
    )) {
      conflicts.set(supplier, (conflicts.get(supplier) ?? 0) + items.length);
    }
  }
  let excess = 0,
    ambiguous = 0;
  for (const line of lines) {
    if (!(line.orderQty > 0) || !validDay(line.deliveryDate)) continue;
    if (line.entryId && line.entryId !== '0') add(exact, line.entryId, line);
    const key = materialKey(line);
    if (key) add(fallback, key, line);
    available.set(line, line.orderQty);
  }
  for (const receipt of receipts) {
    if (receipt.date > today) continue;
    if (receipt.sourceType?.trim().toUpperCase() === 'SAL_OUTSTOCK') {
      nonPurchase.push(receipt);
      continue;
    }
    if (!validDay(receipt.date) || !Number.isFinite(receipt.qty)) {
      unmatched.push(receipt);
      continue;
    }
    if (receipt.entryId && receipt.entryId !== '0')
      add(precise, receipt.entryId, receipt);
    else add(loose, materialKey(receipt), receipt);
  }
  function distribute(
    pool: Map<string, ArrivalReceipt[]>,
    orders: Map<string, PurchaseLine[]>,
    byId: boolean,
  ) {
    for (const [key, items] of pool) {
      const candidates = orders.get(key);
      if (!candidates?.length) {
        for (const item of items) {
          const byMaterial = fallback.get(materialKey(item));
          if (byId && byMaterial?.length)
            conflict(byMaterial, [item], '分录与订单物料不符');
          else unmatched.push({ ...item, match: '取数范围内无对应订单' });
        }
        continue;
      }
      const first = candidates[0];
      if (
        (byId && candidates.length !== 1) ||
        !first.supplier ||
        candidates.some(
          (line) =>
            line.supplier !== first.supplier || line.unit !== first.unit,
        )
      ) {
        conflict(candidates, items, '订单分录、供应商或单位不唯一');
        continue;
      }
      const accepted: ArrivalReceipt[] = [];
      for (const receipt of items.sort(byDate)) {
        if (
          byId &&
          ((receipt.billNo &&
            first.billNo &&
            receipt.billNo !== first.billNo) ||
            (receipt.materialNumber &&
              first.materialNumber &&
              receipt.materialNumber !== first.materialNumber))
        ) {
          conflict(
            [...candidates, ...(fallback.get(materialKey(receipt)) ?? [])],
            [receipt],
            '分录与订单物料不符',
          );
          continue;
        }
        if (
          (receipt.supplierNumber &&
            first.supplierNumber &&
            receipt.supplierNumber !== first.supplierNumber) ||
          (receipt.orgId && first.orgId && receipt.orgId !== first.orgId)
        ) {
          conflict(candidates, [receipt], '供应商编码或组织不符');
          continue;
        }
        if (receipt.unit !== first.unit && (receipt.unit || first.unit)) {
          if (
            first.unit &&
            receipt.purchaseUnit === first.unit &&
            receipt.purchaseQty != null &&
            Number.isFinite(receipt.purchaseQty)
          ) {
            accepted.push({
              ...receipt,
              qty: receipt.purchaseQty,
              unit: first.unit,
            });
          } else {
            conflict(candidates, [receipt], '计量单位不符');
            continue;
          }
        } else accepted.push(receipt);
        add(bySupplier, first.supplier, receipt);
      }
      if (byId && source) {
        const events = confirmedReturns(
          first,
          source,
          accepted,
          replenishments.get(first.entryId) ?? [],
        );
        adjustments.push(...events);
        accepted.push(...events);
      }
      const positive: ArrivalReceipt[] = [];
      for (const receipt of accepted.sort(byDate)) {
        if (receipt.qty > 0) {
          positive.push({ ...receipt });
          continue;
        }
        // 退货只冲减该日及此前已发生的收货，不抵扣未来的补货。
        let returned = -receipt.qty;
        while (returned > 0 && positive.length) {
          const last = positive[positive.length - 1];
          const qty = Math.min(last.qty, returned);
          if (last.amount != null) last.amount *= (last.qty - qty) / last.qty;
          last.qty -= qty;
          returned -= qty;
          if (!last.qty) positive.pop();
        }
        if (returned > 0)
          conflict(
            candidates,
            [{ ...receipt, qty: -returned, amount: null }],
            '退货超过此前可冲减数量',
          );
      }
      if (candidates.length > 1) candidates.sort(compare);
      let cursor = 0;
      for (const receipt of positive) {
        let qty = receipt.qty;
        while (qty > 0 && cursor < candidates.length) {
          const line = candidates[cursor];
          const remaining = available.get(line) ?? 0;
          if (remaining <= 0) {
            cursor++;
            continue;
          }
          const take = Math.min(qty, remaining);
          const share =
            receipt.amount == null
              ? null
              : (receipt.amount * take) / receipt.qty;
          add(byLine, line, {
            ...receipt,
            qty: take,
            amount: share,
            match: byId
              ? '分录内码'
              : candidates.length === 1
                ? '订单与物料'
                : '交期顺序分摊',
          });
          available.set(line, remaining - take);
          qty -= take;
        }
        excess += qty;
        if (qty > 0) {
          if (candidates.length === 1)
            excessByLine.set(first, (excessByLine.get(first) ?? 0) + qty);
          const unit = receipt.unit || first.unit || '单位未提供';
          excessByUnit.set(unit, (excessByUnit.get(unit) ?? 0) + qty);
        }
      }
    }
  }
  distribute(precise, exact, true);
  distribute(loose, fallback, false);
  for (const list of byLine.values()) if (list.length > 1) list.sort(byDate);
  if (source)
    for (const [line, remaining] of available) {
      const target = cumulativeQuantity(line, source);
      // 履约量封顶，但核对订单累计量时必须计入能精确归属的超收部分。
      const actual = line.orderQty - remaining + (excessByLine.get(line) ?? 0);
      if (target == null || sameQuantity(target, actual)) continue;
      const reason =
        source === 'receive' && (line.stockInQty ?? 0) > 0 && !actual
          ? '已入库但缺少对应收料，需核实直入库或退回'
          : (line.mrbQty ?? 0) > 0
            ? '退补料与订单累计量未对平'
            : '跨期或缺少来源分录';
      differences.push({ line, actual, target, reason });
    }
  return {
    nonPurchase,
    adjustments,
    differences,
    byLine,
    bySupplier,
    unmatched,
    excess,
    excessByUnit,
    ambiguous,
    conflicts,
  };
}
