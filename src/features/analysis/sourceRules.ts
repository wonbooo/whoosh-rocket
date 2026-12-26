import { numericDistribution } from './moreCharts';
import type { FieldCatalog } from './catalog';
import type { Dataset, Filter } from './types';

export type OrganizationRole = 'purchase' | 'stock';
export interface OrganizationScope {
  role: OrganizationRole;
  id: number;
}
interface Source {
  purchase: string;
  stock: string;
  entry: string;
  unit: string;
}
const sources: Record<string, Source> = {
  PUR_PURCHASEORDER: {
    purchase: 'FPurchaseOrgId',
    stock: 'FReceiveOrgId',
    entry: 'FPOOrderEntry_FEntryID',
    unit: 'FUnitId.FNumber',
  },
  PUR_RECEIVEBILL: {
    purchase: 'FPurOrgId',
    stock: 'FStockOrgId',
    entry: 'FDetailEntity_FEntryID',
    unit: 'FUnitId.FNumber',
  },
  STK_INSTOCK: {
    purchase: 'FPurchaseOrgId',
    stock: 'FStockOrgId',
    entry: 'FInStockEntry_FEntryID',
    unit: 'FUnitID.FNumber',
  },
  PUR_MRB: {
    purchase: 'FPurchaseOrgId',
    stock: 'FStockOrgId',
    entry: 'FPURMRBENTRY_FEntryID',
    unit: 'FUnitID.FNumber',
  },
  QM_INSPECTBILL: {
    purchase: 'FSourceOrgId',
    stock: 'FInspectOrgId',
    entry: 'FEntity_FEntryID',
    unit: 'FUnitID.FNumber',
  },
};
export function sourceFor(formId: string): Source | undefined {
  return sources[formId.trim().toUpperCase()];
}
export function orgFilter(formId: string, scope?: OrganizationScope): Filter[] {
  if (!scope) return [];
  const source = sourceFor(formId);
  if (!source || !Number.isSafeInteger(scope.id) || scope.id <= 0)
    throw new Error('无法确认该来源的组织，请改用全部可见组织。');
  return [
    { field: source[scope.role], operator: 'eq', value: String(scope.id) },
  ];
}

export const approved: Filter[] = [
  { field: 'FDocumentStatus', operator: 'eq', value: 'C' },
  { field: 'FCancelStatus', operator: 'eq', value: 'A' },
];
export const OPEN_FIELDS = [
  'FCloseStatus',
  'FMRPCloseStatus',
  'FMRPFreezeStatus',
  'FMRPTerminateStatus',
] as const;
export const openOrder: Filter[] = [
  ...approved,
  ...OPEN_FIELDS.map((field): Filter => ({
    field,
    operator: 'eq',
    value: 'A',
  })),
];
export function balanceField(receive: boolean) {
  return receive ? 'FRemainReceiveQty' : 'FRemainStockINQty';
}

const entryField =
  /^(?:FMaterialI[dD]|FQty|FDeliveryDate|FMRP(?:Close|Freeze|Terminate)Status|FReceiveQty|FStockInQty|FMrbQty|FRemain(?:Receive|StockIn)Qty|FAllAmount|FAmount|FEntryAmount|FEntryTaxAmount|FPrice|FPriceQty|FTaxPrice|FRealQty|FMustQty|FActlandQty|FActReceiveQty|FUnitId|FInspectQty|FQualifiedQty|FUnqualifiedQty|FRMREALQTY|FReceiveOrgId|FPOOrderEntry_FEntryID|FPOORDERENTRYID|FEntryID|F.*_FEntryID)$/i;
