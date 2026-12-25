import { billKey } from './instockLedger';
import { pendingQuantity, type Replenishment } from './replenishment';
import type { SupplierIdentity } from './sourceFields';
import { assignReceipts, type ReceiptAllocation } from './receiptAllocation';
const names = new Intl.Collator('zh');
export interface PurchaseLine extends SupplierIdentity {
  billId?: string;
  currency?: string;
  specification?: string;
  /** 冻结、终止单独标记，历史金额仍包含正常关闭订单。 */
  halted?: boolean;
  stockInQty?: number;
  remainingStockQty?: number;
  remainingReceiveQty?: number;
  mrbQty?: number;
  unit?: string;
  supplier: string;
  billNo: string;
  entryId: string;
  materialNumber: string;
  materialName: string;
  orderQty: number;
  deliveryDate: string;
  excluded: boolean;
  /** 关闭状态（FCloseStatus）为「已关闭」，逾期未到列表不再显示。 */
  closed: boolean;
  amount?: number | null;
  orderDate?: string;
  /** 订单行上的累计收货数量（FReceiveQty），用于筛选；及时率按到货单据日期计算。 */
  receivedQty?: number;
}

export interface ArrivalReceipt extends SupplierIdentity {
  supplier?: string;
  billId?: string;
  currency?: string;
  sourceType?: string;
  purchaseQty?: number;
  purchaseUnit?: string;
  inspectionRequired?: boolean;
  inspectedQty?: number;
  /** 补料事件只冲减对应交付数量，不调整入库原单金额。 */
  replenishment?: boolean;
  receiptNo?: string;
  receiptEntry?: string;
  unit?: string;
  match?: string;
  entryId: string;
  billNo: string;
  materialNumber: string;
  date: string;
  qty: number;
  amount?: number | null;
}

/** 实际到货日期取数的单据来源。 */
export type ArrivalSource = 'receive' | 'instock';

export interface TimelinessDetail {
  mature: boolean;
  match?: string;
  receiptNo?: string;
  receiptEntry?: string;
  unit?: string;
  supplier: string;
  billNo: string;
  entryId: string;
  materialNumber: string;
  materialName: string;
  orderQty: number;
  deliveryDate: string;
  month: string;
  actualDate: string;
  onTimeQty: number;
  lateQty: number;
  pendingQty: number;
  overdueQty: number;
  undeliveredQty: number;
  delayDays: number | null;
}

export interface SupplierTimeliness {
  supplier: string;
  dueQty: number;
  matureQty: number;
  matureOnTimeQty: number;
  matureLines: number;
  progress: number | null;
  onTimeQty: number;
  lateQty: number;
  pendingQty: number;
  overdueQty: number;
  undeliveredQty: number;
  rate: number | null;
  averageDelayDays: number | null;
}

export interface MonthRateCell {
  month: string;
  rate: number | null;
}

export interface SupplierMonthRate {
  supplier: string;
  months: MonthRateCell[];
}

export interface LateBar {
  name: string;
  lateQty: number;
  pendingQty: number;
  overdueQty: number;
  undeliveredQty: number;
}

export interface MonthBar {
  month: string;
  onTimeQty: number;
  lateQty: number;
  pendingQty: number;
  overdueQty: number;
  undeliveredQty: number;
}

export interface OverdueLine {
  basis?: string;
  billId?: string;
  currency?: string;
  unit?: string;
  entryId: string;
  amount: number | null;
  supplier: string;
  billNo: string;
  materialNumber: string;
  materialName: string;
  deliveryDate: string;
  orderQty: number;
  overdueQty: number;
  undeliveredQty: number;
  delayDays: number | null;
}

export interface TimelinessEvaluation {
  allocation: ReceiptAllocation;
  suppliers: SupplierTimeliness[];
  monthRates: SupplierMonthRate[];
  details: TimelinessDetail[];
  overdue: OverdueLine[];
  lateBars: LateBar[];
  monthBars: MonthBar[];
}

const DAY = 86_400_000;

interface AllocatedLine {
  mature: boolean;
  line: PurchaseLine;
  month: string;
  onTimeQty: number;
  lateQty: number;
  pendingQty: number;
  overdueQty: number;
  delayWeight: number;
  details: TimelinessDetail[];
}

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

