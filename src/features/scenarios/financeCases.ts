import { section, documents, lines, money } from './definition';
import {
  cashDirection,
  compare,
  delta,
  expires,
  inspect,
  missing,
  numeric,
  result,
  review,
} from './reviews';
import { distance } from '../insights/dates';

const ar = section('receivables'),
  ap = section('payables'),
  cash = section('cash'),
  gl = section('vouchers');
const refund = compare(
  'quoted',
  'amount',
  '实退较低',
  '实退较高',
  '退款减实退',
);
const settleDiff = review(
  'estimate amount variance',
  (r) => {
    const paid = numeric(r, 'amount'),
      estimate = numeric(r, 'estimate'),
      v = numeric(r, 'variance');
    if (paid === null || estimate === null || v === null) return missing();
    const d = delta(paid, estimate);
    if (delta(d, v) !== 0) return result('与登记差异不符', true, d);
    return result(d ? '存在暂估差额' : '金额相符', !!d, d);
  },
  '价税合计减暂估金额',
);
const applicationDate = review(
  'unpaid due closed',
  (r, today, horizon) => {
    const n = numeric(r, 'unpaid');
    if (n === null) return missing();
    if (n <= 0) return result(n < 0 ? '未付为负' : '无未付金额', n < 0);
    if (['B', '已关闭', '关闭'].includes(String(r.closed)))
      return result('已关闭仍有余额', true);
    if (!r.due) return result('缺少到期日', true);
    const days = distance(String(r.due), today);
    return result(
      days < 0
        ? '已过到期日'
        : days === 0
          ? '今天到期'
          : days <= horizon
            ? '即将到期'
            : '未到期',
      days <= horizon,
      days,
    );
  },
  '距到期（天）',
  'due',
);
const voucher = 'book category year period invalid audit posted';
export const financeCases = [
  ar(
    'ar-customer',
    '客户应收发生额',
    '按业务日期和原币看应收单头的价税合计。每张只计一次，不等同于应收余额。',
    'receivable',
    'customer',
    'shop businessType',
    money('total', '应收发生额'),
    inspect('customer'),
    true,
  ),
  ar(
    'ar-subject',
    '应收科目与物料',
    '按应收明细科目查看业务分布，以明细价税合计统计，分期计划另查。',
    'receivable',
    'subject',
    'customer item shop warehouse',
    money('amount', '明细价税合计'),
    inspect('subject', '已登记科目', '科目待核'),
  ),
  ar(
    'ar-clearing',
    '渠道核销登记',
    '按客户查看应收明细上的核销金额与货补、折扣。各项按原字段列示，不推算剩余欠款。',
    'receivable',
    'customer',
    'shop item amount allowance discount',
    money('cleared', '登记核销金额'),
    compare(
      'cleared',
      'amount',
      '登记核销较高',
      '登记核销较低',
      '登记核销减价税合计',
      '登记相等',
      'above',
    ),
  ),
  ar(
    'ar-received',
    '收款与实收差额',
    '按单头原币核对收款金额和实收金额，留意手续费等造成的差额。',
    'receipt',
    'settlement',
    'partyType shop businessType',
    money('amount', '实收金额'),
    compare('quoted', 'amount', '实收较低', '实收较高', '收款减实收'),
    true,
  ),
  ar(
    'ar-refund',
    '收款退款差额',
    '查看按收款单位类型划分的实退金额，核对退款与实退差额。',
    'receiptRefund',
    'partyType',
    'settlement shop',
    money('amount', '实退金额'),
    refund,
    true,
  ),
  ar(
    'ar-other',
    '其他应收核销状态',
    '单列其他应收的原币金额及核销状态，区分不同单据类型。',
    'otherAR',
    'settlement',
    'businessType',
    money('amount', '其他应收发生额'),
    inspect('settlement'),
    true,
  ),
  ap(
    'ap-supplier',
    '供应商应付发生额',
    '按供应商汇总应付单头价税合计。此指标为期间发生额，不代表未付金额。',
    'payable',
    'supplier',
    'shop businessType',
    money('total', '应付发生额'),
    inspect('supplier'),
    true,
  ),
  ap(
    'ap-estimate',
    '暂估与应付差异',
    '按明细对比价税合计减暂估和登记差异，追溯入库单与物料。',
    'payable',
    'supplier',
    'source item surcharge systemDiff',
    money('variance', '登记差异金额'),
    settleDiff,
  ),
  ap(
    'ap-source',
    '入库单号与应付明细',
    '按物料检查应付明细的入库单号和科目，单列未登记来源的行。',
    'payable',
    'item',
    'subject source supplier',
    money('amount', '明细价税合计'),
    inspect('source', '已登记入库单', '未登记入库单'),
  ),
  ap(
    'ap-agreed',
    '应付明细实际到期日',
    '按应付单业务日期取数，检查明细登记的实际到期日。已付与未付请另查付款计划。',
    'payable',
    'supplier',
    'item source amount currency',
    lines,
    expires(),
  ),
  ap(
    'ap-application',
    '付款申请与实付',
    '按付款类型核对申请金额与单头实际付款金额，另列现金折扣和关闭状态。',
    'application',
    'kind',
    'closed partyType discount paid',
    money('total', '申请付款金额'),
    compare('total', 'paid', '申请较高', '实付较高', '申请减实际付款'),
    true,
  ),
  ap(
    'ap-due',
    '付款申请到期与未付',
    '按申请日期取数，检查分录到期日及未付金额，已关闭仍有余额的申请单列。',
    'application',
    'purpose',
    'requested kind',
    money('unpaid', '未付款金额'),
    applicationDate,
  ),
  ap(
    'ap-actual',
    '付款与实付差额',
    '按核销状态查看付款与实付差异。金额取表头，和申请及应付分开查看。',
    'payment',
    'settlement',
    'partyType shop businessType',
    money('amount', '实付金额'),
    compare('quoted', 'amount', '实付较低', '实付较高', '付款减实付'),
    true,
  ),
  ap(
    'ap-return',
    '付款退款差额',
    '按核销状态汇总退回的实退金额，核对退款与实退的差额。',
    'payRefund',
    'settlement',
    'partyType shop',
    money('amount', '实退金额'),
    refund,
    true,
  ),
  ap(
    'ap-other',
    '其他应付核销状态',
    '按单据类型核查其他应付的原币金额和核销状态。',
    'otherAP',
    'businessType',
    'settlement',
    money('amount', '其他应付发生额'),
    inspect('settlement'),
    true,
  ),

  cash(
    'fund-flow',
    '四类收退款净流向',
    '收款、付款退款为正，付款、收款退款为负。分原币，反向单另核。仅含四类单据，不代表银行余额。',
    ['receipt', 'receiptRefund', 'payment', 'payRefund'],
    'form',
    'month amount settlement partyType',
    money('calculated', '收付净流入'),
    cashDirection,
    true,
  ),
  cash(
    'fund-month',
    '月度收付方向',
    '以单据日期划月，分币别计算四类收退款净流入。反向单不抵减，另列复核。',
    ['receipt', 'receiptRefund', 'payment', 'payRefund'],
    'month',
    'form amount settlement',
    money('calculated', '月度净流入'),
    cashDirection,
    true,
  ),
  cash(
    'receipt-use',
    '收款用途与结算方式',
    '按收款分录查看用途和结算方式，统计分录实收，核对用途是否遗漏。',
    'receipt',
    'purpose',
    'method shop settlement',
    money('value', '实收金额'),
    inspect('purpose method', '用途与方式齐全', '用途或方式缺失'),
  ),
  cash(
    'payment-use',
    '付款用途与结算方式',
    '按付款分录查看付款用途和结算方式，统计分录实付，核对用途是否遗漏。',
    'payment',
    'purpose',
    'method shop settlement',
    money('value', '实付金额'),
    inspect('purpose method', '用途与方式齐全', '用途或方式缺失'),
  ),
  cash(
    'cash-settlement',
    '收付单据核销分布',
    '按核销状态统计四类单据张数，下钻查看所属店铺与表头金额。',
    ['receipt', 'receiptRefund', 'payment', 'payRefund'],
    'settlement',
    'form shop currency amount',
    documents,
    inspect('settlement'),
    true,
  ),

  gl(
    'ledger-check',
    '凭证借贷平衡',
    '逐张凭证核对借贷总额，保留账簿、期间、审核和过账日期，作废凭证排除。',
    'voucher',
    'book',
    voucher + ' currency',
    documents,
    compare(
      'debit',
      'credit',
      '借方较高',
      '贷方较高',
      '借方总额减贷方总额',
      '借贷平衡',
    ),
    true,
  ),
  gl(
    'ledger-post',
    '凭证审核与过账',
    '按账簿和期间核对审核、过账登记，已过账却未登记审核日的凭证另列。',
    'voucher',
    'period',
    voucher,
    documents,
    review('audited posted', (r) =>
      !r.audited
        ? result(r.posted ? '已过账缺审核日' : '未登记审核日', true)
        : !r.posted
          ? result('尚未过账', true)
          : r.audited > r.posted
            ? result('日期倒置', true)
            : result('已过账'),
    ),
    true,
  ),
  gl(
    'ledger-files',
    '凭证附件检查',
    '按凭证字检查附件数量。仅查看登记数量，不读取附件内容。',
    'voucher',
    'category',
    voucher,
    documents,
    review('files', (r) => {
      const n = numeric(r, 'files');
      return n === null
        ? missing()
        : result(
            n > 0 ? '有附件' : n === 0 ? '未登记附件' : '附件数异常',
            n <= 0,
          );
    }),
    true,
  ),
  gl(
    'ledger-debit',
    '科目借方发生额',
    '按账簿与本位币分别汇总借方发生额，保留期间与过账日期，反向金额按原值保留。',
    'voucher',
    'subject',
    voucher + ' creditLine',
    money('debitLine', '本位币借方'),
    inspect('subject'),
  ),
  gl(
    'ledger-credit',
    '科目贷方发生额',
    '按账簿与本位币分别汇总贷方发生额，保留期间和借方明细，作废凭证排除。',
    'voucher',
    'subject',
    voucher + ' debitLine',
    money('creditLine', '本位币贷方'),
    inspect('subject'),
  ),
  gl(
    'ledger-net',
    '科目借贷净发生额',
    '按账簿与本位币查看借方减贷方，仅表示选定期间净发生额，不推算期末余额。',
    'voucher',
    'subject',
    voucher,
    money('calculated', '借方减贷方'),
    review(
      'debitLine creditLine',
      (r) => {
        const d = numeric(r, 'debitLine'),
          c = numeric(r, 'creditLine');
        if (d === null || c === null) return missing();
        return result(
          d && c ? '双侧有发生额' : d ? '借方' : c ? '贷方' : '双侧为零',
          !!d === !!c,
          delta(d, c),
        );
      },
      '借方减贷方',
    ),
  ),
];
