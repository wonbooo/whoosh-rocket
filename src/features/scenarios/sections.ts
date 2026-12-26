// Lightweight menu data. Query plans, charts and examples load on demand.
export const sections = {
  buying: [
    '采购执行核对',
    '沿申请、订单、收料和入库检查新品、数量差额及税额。',
    '采购跟单',
  ],
  pricing: [
    '合同与采购定价',
    '核对合同余额、阶梯报价、价格有效期和成本组成。',
    '采购定价',
  ],
  partners: [
    '供应商准入与证照',
    '按供应商检查合同、生产许可和每项体系认证。',
    '供应商管理',
  ],
  goods: [
    '商品档案与上下架',
    '核对产品系列、在售窗口、订货条件和检验文件。',
    '商品运营',
  ],
  sales: [
    '销售订单与客户',
    '按客户和物料分析订货、实际出库、退货和销售价目表。',
    '销售管理',
  ],
  dispatch: [
    '发货与退货',
    '分开发货计划、实际收发和退货，核对仓库和物流信息。',
    '销售跟单',
  ],
  channels: [
    '店铺与渠道对账',
    '按店铺核对订单、出库、折扣、货补及退回单据。',
    '渠道运营',
  ],
  movement: [
    '库存收发与批次',
    '按仓库追溯其他出入库、申请、库存状态和批号。',
    '仓库管理',
  ],
  transfer: [
    '调拨与组装',
    '按调出和调入仓库核对调拨、途损、成品和组件。',
    '仓库调度',
  ],
  counting: ['库存盘点', '从账存与实盘差异追到盘盈单和盘亏单。', '库存会计'],
  outsourcing: [
    '委外物料与进度',
    '按委外订单核对领退补料、组件缺口和完工情况。',
    '委外跟单',
  ],
  inspection: [
    '检验与质量追溯',
    '查看不合格品、检验报告、生产批次和质量数量差异。',
    '品质管理',
  ],
  production: [
    '物料清单与生产',
    '核对 BOM 生效范围、用量、生产用料和入库。',
    '计划管理',
  ],
  receivables: [
    '应收与回款',
    '按客户、店铺和币别区分应收、实收和退款。',
    '应收会计',
  ],
  payables: [
    '应付与付款申请',
    '核对应付暂估差异、付款申请、实付和退款。',
    '应付会计',
  ],
  cash: [
    '收付流水与用途',
    '区分四类资金方向和收付款用途，按原币核对。',
    '资金管理',
  ],
  vouchers: [
    '凭证与科目',
    '按账簿核对借贷平衡、过账、附件和科目发生额。',
    '总账会计',
  ],
  sync: [
    '外部系统回传核对',
    '检查聚水潭、WMS、勤策和钉钉的单号与提交标记。',
    '业务协同',
  ],
  directories: [
    '基础资料检查',
    '核对客户、供应商、物料、仓库和部门的档案设置。',
    '基础资料管理',
  ],
} as const;
export type Section = keyof typeof sections;
export const sectionIds = Object.keys(sections) as Section[];
export function sectionOf(value?: string) {
  return sectionIds.find((id) => id === value);
}
export const sectionPath = (section: Section) => '/work/business/' + section;
export const scenarioPath = (spec: { section: Section; id: string }) =>
  sectionPath(spec.section) + '?scene=' + encodeURIComponent(spec.id);
