import { lineAmount } from '../procurement/amounts';
import { money, round, shift, row, type Row } from '../procurement/model';
import { lot } from '../procurement/pricing';
import { stockKey, orderKey, skuKey, type Entry } from './catalog';
import type { Book, Simulation } from './records';

export const standard: Simulation = {
  days: 14,
  lead: 0,
  cover: 2,
  cost: 10,
  holding: 18,
  season: 100,
  holiday: 0,
  service: 95,
  growth: 0,
  delay: 0,
  price: 0,
  exclude: '',
  window: 30,
  mode: '均衡',
  basis: '取较大值',
  safety: 100,
};
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export const sum = <T>(rows: T[], fn: (v: T) => number) =>
  round(rows.reduce((n, t) => n + fn(t), 0));
export const by = <T>(rows: T[], key: (v: T) => string) => {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row),
      arr = result.get(k) ?? [];
    arr.push(row);
    result.set(k, arr);
  }
  return result;
};
export const mean = (values: number[]) =>
  values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const deviation = (v: number[]) => {
  const avg = mean(v);
  return Math.sqrt(mean(v.map((x) => (x - avg) ** 2)));
};
export function verifySimulation(o: Simulation) {
  for (const [k, n] of Object.entries(o))
    if (
      typeof n === 'number' &&
      (!Number.isFinite(n) ||
        n < (['price', 'growth'].includes(k) ? -100 : 0) ||
        n >
          (
            {
              cost: 1e8,
              holiday: 365,
              delay: 365,
              days: 365,
              lead: 365,
              cover: 365,
              holding: 100,
              service: 99,
              window: 90,
            } as Record<string, number>
          )[k] ||
        n > 1e8)
    )
      throw Error('模拟参数超出范围');
  if (
    !o.days ||
    ![7, 30, 90].includes(o.window) ||
    ![90, 95, 98, 99].includes(o.service) ||
    ![o.days, o.lead, o.cover, o.delay, o.holiday].every(Number.isInteger)
  )
    throw Error('请核对计划天数、预测窗口和服务水平');
}
export const promiseMap = (b: Book, day: string) =>
  new Map(
    [
      ...by(
        b.data.promises.filter((p) => p.date <= day),
        orderKey,
      ),
    ].map(([k, v]) => [
      k,
      v.sort((a, b) => a.revision - b.revision || a.date.localeCompare(b.date)),
    ]),
  );
export function leadStats(orders: Entry<'orders'>[], day: string) {
  const actual = orders.filter(
    (p) =>
      p.arrived &&
      p.arrived <= day &&
      p.arrived >= p.date &&
      !['已取消', '未审核'].includes(p.status),
  );
  const days = actual.map((p) => daysBetween(p.arrived, p.date)),
    late = actual.map((p) => Math.max(0, daysBetween(p.arrived, p.due)));
  return {
    samples: days.length,
    avg: round(mean(days)),
    sd: round(deviation(days)),
    late: days.length
      ? round(late.filter((v) => v > 0).length / days.length)
      : undefined,
    delay: mean(late),
  };
}
function history(
  rows: Entry<'usage'>[],
  r: Entry<'stock'>,
  day: string,
  calendar: (dayIndex: number) => string,
) {
  const usage = new Map<string, number>(),
    outliers = new Set<string>();
  for (const x of rows) {
    if (!r.since || x.date < r.since || x.date >= day) continue;
    if (x.outlier === '是') outliers.add(x.date);
    else usage.set(x.date, (usage.get(x.date) ?? 0) + x.qty);
  }
  const days = r.since
    ? Math.max(0, Math.min(365, daysBetween(day, r.since)))
    : 0;
  const recent = (n: number) =>
    Array.from({ length: Math.min(days, n) }, (_, i) => {
      const date = calendar(i - Math.min(days, n));
      return outliers.has(date) ? undefined : (usage.get(date) ?? 0);
    });
  const range = (n: number) => recent(n).filter((x) => x !== undefined);
  const avg = (n: number) => {
    if (days < n) return;
    const sample = range(n);
    return sample.length ? round(mean(sample)) : undefined;
  };
  return {
    avg7: avg(7),
    avg30: avg(30),
    avg90: avg(90),
    days,
    range,
    get values() {
      return recent(days);
    },
    outliers: outliers.size,
  };
}
const zScore = (service: number) =>
  ({ 90: 1.282, 95: 1.645, 98: 2.054, 99: 2.326 })[service] ?? 1.645;
