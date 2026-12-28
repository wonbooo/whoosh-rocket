import {
  type Workspace,
  type Row,
  type Settings,
  type Draft,
  type Offer,
  round,
  money,
  scenarios,
  num,
} from './model';
import { currencyCode, calcPrice, priceTotals } from './pricing';
import type { Used } from './evidence';
export type Release = NonNullable<Settings['releases']>[number];
export const releaseKey = (u: Pick<Used, 'batch' | 'item' | 'id'>) =>
  JSON.stringify([u.batch, u.item, u.id]);
export function releaseQty(s: Settings, u: Used, forAmount = false) {
  if (!u.verified || u.pending) return 0;
  return round(
    (s.releases ?? []).reduce(
      (v, t) =>
        releaseKey(t) === releaseKey(u) &&
        (!forAmount || t.kind !== '已在金蝶关联')
          ? v + t.qty
          : v,
      0,
    ),
  );
}
export function registerRelease(s: Settings, u: Used, value: Release) {
  if (
    u.pending ||
    !u.verified ||
    releaseKey(u) !== releaseKey(value) ||
    !value.actor.trim() ||
    !value.reason.trim() ||
    !value.qty ||
    value.qty <= 0 ||
    round(releaseQty(s, u) + value.qty) > u.qty
  )
    throw Error('仅可凭核对依据释放已核实且未释放的数量');
  (s.releases ??= []).push(value);
}
type Stage = '本次' | '草稿' | '待核' | '已登记';
type Position = {
  row: Row;
  qty: number;
  contractQty: number;
  stage: Stage;
  amount?: number;
  contractAmount?: number;
  freight: number;
  currency: string;
  day: string;
  kind: string;
};
const stageTotals = () => ({ 本次: 0, 草稿: 0, 待核: 0, 已登记: 0 });
function periodOf(day: string, p: Settings['budgets'][number]['period']) {
  return p === '年'
    ? day.slice(0, 4)
    : p === '季'
      ? day.slice(0, 4) + 'Q' + Math.ceil(Number(day.slice(5, 7)) / 3)
      : day.slice(0, 7);
}
const signature = (r: Row) =>
  JSON.stringify([r.priceRef, r.supplier, r.material, r.spec, r.unit]);
const contractKey = (o: Offer) =>
  JSON.stringify([o.ref, o.supplier, o.material, o.spec, o.unit]);

export function limitSummary(
  d: Draft,
  s: Settings,
  day: string,
  offers: Offer[],
  used: Used[],
  pool: Pick<Workspace, 'drafts' | 'demand'> | undefined,
  totals: ReturnType<typeof priceTotals>,
) {
  const positions: Position[] = [];
  const paid = new Set<string>(),
    occupied = new Set<string>(),
    seen = new Set<string>();
  function add(
    row: Row,
    stage: Stage,
    key: string,
    date: string,
    kind: string,
    u?: Used,
  ) {
    const qty = u?.qty ?? num(row.qty) ?? 0;
    const price = calcPrice(row);
    const id = JSON.stringify([key, row.freightId || row.id]);
    const contractQty = round(qty - (u ? releaseQty(s, u) : 0)),
      remaining = round(qty - (u ? releaseQty(s, u, true) : 0));
    const amount = price && money(price.gross * remaining),
      contractAmount = price && money(price.gross * contractQty);
    const freight = paid.has(id) || !remaining ? 0 : (price?.freight ?? 0);
    if (remaining && price) paid.add(id);
    positions.push({
      row,
      qty: remaining,
      contractQty,
      amount,
      contractAmount,
      stage,
      freight,
      currency: u?.erpCurrency || currencyCode(s, row.currency),
      day: date,
      kind,
    });
  }
  const kind = scenarios[d.scenario][1] ?? '';
  for (const r of d.rows) add(r, '本次', d.id, day, kind);
  const needed =
    offers.some((o) => o.capacity != null || o.ceiling != null) ||
    s.budgets.some((b) => b.period && b.period !== '单次');
  if (needed) {
    for (const u of used) {
      if (!u.detail || seen.has(releaseKey(u))) continue;
      seen.add(releaseKey(u));
      occupied.add(u.id);
      add(u.detail, u.pending ? '待核' : '已登记', u.batch, u.date, u.kind, u);
    }
    const pooled = new Set(
      pool?.demand.filter((m) => !m.closed).map((m) => m.row.id),
    );
    for (const v of pool?.drafts ?? []) {
      if (v.archived || v.draft.id === d.id) continue;
      for (const row of v.draft.rows)
        if (!occupied.has(row.id) && !pooled.has(row.id))
          add(
            row,
            '草稿',
            v.draft.id,
            day,
            scenarios[v.draft.scenario][1] ?? '',
          );
    }
  }
  const checks = s.budgets.flatMap((rule) => {
    const { period } = rule,
      once = !period || period === '单次',
      code = currencyCode(s, rule.currency);
    const parts = stageTotals();
    let missing = false,
      hit = false;
    for (const v of positions) {
      if (
        v.kind !== kind ||
        v.currency !== code ||
        (rule.department && v.row.department !== rule.department) ||
        (rule.supplier && v.row.supplier !== rule.supplier) ||
        (rule.group && v.row.group !== rule.group)
      )
        continue;
      if (
        once
          ? v.stage !== '本次'
          : periodOf(day, period) !== periodOf(v.day, period)
      )
        continue;
      if (v.stage === '本次') hit = true;
      if (v.amount == null && v.qty > 0) missing = true;
      parts[v.stage] = money(parts[v.stage] + (v.amount ?? 0) + v.freight);
    }
    if (!hit) return [];
    const sum = money(Object.values(parts).reduce((a, b) => a + b, 0)),
      over = sum > rule.limit;
    return [
      {
        rule,
        parts,
        sum,
        over,
        missing,
        remaining: money(rule.limit - sum),
        period: once ? '本次' : periodOf(day, period),
        review: rule.review != null && (sum >= rule.review || missing),
      },
    ];
  });
  const contracts = offers
    .filter(
      (o) => o.source === '合同' && (o.capacity != null || o.ceiling != null),
    )
    .map((o) => {
      const parts = stageTotals(),
        funds = stageTotals(),
        currency = currencyCode(s, o.currency);
      const key = contractKey(o);
      let missing = false;
      for (const v of positions) {
        if (
          v.row.priceSource !== '合同' ||
          v.currency !== currency ||
          v.row.supplier !== o.supplier ||
          v.row.priceRef !== o.ref
        )
          continue;
        if (
          v.row.offerId === o.id ||
          (!o.id.startsWith('contract/') && signature(v.row) === key)
        )
          parts[v.stage] = round(parts[v.stage] + v.contractQty);
        if (v.contractAmount == null && v.contractQty > 0) missing = true;
        funds[v.stage] = money(funds[v.stage] + (v.contractAmount ?? 0));
      }
      const sum = round(Object.values(parts).reduce((a, b) => a + b, 0)),
        amount = money(Object.values(funds).reduce((a, b) => a + b, 0));
      const remaining =
          o.capacity == null ? undefined : round(o.capacity - sum),
        balance = o.ceiling == null ? undefined : money(o.ceiling - amount);
      return {
        id: o.id,
        ref: o.ref,
        material: o.material,
        unit: o.unit,
        currency: o.currency,
        parts,
        funds,
        sum,
        amount,
        remaining,
        balance,
        over:
          (remaining != null && remaining < 0) ||
          (balance != null && (balance < 0 || missing)),
      };
    });
  return { ...totals, checks, contracts };
}
