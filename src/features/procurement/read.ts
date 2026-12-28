import { kingdeeApi } from '@/apis/kingdee/api';
import { useKingdeeStore, assertGeneration } from '@/store/useKingdeeStore';
import { businessDay } from '@/lib/businessDate';
import {
  dayText,
  shift,
  fields,
  type Row,
  type Scenario,
  type Settings,
} from './model';
import { currencyCode } from './risk';
import type { Master, Profile, Purchase, Stock } from './evidence';

export const literal = (s: string) => {
  if (!s.trim() || s.length > 256 || /\p{Cc}/u.test(s))
    throw new Error('查询编码含非法字符或超长');
  return "'" + s.replaceAll("'", "''") + "'";
};
export const distinct = (values: string[]) => [
  ...new Set(values.filter(Boolean)),
];
export const oneOf = (field: string, codes: string[]) => {
  if (!codes.length) throw new Error('请选择查询范围');
  return field + ' IN (' + distinct(codes).map(literal).join(',') + ')';
};
export const asText = (v: unknown) => {
  if (typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v))
    throw new Error('内码或数值精度不足');
  if (v != null && !['number', 'string', 'boolean'].includes(typeof v))
    throw new Error('字段类型未知');
  return String(v ?? '').trim();
};
export const asNumber = (v: string) => {
  if (!/^-?\d+(\.\d+)?$/.test(v) || !Number.isFinite(+v))
    throw new Error('数量或金额为空或无效');
  return Number(v);
};
export const asDay = (v: string) => dayText(v.split(/[T ]/)[0]);
export const optional = (v: string) => (v ? asNumber(v) : undefined);
export const yes = (v: string) =>
  ['1', 'true', '是', 'y'].includes(v.toLowerCase());