function safetyStock(
  rate: number,
  sd: number,
  lead: number,
  spread: number,
  delay: number,
  o: Simulation,
  r: Entry<'stock'>,
) {
  const dynamic = Math.ceil(
    zScore(o.service) * Math.sqrt(lead * sd ** 2 + (rate * spread) ** 2) +
      delay * rate,
  );
  return round((Math.max(dynamic, rate * o.cover, r.safety) * o.safety) / 100);
}
function backtest(
  data: ReturnType<typeof history>,
  o: Simulation,
  r: Entry<'stock'>,
) {
  const series = data.values;
  const lead = Math.max(1, o.lead || r.lead);
  const records = [];
  for (let i = 7; i + lead <= series.length; i++) {
    const observed = series
      .slice(Math.max(0, i - o.window), i)
      .filter((v) => v !== undefined);
    const actual = series.slice(i, i + lead);
    if (observed.length < 5 || actual.includes(undefined)) continue;
    const rate = mean(observed);
    const proposed = safetyStock(rate, deviation(observed), lead, 0, 0, o, r);
    const error = sum(actual, (n) => n ?? 0) - lead * rate;
    records.push({ error, proposed });
  }
  return records.length
    ? {
        n: records.length,
        old: records.filter((x) => x.error > r.safety).length,
        new: records.filter((x) => x.error > x.proposed).length,
        capital: money(
          (mean(records.map((x) => x.proposed)) - r.safety) * r.cost,
        ),
      }
    : undefined;
}
// 到货或明确需求发生变动的两天之间，预计结余只会下降或持平。
// 在区间末尾算缺口，通过二分找到首次跌破阈值的日期。展开某行时才生成逐日明细。
function project(
  available: number,
  safety: number,
  daily: number,
  basis: Simulation['basis'],
  days: number,
  supply: Map<number, number>,
  required: Map<number, number>,
  calendar: (index: number) => string,
) {
  const needAt = (i: number, total: number) =>
    round(
      basis === '取较大值'
        ? Math.max(daily * i, total)
        : basis === '仅预测'
          ? daily * i
          : basis === '仅明确需求'
            ? total
            : daily * i + total,
    );
  const transitions = [...new Set([1, ...supply.keys(), ...required.keys()])]
    .filter((i) => i >= 1 && i <= days)
    .sort((a, b) => a - b);
  let inbound = 0,
    explicit = 0,
    worst = 0,
    gap = 0,
    first = '',
    atRisk = '',
    forecast = 0,
    below = 0,
    minimum = Infinity;
  for (let k = 0; k < transitions.length; k++) {
    const start = transitions[k],
      end = (transitions[k + 1] ?? days + 1) - 1;
    inbound = round(inbound + (supply.get(start) ?? 0));
    explicit = round(explicit + (required.get(start) ?? 0));
    const leftAt = (i: number) =>
      round(available + inbound - needAt(i, explicit));
    const firstBelow = (limit: number) => {
      let low = start,
        high = end;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (leftAt(mid) < limit) high = mid;
        else low = mid + 1;
      }
      return low;
    };
    forecast = needAt(end, explicit);
    const left = leftAt(end);
    if (left < 0) {
      const i = firstBelow(0);
      first ||= calendar(i);
      below += end - i + 1;
    }
    if (left < safety) atRisk ||= calendar(firstBelow(safety));
    minimum = Math.min(minimum, left);
    worst = Math.max(worst, -left);
    gap = Math.max(gap, round(safety - left));
  }
  const details = () => {
    let receivedSoFar = 0,
      requested = 0,
      prior = 0;
    return Array.from({ length: days }, (_, i) => {
      const index = i + 1,
        received = supply.get(index) ?? 0,
        orders = required.get(index) ?? 0;
      receivedSoFar = round(receivedSoFar + received);
      requested = round(requested + orders);
      const total = needAt(index, requested),
        need = round(total - prior);
      prior = total;
      return {
        date: calendar(index),
        received,
        orders,
        need,
        left: round(available + receivedSoFar - total),
      };
    });
  };
  return {
    details,
    minimum,
    inbound,
    explicit,
    worst,
    gap,
    first,
    atRisk,
    forecast,
    below,
  };
}
const blockedState = (p: Entry<'orders'>) =>
  p.status === '已取消' || p.status === '未审核';
