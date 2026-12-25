import {
  sourceDay,
  sourceQuantity,
  sourceNumber as asAmount,
} from './sourceValues';
import { completeQuery, queryGuard } from '@/apis/kingdee/pagination';
import { kingdeeApi } from '@/apis/kingdee/api';
import { buildDateFilter, iterDateChunks } from '@/apis/kingdee/utils';
import { parseCatalog } from '@/features/analysis/catalog';
import { queryRange } from '@/features/supplier/aggregate';
import {
  resolveInstockFields,
  resolvePurchaseFields,
  resolveReceiveFields,
  type ArrivalBillFields,
  type PurchaseFields,
} from '@/features/supplier/timelinessFields';
import type {
  ArrivalReceipt,
  PurchaseLine,
} from '@/features/supplier/timeliness';

import type { OrganizationScope } from '@/features/analysis/sourceRules';
import {
  approvedFilter,
  catalogKey,
  sourceEntry,
  supplierLabel,
  type SourceIdentityFields,
} from './sourceFields';
import type { Replenishment } from './replenishment';

const RETURN_FORM = 'PUR_MRB';
const PURCHASE_FORM = 'PUR_PurchaseOrder';
const RECEIVE_FORM = 'PUR_ReceiveBill';
const INSTOCK_FORM = 'STK_InStock';
const OPEN_STATUS = new Set([
  'A',
  '未关闭',
  '未冻结',
  '未终止',
  '正常',
  '未业务关闭',
  '未业务冻结',
  '未业务终止',
]);
const EXCLUDED_STATUS = new Set([
  'B',
  '已关闭',
  '已冻结',
  '已终止',
  '业务关闭',
  '业务冻结',
  '业务终止',
]);
/** 采购订单的关闭状态（FCloseStatus）为已关闭。业务关闭/冻结/终止不算。 */
const CLOSED_STATUS = new Set(['B', '已关闭']);

export interface ArrivalSources {
  priceLines?: PurchaseLine[];
  returns?: Replenishment[];
  notices?: string[];
  incomplete?: boolean;
  lines: PurchaseLine[];
  referenceLines?: PurchaseLine[];
  receive: ArrivalReceipt[];
  instock: ArrivalReceipt[];
}

function shiftMonth(iso: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    throw new Error(`日期格式错误（需要 YYYY-MM-DD）: ${iso}`);
  }
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1 + months,
    Number(match[3]),
  );
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function arrivalWindows(today: Date): {
  delivery: { dateFrom: string; dateTo: string };
  previous: { dateFrom: string; dateTo: string };
  receipt: { dateFrom: string; dateTo: string };
} {
  const delivery = queryRange(today);
  return {
    delivery,
    previous: {
      dateFrom: shiftMonth(delivery.dateFrom, -12),
      dateTo: shiftMonth(delivery.dateTo, -12),
    },
    receipt: {
      dateFrom: shiftMonth(delivery.dateFrom, -12),
      dateTo: delivery.dateTo,
    },
  };
}

function isCompletePurchase(
  fields: Partial<PurchaseFields>,
): fields is PurchaseFields {
  return Boolean(
    fields.billNo &&
    fields.supplier &&
    fields.materialName &&
    fields.materialNumber &&
    fields.qty &&
    fields.deliveryDate &&
    fields.entryId &&
    fields.closeStatus &&
    fields.mrpClose &&
    fields.mrpFreeze &&
    fields.mrpTerminate,
  );
}

function isCompleteArrival(
  fields: Partial<ArrivalBillFields>,
): fields is ArrivalBillFields {
  return Boolean(
    fields.date &&
    fields.qty &&
    fields.billNo &&
    fields.entryId &&
    fields.materialNumber,
  );
}

function cellAt(row: unknown, key: string, index: number): unknown {
  if (Array.isArray(row)) {
    return row[index];
  }
  if (!row || typeof row !== 'object') {
    return undefined;
  }
  const record = row as Record<string, unknown>;
  const aliases = [key, key.replaceAll('.', '_')];
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(record, alias)) {
      return record[alias];
    }
  }
  return undefined;
}

