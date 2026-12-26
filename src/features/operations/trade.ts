import { distance, move } from '../insights/dates';
import { fmt, group, key, sum, vendorLabel } from '../insights/lines';
import { type Book, type Row, round, sku, tradingId } from './model';
import { pointLabel } from './inventory';
export type TradeOptions = {
  period: number;
  previous: number;
  change: number;
  quality: number;
  drop: number;
  returns: number;
  grace: number;
};
export const tradeDefaults: TradeOptions = {
  period: 30,
  previous: 90,
  change: 8,
  quality: 95,
  drop: 3,
  returns: 2,
  grace: 0,
};
export function tradeSettings(
  day: string,
  o: TradeOptions,
  pricesOnly = false,
) {
  const rows: (string | number)[][] = [
    ['本期', move(day, 1 - o.period) + ' 至 ' + day],
    ['历史比价天数', o.previous],
    ['价格偏离阈值 %', o.change],
  ];
  if (!pricesOnly)
    rows.push(
      ['合格率下限 %', o.quality],
      ['合格率下降百分点', o.drop],
      ['退料次数', o.returns],
      ['逾期宽限天', o.grace],
    );
  return rows;
}
export function checkTrade(o: TradeOptions) {
  if (
    ![o.period, o.previous, o.grace, o.returns].every(Number.isInteger) ||
    o.period < 1 ||
    o.period > 366 ||
    o.previous < 1 ||
    o.previous > 730 ||
    o.grace < 0 ||
    o.grace > 365 ||
    o.returns < 1 ||
    o.returns > 999 ||
    ![o.change, o.quality, o.drop].every(Number.isFinite) ||
    o.change < 0 ||
    o.change > 10000 ||
    o.quality < 0 ||
    o.quality > 100 ||
    o.drop < 0 ||
    o.drop > 100
  )
    throw new Error('请核对日期窗口、价格涨跌幅、质量和退料阈值');
}

