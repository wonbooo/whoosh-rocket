import {
  operateBills,
  saveGroups,
  type CreatedBill,
} from '@/apis/kingdee/receipts';
import { kingdeeApi } from '@/apis/kingdee/api';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { dayText, scenarios, type Row } from './model';
import { calcPrice } from './pricing';
import type { BatchItem, OrderBatch } from '../orders/batches';
import { ticketRow, validTicket, type Ticket } from './ticket';
import { record } from '../orders/reconcile';
import { orderDate, type OrderLine } from '../orders/types';

const code = (FNumber: string) => ({ FNumber });
const organization = (Id: number) => ({ Id });
const curr = (t: Ticket, r: Row) =>
  t.currencies.find((c) => c.currency === r.currency)?.erp || r.currency;
function value(r: Row, t: Ticket) {
  if (
    r.priceSource === '临时估价' &&
    t.draft.scenario === 'aftersale' &&
    r.price === '0.01' &&
    r.tax === '0' &&
    r.priceNote.trim()
  )
    return { net: 0.01, gross: 0.01, tax: 0 };
  const p = calcPrice(r);
  if (!p || p.net == null || p.tax == null)
    throw new Error('请核实含税、未税单价及税率');
  return p;
}
export function businessModel(
  batch: OrderBatch,
  item: BatchItem,
  orgId: number,
) {
  const t = batch.center;
  if (!t || t.org !== String(orgId) || !item.lines.length)
    throw new Error('批次组织或业务明细不完整');
  const kind = batch.kind,
    org = organization(orgId);
  const rows = item.lines.map((line) => ticketRow(t, line));
  const r = rows[0];
  if (
    !r.supplier ||
    !r.material ||
    rows.some(
      (v) =>
        !v.unit ||
        !v.material ||
        !v.warehouse ||
        v.supplier !== r.supplier ||
        !dayText(v.due) ||
        !(Number(v.qty) > 0),
    )
  )
    throw new Error('表头与下单明细不匹配');
  if (kind === 'packaging')
    return {
      F_PRZG_KCZZ: org,
      F_PRZG_SQRQ: t.day,
      F_PRZG_GYS: code(r.supplier),
      F_PRZG_HZ: code(r.owner),
      ...(r.buyer ? { F_PRZG_CGY: code(r.buyer) } : {}),
      ...(r.department ? { F_PRZG_BM: code(r.department) } : {}),
      FEntity: rows.map((v) => ({
        F_PRZG_WLBM: code(v.material),
        F_PRZG_SHCK: code(v.warehouse),
        F_PRZG_HZ1: code(v.owner),
        F_PRZG_DW: code(v.unit),
        F_PRZG_SQSL: Number(v.qty),
        F_PRZG_YJRKRQ: dayText(v.due),
        ...(v.keeper ? { F_PRZG_BGZ1: code(v.keeper) } : {}),
      })),
    };
  if (kind === 'subcontract')
    return {
      FBillType: code('WWDD01_SYS'),
      FDate: t.day,
      FSubOrgId: org,
      FTreeEntity: rows.map((v) => ({
        FMaterialId: code(v.material),
        FQty: Number(v.qty),
        FPlanFinishDate: dayText(v.due),
        FSupplierId: code(v.supplier),
        FStockID: code(v.warehouse),
        FUnitID: code(v.unit),
        FStockInOrgId: org,
        FRequestOrgId: org,
        ...(v.buyer ? { F_PRZG_procure: code(v.buyer) } : {}),
      })),
    };
  if (
    !t.billType ||
    !r.currency ||
    rows.some((v) => v.currency !== r.currency || v.department !== r.department)
  )
    throw new Error('单据类型、部门或结算币别不一致');
  if (kind === 'purchase') {
    if (!r.buyer || rows.some((v) => v.buyer !== r.buyer))
      throw new Error('采购员不唯一');
    return {
      FBillTypeID: code(t.billType),
      FDate: t.day,
      FPurchaseOrgId: org,
      FSupplierId: code(r.supplier),
      FPurchaserId: code(r.buyer),
      ...(r.department ? { FPurchaseDeptId: code(r.department) } : {}),
      FPOOrderFinance: {
        FSettleCurrId: code(curr(t, r)),
        FIsIncludedTax: true,
      },
      FPOOrderEntry: rows.map((v) => {
        const p = value(v, t);
        return {
          FMaterialId: code(v.material),
          FQty: Number(v.qty),
          FDeliveryDate: dayText(v.due),
          FUnitId: code(v.unit),
          FPriceUnitId: code(v.unit),
          F_PRZG_Warehouse: code(v.warehouse),
          FEntryTaxRate: p.tax,
          FTaxPrice: p.gross,
          FRequireOrgId: org,
          FReceiveOrgId: org,
        };
      }),
    };
  }
  if (kind !== 'request' && kind !== 'aftersale')
    throw new Error('此场景不支持直接创建');
  return {
    FBillTypeID: code(t.billType),
    FRequestType: 'Material',
    FApplicationOrgId: org,
    FApplicationDate: t.day,
    FCurrencyId: code(curr(t, r)),
    FExchangeTypeId: code('HLTX01_SYS'),
    ...(r.department ? { FApplicationDeptId: code(r.department) } : {}),
    FEntity: rows.map((v) => {
      const p = value(v, t);
      return {
        FMaterialId: code(v.material),
        FReqQty: Number(v.qty),
        FArrivalDate: dayText(v.due),
        FSuggestSupplierId: code(v.supplier),
        FUnitId: code(v.unit),
        FPriceUnitId: code(v.unit),
        FStockId: code(v.warehouse),
        FPurchaseOrgId: org,
        FRequireOrgId: org,
        FReceiveOrgId: org,
        FEvaluatePrice: p.net,
        FTAXPRICE: p.gross,
        FTAXRATE: p.tax,
        ...(v.buyer ? { FPurchaserId: code(v.buyer) } : {}),
      };
    }),
  };
}
export function saveDocument(batch: OrderBatch, item: BatchItem) {
  const { orgId } = useKingdeeStore.getState();
  if (!batch.center || !orgId || !validTicket(batch))
    throw new Error('无法确认批次快照');
  const formId = scenarios[batch.center.draft.scenario][2];
  return saveGroups(
    [{ supplier: item.lines[0].supplier, rows: item.lines }],
    () => businessModel(batch, item, orgId),
    (model) => kingdeeApi.saveBill({ formId, model }),
  );
}
export function operatePurchase(
  action: 'submit' | 'audit' | 'push',
  bills: CreatedBill[],
) {
  const formId = 'PUR_PurchaseOrder';
  return operateBills(action, bills, {
    submit: (numbers, ids) => kingdeeApi.submitBill({ formId, numbers, ids }),
    audit: (numbers, ids) => kingdeeApi.auditBill({ formId, numbers, ids }),
    push: async () => {
      throw new Error('采购订单不支持该下推');
    },
  });
}