function localizedText(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries = value.filter(
    (item): item is { Key?: unknown; Value?: unknown } =>
      Boolean(item) && typeof item === 'object' && 'Value' in item,
  );
  const preferred = entries.find((item) => item.Key === 2052) ?? entries[0];
  if (!preferred) {
    return null;
  }
  return preferred.Value == null ? '' : String(preferred.Value);
}

function asText(value: unknown): string {
  if (value == null) {
    return '';
  }
  const localized = localizedText(value);
  if (localized != null) {
    return localized;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const name = record.FName ?? record.Name ?? record.FNumber ?? record.Number;
    return name == null ? '' : asText(name);
  }
  return String(value);
}

function asDate(value: unknown) {
  return sourceDay(asText(value));
}

function isExcluded(values: string[]): boolean {
  return values.some((value) => EXCLUDED_STATUS.has(value.trim()));
}

function isClosed(value: string): boolean {
  return CLOSED_STATUS.has(value.trim());
}

async function queryChunk(
  formId: string,
  filterString: string,
  fieldKeys: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return completeQuery(
    (p) => kingdeeApi.queryBill(p),
    formId,
    filterString,
    fieldKeys,
    signal,
  );
}

async function queryRangeRows(
  formId: string,
  dateField: string,
  range: { dateFrom: string; dateTo: string },
  extraFilter: string,
  fieldKeys: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  const check = queryGuard(signal);
  for (const [from, to] of iterDateChunks(
    range.dateFrom,
    range.dateTo,
    'month',
  )) {
    check();
    rows.push(
      ...(await queryChunk(
        formId,
        buildDateFilter(dateField, from, to, extraFilter),
        fieldKeys,
        signal,
      )),
    );
  }
  return rows;
}

function optionalText(read: (key: string) => unknown, key?: string) {
  if (!key) return undefined;
  return asText(read(key)).trim() || undefined;
}

function optionalNumber(read: (key: string) => unknown, key?: string) {
  if (!key) return undefined;
  return asAmount(read(key)) ?? undefined;
}

function readIdentity(
  fields: SourceIdentityFields & { amount?: string },
  read: (key: string) => unknown,
) {
  const name = optionalText(read, fields.supplier);
  const supplierNumber = optionalText(read, fields.supplierNumber);
  const orgId = optionalText(read, fields.orgId);
  const currency = optionalText(read, fields.currency);
  const billId = optionalText(read, 'FID');
  return {
    ...(name || supplierNumber
      ? { supplier: supplierLabel(name ?? '', { supplierNumber, orgId }) }
      : {}),
    ...(supplierNumber ? { supplierNumber } : {}),
    ...(orgId ? { orgId } : {}),
    ...(fields.currency || fields.amount ? { currency: currency ?? '' } : {}),
    ...(billId && billId !== '0' ? { billId } : {}),
  };
}
function isChecked(raw: unknown): boolean | undefined {
  if (raw == null || String(raw).trim() === '') return;
  const value = String(raw).trim().toLowerCase();
  if (['true', '1', '是', 'y'].includes(value)) return true;
  if (['false', '0', '否', 'n'].includes(value)) return false;
}

