import { z } from 'zod';
import { normalizeArrivalDate } from '@/lib/businessDate';
import {
  draftSchema,
  code,
  uid,
  scenarios,
  type Row,
  type Draft,
} from './model';
import { partition } from './plan';
import type { OrderBatch } from '../orders/batches';
import type { OrderLine, BatchKind } from '../orders/types';

const digest = z.string().regex(/^[\da-f]{64}$/);
export const approvalSchema = z
  .object({ id: uid, space: uid, fingerprint: digest, author: uid })
  .strict();
export type Approval = z.infer<typeof approvalSchema>;
export const ticketSchema = z
  .object({
    version: z.literal(1),
    draft: draftSchema,
    org: uid,
    day: uid,
    billType: code,
    currencies: z
      .array(z.object({ currency: uid, erp: uid }).strict())
      .max(100),
    sources: z.array(z.array(z.number().int().nonnegative()).min(1)).min(1),
    overlaps: z
      .array(
        z
          .object({ summary: digest, count: z.number().int().positive() })
          .strict(),
      )
      .max(5000),
    checked: uid,
    review: z.boolean(),
    approval: approvalSchema.optional(),
    evidence: digest,
    fingerprint: digest,
    risks: z.array(z.string().max(4096)).max(100000),
    reference: z.array(z.number().finite().positive().nullable()),
  })
  .strict();
export type Ticket = z.infer<typeof ticketSchema>;
export function asLine(
  id: string,
  sheet: string,
  n: number,
  r: Row,
  kind: BatchKind,
): OrderLine {
  const base = {
    id: [id, sheet, n].join('/'),
    sourceRow: n,
    unit: r.unit,
    materialNumber: r.material,
    qty: Number(r.qty),
    supplier: r.supplier,
    purchaser: r.buyer,
    warehouse: r.warehouse,
  };
  const date = normalizeArrivalDate(r.due);
  if (kind === 'packaging')
    return { ...base, owner: r.owner, keeper: r.keeper, expectInDate: date };
  if (kind === 'subcontract')
    return { ...base, materialName: r.name, planFinishDate: date };
  return { ...base, arrivalDate: date };
}
export function splitTicket(
  d: Draft,
  batchId: string,
  sheet: string,
  kind: BatchKind,
) {
  const indexes = new Map(d.rows.map((r, i) => [r.id, i]));
  const sources: number[][] = [];
  const groups = partition(d).map((g) =>
    g.entries.map((e) => {
      sources.push(e.sources.map((r) => indexes.get(r.id)!));
      return asLine(batchId, sheet, sources.length, e.row, kind);
    }),
  );
  return { groups, sources };
}
export function ticketRow(ticket: Ticket, line: OrderLine) {
  const indexes = ticket.sources[line.sourceRow - 1];
  return { ...ticket.draft.rows[indexes[0]], qty: String(line.qty) };
}
// 快照从原始行重算，覆盖分组、数量、排除行、回执和原始分配关系。
export function validTicket(batch: OrderBatch) {
  const t = batch.center;
  if (!t) return !['purchase', 'request'].includes(batch.kind);
  if (
    t.fingerprint !== batch.digest ||
    t.draft.title !== batch.filename ||
    scenarios[t.draft.scenario][0] !== batch.sheet ||
    t.day !== batch.documentDate ||
    scenarios[t.draft.scenario][1] !== batch.kind ||
    batch.excluded.length ||
    t.reference.length !== t.draft.rows.length ||
    (t.review && !t.approval) ||
    (t.approval && t.fingerprint !== t.approval.fingerprint)
  )
    return false;
  const { groups, sources } = splitTicket(
    t.draft,
    batch.id,
    batch.sheet,
    batch.kind,
  );
  if (
    !groups.length ||
    sources.length !== batch.sourceRows ||
    groups.length !== batch.items.length ||
    JSON.stringify(t.sources) !== JSON.stringify(sources)
  )
    return false;
  return groups.every(
    (g, i) =>
      batch.items[i].id === batch.id + '-' + (i + 1) &&
      g.length === batch.items[i].lines.length &&
      g.every((line, j) => {
        const other = batch.items[i].lines[j];
        return (
          Object.keys(line).length === Object.keys(other).length &&
          Object.entries(line).every(
            ([k, v]) => v === other[k as keyof OrderLine],
          )
        );
      }),
  );
}
