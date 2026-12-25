import { businessDay } from '@/lib/businessDate';
import { groupOnly } from '@/features/orders/types';
import {
  saveGroups,
  operateBills,
  readSaveOutcome,
  toKingdeeDate,
  type BillOperators,
  type SaveFn,
  type PlaceOrderResult,
} from '@/apis/kingdee/receipts';
export {
  flattenCreatedBills,
  readSaveOutcome,
  toKingdeeDate,
  type PlaceOrderResult,
  type BillOperators,
  type PlaceOrderGroupResult,
} from '@/apis/kingdee/receipts';
import { kingdeeApi } from '@/apis/kingdee/api';
import { getKingdeeConfig } from '@/apis/kingdee/client';
import { responseStatuses } from '@/apis/kingdee/utils';
import { groupAftersaleBySupplier } from '@/features/aftersale/parseExcel';
import type { AftersaleRow, CreatedBill } from '@/features/aftersale/types';
import { KINGDEE_FORM_IDS } from '@/types/kingdee';

/** 售后 Excel 无单价，下推采购订单时用最小非零含税单价，避免「非赠品单价不能为 0」。 */
export const AFTERSALE_DEFAULT_PRICE = 0.01;

export function buildPurchaseRequisitionModel(
  rows: AftersaleRow[],
  orgId?: number | null,
  today = businessDay(),
): Record<string, unknown> {
  groupOnly(rows);
  const org = orgId ? { Id: orgId } : undefined;
  const model: Record<string, unknown> = {
    FBillTypeID: { FNumber: 'CGSQD01_SYS' },
    FRequestType: 'Material',
    FApplicationDate: today,
    FCurrencyId: { FNumber: 'PRE001' },
    FExchangeTypeId: { FNumber: 'HLTX01_SYS' },
    FEntity: rows.map((row) => {
      const entry: Record<string, unknown> = {
        FMaterialId: { FNumber: row.materialNumber },
        FReqQty: row.qty,
        FArrivalDate: toKingdeeDate(row.arrivalDate),
        FSuggestSupplierId: { FNumber: row.supplier },
      };
      if (row.warehouse) {
        entry.FStockId = { FNumber: row.warehouse };
      }
      if (row.purchaser) {
        entry.FPurchaserId = { FNumber: row.purchaser };
      }
      if (org) {
        entry.FPurchaseOrgId = org;
        entry.FRequireOrgId = org;
        entry.FReceiveOrgId = org;
      }
      entry.FEvaluatePrice = AFTERSALE_DEFAULT_PRICE;
      entry.FTAXPRICE = AFTERSALE_DEFAULT_PRICE;
      return entry;
    }),
  };
  if (org) {
    model.FApplicationOrgId = org;
  }
  return model;
}

export async function placeAftersaleOrders(
  rows: AftersaleRow[],
  orgId?: number | null,
  save: SaveFn = (model) =>
    kingdeeApi.saveBill({
      formId: KINGDEE_FORM_IDS.PUR_REQUISITION,
      model,
    }),
  date = businessDay(),
): Promise<PlaceOrderResult> {
  return saveGroups(
    groupAftersaleBySupplier(rows),
    (group) => buildPurchaseRequisitionModel(group, orgId, date),
    save,
  );
}
function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function kingdeeResultModel(data: unknown): Record<string, unknown> | null {
  const root = asRecord(data);
  const result = asRecord(root?.Result) ?? root;
  return asRecord(result?.Result) ?? result;
}

export function readConvertSuccessIds(data: unknown): string[] {
  const ids: string[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const record = asRecord(value);
    if (!record) {
      return;
    }
    const convert = asRecord(record.ConvertResponseStatus);
    const entities = convert?.SuccessEntitys;
    if (Array.isArray(entities)) {
      for (const item of entities) {
        const entity = asRecord(item);
        const id = String(entity?.Id ?? '').trim();
        if (id) {
          ids.push(id);
        }
      }
    }
    visit(record.Result);
  };
  visit(data);
  return ids;
}

export function isNonGiftZeroPriceError(data: unknown): boolean {
  for (const status of responseStatuses(data)) {
    for (const error of status.Errors ?? []) {
      if ((error.Message ?? '').includes('非赠品单价不能为0')) {
        return true;
      }
    }
  }
  return false;
}

function purchaseOrderEntryId(
  entry: Record<string, unknown>,
): string | number | undefined {
  const value = entry.Id ?? entry.FENTRYID ?? entry.FEntryID;
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  return undefined;
}

