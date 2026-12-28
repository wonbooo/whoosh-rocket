import { z } from 'zod';
import { policySchema, quotaSchema, factSchema } from './policy.mjs';
export const role = z.enum(['admin', 'manager', 'member', 'viewer']);
const key = z.string().trim().min(1).max(96);
const short = z.string().trim().max(256);
const label = short.min(1);
const note = z.string().trim().max(1000);
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const seat = z
  .object({
    name: z.string().trim().min(1).max(60),
    scope: digest,
    team: key,
    role,
  })
  .strict();
const id = z.string().uuid();
const version = z.number().int().nonnegative().max(2e9);
const due = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine(
    (v) =>
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
  );
const envelope = { scope: digest, space: id };
const revision = { id, version };
const style = z
  .object({
    palette: key,
    finish: key,
    animation: z.boolean().optional(),
    grid: z.boolean().optional(),
    labels: z.boolean().optional(),
  })
  .strict();
const lab = z
  .object({
    id: key,
    group: key,
    measure: key,
    partition: short,
    series: short,
    chart: key,
    style,
    limit: z.number().int().positive().max(200),
    period: key,
    start: due.optional(),
    end: due.optional(),
    horizon: z.number().int().positive().optional(),
    query: z.literal(''),
    source: short,
    category: z.literal(''),
    exact: z.literal(''),
    only: z.boolean(),
    filters: z.object({}).strict(),
    mode: key,
    other: key,
    otherMeasure: key,
    otherUnit: short,
    otherChart: key,
    drill: short,
  })
  .strict();
const ref = z
  .object({
    field: short,
    display: key,
    sum: z.boolean().optional(),
    groupByMonth: z.boolean().optional(),
  })
  .strict();
const filter = z
  .object({
    field: label,
    operator: key,
    value: z.string().max(1024),
    valueMode: key.optional(),
    valueLabel: short.optional(),
  })
  .strict();
const dataset = z
  .object({
    id: label,
    name: label,
    formId: short,
    dimension: ref,
    series: ref.nullable(),
    seriesCases: z.array(filter.extend({ label })).max(128),
    measure: ref,
    aggregation: key,
    followUp: key.optional(),
    columns: z.array(ref).max(256),
    filters: z.array(filter).max(128),
    limit: version,
    chartType: key,
    chartStyle: style.optional(),
    tableView: key.optional(),
  })
  .strict();
const layout = z
  .object({ x: version, y: version, w: version, h: version })
  .strict();
const widget = z
  .object({
    id: label,
    title: short,
    datasetId: label,
    chartType: key,
    sources: z.array(label).max(64),
    layout,
  })
  .strict();
const options = z
  .object({
    id: key,
    days: version.optional(),
    offset: z.number().int().optional(),
    period: key.optional(),
    start: due.optional(),
    end: due.optional(),
    text: short.optional(),
    buyer: short.optional(),
    scope: z.literal('current').optional(),
    strictlyAbove: z.boolean().optional(),
    threshold: z.number().finite().optional(),
    limit: version.optional(),
    basis: key.optional(),
  })
  .strict();
const scenario = z
  .object({
    id: key,
    period: key.optional(),
    start: due.optional(),
    end: due.optional(),
    horizon: version.optional(),
    group: key.optional(),
    measure: key.optional(),
    chart: key.optional(),
    style: style.optional(),
    table: key.optional(),
    only: z.boolean().optional(),
  })
  .strict();
const source = z
  .object({
    kind: z.enum(['live', 'scenario', 'excel']),
    options: z.union([scenario, options]).optional(),
  })
  .strict();
const pivot = z
  .object({
    left: source,
    right: source.optional(),
    keys: z.array(z.object({ left: label, right: label }).strict()).max(6),
    rows: z.array(label).max(4),
    columns: z.array(label).max(3),
    values: z
      .array(
        z
          .object({
            name: short,
            field: label,
            operation: key,
            other: short.optional(),
            target: z.number().optional(),
            warning: key.optional(),
            threshold: z.number().optional(),
          })
          .strict(),
      )
      .max(6),
    filter: z
      .object({ field: label, value: short, exact: z.boolean() })
      .strict()
      .optional(),
    date: short.optional(),
    grain: key.optional(),
    chart: key,
    showTotals: z.boolean(),
  })
  .strict();
const board = z
  .object({
    kind: z.literal('whoosh-board'),
    version: z.literal(1),
    name: label,
    scenario: scenario.optional(),
    insight: options.optional(),
    pivot: pivot.optional(),
    review: z.literal('supplier').optional(),
    widgets: z.array(widget).max(128),
    datasets: z.array(dataset).max(256),
    filters: z.array(filter).max(128),
  })
  .strict();
