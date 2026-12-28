import { z } from 'zod';
import { businessDay, normalizeArrivalDate } from '@/lib/businessDate';
import type { BatchKind } from '../orders/types';

// 场景约束和目标表单独立。申请、退料、变更不能冒充采购订单。
export const scenarios = {
  purchase: [
    '普通采购订单',
    'purchase',
    'PUR_PurchaseOrder',
    '按供应商、组织、采购员、部门与结算币别创建采购订单',
  ],
  request: [
    '通用采购申请',
    'request',
    'PUR_Requisition',
    '带出建议供应商、申请部门、申请数量及含税估价',
  ],
  restock: [
    '库存补货采购',
    'request',
    'PUR_Requisition',
    '从库存试算或已复核的补货缺口发起，重新确认库存与在途',
  ],
  sales: [
    '销售缺货采购',
    'request',
    'PUR_Requisition',
    '关联未交销售分录，核实可用量和未交付余额',
  ],
  production: [
    '生产缺料采购',
    'request',
    'PUR_Requisition',
    '从用料清单子项未领量核实缺口，保留原分录',
  ],
  cycle: [
    '固定周期采购',
    'purchase',
    'PUR_PurchaseOrder',
    '按起始交期、间隔和次数生成分期明细',
  ],
  urgent: [
    '紧急采购',
    'purchase',
    'PUR_PurchaseOrder',
    '登记加急原因、责任人和承诺日期，优先跟进',
  ],
  contract: [
    '合同采购',
    'purchase',
    'PUR_PurchaseOrder',
    '匹配有效合同与剩余数量，记录合同编号和版本',
  ],
  shipment: [
    '分批交货采购',
    'purchase',
    'PUR_PurchaseOrder',
    '分配交期和数量，按日期拆单',
  ],
  allocation: [
    '多供应商分配采购',
    'purchase',
    'PUR_PurchaseOrder',
    '同一需求拆给多家供应商，保留分配记录',
  ],
  extra: [
    '委外补料申请',
    null,
    'SUB_FeedMtrl',
    '核对委外用料和补料原因，导出申请，不生成实发单',
  ],
  reship: [
    '售后补发采购',
    'request',
    'PUR_Requisition',
    '登记售后单号、补发原因和交期，带入采购申请',
  ],
  returns: [
    '采购退料申请',
    null,
    'PUR_MRAPP',
    '按原订单分录校验可退上限，登记退料原因',
  ],
  change: [
    '采购变更申请',
    null,
    'PUR_POChange',
    '比较原单数量、单价与交期，保留变更依据',
  ],
  transfer: [
    '库存调拨申请',
    null,
    'STK_TRANSFERAPPLY',
    '核对同组织调出可用量、仓库和目标库',
  ],
  packaging: [
    '包材下单',
    'packaging',
    'PRZG_RKSQD',
    '按货主、采购员和供应商生成入库申请',
  ],
  subcontract: [
    '委外下单',
    'subcontract',
    'SUB_SUBREQORDER',
    '按加工商和采购员生成委外订单',
  ],
  aftersale: [
    '售后包材下单',
    'aftersale',
    'PUR_Requisition',
    '带入售后需求，区分核实价格与临时估价',
  ],
} as const satisfies Record<
  string,
  readonly [string, BatchKind | null, string, string]
>;
export type Scenario = keyof typeof scenarios;
export const sceneKeys = Object.keys(scenarios) as Scenario[];
export const scenarioSchema = z.enum(sceneKeys as [Scenario, ...Scenario[]]);
export const fields = {
  material: '物料编码',
  name: '物料名称',
  spec: '规格',
  unit: '单位编码',
  qty: '数量',
  due: '交货日期',
  supplier: '供应商编码',
  buyer: '采购员',
  warehouse: '仓库',
  department: '部门',
  owner: '货主',
  keeper: '保管者',
  destination: '调入仓库',
  price: '单价',
  basis: '价格口径',
  tax: '税率(%)',
  currency: '币别',
  freight: '运费',
  priceSource: '价格来源',
  priceRef: '价格依据',
  from: '生效日期',
  until: '失效日期',
  priceNote: '定价说明',
  group: '物料分组',
  supplierItem: '供应商料号',
  assignee: '责任人',
  priority: '优先级',
  reason: '业务说明',
  ref: '来源单号',
  entry: '来源分录',
  minimum: '起订量',
  pack: '包装倍数',
  lead: '交期天数',
  usage: '日均耗用',
  safety: '安全库存',
  org: '组织内码',
  ownerType: '货主类型',
  keeperType: '保管者类型',
  originalQty: '原单数量',
  originalPrice: '原含税价',
  originalDate: '原交期',
  available: '已核缺口',
  deadline: '需求期限',
  remark: '备注',
} as const;
export type Field = keyof typeof fields;
export const fieldKeys = Object.keys(fields) as Field[];
export const code = z.string().max(256),
  note = z.string().max(2048),
  uid = z.string().min(1).max(256);
