import { section, documents, lines, money, qty, rate } from './definition';
import {
  compare,
  expires,
  review,
  positive,
  inspect,
  deliveryCheck,
  missing,
  numeric,
  result,
} from './reviews';
const sales = section('sales'),
  dispatch = section('dispatch'),
  channels = section('channels');
const fulfilled = compare(
  'plan',
  'qty',
  '实发不足',
  '超计划发货',
  '应发减实发',
);
export const salesCases = [
  sales(
    'sales-book',
    '客户订货规模',
    '按客户看订单含税额、数量和销售组，退货另查退货单。',
    'salesOrder',
    'customer',
    'item team qty unit due closed',
    money('amount', '销售订单含税额'),
    inspect('customer item unit', '关键项已填', '客户、物料或单位待核'),
  ),
  sales(
    'sales-fill',
    '销售累计出库率',
    '同销售单位内用累计出库量合计除以订单量合计。退货补发和关闭单单独查看。',
    'salesOrder',
    'item',
    'customer unit due closed',
    rate('out', 'qty', '累计出库率'),
    deliveryCheck,
  ),
  sales(
    'regions',
    '销售区域分布',
    '按省市统计订单数，保留缺省地区及客户仓信息，按单据内码去重。',
    'salesOrder',
    'province',
    'customer city clientStore',
    documents,
    inspect('province city', '区域已填', '区域不全'),
  ),
  sales(
    'sales-team',
    '销售组与客户覆盖',
    '分销售组查看有订单的客户，按订单日期浏览月度规模变化。',
    'salesOrder',
    'team',
    'customer item qty unit',
    money('amount', '订单价税合计'),
    inspect('team', '已分组', '销售组未填'),
  ),
  sales(
    'sales-price',
    '销售价目有效期',
    '按物料行核对生效、失效时间，查看最低限价、计价单位和行审核状态。',
    'salePrice',
    'status',
    'item unit price currency lowest audited disabledRow disabled',
    lines,
    expires('until', 'from'),
  ),
  sales(
    'minimum-price',
    '销售限价检查',
    '逐行定位标价低于正限价的记录。限价未设与价格倒挂分开。',
    'salePrice',
    'item',
    'currency unit tax from until disabledRow',
    lines,
    review('price lowest', (r) => {
      const p = numeric(r, 'price'),
        m = numeric(r, 'lowest');
      if (p === null || m === null) return missing();
      return m <= 0
        ? result('无正限价', true)
        : p < m
          ? result('低于限价', true)
          : result('不低于限价');
    }),
  ),
  sales(
    'quotes',
    '销售报价到期',
    '核对销售报价的失效日期、物料及含税单价，按客户查看涉及的报价单。',
    'quote',
    'customer',
    'item qty unit price currency',
    documents,
    expires(),
  ),
  sales(
    'sales-revision',
    '销售订单变更记录',
    '追溯受变更影响的销售物料，按日期和变更单据类型核对。',
    'changeSO',
    'item',
    'unit businessType',
    documents,
    inspect('item unit businessType', '关键项已填', '物料、单位或变更类型待核'),
  ),
  dispatch(
    'outgoing',
    '销售应发实发偏差',
    '按发货仓库逐行比较应发与实发数量，单列关联退货量。',
    'outgoing',
    'warehouse',
    'customer item lot returned source',
    qty('qty', '库存单位实发量'),
    fulfilled,
  ),
  dispatch(
    'tracking',
    '物流单号完整性',
    '逐单检查物流方与物流单号。分别查看标准和扩展字段，只展示单号有无。',
    'outgoing',
    'status',
    'customer carrier tracking',
    documents,
    review('carrier tracking shipping', (r) => {
      const has = r.tracking === '有值' || r.shipping === '有值';
      return result(
        has
          ? r.carrier
            ? '物流信息已填'
            : '缺物流方'
          : r.carrier
            ? '缺物流单号'
            : '未登记物流',
        !has || !r.carrier,
      );
    }),
    true,
  ),
  dispatch(
    'expiry-dispatch',
    '发货批次效期',
    '对比出库日期与批次有效期，定位出库时已经过期、临期或缺日期的明细。',
    'outgoing',
    'status',
    'customer warehouse item lot qty unit',
    lines,
    review(
      'date until',
      (r, _t, h, s) => {
        const v = expires().run(r, String(r.date), h, s);
        return {
          ...v,
          status:
            (
              {
                窗口外: '发货时效期充足',
                已到期: '出库时已过期',
                今日到期: '出库日到期',
                即将到期: '出库时临期',
              } as Record<string, string>
            )[v.status] ?? v.status,
        };
      },
      '出库时剩余天数',
    ),
  ),
  dispatch(
    'delivery',
    '发货通知未出库',
    '按发货通知单日期查看来源未出库量，同时显示计划发货日和关闭状态。',
    'delivery',
    'customer',
    'warehouse item qty due closed',
    qty('balance', '未出库数量'),
    positive('balance', '仍有未出库数量', '无剩余'),
  ),
  dispatch(
    'notice',
    '退货通知排期',
    '按通知日期查看退货客户、退货日及原因，供仓库安排收货。',
    'returnNotice',
    'reason',
    'customer warehouse item due',
    qty('qty', '通知数量'),
    inspect('due', '已登记退货日', '缺退货日'),
  ),
  dispatch(
    'returns',
    '销售退回原因',
    '按原单退货原因和客户归集退货分录价税合计，保留原始正负号。',
    'saleReturn',
    'reason',
    'customer warehouse item lot qty unit source',
    money('amount', '退货价税合计'),
    inspect('reason', '已填原因', '缺退货原因'),
  ),
  dispatch(
    'sales-return-gap',
    '应退实退差异',
    '以库存单位核对退货单应退与实退，退货通知和退货入库分开查看。',
    'saleReturn',
    'warehouse',
    'item customer lot reason',
    qty('qty', '实退数量'),
    compare('plan', 'qty', '实退不足', '超量退回', '应退减实退'),
  ),
  channels(
    'shop-order',
    '店铺订货分析',
    '按店铺、物料和客户查看含税订单额，未登记店铺的单据单列。',
    'salesOrder',
    'shop',
    'customer item unit qty',
    money('amount', '订单价税合计'),
    inspect('shop', '已关联店铺', '未登记店铺'),
  ),
  channels(
    'shop-outgoing',
    '店铺出库与折扣',
    '按店铺查看销售出库额与已登记的渠道折扣。含税额不再扣一次折扣。',
    'outgoing',
    'shop',
    'item warehouse qty unit discount',
    money('amount', '出库价税合计'),
    positive('discount', '有渠道折扣', '无折扣'),
  ),
  channels(
    'shop-returns',
    '店铺退回清单',
    '从退货单追到店铺、客户和物料，按退货日统计原币金额。',
    'saleReturn',
    'shop',
    'customer item reason warehouse qty unit',
    money('amount', '退货价税合计'),
    inspect('shop', '已登记店铺', '未登记店铺'),
  ),
  channels(
    'shop-ar',
    '渠道货补与折扣',
    '按店铺核对应收明细中的货补和折扣。保留原单金额与核销字段，避免重复扣减。',
    'receivable',
    'shop',
    'customer item amount cleared discount warehouse',
    money('allowance', '登记货补金额'),
    review('allowance discount', (r) => {
      const a = numeric(r, 'allowance'),
        d = numeric(r, 'discount');
      if (a === null || d === null) return missing();
      return result(
        a && d ? '有货补与折扣' : a ? '有货补' : d ? '有折扣' : '均为零',
        !!a || !!d,
      );
    }),
  ),
  channels(
    'shop-cash',
    '店铺实收与退款',
    '按店铺对照收款单与收款退款单。仅按表头实收、实退各列金额，原单方向不变。',
    ['receipt', 'receiptRefund'],
    'shop',
    'form amount currency settlement',
    documents,
    inspect('shop', '已登记店铺', '未登记店铺'),
    true,
  ),
  channels(
    'shop-moving',
    '渠道其他收发',
    '分单据方向查看店铺的其他入库、其他出库和直接调拨。按单头去重，不将调拨当成销售。',
    ['miscOut', 'miscIn', 'direct'],
    'shop',
    'form',
    documents,
    inspect('shop', '已登记店铺', '未登记店铺'),
    true,
  ),
];
