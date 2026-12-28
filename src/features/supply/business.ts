import { lineAmount } from '../procurement/amounts';
import { dayText, money, round } from '../procurement/model';
import { orderKey, skuKey, stockKey, type Entry } from './catalog';
import { by, daysBetween, promiseMap, sum } from './planning';
import { sheet, type Book } from './records';

export function rfqSheets(lines: Entry<'invitations'>[]) {
  if (!lines.length || new Set(lines.map((l) => l.supplier)).size !== 1)
    throw Error('一次只允许导出一家供应商');
  return [
    sheet(
      'quotes',
      lines.map((v) => ({
        enquiry: v.enquiry,
        date: v.date,
        round: v.round,
        supplier: v.supplier,
        item: v.item,
        spec: v.spec,
        unit: v.unit,
        currency: v.currency,
        approved: '待核',
        tier: '普通',
      })),
    ),
    sheet('invitations', lines, false),
    {
      name: '填报说明',
      rows: [
        ['项目', '填报要求'],
        ['填报位置', '填写第一张供应报价表，第二张表列有需求量和期望交期。'],
        ['币别与价格', '填写含税单价，整批一次性运费。税率按百分点填 13。'],
        ['数量', '按起订量阶梯逐行报价。包装不限填 0。'],
        ['有效期', '请填报价截止日。如有关联合同，填写可用数量。'],
        ['核准', '采购方复核，导入时统一标记为待核。'],
      ],
    },
  ];
}
const inquiryKey = (v: Entry<'invitations'> | Entry<'quotes'>) =>
  JSON.stringify([v.enquiry, v.supplier, skuKey(v), v.currency]);
export function bidding(b: Book, day: string) {
  const quotes = by(b.data.quotes, inquiryKey),
    rows = b.data.invitations.map((v) => {
      const group = quotes.get(inquiryKey(v)) ?? [],
        present = group.filter((q) => q.round === v.round);
      const eligible = (num: number) =>
        group
          .filter(
            (q) =>
              q.round === num &&
              q.min <= v.qty &&
              q.max >= v.qty &&
              (!q.pack ||
                Math.abs(v.qty / q.pack - Math.round(v.qty / q.pack)) < 1e-8),
          )
          .sort((a, b) => b.min - a.min)[0];
      const prev = eligible(v.round - 1),
        now = eligible(v.round),
        cost = now
          ? money(lineAmount(v.qty, now.price) + now.freight)
          : undefined;
      const issues = [
        !present.length ? (day > v.until ? '逾期未回' : '待回报') : '',
        present.length && !now ? '数量或包装不匹配' : '',
        now && now.until < day ? '报价已失效' : '',
        now && now.date > day ? '尚未生效' : '',
        now && now.lead > daysBetween(v.due, day) ? '交期偏晚' : '',
        prev && now && Math.abs(now.price / prev.price - 1) > 0.2
          ? '较前轮变化超过 20%'
          : '',
        now && now.approved !== '已核' ? '待复核' : '',
      ].filter(Boolean);
      return {
        v,
        now,
        prev,
        cost,
        issues,
        difference:
          now && prev
            ? money(
                lineAmount(v.qty, prev.price) -
                  lineAmount(v.qty, now.price) +
                  prev.freight -
                  now.freight,
              )
            : undefined,
      };
    });
  const inviteKeys = new Set(
    b.data.invitations.map((v) => inquiryKey(v) + '#' + v.round),
  );
  const extras = b.data.quotes.filter(
    (q) => !inviteKeys.has(inquiryKey(q) + '#' + q.round),
  );
  return { rows, extras };
}
export function tracking(b: Book, day: string) {
  const promises = promiseMap(b, day);
  const demand = by(b.data.demand, stockKey);
  for (const group of demand.values())
    group.sort((a, b) => a.due.localeCompare(b.due));
  return b.data.orders.map((v) => {
    const revisions = promises.get(orderKey(v)) ?? [],
      first = revisions[0],
      latest = revisions.at(-1);
    const due = latest?.due || v.systemDue || v.due;
    const completed = !!v.arrived && v.arrived <= day;
    const eligible = v.date <= day && !['未审核', '已取消'].includes(v.status);
    const active = eligible && v.status === '执行中' && v.pending > 0;
    const difference = daysBetween(due, v.due);
    const late = completed
      ? daysBetween(v.arrived, due)
      : active
        ? daysBetween(day, due)
        : undefined;
    const needs = demand.get(stockKey(v)) ?? [];
    const risk = active
      ? revisions.filter((t, i) => t.due > (revisions[i - 1]?.due ?? v.due))
          .length >= 2
        ? '重复延期，升级处理'
        : due < day
          ? '逾期未交'
          : needs.length && needs[0].due < due
            ? '影响需求'
            : due > v.due
              ? '已延期'
              : daysBetween(due, day) <= 3
                ? '临近交期'
                : ''
      : '';
    return {
      v,
      first,
      latest,
      revisions,
      due,
      completed,
      eligible,
      active,
      difference,
      late,
      get affected() {
        return needs.filter((n) => n.due < due);
      },
      risk,
      original: eligible && completed ? v.arrived <= v.due : undefined,
      agreed:
        eligible && completed && latest ? v.arrived <= latest.due : undefined,
    };
  });
}
export function impact(b: Book, x: Entry<'changes'>) {
  const p = b.data.orders.find((t) => orderKey(x) === orderKey(t));
  if (!p) throw Error('未找到对应组织与采购订单分录');
  const qty = x.kind === '取消' ? 0 : (x.qty ?? p.qty),
    price = x.price ?? p.price,
    due = x.due || p.due;
  const issues: string[] = [];
  if (p.status !== '执行中') issues.push('原订单不在执行中');
  if (qty < Math.max(p.stocked, p.qty - p.pending))
    issues.push('新数量低于已执行量');
  if (!price) issues.push('价格无效');
  if (x.kind === '供应商' && (!x.supplier || x.supplier === p.supplier))
    issues.push('请填写另一家供方');
  if (x.kind === '数量' && (x.qty == null || x.qty === p.qty || x.qty === 0))
    issues.push('请填写变化后的正数量');
  if (x.kind === '价格' && (!x.price || x.price === p.price))
    issues.push('请填写变更价格');
  if (
    ['延期', '提前', '交期'].includes(x.kind) &&
    (!x.due ||
      x.due === p.due ||
      (x.kind === '提前' && due > p.due) ||
      (x.kind === '延期' && due < p.due))
  )
    issues.push('变更日期或方向需核实');
  if (x.kind === '分批') {
    const parts = x.parts
      .split(/[，,；;]/)
      .map((v) => v.trim().split(/[=：:]/));
    if (
      parts.length < 2 ||
      parts.some(([d, n]) => !dayText(d) || !(Number(n) > 0)) ||
      sum(parts, (v) => Number(v[1])) !== round(qty - (p.qty - p.pending))
    )
      issues.push('分批按 日期=数量,日期=数量 填写，合计应等于调整后未交量');
  }
  const docs = b.data.ledger.filter((t) => orderKey(t) === orderKey(p));
  const risk = [
    docs.length ? '已有 ' + docs.length + ' 笔关联业务' : '请核对外部关联业务',
    x.supplier && x.supplier !== p.supplier ? '复核新供方资质及原合同' : '',
    due < p.due ? '确认提前收货库容与资金' : '',
    ...b.data.demand
      .filter(
        (t) =>
          t.org === p.org &&
          t.owner === p.owner &&
          t.warehouse === p.warehouse &&
          skuKey(t) === skuKey(p) &&
          (t.due < due || qty < p.qty),
      )
      .map((t) => t.kind + ' ' + t.bill + ' · ' + t.due),
  ].filter(Boolean);
  const diff = money(lineAmount(qty, price) - lineAmount(p.qty, p.price));
  return {
    p,
    issues,
    risk,
    qty,
    price,
    due,
    diff,
    changes: [
      p.qty + ' → ' + qty,
      p.price + ' → ' + price,
      p.due + ' → ' + due,
      p.supplier + ' → ' + (x.supplier || p.supplier),
    ].join(' / '),
  };
}
type Doc = Entry<'ledger'> | Entry<'statement'>;
export const negative = (kind: string) =>
  ['退货', '折让', '扣款', '补差减少', '红票', '退款', '冲减'].includes(kind);