export type Comparison = {
  kind: string;
  reference?: number;
  delta?: number;
  pct?: number;
  impact?: number;
  flag: boolean;
  explanation: string;
  evidence: () => Row[];
};
export type PriceTest = {
  r: Row;
  actual: number;
  tests: Comparison[];
  flags: Comparison[];
  status: string;
  reason: string;
};
// 按成交日构造有效价格阶梯，同日所有分录共用，避免每个采购分录重复扫描整张报价表。
function dailyQuotes(rows: Row[], day: string, kind: string) {
  const tiers = new Map<number, Row[]>();
  for (const row of rows) {
    if (row.kind !== kind || row.date > day || row.due! < day) continue;
    const min = row.qty ?? 0,
      prices = tiers.get(min);
    if (!prices || row.date > prices[0].date) tiers.set(min, [row]);
    else if (row.date === prices[0].date) prices.push(row);
  }
  const sorted = Array.from(tiers).sort(([a], [b]) => a - b);
  let newest = '';
  const options = sorted.flatMap(([min, entries]) => {
    if (newest > entries[0].date) return [];
    newest = entries[0].date;
    const identical = entries.every((e) => e.price === entries[0].price);
    const ids =
      entries
        .slice(0, 6)
        .map((e) => e.transaction)
        .join('、') +
      (entries.length > 6 ? ' 等 ' + entries.length + ' 条' : '');
    return [
      {
        min,
        entries,
        price: identical ? entries[0].price : undefined,
        note: identical ? ids + ' · ' + min + ' 起' : '同档多价，待确认',
      },
    ];
  });
  return (qty: number) => {
    let a = 0,
      b = options.length;
    while (a < b) {
      const mid = (a + b) >>> 1;
      if (options[mid].min <= qty) a = mid + 1;
      else b = mid;
    }
    return a ? options[a - 1] : undefined;
  };
}
export function priceTests(data: Book, o: TradeOptions) {
  checkTrade(o);
  const results: PriceTest[] = [];
  const offers = group(data.tables.offers ?? [], tradingId);
  const start = move(data.day, 1 - o.period);
  for (const [id, series] of group(data.tables.orders ?? [], tradingId)) {
    const rows = series.slice().sort((a, b) => a.date.localeCompare(b.date));
    let l = 0,
      right = 0,
      value = 0,
      total = 0;
    const quotes = offers.get(id) ?? [];
    let quoteDay = '',
      availableQuotes: ReturnType<typeof dailyQuotes>[] = [];
    const kinds = ['报价', '合同'];
    for (const r of rows) {
      if (r.date < start || r.date > data.day) continue;
      const from = move(r.date, -o.previous);
      while (right < rows.length && rows[right].date < r.date) {
        value += rows[right].amount!;
        total += rows[right].qty!;
        right++;
      }
      while (l < right && rows[l].date < from) {
        value -= rows[l].amount!;
        total -= rows[l].qty!;
        l++;
      }
      const actual = round(r.amount! / r.qty!);
      const tests: Comparison[] = [];
      function compare(
        kind: string,
        reference: number | undefined,
        explanation: string,
        evidence: () => Row[],
      ) {
        if (
          reference == null ||
          !Number.isFinite(reference) ||
          reference <= 0
        ) {
          tests.push({ kind, explanation, evidence, flag: false });
          return;
        }
        const delta = round(actual - reference),
          pct = round((delta / reference) * 100);
        const impact = round(r.amount! - reference * r.qty!);
        const flag = Math.abs(pct) > 1e-9 && Math.abs(pct) + 1e-9 >= o.change;
        tests.push({
          kind,
          reference,
          delta,
          pct,
          impact,
          flag,
          explanation,
          evidence,
        });
      }
      const a = l,
        b = right;
      compare(
        '历史',
        a < b && total > 0 ? round(value / total) : undefined,
        a < b
          ? from + ' 至前一日 · ' + (b - a) + ' 条采购分录'
          : '无同品历史成交',
        () => rows.slice(a, b),
      );
      if (quoteDay !== r.date) {
        availableQuotes = kinds.map((kind) =>
          dailyQuotes(quotes, r.date, kind),
        );
        quoteDay = r.date;
      }
      kinds.forEach((kind, i) => {
        const available = availableQuotes[i](r.qty!);
        compare(
          kind,
          available?.price,
          available?.note ??
            (!data.tables.offers
              ? '未提供价格基准'
              : '无有效或满足起订量的' + kind),
          () => available?.entries ?? [],
        );
      });
      const flags = tests.filter((t) => t.flag);
      const available = tests.some((t) => t.reference != null);
      const conflict = tests.some((t) => t.explanation.includes('同档多价'));
      const status = flags.length
        ? '偏离'
        : conflict
          ? '基准冲突'
          : available
            ? '范围内'
            : '无可比价';
      const reason = flags
        .map(
          (t) => t.kind + ' ' + (t.pct! > 0 ? '+' : '') + fmt(t.pct, 2) + '%',
        )
        .join(' · ');
      results.push({ r, actual, tests, flags, status, reason });
    }
  }
  return results.sort(
    (a, b) =>
      b.flags.length - a.flags.length ||
      b.r.date.localeCompare(a.r.date) ||
      a.r.bill.localeCompare(b.r.bill),
  );
}