function formatUtc(utc: number): string {
  const date = new Date(utc);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(value: string, days: number): string | null {
  const utc = parseDay(value);
  if (utc == null) {
    return null;
  }
  return formatUtc(utc + days * DAY);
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

function graceDaysOf(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function ratio(part: number, total: number): number | null {
  if (total === 0) {
    return null;
  }
  return part / total;
}

function inScope(line: PurchaseLine, supplier: string, month: string): boolean {
  if (supplier && line.supplier !== supplier) {
    return false;
  }
  if (month && monthOf(line.deliveryDate) !== month) {
    return false;
  }
  return (
    !line.halted && monthOf(line.deliveryDate) != null && line.orderQty > 0
  );
}

function allocate(
  line: PurchaseLine,
  receipts: ArrivalReceipt[],
  graceDays: number,
  today: string,
): AllocatedLine | null {
  const month = monthOf(line.deliveryDate);
  const deadline = addDays(line.deliveryDate, graceDays);
  if (!month || !deadline) {
    return null;
  }
  let remaining = line.orderQty;
  let onTimeQty = 0;
  let lateQty = 0;
  let delayWeight = 0;
  const details: TimelinessDetail[] = [];
  const base = {
    mature: today > deadline,
    supplier: line.supplier,
    billNo: line.billNo,
    entryId: line.entryId,
    materialNumber: line.materialNumber,
    materialName: line.materialName,
    orderQty: line.orderQty,
    deliveryDate: line.deliveryDate,
    unit: line.unit,
    month,
  };
  for (const receipt of receipts) {
    if (remaining <= 0) {
      break;
    }
    const take = Math.min(receipt.qty, remaining);
    if (take <= 0) {
      continue;
    }
    if (receipt.date <= deadline) {
      onTimeQty += take;
      details.push({
        ...base,
        actualDate: receipt.date,
        match: receipt.match,
        receiptNo: receipt.receiptNo,
        receiptEntry: receipt.receiptEntry,
        onTimeQty: take,
        lateQty: 0,
        pendingQty: 0,
        overdueQty: 0,
        undeliveredQty: 0,
        delayDays: null,
      });
    } else {
      const delayDays = daysBetween(line.deliveryDate, receipt.date) ?? 0;
      lateQty += take;
      delayWeight += delayDays * take;
      details.push({
        ...base,
        actualDate: receipt.date,
        match: receipt.match,
        receiptNo: receipt.receiptNo,
        receiptEntry: receipt.receiptEntry,
        onTimeQty: 0,
        lateQty: take,
        pendingQty: 0,
        overdueQty: 0,
        undeliveredQty: 0,
        delayDays,
      });
    }
    remaining -= take;
  }
  let pendingQty = 0;
  let overdueQty = 0;
  if (remaining > 0) {
    if (today <= deadline) {
      pendingQty = remaining;
    } else {
      overdueQty = remaining;
    }
    const delayDays =
      today > deadline ? daysBetween(line.deliveryDate, today) : null;
    if (delayDays != null) {
      delayWeight += delayDays * overdueQty;
    }
    details.push({
      ...base,
      actualDate: '',
      ...(line.closed || line.excluded
        ? { match: line.closed ? '已关单，历史未交' : '业务关闭，历史未交' }
        : {}),
      onTimeQty: 0,
      lateQty: 0,
      pendingQty,
      overdueQty,
      undeliveredQty: remaining,
      delayDays,
    });
  }
  return {
    mature: today > deadline,
    line,
    month,
    onTimeQty,
    lateQty,
    pendingQty,
    overdueQty,
    delayWeight,
    details,
  };
}

function compareSuppliers(
  left: SupplierTimeliness,
  right: SupplierTimeliness,
): number {
  if (left.lateQty !== right.lateQty) {
    return right.lateQty - left.lateQty;
  }
  if (left.undeliveredQty !== right.undeliveredQty) {
    return right.undeliveredQty - left.undeliveredQty;
  }
  return names.compare(left.supplier, right.supplier);
}

function compareDetails(
  left: TimelinessDetail,
  right: TimelinessDetail,
): number {
  const leftProblem =
    left.lateQty > 0 || left.overdueQty > 0 || left.pendingQty > 0 ? 0 : 1;
  const rightProblem =
    right.lateQty > 0 || right.overdueQty > 0 || right.pendingQty > 0 ? 0 : 1;
  if (leftProblem !== rightProblem) {
    return leftProblem - rightProblem;
  }
  const leftDelay = left.delayDays ?? -1;
  const rightDelay = right.delayDays ?? -1;
  if (leftDelay !== rightDelay) {
    return rightDelay - leftDelay;
  }
  if (left.overdueQty !== right.overdueQty) {
    return right.overdueQty - left.overdueQty;
  }
  const bySupplier = names.compare(left.supplier, right.supplier);
  if (bySupplier !== 0) {
    return bySupplier;
  }
  const byBill = left.billNo.localeCompare(right.billNo);
  if (byBill !== 0) {
    return byBill;
  }
  return left.actualDate.localeCompare(right.actualDate);
}

export function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value && Math.abs(value) < 1e-9)
    return value > 0 ? '<0.000000001' : '>-0.000000001';
  return String(Number(value.toFixed(9)));
}

export function formatDelay(days: number | null): string {
  if (days == null || !Number.isFinite(days)) {
    return '—';
  }
  return days.toFixed(1);
}

/** 催办只取仍然有效且已过宽限的订单，和历史交付率分开判断。 */
function currentShortage(
  line: PurchaseLine,
  source: ArrivalSource,
  mature: boolean,
  byEvents: number,
) {
  if (
    !mature ||
    line.closed ||
    line.excluded ||
    line.halted ||
    !(line.orderQty > 0)
  )
    return;
  const pending = pendingQuantity(line, source, byEvents);
  if (pending.qty > 0) return pending;
}

export function followUpTotals(
  lines: PurchaseLine[],
  allocation: ReceiptAllocation,
  source: ArrivalSource,
  today: string,
  graceDays: number,
) {
  const bills = new Set<string>();
  const byUnit = new Map<string, number>();
  let count = 0;
  for (const line of lines) {
    const deadline = addDays(line.deliveryDate, graceDaysOf(graceDays));
    if (!deadline || today <= deadline) continue;
    const delivered = (allocation.byLine.get(line) ?? []).reduce(
      (sum, event) => sum + event.qty,
      0,
    );
    const pending = currentShortage(
      line,
      source,
      true,
      line.orderQty - delivered,
    );
    if (!pending) continue;
    const id = billKey(line, line.billNo);
    if (id) bills.add(id);
    count++;
    const unit = line.unit || '单位未提供';
    byUnit.set(unit, (byUnit.get(unit) ?? 0) + pending.qty);
  }
  return { bills: bills.size, lines: count, byUnit };
}

export function evaluateTimeliness(input: {
  lines: PurchaseLine[];
  allocation?: ReceiptAllocation;
  source?: ArrivalSource;
  returns?: Replenishment[];
  receipts: ArrivalReceipt[];
  graceDays: number;
  today: string;
  supplier?: string;
  month?: string;
  months?: string[];
}): TimelinessEvaluation {
  const graceDays = graceDaysOf(input.graceDays);
  const supplier = input.supplier ?? '';
  const month = input.month ?? '';
  const allocation =
    input.allocation ??
    assignReceipts(
      input.lines,
      input.receipts,
      input.today,
      input.source ?? 'instock',
      input.returns,
    );
  const scoped = input.lines.filter((line) => inScope(line, supplier, month));
  const allocated = scoped.flatMap((line) => {
    const row = allocate(
      line,
      allocation.byLine.get(line) ?? [],
      graceDays,
      input.today,
    );
    return row ? [row] : [];
  });

  const bySupplier = new Map<string, AllocatedLine[]>();
  for (const row of allocated) {
    const current = bySupplier.get(row.line.supplier) ?? [];
    current.push(row);
    bySupplier.set(row.line.supplier, current);
  }
  const suppliers = [...bySupplier.entries()]
    .map(([name, rows]) => {
      const dueQty = rows.reduce((sum, row) => sum + row.line.orderQty, 0);
      const mature = rows.filter((row) => row.mature);
      const matureQty = mature.reduce((sum, row) => sum + row.line.orderQty, 0);
      const matureOnTimeQty = mature.reduce(
        (sum, row) => sum + row.onTimeQty,
        0,
      );
      const onTimeQty = rows.reduce((sum, row) => sum + row.onTimeQty, 0);
      const lateQty = rows.reduce((sum, row) => sum + row.lateQty, 0);
      const pendingQty = rows.reduce((sum, row) => sum + row.pendingQty, 0);
      const overdueQty = rows.reduce((sum, row) => sum + row.overdueQty, 0);
      const delayWeight = rows.reduce((sum, row) => sum + row.delayWeight, 0);
      const delayedQty = lateQty + overdueQty;
      return {
        supplier: name,
        dueQty,
        onTimeQty,
        lateQty,
        pendingQty,
        overdueQty,
        undeliveredQty: pendingQty + overdueQty,
        matureQty,
        matureOnTimeQty,
        matureLines: mature.length,
        progress: ratio(onTimeQty, dueQty),
        rate: ratio(matureOnTimeQty, matureQty),
        averageDelayDays: delayedQty === 0 ? null : delayWeight / delayedQty,
      };
    })
    .sort(compareSuppliers);

  const months =
    input.months ?? [...new Set(allocated.map((row) => row.month))].sort();
  const monthRates = suppliers.map((row) => ({
    supplier: row.supplier,
    months: months.map((item) => {
      const rows = (bySupplier.get(row.supplier) ?? []).filter(
        (allocatedRow) => allocatedRow.mature && allocatedRow.month === item,
      );
      const dueQty = rows.reduce(
        (sum, allocatedRow) => sum + allocatedRow.line.orderQty,
        0,
      );
      const onTimeQty = rows.reduce(
        (sum, allocatedRow) => sum + allocatedRow.onTimeQty,
        0,
      );
      return { month: item, rate: ratio(onTimeQty, dueQty) };
    }),
  }));

  const details = allocated.flatMap((row) => row.details).sort(compareDetails);
  const overdue = allocated
    .flatMap((row) => {
      const pending = currentShortage(
        row.line,
        input.source ?? 'instock',
        row.mature,
        row.overdueQty,
      );
      return pending
        ? [{ ...row, overdueQty: pending.qty, basis: pending.basis }]
        : [];
    })
    .map((row) => ({
      basis: row.basis,
      billId: row.line.billId,
      currency: row.line.currency,
      supplier: row.line.supplier,
      billNo: row.line.billNo,
      entryId: row.line.entryId,
      unit: row.line.unit,
      amount:
        row.line.amount != null && row.line.orderQty > 0
          ? (row.line.amount * row.overdueQty) / row.line.orderQty
          : null,
      materialNumber: row.line.materialNumber,
      materialName: row.line.materialName,
      deliveryDate: row.line.deliveryDate,
      orderQty: row.line.orderQty,
      overdueQty: row.overdueQty,
      undeliveredQty: row.overdueQty,
      delayDays: daysBetween(row.line.deliveryDate, input.today),
    }))
    .sort((left, right) => {
      const byDate = left.deliveryDate.localeCompare(right.deliveryDate);
      if (byDate !== 0) {
        return byDate;
      }
      const bySupplier = names.compare(left.supplier, right.supplier);
      if (bySupplier !== 0) {
        return bySupplier;
      }
      return left.billNo.localeCompare(right.billNo);
    });

  return {
    allocation,
    suppliers,
    monthRates,
    details,
    overdue,
    lateBars: suppliers
      .filter(
        (row) => row.lateQty > 0 || row.pendingQty > 0 || row.overdueQty > 0,
      )
      .map((row) => ({
        name: row.supplier,
        lateQty: row.lateQty,
        pendingQty: row.pendingQty,
        overdueQty: row.overdueQty,
        undeliveredQty: row.undeliveredQty,
      })),
    monthBars: months.map((item) => {
      const rows = allocated.filter((row) => row.month === item);
      const pendingQty = rows.reduce((sum, row) => sum + row.pendingQty, 0);
      const overdueQty = rows.reduce((sum, row) => sum + row.overdueQty, 0);
      return {
        month: item,
        onTimeQty: rows.reduce((sum, row) => sum + row.onTimeQty, 0),
        lateQty: rows.reduce((sum, row) => sum + row.lateQty, 0),
        pendingQty,
        overdueQty,
        undeliveredQty: pendingQty + overdueQty,
      };
    }),
  };
}
