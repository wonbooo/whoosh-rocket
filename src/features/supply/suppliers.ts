import { money, round } from '../procurement/model';
import { activeBids } from './allocation';
import { daysBetween, by, sum, mean } from './planning';
import { tracking, performanceRate } from './business';
import { skuKey, type Entry } from './catalog';
import type { Book } from './records';
const avg = <T>(v: T[], fn: (r: T) => number | undefined) => {
  const a = v.map(fn).filter((x) => x != null);
  return a.length ? round(mean(a)) : undefined;
};
export const dimensions = [
  '来料质量',
  '交付及时',
  '价格竞争力',
  '售后',
  '交付稳定',
  '服务响应',
];
export function grade(values: (number | undefined)[], weights: number[]) {
  const base = weights.reduce((s, w, i) => s + (values[i] == null ? 0 : w), 0);
  if (!base) return { score: undefined, level: '无样本', coverage: 0 };
  const score = money(
    values.reduce<number>((s, v, i) => s + (v ?? 0) * weights[i], 0) / base,
  );
  return {
    score,
    level: score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : 'D',
    coverage: base,
  };
}
export function ratings(b: Book, month: string, day: string) {
  const po = tracking(b, day).filter(
      (t) => t.eligible && t.v.date.startsWith(month),
    ),
    checks = b.data.performance.filter((v) => v.month.startsWith(month));
  const prices = by(po, (t) => JSON.stringify([skuKey(t.v), t.v.currency]));
  const best = new Map(
    [...prices].map(([k, v]) => [k, Math.min(...v.map((t) => t.v.price))]),
  );
  const orders = by(po, (t) => t.v.supplier),
    performance = by(checks, (v) => v.supplier);
  const competitors = new Set(
    [...prices]
      .filter(([, rows]) => new Set(rows.map((t) => t.v.supplier)).size > 1)
      .map(([key]) => key),
  );
  const providers = [...new Set([...orders.keys(), ...performance.keys()])];
  return providers
    .map((supplier) => {
      const rows = orders.get(supplier) ?? [],
        items = performance.get(supplier) ?? [];
      const total = sum(items, (x) => x.tested);
      const values = [
        total ? round((sum(items, (x) => x.good) * 100) / total) : undefined,
        performanceRate(rows, (t) => t.original),
        avg(rows, (t) => {
          const key = JSON.stringify([skuKey(t.v), t.v.currency]);
          return competitors.has(key)
            ? (100 * best.get(key)!) / t.v.price
            : undefined;
        }),
        avg(items, (t) => t.service),
        performanceRate(rows, (t) =>
          t.completed
            ? t.revisions.filter(
                (p, i) => p.due > (t.revisions[i - 1]?.due ?? t.v.due),
              ).length === 0
            : undefined,
        ),
        avg(items, (t) => t.response),
      ];
      return {
        supplier,
        values,
        orders: rows.length,
        tested: total,
        ...grade(values, b.weights),
      };
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}
export function risks(b: Book, day: string) {
  const result: {
    supplier: string;
    item: string;
    code: string;
    reason: string;
    next: string;
    ref: string;
  }[] = [];
  const add = (
    supplier: string,
    item: string,
    code: string,
    reason: string,
    next: string,
    ref = '',
  ) => result.push({ supplier, item, code, reason, next, ref });
  const offers = by(activeBids(b, day), skuKey);
  for (const [key, rows] of by(b.data.stock, skuKey)) {
    const r = rows[0],
      list = offers.get(key) ?? [];
    const suppliers = [...new Set(list.map((v) => v.supplier))];
    if (!list.length)
      add(
        '待开发',
        r.item,
        '供应中断',
        '无核准有效报价',
        '发起询价并核实备用供应商',
      );
    if (suppliers.length === 1)
      add(suppliers[0], r.item, '单一来源', '仅一家有效供方', '评估第二来源');
    for (const v of list)
      if (v.contract && v.balance != null && v.balance < v.min)
        add(
          v.supplier,
          r.item,
          '合同额度',
          '余额低于起订量',
          '补充合同或重新询价',
          v.contract,
        );
  }
  const po = tracking(b, day).filter((t) => t.eligible);
  for (const [, items] of by(po, (t) =>
    JSON.stringify([t.v.org, t.v.currency]),
  )) {
    const amount = sum(items, (t) => t.v.price * t.v.qty);
    for (const [supplier, list] of by(items, (t) => t.v.supplier)) {
      const rate =
        amount > 0 ? sum(list, (t) => t.v.price * t.v.qty) / amount : 0;
      if (rate >= 0.6)
        add(
          supplier,
          '全部',
          '集中度',
          items[0].v.org +
            ' · ' +
            items[0].v.currency +
            ' 占比 ' +
            money(rate * 100) +
            '%',
          '分散采购量',
          list[0].v.bill,
        );
    }
  }
  for (const [, items] of by(po, (t) =>
    JSON.stringify([t.v.supplier, skuKey(t.v), t.v.currency]),
  )) {
    const [a, d, e] = items.sort((x, y) => y.v.date.localeCompare(x.v.date));
    if (
      a &&
      d &&
      e &&
      a.v.price > d.v.price &&
      d.v.price > e.v.price &&
      daysBetween(a.v.date, e.v.date) <= 90
    )
      add(
        a.v.supplier,
        a.v.item,
        '连续涨价',
        [e.v.price, d.v.price, a.v.price].join(' → '),
        '发起议价',
        a.v.bill,
      );
    if (a && d && a.original === false && d.original === false)
      add(a.v.supplier, a.v.item, '交期', '连续两笔延期', '核实产能', a.v.bill);
  }
  for (const t of po) {
    const v = t.v;
    if (t.risk)
      add(
        v.supplier,
        v.item,
        '交付',
        t.risk,
        '跟进承诺并检查受影响需求',
        v.bill,
      );
    if (v.deadline && daysBetween(v.deadline, day) <= 30 && t.active)
      add(
        v.supplier,
        v.item,
        '合同',
        '合同到期 ' + v.deadline,
        '安排续签',
        v.contract || v.bill,
      );
    if (v.paid && (!v.advanceDate || daysBetween(day, v.advanceDate) > 60))
      add(
        v.supplier,
        v.item,
        '预付占用',
        v.paid + ' ' + v.currency + ' · ' + (v.advanceDate || '日期待核'),
        '核对冲抵和退款',
        v.bill,
      );
  }
  for (const [, records] of by(
    b.data.performance.filter((v) => v.month <= day.slice(0, 7)),
    (r) => JSON.stringify([r.supplier, r.item]),
  )) {
    const r = records.sort((a, b) => b.month.localeCompare(a.month))[0];
    if (r.defects >= 2)
      add(
        r.supplier,
        r.item,
        '质量',
        '连续 ' + r.defects + ' 批不合格',
        '暂停自动选用并复检',
        r.month,
      );
    if (r.credential && daysBetween(r.credential, day) <= 30)
      add(
        r.supplier,
        r.item,
        '资质',
        '证照到期 ' + r.credential,
        '核查证照',
        r.month,
      );
  }
  return result;
}
export function monthlySheet(
  rows: Entry<'ledger'>[],
  month: string,
  supplier: string,
) {
  return rows.filter(
    (t) => t.supplier === supplier && t.date.startsWith(month),
  );
}