export function session() {
  const { orgId, sessionId, generation } = useKingdeeStore.getState();
  if (!sessionId || !orgId || orgId <= 0 || !Number.isSafeInteger(orgId))
    throw new Error('请先连接金蝶并确认当前组织');
  return { org: String(orgId), generation };
}
export async function query<const M extends Record<string, string>>(
  formId: string,
  map: M,
  filter: string,
  signal?: AbortSignal,
  limit = 1500,
  preview = false,
) {
  const { generation, org } = session();
  signal?.throwIfAborted();
  const names = Object.keys(map) as (keyof M)[];
  const order = [map.id || map.code, map.entry].filter(Boolean);
  const page = await kingdeeApi.queryBill<unknown[]>({
    formId,
    fieldKeys: Object.values(map).join(','),
    filterString: filter,
    orderString: order.map((k) => k + ' ASC').join(','),
    topCount: 0,
    limit: limit + 1,
    signal,
  });
  signal?.throwIfAborted();
  assertGeneration(generation);
  if (!preview && (page.truncated || page.rows.length > limit))
    throw new Error('查询超过上限，请缩小范围');
  const seen = new Set<string>();
  return page.rows.slice(0, limit).map((values) => {
    if (!Array.isArray(values) || values.length !== names.length)
      throw new Error('返回字段不完整');
    const out = Object.fromEntries(
      names.map((k, i) => [k, asText(values[i])]),
    ) as Record<keyof M, string>;
    if ('org' in map && out.org !== org)
      throw new Error('查询返回了其他组织的资料');
    if ('id' in map) {
      const unique = JSON.stringify([out.id, out.entry]);
      if (!out.id || ('entry' in map && !out.entry) || seen.has(unique))
        throw new Error('内码缺失或分录重复，暂停合计');
      seen.add(unique);
    }
    return out;
  });
}
export async function chunks<T>(
  values: string[],
  fn: (codes: string[]) => Promise<T[]>,
) {
  const list = distinct(values);
  const rows: T[] = [];
  for (let i = 0; i < list.length; i += 60)
    rows.push(...(await fn(list.slice(i, i + 60))));
  return rows;
}
const masters: Record<Master, string> = {
  material: 'BD_MATERIAL',
  supplier: 'BD_Supplier',
  warehouse: 'BD_STOCK',
  destination: 'BD_STOCK',
  department: 'BD_Department',
  unit: 'BD_UNIT',
  buyer: 'BD_BUYER',
  org: 'ORG_Organizations',
  owner: 'ORG_Organizations',
  keeper: 'ORG_Organizations',
  currency: 'BD_Currency',
};
const related: Record<string, string> = {
  组织: 'ORG_Organizations',
  供应商: 'BD_Supplier',
  客户: 'BD_Customer',
};
const searchCache = new Map<string, { rows: Profile[]; at: number }>();
useKingdeeStore.subscribe((s, p) => {
  if (s.generation !== p.generation) searchCache.clear();
});
export async function directory(
  k: Master,
  values: string[],
  signal?: AbortSignal,
  keyword = '',
  type = '',
  scan = false,
) {
  const { org, generation } = session();
  const term = keyword.trim();
  if (!term && !values.length) throw new Error('请填写查询内容');
  if (term && ((!scan && /[%_[\]]/.test(term)) || term.length > 100))
    throw new Error('请使用不含通配符的编码、名称、规格或条码');
  const form = type ? related[type] : masters[k];
  if (
    !form ||
    !Object.values({ ...masters, customer: 'BD_Customer' }).includes(form)
  )
    throw new Error('基础资料类型未指定');
  const cacheKey = JSON.stringify([generation, k, term, type, scan]);
  const cached = searchCache.get(cacheKey);
  if (term && cached && Date.now() - cached.at < 60000) return cached.rows;
  const scope =
    form === 'ORG_Organizations'
      ? k === 'org'
        ? 'FORGID'
        : ''
      : k === 'buyer'
        ? 'FBIZORGID'
        : ['currency', 'unit'].includes(k)
          ? ''
          : 'FUseOrgId';
  const map: Record<string, string> = {
    code: 'FNumber',
    name: 'FName',
    status: 'FDocumentStatus',
    enabled: 'FForbidStatus',
    ...(scope ? { org: scope } : {}),
  };
  const keys = ['FNumber', 'FName'];
  if (k === 'material') {
    Object.assign(map, {
      spec: 'FSpecification',
      unit: 'FBaseUnitId.FNumber',
      barcode: 'FBARCODE',
      warehouse: 'FStockId.FNumber',
      buyUnit: 'FPurchaseUnitId.FNumber',
      priceUnit: 'FPurchasePriceUnitId.FNumber',
      subUnit: 'FSubconUnitId.FNumber',
      group: 'FMaterialGroup.FNumber',
      minimum: 'FMinPOQty',
      safety: 'FSafeStock',
      canBuy: 'FIsPurchase',
    });
    keys.push('FSpecification', 'FBARCODE', 'FGoodBarCode_CMK');
  }
  if (k === 'supplier') {
    Object.assign(map, { short: 'FShortName' });
    keys.push('FShortName');
  }
  if (k === 'buyer')
    Object.assign(map, { department: 'FDEPTID.FNumber', use: 'FISUSE' });
  const filter =
    scan && term && k === 'material'
      ? '(FNumber = ' + literal(term) + ' OR FBARCODE = ' + literal(term) + ')'
      : term
        ? '(' +
          keys
            .map((f) => f + " LIKE '%" + literal(term).slice(1, -1) + "%'")
            .join(' OR ') +
          ')'
        : k === 'org'
          ? 'FORGID = ' + org
          : oneOf('FNumber', values);
  const data = await query(
    form,
    map,
    (scope ? scope + ' = ' + org + ' AND ' : '') + filter,
    signal,
    term && !scan ? 30 : 500,
    !!term && !scan,
  );
  const rows = data.map((v): Profile => ({
    code: k === 'org' ? v.org : v.code,
    name: v.name,
    spec: v.spec,
    warehouse: v.warehouse,
    unit: v.unit,
    buyUnit: v.buyUnit,
    priceUnit: v.priceUnit,
    subUnit: v.subUnit,
    group: v.group,
    minimum: optional(v.minimum),
    safety: optional(v.safety),
    canBuy: v.canBuy ? yes(v.canBuy) : undefined,
    short: v.short,
    barcode: v.barcode,
    department: v.department,
    active:
      v.status === 'C' && v.enabled === 'A' && (k !== 'buyer' || yes(v.use)),
    type,
  }));
  if (term) {
    if (searchCache.size >= 60)
      searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(cacheKey, { at: Date.now(), rows });
  }
  return rows;
}
export async function checkDirectory(
  rows: Row[],
  settings: Settings,
  org: string,
  signal: AbortSignal,
  priced: boolean,
  requested?: Master[],
) {
  const result: Partial<Record<Master, Profile[]>> = {},
    missing: string[] = [];
  for (const k of requested ?? (Object.keys(masters) as Master[])) {
    signal.throwIfAborted();
    if (k === 'currency' && !priced) continue;
    const types =
      k === 'keeper' || k === 'owner'
        ? distinct(
            rows.map((r) =>
              r[k] ? r[k === 'owner' ? 'ownerType' : 'keeperType'] : '',
            ),
          )
        : [''];
    for (const type of types) {
      const list =
        k === 'org'
          ? [org]
          : rows.flatMap((r) =>
              type && r[k === 'owner' ? 'ownerType' : 'keeperType'] !== type
                ? []
                : [
                    k === 'currency'
                      ? currencyCode(settings, r.currency)
                      : r[k],
                  ],
            );
      if (!list.some(Boolean)) continue;
      try {
        const values = await chunks(list, (v) =>
          directory(k, v, signal, '', type),
        );
        result[k] = [...(result[k] ?? []), ...values];
      } catch {
        signal.throwIfAborted();
        missing.push(fields[k] + '查询受限或资料不完整，请核对字段和权限');
      }
    }
  }
  return { result, missing };
}
const basePoColumns = {
  org: 'FPurchaseOrgId',
  id: 'FID',
  entry: 'FPOOrderEntry_FEntryID',
  ref: 'FBillNo',
  date: 'FDate',
  supplier: 'FSupplierId.FNumber',
  buyer: 'FPurchaserId.FNumber',
  department: 'FPurchaseDeptId.FNumber',
  material: 'FMaterialId.FNumber',
  name: 'FMaterialId.FName',
  spec: 'FMaterialId.FSpecification',
  unit: 'FUnitId.FNumber',
  qty: 'FQty',
  amount: 'FAllAmount',
  currency: 'FSettleCurrId.FNumber',
  priceUnit: 'FPriceUnitId.FNumber',
  gross: 'FTaxPrice',
  tax: 'FEntryTaxRate',
  due: 'FDeliveryDate',
  warehouse: 'F_PRZG_Warehouse.FNumber',
  received: 'FReceiveQty',
  stocked: 'FStockInQty',
  returned: 'FMrbQty',
  pending: 'FRemainStockINQty',
  status: 'FDocumentStatus',
  cancel: 'FCancelStatus',
  close: 'FCloseStatus',
  stop: 'FMRPCloseStatus',
  freeze: 'FMRPFreezeStatus',
  terminate: 'FMRPTerminateStatus',
  changed: 'FModifyDate',
};
export const poColumns = {
  ...basePoColumns,
  owner: 'FOwnerId.FNumber',
  receiveOrg: 'FReceiveOrgId',
};
export async function readPurchases(
  filter: string,
  signal?: AbortSignal,
): Promise<Purchase[]> {
  const { org } = session();
  const predicate =
    'FPurchaseOrgId = ' + org + " AND FCancelStatus = 'A' AND (" + filter + ')';
  const rows = await query(
    'PUR_PurchaseOrder',
    poColumns,
    predicate,
    signal,
  ).catch(async (e) => {
    signal?.throwIfAborted();
    // Older forms may not expose entry ownership. Never infer it from the buyer.
    if (
      !(e instanceof Error) ||
      !/FOwnerId|FReceiveOrgId|字段不存在|无效的字段/i.test(e.message)
    )
      throw e;
    return (
      await query('PUR_PurchaseOrder', basePoColumns, predicate, signal)
    ).map((v) => ({ ...v, owner: '', receiveOrg: '' }));
  });
  return rows.map((v) => {
    if (v.cancel !== 'A' || !v.material || !v.ref || !v.unit || !asDay(v.date))
      throw new Error('采购订单关键字段不完整');
    return {
      ...v,
      qty: asNumber(v.qty),
      amount: asNumber(v.amount),
      received: asNumber(v.received),
      stocked: asNumber(v.stocked),
      returned: asNumber(v.returned),
      pending: asNumber(v.pending),
      gross: optional(v.gross),
      tax: optional(v.tax),
      date: asDay(v.date),
      due: asDay(v.due),
      approved: v.status === 'C',
      active: [v.close, v.stop, v.freeze, v.terminate].every((x) => x === 'A'),
    };
  });
}
export async function poForRows(
  rows: Row[],
  signal: AbortSignal,
  scene: Scenario,
  day = businessDay(),
) {
  const refs = distinct(rows.map((r) => r.ref));
  const extra =
    ['returns', 'change'].includes(scene) && refs.length
      ? ' OR ' + oneOf('FBillNo', refs)
      : '';
  return chunks(
    rows.map((r) => r.material),
    (codes) =>
      readPurchases(
        oneOf('FMaterialId.FNumber', codes) +
          " AND (FDate >= '" +
          shift(day, -89) +
          "' OR (FCloseStatus = 'A' AND FRemainStockINQty > 0)" +
          extra +
          ')',
        signal,
      ),
  );
}
export async function readStock(
  items: string[],
  signal: AbortSignal,
): Promise<Stock[]> {
  const { org } = session();
  const rows = await chunks(items, (codes) =>
    query(
      'STK_Inventory',
      {
        org: 'FStockOrgId',
        id: 'FID',
        owner: 'FOwnerId.FNumber',
        warehouse: 'FStockId.FNumber',
        material: 'FMaterialId.FNumber',
        spec: 'FMaterialId.FSpecification',
        unit: 'FBaseUnitId.FNumber',
        qty: 'FBaseQty',
        locked: 'FBaseLockQty',
        available: 'FBaseAVBQty',
        state: 'FStockStatusId.FName',
      },
      'FStockOrgId = ' + org + ' AND ' + oneOf('FMaterialId.FNumber', codes),
      signal,
    ),
  );
  return rows.map((v) => ({
    ...v,
    qty: asNumber(v.qty),
    locked: asNumber(v.locked),
    available: asNumber(v.available),
  }));
}
