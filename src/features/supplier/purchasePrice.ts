import type { PurchaseLine } from './timeliness';
export interface PriceComparison {
  priceChange: number | null;
  priceCoverage: number | null;
  priceItems: number;
  priceMonth?: string;
}
interface PriceRow {
  qty: number;
  amount: number;
}
function accumulate(
  map: Map<string, PriceRow>,
  key: string,
  line: PurchaseLine,
) {
  const v = map.get(key) ?? { qty: 0, amount: 0 };
  v.qty += line.orderQty;
  v.amount += line.amount ?? 0;
  map.set(key, v);
}
/** 用最近采购月的同一篮子数量，分别按该月单价、此前采购加权单价计价。 */
export function comparePrices(lines: PurchaseLine[]): PriceComparison {
  const none = { priceChange: null, priceCoverage: null, priceItems: 0 };
  const usable = lines.filter(
    (l) => !!l.orderDate && l.orderQty > 0 && !l.halted,
  );
  // 不能用前一个有价格的月份冒充最新月，也不能把缺价行从覆盖率分母中删掉。
  if (
    usable.some(
      (l) =>
        !l.orgId ||
        !l.supplierNumber ||
        !l.materialNumber ||
        !l.unit ||
        !l.currency ||
        l.amount == null ||
        !Number.isFinite(l.amount) ||
        l.amount <= 0,
    )
  )
    return none;
  const latest = usable
    .map((l) => l.orderDate!.slice(0, 7))
    .sort()
    .at(-1);
  if (!latest || new Set(usable.map((l) => l.currency)).size > 1) return none;
  const before = new Map<string, PriceRow>(),
    current = new Map<string, PriceRow>();
  for (const line of usable) {
    const key = JSON.stringify([
      line.orgId,
      line.supplierNumber,
      line.materialNumber,
      line.specification,
      line.unit,
      line.currency,
    ]);
    accumulate(
      line.orderDate!.slice(0, 7) === latest ? current : before,
      key,
      line,
    );
  }
  let base = 0,
    amount = 0,
    total = 0,
    priceItems = 0;
  for (const [key, row] of current) {
    total += row.amount;
    const prior = before.get(key);
    if (!prior) continue;
    priceItems++;
    base += (row.qty * prior.amount) / prior.qty;
    amount += row.amount;
  }
  return {
    priceMonth: latest,
    priceChange: base > 0 ? (amount - base) / base : null,
    priceItems,
    priceCoverage: total > 0 ? amount / total : null,
  };
}
