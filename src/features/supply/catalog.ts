// First sheet doubles as a portable interchange format. A missing optional
// quantity is never silently converted to a confirmed zero.
const sku = { item: '物料编码', spec: '规格|?', unit: '单位' };
const place = { org: '组织', owner: '货主', warehouse: '仓库' };
const source = { bill: '订单号', line: '分录编号' };
const zone = { ...place, ...sku };
const terms = { supplier: '供应商', currency: '币别' };
const contact = {
  assignee: '责任人',
  due: '截止日期|d',
  state: '进度|待处理/进行中/待复核/已完成',
  note: '处理记录|?',
};
const dated = { date: '日期|d' };
export const tables = {
  stock: {
    title: '库存底表',
    key: [
      'org',
      'owner',
      'warehouse',
      'item',
      'spec',
      'unit',
      'batch',
      'state',
    ],
    columns: {
      ...dated,
      ...zone,
      name: '物料名称|?',
      group: '物料分组|?',
      batch: '批号|?',
      state: '库存状态|可用/冻结/待检/隔离/不可用',
      qty: '账面数量|n',
      locked: '预留量|n',
      free: '可用数量|n',
      until: '有效期|d?',
      last: '末次出库日|d?',
      bought: '末次采购日|d?',
      currency: '币别',
      cost: '单位成本|n',
      safety: '基础安全量|n',
      lead: '采购周期天|i',
      min: '起订量|n',
      pack: '包装倍数|n',
      barcode: '条码|?',
      status: '物料状态|在售/新品/停售',
      rate: '计划日耗|n?',
      horizon: '在途核对至|d?',
      since: '耗用核对自|d?',
    },
  },
  usage: {
    title: '每日消耗',
    key: ['org', 'owner', 'warehouse', 'item', 'spec', 'unit', 'date', 'kind'],
    columns: {
      ...dated,
      ...zone,
      kind: '类型|销售/生产/其他',
      qty: '日消耗量|n',
      outlier: '异常日|否/是',
    },
  },
  demand: {
    title: '未交需求',
    key: ['org', 'bill', 'line', 'kind', 'item'],
    columns: {
      kind: '类型|销售/生产/备货',
      ...source,
      ...zone,
      due: '需求日期|d',
      qty: '剩余需求量|p',
      product: '适用产品|?',
      priority: '优先级|普通/重要/紧急',
    },
  },
  orders: {
    title: '采购执行',
    key: ['org', 'bill', 'line'],
    columns: {
      ...dated,
      ...source,
      ...zone,
      ...terms,
      buyer: '采购员',
      qty: '采购数量|p',
      price: '含税单价|p',
      due: '原交期|d',
      systemDue: '最近系统交期|d?',
      billAmount: '原单分录价税合计|n?',
      arrived: '实际到齐日|d?',
      stocked: '入库量|n',
      returned: '退料量|n',
      pending: '未入库量|n',
      status: '订单状态|执行中/已完成/已关闭/已取消/未审核',
      reference: '可比基准价|n?',
      contract: '合同编号|?',
      deadline: '合同到期日|d?',
      link: '需求单号|?',
      customer: '客户|?',
      paid: '预付余额|n?',
      advanceDate: '预付日期|d?',
      sale: '销售收入|n?',
    },
  },
  quotes: {
    title: '供应报价',
    key: [
      'enquiry',
      'round',
      'supplier',
      'item',
      'unit',
      'spec',
      'min',
      'currency',
    ],
    columns: {
      enquiry: '询价单号',
      round: '轮次|i',
      ...dated,
      until: '报价截止日|d',
      ...sku,
      ...terms,
      price: '含税单价|p',
      tax: '税率百分点|n',
      min: '起订量|n',
      max: '可供数量|p',
      pack: '包装倍数|n',
      freight: '运费|n',
      lead: '交期天数|i',
      quality: '合格率百分点|n?',
      reliable: '准时率百分点|n?',
      quota: '约定份额百分点|n?',
      contract: '合同编号|?',
      balance: '合同余额数量|n?',
      tier: '供方等级|主供/备选/普通',
      approved: '核准状态|待核/已核/停用',
    },
  },
  invitations: {
    title: '询价项目',
    key: ['enquiry', 'round', 'supplier', 'item', 'spec', 'unit'],
    columns: {
      enquiry: '询价单号',
      round: '轮次|i',
      ...dated,
      ...sku,
      ...terms,
      qty: '需求量|p',
      due: '希望交期|d',
      until: '回报截止日|d',
      contact: '联系人|?',
      note: '询价说明|?',
    },
  },
  promises: {
    title: '交期承诺',
    key: ['org', 'bill', 'line', 'date', 'revision'],
    columns: {
      org: '组织',
      ...source,
      ...dated,
      revision: '承诺序次|i',
      due: '承诺交期|d',
      reason: '承诺或延期原因',
      operator: '经办人',
    },
  },
  changes: {
    title: '订单变更',
    key: ['ref'],
    columns: {
      ref: '申请编号',
      org: '组织',
      ...source,
      ...dated,
      kind: '变更类型|数量/价格/交期/供应商/取消/分批/提前/延期',
      qty: '新数量|n?',
      price: '新含税价|n?',
      due: '新交期|d?',
      supplier: '新供应商|?',
      parts: '分批日期与数量|?',
      reason: '变更原因',
      applicant: '申请人',
    },
  },
  transfer: {
    title: '调拨路线',
    key: ['org', 'owner', 'from', 'to', 'unit'],
    columns: {
      org: '组织',
      owner: '货主',
      from: '调出仓库',
      to: '调入仓库',
      unit: '单位',
      days: '运输天数|i',
      currency: '币别',
      cost: '单位运费|n',
      fixed: '整批运费|n',
      limit: '容量上限|p?',
    },
  },
  substitutes: {
    title: '物料替代',
    key: [
      'item',
      'spec',
      'unit',
      'sub',
      'subSpec',
      'subUnit',
      'supplier',
      'product',
      'from',
    ],
    columns: {
      ...sku,
      sub: '替代物料编码',
      subSpec: '替代规格|?',
      subUnit: '替代单位',
      mode: '替代方式|单向/双向/临时',
      ratio: '每单位需要替代量|p',
      from: '生效日期|d',
      until: '截止日期|d',
      supplier: '限供应商|?',
      product: '限产品|?',
      technical: '技术确认|待核/通过/驳回',
      quality: '质量确认|待核/通过/驳回',
      ref: '审批依据',
    },
  },
  disposal: {
    title: '呆滞处理',
    key: ['ref'],
    columns: {
      ref: '任务编号',
      ...zone,
      reason: '呆滞原因',
      method: '处理方式|停采/减采/调拨/替代消耗/退供/折价/报废',
      qty: '计划处理数量|p',
      actual: '已处理数量|n',
      value: '释放金额|n',
      currency: '币别',
      ...contact,
    },
  },
  performance: {
    title: '供方考核',
    key: ['supplier', 'month', 'item'],
    columns: {
      supplier: '供应商',
      month: '月份|m',
      item: '物料编码',
      tested: '检验数量|n',
      good: '合格数量|n',
      defects: '连续不合格批次|i',
      service: '售后评分|n?',
      response: '响应评分|n?',
      credential: '资质到期日|d?',
      note: '考核依据',
    },
  },
  remedy: {
    title: '风险整改',
    key: ['ref'],
    columns: {
      ref: '任务编号',
      supplier: '供应商',
      item: '物料编码|?',
      risk: '风险或改善事项',
      before: '改善前得分|n?',
      after: '改善后得分|n?',
      ...contact,
    },
  },
  ledger: {
    title: '内部发生明细',
    key: ['org', 'doc', 'entry', 'kind'],
    columns: {
      org: '组织',
      ...dated,
      ...terms,
      ...source,
      doc: '凭证单号',
      entry: '凭证分录',
      kind: '类型|入库/退货/折让/扣款/补差增加/补差减少/发票/红票/付款/退款/应付/冲减',
      ...sku,
      qty: '数量|n',
      price: '含税单价|n',
      amount: '价税合计|n',
      tax: '税额|n',
      due: '付款到期日|d?',
      remark: '备注|?',
    },
  },
  statement: {
    title: '供应商回单',
    key: [],
    columns: {
      org: '组织',
      ...dated,
      ...terms,
      ...source,
      doc: '凭证单号',
      entry: '凭证分录',
      kind: '类型|入库/退货/折让/扣款/补差增加/补差减少/发票/红票/付款/退款/应付/冲减',
      ...sku,
      qty: '数量|n',
      price: '含税单价|n',
      amount: '价税合计|n',
      tax: '税额|n',
      due: '付款到期日|d?',
      remark: '备注|?',
    },
  },
  cases: {
    title: '对账差异处理',
    key: ['ref'],
    columns: {
      ref: '跟进编号',
      month: '月份|m',
      supplier: '供应商',
      doc: '凭证单号',
      difference: '差异内容',
      ...contact,
    },
  },
  knowledge: {
    title: '采购知识库',
    key: ['ref'],
    columns: {
      ref: '条目编号',
      topic: '类别|物料要求/供方要求/历史问题/操作经验/质量标准',
      item: '物料编码|?',
      supplier: '供应商|?',
      title: '标题',
      content: '操作说明',
      tags: '关键词|?',
      author: '整理人',
      ...dated,
    },
  },
  targets: {
    title: '采购员目标',
    key: ['buyer', 'month', 'currency'],
    columns: {
      buyer: '采购员',
      month: '月份|m',
      currency: '币别',
      budget: '目标采购额|n',
      saving: '目标节省额|n',
      rate: '目标准时率百分点|n',
    },
  },
  balances: {
    title: '月末对照',
    key: ['org', 'month', 'currency', 'category', 'subject', 'unit'],
    columns: {
      org: '组织',
      month: '月份|m',
      currency: '币别',
      category: '项目|库存/应收/应付/缺货/毛利',
      subject: '物料或往来单位',
      unit: '单位',
      qty: '数量|n',
      amount: '金额|n',
      ref: '报表行标识',
    },
  },
  standards: {
    title: '独立指标对照',
    key: ['org', 'month', 'currency', 'metric'],
    columns: {
      org: '组织',
      month: '月份|m',
      currency: '币别',
      metric: '指标名称',
      amount: '标准金额|s',
      ref: '独立报表及筛选依据',
      reviewer: '核对人',
      date: '核对日期|d',
    },
  },
  accounts: {
    title: '账套汇总快照',
    key: ['account', 'org', 'month', 'currency'],
    columns: {
      account: '授权账套别名',
      org: '组织',
      month: '月份|m',
      currency: '币别',
      spend: '采购金额|n',
      net: '净入库额|n',
      sales: '销售额|n',
      inventory: '库存金额|n',
      paid: '实付金额|n',
      ref: '授权及来源依据',
      ...dated,
    },
  },
  print: {
    title: '供应商打印模板',
    key: ['supplier'],
    columns: {
      supplier: '供应商',
      company: '公司抬头',
      title: '单据标题',
      terms: '交易条款',
      sign: '签字栏',
      footer: '页脚|?',
      color: '主题色|蓝色/绿色/灰色',
      fields: '列顺序|?',
      logo: '标志附件编号|?',
    },
  },
  watch: {
    title: '变动订阅',
    key: ['topic', 'key', 'org'],
    columns: {
      topic: '关注内容|物料库存/采购价格/订单状态/报价',
      key: '物料或订单号',
      org: '组织',
      threshold: '变化阈值|n',
      note: '用途|?',
    },
  },
} as const;
export type Topic = keyof typeof tables;
export type Field<T extends Topic> = keyof (typeof tables)[T]['columns'] &
  string;
