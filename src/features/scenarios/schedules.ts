import {
  bill,
  code,
  currency,
  day,
  num,
  ref,
  shop,
  supplier,
  text,
  material,
} from './source';

// Each schedule has its own identity. Never query sibling line tables together.
const settle = code('FSettleCurrId', '结算币别');
const billDate = day('FDate', '原单日期');
const org = 'FSettleOrgId';
const billing = {
  currency,
  billDate,
  shop,
  planned: num('FPayAmountFor', '计划金额'),
  applied: num('FWrittenOffAmountFor_P', '计划已核销'),
  unsettled: num('FNotVerificateAmount', '计划未核销'),
  settlement: text('FWrittenOffStatus_P', '计划核销状态'),
  term: ref('FPayConditon', '收付条件'),
};
const sourceLinks = {
  currency,
  billDate,
  source: text('FSrcBillNo', '源单编号'),
  due: day('FExpiry', '源单到期日'),
  total: num('FAftTaxTotalAmount', '源单金额'),
};
const deliveries = {
  billDate,
  item: material,
  unit: code('FPlanUnitId', '计划单位'),
  plan: num('FPlanQty', '计划数量'),
  balance: num('FDeliRemainQty', '剩余数量'),
  closed: text('FCloseStatus', '关闭状态'),
};
const maturity = { date: 'FEndDate', dateLabel: '计划到期日' };
export const schedules = {
  purchaseDelivery: bill(
    'PUR_PurchaseOrder',
    '采购订单 · 交货计划',
    'FPurchaseOrgId',
    'FEntryDeliveryPlan',
    {
      ...deliveries,
      supplier,
      actual: num('FDeliCommitQty', '已交货数量'),
      expected: day('FPreArrivalDate', '预计到货'),
      confirmed: day('FConfirmDeliDate', '确认交货日'),
      confirmedQty: num('FConfirmDeliQty', '确认交货数量'),
    },
    { date: 'FDeliveryDate_Plan', dateLabel: '计划交货日', detail: true },
  ),
  saleDelivery: bill(
    'SAL_SaleOrder',
    '销售订单 · 交货计划',
    'FSaleOrgId',
    'FOrderEntryPlan',
    {
      ...deliveries,
      shop,
      customer: ref('FCustId', '客户'),
      actual: num('FDeliCommitQty', '已出库数量'),
      expected: day('FPlanDeliveryDate', '计划发货日'),
      notified: num('FNoticeQty', '已通知数量'),
      pending: num('FNoticeRemainQty', '未通知数量'),
    },
    { date: 'FPlanDate', dateLabel: '计划要货日', detail: true },
  ),
  purchaseTerms: bill(
    'PUR_PurchaseOrder',
    '采购订单 · 付款计划',
    'FPurchaseOrgId',
    'FIinstallment',
    {
      supplier,
      billDate,
      currency: settle,
      amount: num('FYFAmount', '应付金额'),
      prepay: num('FInsPayAdvanceAmount', '计划预付款'),
      paid: num('FActualAmount', '实际预付'),
      applied: num('FApplyAmount', '付款申请关联金额'),
      joined: num('FPayJoinAmount', '付款关联金额'),
    },
    { date: 'FYFDate', dateLabel: '计划应付日' },
  ),
  salesTerms: bill(
    'SAL_SaleOrder',
    '销售订单 · 收款计划',
    'FSaleOrgId',
    'FSaleOrderPlan',
    {
      customer: ref('FCustId', '客户'),
      shop,
      billDate,
      currency: settle,
      amount: num('FRecAdvanceAmount', '应收金额'),
      paid: num('FRecAmount', '实收金额'),
      kind: text('FReceiveType', '收款类型'),
      joined: num('FAssAmountFor', '关联金额'),
    },
    { date: 'FMustDate', dateLabel: '计划到期日' },
  ),
  arTerms: bill(
    'AR_receivable',
    '应收单 · 收款计划',
    org,
    'FEntityPlan',
    { ...billing, customer: ref('FCustomerId', '客户') },
    maturity,
  ),
  apTerms: bill(
    'AP_Payable',
    '应付单 · 付款计划',
    org,
    'FEntityPlan',
    { ...billing, supplier },
    maturity,
  ),
  receiptLink: bill(
    'AR_RECEIVEBILL',
    '收款单 · 源单',
    org,
    'FReceiveBillSrcEntry',
    {
      ...sourceLinks,
      sourceType: text('FSrcBillTypeId', '源单类型'),
      amount: num('FRealRecAmount', '本次收款金额'),
    },
    { dateLabel: '收款日期' },
  ),
  paymentLink: bill(
    'AP_PAYBILL',
    '付款单 · 源单',
    org,
    'FPayBillSrcEntry',
    {
      ...sourceLinks,
      sourceType: text('FSourceType', '源单类型'),
      amount: num('FRealPayAmount_S', '本次付款金额'),
      discount: num('@现金折扣', '现金折扣', 'FPayBillSrcEntry'),
    },
    { dateLabel: '付款日期' },
  ),
};
