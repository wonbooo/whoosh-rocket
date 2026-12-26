import { section, documents, lines, money, qty, rate } from './definition';
import {
  compare,
  expires,
  review,
  positive,
  inspect,
  marked,
  missing,
  numeric,
  qtyBridge,
  verifyTax,
  duration,
  costParts,
  result,
  stockBounds,
} from './reviews';
const buying = section('buying'),
  pricing = section('pricing'),
  partners = section('partners'),
  goods = section('goods');
const fresh = marked('first', '新品首次', '常规采购');
const window = expires('until', 'from');
export const supplyCases = [
  buying(
    'new-purchase',
    '新品首采跟踪',
    '按供应商看新品首次标记，核对采购金额和首批交期。',
    'purchase',
    'supplier',
    'item first qty unit due closed',
    money('amount', '分录价税合计'),
    fresh,
  ),
  buying(
    'pr-delay',
    '请购到下单用时',
    '从申请日到登记下单日按自然日计时，没登记下单日的行按今天计算等待天数。',
    'requisition',
    'status',
    'warehouse item unit qty ordered progress',
    lines,
    duration('date', 'placed', '下单或等待天数'),
  ),
  buying(
    'pr-link',
    '请购关联量差异',
    '在同一申请分录对比订单量和已关联数量，单列来源剩余数量。',
    'requisition',
    'status',
    'item warehouse qty balance closed',
    qty('ordered', '订单数量'),
    compare('joined', 'ordered', '关联多于订单', '关联少于订单', '关联减订单'),
  ),
  buying(
    'order-transit',
    '采购出货进度',
    '按采购分录核对累计出货、剩余出货及实收进度。剩余出货需结合关闭状态判断。',
    'purchase',
    'supplier',
    'item qty shipped received closed due',
    qty('pending', '剩余出货量'),
    positive('pending', '仍有剩余出货', '无剩余'),
  ),
  buying(
    'purchase-tax',
    '采购价税一致性',
    '逐笔核对分录价税合计、未税金额与税额，保留赠品和负数行。',
    'purchase',
    'supplier',
    'item gift',
    money('amount', '含税采购额'),
    verifyTax,
  ),
  buying(
    'source-coverage',
    '采购来源分布',
    '按来源类型统计订单张数。同一订单可能含多个来源，合计按原单去重。',
    'purchase',
    'sourceType',
    'supplier item due',
    documents,
    inspect('sourceType', '来源已登记', '缺来源类型'),
  ),
  buying(
    'receipt-reject',
    '拒收与收料退回',
    '逐行查看实收、拒收、退料和入库，退料与拒收各自保留。',
    'receive',
    'supplier',
    'item warehouse delivered received stocked closed',
    qty('rejected', '拒收数量'),
    review('rejected returned', (r) => {
      const a = numeric(r, 'rejected'),
        b = numeric(r, 'returned');
      return a === null || b === null
        ? missing()
        : result(
            a && b
              ? '同时有拒收和退料'
              : a
                ? '有拒收'
                : b
                  ? '有退料'
                  : '无拒收或退料',
            !!a || !!b,
          );
    }),
  ),
  buying(
    'receipt-quantity',
    '交货与实收差异',
    '比较供应商交货数和收料单实收数。两列都按当前账套的字段名称确认。',
    'receive',
    'warehouse',
    'supplier item rejected returned',
    qty('received', '实收数量'),
    compare(
      'delivered',
      'received',
      '实收少于交货',
      '实收多于交货',
      '交货减实收',
    ),
  ),
  buying(
    'inbound-gap',
    '应收入库与实收偏差',
    '按仓库核对入库应收量与实收量，源单类型单列。',
    'inbound',
    'warehouse',
    'supplier item lot sourceType',
    qty('qty', '入库实收数量'),
    compare('plan', 'qty', '少收', '超收', '应收减实收'),
  ),
  buying(
    'inbound-first',
    '新品首批入库',
    '从首次入库标记定位新品、供应商和批号，追到来源类型。',
    'inbound',
    'item',
    'supplier warehouse lot sourceType',
    qty('qty', '入库实收数量'),
    fresh,
  ),
  buying(
    'pack-process',
    '包材入库中核对',
    '用申请量减已入库量复核未入库量。入库中数量单列，避免重复扣减。',
    'packages',
    'warehouse',
    'supplier item due arriving closed',
    qty('balance', '未入库数量'),
    qtyBridge('qty', 'stocked', 'balance'),
  ),
  buying(
    'mrb-stock',
    '退料批次流向',
    '按退料日期查看仓库、批号和源单类型，按原单币别统计退料金额。',
    'returnBill',
    'supplier',
    'item warehouse lot qty unit sourceType',
    money('amount', '退料价税合计'),
    inspect(
      'supplier item warehouse unit',
      '关键项已填',
      '供方、物料、仓库或单位待核',
    ),
  ),
  buying(
    'return-request',
    '退料申请跟踪',
    '按申请日和物料核实待处理的退料申请，实际退料另查退料单。',
    'returnRequest',
    'supplier',
    'warehouse item',
    qty('qty', '申请退料数量'),
    inspect('supplier item unit', '关键项已填', '供方、物料或单位待核'),
  ),
  buying(
    'po-revision',
    '采购变更记录',
    '按变更单日期定位涉及的物料，同一变更单内多个物料只计一张。',
    'changePO',
    'item',
    'unit',
    documents,
    inspect('item unit', '关键项已填', '变更物料或单位待核'),
  ),
  pricing(
    'pending-contract',
    '采购合同待审核',
    '仅列未作废且未通过审核的合同，按单据状态核对起止日期。金额与数量不计入已审核合同。',
    'pendingContract',
    'audit',
    'supplier version',
    lines,
    window,
    true,
  ),
  pricing(
    'contracts',
    '采购合同到期',
    '按合同截止日分出已到期、即将到期和缺日期的合同。合同总额只读单头一次。',
    'contract',
    'status',
    'supplier version closed deposit',
    money('total', '合同总金额'),
    window,
    true,
  ),
  pricing(
    'contract-balance',
    '合同下单执行率',
    '按合同日期查看明细，按同单位累计订单量合计除以合同量合计。关联数量只作对照。',
    'contract',
    'supplier',
    'item unit qty ordered joined closed due',
    rate('ordered', 'qty', '下单执行率'),
    compare(
      'qty',
      'ordered',
      '未下完',
      '超过合同量',
      '合同减已下单',
      '已按量下单',
    ),
  ),
  pricing(
    'contract-prices',
    '合同含税价格',
    '按物料查看各合同分录的含税单价和数量，比较前先核对计价单位。',
    'contract',
    'item',
    'supplier price priceUnit qty unit due',
    money('amount', '合同分录金额'),
    review('price', (r) =>
      (numeric(r, 'price') ?? 0) > 0
        ? result('有正报价')
        : result('价格待核', true),
    ),
  ),
  pricing(
    'price-expiry',
    '采购调价与有效期',
    '按价目表分录有效期看即将到期的报价，同时核对禁用、审核和最近调价日期。',
    'purchasePrice',
    'status',
    'supplier item unit currency taxPrice adjusted audited disabledRow disabled',
    lines,
    window,
  ),
  pricing(
    'tiers',
    '采购阶梯价格',
    '同一物料的含税单价逐条展示，核对数量下界、上界和行状态。上界为零时需核对是否不限量。',
    'purchasePrice',
    'item',
    'supplier currency unit taxPrice price from until audited disabledRow',
    lines,
    review('floor ceiling', (r) => {
      const a = numeric(r, 'floor'),
        b = numeric(r, 'ceiling');
      return a === null || b === null
        ? missing()
        : a < 0 || b < 0 || (b > 0 && b < a)
          ? result('阶梯区间异常', true)
          : result(b ? '有上限' : '上限为零，待确认', !b);
    }),
  ),
  pricing(
    'breakdown',
    '采购成本拆解',
    '用内外包材、配件、制造、税费、周转箱、运费和其他分项复核采购成本价。空项不补零，差额只供核对。',
    'purchasePrice',
    'supplier',
    'item currency unit taxPrice margin',
    lines,
    costParts,
  ),
  pricing(
    'price-tax',
    '采购含税单价核对',
    '逐项比较未税单价与含税单价，检查零价和倒挂。不同单位、币种的单价不做加总。',
    'purchasePrice',
    'supplier',
    'item unit currency tax from until',
    lines,
    review('price taxPrice', (r) => {
      const a = numeric(r, 'price'),
        b = numeric(r, 'taxPrice');
      return a === null || b === null
        ? missing()
        : result(
            b < a ? '含税价偏低' : !a || !b ? '零价待核' : '已登记',
            b < a || !a || !b,
          );
    }),
  ),
  partners(
    'partner-contract',
    '供应商合同续签',
    '以供应商档案的合同起止日期安排续签，结合合作状态查看。',
    'vendor',
    'status',
    'name group cooperation disabled',
    lines,
    window,
  ),
  partners(
    'permit',
    '食品生产许可到期',
    '按许可截止日期安排复核，未填日期单列。是否需要该许可需结合实际供应类别。',
    'vendor',
    'status',
    'name group cooperation disabled',
    lines,
    expires('license', 'issue'),
  ),
  partners(
    'certification',
    '供应商体系认证',
    '按每一条认证的有效期列出证书复核窗口。同一供应商可以有多项认证。',
    'certification',
    'status',
    'name group cooperation disabled',
    lines,
    expires(),
  ),
  partners(
    'vendor-channel',
    '供方渠道与合作状态',
    '区分用途、渠道、合作状态和禁用状态，找出资料不完整的供应商。',
    'vendor',
    'channel',
    'name group disabled',
    lines,
    inspect('purpose cooperation', '用途及状态已填', '用途或合作状态待核'),
  ),
  goods(
    'launch',
    '商品上下架日历',
    '对照商品状态和上下架日期，区分待上架、窗口内、即将下架与日期倒置。',
    'product',
    'status',
    'name series brand stage channel disabled',
    lines,
    review(
      'from until',
      (r, t, h, s) => {
        const v = window.run(r, t, h, s);
        if (!r.from && !r.until) return result('未设上下架日', true);
        if (!r.until) return result(r.from! > t ? '待上架' : '未设下架日');
        return {
          ...v,
          status:
            (
              {
                尚未开始: '待上架',
                即将到期: '即将下架',
                今日到期: '今日下架',
                已到期: '已过下架日',
                窗口外: '窗口内',
              } as Record<string, string>
            )[v.status] ?? v.status,
        };
      },
      '距下架（天）',
      'until',
    ),
  ),
  goods(
    'assortment',
    '品牌与商品结构',
    '按品牌和系列统计物料，列出产品分类、开品渠道及当前商品状态。',
    'product',
    'brand',
    'name group series stage channel category disabled',
    lines,
    inspect('brand category'),
  ),
  goods(
    'capacity',
    '起订与供给参数',
    '对照物料的日产能、生产到货周期和最小订货量，保留原档案中的周期和产能单位，文本区间单列核对。',
    'product',
    'status',
    'name group unit disabled',
    lines,
    review('lead capacity minQty', (r) => {
      const values = [r.lead, r.capacity, r.minQty];
      if (values.some((x) => x == null || x === '')) return missing();
      if (values.some((x) => !/^[-+]?\d+(?:\.\d+)?$/.test(String(x))))
        return result('含单位或文本，按档案核对', true);
      return values.some((v) => Number(v) <= 0)
        ? result('存在非正参数', true)
        : result('参数已设');
    }),
  ),
  goods(
    'product-limits',
    '库存上下限检查',
    '按物料查看最小、安全、最大库存，识别负数、安全量越界或上限未设。',
    'product',
    'status',
    'name warehouse group unit inventory',
    lines,
    stockBounds,
  ),
  goods(
    'product-lot',
    '批号与保质期设置',
    '查找启用保质期但未启用批号，或未维护正保质期的物料。',
    'product',
    'status',
    'name group lifeUnit disabled',
    lines,
    review('track expiry life', (r) => {
      if (!r.expiry || !r.track) return missing();
      if (r.expiry === '否') return result('未启用效期');
      if (r.track !== '是') return result('批号设置待核', true);
      return (numeric(r, 'life') ?? 0) > 0
        ? result('已设保质期')
        : result('缺少正保质期', true);
    }),
  ),
  goods(
    'self-pack',
    '自采包材清册',
    '按分类核对自采包材标记和采购、委外开关。',
    'product',
    'group',
    'name unit canBuy canSub disabled',
    lines,
    marked('packaging', '自采包材', '未标记自采'),
  ),
  goods(
    'retail',
    '建议零售价与成本档案',
    '并列运营成本价与建议零售价。只检查录入完整性，不据此推断毛利。',
    'product',
    'series',
    'name brand unit stage',
    lines,
    review('price cost', (r) => {
      const a = numeric(r, 'price'),
        b = numeric(r, 'cost');
      return a === null || b === null
        ? missing()
        : a <= 0 || b <= 0
          ? result('价格待核', true)
          : result('正数已填');
    }),
  ),
  goods(
    'report-dates',
    '物料检验文件到期',
    '按物料档案中每条文件有效期追踪复检窗口，仅读取日期。',
    'inspectionFile',
    'status',
    'name group',
    lines,
    expires(),
  ),
];
