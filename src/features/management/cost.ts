import { group, key, sum } from '../insights/lines';
import { addMonths, iso, move, type Range } from '../insights/dates';
import { round, sku, type Row } from '../operations/model';
import type { Office } from '../office/book';
export const bases = ['含税成交', '未税成交', '含税到货'] as const;
export type Basis = (typeof bases)[number];
export const spans = ['月度', '季度', '年度'] as const;
export type CostPeriod = ReturnType<typeof costPeriod>;
export function costPeriod(
  day: string,
  month: string,
  span: (typeof spans)[number],
) {
  const when = iso(month + '-01');
  if (when > day || when.slice(0, 4) < '1902')
    throw new Error('请选取有效的过去或当前月份');
  const count = span === '年度' ? 12 : span === '季度' ? 3 : 1;
  const index = Number(month.slice(-2)) - 1;
  const start = addMonths(when, -(index % count));
  const end = move(addMonths(start, count), -1);
  const to = end > day ? day : end;
  const last = move(start, -1);
  const priorEnd = to === end ? last : addMonths(to, -count);
  return {
    period:
      count === 12
        ? month.slice(0, 4)
        : count === 3
          ? month.slice(0, 4) + '-Q' + (Math.floor(index / 3) + 1)
          : month,
    span,
    current: { from: start, to },
    previous: { from: addMonths(start, -count), to: priorEnd },
    full: end === to,
  };
}
export type CostLine = Row & {
  freight?: number;
  packaging?: number;
  processing?: number;
  rate?: number;
  contract?: number;
  quote?: number;
  voucher?: string;
  problem?: string;
  basisNote?: string;
  confirmed?: string;
};
export type CostSet = {
  source: '示例' | '工作簿' | '金蝶';
  lines: CostLine[];
  notes: string[];
  dates: CostPeriod;
};
export const lineKey = (v: CostLine) => key(v.org, v.fid, v.entry);
export const currencyKey = (v: CostLine) => key(v.org, v.currency);
export const inPeriod = (v: CostLine, r: Range) =>
  v.date >= r.from && v.date <= r.to;
export function costIssue(v: CostLine, basis: Basis) {
  if (v.problem) return v.problem;
  if (
    ![
      v.item,
      v.vendor,
      v.org,
      v.currency,
      v.unit,
      v.date,
      v.fid,
      v.entry,
      v.bill,
    ].every((x) => x?.trim())
  )
    return '缺少必要编码、单位或币种';
  if (
    ![v.qty, v.amount].every(
      (x) => x != null && x > 0 && Number.isFinite(x) && x < 1e14,
    )
  )
    return '仅分析有效正向成交';
  if (v.amount! / v.qty! <= 0.01 && !v.confirmed?.trim())
    return '低价行待确认，需注明依据';
  const tax = [v.netAmount, v.taxAmount];
  if (
    (basis === '未税成交' || tax.some((x) => x != null)) &&
    tax.some((x) => x == null || !Number.isFinite(x) || x < 0)
  )
    return '需核实未税金额及税额';
  if (v.netAmount != null) {
    if (
      v.netAmount <= 0 ||
      Math.abs(round(v.netAmount + v.taxAmount! - v.amount!)) > 0.0100001
    )
      return '价税合计不一致';
    if (
      v.rate != null &&
      (v.rate < 0 ||
        v.rate > 100 ||
        Math.abs(v.taxAmount! - (v.netAmount * v.rate) / 100) > 0.0100001)
    )
      return '税率与金额不一致';
  }
  const fees = [v.freight, v.packaging, v.processing];
  if (basis === '含税到货') {
    if (fees.some((x) => x == null || !Number.isFinite(x) || x < 0))
      return '附加费用未核全';
    if (fees.some((x) => x! > 0) && !v.voucher?.trim()) return '缺分摊明细编号';
  }
  return '';
}
const value = (r: CostLine, b: Basis) =>
  b === '含税到货'
    ? round(r.amount! + r.freight! + r.packaging! + r.processing!)
    : b === '未税成交'
      ? r.netAmount!
      : r.amount!;