export const supplierId = (r: Row) => key(r.org, r.vendor);
export type Risk = {
  type: '交期' | '质量' | '退料' | '价格';
  subject: string;
  note: string;
  action: string;
  evidence: Row[];
};
export function diagnose(data: Book, o: TradeOptions) {
  checkTrade(o);
  const start = move(data.day, 1 - o.period),
    prior = move(start, -o.period);
  const period = (r: Row) => r.date >= start && r.date <= data.day;
  const prices = priceTests(data, o);
  const all = [
    ...prices.map((p) => p.r),
    ...(data.tables.inspections ?? []).filter(period),
    ...(data.tables.refunds ?? []).filter(period),
    ...(data.tables.delays ?? []),
  ];
  const partial =
    !data.tables.orders ||
    !data.tables.delays ||
    !data.tables.inspections ||
    !data.tables.refunds;
  const byOrders = group(prices, (p) => supplierId(p.r));
  const byLate = group(data.tables.delays ?? [], supplierId),
    byQuality = group(data.tables.inspections ?? [], supplierId),
    byReturn = group((data.tables.refunds ?? []).filter(period), supplierId);
  const reports = Array.from(group(all, supplierId), ([id, entries]) => {
    const r = entries[0],
      risks: Risk[] = [];
    const late = (byLate.get(id) ?? []).filter(
      (d) => d.due && d.qty! > 0 && distance(data.day, d.due) > o.grace,
    );
    if (late.length) {
      const days = late.reduce(
        (n, d) => Math.max(n, distance(data.day, d.due!)),
        0,
      );
      risks.push({
        type: '交期',
        subject: new Set(late.map((d) => d.fid)).size + ' 张订单仍待交付',
        note: late.length + ' 个未结分录 · 最长逾期 ' + days + ' 天',
        action: '逐条确认承诺交期和在途状态',
        evidence: late,
      });
    }
    let qualityCoverage = 0;
    for (const lines of group(byQuality.get(id) ?? [], sku).values()) {
      const current = lines.filter(period),
        before = lines.filter((t) => t.date >= prior && t.date < start);
      const rate = (g: Row[]) => {
        const total = sum(g, (x) => x.inspected!);
        return total > 0 ? (100 * sum(g, (x) => x.good!)) / total : undefined;
      };
      const cur = rate(current),
        prev = rate(before);
      if (cur == null) continue;
      qualityCoverage++;
      if (
        cur + 1e-9 < o.quality ||
        (prev != null && prev > cur && prev - cur + 1e-9 >= o.drop)
      ) {
        risks.push({
          type: '质量',
          subject: pointLabel(lines[0]),
          note:
            '本期合格率 ' +
            fmt(cur, 2) +
            '% · ' +
            (prev == null ? '上期无有效检验' : '上期 ' + fmt(prev, 2) + '%') +
            ' · ' +
            lines[0].unit,
          action: '核对不合格样本和改进措施',
          evidence: [...current, ...before],
        });
      }
    }
    for (const lines of group(byReturn.get(id) ?? [], sku).values()) {
      const count = new Set(lines.map((t) => t.fid)).size;
      if (count >= o.returns)
        risks.push({
          type: '退料',
          subject: pointLabel(lines[0]),
          note:
            count +
            ' 张不同退料单 · ' +
            fmt(
              sum(lines, (x) => x.qty!),
              6,
            ) +
            ' ' +
            lines[0].unit,
          action: '按物料核对退料原因，确认责任后跟进',
          evidence: lines,
        });
    }
    const comparable = byOrders.get(id) ?? [];
    for (const price of comparable) {
      if (!price.flags.length) continue;
      risks.push({
        type: '价格',
        subject: pointLabel(price.r),
        note: price.r.bill + ' · ' + price.reason,
        action: '复核单位、税率、折扣和合同约定',
        evidence: [price.r],
      });
    }
    const types = Array.from(new Set(risks.map((r) => r.type)));
    return {
      id,
      r,
      name: vendorLabel(r),
      risks,
      types,
      partial,
      qualityCoverage,
      comparable: comparable.filter((p) =>
        p.tests.some((t) => t.reference != null),
      ).length,
      late: late.length,
    };
  }).sort(
    (a, b) =>
      b.types.length - a.types.length ||
      b.risks.length - a.risks.length ||
      a.name.localeCompare(b.name, 'zh'),
  );
  return reports;
}

export type NodeKind = '供应商' | '物料' | '订单';
export type Node = {
  id: string;
  name: string;
  kind: NodeKind;
  rows: Row[];
  neighbors: Set<string>;
};
export type Edge = { id: string; from: string; to: string; rows: Row[] };
export function relationGraph(orders: Row[]) {
  const nodes = new Map<string, Node>(),
    edges = new Map<string, Edge>();
  const add = (kind: NodeKind, id: string, label: string, r: Row) => {
    const node = nodes.get(id) ?? {
      id,
      name: label,
      kind,
      rows: [],
      neighbors: new Set<string>(),
    };
    node.rows.push(r);
    nodes.set(id, node);
    return node;
  };
  const join = (a: Node, b: Node, r: Row) => {
    a.neighbors.add(b.id);
    b.neighbors.add(a.id);
    const id = key(a.id, b.id),
      edge = edges.get(id) ?? { id, from: a.id, to: b.id, rows: [] };
    edge.rows.push(r);
    edges.set(id, edge);
  };
  for (const r of orders) {
    const v = add('供应商', key('s', r.org, r.vendor), vendorLabel(r), r);
    const m = add('物料', key('m', sku(r)), pointLabel(r) + ' / ' + r.unit, r);
    const b = add('订单', key('b', r.org, r.fid), r.bill, r);
    join(v, m, r);
    join(m, b, r);
  }
  return { nodes, edges };
}
export function totalsByCurrency(rows: Row[]) {
  return Array.from(
    group(rows, (r) => key(r.org, r.currency)).values(),
    (g) => ({
      org: g[0].org,
      currency: g[0].currency,
      value: round(sum(g, (r) => r.amount!)),
    }),
  );
}
