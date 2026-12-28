import { businessDay } from '@/lib/businessDate';
import { currentQuotes } from '../management/quotePolicy';
import { editRow } from './drafts';
import {
  dayText,
  money,
  num,
  round,
  shift,
  type Offer,
  type Row,
  type Settings,
} from './model';
import type { Quote } from '../office/quotes';
import type { VendorEvent } from '../management/records';
import { calcPrice } from './amounts';
export { calcPrice } from './amounts';
export const localCurrency = (s: Pick<Settings, 'currencies'>, c: string) =>
  s.currencies.find((v) => v.erp === c)?.currency ?? c;
export const currencyCode = (s: Pick<Settings, 'currencies'>, c: string) =>
  s.currencies.find((v) => v.currency === c)?.erp ?? c;
export const productKey = (
  r: Pick<Offer, 'material' | 'unit' | 'spec' | 'currency'>,
) => JSON.stringify([r.material, r.spec, r.unit, r.currency]);
export function applicable(o: Offer, r: Row, day = businessDay()) {
  const qty = num(r.qty);
  return !!(
    o.approved &&
    qty &&
    o.supplier === r.supplier &&
    productKey(o) === productKey(r) &&
    qty >= o.minimum &&
    (o.maximum == null || qty <= o.maximum) &&
    (!o.from || (dayText(o.from) && dayText(o.from) <= day)) &&
    (!o.until || (dayText(o.until) && dayText(o.until) >= day)) &&
    (o.source === '历史成交' || (o.from && o.until)) &&
    (o.capacity == null || qty <= o.capacity)
  );
}
const rank: Record<Offer['source'], number> = {
  合同: 0,
  金蝶价目: 1,
  报价: 2,
  历史成交: 3,
};
export function priceChoices(r: Row, offers: Offer[], day = businessDay()) {
  const eligible = offers
    .filter((o) => applicable(o, r, day))
    .sort(
      (a, b) =>
        rank[a.source] - rank[b.source] ||
        b.minimum - a.minimum ||
        b.from.localeCompare(a.from) ||
        a.ref.localeCompare(b.ref) ||
        a.id.localeCompare(b.id),
    );
  const levels = new Map<string, number>();
  return eligible.filter((o) => {
    const group = JSON.stringify([o.source, o.ref, o.from, o.until]);
    if (!levels.has(group)) levels.set(group, o.minimum);
    return levels.get(group) === o.minimum;
  });
}
export function applyOffer(r: Row, o: Offer, day = businessDay()): Row {
  if (!applicable(o, r, day))
    throw new Error('价格已失效，或规格、数量、供应商、单位、币别不匹配');
  return {
    ...editRow(r, {
      price: String(o.price),
      basis: o.basis,
      tax: o.tax == null ? (r.offerId === o.id ? r.tax : '') : String(o.tax),
      freight: String(o.freight),
      priceSource: o.source,
      priceRef: o.ref,
      from: o.from,
      until: o.until,
      priceNote: o.evidence || '',
      lead: o.lead == null ? r.lead : String(o.lead),
    }),
    offerId: o.id,
    freightId: o.id,
  };
}
export function offerMatches(r: Row, o: Offer | undefined, day: string) {
  if (!o || !applicable(o, r, day)) return false;
  const applied = applyOffer(r, o, day);
  return (
    [
      'price',
      'basis',
      'tax',
      'freight',
      'priceSource',
      'priceRef',
      'from',
      'until',
    ] as const
  ).every((k) => applied[k] === r[k]);
}
export function vendorOffers(
  events: VendorEvent[],
  day = businessDay(),
  s?: Settings,
) {
  return currentQuotes(
    events
      .filter(
        (v) =>
          !v.demo &&
          v.ref &&
          v.item &&
          v.vendor &&
          v.unit &&
          v.price > 0 &&
          v.currency &&
          v.date &&
          v.until,
      )
      .map((v) => (s ? { ...v, currency: localCurrency(s, v.currency) } : v)),
    day,
  ).map(({ v, conflict }): Offer => ({
    id: 'vendor/' + v.id,
    material: v.item,
    spec: v.spec,
    supplier: v.vendor,
    unit: v.unit,
    ref: v.ref,
    price: v.price,
    tax: undefined,
    basis: '含税',
    minimum: v.qty,
    freight: v.freight,
    from: v.date,
    until: v.until,
    source: '报价',
    approved: !conflict,
    currency: v.currency,
    lead: v.lead,
    evidence: (conflict ? '同档报价冲突 · ' : '供方档案 · ') + v.ref,
  }));
}
export type QuoteInfo = {
  date: string;
  validTo?: string;
  buyer: string;
  warehouse: string;
  owner: string;
  keeper: string;
};
export const quoteValues = (q: Quote, info: QuoteInfo) => ({
  material: q.code,
  name: q.name,
  unit: q.unit,
  spec: q.spec,
  supplier: q.vendor,
  qty: String(q.qty),
  currency: q.currency,
  freight: String(q.shipping),
  price: String(round(q.net ?? q.price)),
  basis: q.net != null ? '未税' : '含税',
  tax: q.tax != null ? String(q.tax) : '',
  minimum: String(q.minimum),
  lead: q.days == null ? '' : String(q.days),
  priceSource: '报价',
  from: info.validTo ? businessDay() : '',
  until: info.validTo || '',
  priceRef: (q.source + ' / ' + q.id).slice(0, 256),
  priceNote: '比价移交，原需求 ' + q.requested + '，含税含运 ' + q.total,
  owner: info.owner,
  keeper: info.keeper,
  due: info.date,
  buyer: info.buyer,
  warehouse: info.warehouse,
});
export function lot(qty: number, minimum: number, pack: number) {
  const base = Math.max(qty, minimum);
  return pack > 0 ? round(Math.ceil(round(base / pack)) * pack) : round(base);
}
export type PriceSample = Pick<
  Offer,
  'material' | 'spec' | 'unit' | 'currency' | 'supplier'