function readPurchase(
  row: unknown,
  fields: PurchaseFields,
  keys: string[],
  purpose: 'delivery' | 'price' = 'delivery',
): PurchaseLine {
  const read = (key: string) => cellAt(row, key, keys.indexOf(key));
  const deliveryDate = asDate(read(fields.deliveryDate));
  if (!deliveryDate && purpose === 'delivery')
    throw new Error('采购订单数据不完整，交货日期无效。');
  const identity = readIdentity(fields, read);
  const supplier = identity.supplier;
  if (
    !supplier ||
    !asText(read(fields.billNo)).trim() ||
    !asText(read(fields.materialNumber)).trim()
  )
    throw new Error('采购订单数据不完整，供应商、订单号或物料缺失。');
  const statuses = [
    fields.closeStatus,
    fields.mrpClose,
    fields.mrpFreeze,
    fields.mrpTerminate,
  ].map((k) => asText(read(k)).trim());
  const [closeStatus] = statuses;
  if (
    purpose === 'delivery' &&
    statuses.some(
      (value) => !OPEN_STATUS.has(value) && !EXCLUDED_STATUS.has(value),
    )
  )
    throw new Error(
      '采购订单数据不完整，关闭、冻结或终止状态缺失或无法识别。请核实状态后再计算催办。',
    );
  const halted = isExcluded(statuses.slice(2));
  return {
    ...identity,
    supplier,
    ...(halted ? { halted } : {}),
    specification: optionalText(read, fields.specification),
    stockInQty: optionalNumber(read, fields.stockInQty),
    remainingStockQty: optionalNumber(read, fields.remainingStockQty),
    remainingReceiveQty: optionalNumber(read, fields.remainingReceiveQty),
    mrbQty: optionalNumber(read, fields.mrbQty),
    billNo: asText(read(fields.billNo)).trim(),
    entryId: asText(read(fields.entryId)).trim(),
    materialNumber: asText(read(fields.materialNumber)).trim(),
    materialName: asText(read(fields.materialName)).trim(),
    orderQty: sourceQuantity(read(fields.qty), '采购订单'),
    ...(fields.unit ? { unit: asText(read(fields.unit)).trim() } : {}),
    deliveryDate,
    ...(fields.amount ? { amount: asAmount(read(fields.amount)) } : {}),
    ...(fields.orderDate ? { orderDate: asDate(read(fields.orderDate)) } : {}),
    receivedQty: optionalNumber(read, fields.receivedQty),
    excluded: isExcluded(statuses),
    closed: isClosed(closeStatus),
  };
}

function readReceipt(
  row: unknown,
  fields: ArrivalBillFields,
  keys: string[],
): ArrivalReceipt {
  const read = (key: string) =>
    cellAt(
      row,
      key,
      keys.findIndex((k) => k.toUpperCase() === key.toUpperCase()),
    );
  const date = asDate(read(fields.date));
  if (!date) throw new Error('到货数据不完整，实际日期无效。');
  const orderEntryId = fields.orderEntryId
    ? asText(read(fields.orderEntryId)).trim()
    : '';
  return {
    ...readIdentity(fields, read),
    sourceType: optionalText(read, fields.sourceType),
    inspectionRequired: fields.inspectionRequired
      ? isChecked(read(fields.inspectionRequired))
      : undefined,
    inspectedQty: optionalNumber(read, fields.inspectedQty),
    purchaseQty: optionalNumber(read, fields.purchaseQty),
    purchaseUnit: optionalText(read, fields.purchaseUnit),
    entryId:
      orderEntryId && orderEntryId !== '0'
        ? orderEntryId
        : asText(read(fields.entryId)).trim(),
    billNo: asText(read(fields.billNo)).trim(),
    materialNumber: asText(read(fields.materialNumber)).trim(),
    date,
    qty: sourceQuantity(read(fields.qty), '到货'),
    ...(fields.unit ? { unit: asText(read(fields.unit)).trim() } : {}),
    ...(fields.receiptNo
      ? { receiptNo: asText(read(fields.receiptNo)).trim() }
      : {}),
    receiptEntry: optionalText(read, fields.receiptEntry),
    ...(fields.amount ? { amount: asAmount(read(fields.amount)) } : {}),
  };
}

function queryKeys(keys: (string | undefined)[]) {
  return Array.from(
    new Map(
      keys.filter((k): k is string => !!k).map((k) => [k.toUpperCase(), k]),
    ).values(),
  );
}

