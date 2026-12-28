import { z } from 'zod';
import { unpackOrder } from '../procurement/storage';
import { ticketSchema, validTicket } from '../procurement/ticket';
import { normalizeArrivalDate } from '@/lib/businessDate';
import { groupKey, orderDate } from './types';
import type { OrderBatch } from './batches';

const text = z.string();
const required = text.min(1);
const index = z.number().int().positive();
const action = z.enum(['create', 'submit', 'audit', 'push']);
const status = z.enum(['ready', 'sending', 'failed', 'unknown', 'done']);
const bill = z
  .object({
    key: text,
    billNo: text,
    billId: text,
    supplier: text,
  })
  .strict()
  .refine((v) => !!(v.billNo || v.billId));
const line = z
  .object({
    id: required,
    sourceRow: index,
    materialNumber: required,
    qty: z.number().finite().positive(),
    supplier: required,
    purchaser: text,
    warehouse: text,
    unit: text,
    materialName: text.optional(),
    owner: required.optional(),
    keeper: text.optional(),
    arrivalDate: required.optional(),
    planFinishDate: required.optional(),
    expectInDate: required.optional(),
  })
  .strict();
const schema = z
  .object({
    id: required,
    scope: required,
    kind: z.enum([
      'packaging',
      'subcontract',
      'aftersale',
      'purchase',
      'request',
    ]),
    center: ticketSchema.optional(),
    operator: text,
    createdAt: text.datetime(),
    documentDate: text.regex(/^\d{4}-\d{2}-\d{2}$/),
    filename: text,
    digest: text,
    sheet: required,
    corrections: z.array(
      z
        .object({ row: index, before: text, after: text, operator: text })
        .strict(),
    ),
    sourceRows: index.max(50000),
    excluded: z.array(line),
    items: z
      .array(
        z
          .object({
            id: required,
            stage: z.enum(['new', 'created', 'submitted', 'audited', 'pushed']),
            status: z.union([status, z.literal('replanned')]),
            replan: z
              .object({
                id: z.string().uuid(),
                at: text.datetime(),
                actor: required,
                reason: required.max(2048),
              })
              .strict()
              .optional(),
            action,
            lines: z.array(line).min(1),
            bills: z.array(bill).max(1),
            candidates: z.array(bill).optional(),
            targetBills: z.array(required).optional(),
            entries: z.array(required).optional(),
            verified: z.boolean().optional(),
            message: text,
            attempts: z.array(
              z
                .object({
                  id: required,
                  at: text.datetime(),
                  finishedAt: text.datetime().optional(),
                  action,
                  result: status,
                  message: text.optional(),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

// 仅信任本版本能完整读取并逐行对上的快照。保留原字段次序，用于原文比较和原子写回。
export function decodeBatch(raw: string) {
  const invalid = () => {
    throw new Error('批次记录不完整或版本不支持');
  };
  const batch: OrderBatch = JSON.parse(unpackOrder(raw));
  if (!schema.safeParse(batch).success) invalid();
  normalizeArrivalDate(batch.documentDate);
  if (!validTicket(batch)) invalid();
  const groups = new Set<string>();
  const sources = new Set<number>();
  const ids = new Set<string>();
  for (const item of batch.items) {
    const key = groupKey(item.lines[0]);
    if (
      (!batch.center && groups.has(key)) ||
      (batch.center && item.verified && !item.entries) ||
      (item.entries &&
        (item.entries.length !== item.lines.length ||
          new Set(item.entries).size !== item.lines.length)) ||
      ids.has(item.id) ||
      item.lines.some((v) => groupKey(v) !== key)
    )
      invalid();
    groups.add(key);
    ids.add(item.id);
    const fresh = item.stage === 'new';
    if (
      fresh !== (item.bills.length === 0) ||
      (item.status === 'replanned') !== !!item.replan ||
      (!!item.replan && (!fresh || !batch.center || item.candidates?.length)) ||
      (fresh &&
        (item.verified ||
          item.action !== 'create' ||
          item.status === 'done')) ||
      (!fresh && item.status === 'ready') ||
      (item.status === 'ready' && item.attempts.length) ||
      (item.stage === 'pushed' &&
        (!item.targetBills?.length || batch.kind !== 'subcontract')) ||
      item.bills.some((b) => b.supplier !== item.lines[0].supplier)
    )
      invalid();
  }
  for (const row of batch.items
    .flatMap((i) => i.lines)
    .concat(batch.excluded)) {
    if (
      sources.has(row.sourceRow) ||
      row.id !== [batch.id, batch.sheet, row.sourceRow].join('/')
    )
      invalid();
    if (
      'owner' in row !== (batch.kind === 'packaging') ||
      'expectInDate' in row !== (batch.kind === 'packaging') ||
      'keeper' in row !== (batch.kind === 'packaging') ||
      'planFinishDate' in row !== (batch.kind === 'subcontract') ||
      'materialName' in row !== (batch.kind === 'subcontract') ||
      'arrivalDate' in row !==
        ['aftersale', 'purchase', 'request'].includes(batch.kind)
    )
      invalid();
    if (normalizeArrivalDate(orderDate(row)) !== orderDate(row)) invalid();
    sources.add(row.sourceRow);
  }
  if (sources.size !== batch.sourceRows) invalid();
  return batch;
}