type Value<D> = D extends string
  ? D extends `${string}|${'i' | 'n' | 'p' | 's'}`
    ? number
    : D extends `${string}|${'i' | 'n' | 'p' | 's'}?`
      ? number | undefined
      : string
  : never;
export type Data<T extends Topic> = {
  [K in Field<T>]: Value<(typeof tables)[T]['columns'][K]>;
};
export type Stamp = { id: string; at: string; by: string; origin: string };
export type Entry<T extends Topic> = Data<T> & Stamp;
export type Tables = { [K in Topic]: Entry<K>[] };
export const keys = Object.keys(tables) as Topic[];
export function columns<T extends Topic>(topic: T) {
  return Object.entries(tables[topic].columns).map(([k, t]) => {
    const [title, tag = ''] = t.split('|'),
      type = tag.replace('?', '');
    const choices = type.includes('/') ? type.split('/') : undefined;
    return {
      key: k as Field<T>,
      title,
      type,
      required: !tag.includes('?'),
      choices,
      numeric: ['n', 'p', 'i', 's'].includes(type),
    };
  });
}
export const stockKey = (
  v: Pick<
    Data<'stock'>,
    'org' | 'owner' | 'warehouse' | 'item' | 'spec' | 'unit'
  >,
) => JSON.stringify([v.org, v.owner, v.warehouse, v.item, v.spec, v.unit]);
export const skuKey = (v: Pick<Data<'stock'>, 'item' | 'spec' | 'unit'>) =>
  JSON.stringify([v.item, v.spec, v.unit]);
export const orderKey = (v: Pick<Data<'orders'>, 'org' | 'bill' | 'line'>) =>
  JSON.stringify([v.org, v.bill, v.line]);