const body = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lab'), config: lab }).strict(),
  z.object({ kind: z.literal('dashboard'), config: board }).strict(),
]);
const orderFields = [
  'material',
  'name',
  'spec',
  'unit',
  'qty',
  'due',
  'supplier',
  'buyer',
  'warehouse',
  'department',
  'owner',
  'keeper',
  'destination',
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
  'group',
  'supplierItem',
  'assignee',
  'priority',
  'reason',
  'ref',
  'entry',
  'minimum',
  'pack',
  'lead',
  'usage',
  'safety',
  'org',
  'ownerType',
  'keeperType',
  'originalQty',
  'originalPrice',
  'originalDate',
  'available',
  'deadline',
  'remark',
];
const assignment = z
  .object({
    scene: key,
    fees: z.array(z.string().max(40)).max(5000).optional(),
    comment: z.string().max(2048),
    grouping: z
      .object({
        fields: z
          .array(
            z.enum([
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
            ]),
          )
          .max(10),
        limit: z.number().int().min(1).max(200),
        merge: z.boolean(),
      })
      .strict(),
    rows: z
      .array(
        z
          .object(
            Object.fromEntries(
              orderFields.map((k) => [k, z.string().max(256).optional()]),
            ),
          )
          .strict(),
      )
      .max(5000),
    summary: z.array(z.string().max(1000)).max(200),
  })
  .strict();
const cursor = version.optional();
const request = (operation, fields = {}, unbound = false) =>
  z
    .object({
      operation: z.literal(operation),
      ...(unbound ? { scope: digest, space: id.optional() } : envelope),
      ...fields,
    })
    .strict();
export const protocol = z.discriminatedUnion('operation', [
  request(
    'state',
    {
      since: cursor,
      page: cursor,
      lockPage: cursor,
      view: z.enum(['all', 'mine', 'open', 'review', 'done']).optional(),
    },
    true,
  ),
  request('policyList'),
  request('policySet', {
    member: id,
    version,
    policy: policySchema,
    note: note.min(1),
  }),
  request('quotaSet', {
    version,
    limits: z.array(quotaSchema).max(80),
    note: note.min(1),
  }),
  request('permit', {
    purpose: z.enum(['export', 'rules', 'restore', 'price', 'editPrice']),
  }),
  request('orderList', { page: cursor }),
  request('orderShare', {
    id,
    title: label,
    owner: id,
    category: z.enum(['review', 'draft', 'list', 'rule']),
    fingerprint: digest,
    body: assignment,
  }),
  request('orderRead', { id }),
  request('orderDecide', {
    ...revision,
    decision: z.enum(['approved', 'returned', 'withdrawn']),
    note: note.min(1),
  }),
  request('orderClaim', { id, fingerprint: digest, batch: id }),
  request('task', {
    ...revision,
    title: label,
    owner: id,
    due,
    status: z.enum(['open', 'active', 'review', 'done']),
    progress: z.number().int().min(0).max(100),
    note: note.min(1),
    source: digest.optional(),
  }),
  request('board', { ...revision, title: label, body }),
  request('open', revision),
  request('withdraw', revision),
  request('orderCoverage', {
    lines: z.array(digest).min(1).max(5000),
    batch: id.optional(),
  }),
  request('reserve', {
    policyVersion: z.number().int().nonnegative().optional(),
    quotaVersion: z.number().int().nonnegative().optional(),
    facts: z.array(factSchema).min(1).max(5000).optional(),
    approval: id.optional(),
    batch: id.optional(),
    lines: z.array(digest).max(5000).optional(),
    confirmed: z.array(digest).max(5000).optional(),
    reviewed: z
      .array(
        z
          .object({ summary: digest, count: z.number().int().positive() })
          .strict(),
      )
      .max(5000)
      .optional(),
    fingerprint: digest,
    attempt: id,
    kind: z.enum([
      'packaging',
      'subcontract',
      'aftersale',
      'purchase',
      'request',
    ]),
    action: z.enum(['create', 'submit', 'audit', 'push']),
  }),
  request('finish', {
    fingerprint: digest,
    attempt: id,
    status: z.enum(['done', 'failed', 'unknown']),
  }),
  request('resolve', {
    fingerprint: digest,
    attempt: id,
    status: z.enum(['done', 'failed']),
    note: note.min(6),
  }),
  request('history', {
    before: cursor,
    subject: z.string().max(96).optional(),
  }),
]);
