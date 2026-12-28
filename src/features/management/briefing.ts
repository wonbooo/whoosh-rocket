import { addMonths, move, type Range } from '../insights/dates';
import {
  key,
  group,
  fmt,
  sum,
  bills,
  supplierKey,
  vendorLabel,
  type Line,
} from '../insights/lines';
import { round } from '../operations/model';
import type { Block } from '../office/reports';
import type { Sheet } from '../office/files';
export const cyclesForLeaders = ['经营日报', '经营周报', '经营月报'] as const;
export type Cadence = (typeof cyclesForLeaders)[number];
export const periodLabel = (r: Range) =>
  r.from === r.to ? r.from : r.from + ' 至 ' + r.to;
export function windows(name: Cadence, r: Range) {
  const shift = (n: number) => ({ from: move(r.from, n), to: move(r.to, n) });
  function month(n: number) {
    const from = addMonths(r.from, n);
    return {
      from,
      to: move(r.to, 1).endsWith('-01')
        ? move(addMonths(from, 1), -1)
        : addMonths(r.to, n),
    };
  }
  return [
    r,
    name === '经营月报' ? month(-1) : shift(name === '经营周报' ? -7 : -1),
    name === '经营周报'
      ? shift(-364)
      : name === '经营月报'
        ? month(-12)
        : { from: addMonths(r.from, -12), to: addMonths(r.to, -12) },
  ];
}
export const seriesLabels = ['本期', '上期', '去年同期'];
export const metrics = {
  spend: '采购订单含税额',
  orders: '销售订单含税额',
  quality: '来料检验合格率',
  returns: '采购退料单数',
} as const;
export type Metric = keyof typeof metrics;
export type Sample = {
  rows?: Line[];
  notes: string[];
  window: Range;
  error?: string;
};
export type Action = {
  risk: string;
  step: string;
  role: string;
  route: string;
  bill?: string;
  weight: number;
};
export const metricUnit = (id: Metric, r: Line) =>
  id === 'quality' ? r.unit : id === 'returns' ? '单' : r.currency;
export const part = (id: Metric, r: Line) => key(r.org, metricUnit(id, r));
function measure(id: Metric, rows: Line[]) {
  if (!rows.length) return undefined;
  if (id === 'quality') {
    const n = sum(rows, (v) => v.inspected!);
    if (
      !(n > 0) ||
      rows.some(
        (v) =>
          v.inspected == null ||
          v.good == null ||
          v.bad == null ||
          v.good < 0 ||
          v.bad < 0 ||
          Math.abs(v.good + v.bad - v.inspected) > 1e-7,
      )
    )
      return undefined;
    return round((100 * sum(rows, (v) => v.good!)) / n);
  }
  if (id === 'returns') return bills(rows);
  if (
    rows.some(
      (v) => !v.currency || v.amount == null || !Number.isFinite(v.amount),
    )
  )
    return undefined;
  return round(sum(rows, (v) => v.amount!));
}
export function comparison(now?: number, prior?: number, percent = false) {
  if (now == null || prior == null) return '缺可比数据';
  if (percent) return fmt(round(now - prior), 2) + ' 个百分点';
  if (prior <= 0) return '基数非正';
  return fmt(round((100 * (now - prior)) / prior), 2) + '%';
}
export function trace(lines: Line[], name: string): Sheet {
  return {
    name,
    rows: [
      [
        '组织',
        '单号',
        '单据内码',
        '分录内码',
        '日期',
        '到期日',
        '往来单位编码',
        '往来单位',
        '物料',
        '规格',
        '单位',
        '数量',
        '待交量',
        '已检',
        '合格',
        '不合格',
        '金额或未核销余额',
        '币别',
      ],
      ...lines.map((r) => [
        r.org,
        r.bill,
        r.fid,
        r.entry,
        r.date,
        r.due,
        r.vendor,
        r.vendorName,
        r.item,
        r.spec,
        r.unit,
        r.qty,
        r.balance,
        r.inspected,
        r.good,
        r.bad,
        r.amount,
        r.currency,
      ]),
    ],
  };
}
const state = (rs: Sample, n: number, value?: number) =>
  rs.error
    ? '读取失败'
    : !rs.rows
      ? '未查询'
      : !rs.rows.length
        ? '范围内无记录'
        : !n
          ? '该分组无记录'
          : value == null
            ? '指标待核'
            : '已计算';
