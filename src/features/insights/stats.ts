import { addMonths, distance, move } from './dates';
import {
  bills,
  key,
  distinct,
  fmt,
  group,
  itemLabel,
  materialKey,
  pairKey,
  sum,
  supplierKey,
  vendorLabel,
  type Line,
  type DataSet,
  dimensionKey,
} from './lines';
import { catalog, type InsightSettings } from './registry';
export interface Metric {
  name: string;
  value: number | undefined;
  unit: string;
  hint?: string;
}
export interface Point {
  label: string;
  value: number | undefined;
  rows: Line[];
  detail?: string;
  warning?: boolean;
}
export interface Plot {
  name: string;
  unit: string;
  type: 'bar' | 'line' | 'days' | 'grid';
  points: Point[];
}
export interface Stats {
  metrics: Metric[];
  plots: Plot[];
  notes: string[];
}
export const percent = (part: number, total: number) =>
  total > 0 ? (100 * part) / total : undefined;
export const thresholdMet = (n: number | undefined, t: number) =>
  n != null && n >= t - 1e-9;
const sorted = (points: Point[]) =>
  points.sort(
    (a, b) =>
      (b.value ?? -Infinity) - (a.value ?? -Infinity) ||
      a.label.localeCompare(b.label, 'zh'),
  );