export const sign = (kind: string) => (negative(kind) ? -1 : 1);
export const docKey = (v: Doc) =>
  JSON.stringify([v.org, v.supplier, v.doc, v.entry, v.kind]);
export function reconcile(
  b: Book,
  month: string,
  supplier: string,
  tolerance = 0.01,
) {
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw Error('金额容差必须为非负数');
  const internal = by(b.data.ledger, docKey),
    external = by(b.data.statement, docKey);
  const rows = [...new Set([...internal.keys(), ...external.keys()])].flatMap(
    (key) => {
      const a = internal.get(key) ?? [],
        d = external.get(key) ?? [],
        v = a[0] || d[0],
        w = d[0],
        all = [...a, ...d];
      if (
        !all.some((t) => t.date.startsWith(month)) ||
        (supplier && v.supplier !== supplier)
      )
        return [];
      const issues: string[] = [];
      if (!a.length) issues.push('我方漏单');
      if (!d.length) issues.push('供应商漏单');
      if (a.length > 1 || d.length > 1) issues.push('重复凭证');
      if (a.length && d.length) {
        if (v.date.slice(0, 7) !== w.date.slice(0, 7)) issues.push('跨月');
        if (v.currency !== w.currency) issues.push('币别差异');
        if (orderKey(v) !== orderKey(w)) issues.push('原单差异');
        if (skuKey(v) !== skuKey(w)) issues.push('物料或单位差异');
        if (v.qty !== w.qty) issues.push('数量差异');
        if (v.price !== w.price) issues.push('单价差异');
        if (Math.abs(money(v.tax - w.tax)) > tolerance) issues.push('税额差异');
        if (Math.abs(money(v.amount - w.amount)) > tolerance)
          issues.push('金额差异');
      }
      const amount = (r: Doc[]) =>
        r.length === 1 ? sign(v.kind) * r[0].amount : undefined;
      const ours = amount(a),
        theirs = amount(d);
      return [
        {
          key,
          v,
          w,
          issues,
          ours,
          theirs,
          delta:
            ours == null || theirs == null || v.currency !== w.currency
              ? undefined
              : money(ours - theirs),
        },
      ];
    },
  );
  return rows;
}
export function performanceRate<T>(v: T[], fn: (x: T) => boolean | undefined) {
  const values = v.map(fn).filter((x) => x !== undefined);
  return values.length
    ? round((values.filter(Boolean).length * 100) / values.length)
    : undefined;
}
