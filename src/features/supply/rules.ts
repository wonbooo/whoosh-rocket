import { lineAmount } from '../procurement/amounts';
import { activeBids } from './quotes';
import { dayText, round, shift } from '../procurement/model';
import { by, daysBetween, sum } from './planning';
import { skuKey, orderKey, stockKey } from './catalog';
import { type Book, type Rule, facts, journal } from './records';
export type Facts = Partial<Record<(typeof facts)[number], number>>;
export function validateRule(rule: Rule) {
  if (
    !rule.title.trim() ||
    !dayText(rule.start) ||
    !dayText(rule.end) ||
    rule.start > rule.end ||
    !Number.isInteger(rule.priority) ||
    rule.conditions.some((v) => !Number.isFinite(v.value))
  )
    throw Error('请核对规则名称、生效区间、整数优先级和比较值');
}
export function evaluateRule(rule: Rule, values: Facts) {
  const rows = rule.conditions.map((c) => {
    const n = values[c.field],
      base = c.relative === '固定值' ? 1 : values[c.relative],
      limit = base == null ? undefined : round(base * c.value);
    const detail =
      c.field + ' ' + (n ?? '待核') + ' ' + c.op + ' ' + (limit ?? '待核');
    const result =
      n == null || limit == null
        ? undefined
        : {
            大于: n > limit,
            小于: n < limit,
            大于等于: n >= limit,
            小于等于: n <= limit,
            等于: n === limit,
            不等于: n !== limit,
          }[c.op];
    return { detail, result };
  });
  const and = rule.mode === '同时满足';
  const hit = rows.some((r) => r.result === !and)
    ? !and
    : rows.some((r) => r.result == null)
      ? undefined
      : and;
  return { hit, detail: rows.map((v) => v.detail).join(and ? ' 且 ' : ' 或 ') };
}
export function activeRules(
  rules: Rule[],
  org: string,
  user: string,
  date: string,
) {
  return rules
    .filter(
      (r) =>
        r.enabled &&
        r.start <= date &&
        date <= r.end &&
        (!r.org || r.org === org) &&
        (!r.user || r.user === user),
    )
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
}
export function trial(b: Book, rule: Rule, actor: string) {
  validateRule(rule);
  const purchases = by(
    b.data.orders.filter((r) => !['已取消', '未审核'].includes(r.status)),
    (r) => JSON.stringify([r.supplier, skuKey(r), r.currency, r.org]),
  );
  return [...purchases.values()].flatMap((list) => {
    const rows = list.sort((a, b) => a.date.localeCompare(b.date));
    let start = 0,
      index = 0,
      qty = 0,
      amount = 0;
    return rows.flatMap((v, i) => {
      const lower = shift(v.date, -29);
      while (index < i && rows[index].date < v.date) {
        const p = rows[index++];
        qty += p.qty;
        amount += p.qty * p.price;
      }
      while (start < index && rows[start].date < lower) {
        const p = rows[start++];
        qty -= p.qty;
        amount -= p.qty * p.price;
      }
      if (!activeRules([rule], v.org, actor, v.date).length) return [];
      const values: Facts = {
        采购单价: v.price,
        采购金额: lineAmount(v.qty, v.price),
        '30天均价': qty > 0 ? round(amount / qty) : undefined,
        预计逾期天数: v.arrived
          ? Math.max(0, daysBetween(v.arrived, v.due))
          : undefined,
      };
      return [{ v, ...evaluateRule(rule, values) }];
    });
  });
}
export function watchChanges(b: Book, day: string) {
  const rows: {
    id: string;
    key: string;
    label: string;
    direction: string;
    value: string;
    before?: string;
    hit: boolean;
  }[] = [];
  if (!b.data.watch.length) return rows;
  const set = new Set(b.data.watch.map((v) => v.topic));
  const ref = (org: string, code: string) => JSON.stringify([org, code]);
  const stocks = by(
    set.has('物料库存')
      ? b.data.stock.filter(
          (t) =>
            t.date === day &&
            t.state === '可用' &&
            (!t.until || t.until >= day),
        )
      : [],
    (t) => ref(t.org, t.item),
  );
  const orders = by(
    set.has('订单状态') ? b.data.orders.filter((t) => t.date <= day) : [],
    (t) => ref(t.org, t.bill),
  );
  const prices = by(
    set.has('采购价格')
      ? b.data.orders.filter(
          (t) =>
            t.status !== '已取消' && t.status !== '未审核' && t.date <= day,
        )
      : [],
    (t) => ref(t.org, t.item),
  );
  const quotations = by(
    set.has('报价') ? activeBids(b, day) : [],
    (t) => t.item,
  );
  const prior = new Map(
    b.baselines.map((v) => [JSON.stringify([v.id, v.key]), v.value]),
  );
  const record = (
    v: Book['data']['watch'][number],
    key: string,
    units: string,
    n: string | number,
  ) => {
    const before = prior.get(JSON.stringify([v.id, key])),
      value = String(n);
    const difference = round(Number(value) - Number(before));
    const hit =
      before != null &&
      value !== before &&
      (typeof n === 'string' || Math.abs(difference) >= v.threshold);
    rows.push({
      id: v.id,
      key,
      label: [v.topic, v.org, v.key, units].join(' · '),
      value,
      before,
      direction:
        typeof n === 'number' && before != null
          ? String(round(difference))
          : '',
      hit,
    });
  };
  for (const v of b.data.watch) {
    if (v.topic === '物料库存') {
      const inventory = by(stocks.get(ref(v.org, v.key)) ?? [], stockKey);
      for (const [k, list] of inventory)
        record(
          v,
          k,
          [list[0].warehouse, list[0].owner, list[0].spec, list[0].unit]
            .filter(Boolean)
            .join(' / '),
          sum(list, (t) => t.free),
        );
    }
    if (v.topic === '订单状态')
      for (const t of orders.get(ref(v.org, v.key)) ?? [])
        record(v, orderKey(t), t.line, t.status + ' · 剩余 ' + t.pending);
    if (v.topic === '采购价格' || v.topic === '报价') {
      const source =
        v.topic === '采购价格'
          ? prices.get(ref(v.org, v.key))
          : quotations.get(v.key);
      const list = [...(source ?? [])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at),
      );
      const taken = new Set<string>();
      for (const t of list) {
        const key = JSON.stringify([
          t.supplier,
          skuKey(t),
          t.currency,
          'min' in t ? t.min : 0,
        ]);
        if (taken.has(key)) continue;
        taken.add(key);
        record(
          v,
          key,
          [
            t.supplier,
            t.spec,
            t.unit,
            t.currency,
            'min' in t ? '起订 ' + t.min : '',
          ]
            .filter(Boolean)
            .join(' / '),
          t.price,
        );
      }
    }
  }
  return rows;
}
export function missingBaselines(
  b: Book,
  rows: ReturnType<typeof watchChanges>,
) {
  const watched = new Set(b.data.watch.map((v) => v.id));
  const present = new Set(rows.map((v) => JSON.stringify([v.id, v.key])));
  return b.baselines.filter(
    (x) => watched.has(x.id) && !present.has(JSON.stringify([x.id, x.key])),
  );
}
export function acknowledge(b: Book, actor: string, day: string) {
  const rows = watchChanges(b, day);
  const current = new Set(rows.map((v) => JSON.stringify([v.id, v.key])));
  const ids = new Set(b.data.watch.map((v) => v.id));
  b.baselines = b.baselines.filter(
    (v) => ids.has(v.id) && !current.has(JSON.stringify([v.id, v.key])),
  );
  for (const v of rows) {
    b.baselines.push({ id: v.id, key: v.key, value: v.value, at: day });
    if (v.hit)
      journal(
        b,
        actor,
        '变动订阅',
        v.id,
        v.label.slice(0, 512),
        v.before + ' → ' + v.value,
        '已查看',
      );
  }
}