function identityKeys(f: SourceIdentityFields) {
  return ['FID', f.supplier, f.supplierNumber, f.orgId, f.currency];
}
function receiptKeys(f: ArrivalBillFields) {
  return queryKeys([
    f.date,
    f.qty,
    f.billNo,
    f.entryId,
    f.materialNumber,
    f.amount,
    f.orderEntryId,
    f.receiptNo,
    f.receiptEntry,
    f.unit,
    ...identityKeys(f),
    f.sourceType,
    f.inspectionRequired,
    f.inspectedQty,
    f.purchaseQty,
    f.purchaseUnit,
  ]);
}
async function loadReturns(
  range: { dateFrom: string; dateTo: string },
  scope?: OrganizationScope,
  signal?: AbortSignal,
): Promise<Replenishment[]> {
  const catalog = parseCatalog(
    RETURN_FORM,
    await kingdeeApi.queryMetadata(RETURN_FORM, signal),
  );
  const key = (k: string) => catalogKey(catalog, k);
  const quantity = key('FREPLENISHQTY');
  const unit = key('FCarryUnitId');
  const entry = sourceEntry(
    catalog,
    catalog.fields.find((f) => f.key === quantity)?.entity,
  );
  if (
    !quantity ||
    !entry ||
    !key('FMaterialId') ||
    !unit ||
    !key('FCancelStatus')
  )
    throw new Error('退料单缺少补料或状态字段');
  const keys = queryKeys([
    'FID',
    'FBillNo',
    'FDate',
    entry,
    'FPOORDERENTRYID',
    key('FORDERNO'),
    'FMaterialId.FNumber',
    quantity,
    unit + '.FNumber',
    key('FMRMODE'),
    key('FMRTYPE'),
    key('FREPLENISHMODE'),
  ]);
  const rows = await queryRangeRows(
    RETURN_FORM,
    'FDate',
    range,
    approvedFilter(RETURN_FORM, 'FCancelStatus', scope) +
      ' AND ' +
      quantity +
      ' > 0',
    keys.join(','),
    signal,
  );
  return rows.map((row) => {
    const read = (field: string) =>
      asText(
        cellAt(
          row,
          field,
          keys.findIndex((k) => k.toUpperCase() === field.toUpperCase()),
        ),
      ).trim();
    return {
      date: asDate(read('FDate')),
      billNo: read('FORDERNO'),
      entryId: read('FPOORDERENTRYID'),
      materialNumber: read('FMaterialId.FNumber'),
      qty: sourceQuantity(read(quantity), '补料'),
      unit: read(unit + '.FNumber'),
      receiptNo: read('FBillNo'),
      receiptEntry: read(entry),
      mode: [read('FMRMODE'), read('FMRTYPE'), read('FREPLENISHMODE')].join(
        '/',
      ),
    };
  });
}

