import { lineAmount } from '../procurement/amounts';
import {
  money,
  round,
  shift,
  type Offer,
  type Row,
} from '../procurement/model';
import { editRow, splitRow } from '../procurement/drafts';
import { applyOffer } from '../procurement/pricing';
import { skuKey, type Entry } from './catalog';
export { activeBids } from './quotes';
import { by, daysBetween, sum } from './planning';
export const strategies = [
  '总价最低',
  '交付优先',
  '质量优先',
  '风险最低',
  '约定份额',
  '主供优先',
  '合同优先',
  '综合',
] as const;
export type Strategy = (typeof strategies)[number];
export type Bid = Entry<'quotes'>;
export const asOffer = (v: Bid): Offer => ({
  id: 'supply/' + v.id,
  source: v.contract ? '合同' : '报价',
  ref: v.contract || v.enquiry,
  material: v.item,
  unit: v.unit,
  spec: v.spec,
  supplier: v.supplier,
  currency: v.currency,
  price: v.price,
  tax: v.tax,
  basis: '含税',
  minimum: v.min,
  maximum: v.max,
  from: v.date,
  until: v.until,
  lead: v.lead,
  approved: v.approved === '已核',
  freight: v.freight,
  capacity: v.balance,
  evidence: v.enquiry + ' · 第 ' + v.round + ' 轮 · ' + v.by,
});
export type Part = {
  bid: Bid;
  qty: number;
  amount: number;
  eta: string;
  late: number;
  reason: string;
  score: number;
};
function validBid(v: Bid, qty: number, share: number, target: number) {
  return (
    qty > 0 &&
    qty >= v.min &&
    qty <=
      Math.min(v.max, v.balance ?? Infinity, (target * share) / 100) + 1e-8 &&
    (!v.pack || Math.abs(qty / v.pack - Math.round(qty / v.pack)) < 1e-7)
  );
}
function part(
  bid: Bid,
  qty: number,
  day: string,
  due: string,
  strategy: Strategy,
  target: number,
): Part {
  const amount = money(lineAmount(qty, bid.price) + bid.freight),
    eta = shift(day, bid.lead),
    late = Math.max(0, daysBetween(eta, due));
  const risk =
    (100 - (bid.reliable ?? 0)) * 0.6 + (100 - (bid.quality ?? 0)) * 0.4;
  const costs = {
    总价最低: 0,
    交付优先: bid.lead * qty,
    质量优先: (100 - (bid.quality ?? 0)) * qty,
    风险最低: (risk + late * 2) * qty,
    约定份额:
      Math.abs(qty - (target * (bid.quota ?? 0)) / 100) -
      (target * (bid.quota ?? 0)) / 100,
    主供优先: (bid.tier === '主供' ? 0 : bid.tier === '普通' ? 1 : 2) * qty,
    合同优先: bid.contract ? 0 : qty,
    综合: late * qty * bid.price * 0.05 + risk * qty * bid.price * 0.01,
  };
  const score =
    strategy === '综合' ? amount + costs[strategy] : costs[strategy];
  return {
    bid,
    qty,
    amount,
    eta,
    late,
    score,
    reason: [
      strategy,
      bid.tier,
      late ? '晚 ' + late + ' 天' : '可按期',
      bid.contract ? '合同 ' + bid.contract : '第 ' + bid.round + ' 轮',
      bid.quality == null || bid.reliable == null ? '评价不完整' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  };
}
function tierOptions(rows: Bid[], qty: number, share: number, target: number) {
  const options = rows.filter((q) => validBid(q, qty, share, target));
  const tiers = new Map<string, number>();
  const name = (v: Bid) => JSON.stringify([v.enquiry, v.round, v.contract]);
  for (const v of options)
    tiers.set(name(v), Math.max(v.min, tiers.get(name(v)) ?? 0));
  return options.filter((v) => tiers.get(name(v)) === v.min);
}
export function allocate(
  bids: Bid[],
  target: number,
  day: string,
  due: string,
  strategy: Strategy,
  share = 100,
) {
  if (
    !Number.isFinite(target) ||
    target <= 0 ||
    !Number.isFinite(share) ||
    share <= 0 ||
    share > 100
  )
    throw Error('需求数量必须为正，单家上限应在 0–100% 之间');
  const valid = bids.filter(
    (v) =>
      v.approved === '已核' &&
      v.date <= day &&
      v.until >= day &&
      (!v.contract || v.balance != null),
  );
  if (
    new Set(valid.map((v) => JSON.stringify([skuKey(v), v.currency]))).size > 1
  )
    throw Error('物料、规格、单位、币别不同，不能一起分配');
  const suppliers = [...by(valid, (v) => v.supplier).values()];
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const scale = 1e6;
  const unit =
    Math.max(
      1,
      valid.reduce(
        (n, t) => gcd(n, Math.round((t.pack || 1) * scale)),
        Math.round(target * scale),
      ),
    ) / scale;
  const coarse = target / unit > 420 || suppliers.length > 25;
  const step = coarse ? Math.max(unit, target / 90) : unit;
  type Choice = { parts: Part[]; score: number; amount: number };
  let dp = new Map<number, Choice>([[0, { parts: [], score: 0, amount: 0 }]]);
  for (const group of suppliers) {
    const next = new Map(dp);
    const amounts = new Set<number>();
    for (const v of group) {
      const cap = Math.min(
        v.max,
        v.balance ?? Infinity,
        (target * share) / 100,
      );
      const pack = v.pack || unit;
      const end = Math.min(500, Math.ceil(cap / step));
      for (let j = 1; j <= end; j++)
        amounts.add(
          round(Math.floor((Math.min(j * step, cap) + 1e-9) / pack) * pack),
        );
      amounts.add(round(Math.ceil(v.min / pack) * pack));
      amounts.add(round(Math.floor(cap / pack) * pack));
      if (v.quota)
        amounts.add(round(Math.floor((target * v.quota) / 100 / pack) * pack));
    }
    for (const [used] of dp) amounts.add(round(target - used));
    const candidates = [...amounts].flatMap((qty) =>
      tierOptions(group, qty, share, target).map((q) =>
        part(q, qty, day, due, strategy, target),
      ),
    );
    for (const [used, choice] of dp) {
      for (const p of candidates) {
        const n = round(used + p.qty);
        if (n > target) continue;
        const old = next.get(n),
          score = choice.score + p.score,
          amount = money(choice.amount + p.amount);
        if (
          !old ||
          score < old.score - 1e-7 ||
          (Math.abs(score - old.score) < 1e-7 && amount < old.amount)
        )
          next.set(n, { parts: [...choice.parts, p], score, amount });
      }
    }
    if (next.size > 600) {
      const sorted = [...next.entries()].sort(([a], [b]) => a - b);
      dp = new Map(
        sorted.filter(
          (_, i) =>
            i === sorted.length - 1 || i % Math.ceil(sorted.length / 500) === 0,
        ),
      );
    } else dp = next;
  }
  const filled = Math.max(...dp.keys()),
    best = dp.get(filled)!;
  return {
    ...best,
    filled,
    short: round(target - filled),
    coarse,
    eta: best.parts
      .map((p) => p.eta)
      .sort()
      .at(-1),
    late: sum(best.parts, (p) => (p.late ? p.qty : 0)),
  };
}
export function customize(
  bids: Bid[],
  allocations: Record<string, number>,
  target: number,
  day: string,
  due: string,
  share: number,
) {
  const parts: Part[] = [];
  for (const group of by(bids, (v) => v.supplier).values()) {
    const chosen = group.filter((v) => allocations[v.id] > 0);
    if (chosen.length > 1) throw Error('同一供应商只应匹配一档有效报价');
    const bid = chosen[0];
    if (!bid) continue;
    const qty = allocations[bid.id];
    if (
      !tierOptions(group, qty, share, target).includes(bid) ||
      bid.approved !== '已核' ||
      bid.until < day ||
      bid.date > day
    )
      throw Error(bid.supplier + ' 的数量不满足供货上限、阶梯、包装或份额要求');
    parts.push(part(bid, qty, day, due, '综合', target));
  }
  if (sum(parts, (p) => p.qty) !== target)
    throw Error('分配数量必须与需求一致');
  return parts;
}
export function assignedRows(source: Row, parts: Part[], day: string) {
  if (!parts.length || sum(parts, (v) => v.qty) !== Number(source.qty))
    throw Error('请先完成全部数量分配');
  const split =
    parts.length > 1
      ? splitRow(
          source,
          parts.map((p) => ({
            qty: String(p.qty),
            supplier: p.bid.supplier,
            due: source.due,
          })),
        )
      : [editRow(source, { supplier: parts[0].bid.supplier })];
  return split.map((r, i) => {
    const p = parts[i],
      v = p.bid;
    return applyOffer(
      {
        ...r,
        minimum: String(v.min),
        pack: v.pack ? String(v.pack) : '',
        lead: String(v.lead),
      },
      asOffer(v),
      day,
    );
  });
}