function fieldRoot(s: string) {
  return s.trim().split('.')[0];
}
export function lineField(s: string) {
  return entryField.test(fieldRoot(s));
}
export function isQuantity(s: string) {
  return /^F(?:Qty|StockInQty|ReceiveQty|RemainStockINQty|RemainReceiveQty|MrbQty|RealQty|MustQty|ActlandQty|ActReceiveQty|InspectQty|QualifiedQty|UnqualifiedQty|RMREALQTY)$/i.test(
    s.trim(),
  );
}
export function isBillAmount(s: string) {
  return /^FBill(?:All)?Amount$/i.test(s.trim());
}
export function isMoney(s: string) {
  return /^F(?:(?:Bill)?(?:All)?|Entry(?:Tax)?)Amount$/i.test(s.trim());
}
export function groupingKeys(dataset: Dataset): string[] {
  return [
    dataset.dimension.field,
    dataset.series?.field ?? '',
    ...dataset.columns.map((c) => c.field),
    ...[...dataset.filters, ...dataset.seriesCases].flatMap((f) => [
      f.field,
      ...(f.valueMode === 'field' ? [f.value] : []),
    ]),
  ].filter(Boolean);
}
/** 需要核对计量单位和单头重复的数值字段。直方图的样本在分布轴上。 */
export function numericFields(d: Dataset): string[] {
  if (d.columns.length)
    return d.columns.filter((c) => c.sum).map((c) => c.field);
  if (numericDistribution(d.chartType)) return [d.dimension.field];
  return d.aggregation === 'sum' ? [d.measure.field] : [];
}

/** 单头价税合计不能在被物料、行状态、行过滤条件等展开的行集上重复求和。 */
export function aggregationProblem(
  d: Dataset,
  catalog?: FieldCatalog | null,
): string | undefined {
  const fields = groupingKeys(d);
  const numeric = numericFields(d);
  if (d.formId.toUpperCase() === 'PUR_PURCHASEORDER') {
    const used = [...fields, ...numeric].map(fieldRoot);
    const prepayment = used.some(
      (k) =>
        /^FAmount$/i.test(k) ||
        catalog?.fields.some(
          (f) =>
            f.key.toLowerCase() === k.toLowerCase() &&
            /^FOrderActualPaySubEntity$/i.test(f.entity),
        ),
    );
    if (
      prepayment &&
      used.some(
        (k) =>
          !/^FAmount$/i.test(k) &&
          (lineField(k) ||
            isBillAmount(k) ||
            catalog?.fields.some(
              (f) =>
                f.key.toLowerCase() === k.toLowerCase() &&
                /^FPOOrderEntry$/i.test(f.entity),
            )),
      )
    ) {
      return '采购订单的实付预付金额 FAmount 来自独立子表，混用订单明细可能重复计数。采购含税额请选择 FAllAmount，不含税金额请选择 FEntryAmount。';
    }
    if (numeric.some((k) => /^FAmount$/i.test(k)))
      return 'FAmount 是采购实付预付金额，不能按采购明细分录汇总。含税金额请选择 FAllAmount，不含税金额请选择 FEntryAmount。';
  }
  if (!numeric.some(isBillAmount)) return;
  const unstable = fields.find((key) => {
    if (lineField(key)) return true;
    const entity = catalog?.fields.find(
      (f) => f.key.toLowerCase() === fieldRoot(key).toLowerCase(),
    )?.entity;
    return !!entity && /Entry|Detail/i.test(entity);
  });
  if (unstable)
    return (
      '单头金额会随明细字段 ' +
      unstable +
      ' 重复，请改用分录价税合计 FAllAmount，或移除明细维度和筛选。'
    );
}
export function supplierDimension(d: Dataset) {
  return (
    !!sourceFor(d.formId) &&
    /^FSupplierId$/i.test(d.dimension.field) &&
    d.dimension.display === 'name' &&
    !d.columns.length
  );
}
export function measureUnit(d: Dataset, field: string): string | undefined {
  const source = sourceFor(d.formId);
  if (!source) return;
  if (isQuantity(field)) return source.unit;
  if (isMoney(field)) return 'FSettleCurrId.FNumber';
}
/** 金蝶跨页游标必须使用来源分录，而不是可能反复出现的采购订单关联键。 */
export function rowIdentity(formId: string, fields: string[]) {
  const source = sourceFor(formId);
  if (!source) return;
  if (
    fields.some(lineField) ||
    (formId.toUpperCase() === 'QM_INSPECTBILL' &&
      fields.some((k) => /^FSupplierId/i.test(k)))
  )
    return source.entry;
}
