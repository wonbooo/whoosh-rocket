import { documents, section } from './definition';
import { bridge, inspect, marked, result, review } from './reviews';

const sync = section('sync'),
  base = section('directories');
const completeness = review('audit disabled', (r) => {
  if (!r.audit || !r.disabled) return result('状态待核', true);
  if (['B', '禁用', '已禁用'].includes(String(r.disabled)))
    return result('已禁用', true);
  if (!['A', '正常', '未禁用', '启用'].includes(String(r.disabled)))
    return result('禁用状态待核', true);
  return ['C', '已审核', '审核通过'].includes(String(r.audit))
    ? result('已审核可用')
    : result('未确认审核通过', true);
});
export const collaborationCases = [
  sync(
    'platform-trade',
    '聚水潭订单与采购回传',
    '按单头核对提交标记和外部单号是否同时存在。只显示单号是否登记，不发起同步。',
    ['salesOrder', 'inbound', 'returnBill', 'saleReturn'],
    'form',
    'sent ticket',
    documents,
    bridge(),
    true,
  ),
  sync(
    'platform-stock',
    '聚水潭仓储回传',
    '分其他出入库、调拨、组装与委外领料检查提交标记和外部单号，未提交无单号单独展示。',
    ['miscIn', 'miscOut', 'direct', 'moveIn', 'moveOut', 'assemble', 'issue'],
    'form',
    'sent ticket',
    documents,
    bridge(),
    true,
  ),
  sync(
    'warehouse-trade',
    'WMS 采购与退货回传',
    '按采购入库、采购退料和销售退货检查 WMS 提交标记与单号有无。',
    ['inbound', 'returnBill', 'saleReturn'],
    'form',
    'wms wmsTicket',
    documents,
    bridge('wms', 'wmsTicket'),
    true,
  ),
  sync(
    'warehouse-stock',
    'WMS 仓储回传',
    '检查其他出入库、分步调拨和组装拆卸的 WMS 回传字段。只查看来源单据。',
    ['miscIn', 'miscOut', 'moveIn', 'moveOut', 'assemble'],
    'form',
    'wms wmsTicket',
    documents,
    bridge('wms', 'wmsTicket'),
    true,
  ),
  sync(
    'platform-package',
    '包材申请提交情况',
    '按供应商查看包材入库申请上的聚水潭提交标记。提交不代表对方已接收。',
    'packages',
    'supplier',
    'sent',
    documents,
    marked('sent', '已标记提交', '未标记提交', 'no'),
    true,
  ),
  sync(
    'platform-directory',
    '商品与供方平台映射',
    '按档案类型核对平台同步标记与对应平台标识是否存在。标识只显示有无。',
    ['vendor', 'product'],
    'form',
    'name disabled sent ticket',
    documents,
    bridge(),
    true,
  ),
  sync(
    'mobile-logistics',
    '勤策发货与退货关联',
    '查看销售出库与退货是否登记勤策标识。未关联的单据需结合业务渠道判断。',
    ['outgoing', 'saleReturn'],
    'form',
    'customer shop mobileBill',
    documents,
    inspect('mobileBill', '已关联', '未登记标识'),
    true,
  ),
  sync(
    'mobile-receipt',
    '勤策收款关联',
    '分店铺检查收款单上是否存在勤策收款标识。非勤策渠道可由业务自行排除。',
    'receipt',
    'shop',
    'mobile settlement',
    documents,
    inspect('mobile', '已关联', '未登记标识'),
    true,
  ),
  sync(
    'ding-approval',
    '钉钉付款申请提交',
    '按付款类型检查申请单头的提交标记和关闭状态，不触发审批。',
    'application',
    'kind',
    'closed sent',
    documents,
    marked('sent', '已标记提交', '未标记提交', 'no'),
    true,
  ),
  sync(
    'ding-payment',
    '钉钉付款单关联',
    '核对付款单上的钉钉编码是否登记，按核销状态定位单据。',
    'payment',
    'settlement',
    'partyType dingtalk',
    documents,
    inspect('dingtalk', '已登记', '未登记钉钉编码'),
    true,
  ),

  base(
    'directory-status',
    '五类基础资料状态',
    '按客户、供应商、物料、仓库和部门查看审核与禁用状态。按使用组织取档案，一份编码在一个类别中只计一次。',
    ['customer', 'vendor', 'product', 'warehouse', 'department'],
    'form',
    'name audit disabled',
    documents,
    completeness,
    true,
  ),
  base(
    'directory-customer',
    '客户地区与分组',
    '查看客户分组、省市和建档日期，检查行政区域信息有无缺漏。',
    'customer',
    'province',
    'name group city created audit disabled',
    documents,
    inspect('province city', '已登记省市', '省市待补'),
    true,
  ),
  base(
    'customer-platform',
    '客户勤策关联',
    '按客户分组核对勤策标识是否登记。只看标识有无，不显示标识内容。',
    'customer',
    'group',
    'name created mobile disabled',
    documents,
    inspect('mobile', '已关联', '未登记标识'),
    true,
  ),
  base(
    'directory-dept',
    '部门档案清单',
    '按部门分组查看建档、审核和禁用状态。识别已禁用或尚未确认审核的档案。',
    'department',
    'group',
    'name created audit disabled',
    documents,
    completeness,
    true,
  ),
  base(
    'warehouse-location',
    '仓库属性与仓位',
    '按仓库属性检查是否启用仓位、所属分组和档案状态，区分未启用与缺失标记。',
    'warehouse',
    'property',
    'name group position audit disabled',
    documents,
    inspect('position property'),
    true,
  ),
  base(
    'warehouse-map',
    '仓库与货主映射',
    '对照聚水潭仓库、WMS 仓库和货主的登记情况，标出 WMS 映射仅填一侧的仓库。',
    'warehouse',
    'group',
    'name external disabled',
    documents,
    review('wmsTicket owner', (r) => {
      const stock = r.wmsTicket === '有值',
        owner = r.owner === '有值';
      return result(
        stock && owner
          ? '仓库与货主均有'
          : stock
            ? '缺货主'
            : owner
              ? '缺仓库'
              : '均未登记',
        stock !== owner,
      );
    }),
    true,
  ),
  base(
    'material-functions',
    '物料业务属性',
    '按物料分组检查采购、销售、库存和委外属性，帮助定位无法选料的档案。',
    'product',
    'group',
    'name unit canSell canBuy inventory canSub audit disabled',
    documents,
    review('canSell canBuy inventory canSub', (r) => {
      const flags = [r.canSell, r.canBuy, r.inventory, r.canSub];
      return flags.some((v) => v == null)
        ? result('属性待核', true)
        : flags.includes('是')
          ? result('已配置业务')
          : result('四项均未启用', true);
    }),
    true,
  ),
];
