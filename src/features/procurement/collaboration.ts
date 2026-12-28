import { z } from 'zod';
import { sendTeam, useTeam, teamDigest } from '../team/client';
import {
  draft,
  fields,
  fieldKeys,
  groupingSchema,
  key,
  row,
  scenarioSchema,
  scenarios,
  type Draft,
  type Field,
  type Row,
} from './model';
import type { Approval } from './ticket';
import { riskNotes } from './riskNotes';
import { groupingName } from './drafts';
import type { Inspection } from './risk';
export const categories = {
  review: '申请复核',
  draft: '指派草稿',
  list: '共享清单',
  rule: '共享分单规则',
};
export const statuses = {
  pending: '待复核',
  approved: '已通过',
  returned: '已退回',
  withdrawn: '已撤回',
  claimed: '已关联批次',
  shared: '已分享',
};
const id = z.string().uuid();
const infoSchema = z.object({
  id,
  title: z.string(),
  author: id,
  owner: id,
  version: z.number().int().positive(),
  at: z.string(),
  category: z.enum(['review', 'draft', 'list', 'rule']),
  status: z.enum([
    'pending',
    'approved',
    'returned',
    'withdrawn',
    'claimed',
    'shared',
  ]),
  claim: id.nullable(),
  note: z.string(),
  fingerprint: z.string().length(64),
});
export type Info = z.infer<typeof infoSchema>;
const bodySchema = z
  .object({
    scene: scenarioSchema,
    grouping: groupingSchema,
    comment: z.string().max(2048),
    rows: z
      .array(
        z.record(z.enum(fieldKeys as [Field, ...Field[]]), z.string().max(256)),
      )
      .max(5000),
    summary: z.array(z.string().max(1000)).max(200),
    fees: z.array(z.string().max(40)).max(5000).optional(),
  })
  .strict();
export type ReviewBody = z.infer<typeof bodySchema>;
const list = z.object({
  count: z.number(),
  page: z.number(),
  pageSize: z.number().positive(),
  rows: z.array(infoSchema),
});
export type Shares = z.infer<typeof list>;
export async function listShares(page = 0) {
  return list.parse(await sendTeam('orderList', { page }));
}
export async function openShare(id: string) {
  return z
    .object({ info: infoSchema, body: bodySchema })
    .parse(await sendTeam('orderRead', { id }));
}
export async function decideShare(
  info: Info,
  decision: 'approved' | 'returned' | 'withdrawn',
  note: string,
) {
  if (!note.trim()) throw new Error('请填写复核意见');
  return infoSchema.parse(
    await sendTeam('orderDecide', {
      id: info.id,
      version: info.version,
      decision,
      note: note.trim(),
    }),
  );
}
export function reviewBody(
  d: Draft,
  category: Info['category'],
  check?: Inspection,
): ReviewBody {
  const summary = [scenarios[d.scenario][0], groupingName(d.grouping)];
  if (check && category === 'review') {
    summary.push(check.identity, ...check.currencyRefs);
    summary.push(
      '共 ' + check.plan.length + ' 单，需确认 ' + check.confirm.length + ' 项',
    );
    for (const g of check.totals.amounts)
      summary.push(
        [
          g.supplier,
          g.department,
          g.currency,
          '含税含运 ' + g.total,
          '未计价 ' + g.unpriced,
        ]
          .filter(Boolean)
          .join(' / '),
      );
    summary.push(...riskNotes(d, check.confirm));
  }
  const rows =
    category === 'rule'
      ? []
      : d.rows.map((r) =>
          Object.fromEntries(
            fieldKeys
              .filter((k) => !!r[k])
              .map((k) => [
                k,
                k === 'currency' && category === 'review'
                  ? (check?.currencyAliases.get(r[k]) ?? r[k])
                  : r[k],
              ]),
          ),
        );
  if (summary.length > 200)
    throw new Error('复核摘要超过 200 项，请拆分后申请');
  const groups = new Map<string, string>();
  const fees =
    category === 'review' && d.rows.some((r) => r.freightId)
      ? d.rows.map((r) => {
          if (!r.freightId) return '';
          if (!groups.has(r.freightId))
            groups.set(r.freightId, String(groups.size + 1));
          return groups.get(r.freightId)!;
        })
      : undefined;
  return bodySchema.parse({
    ...(fees ? { fees } : {}),
    scene: d.scenario,
    grouping: d.grouping,
    rows,
    summary,
    comment: category === 'rule' ? '' : d.comment,
  });
}
export async function shareDraft(
  d: Draft,
  category: Info['category'],
  owner: string,
  fingerprint?: string,
  check?: Inspection,
) {
  const body = reviewBody(d, category, check);
  if (category === 'review' && (!fingerprint || !check || check.blocked.length))
    throw new Error('请先完成在线预检并排除阻止项');
  if (!owner || !d.title.trim()) throw new Error('请填写名称和接收人');
  return infoSchema.parse(
    await sendTeam('orderShare', {
      id: key(),
      title: d.title,
      category,
      owner,
      body,
      fingerprint: fingerprint ?? (await teamDigest(JSON.stringify(body))),
    }),
  );
}
export function importShare(title: string, body: ReviewBody) {
  const d = draft(
    body.scene,
    body.rows.map((v, i) =>
      row({
        ...v,
        origin: { kind: '常用清单', file: title, sheet: '团队', row: i + 1 },
      }),
    ),
    title,
  );
  return { ...d, grouping: body.grouping, comment: body.comment };
}
export function approvalFor(info: Info): Approval {
  const data = useTeam.getState().data;
  if (
    !data ||
    data.me.id !== info.author ||
    info.status !== 'approved' ||
    info.category !== 'review'
  )
    throw new Error('只能使用本人发起且已通过的复核');
  return {
    id: info.id,
    author: info.author,
    space: data.space,
    fingerprint: info.fingerprint,
  };
}
export async function claimApproval(
  approval: Approval,
  batch: string,
  fingerprint: string,
) {
  const data = useTeam.getState().data;
  if (
    !data ||
    data.space !== approval.space ||
    data.me.id !== approval.author ||
    approval.fingerprint !== fingerprint
  )
    throw new Error('复核版本、团队或账号不匹配');
  const info = infoSchema.parse(
    await sendTeam('orderClaim', { id: approval.id, batch, fingerprint }),
  );
  if (
    info.claim !== batch ||
    info.id !== approval.id ||
    info.status !== 'claimed' ||
    info.fingerprint !== fingerprint ||
    info.author !== approval.author
  )
    throw new Error('未能确认团队复核结果');
}
export const shareColumns = (
  rows: Partial<Record<keyof typeof fields, string>>[],
) => fieldKeys.filter((k) => rows.some((r) => r[k]));
export const shareValues = (r: Partial<Row>, cols: Field[]) =>
  cols.map((c) => r[c] ?? '');