function combine(lines: CostLine[], basis: Basis) {
  const qty = round(sum(lines, (v) => v.qty!));
  const amount = round(sum(lines, (v) => value(v, basis)));
  const price = qty > 0 ? round(amount / qty) : undefined;
  const gross = qty > 0 ? round(sum(lines, (v) => v.amount!) / qty) : undefined;
  return { qty, amount, price, gross, lines };
}
type Goal = NonNullable<Office['goals']>[number];
export function targetMatch(g: Goal, t: Omit<Goal, 'goal'>) {
  return (
    g.org === t.org &&
    g.period === t.period &&
    g.currency === t.currency &&
    (g.basis ?? bases[0]) === (t.basis ?? bases[0])
  );
}
export function saveTarget(current: Goal[], t: Goal) {
  if (
    !t.org ||
    !t.currency ||
    !t.period ||
    !Number.isFinite(t.goal) ||
    t.goal < 0 ||
    t.goal > 1e14
  )
    throw new Error('请核对目标金额与组织、币种');
  const list = current.filter((v) => !targetMatch(v, t));
  if (t.goal) list.unshift(t);
  return list;
}
export function decompose(set: CostSet, basis: Basis, bySupplier = false) {
  const { current, previous } = set.dates;
  const lines = set.lines.filter(
    (v) => inPeriod(v, current) || inPeriod(v, previous),
  );
  const ids = new Set<string>(),
    costs = new Set<string>();
  for (const row of lines) {
    const id = lineKey(row),
      voucher = key(row.org, row.voucher);
    if (ids.has(id))
      throw new Error('重复的采购行 · ' + row.bill + ' / ' + row.entry);
    if (row.voucher && costs.has(voucher))
      throw new Error('分摊明细编号重复，请先拆分附加费用 · ' + row.voucher);
    ids.add(id);
    if (row.voucher) costs.add(voucher);
  }
  return Array.from(group(lines, currencyKey), ([id, entries]) => {
    const { org, currency } = entries[0];
    const groups = group(entries, (r) =>
      key(sku(r), bySupplier ? r.vendor : ''),
    );
    const hasPrior = entries.some((v) => inPeriod(v, previous)),
      hasCurrent = entries.some((v) => inPeriod(v, current));
    const missing = !hasPrior
      ? '基期没有成交记录'
      : !hasCurrent
        ? '本期没有成交记录'
        : '';
    const rejected: { v: CostLine; problem: string }[] = [];
    const parts = Array.from(groups.values())
      .flatMap((list) => {
        const issues = list.map((v) => costIssue(v, basis));
        if (issues.some(Boolean)) {
          list.forEach((v, i) =>
            rejected.push({
              v,
              problem: issues[i] || '同组有待核行，整组暂缓比较',
            }),
          );
          return [];
        }
        const prior = combine(
          list.filter((r) => inPeriod(r, previous)),
          basis,
        );
        const now = combine(
          list.filter((r) => inPeriod(r, current)),
          basis,
        );
        const status = missing
          ? '单期待核'
          : !prior.qty
            ? '新增'
            : !now.qty
              ? '停购'
              : '可比';
        const delta = round(now.amount - prior.amount);
        const volume =
          status === '可比'
            ? round(((now.qty - prior.qty) * prior.amount) / prior.qty)
            : 0;
        const price = status === '可比' ? round(delta - volume) : 0;
        const mix = status === '新增' || status === '停购' ? delta : 0;
        const trend = list.slice().sort((a, b) => b.date.localeCompare(a.date));
        const best = now.lines.reduce<number | undefined>(
          (n, r) => Math.min(n ?? Infinity, r.amount! / r.qty!),
          undefined,
        );
        const contract = now.lines.filter(
          (v) => v.contract != null && v.contract > 0,
        );
        const contractImpact = contract.length
          ? round(sum(contract, (v) => v.amount! - v.contract! * v.qty!))
          : undefined;
        const vendors = new Set(list.map((v) => v.vendor));
        return [
          {
            r: trend[0],
            list: trend,
            status,
            prior,
            now,
            price,
            volume,
            mix,
            delta,
            best,
            contractImpact,
            contractCount: contract.length,
            vendors: vendors.size,
          },
        ];
      })
      .sort((a, b) => b.price - a.price || b.delta - a.delta);
    const total = (f: (v: (typeof parts)[number]) => number) =>
      round(sum(parts, f));
    const actual = total((v) => v.now.amount),
      old = total((v) => v.prior.amount),
      change = round(actual - old);
    const volume = total((v) => v.volume),
      saving = total((v) => -v.price);
    const added = total((v) => (v.status === '新增' ? v.mix : 0)),
      ceased = total((v) => (v.status === '停购' ? -v.mix : 0));
    const comparable = parts.filter((v) => v.status === '可比').length;
    const base = total((v) =>
      v.status === '可比' ? v.now.amount - v.price : 0,
    );
    const residual = round(change - (volume - saving + added - ceased));
    const ready =
      !rejected.length && comparable > 0 && Math.abs(residual) < 0.01;
    return {
      id,
      org,
      missing,
      hasPrior,
      hasCurrent,
      currency: currency ?? '',
      parts,
      rejected,
      actual,
      old,
      change,
      volume,
      saving,
      added,
      ceased,
      comparable,
      residual,
      ready,
      ratio: base > 0 ? saving / base : undefined,
    };
  });
}
export type Bridge = ReturnType<typeof decompose>[number];
export function costExample(dates: CostPeriod): CostSet {
  const lines: CostLine[] = [];
  function put(
    i: number,
    old: boolean,
    qty: number,
    price: number,
    supp = 1,
    currency = 'CNY',
  ) {
    const n = lines.length + 1,
      bill = 'CG-EX-' + n,
      amount = round(qty * price),
      netAmount = Math.round((amount / 1.13) * 100) / 100;
    lines.push({
      id: bill,
      org: '100',
      item: 'MAT-00' + i,
      itemName: ['', '外箱', '防潮袋', '标签', '隔板', '胶带', '内衬'][i],
      unit: i === 5 ? '卷' : '个',
      spec: '标准',
      date: (old ? dates.previous : dates.current).from,
      bill,
      fid: 'F' + n,
      entry: 'E' + n,
      vendor: 'S0' + supp,
      vendorName: ['', '云杉包装', '远帆纸业'][supp],
      qty,
      amount,
      netAmount,
      taxAmount: round(amount - netAmount),
      currency,
      rate: 13,
      contract: old ? undefined : 10,
      quote: old ? undefined : 9.9,
      freight: i * 6,
      packaging: 2,
      processing: 0,
      voucher: 'FP-' + n,
    });
  }
  put(1, true, 1000, 10);
  put(1, false, 900, 9);
  put(1, false, 300, 8, 2);
  put(2, true, 1800, 10);
  put(2, false, 1600, 10.5);
  put(3, true, 300, 7);
  put(4, false, 500, 5);
  put(5, true, 80, 3, 1, 'USD');
  put(5, false, 80, 2.9, 1, 'USD');
  put(6, false, 80, 0.01, 1, 'USD');
  return {
    source: '示例',
    dates,
    lines,
    notes: ['虚构示例，包含新增、停购、更换供应商及低价待确认行。'],
  };
}