type Obj = Record<string, unknown>;
function pick(o: Obj, field: string, ...aliases: string[]) {
  const names = [field, ...aliases, field.replace(/^F/, '')].map((n) =>
    n.toLowerCase(),
  );
  const keys = Object.keys(o);
  for (const name of names) {
    const key = keys.find((k) => name === k.toLowerCase());
    if (key) return o[key];
  }
  return undefined;
}
function idOf(v: unknown) {
  const obj = record(v);
  const id =
    pick(obj, 'FID', 'Id') ??
    (typeof v === 'string' || typeof v === 'number' ? v : '');
  if (typeof id === 'number' && !Number.isSafeInteger(id))
    throw new Error('分录内码精度不足');
  return String(id).trim();
}
function numberOf(v: unknown) {
  return String(
    pick(record(v), 'FNumber') ?? (typeof v === 'string' ? v : ''),
  ).trim();
}
function same(expected: Obj, actual: Obj): string {
  for (const [k, v] of Object.entries(expected)) {
    const raw = pick(actual, k);
    if (k === 'FPOOrderFinance') {
      if (Array.isArray(raw) && raw.length !== 1) return k;
      const child = Array.isArray(raw) ? raw[0] : raw;
      const diff = same(record(v), record(child));
      if (diff) return diff;
    } else if (v != null && typeof v === 'object') {
      if ('FNumber' in v ? numberOf(raw) !== v.FNumber : idOf(raw) !== idOf(v))
        return k;
    } else if (typeof v === 'number') {
      if (
        raw == null ||
        String(raw).trim() === '' ||
        !Number.isFinite(Number(raw)) ||
        Math.abs(Number(raw) - v) > (/Price/i.test(k) ? 0.000001 : 0.00000001)
      )
        return k;
    } else if (typeof v === 'boolean') {
      if (![true, 1, 'true', '1'].includes(raw as string | number | boolean))
        return k;
    } else if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) {
      if (dayText(String(raw).split(/[T ]/)[0]) !== v) return k;
    } else if (v !== raw) return k;
  }
  return '';
}
function description(l: OrderLine, entry: string) {
  return [
    l.materialNumber + ' × ' + l.qty,
    l.unit,
    l.warehouse,
    orderDate(l),
    '分录 ' + entry,
  ].join(' · ');
}
export function reconcileTicket(
  doc: Obj,
  b: OrderBatch,
  item: BatchItem,
  orgId: number,
) {
  const model: Obj = businessModel(b, item, orgId);
  const key =
    b.kind === 'purchase'
      ? 'FPOOrderEntry'
      : b.kind === 'subcontract'
        ? 'FTreeEntity'
        : 'FEntity';
  const expected = model[key] as Obj[];
  const actual = pick(doc, key, ...(key === 'FEntity' ? ['ReqEntry'] : []));
  delete model[key];
  const mismatch = same(model, doc);
  if (mismatch) throw new Error('金蝶表头缺失或与快照不符 · ' + mismatch);
  if (!Array.isArray(actual) || actual.length !== expected.length)
    throw new Error('原单明细缺失或分录数量不一致');
  const remaining = actual.map(record);
  const ids = remaining.map((v) =>
    idOf(pick(v, 'FEntryID', 'EntryID', 'Id', 'FID')),
  );
  if (
    ids.some((id) => !/^[1-9]\d{0,23}$/.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw new Error('原单分录内码为空或重复');
  const entries = expected.map((e, i) => {
    const matches = remaining.map((v, j) => ({
      id: ids[j],
      j,
      diff: same(e, v),
    }));
    const match = matches.find(
      (v) => !v.diff && (!item.entries || v.id === item.entries[i]),
    );
    if (!match)
      throw new Error(
        '原单明细与快照不符，请核对物料、数量、组织、单位、仓库、交期与价格 · ' +
          (matches[0]?.diff || '分录内码'),
      );
    if (b.kind === 'purchase' && b.center) {
      const raw = pick(
        remaining[match.j],
        'FAllAmount',
        'FEntryAllAmount',
        'EntryAllAmount',
      );
      const price = calcPrice(ticketRow(b.center, item.lines[i]));
      if (
        raw !== undefined &&
        (!price ||
          !['number', 'string'].includes(typeof raw) ||
          !String(raw).trim() ||
          !Number.isFinite(Number(raw)) ||
          Math.abs(Number(raw) - price.amount) >= 0.005)
      )
        throw new Error(
          '原单价税合计与快照不符，请核对折扣、计价数量和舍入金额',
        );
    }
    remaining.splice(match.j, 1);
    ids.splice(match.j, 1);
    return match.id;
  });
  return {
    entries,
    materialLines: item.lines.map((line, i) => description(line, entries[i])),
  };
}