const stringFields = Object.fromEntries(
  fieldKeys.map((k) => [k, code]),
) as Record<Field, typeof code>;
export const priceSources = [
  '手工',
  '报价',
  '合同',
  '历史成交',
  '金蝶价目',
  '临时估价',
] as const;
export const priority = ['普通', '重要', '紧急'] as const;
export const options: Partial<Record<Field, readonly string[]>> = {
  basis: ['含税', '未税'],
  priority,
  priceSource: priceSources,
  ownerType: ['组织', '供应商', '客户'],
  keeperType: ['组织', '供应商', '客户'],
};
export const sources = [
  '手工',
  '粘贴',
  'Excel',
  '比价',
  '补货',
  '销售',
  '生产',
  '售后',
  '金蝶订单',
  '历史批次',
  '常用清单',
  '委外',
  '需求池',
  '扫码',
] as const;
export const originSchema = z
  .object({
    kind: z.enum(sources),
    file: code,
    sheet: code,
    row: z.number().int().positive(),
    ref: code.optional(),
    entry: code.optional(),
    date: code.optional(),
    max: z.number().positive().optional(),
    split: z
      .object({
        id: uid,
        qty: z.number().finite().positive(),
        material: code,
        unit: code,
        spec: code,
        warehouse: code,
        owner: code,
        org: code,
        limit: z.number().finite().nonnegative().optional(),
      })
      .strict()
      .optional(),
    group: note.optional(),
    horizon: code.optional(),
    inbound: z.number().finite().nonnegative().optional(),
    mode: z.enum(['常规', '加急', '合并']).optional(),
    stock: code.optional(),
    item: code.optional(),
    unit: code.optional(),
    spec: code.optional(),
    warehouse: code.optional(),
    org: code.optional(),
    owner: code.optional(),
  })
  .strict();
export type Origin = z.infer<typeof originSchema>;
export const allocationSchema = z
  .object({ id: uid, qty: z.number().positive(), origin: originSchema })
  .strict();
export const rowSchema = z
  .object({
    ...stringFields,
    id: uid,
    origin: originSchema,
    edited: z
      .array(z.enum(fieldKeys as [Field, ...Field[]]))
      .max(fieldKeys.length),
    issues: z.record(z.string(), code),
    demand: uid.optional(),
    freightId: uid.optional(),
    offerId: uid.optional(),
  })
  .strict();
export type Row = z.infer<typeof rowSchema>;
export const key = () => crypto.randomUUID();
export function row(
  values: Partial<Row> = {},
  kind: Origin['kind'] = '手工',
  index = 1,
): Row {
  return {
    ...(Object.fromEntries(fieldKeys.map((k) => [k, ''])) as Record<
      Field,
      string
    >),
    id: key(),
    origin: { kind, file: '', sheet: '', row: index },
    edited: [],
    issues: {},
    basis: '含税',
    priority: '普通',
    priceSource: '手工',
    ...values,
  };
}
export function dayText(v: unknown) {
  try {
    return normalizeArrivalDate(v).replaceAll('/', '-');
  } catch {
    return '';
  }
}
export const num = (s: string) =>
  /^\d+(?:\.\d+)?$/.test(s.trim()) && Number(s) <= 1e12 ? Number(s) : undefined;
export const round = (n: number) =>
  Math.round((n + Number.EPSILON) * 1e8) / 1e8;
export const money = (n: number) =>
  Math.round((n + Number.EPSILON) * 100) / 100;
