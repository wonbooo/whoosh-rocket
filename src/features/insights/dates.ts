import { toYmd } from '@/lib/businessDate';
import { catalog, type InsightSettings } from './registry';
export interface Range {
  from: string;
  to: string;
}
export function iso(day: string) {
  const m = day.match(/^(\d{4})[-/](\d\d?)[-/](\d\d?)(?:[ T].*)?$/);
  if (!m) throw new Error('日期无效，请核对日期字段');
  return toYmd(+m[1], +m[2], +m[3]).replaceAll('/', '-');
}
export function move(day: string, n: number) {
  return new Date(Date.parse(iso(day) + 'T00:00:00Z') + n * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function distance(a: string, b: string) {
  return Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
}
export function addMonths(day: string, n: number) {
  const [y, m, d] = iso(day).split('-').map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + n - 1, Math.min(d, last)))
    .toISOString()
    .slice(0, 10);
}
export function rangeFor(o: InsightSettings, today: string): Range {
  const start = today.slice(0, 7) + '-01',
    cadence = catalog[o.id].cadence;
  if (cadence === 'live') return { from: today, to: today };
  if (o.period === 'custom') {
    if (!o.start || !o.end || iso(o.start) > iso(o.end))
      throw new Error('请填写有效起止日期');
    return { from: o.start, to: o.end };
  }
  if (cadence === 'future') {
    const from = move(today, o.offset ?? 0);
    if (o.basis === 'overdue')
      return { from: '1900-01-01', to: move(today, -1) };
    return {
      from: o.basis === 'all' ? '1900-01-01' : from,
      to: move(from, (o.days ?? 7) - 1),
    };
  }
  const m = Number(today.slice(5, 7));
  const starts = {
    today,
    week: move(today, -((new Date(today).getUTCDay() + 6) % 7)),
    month: start,
    quarter: addMonths(start, -((m - 1) % 3)),
    half: addMonths(start, -5),
    year: today.slice(0, 4) + '-01-01',
  };
  return { from: starts[o.period ?? 'half'], to: today };
}
export function previousRange(r: Range, year = false): Range {
  if (year) return { from: addMonths(r.from, -12), to: addMonths(r.to, -12) };
  if (r.from.endsWith('-01') && r.to.slice(0, 7) === r.from.slice(0, 7))
    return {
      from: addMonths(r.from, -1),
      to: move(r.to, 1).endsWith('-01')
        ? move(r.from, -1)
        : addMonths(r.to, -1),
    };
  const n = distance(r.to, r.from) + 1;
  return { from: move(r.from, -n), to: move(r.to, -n) };
}
export function monthRange(r: Range) {
  const out: string[] = [];
  let m = r.from.slice(0, 7) + '-01';
  while (m <= r.to) {
    out.push(m.slice(0, 7));
    m = addMonths(m, 1);
  }
  return out;
}
