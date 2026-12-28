import { allowedRow, type Fact, scopeValue } from '../../../team/policy.mjs';
import { orderGuard } from './orderGuard';
import { sendTeam, teamDigest, useTeam } from './client';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import type { BatchItem, OrderBatch } from '../orders/batches';
import { calcPrice, localCurrency, priceTotals } from '../procurement/pricing';
import {
  defaults,
  scenarios,
  type Draft,
  type Row,
} from '../procurement/model';
import type { Inspection } from '../procurement/risk';

export async function requireCapability(
  purpose: 'restore' | 'export' | 'rules' | 'editPrice' | 'price',
) {
  const { data: state, endpoint } = useTeam.getState();
  if (!useKingdeeStore.getState().sessionId && !state) return;
  const binding = useKingdeeStore.getState().sessionId
    ? await orderGuard()
    : undefined;
  if (state !== useTeam.getState().data)
    throw Error('团队连接已变化，请重新核对权限');
  if (
    binding?.managed &&
    (!state?.access ||
      state.space !== binding.space ||
      endpoint !== binding.endpoint ||
      state.me.team !== binding.team)
  )
    throw Error('请先连接原团队以核实成员权限');
  if (!state?.access) return;
  if (!state.access.policy[purpose]) throw Error('当前团队成员无此操作权限');
  const result = await sendTeam('permit', { purpose });
  if ((result as { version?: number })?.version !== state.access.version)
    throw Error('成员授权版本有变，请刷新团队权限后重试');
  if ((result as { ok?: boolean })?.ok !== true)
    throw Error('团队未确认权限，请先核对连接');
}
export const manualPrice = (r: Row) =>
  !!r.price &&
  (!r.offerId || r.priceSource === '手工' || r.priceSource === '临时估价');
export function checkMember(d: Draft, check: Inspection) {
  const data = useTeam.getState().data,
    p = data?.access?.policy;
  if (!p) return;
  const kind = scenarios[d.scenario][1];
  if (kind && (!p.kinds.includes(kind) || !p.actions.includes('create')))
    throw Error('当前成员不可创建该类单据');
  if (d.rows.some((r) => !allowedRow(p, r)))
    throw Error('明细超出团队的部门、供应商或仓库范围');
  if (!p.editPrice && d.rows.some(manualPrice))
    throw Error('当前成员不可手工改价，请采用已审核报价');
  if (!p.price && d.rows.some((r) => r.price))
    throw Error('当前成员不具备团队价格查看权限');
  if (p.reviewAbove) {
    const amounts = check.totals.amounts;
    if (
      !amounts.length ||
      amounts.some(
        (v) =>
          v.unpriced ||
          v.currency.trim().toUpperCase() !== p.currency.toUpperCase(),
      )
    )
      throw Error('请按团队授权币别核实价格');
    if (
      amounts.reduce((sum, v) => sum + Math.round(v.total * 100), 0) >=
      p.reviewAbove
    )
      check.review = true;
  }
  return {
    id: data.me.id,
    space: data.space,
    version: data.access!.version,
    quota: data.access!.quotaVersion,
  };
}
export async function reservationFacts(
  space: string,
  b: OrderBatch,
  item: BatchItem,
): Promise<Fact[]> {
  const s = { ...defaults(), currencies: b.center?.currencies ?? [] };
  const draft = b.center?.draft;
  const charges = draft
    ? priceTotals(draft.rows, s).charges
    : new Map<string, number>();
  const seen = new Map<string, Promise<string>>();
  const sha = (k: string, v: string) => {
    const key = scopeValue(space, k, v);
    if (!seen.has(key)) seen.set(key, teamDigest(key));
    return seen.get(key)!;
  };
  const result: Fact[] = [];
  for (const line of item.lines) {
    const indices = b.center?.sources[line.sourceRow - 1];
    const rows = indices?.map((i) => draft!.rows[i]) ?? [undefined];
    for (const r of rows) {
      const cost = r && calcPrice(r),
        contract = r?.priceSource === '合同' ? r.priceRef : '';
      const unit = r?.unit || line.unit;
      const currency = localCurrency(s, r?.currency ?? '');
      if (!line.supplier.trim() || !line.warehouse.trim())
        throw Error('请先核对供应商与仓库编码');
      result.push({
        supplier: await sha('supplier', line.supplier),
        department: r?.department
          ? await sha('department', r.department)
          : null,
        warehouse: await sha('warehouse', line.warehouse),
        unit: unit ? await sha('unit', unit) : null,
        contract: contract ? await sha('contract', contract) : null,
        currency,
        amount: cost
          ? Math.round(cost.amount * 100) +
            Math.round((charges.get(r!.id) ?? 0) * 100)
          : null,
        qty: r?.qty || line.qty.toFixed(8),
        manual: !!r && manualPrice(r),
      });
    }
  }
  return result;
}
