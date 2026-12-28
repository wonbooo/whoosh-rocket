import type { InventoryGroup } from '../operations/inventory';
import { round } from '../operations/model';
import { iso, move } from '../insights/dates';
import { key, type Line } from '../insights/lines';
import { alternatives, type Profile } from './vendors';
import type { Sheet } from '../office/files';
export const demandModes = ['累计需求取较大值', '独立增量叠加'] as const;
export type Allocation = {
  ref: string;
  due: string;
  qty: number;
  max?: number;
};
export type Forecast = {
  mode: (typeof demandModes)[number];
  season: number;
  holiday: number;
  buffer: number;
  budget?: number;
  currency: string;
  unitCost?: number;
  quantity?: number;
  reason: string;
  demand: Allocation[];
};
export const forecastDefaults = (g: InventoryGroup): Forecast => ({
  mode: demandModes[0],
  season: 100,
  holiday: 0,
  buffer: 0,
  currency: g.policy?.currency ?? '',
  unitCost: g.policy?.cost,
  reason: '',
  demand: [],
});
export function orderDemand(g: InventoryGroup, rows: Line[], day: string) {
  const r = g.r;
  return rows
    .filter(
      (x) =>
        x.org === r.org &&
        x.item === r.item &&
        (x.spec ?? '') === (r.spec ?? '') &&
        x.unit === r.unit &&
        x.due &&
        x.due > day &&
        x.balance != null &&
        x.balance > 0,
    )
    .map((x) => ({
      ref: x.bill + ' / ' + x.entry,
      due: x.due!,
      max: x.balance,
      qty: 0,
    }));
}
function check(g: InventoryGroup, day: string, o: Forecast) {
  const a = g.plan;
  if (
    a.issues.length ||
    a.suggestion == null ||
    a.daily == null ||
    a.free == null ||
    a.safety == null ||
    !g.incoming
  )
    throw new Error(a.issues.join(' · ') || '基础数据未核全，暂停补货建议');
  const length = a.period + o.holiday + o.buffer;
  if (
    ![o.holiday, o.buffer, length].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 730,
    ) ||
    length < 1
  )
    throw new Error('计划覆盖需在 1–730 天内，缓冲天数需为非负整数');
  const end = move(day, length);
  if (!g.policy?.horizon || g.policy.horizon < end)
    throw new Error('请先核对在途至 ' + end);
  if (!(o.season > 0 && o.season <= 1000))
    throw new Error('季节系数需大于 0 且不超过 1000%');
  if (
    [o.budget, o.unitCost, o.quantity].some(
      (n) => n != null && (!Number.isFinite(n) || n < 0 || n > 1e12),
    )
  )
    throw new Error('预算、价格或数量超出有效区间');
  if (o.unitCost === 0) throw new Error('参考单价为零，请核实或留空');
  if ((o.budget != null || o.unitCost != null) && !o.currency.trim())
    throw new Error('计价时请先确认币别');
  const sales = new Map<string, number>(),
    refs = new Set<string>();
  for (const s of o.demand) {
    if (!s.ref.trim() || refs.has(s.ref.trim()))
      throw new Error('销售需求编号为空或重复');
    if (iso(s.due) !== s.due || s.due <= day || s.due > end)
      throw new Error('销售交期应在次日至 ' + end + ' 间');
    if (
      !Number.isFinite(s.qty) ||
      s.qty < 0 ||
      s.qty > 1e12 ||
      (s.max != null && s.qty > s.max)
    )
      throw new Error('分配数量需在 0 与未交量之间');
    refs.add(s.ref.trim());
    sales.set(s.due, round((sales.get(s.due) ?? 0) + s.qty));
  }
  return {
    length,
    end,
    sales,
    free: a.free,
    safety: a.safety,
    rate: round((a.daily * o.season) / 100),
  };
}
export function forecast(
  g: InventoryGroup,
  day: string,
  o: Forecast,
  profiles: Profile[] = [],
) {
  const a = g.plan,
    r = g.r;
  const { length, end, sales, free, safety, rate } = check(g, day, o);
  const supply = new Map<string, number>();
  for (const s of g.incoming!)
    if (s.due && s.due > day && s.due <= end)
      supply.set(s.due, round((supply.get(s.due) ?? 0) + s.qty!));
  let sold = 0,
    arrived = 0,
    peak = 0,
    firstRisk = '',
    firstGap = '';
  const timeline = Array.from({ length }, (_, i) => {
    const date = move(day, i + 1),
      inbound = supply.get(date) ?? 0,
      order = sales.get(date) ?? 0;
    sold = round(sold + order);
    arrived = round(arrived + inbound);
    const normal = round(rate * (i + 1)),
      need =
        o.mode === demandModes[0]
          ? Math.max(normal, sold)
          : round(normal + sold);
    const remaining = round(free + arrived - need),
      missing = Math.max(0, round(safety - remaining));
    if (!firstRisk && remaining < -1e-7) firstRisk = date;
    if (!firstGap && missing > 1e-7) firstGap = date;
    peak = Math.max(peak, missing);
    return { date, inbound, order, normal, sold, need, remaining, missing };
  });
  const pack = a.pack;
  const lot = (gap: number) => {
    const required = gap > 1e-7 ? Math.max(a.minimum, gap) : 0;
    return pack ? round(Math.ceil(round(required / pack)) * pack) : required;
  };
  const suggested = lot(peak);
  const quantity = o.quantity ?? suggested;
  if (o.quantity != null && !o.reason.trim())
    throw new Error('人工调整需填写复核理由');
  if (
    quantity > 0 &&
    (quantity < a.minimum ||
      (pack && !Number.isInteger(round(quantity / pack))))
  )
    throw new Error('调整量需满足起订量和包装倍数');
  const cost = o.unitCost != null ? round(quantity * o.unitCost) : undefined;
  const excess = (amount?: number) =>
    o.budget == null || amount == null
      ? undefined
      : Math.max(0, round(amount - o.budget!));
  const shipment = a.lead + o.holiday + o.buffer;
  const eta = move(day, shipment);
  const candidates = alternatives(
    profiles,
    r.item!,
    r.spec ?? '',
    r.unit!,
    o.currency,
    quantity,
    day,
    false,
  )
    .map(({ p, v, cost, conflict, eligible }) => {
      const onTime = p.score?.timeliness ?? p.kept;
      const quality = p.score?.quality;
      const lead = v.lead ? v.lead + o.holiday + o.buffer : undefined;
      const arrives = lead == null ? '' : move(day, lead);
      const issues = [
        !eligible ? (conflict ? '同档多价' : '资质或风险待核') : '',
        !lead
          ? '交期待补'
          : firstRisk && arrives > firstRisk
            ? '赶不上缺货日'
            : arrives > end
              ? '超出窗口'
              : firstGap && arrives > firstGap
                ? '晚于首次安全缺口'
                : '',
        excess(cost) ? '超预算' : '',
        quality != null && quality < 0.95 ? '检验合格率低于 95%' : '',
        onTime != null && onTime < 0.8 ? '按期交付低于 80%' : '',
      ].filter(Boolean);
      const confidence =
        onTime != null && quality != null && p.score?.score != null;
      return {
        v,
        cost,
        arrives,
        issues,
        quality,
        onTime,
        confidence,
        score: p.score?.score,
        over: excess(cost),
        risk: p.risk,
      };
    })
    .sort(
      (a, b) =>
        a.issues.length - b.issues.length ||
        Number(b.confidence) - Number(a.confidence) ||
        a.cost - b.cost ||
        (b.score ?? 0) - (a.score ?? 0) ||
        a.arrives.localeCompare(b.arrives),
    );
  const best = candidates.find((t) => !t.issues.length && t.confidence);
  const onTimeNeed = timeline
    .filter((t) => t.date >= eta)
    .reduce((n, t) => Math.max(n, t.missing), 0);
  const regular = lot(onTimeNeed);
  const urgent = timeline
    .filter((t) => t.date < eta)
    .reduce((n, t) => Math.max(n, t.missing), 0);
  const left = Math.max(urgent, round(onTimeNeed - quantity));
  const lastOrder = firstGap ? move(firstGap, -shipment) : '';
  const capital =
    g.policy?.cost != null && g.policy.currency
      ? round(g.policy.cost * g.qty)
      : undefined;
  const proof = timeline.map((t) => {
    const after = round(t.remaining + (t.date >= eta ? quantity : 0));
    return { ...t, after, uncovered: Math.max(0, round(safety - after)) };
  });
  const keyId = key(g.id, day, end);
  return {
    keyId,
    rate,
    free,
    safety,
    end,
    firstRisk,
    firstGap,
    eta,
    lastOrder,
    peak,
    suggested,
    quantity,
    cost,
    excess: excess(cost),
    timeline: proof,
    candidates,
    best,
    capital,
    left,
    regular,
    urgent,
    beforeArrival: proof
      .filter((t) => t.date < eta)
      .reduce((n, t) => Math.max(n, -t.remaining), 0),
  };
}
export type Projection = ReturnType<typeof forecast>;
export function forecastSheets(
  g: InventoryGroup,
  day: string,
  o: Forecast,
  f: Projection,
  source: string,
): Sheet[] {
  const r = g.r;
  return [
    {
      name: '补货计划',
      rows: [
        ['参数', '内容'],
        ['来源', source],
        ['库存日', day],
        ['组织', r.org],
        ['货主', r.owner],
        ['仓库', r.warehouse],
        ['物料', r.item],
        ['规格', r.spec],
        ['单位', r.unit],
        ['历史日均', g.plan.daily],
        ['季节系数 %', o.season],
        ['销售合并', o.mode],
        ['采购 / 复核天', g.plan.lead + ' / ' + g.plan.cycle],
        ['假日 / 风险缓冲天', o.holiday + ' / ' + o.buffer],
        ['已核开端可用', f.free],
        ['安全库存', f.safety],
        ['最高缺口', f.peak],
        ['首次缺货', f.firstRisk],
        ['预计到货', f.eta],
        ['建议下单不晚于', f.lastOrder],
        ['起订量', g.plan.minimum],
        ['包装倍数', g.plan.pack],
        ['首次安全缺口', f.firstGap],
        ['覆盖全期需提前到货的建议量', f.suggested],
        ['到货前最高安全缺口', f.urgent],
        ['到货前实际短缺峰值', f.beforeArrival],
        ['按正常交期仅覆盖到货日起的建议量', f.regular],
        ['复核后数量', f.quantity],
        ['调整理由', o.reason],
        ['未覆盖安全缺口', f.left],
        ['货币', o.currency],
        ['预算', o.budget],
        ['参考单价', o.unitCost],
        ['参考成本', f.cost],
        ['参考超支', f.excess],
        ['库存占用', f.capital],
        ['占用币别', g.policy?.currency],
        ['优先比较供应商', f.best?.v.vendor],
        [
          '提示',
          '全期建议与正常交期建议是两种测算，不应相加。到货前的安全缺口须另行处理。到货日先收货再消耗。',
        ],
      ],
    },
    {
      name: '逐日依据',
      rows: [
        [
          '日期',
          '当日在途到货',
          '当日销售分配',
          '累计预测',
          '累计销售',
          '累计需求',
          '预计余量',
          '相对安全库存缺口',
          '按复核量到货后余量',
          '未覆盖安全缺口',
        ],
        ...f.timeline.map((t) => [
          t.date,
          t.inbound,
          t.order,
          t.normal,
          t.sold,
          t.need,
          t.remaining,
          t.missing,
          t.after,
          t.uncovered,
        ]),
      ],
    },
    {
      name: '销售分配',
      rows: [
        ['单号及行号', '日期', '未交量', '未预留且分配给本组'],
        ...o.demand.map((d) => [d.ref, d.due, d.max, d.qty]),
      ],
    },
    {
      name: '供方候选',
      rows: [
        [
          '编码',
          '名称',
          '报价编号',
          '起订量',
          '单价',
          '含税运费',
          '总额',
          '币别',
          '超预算',
          '预计到货',
          '准时率',
          '合格率',
          '评分',
          '风险',
          '待核',
        ],
        ...f.candidates.map((c) => [
          c.v.vendor,
          c.v.name,
          c.v.ref,
          c.v.qty,
          c.v.price,
          c.v.freight,
          c.cost,
          c.v.currency,
          c.over,
          c.arrives,
          c.onTime,
          c.quality,
          c.score,
          c.risk,
          c.issues.join('、') || (!c.confidence ? '缺完整评分' : ''),
        ]),
      ],
    },
  ];
}
