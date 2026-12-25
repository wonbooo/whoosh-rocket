import { matchSupplier, monthInRange, type InspectLine } from './aggregate';
import type { PanelFilter } from './panelFilter';
import type { ArrivalReceipt } from './timeliness';

export function inspectionSummary(lines: InspectLine[], filter: PanelFilter) {
  const byUnit = new Map<
    string,
    {
      unit: string;
      lines: number;
      quantity: number;
      qualified: number;
      events: number;
    }
  >();
  for (const line of lines) {
    if (
      !matchSupplier(line.supplier, filter.supplier, filter.supplierOp) ||
      !monthInRange(line.month, filter.monthFrom, filter.monthTo)
    )
      continue;
    const unit = line.unit || '单位未提供';
    const row = byUnit.get(unit) ?? {
      unit,
      lines: 0,
      quantity: 0,
      qualified: 0,
      events: 0,
    };
    row.lines++;
    row.quantity += line.arrivalQty;
    row.qualified += line.qualifiedQty;
    if (line.arrivalQty > line.qualifiedQty) row.events++;
    byUnit.set(unit, row);
  }
  return [...byUnit.values()].sort(
    (a, b) =>
      b.events - a.events ||
      b.lines - a.lines ||
      a.unit.localeCompare(b.unit, 'zh'),
  );
}

/** 收料单的标记和数量只能说明覆盖情况。检验单日与收料日可能跨月。 */
export function receiptCoverage(
  lines: ArrivalReceipt[],
  filter: PanelFilter,
  day: string,
  months: string[],
) {
  const active = new Set(
    months.filter((m) => monthInRange(m, filter.monthFrom, filter.monthTo)),
  );
  let marked = 0,
    unmarked = 0,
    unknown = 0,
    pending = 0,
    missingQuantity = 0;
  for (const line of lines) {
    if (
      line.date > day ||
      !active.has(line.date.slice(0, 7)) ||
      line.replenishment ||
      !matchSupplier(line.supplier ?? '', filter.supplier, filter.supplierOp)
    )
      continue;
    if (line.inspectionRequired === undefined) unknown++;
    else if (!line.inspectionRequired) unmarked++;
    else {
      marked++;
      if (line.inspectedQty == null) missingQuantity++;
      else if (line.qty - line.inspectedQty > 1e-7) pending++;
    }
  }
  return {
    total: marked + unmarked + unknown,
    marked,
    unmarked,
    unknown,
    pending,
    missingQuantity,
  };
}
