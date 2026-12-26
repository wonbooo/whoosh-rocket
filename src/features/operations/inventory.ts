import { group, key, sum, type Line } from '../insights/lines';
import { inventoryValues } from '../insights/controls';
import { distance, move } from '../insights/dates';
import { type Book, type Row, round, stockId, inventoryId } from './model';
const eps = 1e-7;
export type PlanOptions = {
  history: number;
  slow: number;
  lead: number;
  cycle: number;
  safety?: number;
};
export const planDefaults: PlanOptions = {
  history: 30,
  slow: 90,
  lead: 7,
  cycle: 7,
};
export function stockDetails(data: Book) {
  const by = new Map(data.tables.locations?.map((r) => [inventoryId(r), r]));
  return (data.tables.stock ?? []).map((r) => {
    const loc = by.get(inventoryId(r));
    const values = inventoryValues(r);
    const restrictions = [loc?.frozen, loc?.testing, loc?.other];
    const held = restrictions.every((v) => v != null)
      ? round(restrictions.reduce((a, v) => a + v!, 0))
      : undefined;
    const residual =
      held != null && values.delta != null
        ? round(values.delta - held)
        : undefined;
    const conflict = residual != null && Math.abs(residual) > eps;
    const basis =
      r.qty == null ||
      r.qty < 0 ||
      r.reserved == null ||
      r.reserved < 0 ||
      r.reserved > r.qty ||
      r.available == null ||
      r.available < 0;
    const partial =
      held == null && restrictions.some((v) => v != null && v > eps);
    const restricted =
      (r.available ?? 0) > eps &&
      /^(冻结|待检|不合格|禁用|不可用|隔离|报废)/.test(r.stockState ?? '');
    const issue = basis
      ? '库存或预留需核实'
      : (restricted ? '限制状态下仍有可用量' : '') ||
        values.issue ||
        (conflict ? '独立限制与来源不符' : partial ? '存在尚未核全的限制' : '');
    const status = basis
      ? '基础数量异常'
      : !issue
        ? '数量一致'
        : restricted
          ? '库存状态待核对'
          : partial
            ? '独立限制未核全'
            : residual != null && Math.abs(residual) <= eps
              ? '与独立限制吻合，待确认'
              : values.delta! < 0
                ? '来源可用量偏高'
                : conflict
                  ? '限制后仍有差额'
                  : '来源可用量偏低';
    return { r, loc, ...values, held, residual, issue, status };
  });
}
export type StockPoint = ReturnType<typeof stockDetails>[number];
export type Layer = {
  date?: string;
  ref: string;
  qty: number;
  days?: number;
  value?: number;
  bucket: string;
  idle: boolean;
};
type Flow = {
  ordered: Row[];
  layers: Layer[];
  lastUse?: string;
  lastOut?: string;
  consumed: number;
  covered: number;
  start: string;
  fullWindow: boolean;
  balance: number;
  period: number;
  cost?: number;
};
function fifo(
  day: string,
  qty: number,
  p: Row | undefined,
  movements: Row[] | undefined,
  options: PlanOptions,
): Flow | string {
  if (!p?.date || p.opening == null || !p.through)
    return '缺少期初数量或流水覆盖范围';
  if (p.through !== day || p.date > day) return '流水核对至必须与快照日一致';
  if (p.openingDate && p.openingDate >= p.date)
    return '期初入库日应早于流水开始日';
  if (!movements) return '未提供库存流水表';
  const ordered = movements
    .slice()
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || (a.priority ?? 0) - (b.priority ?? 0),
    );
  const queue: { date?: string; ref: string; qty: number }[] = [];
  if (p.opening > 0)
    queue.push({ date: p.openingDate, ref: '期初', qty: p.opening });
  let balance = p.opening,
    cursor = 0,
    consumed = 0,
    lastUse: string | undefined,
    lastOut: string | undefined;
  const start = move(day, 1 - options.history),
    covered = distance(day, p.date) + 1;
  for (const [stamp, rows] of group(ordered, (r) => r.date)) {
    if (stamp < p.date || stamp > day) return '流水日期超出覆盖范围';
    const direction = (r: Row) => r.kind === '入库' || r.kind === '退回入库';
    if (
      new Set(rows.map(direction)).size > 1 &&
      (rows.some((r) => r.priority == null) ||
        new Set(rows.map((r) => r.priority)).size !== rows.length)
    )
      return stamp + ' 出入库先后不清，请补同日顺序';
    for (const row of rows) {
      const n = row.qty!;
      if (n <= 0 || !Number.isFinite(n)) return '流水数量无效';
      if (direction(row)) {
        queue.push({ date: stamp, qty: n, ref: row.bill + ' / ' + row.entry });
        balance = round(balance + n);
      } else {
        if (row.kind !== '消耗' && row.kind !== '其他出库')
          return '出入库方向未确认';
        balance = round(balance - n);
        if (balance < -eps) return stamp + ' 出库超过当时结存';
        lastOut = stamp;
        if (row.kind === '消耗') {
          lastUse = stamp;
          if (stamp >= start) consumed = round(consumed + n);
        }
        let cut = n;
        while (cut > eps && cursor < queue.length) {
          const first = queue[cursor];
          const used = Math.min(cut, first.qty);
          cut = round(cut - used);
          first.qty = round(first.qty - used);
          if (first.qty <= eps) cursor++;
        }
      }
    }
  }
  const left = queue.slice(cursor).filter((l) => l.qty > eps);
  if (
    Math.abs(balance - qty) > eps ||
    Math.abs(sum(left, (l) => l.qty) - qty) > eps
  )
    return '流水结存 ' + balance + ' 与快照 ' + qty + ' 不符';
  const layers = left.map((l) => {
    const days = l.date ? distance(day, l.date) : undefined;
    const bucket =
      days == null
        ? '期初日期未知'
        : days < 30
          ? '0–29 天'
          : days < 60
            ? '30–59 天'
            : days < 90
              ? '60–89 天'
              : days < 180
                ? '90–179 天'
                : '180 天及以上';
    const idle =
      days != null &&
      days >= options.slow &&
      covered >= options.slow &&
      (!lastOut || distance(day, lastOut) >= options.slow);
    return {
      ...l,
      days,
      bucket,
      idle,
      value: p.cost == null ? undefined : round(l.qty * p.cost),
    };
  });
  return {
    ordered,
    layers,
    lastUse,
    lastOut,
    consumed,
    covered,
    start,
    fullWindow: covered >= options.history,
    balance,
    period: options.history,
    cost: p.cost,
  };
}

