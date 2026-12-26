import { sourceFor } from '../analysis/sourceRules';
import type { FieldCatalog } from '../analysis/catalog';
import { catalog, type Subject } from './registry';
import type { Column } from './lines';
import { label } from './lines';
export type Field =
  Column | 'approved' | 'cancel' | 'close' | 'stop' | 'freeze' | 'terminate';
export type Mapping = Partial<Record<Field, string>>;
export interface SourceProfile {
  form: string;
  fields: Mapping;
  optional: Field[];
  date: 'date' | 'due' | 'none';
  kind: 'purchase' | 'open' | 'bill' | 'inventory' | 'other';
  positive?: 'amount' | 'balance' | 'qty';
  stages?: readonly string[];
  /** 表单内码和分录主键在部分版本的元数据中不可见。 */
  entryEntity?: string;
}
const purchase = 'PUR_PurchaseOrder';
const partner = {
  vendor: 'FSupplierId.FNumber',
  vendorName: 'FSupplierId.FName',
};
const materials = {
  item: 'FMaterialId.FNumber',
  itemName: 'FMaterialId.FName',
  unit: 'FUnitId.FNumber',
  spec: 'FMaterialId.FSpecification',
};
const checks = { approved: 'FDocumentStatus', cancel: 'FCancelStatus' };
const bill = { ...checks, fid: 'FID', bill: 'FBillNo', date: 'FDate' };
const amount = { amount: 'FAllAmount', currency: 'FSettleCurrId.FNumber' };
const order = {
  ...bill,
  org: 'FPurchaseOrgId',
  ...partner,
  ...materials,
  buyer: 'FPurchaserId.FName',
  entry: 'FPOOrderEntry_FEntryID',
};
const flags = {
  close: 'FCloseStatus',
  stop: 'FMRPCloseStatus',
  freeze: 'FMRPFreezeStatus',
  terminate: 'FMRPTerminateStatus',
};
const po = (
  fields: Mapping,
  optional: Field[] = [],
  open = false,
): SourceProfile => ({
  form: purchase,
  fields: { ...order, ...fields },
  optional: ['buyer', 'spec', 'itemName', 'vendorName', ...optional],
  date: open ? 'due' : 'date',
  kind: open ? 'open' : 'purchase',
});
const document = (
  form: string,
  fields: Mapping,
  optional: Field[] = [],
  date: SourceProfile['date'] = 'date',
): SourceProfile => ({
  form,
  fields: { ...bill, ...fields },
  date,
  kind: sourceFor(form) ? 'bill' : 'other',
  optional: ['itemName', 'vendorName', 'spec', ...optional],
});
function subcontract(feeding: boolean): SourceProfile {
  return {
    ...document(
      'SUB_SUBREQORDER',
      {
        org: 'FSubOrgId',
        entry: 'FTreeEntity_FEntryID',
        ...partner,
        ...materials,
        qty: 'FQty',
        stage: 'FStatus',
        due: 'FPlanFinishDate',
        finished: 'FFinishDate',
        stocked: 'FStockInQty',
        balance: 'FNoStockInQty',
        ...(feeding
          ? { picking: 'FPickMtrlStatus', picked: 'FPickMtlQty' }
          : {}),
      },
      ['finished', 'vendor', ...(feeding ? ['picked' as const] : [])],
      'due',
    ),
    entryEntity: 'FTreeEntity',
    stages: feeding ? ['1', '2', '3'] : ['1', '2', '3', '5'],
  };
}
function installment(receive: boolean): SourceProfile {
  const party = receive ? 'FCustomerId' : 'FSupplierId';
  return {
    ...document(
      receive ? 'AR_receivable' : 'AP_Payable',
      {
        org: 'FSettleOrgId',
        entry: 'FEntityPlan_FEntryID',
        vendor: party + '.FNumber',
        vendorName: party + '.FName',
        due: 'FEndDate',
        billDue: 'FEndDate_H',
        currency: 'FCurrencyId.FNumber',
        scheduled: 'FPayAmountFor',
        settled: 'FWrittenOffAmountFor_P',
        amount: 'FNotVerificateAmount',
      },
      ['scheduled', 'settled', 'billDue'],
      'due',
    ),
    positive: 'amount',
    entryEntity: 'FEntityPlan',
  };
}
const inventory: Mapping = {
  fid: 'FID',
  org: 'FStockOrgId',
  ...materials,
  unit: 'FBaseUnitId.FNumber',
  warehouse: 'FStockId.FNumber',
  owner: 'FOwnerId.FNumber',
  qty: 'FBaseQty',
  stockState: 'FStockStatusId.FName',
};
export const profiles: Partial<Record<Subject, SourceProfile>> = {
  arrivals: po(
    {
      ...flags,
      due: 'FDeliveryDate',
      qty: 'FQty',
      balance: 'FRemainReceiveQty',
    },
    [],
    true,
  ),
  spend: po({ ...amount, qty: 'FQty' }),
  prices: po({
    ...amount,
    qty: 'FQty',
    freeze: flags.freeze,
    terminate: flags.terminate,
  }),
  variance: po({
    due: 'FDeliveryDate',
    qty: 'FQty',
    received: 'FReceiveQty',
    stocked: 'FStockInQty',
    returned: 'FMrbQty',
  }),
  returns: document(
    'PUR_MRB',
    {
      ...partner,
      ...materials,
      ...amount,
      entry: 'FPURMRBENTRY_FEntryID',
      org: 'FPurchaseOrgId',
      qty: 'FRMREALQTY',
      remark: 'FNote',
      source: 'FPOORDERENTRYID',
    },
    ['remark', 'source'],
  ),
  quality: document(
    'QM_InspectBill',
    {
      ...partner,
      ...materials,
      entry: 'FEntity_FEntryID',
      org: 'FSourceOrgId',
      inspected: 'FInspectQty',
      good: 'FQualifiedQty',
      bad: 'FUnqualifiedQty',
      remark: 'FMemo',
    },
    ['remark'],
  ),
  stock: {
    form: 'STK_Inventory',
    fields: {
      ...inventory,
      available: 'FBaseAVBQty',
      reserved: 'FBaseLockQty',
      threshold: 'FSafeQty',
    },
    optional: ['spec', 'itemName', 'threshold'],
    date: 'none',
    kind: 'inventory',
  },
  sales: {
    ...document(
      'SAL_SaleOrder',
      {
        org: 'FSaleOrgId',
        entry: 'FSaleOrderEntry_FEntryID',
        ...flags,
        ...materials,
        vendor: 'FCustId.FNumber',
        vendorName: 'FCustId.FName',
        due: 'FDeliveryDate',
        qty: 'FQty',
        balance: 'FRemainOutQty',
      },
      [],
      'due',
    ),
    positive: 'balance',
    entryEntity: 'FSaleOrderEntry',
  },
  subcontract: subcontract(false),
  payable: installment(false),
  packages: {
    form: 'PRZG_RKSQD',
    kind: 'other',
    date: 'due',
    positive: 'balance',
    entryEntity: 'FEntity',
    fields: {
      approved: 'FDocumentStatus',
      close: 'F_PRZG_GBZT',
      fid: 'FID',
      bill: 'FBillNo',
      org: 'F_PRZG_KCZZ',
      entry: 'FEntity_FEntryID',
      date: 'F_PRZG_SQRQ',
      due: 'F_PRZG_YJRKRQ',
      vendor: 'F_PRZG_GYS.FNumber',
      vendorName: 'F_PRZG_GYS.FName',
      item: 'F_PRZG_WLBM.FNumber',
      itemName: 'F_PRZG_WLBM.FName',
      spec: 'F_PRZG_WLBM.FSpecification',
      buyer: 'F_PRZG_CGY.FName',
      warehouse: 'F_PRZG_SHCK.FNumber',
      unit: 'F_PRZG_DW.FNumber',
      qty: 'F_PRZG_SQSL',
      stocked: 'F_PRZG_YRKSL',
      balance: 'F_PRZG_WRKSL',
      inProcess: 'F_PRZG_RKZSL',
      stage: 'F_PRZG_SFTJJST',
    },
    optional: ['vendorName', 'itemName', 'spec', 'buyer', 'stage', 'inProcess'],
  },
  requests: {
    ...document(
      'PUR_Requisition',
      {
        ...materials,
        org: 'FApplicationOrgId',
        entry: 'FEntity_FEntryID',
        date: 'FApplicationDate',
        due: 'FArrivalDate',
        qty: 'FReqQty',
        ordered: 'FOrderQty',
        inProcess: 'FOrderJoinQty',
        balance: 'FRemainQty',
        buyer: 'FPurchaserId.FName',
        vendor: 'FSuggestSupplierId.FNumber',
        vendorName: 'FSuggestSupplierId.FName',
        close: flags.close,
        stop: flags.stop,
        terminate: flags.terminate,
      },
      ['buyer', 'vendor', 'inProcess'],
      'due',
    ),
    positive: 'balance',
    entryEntity: 'FEntity',
  },
  receipts: {
    ...document(
      'PUR_ReceiveBill',
      {
        ...materials,
        ...partner,
        org: 'FPurOrgId',
        entry: 'FDetailEntity_FEntryID',
        qty: 'FMustQty',
        stocked: 'FInStockQty',
        returned: 'FReturnQty',
        bad: 'FRejectQty',
        source: 'FPOORDERENTRYID',
        close: flags.close,
        stop: flags.stop,
      },
      ['source', 'returned', 'bad'],
    ),
    entryEntity: 'FDetailEntity',
  },
  expiry: {
    form: 'STK_Inventory',
    kind: 'inventory',
    date: 'due',
    positive: 'qty',
    fields: {
      ...inventory,
      lot: 'FLot.FNumber',
      date: 'FProduceDate',
      due: 'FExpiryDate',
    },
    optional: ['spec', 'itemName', 'lot', 'date'],
  },
  receivable: installment(true),
  feeding: subcontract(true),
};
export const extraFields = {
  approved: '审核状态',
  cancel: '作废状态',
  close: '关闭状态',
  stop: '业务关闭',
  freeze: '冻结状态',
  terminate: '终止状态',
};
export function caption(id: Subject, k: Field) {
  return k in extraFields
    ? extraFields[k as keyof typeof extraFields]
    : label(id, k as Column);
}
const aliases: Partial<Record<Field, string[]>> = {
  due: [
    '交货日期',
    '计划完工日期',
    '计划完工时间',
    '应付日期',
    '到期日',
    '到期日期',
  ],
  buyer: ['采购员', '采购员名称'],
  warehouse: ['仓库', '库存仓库'],
  remark: ['备注', '退料原因'],
  stocked: ['已完工数量', '累计完工数量'],
  threshold: ['安全库存', '安全库存量'],
  spec: ['规格型号'],
  owner: ['货主'],
};
const specific: Partial<Record<Subject, Partial<Record<Field, string[]>>>> = {
  stock: {
    qty: ['库存量(基本单位)', '库存量（基本单位）'],
    unit: ['基本单位'],
    available: ['可用量(基本单位)', '可用量（基本单位）'],
    reserved: ['预留量(基本单位)', '预留量（基本单位）'],
  },
  sales: {
    balance: ['剩余发货数量', '剩余出库数量', '剩余出库量', '未发货数量'],
    unit: ['销售单位'],
  },
  subcontract: {
    balance: ['未入库数量'],
    stocked: ['入库数量'],
    org: ['委外组织', '生产组织'],
    unit: ['委外单位'],
  },
  feeding: { balance: ['未入库数量'], stocked: ['入库数量'] },
  receipts: { qty: ['实收数量', '实收数'] },
  packages: { stocked: ['已入库数量'] },
  payable: {
    amount: ['未核销金额', '未核销余额', '未付款金额（原币）'],
    due: ['到期日', '到期日期', '应付日期', '计划付款日期'],
  },
  returns: { qty: ['实退数量', '退料数量', '实退量'] },
};
export function safeKey(k: string) {
  return (
    /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/.test(k) &&
    k.length <= 160
  );
}
export function resolveFields(
  id: Subject,
  meta: FieldCatalog,
  edits: Mapping = {},
  profile = profiles[id]!,
) {
  const fields: Mapping = {},
    missing: Field[] = [],
    optional: Field[] = [],
    probes: Field[] = [];
  const find = (name: string) =>
    meta.fields.find((f) => f.key.toLowerCase() === name.toLowerCase());
  for (const [k, base] of Object.entries(profile.fields) as [Field, string][]) {
    const [root, suffix] = base.split('.');
    const candidate = find(root);
    const match = specific[id]?.[k] ?? aliases[k];
    const byName = meta.fields.filter((f) => match?.includes(f.name));
    const alias = byName.length === 1 ? byName[0] : undefined;
    let chosen: string | undefined;
    if (edits[k] != null) chosen = edits[k]?.trim();
    else if (id === 'receipts' && k === 'qty') {
      // 有的账套 FMustQty 是计划量，必须按实收语义匹配。
      if (alias) chosen = alias.key;
    } else if (candidate) chosen = candidate.key + (suffix ? '.' + suffix : '');
    else if (
      k === 'entry' &&
      profile.entryEntity &&
      meta.fields.some(
        (f) => f.entity?.toLowerCase() === profile.entryEntity!.toLowerCase(),
      )
    ) {
      chosen = profile.entryEntity + '_FEntryID';
      probes.push(k);
    } else if (alias)
      chosen =
        alias.key + (suffix && alias.kind === 'lookup' ? '.' + suffix : '');
    else if (k === 'entry' && profile.kind === 'other') {
      const anchor = find(
        (profile.fields.amount ?? profile.fields.qty ?? '').split('.')[0],
      );
      if (anchor?.entity && anchor.entity.toLowerCase() !== 'fbillhead')
        chosen = anchor.entity + '_FEntryID';
    } else if (
      !profile.optional.includes(k) &&
      (!['other', 'inventory'].includes(profile.kind) ||
        ['fid', 'bill', 'approved', 'cancel', 'date', 'close'].includes(k))
    ) {
      chosen = base;
      probes.push(k);
    }
    if (chosen && !safeKey(chosen))
      throw new Error(caption(id, k) + ' 字段标识不合法');
    if (chosen) fields[k] = chosen;
    else if (profile.optional.includes(k)) optional.push(k);
    else missing.push(k);
  }
  // 订单明细与实付预付子表条数不同，混用会漏计或重复计数。
  if (
    profile.form.toUpperCase() === 'PUR_PURCHASEORDER' &&
    Object.values(fields).some(
      (k) =>
        /^FAmount$/i.test(k) ||
        /^FOrderActualPaySubEntity$/i.test(find(k.split('.')[0])?.entity ?? ''),
    )
  )
    throw new Error(
      '采购明细不能混用实付预付子表，请选择分录价税合计 FAllAmount',
    );
  // 付款计划必须使用同一分期的数据，不能把单头余额重复分配到各到期日。
  if (
    (id === 'payable' || id === 'receivable') &&
    fields.amount &&
    fields.due
  ) {
    const a = find(fields.amount),
      b = find(fields.due);
    const entity = a?.entity || b?.entity;
    if (
      /^FEndDate_H$/i.test(fields.due) ||
      fields.due.toLowerCase() === fields.billDue?.toLowerCase()
    )
      throw new Error('表头日期不能作为分期到期日');
    if (
      entity &&
      (/^FBillHead$/i.test(entity) ||
        [a, b, find(fields.scheduled ?? ''), find(fields.settled ?? '')].some(
          (f) => f?.entity && f.entity.toLowerCase() !== entity.toLowerCase(),
        ) ||
        (fields.entry?.toLowerCase().endsWith('_fentryid') &&
          fields.entry.toLowerCase() !== (entity + '_FEntryID').toLowerCase()))
    )
      throw new Error(
        '到期日和未核销余额必须取自同一' +
          (id === 'payable' ? '应付' : '应收') +
          '分期分录',
      );
  }
  return { fields, missing, optional, probes };
}
export function checkFields(
  id: Subject,
  resolved: ReturnType<typeof resolveFields>,
) {
  if (resolved.missing.length)
    throw new Error(
      catalog[id].source +
        ' 需映射字段：' +
        resolved.missing.map((k) => caption(id, k)).join('、'),
    );
}
