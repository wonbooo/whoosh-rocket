import {
  matchSupplier,
  monthInRange,
  type InspectLine,
  type SupplierMatch,
} from '@/features/supplier/aggregate';
import {
  evaluateTimeliness,
  type ArrivalReceipt,
  type ArrivalSource,
  type PurchaseLine,
} from '@/features/supplier/timeliness';

import { billKey, instockLedger, ledgerAmount } from './instockLedger';
import { supplierDirectory } from './sourceFields';
import { comparePrices } from './purchasePrice';
import type { Replenishment } from './replenishment';
import { assignReceipts, type ReceiptAllocation } from './receiptAllocation';
export interface MonthRatePoint {
  month: string;
  rate: number | null;
  /** 月末交期也已过宽限，允许用于连续延误判断。 */
  settled?: boolean;
}

export interface SupplierPortrait {
  supplier: string;
  category: string | null;
  timeliness: number | null;
  quality: number | null;
  purchaseAmount: number | null;
  instockAmount: number | null;
  previousInstockAmount: number | null;
  purchaseOrderCount: number | null;
  instockOrderCount: number | null;
  deliveryDays: number | null;
  overdueLines: number;
  overdueQty: number | null;
  overdueByUnit?: { unit: string; qty: number }[];
  overdueAmount: number | null;
  monthTimeliness: MonthRatePoint[];
  priceChange: number | null;
  priceItems?: number;
  priceCoverage?: number | null;
  priceMonth?: string;
  progress?: number | null;
  currency?: string;
  purchaseCurrency?: string;
  mixedCurrencies?: boolean;
  directOnlyLines?: number;
  unqualifiedEvents?: number;
  balanceDifferences?: number;
  matureSamples?: number;
  missingAmounts?: number;
  missingPreviousAmounts?: number;
  missingSource?: boolean;
  inspectionSamples?: number;
  orderSamples?: number;
  mixedUnits?: boolean;
  unmatched?: number;
  traces?: ReturnType<typeof evaluateTimeliness>['details'];
}

const DAY = 86_400_000;

function parseDay(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

function daysBetween(from: string, to: string): number | null {
  const start = parseDay(from);
  const end = parseDay(to);
  if (start == null || end == null) {
    return null;
  }
  return Math.round((end - start) / DAY);
}

function monthOf(value: string): string | null {
  const match = /^(\d{4}-\d{2})-\d{2}/.exec(value.trim());
  return match?.[1] ?? null;
}

function shiftYear(month: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) {
    return null;
  }
  return `${Number(match[1]) - 1}-${match[2]}`;
}

function topName(pairs: Array<{ name: string; qty: number }>): string | null {
  const totals = new Map<string, number>();
  for (const pair of pairs) {
    const name = pair.name.trim();
    if (!name || !(pair.qty > 0)) {
      continue;
    }
    totals.set(name, (totals.get(name) ?? 0) + pair.qty);
  }
  const ranked = [...totals.entries()].sort((left, right) => {
    if (right[1] !== left[1]) {
      return right[1] - left[1];
    }
    return left[0].localeCompare(right[0], 'zh');
  });
  return ranked[0]?.[0] ?? null;
}

function leadDays(
  lines: PurchaseLine[],
  allocation: ReceiptAllocation,
): number | null {
  let weighted = 0;
  let weight = 0;
  for (const line of lines) {
    const orderDate = line.orderDate?.trim() ?? '';
    if (line.halted || !orderDate || !(line.orderQty > 0)) {
      continue;
    }
    let remaining = line.orderQty;
    const matched = allocation.byLine.get(line) ?? [];
    for (const receipt of matched) {
      const take = Math.min(receipt.qty, remaining);
      if (!(take > 0)) {
        continue;
      }
      const days = daysBetween(orderDate, receipt.date);
      if (days == null || days < 0) {
        remaining -= take;
        continue;
      }
      weighted += days * take;
      weight += take;
      remaining -= take;
    }
  }
  if (!(weight > 0)) {
    return null;
  }
  return weighted / weight;
}

export function prepareArrivalData(input: {
  lines: PurchaseLine[];
  referenceLines?: PurchaseLine[];
  returns?: Replenishment[];
  receipts: ArrivalReceipt[];
  instock: ArrivalReceipt[];
  today: string;
}) {
  const align = supplierDirectory(
    input.lines,
    input.instock,
    input.receipts,
    input.referenceLines ?? [],
  );
  const purchase = input.lines.map(align);
  const stockRows = input.instock.map(align);
  const receipts = input.receipts.map(align);
  const lines = [...purchase, ...(input.referenceLines ?? []).map(align)];
  const instock = assignReceipts(
    lines,
    stockRows,
    input.today,
    'instock',
    input.returns,
  );
  const receive = assignReceipts(
    lines,
    receipts,
    input.today,
    'receive',
    input.returns,
  );
  const ledger = instockLedger(stockRows, instock, input.today);
  return { instock, receive, ledger, align, purchase, receipts, stockRows };
}

