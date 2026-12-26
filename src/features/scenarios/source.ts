export interface Field {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'date' | 'flag' | 'ref' | 'code' | 'presence';
  entity?: string;
  extension?: boolean;
  auxiliary?: boolean;
  // Some tenants reuse a standard field for a different business meaning.
  expected?: string[];
}
export type Fields = Record<string, Field>;
export interface Source {
  form: string;
  label: string;
  org: string;
  entry?: string;
  date?: string;
  dateLabel?: string;
  mode:
    'bill' | 'register' | 'master' | 'inventory' | 'lock' | 'voucher' | 'draft';
  fields: Fields;
  primary?: string;
  detail?: boolean;
}
function field(kind: Field['kind']) {
  return (key: string, label: string, entity?: string): Field => ({
    key,
    label,
    kind,
    entity,
  });
}
export const text = field('text'),
  num = field('number'),
  day = field('date'),
  flag = field('flag'),
  ref = field('ref'),
  code = field('code'),
  present = field('presence');
export const auxiliary = (
  key: string,
  label: string,
  entity?: string,
): Field => ({ ...ref(key, label, entity), auxiliary: true });
export const bill = (
  form: string,
  label: string,
  org: string,
  entry: string | undefined,
  fields: Fields,
  extra: Partial<Source> = {},
): Source => ({
  form,
  label,
  org,
  entry,
  fields,
  mode: 'bill',
  date: 'FDate',
  dateLabel: '单据日期',
  ...extra,
});
export const master = (
  form: string,
  label: string,
  fields: Fields,
  entry?: string,
  primary = 'FNumber',
): Source => ({
  form,
  label,
  org: 'FUseOrgId',
  entry,
  mode: 'master',
  primary,
  fields: { disabled: text('FForbidStatus', '禁用状态'), ...fields },
});
export const material = ref('FMaterialId', '物料'),
  unit = code('FUnitId', '单位'),
  stock = ref('FStockId', '仓库'),
  supplier = ref('FSupplierId', '供应商');
export const goods = { item: material, unit };
export const transaction = {
  ...goods,
  warehouse: stock,
  lot: code('FLot', '批号'),
};
export const currency = code('FCurrencyId', '币别');
export const amount = {
  currency: code('FSettleCurrId', '结算币别'),
  amount: num('FAllAmount', '分录价税合计'),
  price: num('FTaxPrice', '含税单价'),
};
// A leading @ denotes an exact metadata caption, never a query expression.
export const shop = ref('@聚水潭店铺', '店铺', 'FBillHead'),
  channel = ref('@店铺', '店铺', 'FBillHead');
export const first = flag('@是否新品首次', '新品首次', 'FBillHead');
export const businessType = ref('FBillTypeID', '单据类型');
export const syncJst = {
  sent: flag('@是否提交聚水潭', '聚水潭提交标记', 'FBillHead'),
  ticket: present('@聚水潭外部单号', '聚水潭外部单号', 'FBillHead'),
};
export const syncWms = {
  wms: flag('@是否提交WMS', 'WMS 提交标记', 'FBillHead'),
  wmsTicket: present('@WMS单号', 'WMS 单号', 'FBillHead'),
};
export const disabled = text('FDisableStatus', '行禁用');