function recommendation(
  pts: StockPoint[],
  p: Row | undefined,
  flow: Flow | undefined,
  incoming: Row[] | undefined,
  options: PlanOptions,
  day: string,
  flowError: string,
) {
  const reasons: string[] = [];
  const source = new Set(pts.map((v) => v.r.threshold));
  const safety =
    p?.threshold ??
    options.safety ??
    (source.size === 1 ? pts[0].r.threshold : undefined);
  const lead = p?.lead ?? options.lead,
    cycle = p?.cycle ?? options.cycle,
    period = lead + cycle;
  const minimum = p?.minOrder ?? 0,
    pack = p?.pack;
  if (
    !Number.isInteger(period) ||
    lead < 0 ||
    cycle < 0 ||
    period < 1 ||
    period > 730
  )
    reasons.push('采购与复核周期合计需在 1–730 天内');
  const to = move(day, Math.min(730, Math.max(0, period)));
  if (pts.some((v) => v.issue)) reasons.push('库存可用量待核对');
  if (!flow) reasons.push(flowError);
  else if (!flow.fullWindow)
    reasons.push('消耗窗口不足 ' + options.history + ' 天');
  if (safety == null || !Number.isFinite(safety) || safety < 0)
    reasons.push('安全量缺失或不一致');
  if (!incoming || !p?.horizon || p.horizon < to)
    reasons.push('在途清单未核对至 ' + to);
  const onTime = (incoming ?? []).filter((r) => r.due! > day && r.due! <= to);
  const overdue = (incoming ?? []).filter((r) => r.due! <= day);
  // 快照当天未确认是否已到货的订单不可再次计入可用量。
  if (overdue.length) reasons.push('有已到期的在途采购，先核对收货');
  const inbound = incoming ? round(sum(onTime, (r) => r.qty!)) : undefined;
  const free = pts.some((s) => !!s.issue)
    ? undefined
    : round(sum(pts, (x) => x.r.available!));
  const daily = flow?.fullWindow
    ? round(flow.consumed / options.history)
    : undefined;
  const base = {
    lead,
    cycle,
    safety,
    period,
    minimum,
    pack,
    to,
    inbound,
    overdue,
    free,
    daily,
    issues: reasons,
  };
  if (
    reasons.length ||
    free == null ||
    inbound == null ||
    daily == null ||
    safety == null
  )
    return {
      ...base,
      status: '待核对',
      suggestion: undefined,
      gap: undefined,
      firstRisk: undefined,
      target: undefined,
    };
  const target = round(daily * period + safety);
  const gap = Math.max(0, round(target - free - inbound));
  const demand = gap > eps ? Math.max(minimum, gap) : 0;
  const suggestion = pack
    ? round(Math.ceil(round(demand / pack)) * pack)
    : demand;
  let firstRisk: string | undefined,
    prior = 0;
  for (const r of onTime.slice().sort((a, b) => a.due!.localeCompare(b.due!))) {
    const days = distance(r.due!, day) - 1;
    if (round(free + prior - days * daily) < -eps && daily > 0) {
      firstRisk = move(day, Math.floor(round((free + prior) / daily)) + 1);
      break;
    }
    prior = round(prior + r.qty!);
  }
  if (!firstRisk && daily > 0 && round(free + inbound - period * daily) < -eps)
    firstRisk = move(day, Math.floor(round((free + inbound) / daily)) + 1);
  const status =
    firstRisk && distance(firstRisk, day) <= lead
      ? '提前缺货风险'
      : suggestion > 0
        ? '建议补货'
        : firstRisk
          ? '到货前有缺口'
          : '无需补货';
  return { ...base, target, gap, suggestion, firstRisk, status };
}
export function inventoryReport(data: Book, options: PlanOptions) {
  if (
    ![options.history, options.slow, options.lead, options.cycle].every(
      Number.isSafeInteger,
    ) ||
    options.history < 1 ||
    options.history > 730 ||
    options.slow < 1 ||
    options.slow > 3650 ||
    options.lead < 0 ||
    options.cycle < 0 ||
    options.lead + options.cycle < 1 ||
    options.lead + options.cycle > 730 ||
    (options.safety != null &&
      (!Number.isFinite(options.safety) || options.safety < 0))
  )
    throw new Error('请核对消耗天数、呆滞天数、采购周期及安全量');
  const details = stockDetails(data);
  const groups = group(details, (v) => stockId(v.r));
  const limits = new Map(data.tables.policy?.map((p) => [stockId(p), p]));
  const moves = group(data.tables.moves ?? [], stockId),
    supply = group(data.tables.incoming ?? [], stockId);
  const notes: string[] = [];
  const ids = new Set(details.map((x) => inventoryId(x.r)));
  const orphan = (data.tables.locations ?? []).filter(
    (r) => !ids.has(inventoryId(r)),
  );
  if (orphan.length)
    notes.push(orphan.length + ' 条库位未匹配库存标识，未加入展示。');
  const unassignedMoves = new Set<string>(),
    unassignedSupply = new Set<string>();
  const sameItem = (r: Row) => key(r.org, r.item);
  for (const [label, list, set] of [
    ['流水', moves, unassignedMoves],
    ['在途', supply, unassignedSupply],
  ] as const) {
    for (const [id, rows] of list)
      if (!groups.has(id) && rows.length) set.add(sameItem(rows[0]));
    if (set.size)
      notes.push(
        label +
          '存在同物料未匹配行。相关组暂停' +
          (label === '流水' ? '结存和补货计算。' : '补货计算。'),
      );
  }
  for (const [label, list] of [
    ['库存参数', limits],
    ['流水', moves],
    ['在途', supply],
  ] as const) {
    const unknown = [...list.keys()].filter((k) => !groups.has(k));
    if (unknown.length)
      notes.push(
        unknown.length +
          ' 组' +
          label +
          '未匹配当前库存，请核对组织、货主、仓库、物料、规格和单位。',
      );
  }
  const byItem = Array.from(groups, ([id, pts]) => {
    const p = limits.get(id),
      qty = round(sum(pts, (x) => x.r.qty!));
    const transactions = data.tables.moves ? (moves.get(id) ?? []) : undefined;
    const arrivals = data.tables.incoming ? (supply.get(id) ?? []) : undefined;
    const itemKey = sameItem(pts[0].r);
    const result = unassignedMoves.has(itemKey)
      ? '同物料存在未匹配的流水'
      : fifo(data.day, qty, p, transactions, options);
    const flow = typeof result === 'string' ? undefined : result,
      issue = typeof result === 'string' ? result : '';
    const plan = recommendation(
      pts,
      p,
      flow,
      unassignedSupply.has(itemKey) ? undefined : arrivals,
      options,
      data.day,
      issue,
    );
    if (unassignedSupply.has(itemKey))
      plan.issues.push('同物料存在未匹配的在途采购');
    const idle = flow?.layers.filter((l) => l.idle) ?? [];
    const idleUnknown =
      !!flow &&
      flow.layers.some(
        (l) =>
          (l.days == null || l.days >= options.slow) &&
          (!flow.lastOut || distance(data.day, flow.lastOut) >= options.slow) &&
          (l.days == null || flow.covered < options.slow),
      );
    return {
      id,
      r: pts[0].r,
      pts,
      qty,
      flow,
      issue,
      plan,
      policy: p,
      incoming: arrivals,
      transactions,
      idleUnknown,
      idle: flow && !idleUnknown ? round(sum(idle, (x) => x.qty)) : undefined,
      idleValue:
        flow && !idleUnknown && p?.cost != null
          ? round(sum(idle, (x) => x.value!))
          : undefined,
    };
  });
  return { byItem, details, notes };
}
export type Inventory = ReturnType<typeof inventoryReport>;
export type InventoryGroup = Inventory['byItem'][number];
export const pointLabel = (r: Line) =>
  [r.itemName, r.item, r.spec].filter(Boolean).join(' · ');
export const locationKey = (point: StockPoint) =>
  point.loc?.aisle && point.loc?.bay && point.loc?.level
    ? key(
        point.r.org,
        point.r.warehouse,
        point.loc.zone,
        point.loc.aisle,
        point.loc.bay,
        point.loc.level,
      )
    : undefined;
