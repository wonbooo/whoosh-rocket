import { sceneById, searchable } from './registry';
import { scenarioPath } from './sections';
import type { Scenario } from './definition';

const tasks = [
  [
    'first',
    '采购',
    '新品从准入到首批入库',
    '先确认供应商证照和商品配置，再用新品首次标记复核采购、委外和实际入库。',
    'vendor-channel permit certification material-functions new-purchase sub-first inbound-first',
  ],
  [
    'admit',
    '采购',
    '供应商证照和合同续签',
    '档案状态、证照日期与合同到期日分别核对。证照未登记时先找经办人确认。',
    'directory-status vendor-license permit certification partner-contract contracts',
  ],
  [
    'buy-contract',
    '采购',
    '采购合同审批到执行',
    '审核前的合同单独查看。合同额度、实际订单量和交付进度分步复核。',
    'pending-contract contracts contract-prices contract-balance order-transit',
  ],
  [
    'buy-price',
    '采购',
    '采购报价到调价',
    '核对计价单位、阶梯门槛和有效期，再追到成本组成、报价利润和采购税额。',
    'price-expiry tiers price-tax breakdown quote-margin purchase-tax',
  ],
  [
    'order',
    '采购',
    '请购到收料',
    '先看请购转单用时与关联量，再查订单变更和分批交期，最后复核实收与拒收。',
    'pr-delay pr-link order-lag po-revision po-schedule po-confirm receipt-quantity receipt-reject',
  ],
  [
    'settle',
    '采购',
    '采购入库到付款',
    '按入库、应付、核销和付款依次查看。同一批货可能分次入库和分期付款。',
    'inbound-gap inbound-unbilled ap-source ap-estimate ap-invoice ap-terms ap-application ap-actual',
  ],
  [
    'return-buy',
    '采购',
    '采购退料到退款',
    '退料申请、实际退料和退款可能跨期。按供应商和批号回看每个环节。',
    'return-request receipt-reject mrb-stock po-returns mrb-unbilled ap-return',
  ],
  [
    'pack',
    '采购',
    '包材申请到入库',
    '从自采包材清册筛查，核对申请提交标记、在途和入库差异。',
    'self-pack product-pack platform-package pack-process order-transit inbound-gap',
  ],
  [
    'listing',
    '商品与销售',
    '商品建档到上下架',
    '核对商品属性、储存和效期设置，查看检验文件、上架窗口及零售价格。',
    'assortment product-storage product-lot report-dates launch retail',
  ],
  [
    'supply',
    '商品与销售',
    '备货规则和可用库存',
    '从起订量与周转箱约束入手，核对库存上下限、预留、锁库和可用量。',
    'capacity product-pack product-limits stock-check stock-lock stock-sign',
  ],
  [
    'sell-price',
    '商品与销售',
    '客户报价到销售下单',
    '检查客户档案和地区，确认报价、价目、限价后查看实际订货与变更。',
    'directory-customer quotes sales-price minimum-price sales-book sales-revision',
  ],
  [
    'deliver',
    '商品与销售',
    '销售订单到发货出库',
    '查看订单带动的采购与调拨、要货日和通知进度，再核对批次效期与物流。',
    'sale-sourcing sales-schedule sales-notice delivery outgoing sales-fill expiry-dispatch tracking',
  ],
  [
    'sell-return',
    '商品与销售',
    '销售退回到退款',
    '订单可退量、通知、实际退货和应收关联分开看，最后核实收款退款单。',
    'sale-returns notice returns sales-return-gap returns-unbilled ar-refund',
  ],
  [
    'collect',
    '商品与销售',
    '销售出库到催收',
    '检查未关联应收、开票与核销，再按分期到期日定位待催收项。',
    'sales-collection sale-invoice sales-unbilled ar-customer ar-invoice ar-plan ar-collection ar-received',
  ],
  [
    'shops',
    '商品与销售',
    '店铺日常对账',
    '从订货、出库和退货看渠道规模，单列货补、应收、成本与实际回款。',
    'shop-order shop-outgoing shop-returns shop-ar shop-cost shop-cash',
  ],
  [
    'regions',
    '商品与销售',
    '区域和销售团队复盘',
    '按客户地区与销售组查看客户覆盖、订单规模、交付和实收。',
    'directory-customer regions sales-team sales-book sales-fill ar-received',
  ],
  [
    'stock',
    '仓库',
    '仓库收发和状态转换',
    '先确认仓库与货主，再核对出库申请、其他收发与转换前后记录。',
    'warehouse-location warehouse-map issue-plan misc-in misc-out conversion status-change',
  ],
  [
    'move',
    '仓库',
    '调拨与途损',
    '直接调拨和分步调拨分开核对。检查调出未关联、调入途损和批次有效期。',
    'transfer-apply direct transfer-out transfer-in transfer-lot',
  ],
  [
    'count',
    '仓库',
    '盘点到盈亏处理',
    '先按仓库和批次复核账实差额，再核对盘盈、盘亏的实际调整方向。',
    'stock-sign count-difference count-batches gain loss count-adjust',
  ],
  [
    'shipcost',
    '仓库',
    '渠道仓配和费用',
    '从渠道调入调出、其他收发和物流信息，核到仓配收付和费用承担。',
    'shop-moving warehouse-map tracking shop-carrier fund-expense',
  ],
  [
    'assemble',
    '生产与质量',
    '组装拆卸和物料清单',
    '先看物料清单的用量与有效期，再对照主件和子件的实际记录。',
    'bom-usage bom-expiry assemble components',
  ],
  [
    'outside',
    '生产与质量',
    '委外领退补到完工',
    '按委外订单和组件核对领料、退料、补料和报废，最后复核净领用及入库进度。',
    'sub-progress sub-plan sub-issue sub-return sub-add sub-scrap sub-material-flow sub-finish',
  ],
  [
    'factory',
    '生产与质量',
    '生产计划到入库',
    '依次查看用料缺口、领退补料和生产入库。先核实当前组织是否能读生产单据。',
    'production-orders prod-plan prod-issue prod-back prod-more prod-in',
  ],
  [
    'simple',
    '生产与质量',
    '简单生产收发',
    '领料、退料与入库使用不同单据，核对时要统一物料、仓库和单位。',
    'simple-issue simple-back simple-in stock-check',
  ],
  [
    'quality',
    '生产与质量',
    '来料检验和不合格处置',
    '从送检到允收拒收，按批次核实检验项目、缺陷和退料情况。',
    'inspect-time qualify reject test-items defects inspect-receive mrb-stock',
  ],
  [
    'lot',
    '生产与质量',
    '批次效期追溯',
    '按物料和批号复核生产日期、送检效期、库存和出库批次。',
    'product-lot production-date inspect-expiry stock-lot transfer-lot expiry-dispatch',
  ],
  [
    'tax',
    '财务',
    '进销项和价税复核',
    '先按原币查看采购来源及税费，再分别检查应付与应收的开票核销。',
    'source-coverage purchase-tax tax-chain ap-tax ap-invoice ar-invoice',
  ],
  [
    'due',
    '财务',
    '预付和分期付款',
    '订单预付、应付实际到期、分期未核销和申请未付按不同日期分别复核。',
    'po-advance ap-supplier ap-agreed ap-plan ap-terms ap-due payment-link',
  ],
  [
    'pay',
    '财务',
    '付款申请到实付',
    '从申请部门、审批回传和未付金额查到实付、付款单关联和款项用途。',
    'directory-dept ap-expense ap-application ding-approval ap-due ap-actual ding-payment payment-use',
  ],
  [
    'receive',
    '财务',
    '回款与核销',
    '区分应收发生额、收款源单、实收与核销进度，注意未分配的收款。',
    'ar-subject ar-collection receipt-link receipt-use ar-received ar-clearing cash-settlement',
  ],
  [
    'money',
    '财务',
    '资金流向和费用',
    '逐类查看收付、退款、手续费和费用科目，按币别看净流向与月度变化。',
    'ar-other ap-other fund-flow fund-month fund-fees fund-expense cash-settlement',
  ],
  [
    'journal',
    '财务',
    '月末凭证检查',
    '先核借贷平衡、附件及过账，再按账簿和本位币核对科目借方、贷方和净发生额。',
    'ledger-check ledger-files ledger-post ledger-debit ledger-credit ledger-net',
  ],
  [
    'sync',
    '业务协同',
    '商品、订单和仓库回传',
    '核对平台映射、订单和仓储单据的回传标记，再交叉检查仓库系统的记录。',
    'platform-directory platform-trade platform-stock warehouse-trade warehouse-stock',
  ],
  [
    'crm',
    '业务协同',
    '客户到物流与回款关联',
    '先看客户档案映射，再按发货、退货和收款核对外部关联信息。',
    'customer-platform mobile-logistics mobile-receipt tracking shop-cash',
  ],
] as const;

export const workflows = tasks.map(([id, team, title, note, ids]) => {
  const steps = ids.split(' ').map((key) => sceneById('biz-' + key)!);
  const terms = [team, title, note, ...steps.map(searchable)]
    .join(' ')
    .toLowerCase();
  return { id, team, title, note, steps, terms };
});
export type Workflow = (typeof workflows)[number];
export const workflowTeams = [...new Set(workflows.map((x) => x.team))];
export const workflowLink = (flow: Workflow, step = 0) =>
  scenarioPath(flow.steps[step]) + '&flow=' + flow.id;
export const workflowsFor = (scene: Scenario) =>
  workflows.filter((f) => f.steps.some((s) => s.id === scene.id));
export const findWorkflows = (team: string, q: string) =>
  workflows.filter(
    (f) =>
      (!team || team === f.team) && f.terms.includes(q.trim().toLowerCase()),
  );
