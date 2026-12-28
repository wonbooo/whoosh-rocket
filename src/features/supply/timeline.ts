import { tracking } from './business';
import type { Book } from './records';
import { orderKey, skuKey, stockKey } from './catalog';
export type Point = {
  date: string;
  kind: string;
  ref: string;
  detail: string;
  source: string;
  path: string;
};
export function calendar(b: Book, day: string) {
  const events: Point[] = [];
  const add = (
    date: string,
    kind: string,
    ref: string,
    detail: string,
    source: string,
    path: string,
  ) => {
    if (date) events.push({ date, kind, ref, detail, source, path });
  };
  for (const t of tracking(b, day)) {
    const v = t.v;
    if (t.active)
      add(
        t.due,
        '计划到货',
        v.bill,
        v.supplier + ' / ' + v.item + ' × ' + v.pending + ' ' + v.unit,
        v.origin,
        'execute',
      );
    if (t.eligible)
      add(
        v.deadline,
        '合同到期',
        v.contract || v.bill,
        v.supplier,
        v.origin,
        'partners',
      );
  }
  for (const v of b.data.ledger)
    if (v.kind === '应付')
      add(
        v.due,
        '付款核对',
        v.doc,
        v.supplier + ' · ' + v.amount + ' ' + v.currency,
        v.origin,
        'statements',
      );
  for (const v of b.data.invitations)
    add(
      v.until,
      '询价截止',
      v.enquiry,
      v.supplier + ' 第 ' + v.round + ' 轮',
      v.origin,
      'inquiry',
    );
  for (const v of b.data.quotes)
    if (v.approved === '已核')
      add(
        v.until,
        '报价失效',
        v.enquiry,
        v.item + ' · ' + v.supplier,
        v.origin,
        'inquiry',
      );
  for (const v of [...b.data.disposal, ...b.data.remedy, ...b.data.cases])
    if (v.state !== '已完成')
      add(
        v.due,
        '待办截止',
        v.ref,
        v.assignee + ' · ' + v.state,
        v.origin,
        'supplier' in v ? ('doc' in v ? 'statements' : 'partners') : 'stock',
      );
  for (const v of b.data.demand)
    add(
      v.due,
      v.kind + '需求',
      v.bill,
      v.item + ' × ' + v.qty,
      v.origin,
      'plan',
    );
  const latest = new Map<string, boolean>();
  const stocks = new Map(b.data.stock.map((s) => [stockKey(s), s]));
  for (const version of b.versions) {
    if (
      version.options.growth ||
      version.options.price ||
      version.options.delay ||
      version.options.exclude ||
      version.options.safety !== 100
    )
      continue;
    for (const l of version.lines) {
      if (latest.has(l.key)) continue;
      latest.set(l.key, true);
      if (!l.qty) continue;
      const stock = stocks.get(l.key);
      const lead = version.options.lead || stock?.lead || 0;
      const d = new Date(l.due + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - lead - version.options.holiday);
      if (Number.isFinite(d.getTime()))
        add(
          d.toISOString().slice(0, 10),
          '计划下单',
          version.name,
          l.item + ' × ' + l.qty,
          version.day,
          'plan',
        );
    }
  }
  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind),
  );
}
export function timeline(b: Book, id: string) {
  const v = b.data.orders.find((v) => v.id === id);
  if (!v) return [];
  const events: Point[] = [];
  const add = (
    date: string,
    kind: string,
    ref: string,
    detail: string,
    source: string,
    path: string,
  ) => events.push({ date, kind, ref, detail, source, path });
  const refs = new Set([v.bill, v.contract, v.link].filter(Boolean));
  for (const d of b.data.demand)
    if (v.org === d.org && d.bill === v.link && skuKey(d) === skuKey(v))
      add(
        d.due,
        d.kind + '需求',
        d.bill,
        d.qty + ' ' + d.unit + ' · 需求日期',
        d.origin,
        'plan',
      );
  for (const t of b.data.quotes)
    if (
      t.supplier === v.supplier &&
      skuKey(t) === skuKey(v) &&
      t.currency === v.currency &&
      t.date <= v.date
    ) {
      add(
        t.date,
        '同品询价参考',
        t.enquiry,
        t.price + ' ' + t.currency + ' · 第 ' + t.round + ' 轮',
        t.origin,
        'inquiry',
      );
    }
  add(
    v.date,
    '采购订单',
    v.bill,
    v.line + ' · ' + v.item + ' × ' + v.qty + ' ' + v.unit,
    v.origin,
    'execute',
  );
  for (const t of b.data.promises)
    if (orderKey(v) === orderKey(t))
      add(
        t.date,
        '承诺第 ' + t.revision + ' 次',
        t.bill,
        t.due + ' · ' + t.reason,
        t.operator,
        'execute',
      );
  for (const t of b.data.changes)
    if (orderKey(v) === orderKey(t)) {
      refs.add(t.ref);
      add(t.date, t.kind + '申请', t.ref, t.reason, t.applicant, 'execute');
      for (const e of b.events)
        if (e.kind === '采购变更' && e.ref === t.ref)
          add(e.at.slice(0, 10), e.status, e.ref, e.memo, e.by, 'execute');
    }
  if (v.arrived)
    add(
      v.arrived,
      '到货完成',
      v.bill,
      v.item + ' / 原交期 ' + v.due,
      v.origin,
      'execute',
    );
  for (const t of b.data.ledger)
    if (orderKey(v) === orderKey(t) && v.supplier === t.supplier) {
      refs.add(t.doc);
      add(
        t.date,
        t.kind,
        t.doc,
        t.amount + ' ' + t.currency + ' · ' + t.remark,
        t.origin,
        'statements',
      );
    }
  for (const f of b.files)
    if (refs.has(f.ref))
      add(f.at.slice(0, 10), f.kind + '附件', f.ref, f.name, f.by, 'files');
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