export function buildPortraits(input: {
  prepared?: ReturnType<typeof prepareArrivalData>;
  inspect: InspectLine[];
  lines: PurchaseLine[];
  referenceLines?: PurchaseLine[];
  priceLines?: PurchaseLine[];
  returns?: Replenishment[];
  missingSource?: boolean;
  receipts: ArrivalReceipt[];
  instock: ArrivalReceipt[];
  timelinessSource?: ArrivalSource;
  monthFrom?: string;
  monthTo?: string;
  months: string[];
  today: string;
  graceDays: number;
  supplier?: string;
  supplierOp?: SupplierMatch;
}): SupplierPortrait[] {
  const monthFrom = input.monthFrom ?? '';
  const monthTo = input.monthTo ?? '';
  const supplier = input.supplier ?? '';
  const supplierOp = input.supplierOp ?? 'eq';
  const period = input.months.filter((month) =>
    monthInRange(month, monthFrom, monthTo),
  );
  const periodSet = new Set(period);
  const grace = Number.isFinite(input.graceDays)
    ? Math.max(0, Math.floor(input.graceDays))
    : 0;
  const today = parseDay(input.today);
  const settled = new Set(
    period.filter((month) => {
      const [year, number] = month.split('-').map(Number);
      return today != null && today >= Date.UTC(year, number, 1 + grace);
    }),
  );
  const previousSet = new Set(
    period.flatMap((month) => {
      const shifted = shiftYear(month);
      return shifted ? [shifted] : [];
    }),
  );
  const inSupplier = (name: string) =>
    matchSupplier(name, supplier, supplierOp);
  const {
    instock: instockAllocation,
    receive: receiveAllocation,
    ledger,
    align,
    purchase: ordersById,
  } = input.prepared ?? prepareArrivalData(input);
  const purchase = ordersById.filter((line) => inSupplier(line.supplier));
  const scoped = purchase.filter((line) => {
    const month = monthOf(line.deliveryDate);
    return (
      !line.halted && line.orderQty > 0 && month != null && periodSet.has(month)
    );
  });
  const inspect = input.inspect.map(align).filter((line) => {
    return inSupplier(line.supplier) && periodSet.has(line.month);
  });
  const allocation =
    input.timelinessSource === 'instock'
      ? instockAllocation
      : receiveAllocation;
  const evaluation = evaluateTimeliness({
    allocation,
    source: input.timelinessSource ?? 'receive',
    lines: scoped,
    receipts:
      input.timelinessSource === 'instock' ? input.instock : input.receipts,
    graceDays: input.graceDays,
    today: input.today,
    months: period,
  });
  const names = new Set<string>();
  function index<T extends { supplier: string }>(rows: T[]) {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      const list = map.get(row.supplier);
      if (list) list.push(row);
      else map.set(row.supplier, [row]);
    }
    return map;
  }
  const priced = index(
    (input.priceLines ?? ordersById)
      .map(align)
      .filter(
        (l) =>
          l.orderDate &&
          l.orderDate <= input.today &&
          periodSet.has(l.orderDate.slice(0, 7)),
      ),
  );
  const orders = index(scoped),
    inspections = index(inspect),
    unfulfilled = index(evaluation.overdue),
    traces = index(evaluation.details);
  const timedRows = new Map(
    evaluation.suppliers.map((row) => [row.supplier, row]),
  );
  const monthly = new Map(
    evaluation.monthRates.map((row) => [row.supplier, row]),
  );
  for (const line of scoped) {
    if (line.supplier) {
      names.add(line.supplier);
    }
  }
  for (const line of inspect) {
    if (line.supplier) {
      names.add(line.supplier);
    }
  }
  for (const [name, rows] of ledger.bySupplier) {
    if (inSupplier(name) && rows.some((r) => periodSet.has(r.date.slice(0, 7))))
      names.add(name);
  }
  const differences = new Set(
    [...instockAllocation.differences, ...receiveAllocation.differences].map(
      (d) => d.line,
    ),
  );
  const unassigned = ledger.unassigned.some(
    (r) => periodSet.has(r.date.slice(0, 7)) && r.amount !== 0,
  );
  const instockKnown = input.instock.length > 0;
  const portraits = [...names].map((name) => {
    const ownLines = orders.get(name) ?? [];
    const ownInspect = inspections.get(name) ?? [];
    const qualified = ownInspect.reduce(
      (sum, line) => sum + line.qualifiedQty,
      0,
    );
    const arrival = ownInspect.reduce((sum, line) => sum + line.arrivalQty, 0);
    const timed = timedRows.get(name);
    const monthRow = monthly.get(name);
    const purchaseAmount = ledgerAmount(ownLines);
    const bills = new Set(
      ownLines.map((l) => billKey(l, l.billNo)).filter(Boolean),
    );
    const received = ledger.bySupplier.get(name) ?? [];
    const ownInstock = received.filter((r) =>
      periodSet.has(r.date.slice(0, 7)),
    );
    const previousInstock = received.filter((r) =>
      previousSet.has(r.date.slice(0, 7)),
    );
    const instockBills = new Set(
      ownInstock.map((r) => billKey(r, r.receiptNo)),
    );
    const currencies = new Set(
      [...ownLines, ...ownInstock, ...previousInstock].map((l) => l.currency),
    );
    const mixedCurrencies = currencies.size > 1 || currencies.has('');
    const overdue = unfulfilled.get(name) ?? [];
    const mixedUnits = new Set(ownLines.map((l) => l.unit || '')).size > 1;
    const overdueUnits = new Map<string, number>();
    for (const r of overdue) {
      const unit = r.unit || '单位未提供';
      overdueUnits.set(unit, (overdueUnits.get(unit) ?? 0) + r.undeliveredQty);
    }
    const mixedKinds =
      new Set([...ownLines, ...ownInspect].map((r) => r.unit || '')).size > 1;
    const mixedInspections =
      new Set(ownInspect.map((l) => l.unit || '')).size > 1;
    return {
      supplier: name,
      progress: mixedUnits ? null : (timed?.progress ?? null),
      currency: mixedCurrencies ? undefined : [...currencies][0],
      mixedCurrencies,
      unqualifiedEvents: ownInspect.filter((l) => l.arrivalQty > l.qualifiedQty)
        .length,
      balanceDifferences: ownLines.filter((l) => differences.has(l)).length,
      directOnlyLines: ownInstock.filter((l) => ledger.directOnly.has(l))
        .length,
      matureSamples: timed?.matureLines ?? 0,
      missingAmounts: ownInstock.filter((r) => r.amount == null).length,
      missingPreviousAmounts: previousInstock.filter((r) => r.amount == null)
        .length,
      missingSource: unassigned || !!input.missingSource,
      inspectionSamples: ownInspect.filter((l) => l.arrivalQty > 0).length,
      orderSamples: ownLines.filter((l) => l.orderQty > 0).length,
      traces: traces.get(name) ?? [],
      mixedUnits: mixedUnits || mixedInspections,
      unmatched:
        (receiveAllocation.conflicts.get(name) ?? 0) +
        (instockAllocation.conflicts.get(name) ?? 0),
      category: mixedKinds
        ? null
        : topName([
            ...ownLines.map((line) => ({
              name: line.materialName,
              qty: line.orderQty,
            })),
            ...ownInspect.map((line) => ({
              name: line.materialName,
              qty: line.arrivalQty,
            })),
          ]),
      timeliness: mixedUnits ? null : (timed?.rate ?? null),
      quality: !mixedInspections && arrival > 0 ? qualified / arrival : null,
      purchaseAmount,
      purchaseCurrency:
        purchaseAmount == null ? undefined : ownLines[0].currency,
      instockAmount: ledgerAmount(ownInstock),
      previousInstockAmount: ledgerAmount(previousInstock),
      purchaseOrderCount: ownLines.length > 0 ? bills.size : null,
      instockOrderCount:
        instockKnown && !instockBills.has(undefined) ? instockBills.size : null,
      deliveryDays: mixedUnits ? null : leadDays(ownLines, receiveAllocation),
      overdueLines: overdue.length,
      overdueQty:
        overdueUnits.size > 1
          ? null
          : overdue.reduce((sum, row) => sum + row.undeliveredQty, 0),
      overdueByUnit: Array.from(overdueUnits, ([unit, qty]) => ({ unit, qty })),
      overdueAmount: ledgerAmount(overdue),
      monthTimeliness: period.map((month, i) => ({
        month,
        rate: mixedUnits ? null : (monthRow?.months[i]?.rate ?? null),
        settled: settled.has(month),
      })),
      ...comparePrices(priced.get(name) ?? []),
    };
  });
  portraits.sort((left, right) =>
    left.supplier.localeCompare(right.supplier, 'zh'),
  );
  return portraits;
}
