import { z } from 'zod';
export const subjects = [
  'arrivals',
  'spend',
  'prices',
  'returns',
  'variance',
  'quality',
  'claims',
  'batches',
  'stock',
  'sales',
  'subcontract',
  'payable',
  'packages',
  'requests',
  'receipts',
  'expiry',
  'receivable',
  'feeding',
] as const;
export type Subject = (typeof subjects)[number];
export const periods = [
  'today',
  'week',
  'month',
  'quarter',
  'half',
  'year',
  'custom',
] as const;
export const periodNames = {
  today: '今天',
  week: '本周',
  month: '本月',
  quarter: '本季',
  half: '近 6 个月',
  year: '本年',
  custom: '自选日期',
};
export const insightSchema = z.object({
  id: z.enum(subjects),
  days: z.number().int().min(1).max(365).optional(),
  offset: z.number().int().min(-365).max(365).optional(),
  period: z.enum(periods).optional(),
  start: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
  end: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
  text: z.string().max(128).optional(),
  buyer: z.string().max(128).optional(),
  scope: z.enum(['current', 'all']).optional(),
  strictlyAbove: z.boolean().optional(),
  threshold: z.number().finite().min(0).max(100000000000).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  basis: z
    .enum([
      'amount',
      'count',
      'change',
      'impact',
      'book',
      'delay',
      'pending',
      'overdue',
      'all',
    ])
    .optional(),
});
export type InsightSettings = z.infer<typeof insightSchema>;
type Definition = {
  name: string;
  category: string;
  role: string;
  description: string;
  source: string;
  cadence: 'past' | 'future' | 'live' | 'month';
  rule: string;
  trend: string;
};
export const catalog: Record<Subject, Definition> = {
  arrivals: {
    name: '未来 7 天到货日历',
    category: '采购分析',
    role: '采购跟单',
    source: '采购订单',
    cadence: 'future',
    description: '按交期看剩余收料量，分供应商生成跟单草稿。',
    rule: '仅已审核、未作废且单头和分录有效的采购行。按交货日期统计，剩余收料量大于零。',
    trend: '交期分布',
  },
  spend: {
    name: '采购支出与集中度',
    category: '采购分析',
    role: '采购主管',
    source: '采购订单',
    cadence: 'past',
    description: '前五供应商占比、月度支出和期间内的单一供方物料。',
    rule: '含税金额按下单日和分录计算，按组织、币别隔离。单一供方指期间内该物料、规格和单位只有一家实际成交。',
    trend: '月度采购额',
  },
  prices: {
    name: '同品涨价追踪',
    category: '采购分析',
    role: '采购定价',
    source: '采购订单',
    cadence: 'past',
    description: '对比本期和历史加权价格，按涨幅或价差贡献排序。',
    rule: '最近采购月与所选期内此前的含税加权价比较。组织、供应商、物料、规格、单位和币别必须一致。价差按最近采购月数量估算。',
    trend: '可比项价差',
  },
  returns: {
    name: '退料复发清单',
    category: '质量与售后',
    role: '品质管理',
    source: '采购退料单',
    cadence: 'past',
    description: '从供应商与物料交叉表定位复发退料，核查原单。',
    rule: '按退料日，同组织、供应商、物料、单位内按退料单内码去重，复发提示不代表质量责任。',
    trend: '逐月退料单数',
  },
  variance: {
    name: '收料入库差异',
    category: '采购分析',
    role: '采购与仓库',
    source: '采购订单',
    cadence: 'past',
    description: '定位收料待入库、反向差异与退料，沿采购分录核对。',
    rule: '按采购日选择原单。累计收料量减累计入库量，分单位显示。差额只作对账，不能直接当库存。',
    trend: '有差异的分录',
  },
  quality: {
    name: '来料质量波动',
    category: '质量与售后',
    role: '品质管理',
    source: '检验单',
    cadence: 'past',
    description: '按检验日看合格率、已检样本、连续异常和不合格物料。',
    rule: '合格数量合计除以已检数量合计，按组织和单位核对。无样本月份中断连续计数。',
    trend: '已检数量合格率',
  },
  claims: {
    name: '售后赔付与未结',
    category: '质量与售后',
    role: '售后专员',
    source: '本机售后月表',
    cadence: 'month',
    description: '对照厂家和我司赔付，定位重复问题和未结事项。',
    rule: '按月表登记月份统计，金额单位为元，空白保留。厂家名按月表原值，未导入月份不补零。',
    trend: '月度客诉记录',
  },
  batches: {
    name: '下单批次效率分析',
    category: '采购分析',
    role: '下单专员',
    source: '本机批次记录',
    cadence: 'past',
    description: '按类型和阶段核对失败、待核实、重试次数和用时。',
    rule: '按批次创建日统计。每个分单组只计一次，同操作的额外尝试记作重试，结果不明需人工核实。',
    trend: '月度分单组数',
  },
  stock: {
    name: '库存补货预警',
    category: '库存管理',
    role: '仓库管理',
    source: '即时库存',
    cadence: 'live',
    description: '核对基本库存、预留、系统可用量与安全量，按库存状态追溯差异。',
    rule: '按组织、货主、仓库、物料和基本单位分组。默认核对系统可用量与账面减预留，不一致时暂停估算。可切换到未预留账面量试算，未扣除在途、质检或其他限制。',
    trend: '低库存分组',
  },
  sales: {
    name: '销售交付缺口',
    category: '销售分析',
    role: '销售跟单',
    source: '销售订单',
    cadence: 'future',
    description: '按客户查看待发数量、未来交付计划与逾期清单。',
    rule: '按销售订单要货日期归组，采用销售单位的剩余未出数量。排除关闭、冻结及终止行。出库与退货另按来源分录核对。',
    trend: '待发交期',
  },
  subcontract: {
    name: '委外进度跟踪',
    category: '委外管理',
    role: '委外跟单',
    source: '委外订单',
    cadence: 'future',
    description: '按计划完工日查看业务状态、完工日、已入库与未入库。',
    rule: '按委外分录状态识别生产进度，排除结案和结算。未入库量单列，已完工待入库不计为生产逾期。',
    trend: '计划完工日',
  },
  payable: {
    name: '应付到期日历',
    category: '财务分析',
    role: '采购财务',
    source: '应付单 / 付款计划',
    cadence: 'future',
    description: '按结算组织、供应商和币别核对未来资金需求及已逾期应付。',
    rule: '按付款计划分期取到期日与正的未核销余额，以本期应付减已核销交叉核对。按组织和币别分列，不抵扣负项。',
    trend: '应付到期分布',
  },
  packages: {
    name: '包材申请待入库',
    category: '采购跟单',
    role: '包材采购',
    source: '包材入库申请单',
    cadence: 'future',
    description:
      '按供应商、收货仓库和预计入库日追踪包材申请，核对入库中和未入库量。',
    rule: '读取已审核、未关闭且未入库量为正的申请分录。申请量减已入库量与来源未入库量对照，入库中单列。聚水潭提交标记仅供核对。',
    trend: '预计入库日',
  },
  requests: {
    name: '采购申请未转单',
    category: '采购跟单',
    role: '采购计划',
    source: '采购申请单',
    cadence: 'future',
    description: '找出尚未转完的采购申请，核对申请量、订单量和订单关联量。',
    rule: '按申请组织和到货日归组，排除关闭或终止的行。按金蝶剩余数量显示缺口，关联量和订单量不同的行需核对。',
    trend: '申请到货日',
  },
  receipts: {
    name: '收料通知待入库',
    category: '库存管理',
    role: '收料员',
    source: '收料通知单',
    cadence: 'past',
    description: '从收料单核对实收与入库的差额、滞留天数、拒收和退料。',
    rule: '按收料日期查看已审核、未关闭的分录。实收减入库为正才列入。拒收量和退料量单列，差额需对照实际单据。',
    trend: '收料单月份',
  },
  expiry: {
    name: '批次效期预警',
    category: '库存管理',
    role: '仓库管理',
    source: '即时库存 · 批号与效期',
    cadence: 'future',
    description: '按仓库、物料和批号定位过期、临期库存，按基本单位核对账面量。',
    rule: '仅列出有有效期且账面库存为正的记录。按有效期至判断，早于今天算已过期，今天单列。仓位和库存状态可能使一个批号对应多条记录。',
    trend: '批次有效期',
  },
  receivable: {
    name: '应收到期日历',
    category: '财务分析',
    role: '销售财务',
    source: '应收单 / 收款计划',
    cadence: 'future',
    description: '按客户查看逾期应收和未来 7 天、30 天的回款计划。',
    rule: '按收款计划分期的到期日统计正的未核销余额，以分期应收减已核销校验。按组织和币别分列，不抵扣负项。',
    trend: '应收到期分布',
  },
  feeding: {
    name: '委外领料跟踪',
    category: '委外管理',
    role: '委外跟单',
    source: '委外订单 · 领料状态',
    cadence: 'future',
    description: '区分未领、部分领料、全部领料和超额领料的未完工订单。',
    rule: '按计划完工日期查看尚未完工的委外订单。领补套数与成品数量分别显示。点击委外单号核对关联领料、退料及入库。',
    trend: '计划完工日',
  },
};
export function defaultSettings(id: Subject): InsightSettings {
  const future = catalog[id].cadence === 'future';
  return {
    id,
    scope: 'current',
    ...(future
      ? {
          days: id === 'arrivals' ? 7 : 30,
          basis: id === 'arrivals' ? 'pending' : 'all',
        }
      : {}),
    ...(id === 'prices'
      ? { basis: 'change', threshold: 8 }
      : id === 'returns'
        ? { threshold: 2 }
        : id === 'quality'
          ? { threshold: 90 }
          : id === 'spend'
            ? { threshold: 80 }
            : {}),
  };
}
export function insightTitle(o: InsightSettings) {
  if (o.id !== 'arrivals') return catalog[o.id].name;
  if (o.period === 'custom') return '到货日历';
  if (o.basis === 'overdue') return '逾期到货清单';
  if (o.basis === 'all') return '到货日历（含历史逾期）';
  if (o.days === 1)
    return (
      (o.offset === 1 ? '明天' : o.offset ? '指定日' : '今天') + '到货日历'
    );
  return '未来 ' + (o.days ?? 7) + ' 天到货日历';
}
export function insightId(id: string): Subject | undefined {
  return subjects.find((s) => s === id);
}
export const templates = subjects.map((id) => ({
  id,
  ...catalog[id],
  insight: defaultSettings(id),
  build: () => ({ datasets: [] }),
}));
