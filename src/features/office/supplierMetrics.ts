import { businessDay } from '@/lib/businessDate';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { loadInspectLines } from '../supplier/load';
import { loadArrivalSources } from '../supplier/loadTimeliness';
import { buildPortraits } from '../supplier/portrait';
import { scoreSuppliers } from '../supplier/scorecard';
import { addMonths, monthRange } from '../insights/dates';
export async function supplierScores(
  signal: AbortSignal,
  month?: string,
  source: 'instock' | 'receive' = 'instock',
  grace = 2,
) {
  const org = useKingdeeStore.getState().orgId;
  if (!org) throw new Error('请连接金蝶，确认采购组织');
  const scope = { role: 'purchase' as const, id: org },
    day = businessDay(),
    date = new Date(day + 'T12:00:00');
  const [inspect, sources] = await Promise.all([
    loadInspectLines(date, signal, scope),
    loadArrivalSources(date, signal, scope),
  ]);
  signal.throwIfAborted();
  const months = monthRange({ from: addMonths(day, -5), to: day });
  if (month && !months.includes(month))
    throw new Error('供应商月报可查最近六个月');
  const portraits = buildPortraits({
    ...sources,
    inspect,
    receipts: sources.receive,
    today: day,
    months,
    monthFrom: month,
    monthTo: month,
    timelinessSource: source,
    graceDays: grace,
    missingSource: sources.incomplete,
  });
  const scores = scoreSuppliers(portraits);
  const map = new Map<string, typeof scores>();
  for (const score of scores) {
    const code = score.supplier.match(/ · ([^·]+) \/ (\d+)$/);
    if (code && code[2] === String(org))
      map.set(code[1], [...(map.get(code[1]) ?? []), score]);
  }
  const byCode = new Map<string, (typeof scores)[number]>();
  for (const [code, items] of map)
    if (items.length === 1) byCode.set(code, items[0]);
  return {
    scores,
    byCode,
    notices: [
      ...(sources.notices ?? []),
      ...(sources.incomplete ? ['来源不完整，评分与及时率请先核对来源'] : []),
    ],
  };
}
