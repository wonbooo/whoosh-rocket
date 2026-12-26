import { distance } from '../insights/dates';
import { lines, money, priced, qty, section } from './definition';
import {
  compare,
  duration,
  inspect,
  missing,
  numeric,
  positive,
  qtyBridge,
  result,
  review,
} from './reviews';

const supply = section('buying'),
  pricing = section('pricing'),
  vendor = section('partners'),
  goods = section('goods'),
  sales = section('sales'),
  dispatch = section('dispatch'),
  channels = section('channels'),
  inspection = section('inspection');
const ar = section('receivables'),
  ap = section('payables'),
  cash = section('cash');
const funds = ['receipt', 'payment', 'receiptRefund', 'payRefund'] as const;
const invoice = compare(
  'amount',
  'invoiced',
  '单据高于发票',
  '发票高于单据',
  '明细价税合计减发票价税合计',
);
const reconcile = qtyBridge(
  'planned',
  'applied',
  'unsettled',
  '金额',
  '计划减已核销再减未核销金额',
);
const due = review(
  'date unsettled',
  (r, day, horizon) => {
    const v = numeric(r, 'unsettled');
    if (v === null || !r.date) return missing();
    const d = distance(String(r.date), day);
    if (v < 0) return result('负向计划另核', true, d);
    if (!v) return result('已核销完', false, d);
    return result(
      d < 0
        ? '已过期未核销'
        : d === 0
          ? '今日到期'
          : d <= horizon
            ? '近期到期'
            : '后续到期',
      d <= horizon,
      d,
    );
  },
  '距计划到期（天）',
  'date',
);
const planDate = review(
  'date balance closed',
  (r, today, horizon) => {
    const left = numeric(r, 'balance');
    if (left === null || !r.date) return missing();
    if (left <= 0) return result(left < 0 ? '剩余为负' : '已交齐', left < 0);
    if (['B', '关闭', '已关闭'].includes(String(r.closed)))
      return result('关闭仍有剩余', true);
    const d = distance(String(r.date), today);
    return result(
      d < 0
        ? '到期未交齐'
        : d === 0
          ? '今日计划'
          : d <= horizon
            ? '近期计划'
            : '后续计划',
      d <= horizon,
      d,
    );
  },
  '距计划日期（天）',
  'date',
);
const linkDay = review(
  'date due source',
  (r) => {
    if (!r.source) return result('未登记源单', true);
    if (!r.date || !r.due) return missing();
    const d = distance(String(r.date), String(r.due));
    return result(
      d > 0 ? '晚于源单到期日' : d === 0 ? '到期日当天' : '早于源单到期日',
      d > 0,
      d,
    );
  },
  '业务日减源单到期日（天）',
);
export const extendedCases = [
  supply(
    'order-lag',
    '请购转单周期',
    '从采购订单行登记的申请日到采购日期，检查日期倒置及较长等待。',
    'purchase',
    'supplier',
    'item qty unit',
    lines,
    duration('requested', 'date', '转单用时（天）'),
  ),
  supply(
    'po-returns',
    '采购累计退料',
    '按订单回写的累计退料统计，结合收料与入库查看，避免重复扣减。',
    'purchase',
    'supplier',
    'item qty received stocked',
    qty('returned', '累计退料'),
    positive('returned', '存在退料', '未见退料'),
  ),
  supply(
    'po-schedule',
    '采购分批交货',
    '按计划交货日检查每个交货批次剩余量。已关闭订单的余额另列。',
    'purchaseDelivery',
    'supplier',
    'billDate item plan actual expected confirmed',
    qty('balance', '计划剩余量'),
    planDate,
  ),
  supply(
    'po-confirm',
    '供应商确认交货偏差',
    '按交货计划子项对照计划数量与确认数量，同时查看确认交货日和预计到货日。',
    'purchaseDelivery',
    'supplier',
    'item billDate expected confirmed',
    qty('confirmedQty', '确认数量'),
    compare('plan', 'confirmedQty', '确认量偏低', '确认量偏高', '计划减确认量'),
  ),
  supply(
    'tax-chain',
    '采购各环节登记税费',
    '分采购、收料、入库与退料查看各行登记税费。各环节有重叠，只计行数，不相加。',
    ['purchase', 'receive', 'inbound', 'returnBill'],
    'form',
    'supplier item surcharge',
    lines,
    positive('surcharge', '有登记税费', '登记为零'),
  ),
  pricing(
    'quote-margin',
    '报价利润与税点档案',
    '分商品类型检查成本价、含税单价、登记利润和税点。仅检查缺项及负值，不反推税率或毛利。',
    'purchasePrice',
    'kind',
    'supplier item currency unit taxPrice cost',
    lines,
    review('margin taxRate', (r) => {
      const m = numeric(r, 'margin'),
        tax = numeric(r, 'taxRate');
      if (m === null || tax === null) return missing();
      return tax < 0
        ? result('税点为负', true)
        : m < 0
          ? result('登记利润为负', true)
          : result('已登记');
    }),
  ),
  vendor(
    'vendor-license',
    '营业执照日期登记',
    '按用途核对营业执照日期是否已登记。该字段未注明截止含义，不据此推断执照失效。',
    'vendor',
    'purpose',
    'name channel cooperation disabled businessLicense',
    lines,
    inspect('businessLicense', '已登记日期', '缺登记日期'),
  ),
  goods(
    'product-storage',
    '商品存储与配方属性',
    '按存储方式和产品分类检查配方属性、等级、批号与保质期设置。',
    'product',
    'storage',
    'name category recipe quality track life lifeUnit',
    lines,
    inspect('storage recipe', '已维护', '属性待核'),
  ),
  goods(
    'product-pack',
    '周转箱与阶梯起订',
    '查看物料的箱规、阶梯起订量和换算比例。保留档案原文，缺项需结合包装方式判断。',
    'product',
    'series',
    'name unit packaging perBox minimums packRatio',
    lines,
    inspect('perBox minimums packRatio', '参数齐全', '参数待核'),
  ),

  sales(
    'sale-sourcing',
    '销售带动采购和调拨',
    '分物料展示销售数量、累计请购、累计采购与累计调拨。各环节可能重叠，不叠加为供应量。',
    'salesOrder',
    'item',
    'customer qty pr ordered transfer unit',
    lines,
    positive('transfer', '有调拨', '无调拨'),
  ),
  sales(
    'sale-invoice',
    '订单累计应收关联',
    '按客户对照订单行的累计应收与已关联应收。差异为关联进度提示，不作为应收余额。',
    'salesOrder',
    'customer',
    'item amount shop',
    money('posted', '累计应收金额'),
    compare('linked', 'posted', '关联较高', '关联较低', '关联减累计应收'),
  ),
  sales(
    'sale-returns',
    '销售可退量核查',
    '按客户和物料检查累计出库、退货和来源可退数量，不以差额替代系统可退量。',
    'salesOrder',
    'customer',
    'item shop out returned',
    qty('canReturn', '可退数量'),
    qtyBridge('out', 'returned', 'canReturn'),
  ),
  dispatch(
    'sales-schedule',
    '销售分批履约',
    '按要货日统计各个计划批次的剩余未出量，结合计划发货日与关闭状态复核。',
    'saleDelivery',
    'customer',
    'item billDate plan actual expected shop',
    qty('balance', '计划未出数量'),
    planDate,
  ),
  dispatch(
    'sales-notice',
    '计划发货通知进度',
    '逐个交货计划检查计划量、已通知和未通知。通知量和实际出库量分列。',
    'saleDelivery',
    'item',
    'customer actual shop expected',
    qty('pending', '未通知数量'),
    qtyBridge('plan', 'notified', 'pending'),
  ),
  dispatch(
    'sales-unbilled',
    '出库未关联应收',
    '按计价单位汇总出库行上未关联应收的数量，另列原币关联应收金额与累计应收。',
    'outgoing',
    'customer',
    'item shop warehouse posted linked currency',
    priced('unbilled', '未关联应收数量'),
    positive('unbilled', '尚未关联', '已关联或无须关联'),
  ),
  dispatch(
    'returns-unbilled',
    '销售退回未关联应收',
    '按计价单位查看销售退货尚未关联应收的数量，结合原单和退货原因核对。',
    'saleReturn',
    'reason',
    'customer item shop source posted linked currency',
    priced('unbilled', '退货未关联数量'),
    positive('unbilled', '尚未关联', '已关联或无须关联'),
  ),
  channels(
    'shop-cost',
    '店铺应收成本登记',
    '按店铺核对应收单头登记的成本合计与含税金额。成本币种需回原单核对，仅统计单数。',
    'receivable',
    'shop',
    'customer cost total currency',
    lines,
    review('cost', (r) => {
      const x = numeric(r, 'cost');
      return x === null
        ? missing()
        : result(x > 0 ? '有登记成本' : x < 0 ? '负成本' : '成本为零', x <= 0);
    }),
    true,
  ),
  channels(
    'shop-carrier',
    '物流商与仓库收付对应',
    '沿四类收付款的表头查询店铺、物流商、维度类型和仓库。物流商或仓库缺项仅提示核对。',
    [...funds],
    'carrier',
    'shop warehouse form dimension amount currency',
    lines,
    inspect('carrier warehouse', '两项已登记', '关联待核'),
    true,
  ),
  inspection(
    'production-date',
    '批次生产日期复核',
    '比较检验单上的生产日期与另行登记的生产时间。按自然日比较，忽略时分秒。',
    'quality',
    'supplier',
    'item lot result',
    lines,
    review(
      'made suppliedDate',
      (r) => {
        if (!r.made || !r.suppliedDate) return missing();
        const n = distance(String(r.suppliedDate), String(r.made));
        return result(n ? '生产日期不一致' : '同一生产日', !!n, n);
      },
      '登记时间减生产日期（天）',
    ),
  ),

  ar(
    'sales-collection',
    '销售订单收款计划',
    '按订单计划到期日核对应收与实收，关联金额另列。不并入应收单分期计划。',
    'salesTerms',
    'customer',
    'shop billDate kind joined',
    money('amount', '订单计划应收'),
    compare('amount', 'paid', '计划高于实收', '实收高于计划', '计划应收减实收'),
  ),
  ar(
    'ar-invoice',
    '销售开票核销',
    '按应收明细开票核销状态检查发票价税合计和单据价税合计的差额，允许分批开票。',
    'receivable',
    'invoiceStatus',
    'item customer shop',
    money('invoiced', '发票价税合计'),
    invoice,
  ),
  ar(
    'ar-plan',
    '应收分期核销差额',
    '仅按计划到期日筛选，每个收款计划子项计一次，核对计划减已核销与来源未核销。',
    'arTerms',
    'customer',
    'billDate term settlement shop',
    money('unsettled', '计划未核销'),
    reconcile,
  ),
  ar(
    'ar-collection',
    '到期催收清单',
    '按收款计划到期日筛选未核销明细，查看客户和收款条件。零余额和反向计划分列。',
    'arTerms',
    'status',
    'customer billDate settlement term planned applied',
    money('unsettled', '计划未核销'),
    due,
  ),
  ap(
    'po-advance',
    '采购预付与付款计划',
    '按采购付款计划应付日核对实际预付款和计划预付，付款与申请关联金额单独展示。',
    'purchaseTerms',
    'supplier',
    'billDate amount applied joined',
    money('paid', '实际预付金额'),
    compare(
      'prepay',
      'paid',
      '少于计划预付',
      '多于计划预付',
      '计划预付减实际预付',
    ),
  ),
  ap(
    'inbound-unbilled',
    '入库未关联应付',
    '按计价单位统计入库单尚未关联应付的数量，保留对应关联金额、仓库与物料。',
    'inbound',
    'supplier',
    'item warehouse currency linked',
    priced('unbilled', '未关联应付数量'),
    positive('unbilled', '尚未关联', '已关联或无须关联'),
  ),
  ap(
    'mrb-unbilled',
    '采购退料未关联应付',
    '单独查看采购退料尚未关联应付的数量和关联应付金额，计价单位分别汇总。',
    'returnBill',
    'supplier',
    'item warehouse currency linked',
    priced('unbilled', '退料未关联数量'),
    positive('unbilled', '尚未关联', '已关联或无须关联'),
  ),
  ap(
    'ap-invoice',
    '采购开票核销',
    '按应付明细的开票核销状态比较发票价税合计和应付价税合计，保留入库或退料类型。',
    'payable',
    'invoiceStatus',
    'inType returnType supplier item source',
    money('invoiced', '发票价税合计'),
    invoice,
  ),
  ap(
    'ap-tax',
    '应付税费与税额',
    '按科目检查税费合计、登记税额与登记税费是否完整。三项原值分列，不使用税额推算税费。',
    'payable',
    'subject',
    'item supplier extraTax taxCost surcharge currency',
    lines,
    inspect('extraTax taxCost surcharge', '已登记', '税费字段待核'),
  ),
  ap(
    'ap-plan',
    '应付分期核销差额',
    '取付款计划的到期日、计划金额、已核销与未核销，每个计划子项只计一次。',
    'apTerms',
    'supplier',
    'billDate settlement term',
    money('unsettled', '计划未核销'),
    reconcile,
  ),
  ap(
    'ap-terms',
    '到期付款清单',
    '按付款计划到期日筛选，分供应商和付款条件核对未核销。零余额和反向计划分列。',
    'apTerms',
    'status',
    'supplier billDate settlement term planned applied',
    money('unsettled', '计划未核销'),
    due,
  ),
  ap(
    'ap-expense',
    '付款申请部门与折扣',
    '按费用承担部门查看分录申请及现金折扣，检查期望付款日期和结算方式。',
    'application',
    'department',
    'expense method expected due requested purpose',
    money('rebate', '分录现金折扣'),
    inspect('expected method', '已登记', '期望付款日或方式缺失'),
  ),

  cash(
    'receipt-link',
    '收款源单与到期日',
    '比较每条源单到期日与收款日，保留源单金额和本次收款金额。源单可多次收款，金额不相加。',
    'receiptLink',
    'sourceType',
    'source due total amount currency',
    lines,
    linkDay,
  ),
  cash(
    'payment-link',
    '付款源单与到期日',
    '比较每条源单到期日与付款日，单列本次付款金额和现金折扣，防止重复统计源单金额。',
    'paymentLink',
    'sourceType',
    'source due total amount currency discount',
    lines,
    linkDay,
  ),
  cash(
    'fund-fees',
    '收付手续费与折扣',
    '按结算方式比较收款、付款及两类退款的手续费和现金折扣登记，不改变实际收付金额。',
    [...funds],
    'method',
    'form shop expense department discount',
    money('fee', '登记手续费'),
    positive('fee', '有手续费', '无手续费'),
  ),
  cash(
    'fund-expense',
    '费用承担与财务科目',
    '按部门检查四类收款、付款与退款分录的费用项目和科目。非费用业务缺项需结合用途判断。',
    [...funds],
    'department',
    'form subject expense fee discount currency',
    lines,
    inspect('subject expense department', '已登记', '费用归属待核'),
  ),
];