const caption = (n?: number) => (n == null ? '—' : fmt(n, 2));
export function periodBlocks(
  id: Metric,
  samples: Sample[],
  actions: Action[],
  safe: string[],
  incomplete: string[],
): Block[] {
  const partitions = samples.map((s) =>
    group(s.rows ?? [], (r) => part(id, r)),
  );
  const ids = new Set(partitions.flatMap((m) => Array.from(m.keys())));
  if (!ids.size)
    return [
      {
        title: metrics[id],
        statement: samples
          .map((s, i) => seriesLabels[i] + ' · ' + state(s, 0))
          .join('，'),
        rule: '没有可比较的分组，不按零推算。',
        sheet: {
          name: '来源状态',
          rows: [
            ['期间', '范围', '状态'],
            ...samples.map((s, i) => [
              seriesLabels[i],
              periodLabel(s.window),
              state(s, 0),
            ]),
          ],
        },
      },
    ];
  return Array.from(ids, (k) => {
    const rows = partitions.map((m) => m.get(k) ?? []);
    const [current] = rows;
    const [org, unit] = JSON.parse(k) as string[];
    const values = rows.map((r) => (unit ? measure(id, r) : undefined));
    const [now, prior, last] = values;
    const title = metrics[id] + ' · ' + org + ' / ' + (unit || '单位待核');
    const isQuality = id === 'quality';
    const statement = [
      '本期 ' + caption(now) + (isQuality && now != null ? '%' : ''),
      '环比 ' + comparison(now, prior, isQuality),
      '同比 ' + comparison(now, last, isQuality),
    ];
    safe.push(
      metrics[id] +
        ' · 分组 ' +
        (safe.length + 1) +
        ' · ' +
        statement.join('，'),
    );
    if (values.some((v, i) => v == null && rows[i].length)) {
      incomplete.push(title);
      actions.push({
        risk: title + ' 有缺失或矛盾字段',
        step: '复核来源分录和统计单位',
        role: '数据管理员',
        route: '/work/accuracy',
        weight: 1,
      });
    }
    if (
      id === 'spend' &&
      now != null &&
      now > 0 &&
      current.every((r) => r.vendor && r.amount! >= 0)
    ) {
      const suppliers = Array.from(
        group(current, supplierKey).values(),
        (v) => ({ r: v[0], amount: round(sum(v, (x) => x.amount!)) }),
      ).sort((a, b) => b.amount - a.amount);
      const top = suppliers[0],
        share = top.amount / now;
      statement.push(
        '最大供方 ' +
          vendorLabel(top.r) +
          ' 占 ' +
          fmt(share * 100, 1) +
          '%，前五占 ' +
          fmt((sum(suppliers.slice(0, 5), (s) => s.amount) * 100) / now, 1) +
          '%',
      );
      if (share >= 0.5)
        actions.push({
          risk:
            vendorLabel(top.r) +
            ' 占采购额 ' +
            fmt(share * 100, 1) +
            '% · ' +
            unit,
          step: '核查单一来源及替代报价',
          role: '采购主管',
          route: '/work/vendors',
          bill: top.r.bill,
          weight: 3,
        });
      if (prior != null && prior > 0 && now > prior * 1.1)
        actions.push({
          risk: title + ' 环比增长 ' + comparison(now, prior),
          step: '拆分数量、价格与新增采购影响',
          role: '采购主管',
          route: '/work/cost',
          weight: 4,
        });
    }
    if (
      id === 'orders' &&
      now != null &&
      prior != null &&
      prior > 0 &&
      now < prior * 0.9
    )
      actions.push({
        risk: title + ' 环比 ' + comparison(now, prior),
        step: '按客户与物料核查订单减少原因',
        role: '销售主管',
        route: '/work/business/sales?scene=biz-sales-book',
        weight: 3,
      });
    if (isQuality && now != null) {
      const worst = current.slice().sort((a, b) => b.bad! - a.bad!)[0];
      statement.push(
        '实检 ' +
          fmt(
            sum(current, (v) => v.inspected!),
            6,
          ) +
          '，不合格 ' +
          fmt(
            sum(current, (v) => v.bad!),
            6,
          ),
      );
      if (now < 95 || (prior != null && now < prior - 3))
        actions.push({
          risk: title + ' ' + fmt(now, 2) + '%',
          step: '复查不合格数量较高的检验单，安排供应商整改',
          role: '质量人员',
          route: '/work/insight/quality',
          bill: worst.bill,
          weight: 2,
        });
    }
    if (id === 'returns') {
      const repeat = Array.from(
        group(current, (v) => key(v.vendor, v.item, v.spec, v.unit)).values(),
      ).filter((v) => v[0].vendor && v[0].item && bills(v) >= 2);
      if (repeat.length)
        actions.push({
          risk: repeat.length + ' 组物料出现重复退料',
          step: '关联检验记录与处理承诺，复查是否复发',
          role: '质量人员',
          route: '/work/insight/returns',
          bill: repeat[0][0].bill,
          weight: 2,
        });
    }
    const sheet: Sheet = {
      name: metrics[id],
      rows: [
        [
          '期间',
          '业务范围',
          '状态',
          '行数',
          metrics[id] + (isQuality ? ' %' : ''),
        ],
        ...samples.map((s, i) => [
          seriesLabels[i],
          periodLabel(s.window),
          state(s, rows[i].length, values[i]),
          s.rows ? rows[i].length : undefined,
          values[i],
        ]),
      ],
    };
    const traces = trace(rows.flat(), '比较凭证');
    const rule =
      id === 'orders'
        ? '按下单日和结算币别。销售订单额不代表收入，不扣退货。'
        : isQuality
          ? '按检验日、检验单位，合格量合计 ÷ 实检量合计。差值按百分点。'
          : id === 'returns'
            ? '按退料日期和单据内码去重，重复退料指同供方同品同单位至少两单。'
            : '按采购日与结算币别汇总。集中度限非负金额且供方编码完整的分组。';
    return { title, statement: statement.join('。'), rule, sheet, traces };
  });
}
export const snapshots = {
  arrivals: '采购待收',
  sales: '销售未交',
  payable: '应付未核销',
  receivable: '应收未核销',
} as const;
export type Snapshot = keyof typeof snapshots;
export function snapshotBlock(
  id: Snapshot,
  rows: Line[],
  day: string,
  to: string,
  actions: Action[],
): Block {
  const finance = id === 'payable' || id === 'receivable';
  const metric = (r: Line) => (finance ? r.amount : r.balance);
  const unit = (r: Line) => (finance ? r.currency : r.unit);
  if (
    rows.some(
      (r) =>
        !r.due ||
        r.due > to ||
        metric(r) == null ||
        !Number.isFinite(metric(r)) ||
        metric(r)! <= 0 ||
        !unit(r),
    )
  )
    throw new Error('未能确认正余额、到期日或计量单位');
  const groups = group(rows, (r) => key(r.org, unit(r)));
  const buckets = Array.from(groups.values(), (g) => {
    const late = g
      .filter((v) => v.due! < day)
      .sort((a, b) => a.due!.localeCompare(b.due!));
    const overdue = round(sum(late, (r) => metric(r)!));
    const label = unit(g[0]);
    if (late.length)
      actions.push({
        risk:
          snapshots[id] +
          ' 已逾期 ' +
          fmt(overdue, 6) +
          ' ' +
          label +
          '，最早 ' +
          late[0].due,
        step: finance
          ? '核实核销单和资金计划'
          : '核实交货承诺、欠货数量及下一次跟进日',
        role: finance ? '财务人员' : id === 'sales' ? '销售主管' : '采购员',
        route: '/work/insight/' + id,
        bill: late[0].bill,
        weight: 2,
      });
    return [
      g[0].org,
      label,
      late.length,
      overdue,
      g.length - late.length,
      round(
        sum(
          g.filter((r) => r.due! >= day),
          (r) => metric(r)!,
        ),
      ),
    ];
  });
  return {
    title: snapshots[id] + ' · 当前快照',
    rule:
      '按 ' +
      day +
      ' 读取的正余额，分列逾期和 ' +
      day +
      ' 至 ' +
      to +
      '（含首尾）。不回推历史余额。',
    statement: rows.length
      ? '到期范围内 ' +
        rows.length +
        ' 行，其中逾期 ' +
        rows.filter((v) => v.due! < day).length +
        ' 行。'
      : '范围内未返回符合条件的记录。',
    sheet: {
      name: snapshots[id],
      rows: [
        [
          '组织',
          finance ? '币别' : '单位',
          '逾期行',
          '逾期余额',
          '未来七日行',
          '未来七日余额',
        ],
        ...buckets,
      ],
    },
    traces: trace(rows, snapshots[id] + '明细'),
  };
}