export async function loadArrivalSources(
  today: Date,
  signal?: AbortSignal,
  scope?: OrganizationScope,
): Promise<ArrivalSources> {
  const guard = queryGuard(signal);
  const [purchaseCatalog, receiveCatalog, instockCatalog] = await Promise.all([
    kingdeeApi
      .queryMetadata(PURCHASE_FORM, signal)
      .then((payload) => parseCatalog(PURCHASE_FORM, payload)),
    kingdeeApi
      .queryMetadata(RECEIVE_FORM, signal)
      .then((payload) => parseCatalog(RECEIVE_FORM, payload)),
    kingdeeApi
      .queryMetadata(INSTOCK_FORM, signal)
      .then((payload) => parseCatalog(INSTOCK_FORM, payload)),
  ]);
  guard();
  const purchase = resolvePurchaseFields(purchaseCatalog);
  const receive = resolveReceiveFields(receiveCatalog);
  const instock = resolveInstockFields(instockCatalog);
  if (!isCompletePurchase(purchase.fields)) {
    throw new Error(`采购订单缺少字段：${purchase.missing.join('、')}`);
  }
  if (!isCompleteArrival(receive.fields)) {
    throw new Error(`收料通知单缺少字段：${receive.missing.join('、')}`);
  }
  if (!isCompleteArrival(instock.fields)) {
    throw new Error(`采购入库单缺少字段：${instock.missing.join('、')}`);
  }
  const purchaseFields = purchase.fields;
  const receiveFields = receive.fields;
  const instockFields = instock.fields;

  const windows = arrivalWindows(today);
  const notices: string[] = [];
  const missingStatus =
    !purchaseFields.cancelStatus ||
    !receiveFields.cancelStatus ||
    !instockFields.cancelStatus;
  const missingIdentity =
    !purchaseFields.supplierNumber ||
    !purchaseFields.orgId ||
    !instockFields.supplierNumber ||
    !instockFields.orgId;
  const missingCurrency = !purchaseFields.currency || !instockFields.currency;
  const missingUnit =
    !purchaseFields.unit || !receiveFields.unit || !instockFields.unit;
  if (missingIdentity)
    notices.push(
      '供应商编码或采购组织字段不完整，不能准确区分所有供应商，暂不评级。',
    );
  if (missingCurrency)
    notices.push('无法确认采购或入库币别，缺少币别的金额不参与合计和排名。');
  if (missingUnit)
    notices.push('部分单据未提供单位，无法核实数量换算，暂不评级。');
  if (missingStatus)
    notices.push('部分来源缺少作废字段，只能按审核状态过滤，需核实有效性。');
  if (!purchaseFields.remainingStockQty || !purchaseFields.remainingReceiveQty)
    notices.push('部分订单剩余量字段不可用，催办会标明推算依据。');
  if (!instockFields.supplier)
    notices.push('入库单未提供供应商，缺少采购关联的金额不能归属。');
  const purchaseKeys = queryKeys([
    purchaseFields.billNo,
    purchaseFields.supplier,
    purchaseFields.materialName,
    purchaseFields.materialNumber,
    purchaseFields.qty,
    purchaseFields.deliveryDate,
    purchaseFields.entryId,
    purchaseFields.closeStatus,
    purchaseFields.mrpClose,
    purchaseFields.mrpFreeze,
    purchaseFields.mrpTerminate,
    purchaseFields.amount ?? '',
    purchaseFields.orderDate ?? '',
    purchaseFields.receivedQty ?? '',
    purchaseFields.unit,
    ...identityKeys(purchaseFields),
    purchaseFields.specification,
    purchaseFields.stockInQty,
    purchaseFields.remainingStockQty,
    purchaseFields.remainingReceiveQty,
    purchaseFields.mrbQty,
  ]);
  const purchaseFilter = approvedFilter(
    PURCHASE_FORM,
    purchaseFields.cancelStatus,
    scope,
  );
  const purchaseRows = await queryRangeRows(
    PURCHASE_FORM,
    purchaseFields.deliveryDate,
    windows.delivery,
    purchaseFilter,
    purchaseKeys.join(','),
    signal,
  );

  const lines = purchaseRows.map((row) =>
    readPurchase(row, purchaseFields, purchaseKeys),
  );
  const receiveKeys = receiptKeys(receiveFields);
  const instockKeys = receiptKeys(instockFields);
  guard();
  const [receiveRows, instockRows, previousRows, returns, priceRows] =
    await Promise.all([
      queryRangeRows(
        RECEIVE_FORM,
        receiveFields.date,
        windows.receipt,
        approvedFilter(RECEIVE_FORM, receiveFields.cancelStatus, scope),
        receiveKeys.join(','),
        signal,
      ),
      queryRangeRows(
        INSTOCK_FORM,
        instockFields.date,
        windows.receipt,
        approvedFilter(INSTOCK_FORM, instockFields.cancelStatus, scope),
        instockKeys.join(','),
        signal,
      ),
      queryRangeRows(
        PURCHASE_FORM,
        purchaseFields.deliveryDate,
        windows.previous,
        purchaseFilter,
        purchaseKeys.join(','),
        signal,
      ),
      lines.some((l) => (l.mrbQty ?? 0) > 0)
        ? loadReturns(windows.receipt, scope, signal).catch(() => {
            guard();
            notices.push(
              '退料补料明细未能完整读取。累计量不符的分录请核对原单，相关供应商暂不评级。',
            );
            return [];
          })
        : Promise.resolve([]),
      purchaseFields.orderDate
        ? queryRangeRows(
            PURCHASE_FORM,
            purchaseFields.orderDate,
            windows.delivery,
            purchaseFilter,
            purchaseKeys.join(','),
            signal,
          )
        : Promise.resolve([]),
    ]);
  guard();
  return {
    incomplete:
      missingStatus || missingIdentity || missingCurrency || missingUnit,
    notices,
    returns,
    lines,
    priceLines: priceRows.map((row) =>
      readPurchase(row, purchaseFields, purchaseKeys, 'price'),
    ),
    referenceLines: previousRows.map((row) =>
      readPurchase(row, purchaseFields, purchaseKeys),
    ),
    receive: receiveRows.map((row) =>
      readReceipt(row, receiveFields, receiveKeys),
    ),
    instock: instockRows.map((row) =>
      readReceipt(row, instockFields, instockKeys),
    ),
  };
}