export function buildPlan(b: Book, day: string, o: Simulation) {
  verifySimulation(o);
  const historyMap = by(b.data.usage, stockKey),
    orders = by(b.data.orders, stockKey),
    demand = by(b.data.demand, stockKey),
    promises = promiseMap(b, day);
  const dates = new Map<number, string>();
  const calendar = (i: number) => {
    let d = dates.get(i);
    if (!d) {
      d = shift(day, i);
      dates.set(i, d);
    }
    return d;
  };
  return [...by(b.data.stock, stockKey)].map(([key, stocks]) => {
    const r = stocks[0],
      problems: string[] = [];
    const historyRows = historyMap.get(key) ?? [],
      trade = orders.get(key) ?? [],
      needs = demand.get(key) ?? [];
    const closed = trade.filter((p) => !blockedState(p) && p.date <= day);
    const current = closed.filter(
      (p) => p.status === '执行中' && p.pending > 0,
    );
    const stats = leadStats(closed, day);
    const period = history(historyRows, r, day, calendar);
    const observations = period.range(o.window),
      avg =
        o.window === 7
          ? period.avg7
          : o.window === 30
            ? period.avg30
            : period.avg90;
    const lead = o.lead || r.lead;
    const reviewDays = lead + o.holiday + o.delay + o.days;
    const end = calendar(reviewDays);
    const validStocks = stocks.filter(
      (t) => t.state === '可用' && (!t.until || t.until >= end),
    );
    const available = sum(validStocks, (t) => t.free);
    if (stocks.some((t) => t.date !== day))
      problems.push('库存日期与业务日不同');
    if (stocks.some((t) => !t.horizon || t.horizon < end))
      problems.push('在途未核对至 ' + end);
    if (!validStocks.length) problems.push('无可用状态或覆盖期内有效批次');
    if (
      stocks.some((t) =>
        [
          'cost',
          'currency',
          'lead',
          'min',
          'pack',
          'safety',
          'status',
          'rate',
          'since',
        ].some((f) => t[f as keyof typeof r] !== r[f as keyof typeof r]),
      )
    )
      problems.push('各批次成本或策略不一致');
    const overdue = current.filter(
      (p) =>
        (promises.get(orderKey(p))?.at(-1)?.due || p.systemDue || p.due) <= day,
    );
    if (overdue.length) problems.push('到期未结 ' + overdue.length + ' 行');
    if (r.status === '停售') problems.push('停售物料暂停补货');
    if (avg == null && r.rate == null && o.basis !== '仅明确需求')
      problems.push('缺完整耗用历史或日耗依据');
    const trend =
      period.avg30 && period.avg7 != null
        ? Math.min(1.5, Math.max(0.5, period.avg7 / period.avg30))
        : 1;
    const daily = round(
      (((r.rate ?? (avg ?? 0) * (0.75 + trend * 0.25)) * o.season) / 100) *
        (1 + o.growth / 100),
    );
    const safety = safetyStock(
      daily,
      deviation(observations),
      lead,
      stats.sd,
      stats.delay,
      o,
      r,
    );
    const supply = new Map<number, number>(),
      required = new Map<number, number>();
    for (const p of current) {
      if (p.supplier === o.exclude) continue;
      const due =
        promises.get(orderKey(p))?.at(-1)?.due || p.systemDue || p.due;
      if (due <= day) continue;
      const date = daysBetween(due, day) + o.delay;
      supply.set(date, (supply.get(date) ?? 0) + p.pending);
    }
    for (const n of needs) {
      const date = Math.max(1, daysBetween(n.due, day));
      required.set(date, (required.get(date) ?? 0) + n.qty);
    }
    const {
      details,
      minimum,
      inbound,
      explicit,
      worst,
      gap,
      first,
      atRisk,
      forecast,
      below,
    } = project(
      available,
      safety,
      daily,
      o.basis,
      reviewDays,
      supply,
      required,
      calendar,
    );
    const price = round(r.cost * (1 + o.price / 100));
    const economic =
      price > 0 && o.holding > 0 && daily > 0
        ? Math.sqrt((2 * 365 * daily * o.cost) / ((price * o.holding) / 100))
        : 0;
    const quantityFor = (mode: Simulation['mode']) => {
      const target =
        mode === '成本优先' && gap > 0
          ? Math.max(gap, Math.min(economic, forecast + safety))
          : mode === '交付优先'
            ? Math.max(gap, round(forecast + safety - available))
            : gap;
      return target > 0 ? lot(target, r.min, r.pack) : 0;
    };
    const qty = quantityFor(o.mode);
    // 即使计划期首日有在途，调出量也不能超过当前可用库存。
    const availableToMove = Math.max(
      0,
      Math.floor(Math.min(available, minimum) - safety),
    );
    const earliest = calendar(lead + o.holiday + o.delay);
    const due = atRisk || end;
    const amount = lineAmount(qty, price);
    if (!Number.isSafeInteger(Math.round(amount * 100)))
      problems.push('计划货款超出可核对范围');
    let timeline: ReturnType<typeof details> | undefined,
      simulation: ReturnType<typeof backtest> | null | undefined;
    return {
      key,
      r,
      stocks,
      needs,
      trade,
      current,
      problems,
      available,
      availableToMove,
      stats,
      period,
      daily,
      safety,
      inbound,
      forecast,
      explicit,
      qty,
      price,
      amount,
      first,
      atRisk,
      due,
      earliest,
      end,
      worst,
      below,
      gap,
      lead,
      quantityFor,
      get timeline() {
        return (timeline ??= details());
      },
      economic: round(economic),
      urgent: due < earliest && qty > 0,
      get backtest() {
        if (simulation === undefined)
          simulation = backtest(period, o, r) ?? null;
        return simulation ?? undefined;
      },
      line: {
        key,
        item: r.item,
        unit: r.unit,
        qty,
        price,
        currency: r.currency,
        due,
        available,
        forecast,
        safety,
        inbound,
        short: worst,
      },
    };
  });
}
export type Plan = ReturnType<typeof buildPlan>[number];
export function planDraft(p: Plan, day: string, quantity = p.qty): Row {
  if (p.problems.length || quantity <= 0 || quantity > p.qty)
    throw Error(p.r.item + ' 请先处理资料问题并确认采购量');
  const r = p.r;
  return row({
    material: r.item,
    name: r.name,
    spec: r.spec,
    group: r.group,
    org: r.org,
    warehouse: r.warehouse,
    owner: r.owner,
    unit: r.unit,
    qty: String(quantity),
    available: String(p.qty),
    currency: r.currency,
    minimum: String(r.min),
    pack: r.pack ? String(r.pack) : '',
    safety: String(p.safety),
    usage: String(p.daily),
    due: p.due,
    priority: p.urgent ? '紧急' : '普通',
    reason: '滚动计划覆盖至 ' + p.end,
    origin: {
      kind: '补货',
      file: '滚动采购计划',
      sheet: '补货计划',
      row: 1,
      group: JSON.stringify([
        day,
        r.org,
        r.owner,
        r.warehouse,
        r.item,
        r.spec,
        r.unit,
      ]),
      max: p.qty,
      item: r.item,
      spec: r.spec,
      unit: r.unit,
      warehouse: r.warehouse,
      org: r.org,
      owner: r.owner,
      stock: String(p.available),
      date: day,
      horizon: p.end,
      inbound: p.inbound,
      mode: '合并',
    },
  });
}
export function transfers(plan: Plan[], p: Plan, b: Book) {
  return plan
    .flatMap((t) => {
      if (
        t.key === p.key ||
        t.problems.length ||
        !t.availableToMove ||
        t.r.org !== p.r.org ||
        t.r.owner !== p.r.owner ||
        skuKey(t.r) !== skuKey(p.r)
      )
        return [];
      const road = b.data.transfer.find(
        (v) =>
          v.org === p.r.org &&
          v.owner === p.r.owner &&
          v.from === t.r.warehouse &&
          v.to === p.r.warehouse &&
          v.unit === p.r.unit &&
          v.currency === p.r.currency,
      );
      if (!road) return [];
      const qty = Math.min(t.availableToMove, p.qty, road.limit ?? Infinity);
      if (!qty) return [];
      const remaining = p.qty > qty ? lot(p.qty - qty, p.r.min, p.r.pack) : 0;
      return [
        {
          road,
          t,
          qty,
          remaining,
          cost: money(road.fixed + qty * road.cost),
          total: money(road.fixed + qty * road.cost + p.price * remaining),
          eta: shift(p.r.date, road.days),
        },
      ];
    })
    .sort((a, b) => a.total - b.total);
}
export function substitutes(
  plan: Plan[],
  p: Plan,
  b: Book,
  day: string,
  supplier = '',
  product = '',
) {
  return b.data.substitutes.flatMap((v) => {
    const direct = skuKey(v) === skuKey(p.r);
    const reversed =
      v.mode === '双向' &&
      v.sub === p.r.item &&
      v.subUnit === p.r.unit &&
      v.subSpec === p.r.spec;
    if (
      (!direct && !reversed) ||
      v.technical !== '通过' ||
      v.quality !== '通过' ||
      v.from > day ||
      v.until < p.due ||
      (v.supplier && v.supplier !== supplier) ||
      (v.product && v.product !== product)
    )
      return [];
    const ratio = direct ? v.ratio : 1 / v.ratio;
    const t = plan.find(
      (t) =>
        !t.problems.length &&
        t.r.org === p.r.org &&
        t.r.owner === p.r.owner &&
        t.r.warehouse === p.r.warehouse &&
        t.r.item === (direct ? v.sub : v.item) &&
        t.r.unit === (direct ? v.subUnit : v.unit) &&
        t.r.spec === (direct ? v.subSpec : v.spec),
    );
    if (!t) return [];
    const qty = Math.min(p.qty, Math.floor(t.availableToMove / ratio)),
      consumed = round(qty * ratio);
    return [
      {
        v,
        t,
        ratio,
        qty,
        consumed,
        saving:
          t.r.currency === p.r.currency
            ? money(qty * p.price - consumed * t.price)
            : undefined,
      },
    ];
  });
}
