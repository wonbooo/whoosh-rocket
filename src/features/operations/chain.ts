import { key, group, sum } from '../insights/lines';
import { type Row, type Book, ref, round } from './model';
import type { Trail } from '../office/trace';
export const steps = [
  '采购申请',
  '采购订单',
  '收料通知',
  '采购入库',
  '采购退料',
  '应付分录',
  '付款分录',
];
const allowed: Record<string, string[]> = {
  采购申请: [],
  采购订单: ['采购申请'],
  收料通知: ['采购订单'],
  采购入库: ['采购订单', '收料通知'],
  采购退料: ['采购订单', '采购入库', '收料通知'],
  应付分录: ['采购订单', '采购入库'],
  付款分录: ['应付分录'],
};
const business = (r: Row) => r.status === '已审核';
const parentKey = (r: Row) => key(r.org, r.parent, r.parentFid, r.parentEntry);
export function fromTrace(trail: Trail[]) {
  const lines = trail.flatMap((t) =>
    t.rows.map((r) => ({ ...r, stage: t.stage }) as Row),
  );
  const orders = new Map(
    lines
      .filter((r) => r.stage === '采购订单')
      .map((r) => [key(r.org, r.entry), r]),
  );
  for (const r of lines) {
    if (r.stage === '采购申请') {
      for (const code of r.source?.split('、') ?? []) {
        const order = orders.get(key(r.org, code));
        if (order)
          Object.assign(order, {
            parent: r.stage,
            parentFid: r.fid,
            parentEntry: r.entry,
          });
      }
    } else if (r.stage !== '采购订单') {
      const source = orders.get(key(r.org, r.source));
      if (source)
        Object.assign(r, {
          parent: source.stage,
          parentFid: source.fid,
          parentEntry: source.entry,
        });
    }
  }
  return lines;
}
export type LinkRow = {
  r: Row;
  parent?: Row;
  problem?: string;
  counted: boolean;
};
export function purchaseChain(data: Book, bill: string, entry = '') {
  const records = [
    ...(data.tables.steps ?? []),
    ...(data.tables.payables ?? []),
    ...(data.tables.payments ?? []),
  ];
  const orders = records.filter(
    (r) =>
      r.stage === '采购订单' &&
      r.bill.trim().toLowerCase() === bill.trim().toLowerCase(),
  );
  if (!orders.length) throw new Error('未查到对应的采购订单，请核对完整单号');
  if (new Set(orders.map((r) => key(r.org, r.fid))).size !== 1)
    throw new Error('订单编号对应多个组织或内码，不能拼接');
  const known = new Map<string, LinkRow>(),
    all = new Map(records.map((r) => [ref(r), r]));
  if (all.size !== records.length)
    throw new Error('发现重复分录，已暂停单据关联');
  for (const r of orders) {
    if (entry && r.entry !== entry) continue;
    const parent = all.get(parentKey(r));
    const mismatch =
      parent && (parent.stage !== '采购申请' || parent.item !== r.item);
    if (parent && !mismatch)
      known.set(ref(parent), { r: parent, counted: business(parent) });
    known.set(ref(r), {
      r,
      parent: mismatch ? undefined : parent,
      counted: business(r),
      problem: mismatch
        ? '申请与订单物料或类型不符'
        : r.parent && !parent
          ? '申请原单缺失'
          : undefined,
    });
  }
  if (entry && !known.size) throw new Error('所选订单分录不存在');
  const byStage = group(records, (r) => r.stage!);
  for (const stage of steps.slice(2)) {
    for (const r of byStage.get(stage) ?? []) {
      const parent = known.get(parentKey(r));
      if (!parent) continue;
      const wrong = !allowed[stage].includes(parent.r.stage!);
      const problem = wrong
        ? '来源环节不匹配'
        : r.item && parent.r.item && r.item !== parent.r.item
          ? '上下游物料不一致'
          : r.currency && parent.r.currency && r.currency !== parent.r.currency
            ? '付款与应付币别不同'
            : !parent.counted
              ? '上游未通过核对'
              : !business(r)
                ? '该行未审核或已作废'
                : r.date < parent.r.date
                  ? '业务日期早于来源，请核实'
                  : r.balance != null &&
                      r.amount != null &&
                      r.balance > r.amount
                    ? '剩余金额大于应付，需核对'
                    : undefined;
      known.set(ref(r), { r, parent: parent.r, counted: !problem, problem });
    }
  }
  const connected = Array.from(known.values());
  for (const row of connected)
    if (!row.counted && !row.problem) row.problem = '状态未通过';
  const list = steps.map((name) => {
    const lines = connected.filter((l) => l.r.stage === name);
    const active = lines.filter((l) => l.counted).map((l) => l.r);
    const financial = name === '付款分录' || name === '应付分录';
    const buckets = Array.from(
      group(active, (r) => (financial ? r.currency! : r.unit!)).entries(),
      ([unit, rows]) => ({
        unit,
        value: round(sum(rows, (r) => (financial ? r.amount! : r.qty!))),
      }),
    );
    const provided =
      name === '付款分录'
        ? !!data.tables.payments
        : name === '应付分录'
          ? !!data.tables.payables
          : true;
    const state = data.unverified?.includes(name)
      ? '待核对'
      : !provided
        ? '未接入'
        : !lines.length
          ? '无关联记录'
          : lines.some((l) => l.problem)
            ? '待核对'
            : '已关联';
    return { name, lines, active, buckets, provided, state };
  });
  const payments = group(list[6].active, parentKey);
  const reconciliation = list[5].active.map((r) => {
    const linked = payments.get(ref(r)) ?? [];
    const paid = linked.length
      ? round(sum(linked, (l) => l.amount!))
      : undefined;
    const difference =
      r.balance != null && paid != null
        ? round(r.amount! - r.balance - paid)
        : undefined;
    const message =
      paid == null
        ? '缺少可核对付款'
        : paid > r.amount! + 0.005
          ? '分摊超过应付'
          : difference == null
            ? '缺少未核销余额'
            : Math.abs(difference) > 0.005
              ? '差额待核对'
              : '金额勾稽一致';
    return { r, linked, paid, difference, message };
  });
  const missing = records.filter(
    (r) =>
      !known.has(ref(r)) &&
      (!r.parent || !all.has(parentKey(r))) &&
      r.stage !== '采购申请' &&
      r.stage !== '采购订单',
  );
  return { list, connected, reconciliation, missing };
}
export type Procurement = ReturnType<typeof purchaseChain>;