export function shift(day: string, days: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export const dimensions = [
  'warehouse',
  'due',
  'buyer',
  'department',
  'owner',
  'currency',
  'ref',
  'priority',
  'material',
  'assignee',
] as const;
export const groupingSchema = z
  .object({
    fields: z.array(z.enum(dimensions)).max(dimensions.length),
    limit: z.number().int().min(1).max(200),
    merge: z.boolean(),
  })
  .strict();
export type Grouping = z.infer<typeof groupingSchema>;
export const defaultGrouping = (): Grouping => ({
  fields: [],
  limit: 100,
  merge: false,
});
export const editSchema = z
  .object({
    at: code,
    actor: code,
    description: code,
    row: code,
    field: code,
    before: code,
    after: code,
  })
  .strict();
export type Edit = z.infer<typeof editSchema>;
export const MAX_ROWS = 5000;
export const draftSchema = z
  .object({
    id: uid,
    title: code,
    scenario: scenarioSchema,
    created: code,
    updated: code,
    rows: z.array(rowSchema).max(MAX_ROWS),
    grouping: groupingSchema,
    comment: note,
    edits: z.array(editSchema).max(30000),
    rev: z.number().nonnegative().int(),
    period: z.number().int().min(1).max(365),
    count: z.number().int().min(1).max(52),
  })
  .strict();
export type Draft = z.infer<typeof draftSchema>;
export function draft(
  scenario: Scenario = 'purchase',
  rows: Row[] = [],
  title?: string,
): Draft {
  const now = new Date().toISOString();
  return {
    id: key(),
    title: title ?? scenarios[scenario][0] + ' · ' + businessDay(),
    scenario,
    created: now,
    updated: now,
    rows,
    grouping: defaultGrouping(),
    comment: '',
    edits: [],
    rev: 0,
    period: 7,
    count: 4,
  };
}
export const ruleSchema = z
  .object({
    id: uid,
    scenario: z.union([scenarioSchema, z.literal('')]),
    group: code,
    supplier: code,
    price: z.number().min(0).max(10000),
    qty: z.number().min(0).max(10000),
    days: z.number().int().min(0).max(365),
    quality: z.number().min(0).max(100),
  })
  .strict();
export type Rule = z.infer<typeof ruleSchema>;
export const defaultRule: Rule = {
  id: 'default',
  scenario: '',
  group: '',
  supplier: '',
  price: 10,
  qty: 50,
  days: 3,
  quality: 95,
};
const threshold = z.number().finite().nonnegative().max(1e14);
export const budgetSchema = z
  .object({
    id: uid,
    department: code,
    supplier: code,
    currency: uid,
    limit: threshold,
    review: threshold.optional(),
    period: z.enum(['单次', '月', '季', '年']).optional(),
    group: code.optional(),
    strict: z.boolean().optional(),
  })
  .strict();
export const offerSchema = z
  .object({
    id: uid,
    source: z.enum(['报价', '合同', '金蝶价目', '历史成交']),
    ref: uid,
    material: uid,
    spec: code,
    unit: uid,
    supplier: uid,
    currency: uid,
    from: code,
    until: code,
    minimum: threshold,
    maximum: threshold.optional(),
    price: threshold.positive(),
    basis: z.enum(['含税', '未税']),
    tax: threshold.max(100).optional(),
    freight: threshold,
    approved: z.boolean(),
    lead: threshold.optional(),
    capacity: threshold.optional(),
    ceiling: threshold.optional(),
    evidence: code.optional(),
  })
  .strict();
export type Offer = z.infer<typeof offerSchema>;
export const mappingSchema = z
  .object({ supplier: uid, supplierItem: uid, material: uid })
  .strict();
export const unitSchema = z
  .object({
    material: uid,
    from: uid,
    to: uid,
    ratio: threshold.positive(),
    ref: uid,
  })
  .strict();
export const currencySchema = z.object({ currency: uid, erp: uid }).strict();
const gridField = z.enum(fieldKeys as [Field, ...Field[]]);
export const gridLayout = z
  .object({
    order: z.array(gridField).max(fieldKeys.length),
    hidden: z.array(gridField).max(fieldKeys.length),
    sizes: z.record(gridField, z.number().int().min(92).max(460)),
    freeze: z.number().int().min(0).max(6),
  })
  .strict();
export type GridLayout = z.infer<typeof gridLayout>;
export const entryFields = [
  'unit',
  'warehouse',
  'buyer',
  'department',
  'supplier',
  'currency',
  'assignee',
  'destination',
  'remark',
] as const;
const entryRule = z
  .object({
    required: z.array(gridField).max(fieldKeys.length),
    defaults: z.record(z.enum(entryFields), code),
  })
  .strict();
export const settingsSchema = z
  .object({
    entryRules: z.record(scenarioSchema, entryRule).optional(),
    rules: z.array(ruleSchema).max(200),
    budgets: z.array(budgetSchema).max(200),
    releases: z
      .array(
        z
          .object({
            batch: uid,
            item: uid,
            id: uid,
            qty: threshold.positive(),
            reason: code,
            actor: code,
            at: uid,
            kind: z.enum(['已取消', '已关闭', '已退货', '已在金蝶关联']),
          })
          .strict(),
      )
      .max(20000)
      .optional(),
    offers: z.array(offerSchema).max(5000),
    mappings: z.array(mappingSchema).max(5000),
    conversions: z.array(unitSchema).max(2000),
    currencies: z.array(currencySchema).max(100),
    presets: z
      .array(z.object({ name: uid, grouping: groupingSchema }).strict())
      .max(100),
    allowProvisional: z.boolean(),
    requireReview: z.boolean(),
    reviewExceptions: z.boolean(),
    remindDays: z.number().int().min(0).max(90),
    staleDays: z.number().int().min(1).max(365),
    poType: code,
    reqType: code,
  })
  .strict();
export type Settings = z.infer<typeof settingsSchema>;
export const defaults = (): Settings => ({
  rules: [],
  budgets: [],
  offers: [],
  mappings: [],
  conversions: [],
  currencies: [],
  presets: [],
  allowProvisional: false,
  requireReview: false,
  reviewExceptions: false,
  remindDays: 3,
  staleDays: 7,
  poType: '',
  reqType: 'CGSQD01_SYS',
});
export const demandSchema = z
  .object({
    id: uid,
    scenario: scenarioSchema,
    row: rowSchema,
    at: code,
    closed: z.boolean(),
  })
  .strict();
export type Demand = z.infer<typeof demandSchema>;
export const versionsSchema = z
  .object({
    draft: draftSchema,
    versions: z.array(draftSchema).max(12),
    archived: z.boolean(),
    filed: z.boolean().optional(),
  })
  .strict();
export type Versions = z.infer<typeof versionsSchema>;
export const schemaV1 = z
  .object({
    version: z.literal(1),
    layouts: z.record(scenarioSchema, gridLayout).optional(),
    drafts: z.array(versionsSchema).max(100),
    lists: z.array(draftSchema).max(100),
    demand: z.array(demandSchema).max(10000),
    settings: settingsSchema,
    events: z.array(editSchema).max(1000),
    active: code,
  })
  .strict();
export type Workspace = z.infer<typeof schemaV1>;
export const emptyWorkspace = (): Workspace => ({
  version: 1,
  drafts: [],
  lists: [],
  demand: [],
  settings: defaults(),
  events: [],
  active: '',
});
export const isPriced = (v: Scenario) =>
  ['purchase', 'request', 'aftersale'].includes(scenarios[v][1] ?? '');
export const splitDate = (v: Scenario) => v === 'shipment' || v === 'cycle';
export const formatOrigin = (o: Origin) =>
  [o.kind, o.file, o.sheet, '第 ' + o.row + ' 行', o.ref, o.entry, o.mode]
    .filter(Boolean)
    .join(' / ');
export function visibleFields(scene: Scenario) {
  const head: Field[] = [
    'material',
    'qty',
    'unit',
    'due',
    ...(scene === 'transfer' ? [] : ['supplier' as const]),
    'warehouse',
  ];
  const special: Field[] =
    scene === 'transfer'
      ? ['destination', 'owner']
      : scene === 'packaging'
        ? ['owner', 'keeper', 'ownerType', 'keeperType']
        : scene === 'change'
          ? ['originalQty', 'originalPrice', 'originalDate']
          : ['sales', 'production', 'restock'].includes(scene)
            ? ['available', 'deadline']
            : [];
  const extra: Field[] = ['ref', 'entry', 'reason', 'assignee', 'priority'];
  const common: Field[] = [
    'buyer',
    'department',
    'name',
    'spec',
    'group',
    'supplierItem',
    'lead',
    'minimum',
    'pack',
    'safety',
    'usage',
    'org',
    'remark',
  ];
  const prices: Field[] =
    isPriced(scene) || scene === 'change'
      ? [
          'price',
          'basis',
          'tax',
          'currency',
          'freight',
          'priceSource',
          'priceRef',
          'from',
          'until',
          'priceNote',
        ]
      : [];
  return [
    ...new Set<Field>([
      ...head,
      ...special,
      ...(['returns', 'change', 'extra', 'reship', 'urgent'].includes(scene)
        ? extra
        : []),
      ...prices,
      ...common,
      ...extra,
    ]),
  ];
}
