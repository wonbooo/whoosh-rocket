import { queryGuard } from '@/apis/kingdee/pagination';
import type { Sheet } from '../office/files';
import { discrepancy } from './controls';
import { distance, iso, move, type Range } from './dates';
import { group, key, vendorLabel, type DataSet, type Line } from './lines';
import { readData } from './read';
import { defaultSettings } from './registry';
import { sampleData } from './sample';

export type Side = 'receivable' | 'payable';
export const sideTitle = { receivable: '应收', payable: '应付' };
export type PlanLine = Line & {
  side: Side;
  due: string;
  currency: string;
  amount: number;
  issue: string;
};
export type PlanGroup = {
  id: string;
  org: string;
  currency: string;
  lines: PlanLine[];
};
export type Maturities = {
  groups: PlanGroup[];
  demo: boolean;
  range: Range;
  arrears: boolean;
  today: string;
  at: number;
  warnings: string[];
};
export type Granularity = 'day' | 'week' | 'month';

export function validatePeriod(range: Range, today: string, arrears: boolean) {
  const { from, to } = range;
  if (iso(from) !== from || iso(to) !== to || from > to)
    throw new Error('请核对开始和结束日期');
  if (distance(to, from) >= 366) throw new Error('一次最多对照 366 天');
  if (arrears && from !== today)
    throw new Error('仅从今天开始的范围可单列历史逾期');
  return { from: arrears ? '1900-01-01' : from, to };
}

// Two complete reads are required. One failed query must never become a zero.
export function pairPlans(
  ar: DataSet,
  ap: DataSet,
  range: Range,
  today: string,
  arrears: boolean,
): Maturities {
  const filter = validatePeriod(range, today, arrears);
  if (ar.id !== 'receivable' || ap.id !== 'payable' || !!ar.demo !== !!ap.demo)
    throw new Error('收付数据来源不一致');
  const ids = new Set<string>(),
    lines: PlanLine[] = [];
  for (const d of [ar, ap]) {
    if (d.range.from !== filter.from || d.range.to !== filter.to)
      throw new Error('两次查询的日期范围不一致');
    for (const r of d.rows) {
      if (
        !r.org ||
        !r.currency ||
        !r.due ||
        iso(r.due) !== r.due ||
        r.amount == null ||
        !Number.isFinite(r.amount) ||
        r.amount <= 0
      )
        throw new Error('存在无效组织、币别、日期或未核销金额，已暂停对照');
      if (r.due < filter.from || r.due > filter.to)
        throw new Error('返回日期超出查询范围，已暂停对照');
      const side = d.id as Side,
        id = key(side, r.org, r.fid, r.entry);
      if (ids.has(id)) throw new Error('存在重复分期分录，已暂停对照');
      ids.add(id);
      lines.push({
        ...r,
        id,
        side,
        currency: r.currency,
        due: r.due,
        amount: r.amount,
        issue: discrepancy(side, r),
      });
    }
  }
  lines.sort(
    (a, b) =>
      a.due.localeCompare(b.due) ||
      a.bill.localeCompare(b.bill) ||
      a.entry.localeCompare(b.entry),
  );
  const groups = Array.from(
    group(lines, (r) => key(r.org, r.currency)),
    ([id, rows]) => ({
      id,
      org: rows[0].org,
      currency: rows[0].currency,
      lines: rows,
    }),
  );
  const warnings = [
    ...ar.notes.map((m) => '应收 · ' + m),
    ...ap.notes.map((m) => '应付 · ' + m),
  ];
  return {
    range,
    groups,
    demo: !!ar.demo,
    arrears,
    today,
    at: Date.now(),
    warnings,
  };
}
export async function loadMaturities(
  range: Range,
  today: string,
  arrears: boolean,
  demo: boolean,
  signal: AbortSignal,
) {
  const check = queryGuard(signal),
    scope = validatePeriod(range, today, arrears);
  async function load(side: Side) {
    check();
    if (!demo)
      return readData(defaultSettings(side), signal, { today, range: scope });
    const data = sampleData(side, range.from);
    data.rows = data.rows
      .map((r, i) => {
        const amount =
          side === 'receivable' ? 2680 + ((i * 3017) % 18800) : r.amount!;
        const due =
          side === 'receivable' ? move(range.from, i * 2 - 3) : r.due!;
        return {
          ...r,
          amount,
          scheduled: amount + r.settled!,
          due,
          currency: i % 7 === 3 ? 'USD' : 'CNY',
          billDue: i % 4 === 2 ? move(due, 2) : due,
        };
      })
      .filter((r) => r.due >= scope.from && r.due <= scope.to);
    return { ...data, range: scope };
  }
  const ar = await load('receivable');
  const ap = await load('payable');
  check();
  return pairPlans(ar, ap, range, today, arrears);
}

