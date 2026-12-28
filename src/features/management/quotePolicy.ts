import type { VendorEvent } from './records';

// A replacement stays superseded even after the new price expires.
export function currentQuotes(events: VendorEvent[], day: string) {
  const tiers = new Map<string, VendorEvent[]>(),
    replaced = new Set<string>();
  for (const e of events) {
    if ((e.kind !== '报价' && e.kind !== '价格调整') || e.date > day) continue;
    const k = JSON.stringify([
      e.vendor,
      e.item,
      e.spec,
      e.unit,
      e.currency,
      e.qty,
    ]);
    const rows = tiers.get(k) ?? [];
    rows.push(e);
    tiers.set(k, rows);
    if (e.kind === '价格调整' && e.reference)
      replaced.add(JSON.stringify([e.vendor, e.reference]));
  }
  return [...tiers.values()].flatMap((rows) => {
    const latest = rows.reduce(
      (d, v) => (v.kind === '价格调整' && v.date > d ? v.date : d),
      '',
    );
    const active = rows.filter(
      (v) =>
        v.date >= latest &&
        v.until >= day &&
        !replaced.has(JSON.stringify([v.vendor, v.ref])),
    );
    const costs = new Map<string, Set<string>>();
    for (const v of active) {
      const values = costs.get(v.date) ?? new Set<string>();
      values.add(JSON.stringify([v.price, v.freight, v.lead]));
      costs.set(v.date, values);
    }
    return active.map((v) => ({ v, conflict: costs.get(v.date)!.size > 1 }));
  });
}