export interface AftersalePushApi {
  pushBill: (params: {
    formId: string;
    numbers?: string;
    ids?: string;
    targetFormId?: string;
    isEnableDefaultRule?: boolean;
    isDraftWhenSaveFail?: boolean;
  }) => Promise<unknown>;
  viewBill: (params: {
    formId: string;
    number?: string;
    billId?: string;
  }) => Promise<unknown>;
  saveBill: (params: {
    formId: string;
    model: Record<string, unknown> | { Model: Record<string, unknown> };
  }) => Promise<unknown>;
}

export async function pushAftersaleRequisitions(
  numbers: string,
  ids: string,
  api: AftersalePushApi = kingdeeApi,
): Promise<unknown> {
  const pushed = await api.pushBill({
    formId: KINGDEE_FORM_IDS.PUR_REQUISITION,
    numbers,
    ids,
    targetFormId: KINGDEE_FORM_IDS.PURCHASE_ORDER,
    isEnableDefaultRule: true,
    isDraftWhenSaveFail: true,
  });
  const failed = [...responseStatuses(pushed)];
  if (
    readSaveOutcome(pushed).success ||
    !isNonGiftZeroPriceError(pushed) ||
    failed.some(
      (s) =>
        s.IsSuccess !== false ||
        s.SuccessEntitys?.length ||
        !s.Errors?.length ||
        s.Errors.some((e) => !e.Message?.includes('非赠品单价不能为0')),
    )
  ) {
    return pushed;
  }
  const poIds = readConvertSuccessIds(pushed);
  if (
    poIds.length !== 1 ||
    !/^\d+$/.test(poIds[0]) ||
    [...responseStatuses(pushed, 'ConvertResponseStatus')].some(
      (s) => s.IsSuccess !== true || s.Errors?.length,
    )
  ) {
    return pushed;
  }

  let last: unknown = pushed;
  for (const poId of poIds) {
    const viewed = await api.viewBill({
      formId: KINGDEE_FORM_IDS.PURCHASE_ORDER,
      billId: poId,
    });
    const model = kingdeeResultModel(viewed);
    const entries = Array.isArray(model?.FPOOrderEntry)
      ? (model.FPOOrderEntry as Record<string, unknown>[])
      : [];
    // 只允许修正这张转换草稿中明确为零价的分录，不能把全部现有价格改成默认价。
    if (
      !readSaveOutcome(viewed).success ||
      String(model?.Id ?? model?.FID) !== poId ||
      !entries.length ||
      entries.some((e) => !purchaseOrderEntryId(e)) ||
      new Set(entries.map((e) => String(purchaseOrderEntryId(e)))).size !==
        entries.length
    )
      return pushed;
    const zero = (v: unknown) =>
      v === 0 || (typeof v === 'string' && /^0+(\.0+)?$/.test(v.trim()));
    const missing = entries.filter((e) => zero(e.FPrice) && zero(e.FTaxPrice));
    if (!missing.length) return pushed;
    last = await api.saveBill({
      formId: KINGDEE_FORM_IDS.PURCHASE_ORDER,
      model: {
        IsDeleteEntry: 'false',
        Model: {
          FID: poId,
          FPOOrderEntry: missing.map((entry) => ({
            FENTRYID: purchaseOrderEntryId(entry),
            FPrice: AFTERSALE_DEFAULT_PRICE,
            FTaxPrice: AFTERSALE_DEFAULT_PRICE,
          })),
        },
      },
    });
    const saved = readSaveOutcome(last);
    if (!saved.success) {
      return last;
    }
  }
  return last;
}

export type AftersaleBillAction = 'submit' | 'audit' | 'push';

const defaultOperators: BillOperators = {
  submit: (numbers, ids) =>
    kingdeeApi.submitBill({
      formId: KINGDEE_FORM_IDS.PUR_REQUISITION,
      numbers,
      ids,
    }),
  audit: (numbers, ids) =>
    kingdeeApi.workflowAudit({
      formId: KINGDEE_FORM_IDS.PUR_REQUISITION,
      numbers,
      ids,
      userName: getKingdeeConfig().username,
    }),
  push: (numbers, ids) => pushAftersaleRequisitions(numbers, ids),
};

export async function operateAftersaleBills(
  action: AftersaleBillAction,
  bills: CreatedBill[],
  operators: BillOperators = defaultOperators,
): Promise<{ success: boolean; message: string }> {
  return operateBills(action, bills, operators);
}
