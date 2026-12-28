import {
  readPurchases,
  oneOf,
  readStock,
  chunks,
  session,
} from '../procurement/read';
import { entry } from './records';
import { orderKey, stockKey, type Entry } from './catalog';
import type { Desk } from './context';
import { localCurrency } from '../procurement/pricing';
import { currentWorkspace } from '../procurement/workspace';

export async function collectOrders(
  c: Desk,
  refs: string[],
  signal: AbortSignal,
) {
  if (c.demo || !c.online) throw Error('请在正式资料中连接当前账套');
  const { org } = session();
  if (!refs.length || refs.length > 120) throw Error('请提供 1–120 个采购单号');
  const po = await chunks(refs, (codes) =>
    readPurchases(oneOf('FBillNo', codes), signal),
  );
  const { settings } = await currentWorkspace();
  if (refs.some((ref) => !po.some((p) => p.ref === ref)))
    throw Error('部分订单未取得，取消本次更新，请核对取消状态与组织权限');
  const known = new Map(c.data.orders.map((v) => [orderKey(v), v]));
  const requested = new Set(refs);
  const delivered = new Set(
    po.map((p) => JSON.stringify([org, p.ref, p.entry])),
  );
  if (
    po.some((p) => p.org !== org || !requested.has(p.ref)) ||
    delivered.size !== po.length
  )
    throw Error('采购单的组织、单号范围或分录不唯一，请核对原单');
  if (
    c.data.orders.some(
      (v) =>
        v.org === org && requested.has(v.bill) && !delivered.has(orderKey(v)),
    )
  )
    throw Error(
      '未返回本机已有的部分采购分录，原记录已保留。请先核实删除、取消或权限变化',
    );
  return po.map((v) => {
    if (
      !v.gross ||
      v.priceUnit !== v.unit ||
      !v.owner ||
      !v.receiveOrg ||
      v.receiveOrg !== org ||
      !v.warehouse ||
      !v.due
    )
      throw Error(
        v.ref + ' · 货主、收货组织、仓库、交期或计价单位需核实，请按模板导入',
      );
    const old = known.get(JSON.stringify([org, v.ref, v.entry]));
    const exact =
      old &&
      old.item === v.material &&
      old.spec === v.spec &&
      old.unit === v.unit &&
      old.warehouse === v.warehouse &&
      old.owner === v.owner &&
      old.supplier === v.supplier &&
      old.currency === localCurrency(settings, v.currency);
    if (old && !exact)
      throw Error(
        v.ref +
          ' / ' +
          v.entry +
          ' · 物料、供方、货主、仓库、单位或币别有变化，原记录已保留，请先核对关联资料',
      );
    const record = entry(
      'orders',
      {
        ...(exact ? old : {}),
        org,
        bill: v.ref,
        line: v.entry,
        item: v.material,
        spec: v.spec,
        warehouse: v.warehouse,
        owner: v.owner,
        unit: v.unit,
        supplier: v.supplier,
        currency: localCurrency(settings, v.currency),
        date: v.date,
        buyer: v.buyer,
        price: v.gross,
        qty: v.qty,
        stocked: v.stocked,
        returned: v.returned,
        pending: v.pending,
        due: old?.due || v.due,
        systemDue: v.due,
        billAmount: v.amount,
        arrived: v.approved && !v.pending ? old?.arrived : '',
        status: !v.approved
          ? '未审核'
          : !v.active
            ? '已关闭'
            : v.pending
              ? '执行中'
              : '已完成',
      },
      c.actor,
      '金蝶只读 · ' + v.ref + ' · 当前交期 ' + v.due,
    );
    return old ? { ...record, id: old.id } : record;
  });
}
export async function collectStock(
  c: Desk,
  codes: string[],
  signal: AbortSignal,
) {
  if (c.demo || !c.online) throw Error('请在正式资料中连接当前账套');
  if (!codes.length || codes.length > 120)
    throw Error('请提供 1–120 个物料编码');
  const stocks = await readStock(codes, signal);
  const result: Entry<'stock'>[] = [];
  const key = (row: Parameters<typeof stockKey>[0] & { state: string }) =>
    stockKey(row) + '#' + row.state;
  const available = new Map(
    c.data.stock.filter((v) => !v.batch).map((v) => [key(v), v]),
  );
  const seen = new Set<string>();
  for (const s of stocks) {
    const old = available.get(key({ ...s, item: s.material }));
    if (
      !old ||
      s.org !== c.org ||
      !codes.includes(s.material) ||
      seen.has(old.id)
    )
      throw Error(
        s.material +
          ' · 需要唯一的、已维护成本与补货参数的同仓同货主库存底表。批号、库存状态或多行不明确时请按模板核对',
      );
    seen.add(old.id);
    result.push({
      ...entry(
        'stock',
        {
          ...old,
          date: c.day,
          qty: s.qty,
          locked: s.locked,
          free: s.available,
          horizon: '',
        },
        c.actor,
        '金蝶只读 · 库存内码 ' + s.id,
      ),
      id: old.id,
    });
  }
  if (
    !result.length ||
    codes.some((code) => !result.some((v) => v.item === code)) ||
    c.data.stock.some(
      (v) => v.org === c.org && codes.includes(v.item) && !seen.has(v.id),
    )
  )
    throw Error('库存没有完整对应，未以零覆盖原记录');
  return result;
}
