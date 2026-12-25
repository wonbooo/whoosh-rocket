import type { CatalogField, FieldCatalog, FieldKind } from './catalog';
import { FORM_OPTIONS } from './forms';

// 仅供离线试用的字段说明。无单据数据，不读写账号的元数据缓存。
const field = (key: string, name: string, kind: FieldKind): CatalogField => ({
  key,
  name,
  kind,
  entity: '',
  lookupFormId: null,
  options: [],
});
const bill = [
  field('FBillNo', '单据编号', 'text'),
  field('FDate', '单据日期', 'date'),
];
const material = field('FMaterialId', '物料', 'lookup');
const supplier = field('FSupplierId', '供应商', 'lookup');
const warehouse = field('FStockId', '仓库', 'lookup');
const amount = field('FAllAmount', '含税金额', 'number');
const examples = new Map<string, CatalogField[]>([
  [
    'SAL_SaleOrder',
    [
      ...bill,
      field('FCustId', '客户', 'lookup'),
      material,
      field('FQty', '销售数量', 'number'),
      amount,
    ],
  ],
  [
    'PUR_PurchaseOrder',
    [...bill, supplier, material, field('FQty', '采购数量', 'number'), amount],
  ],
  [
    'STK_InStock',
    [
      ...bill,
      supplier,
      warehouse,
      material,
      field('FRealQty', '实收数量', 'number'),
      amount,
    ],
  ],
  [
    'STK_Inventory',
    [
      warehouse,
      material,
      field('FStockOrgId', '库存组织', 'lookup'),
      field('FBaseQty', '库存数量', 'number'),
    ],
  ],
  [
    'PRD_MO',
    [
      ...bill,
      field('FWorkShopID', '生产车间', 'lookup'),
      material,
      field('FQty', '生产数量', 'number'),
    ],
  ],
]);
export const frequentForms = FORM_OPTIONS.filter((o) => examples.has(o.id));
export function exampleCatalog(formId: string): FieldCatalog | null {
  const fields = examples.get(formId);
  if (!fields) return null;
  return {
    formId,
    formName: frequentForms.find((o) => o.id === formId)?.name ?? formId,
    fields,
  };
}
