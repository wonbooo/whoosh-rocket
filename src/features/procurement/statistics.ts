import { stageLabels, verifiedItem, type OrderBatch } from '../orders/batches';
import { orderDate } from '../orders/types';
import type { AggregatedRow } from '../analysis/model';
import { dayText, money, round, shift } from './model';
import { calcPrice, localCurrency } from './pricing';
import { ticketRow } from './ticket';
export const periods = ['日', '周', '月'] as const;
export type Period = (typeof periods)[number];
const bucket = (v: string, p: Period) =>
  p === '日'
    ? v
    : p === '月'
      ? v.slice(0, 7)
      : shift(v, -((new Date(v + 'T00:00:00Z').getUTCDay() + 6) % 7));
export function statistics(batches: OrderBatch[], period: Period) {
  const groups = batches.flatMap((b) =>
    b.items.map((i) => {
      const times = i.attempts.filter((a) => a.finishedAt);
      const attempts = i.attempts.filter(
        (a) =>
          a.action === 'create' &&
          (a.finishedAt || !a.message?.startsWith('已人工')),
      );
      return {
        b,
        i,
        verified: verifiedItem(i),
        attempts: attempts.length,
        failed: attempts.some(
          (a) => a.result === 'failed' || a.result === 'unknown',
        ),
        retried: attempts.length > 1,
        ms: times.length
          ? times.reduce(
              (n, t) =>
                n + Math.max(0, Date.parse(t.finishedAt!) - Date.parse(t.at)),
              0,
            )
          : undefined,
      };
    }),
  );
  const lines = groups.flatMap((g) => {
    const { b, i } = g,
      t = b.center;
    if (!g.verified) return [];
    return i.lines.map((v, index) => {
      const r = t ? ticketRow(t, v) : undefined;
      const source = t?.sources[v.sourceRow - 1];
      const refs = new Set(source?.map((k) => t!.reference[k]));
      const price = r ? calcPrice(r) : undefined;
      const avg = refs.size === 1 ? [...refs][0] : null;
      const counted = b.kind === 'purchase' && price != null;
      return {
        id: v.id,
        group: i.id,
        day: b.documentDate,
        period: bucket(b.documentDate, period),
        bill: i.bills[0].billNo,
        entry: i.entries?.[index],
        buyer: v.purchaser || '未指定',
        supplier: v.supplier,
        material: v.materialNumber,
        unit: v.unit || '单位待核',
        qty: v.qty,
        due: dayText(orderDate(v)),
        status: stageLabels[i.stage],
        currency: r?.currency && t ? localCurrency(t, r.currency) : '未计价',
        amount: counted ? price.amount : undefined,
        saved:
          counted && avg != null
            ? money(avg * v.qty - price.amount)
            : undefined,
      };
    });
  });
  const tried = groups.filter((g) => g.attempts);
  const sum = new Map<
    string,
    {
      period: string;
      buyer: string;
      unit: string;
      currency: string;
      qty: number;
      amount: number;
      unpriced: number;
      suppliers: Set<string>;
      bills: Set<string>;
      comparable: number;
      saved: number;
    }
  >();
  for (const v of lines) {
    const k = JSON.stringify([v.period, v.buyer, v.unit, v.currency]);
    const g = sum.get(k) ?? {
      period: v.period,
      buyer: v.buyer,
      unit: v.unit,
      currency: v.currency,
      qty: 0,
      amount: 0,
      unpriced: 0,
      suppliers: new Set<string>(),
      bills: new Set<string>(),
      comparable: 0,
      saved: 0,
    };
    g.qty = round(g.qty + v.qty);
    g.suppliers.add(v.supplier);
    g.bills.add(v.group);
    if (v.amount != null) g.amount = money(g.amount + v.amount);
    else g.unpriced++;
    if (v.saved != null) {
      g.comparable++;
      g.saved = money(g.saved + v.saved);
    }
    sum.set(k, g);
  }
  const buyers = Array.from(
    new Set(
      groups.flatMap((g) => g.i.lines.map((r) => r.purchaser || '未指定')),
    ),
  ).map((buyer) => {
    const mine = groups.filter((t) =>
      t.i.lines.some((r) => (r.purchaser || '未指定') === buyer),
    );
    const tried = mine.filter((g) => g.attempts),
      timed = mine.filter((v) => v.ms != null);
    return {
      buyer,
      count: mine.filter((g) => g.verified).length,
      lines: lines.filter((r) => r.buyer === buyer).length,
      tried: tried.length,
      failed: tried.filter((t) => t.failed).length,
      retried: tried.filter((t) => t.retried).length,
      ms: timed.length
        ? Math.round(timed.reduce((n, g) => n + g.ms!, 0) / timed.length)
        : undefined,
    };
  });
  return {
    lines,
    groups,
    tried: tried.length,
    failed: tried.filter((v) => v.failed).length,
    retried: tried.filter((v) => v.retried).length,
    suppliers: new Set(lines.map((r) => r.supplier)).size,
    verified: new Set(lines.map((r) => r.group)).size,
    buyers,
    summary: [...sum.values()].sort((a, b) => b.period.localeCompare(a.period)),
  };
}
export type Line = ReturnType<typeof statistics>['lines'][number];
export type Summary = ReturnType<typeof statistics>['summary'][number];
export function groupLines(rows: Line[], g: Summary) {
  return rows.filter(
    (r) =>
      r.buyer === g.buyer &&
      r.period === g.period &&
      r.currency === g.currency &&
      r.unit === g.unit,
  );
}
export const plots = [
  '供应商分布',
  '采购流向',
  '采购热力',
  '节省瀑布',
  '交期甘特',
] as const;
export type Plot = (typeof plots)[number];
export function seriesOf(
  rows: Line[],
  plot: Plot,
  currency: string,
): AggregatedRow[] {
  const totals = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (plot === '节省瀑布' && (r.currency !== currency || r.saved == null))
      continue;
    const dimension =
      plot === '采购流向'
        ? r.buyer
        : plot === '采购热力'
          ? r.period
          : r.supplier;
    const series =
      plot === '采购流向' ? r.supplier : plot === '采购热力' ? r.buyer : '';
    const val = plot === '节省瀑布' ? r.saved! : 1;
    const data = totals.get(dimension) ?? new Map<string, number>();
    data.set(series, money((data.get(series) ?? 0) + val));
    totals.set(dimension, data);
  }
  const values = Array.from(totals, ([dimension, data]) => ({
    dimension,
    series: Object.fromEntries(data),
    value: money([...data.values()].reduce((a, b) => a + b, 0)),
  }));
  return values.sort((a, b) =>
    plot === '采购热力'
      ? a.dimension.localeCompare(b.dimension)
      : Math.abs(b.value) - Math.abs(a.value),
  );
}
