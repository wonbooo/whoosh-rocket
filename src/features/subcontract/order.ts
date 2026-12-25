import { kingdeeApi } from '@/apis/kingdee/api';
import { getKingdeeConfig } from '@/apis/kingdee/client';
import { businessDay } from '@/lib/businessDate';
import { groupOnly } from '@/features/orders/types';
import {
  saveGroups,
  flattenCreatedBills,
  operateBills,
  toKingdeeDate,
  type CreatedBill,
  type SaveFn,
  type BillOperators,
  type PlaceOrderResult,
} from '@/apis/kingdee/receipts';
import { groupSubcontractBySupplier } from '@/features/subcontract/parseExcel';
import type { SubcontractRow } from '@/features/subcontract/types';
import { KINGDEE_FORM_IDS } from '@/types/kingdee';

export { flattenCreatedBills };

export function buildSubcontractOrderModel(
  rows: SubcontractRow[],
  orgId?: number | null,
  today = businessDay(),
): Record<string, unknown> {
  const supplier = rows[0]?.supplier ?? '';
  const purchaser = rows[0]?.purchaser ?? '';
  groupOnly(rows);
  const org = orgId ? { Id: orgId } : undefined;
  const model: Record<string, unknown> = {
    FBillTypeID: { FNumber: 'WWDD01_SYS' },
    FDate: today,
    FSupplierId: { FNumber: supplier },
    FTreeEntity: rows.map((row) => {
      const entry: Record<string, unknown> = {
        FMaterialId: { FNumber: row.materialNumber },
        FQty: row.qty,
        FPlanFinishDate: toKingdeeDate(row.planFinishDate),
        FSupplierId: { FNumber: row.supplier },
      };
      if (row.purchaser) {
        entry.F_PRZG_procure = { FNumber: row.purchaser };
      }
      if (row.warehouse) {
        entry.FStockId = { FNumber: row.warehouse };
      }
      if (org) {
        entry.FStockInOrgId = org;
        entry.FRequireOrgId = org;
      }
      return entry;
    }),
  };
  if (purchaser) {
    model.FPurchaseId = { FNumber: purchaser };
  }
  if (org) {
    model.FSubOrgId = org;
  }
  return model;
}

export async function placeSubcontractOrders(
  rows: SubcontractRow[],
  orgId?: number | null,
  save: SaveFn = (model) =>
    kingdeeApi.saveBill({
      formId: KINGDEE_FORM_IDS.SUB_SUBREQORDER,
      model,
    }),
  date = businessDay(),
): Promise<PlaceOrderResult> {
  return saveGroups(
    groupSubcontractBySupplier(rows),
    (group) => buildSubcontractOrderModel(group, orgId, date),
    save,
  );
}

const defaultOperators: BillOperators = {
  submit: (numbers, ids) =>
    kingdeeApi.submitBill({
      formId: KINGDEE_FORM_IDS.SUB_SUBREQORDER,
      numbers,
      ids,
    }),
  audit: (numbers, ids) =>
    kingdeeApi.workflowAudit({
      formId: KINGDEE_FORM_IDS.SUB_SUBREQORDER,
      numbers,
      ids,
      userName: getKingdeeConfig().username,
    }),
  push: (numbers, ids) =>
    kingdeeApi.pushBill({
      formId: KINGDEE_FORM_IDS.SUB_SUBREQORDER,
      numbers,
      ids,
      targetFormId: KINGDEE_FORM_IDS.PURCHASE_ORDER,
      isEnableDefaultRule: true,
    }),
};

export function operateSubcontractBills(
  action: 'submit' | 'audit' | 'push',
  bills: CreatedBill[],
  operators: BillOperators = defaultOperators,
) {
  return operateBills(action, bills, operators);
}