> & { date: string; qty: number; amount: number; ref: string };
export function reference(r: Row, history: PriceSample[], day: string) {
  const samples = history
    .filter(
      (p) =>
        productKey(p) === productKey(r) &&
        p.supplier === r.supplier &&
        p.date <= day &&
        p.qty > 0 &&
        p.amount > 0,
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        a.ref.localeCompare(b.ref) ||
        b.qty - a.qty ||
        b.amount - a.amount,
    );
  const average = (from: string) => {
    const s = samples.filter((t) => t.date >= from);
    const n = s.reduce((v, t) => v + t.qty, 0);
    return n ? round(s.reduce((v, t) => v + t.amount, 0) / n) : undefined;
  };
  const latest = samples[0];
  return {
    latest: latest && average(latest.date),
    lastDate: latest?.date,
    m30: average(shift(day, -29)),
    m90: average(shift(day, -89)),
    lastQty: latest?.qty,
    ref: latest?.ref,
  };
}
export type MoneySummary = {
  supplier: string;
  department: string;
  currency: string;
  amount: number;
  freight: number;
  count: number;
  unpriced: number;
  total: number;
};
export function priceTotals(rows: Row[], settings: Settings) {
  const freight = new Map<string, { r: Row; amount: number }>(),
    groups = new Map<string, MoneySummary>();
  const conflicts = new Set<string>();
  const charges = new Map<string, number>();
  for (const r of rows) {
    const currency = localCurrency(settings, r.currency);
    const k = JSON.stringify([r.supplier, r.department, currency]);
    const g = groups.get(k) ?? {
      supplier: r.supplier,
      department: r.department,
      currency,
      amount: 0,
      freight: 0,
      count: 0,
      unpriced: 0,
      total: 0,
    };
    g.count++;
    const price = calcPrice(r);
    if (price) {
      g.amount = money(g.amount + price.amount);
      const id = r.freightId || r.id;
      const other = freight.get(id);
      if (
        other &&
        (other.amount !== price.freight ||
          (other.amount > 0 &&
            (other.r.supplier !== r.supplier ||
              localCurrency(settings, other.r.currency) !== currency ||
              other.r.department !== r.department)))
      ) {
        conflicts.add(r.id);
        conflicts.add(other.r.id);
      }
      if (!other) {
        freight.set(id, { r, amount: price.freight });
        g.freight = money(g.freight + price.freight);
        charges.set(r.id, price.freight);
      }
    } else g.unpriced++;
    g.total = money(g.amount + g.freight);
    groups.set(k, g);
  }
  const amounts = [...groups.values()];
  const currencies = new Map(
    settings.currencies.map((t) => [t.currency, t.erp]),
  );
  const code = (key: string) => currencies.get(key) || key;
  const checks = settings.budgets.flatMap((b) => {
    const applicable = amounts.filter(
      (g) =>
        (!b.department || g.department === b.department) &&
        (!b.supplier || b.supplier === g.supplier) &&
        code(g.currency) === code(b.currency),
    );
    const sum = money(applicable.reduce((n, g) => n + g.total, 0));
    const missing = applicable.some((g) => g.unpriced);
    return applicable.length
      ? [
          {
            rule: b,
            sum,
            over: sum > b.limit,
            missing,
            review: b.review != null && (sum >= b.review || missing),
          },
        ]
      : [];
  });
  return { amounts, checks, charges, conflicts };
}

// The index lives only for this inspection. A fresh read never reuses stale quotes.
export function pricingIndex(
  s: Settings,
  offers: Offer[],
  history: PriceSample[],
  day: string,
) {
  const alias = new Map(s.currencies.map((c) => [c.erp, c.currency]));
  const key = (v: PriceSample | Row | Offer) =>
    JSON.stringify([
      v.material,
      v.spec,
      v.unit,
      v.supplier,
      alias.get(v.currency) ?? v.currency,
    ]);
  function index<T extends PriceSample | Offer>(items: T[]) {
    const map = new Map<string, T[]>();
    for (const item of items) {
      const id = key(item);
      const list = map.get(id) ?? [];
      list.push(item);
      map.set(id, list);
    }
    return map;
  }
  const catalog = index(offers),
    trades = index(history);
  const cache = new Map<string, ReturnType<typeof reference>>();
  const used = new Map<string, Offer[]>();
  const match = (r: Row) => {
    const id = key(r),
      composite = JSON.stringify([id, r.currency]);
    let refs = cache.get(id);
    const normalize = <T extends PriceSample | Offer>(v: T) =>
      v.currency === r.currency ? v : { ...v, currency: r.currency };
    if (!refs) {
      refs = reference(r, (trades.get(id) ?? []).map(normalize), day);
      cache.set(id, refs);
    }
    const candidateId = JSON.stringify([composite, r.qty]);
    let choices = used.get(candidateId);
    if (!choices) {
      choices = priceChoices(r, (catalog.get(id) ?? []).map(normalize), day);
      used.set(candidateId, choices);
    }
    return { refs, choices };
  };
  return match;
}