export function priceGroups(rows: Line[]) {
  const month = rows.reduce(
    (prev, r) => (r.date.slice(0, 7) > prev ? r.date.slice(0, 7) : prev),
    '',
  );
  const comps: Point[] = [],
    cost: Point[] = [];
  let base = 0,
    compared = 0,
    total = 0;
  const amount = (items: Line[]) => sum(items, (r) => r.amount!);
  for (const list of group(rows, pairKey).values()) {
    const now = list.filter((r) => r.date.startsWith(month)),
      prior = list.filter((r) => !r.date.startsWith(month));
    if (!now.length) continue;
    const r = now[0],
      label = itemLabel(r) + ' / ' + vendorLabel(r),
      value = amount(now),
      qty = sum(now, (r) => r.qty!);
    total += value;
    if (!prior.length) {
      const miss = {
        label,
        value: undefined,
        rows: list,
        detail: '没有同口径历史价格，排除在可比价差之外',
      };
      comps.push(miss);
      cost.push(miss);
      continue;
    }
    const old = amount(prior) / sum(prior, (r) => r.qty!),
      current = value / qty;
    const impact = value - qty * old,
      change = (current / old - 1) * 100;
    const detail =
      '前期 ' +
      fmt(old, 6) +
      ' → ' +
      month +
      ' ' +
      fmt(current, 6) +
      '，按 ' +
      fmt(qty, 6) +
      ' ' +
      r.unit +
      ' 估算价差 ' +
      fmt(impact, 2) +
      ' ' +
      r.currency;
    base += qty * old;
    compared += value;
    comps.push({ label, value: change, rows: list, detail });
    cost.push({ label, value: impact, rows: list, detail });
  }
  return {
    month,
    changes: sorted(comps),
    cost: sorted(cost),
    impact: base > 0 ? compared - base : undefined,
    coverage: percent(compared, total),
    change: percent(compared - base, base),
  };
}
export function rate(lines: Line[]) {
  return percent(
    sum(lines, (r) => r.good!),
    sum(lines, (r) => r.inspected!),
  );
}
export function streak(rows: Line[], target: number) {
  const months = [...group(rows, (r) => r.date.slice(0, 7))].sort(([a], [b]) =>
    b.localeCompare(a),
  );
  let count = 0,
    last = '';
  for (const [m, g] of months) {
    const n = rate(g);
    if (
      n == null ||
      thresholdMet(n, target) ||
      (last && addMonths(m + '-01', 1).slice(0, 7) !== last)
    )
      break;
    last = m;
    count++;
  }
  return count;
}
export const vendorTitle = (r: Line) => vendorLabel(r);
export function analyze(
  data: DataSet,
  o: InsightSettings,
  today: string,
): Stats {
  const { rows, id, range } = data,
    notes = [...data.notes],
    metrics: Metric[] = [],
    plots: Plot[] = [];
  if (rows.length && distinct(rows, (r) => dimensionKey(id, r)) !== 1)
    throw new Error('请按组织、币别或单位分组后分析');
  const metric = (
    name: string,
    value: number | undefined,
    unit = '',
    hint?: string,
  ) => metrics.push({ name, value, unit, hint });
  const plot = (
    name: string,
    unit: string,
    points: Point[],
    type: Plot['type'] = 'bar',
  ) => plots.push({ name, unit, points, type });
  const count = (a: Line[]) => a.length;
  const points = (
    list: Line[],
    by: (r: Line) => string,
    value: (lines: Line[]) => number | undefined,
    title: (r: Line) => string = by,
  ) =>
    Array.from(group(list, by).values(), (g) => ({
      label: title(g[0]),
      value: value(g),
      rows: g,
    }));
  const ranking = (
    title: string,
    unit: string,
    list: Line[],
    by: (r: Line) => string,
    value: (lines: Line[]) => number | undefined,
    show?: (r: Line) => string,
  ) => plot(title, unit, sorted(points(list, by, value, show)));
  const vendors = (
    title: string,
    unit: string,
    list: Line[],
    v: (g: Line[]) => number | undefined,
  ) => ranking(title, unit, list, supplierKey, v, vendorTitle);
  const trend = (
    unit: string,
    v: (g: Line[]) => number | undefined,
    list = rows,
  ) =>
    plot(
      catalog[id].trend,
      unit,
      points(list, (r) => r.date.slice(0, 7), v).sort((a, b) =>
        a.label.localeCompare(b.label),
      ),
      'line',
    );
  const amt = (g: Line[]) => sum(g, (r) => r.amount!);
  const money = rows[0]?.currency ?? '',
    unit = rows[0]?.unit ?? '';
  const overdue = rows.filter((r) => r.due && r.due < today);
  const pairs = (r: Line) => vendorLabel(r) + ' / ' + itemLabel(r);
  const dateChart = (v: (g: Line[]) => number, u: string, list = rows) => {
    const due = group(list, (r) => r.due!);
    const days = distance(range.to, range.from);
    const counts = (g: Line[]) =>
      id === 'arrivals' && g.length
        ? distinct(g, supplierKey) + ' 家'
        : undefined;
    const keys =
      days >= 0 && days <= 62
        ? Array.from({ length: days + 1 }, (_, i) => move(range.from, i))
        : [...due.keys()].sort();
    plot(
      catalog[id].trend,
      u,
      keys.map((d) => ({
        label: d,
        rows: due.get(d) ?? [],
        value: v(due.get(d) ?? []),
        detail: counts(due.get(d) ?? []),
        warning: d < today && due.has(d),
      })),
      'days',
    );
  };
  switch (id) {
    case 'arrivals':
    case 'sales': {
      const party = id === 'sales' ? '客户' : '供应商';
      metric('待核对单据', bills(rows), '张');
      metric(
        id === 'arrivals' ? '待收料' : '待发货',
        rows.filter((r) => r.balance != null).length,
        '行',
      );
      metric(party, distinct(rows, supplierKey), '家');
      metric('逾期', overdue.length, '行');
      dateChart(count, '行');
      vendors(party + '待交分录', '行', rows, count);
      ranking('待交物料', '行', rows, materialKey, count, itemLabel);
      break;
    }
    case 'subcontract': {
      const todo = rows.filter((r) => r.stage !== '完工');
      metric('尚未完工', todo.length, '行');
      metric('生产逾期', todo.filter((r) => r.due! < today).length, '行');
      metric(
        '完工待入库',
        rows.filter((r) => r.stage === '完工' && r.balance! > 0).length,
        '行',
      );
      metric('未入库', rows.filter((r) => r.balance! > 0).length, '行');
      dateChart((g) => g.filter((r) => r.stage !== '完工').length, '行', todo);
      vendors('加工商未完工分录', '行', todo, count);
      ranking('订单业务状态', '行', rows, (r) => r.stage!, count);
      ranking('完工与入库', '行', rows, (r) => r.status!, count);
      break;
    }
    case 'packages':
    case 'requests': {
      const pkg = id === 'packages';
      metric('待处理申请', bills(rows), '张');
      metric(pkg ? '待入库' : '待转单', rows.length, '行');
      metric('已逾期', overdue.length, '行');
      if (pkg)
        metric(
          '入库中',
          rows.filter((r) => (r.inProcess ?? 0) > 0).length,
          '行',
        );
      else
        metric(
          '关联待核对',
          rows.filter((r) => r.status === '转单待核对').length,
          '行',
        );
      dateChart(count, '行');
      ranking(
        pkg ? '入库进度' : '转单进度',
        '行',
        rows,
        (r) => r.status!,
        count,
      );
      if (pkg) {
        vendors('待入库供应商', '行', rows, count);
        ranking('收货仓库', '行', rows, (r) => r.warehouse!, count);
      }
      ranking('采购员待处理', '行', rows, (r) => r.buyer || '未分配', count);
      ranking('涉及物料', '行', rows, materialKey, count, itemLabel);
      break;
    }
    case 'feeding': {
      const short = rows.filter(
        (r) => r.picking === '未领料' || r.picking === '部分领料',
      );
      metric('未领料', rows.filter((r) => r.picking === '未领料').length, '行');
      metric(
        '部分领料',
        rows.filter((r) => r.picking === '部分领料').length,
        '行',
      );
      metric(
        '超额领料',
        rows.filter((r) => r.picking === '超额领料').length,
        '行',
      );
      metric('逾期且未领齐', short.filter((r) => r.due! < today).length, '行');
      ranking('领料状态', '行', rows, (r) => r.picking!, count);
      vendors('未领齐的加工商', '行', short, count);
      dateChart(count, '行');
      ranking('未领齐的成品', '行', short, materialKey, count, itemLabel);
      break;
    }
    case 'receipts': {
      metric('待核对收料单', bills(rows), '张');
      metric('待入库分录', rows.length, '行');
      metric('滞留满七天', rows.filter((r) => r.duration! >= 7).length, '行');
      metric('涉及退拒', rows.filter((r) => r.returned || r.bad).length, '行');
      ranking(
        '滞留时间',
        '行',
        rows,
        (r) =>
          r.duration! >= 30
            ? '30 天及以上'
            : r.duration! >= 7
              ? '7 至 29 天'
              : r.duration! >= 3
                ? '3 至 6 天'
                : '不足 3 天',
        count,
      );
      vendors('供应商待入库分录', '行', rows, count);
      trend('行', count);
      for (const [u, g] of group(rows, (r) => r.unit!))
        ranking(
          '实收减入库 · ' + u,
          u,
          g,
          materialKey,
          (list) => sum(list, (r) => r.balance!),
          itemLabel,
        );
      break;
    }
    case 'expiry': {
      const batches = rows.filter((r) => r.lot);
      metric(
        '涉及批号',
        distinct(batches, (r) => key(r.org, r.owner, r.item, r.lot)),
        '批',
      );
      metric('已过期', overdue.length, '行');
      metric('今天到期', rows.filter((r) => r.due === today).length, '行');
      metric(
        '未来七天',
        rows.filter((r) => r.duration! >= 0 && r.duration! < 7).length,
        '行',
      );
      ranking('效期分布', '行', rows, (r) => r.status!, count);
      ranking('涉及仓库', '行', rows, (r) => r.warehouse!, count);
      dateChart(count, '行');
      for (const [u, g] of group(rows, (r) => r.unit!))
        ranking(
          '账面库存 · ' + u,
          u,
          g,
          materialKey,
          (list) => sum(list, (r) => r.qty!),
          itemLabel,
        );
      break;
    }
    case 'spend': {
      const total = amt(rows),
        byVendor = sorted(points(rows, supplierKey, amt, vendorTitle)),
        top = byVendor.slice(0, 5).reduce((n, p) => n + p.value!, 0);
      const single = [...group(rows, materialKey).values()].filter(
        (g) => distinct(g, supplierKey) === 1,
      );
      metric('采购含税额', total, money);
      metric('前五家占比', percent(top, total), '%');
      metric('单一供方物料', single.length, '项');
      metric('成交供应商', byVendor.length, '家');
      plot(
        '供应商采购占比',
        '%',
        byVendor.map((p) => ({
          ...p,
          value: percent(p.value!, total),
          detail: fmt(p.value, 2) + ' ' + money,
          warning: thresholdMet(percent(p.value!, total), o.threshold ?? 80),
        })),
      );
      trend(money, amt);
      plot(
        '期间内仅一家供货的物料',
        money,
        sorted(
          single.map((g) => ({
            label: itemLabel(g[0]),
            value: amt(g),
            detail: vendorLabel(g[0]),
            rows: g,
          })),
        ),
      );
      break;
    }
    case 'prices': {
      const info = priceGroups(rows),
        threshold = o.threshold ?? 8;
      const highlighted = info.changes.map((p) => ({
        ...p,
        warning: o.strictlyAbove
          ? p.value != null && p.value > threshold + 1e-9
          : thresholdMet(p.value, threshold),
      }));
      metric(
        (o.strictlyAbove ? '涨幅 > ' : '涨幅 ≥ ') + threshold + '%',
        highlighted.filter((p) => p.warning).length,
        '项',
      );
      metric('可比金额覆盖率', info.coverage, '%');
      metric('估算价差', info.impact, money);
      metric('同品加权涨幅', info.change, '%');
      if (info.month)
        notes.push(
          '最近采购月 ' + info.month + '，无基价的物料不参与价差比较。',
        );
      plot('按涨幅', '%', highlighted);
      plot('按价差贡献', money, info.cost);
      if (o.basis === 'impact') plots.reverse();
      break;
    }
    case 'returns': {
      const threshold = o.threshold ?? 2,
        items = sorted(points(rows, pairKey, bills, pairs)).map((p) => ({
          ...p,
          warning: thresholdMet(p.value, threshold),
        }));
      const repeated = items.filter((p) => p.warning);
      metric('退料单', bills(rows), '张');
      metric('复发组合', repeated.length, '组');
      metric('涉及复发单据', bills(repeated.flatMap((p) => p.rows)), '张');
      metric('退料含税额', amt(rows), money);
      plot('供应商 × 物料', '张', items, 'grid');
      trend('张', bills);
      vendors('按供应商退料金额', money, rows, amt);
      break;
    }
    case 'variance': {
      const positive = rows.filter((r) => r.balance! > 0),
        negative = rows.filter((r) => r.balance! < 0);
      const gap = rows.filter((r) => r.balance !== 0);
      metric(
        '待入库正差',
        sum(positive, (r) => r.balance!),
        unit,
      );
      metric(
        '反向差异',
        sum(negative, (r) => r.balance!),
        unit,
      );
      metric('有差异分录', gap.length, '行');
      metric('涉及退料', gap.filter((r) => r.returned !== 0).length, '行');
      vendors('待入库正差', unit, positive, (g) => sum(g, (r) => r.balance!));
      ranking('差异分布', '行', rows, (r) => r.status!, count);
      trend('行', count, gap);
      break;
    }
    case 'quality': {
      const target = o.threshold ?? 90,
        events = rows.filter((r) => r.bad! > 0),
        low = points(rows, pairKey, (g) => streak(g, target), pairs).filter(
          (p) => p.value! >= 2,
        );
      metric('已检合格率', rate(rows), '%');
      metric(
        '已检数量',
        sum(rows, (r) => r.inspected!),
        unit,
      );
      metric('不合格分录', events.length, '行');
      metric('连续异常', low.length, '组');
      trend('%', rate);
      ranking(
        '不合格物料',
        unit,
        events,
        materialKey,
        (g) => sum(g, (r) => r.bad!),
        itemLabel,
      );
      plot('连续低于 ' + target + '%', '个月', sorted(low));
      const bySupplier = points(rows, supplierKey, rate, vendorTitle).map(
        (p) => ({
          ...p,
          warning: p.value != null && !thresholdMet(p.value, target),
        }),
      );
      plot(
        '供应商合格率',
        '%',
        bySupplier.sort(
          (a, b) => (a.value ?? Infinity) - (b.value ?? Infinity),
        ),
      );
      break;
    }
    case 'claims': {
      const pending = rows.filter((r) => r.status === '未结');
      const filled = (g: Line[], k: 'amount' | 'company') =>
        g.some((r) => r[k] != null)
          ? sum(g, (r) => Math.round((r[k] ?? 0) * 100)) / 100
          : undefined;
      metric('客诉记录', rows.length, '条');
      metric('未结', pending.length, '条');
      metric('我司赔付', filled(rows, 'company'), '元');
      metric('厂家赔付', filled(rows, 'amount'), '元');
      const missing = rows.filter(
        (r) => r.company == null || r.amount == null,
      ).length;
      if (missing) notes.push(missing + ' 行存在未填金额，仅汇总已填金额。');
      ranking('重复问题', '条', rows, (r) => r.category || '未分类', count);
      vendors('待跟进厂家', '条', pending, count);
      trend('条', count);
      for (const k of ['company', 'amount'] as const)
        plot(
          k === 'company' ? '我司赔付趋势' : '厂家赔付趋势',
          '元',
          points(
            rows,
            (r) => r.date,
            (g) => filled(g, k),
          ).sort((a, b) => a.label.localeCompare(b.label)),
          'line',
        );
      break;
    }
    case 'batches': {
      metric('本机批次', bills(rows), '个');
      metric('待核实', rows.filter((r) => r.status === '待核实').length, '组');
      metric('明确失败', rows.filter((r) => r.status === '失败').length, '组');
      metric(
        '重试',
        sum(rows, (r) => r.retries!),
        '次',
      );
      ranking('处理状态', '组', rows, (r) => r.status!, count);
      ranking(
        '失败环节',
        '组',
        rows.filter((r) => r.status === '失败'),
        (r) => r.stage!,
        count,
      );
      ranking('下单类型', '组', rows, (r) => r.category!, count);
      trend('组', count);
      break;
    }
    case 'stock': {
      const low = rows.filter((r) => r.balance! > 0);
      metric('库存分组', rows.length, '组');
      const evaluated = rows.filter((r) => r.balance != null).length;
      metric(
        o.basis === 'book' ? '试算低库存' : '低库存',
        evaluated ? low.length : undefined,
        '组',
        evaluated < rows.length
          ? '可判断 ' + evaluated + ' / ' + rows.length + ' 组'
          : undefined,
      );
      const unknown = rows.filter((r) => r.status === '可用量待核对');
      if (unknown.length) metric('可用量待核对', unknown.length, '组');
      metric(
        '涉及仓库',
        evaluated ? distinct(low, (r) => r.warehouse) : undefined,
        '个',
      );
      metric(
        '安全量待配置',
        rows.filter((r) => r.threshold == null).length,
        '组',
      );
      ranking('按仓库查看低库存', '组', low, (r) => r.warehouse!, count);
      ranking('库存状态', '组', rows, (r) => r.status!, count);
      for (const [u, g] of group(low, (r) => r.unit!))
        ranking(
          '待补缺口 · ' + u,
          u,
          g,
          materialKey,
          (list) => sum(list, (r) => r.balance!),
          itemLabel,
        );
      break;
    }
    case 'receivable':
    case 'payable': {
      const within = (n: number) =>
        rows.filter((r) => r.due! >= today && r.due! < move(today, n));
      metric('范围内未核销', amt(rows), money);
      metric('其中已逾期', amt(overdue), money);
      for (const n of [7, 30])
        if (range.from <= today && range.to >= move(today, n - 1))
          metric('未来 ' + n + ' 天', amt(within(n)), money);
      dateChart(amt, money);
      vendors(
        id === 'payable' ? '供应商未核销余额' : '客户未核销余额',
        money,
        rows,
        amt,
      );
      if (rows.some((r) => r.status === '分期待核对'))
        metric(
          '分期待核对',
          rows.filter((r) => r.status === '分期待核对').length,
          '行',
        );
      break;
    }
  }
  return { metrics, plots, notes };
}
