import { z } from 'zod';
import { labRecord } from './labRecord';
const text = z.string().max(1000),
  code = z.string().max(256),
  day = z.string().max(10);
export const roles = [
  '通用',
  '采购员',
  '采购主管',
  '仓库人员',
  '财务人员',
  '质量人员',
  '销售人员',
  '管理层',
] as const;
export const states = [
  '待处理',
  '处理中',
  '待复核',
  '已关闭',
  '已重开',
] as const;
export const auditStates = [
  '已取全页',
  '业务待核',
  '未取到记录',
  '来源缺行',
  '读取不完整',
  '权限受限',
  '模块不可用',
  '字段待核',
  '读取失败',
  '报表相符',
  '报表有差异',
] as const;
const audit = z.object({
  id: code,
  at: code,
  window: code,
  rows: z.number().int().nonnegative(),
  issues: z.number().int().nonnegative(),
  state: z.enum(auditStates),
  note: text,
});
export type AuditStamp = z.infer<typeof audit>;
export const issueOrigin = z.object({
  type: z.enum(['手动', '预警', '跟单', '场景', '对账', '供方', '采购勾稽']),
  key: z.string().max(2048),
  title: text,
  bill: code.optional(),
  entry: code.optional(),
  scene: code.optional(),
  source: code.optional(),
  fingerprint: z.string().max(2048).optional(),
  org: code.optional(),
  vendor: code.optional(),
  evidence: text,
  day: day.optional(),
  demo: z.boolean().optional(),
});
export type Origin = z.infer<typeof issueOrigin>;
const caseEvent = z.object({
  at: code,
  actor: code,
  owner: code,
  due: day,
  note: text,
  state: z.enum(states),
  check: z.enum(['待核', '仍有异常', '已消除', '人工复核', '无法确认']),
  promise: day.optional(),
  remaining: z.number().finite().optional(),
});
export const issueSchema = issueOrigin.extend({
  id: code,
  events: z.array(caseEvent).min(1).max(500),
});
export type Case = z.infer<typeof issueSchema>;
export type CaseEvent = z.infer<typeof caseEvent>;
export const actions = [
  '准入申请',
  '准入通过',
  '准入驳回',
  '资质更新',
  '报价',
  '价格调整',
  '交付承诺',
  '到货记录',
  '不合格',
  '整改',
  '索赔',
  '退货',
  '补货',
  '扣款',
  '改善复核',
  '暂停合作',
] as const;
const amount = z.number().nonnegative().finite().max(1e14);
export const supplierEvent = z.object({
  id: code,
  vendor: code,
  name: code,
  date: day,
  kind: z.enum(actions),
  ref: code,
  details: text,
  item: code,
  spec: code,
  unit: code,
  qty: amount,
  price: amount,
  currency: code,
  until: day,
  owner: code,
  freight: amount,
  lead: z.number().int().min(0).max(730),
  alternative: code,
  reference: code,
  document: code,
  demo: z.boolean(),
  at: code,
});
export type VendorEvent = z.infer<typeof supplierEvent>;
const target = z.object({
  org: code,
  period: code,
  currency: code,
  goal: amount,
  basis: code.optional(),
});
export const managedFields = {
  labTemplates: z.array(labRecord).max(80).optional(),
  role: z.enum(roles).optional(),
  simple: z.boolean().optional(),
  desk: z
    .record(
      z.enum(roles),
      z.object({
        order: z.array(z.string().max(120)).max(20),
        hidden: z.array(z.string().max(120)).max(20),
        filter: z.enum(['全部', '待处理', '今天到期', '已逾期']),
      }),
    )
    .optional(),
  autoCase: z
    .object({
      owner: code,
      days: z.number().int().min(0).max(99),
      kinds: z.array(code).max(100),
    })
    .optional(),
  standardReports: z
    .array(
      z.object({
        id: code,
        form: code,
        scheme: code,
        org: code,
        from: code,
        to: code,
        columns: z.record(code, code),
      }),
    )
    .max(200)
    .optional(),
  cases: z.array(issueSchema).max(3000).optional(),
  supplierEvents: z.array(supplierEvent).max(5000).optional(),
  goals: z.array(target).max(200).optional(),
  audits: z.array(audit).max(600).optional(),
  availability: z
    .array(
      z.object({
        form: code,
        when: code,
        readable: z.boolean(),
        state: z.enum(['sample', 'empty', 'denied', 'unavailable']).optional(),
        blocked: z.array(code).max(200),
      }),
    )
    .max(160)
    .optional(),
  availableOnly: z.boolean().optional(),
};