const amount = (value: number) => Number(value.toPrecision(15));
export function planTotal(rows: PlanLine[]) {
  let income = 0,
    expense = 0,
    issues = 0;
  const first = rows[0];
  for (const r of rows) {
    if (r.org !== first.org || r.currency !== first.currency)
      throw new Error('不同组织或币别不能合计');
    if (r.side === 'receivable') income += r.amount;
    else expense += r.amount;
    if (r.issue) issues++;
  }
  income = amount(income);
  expense = amount(expense);
  return {
    income,
    expense,
    issues,
    delta: issues ? undefined : amount(income - expense),
  };
}
export function intervals(g: PlanGroup, p: Maturities, grain: Granularity) {
  const buckets = group(g.lines, (r) => {
    if (p.arrears && r.due < p.today) return '历史逾期';
    if (grain === 'month') return r.due.slice(0, 7);
    if (grain === 'day') return r.due;
    const weekday = (new Date(r.due + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const monday = move(r.due, -weekday),
      sunday = move(monday, 6);
    return [
      monday < p.range.from ? p.range.from : monday,
      sunday > p.range.to ? p.range.to : sunday,
    ].join(' 至 ');
  });
  return Array.from(buckets, ([label, rows]) => ({
    label,
    rows,
    ...planTotal(rows),
  }));
}

export function maturitySheets(
  g: PlanGroup,
  p: Maturities,
  grain: Granularity,
): Sheet[] {
  return [
    {
      name: '收付对照',
      headerRow: 5 + p.warnings.length,
      rows: [
        [
          p.demo ? '虚构演示' : '金蝶分期计划',
          '核对时间',
          new Date(p.at).toLocaleString(),
          '业务日',
          p.today,
        ],
        ['结算组织', g.org, '币别', g.currency],
        [
          '期间',
          p.range.from,
          p.range.to,
          p.arrears ? '另列历史逾期' : '仅所选期间',
        ],
        [
          '仅含正的未核销金额。差额按应收减应付计算，不含期初资金、负项与未入账款项。待核对期间不计算差额。',
        ],
        ...p.warnings.map((note) => [note]),
        ['分期到期日', '应收', '应付', '计划差额', '待核对行', '分期行'],
        ...intervals(g, p, grain).map((s) => [
          s.label,
          s.income,
          s.expense,
          s.delta,
          s.issues,
          s.rows.length,
        ]),
      ],
    },
    {
      name: '分期明细',
      rows: [
        [
          '组织',
          '方向',
          '分期到期日',
          '表头到期日',
          '单据编号',
          '分录内码',
          '往来单位',
          '币别',
          '分期金额',
          '已核销',
          '未核销',
          '核对结果',
        ],
        ...g.lines.map((r) => [
          r.org,
          sideTitle[r.side],
          r.due,
          r.billDue,
          r.bill,
          r.entry,
          vendorLabel(r),
          r.currency,
          r.scheduled,
          r.settled,
          r.amount,
          r.issue || '相符',
        ]),
      ],
    },
  ];
}
