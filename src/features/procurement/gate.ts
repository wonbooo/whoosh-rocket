import { businessDay } from '@/lib/businessDate';
import {
  identityKey,
  useKingdeeStore,
  assertGeneration,
} from '@/store/useKingdeeStore';
import { checkMember } from '../team/orderPolicy';
import { teamDigest } from '../team/client';
import { listBatches, type OrderBatch } from '../orders/batches';
import { claimApproval, openShare, reviewBody } from './collaboration';
import { committed, type Evidence } from './evidence';
import { collectEvidence } from './live';
import {
  draftSchema,
  key,
  scenarios,
  type Draft,
  type Settings,
  type Workspace,
} from './model';
import type { Inspection } from './risk';
import { inspectAsync } from './inspection';
import { validTicket, splitTicket, type Approval, type Ticket } from './ticket';
import { currentWorkspace } from './workspace';
import { riskNotes } from './riskNotes';
import { businessModel } from './documents';

export type Checked = {
  basis: Workspace;
  draft: Draft;
  fingerprint: string;
  check: Inspection;
  evidence: string;
  live: Evidence;
};
// Reopening validated local JSON can reorder object fields. Preserve the order of draft rows,
// but make read-only query results independent of the order in which the service returned them.
export const canonical = (v: unknown): string =>
  JSON.stringify(v, (_name, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );
function evidenceKey(value: Evidence) {
  const sorted = (rows: unknown[]) => rows.map(canonical).sort();
  return canonical({
    ...Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => k !== 'at')
        .map(([k, v]) => [k, Array.isArray(v) ? sorted(v) : v]),
    ),
    masters: Object.fromEntries(
      Object.entries(value.masters).map(([k, rows]) => [k, sorted(rows)]),
    ),
  });
}
export async function checkedSnapshot(
  d: Draft,
  w: Workspace,
  live: Evidence,
  history: OrderBatch[],
  skip?: string,
  signal?: AbortSignal,
) {
  const day = businessDay(),
    org = String(useKingdeeStore.getState().orgId);
  const check = await inspectAsync(
    [
      d,
      w.settings,
      {
        live,
        day,
        org,
        used: committed(history, skip),
        pool: w,
      },
    ],
    signal,
  );
  signal?.throwIfAborted();
  const access = checkMember(d, check);
  const evidence = await teamDigest(evidenceKey(live));
  const fingerprint = await teamDigest(
    canonical([
      day,
      org,
      d,
      w.settings,
      evidence,
      check.issues.map(canonical).sort(),
      check.totals.checks,
      check.totals.contracts
        .filter((c) => c.parts.本次 > 0)
        .map(canonical)
        .sort(),
      check.review,
      ...(access ? [access] : []),
    ]),
  );
  return { basis: w, draft: d, fingerprint, check, evidence, live };
}
export async function prepareOrder(
  d: Draft,
  signal: AbortSignal,
  progress?: (msg: string) => void,
  previous?: OrderBatch,
) {
  const { generation } = useKingdeeStore.getState();
  const w = await currentWorkspace();
  assertGeneration(generation);
  const live = await collectEvidence(
    d,
    w.settings,
    signal,
    progress,
    previous?.id,
  );
  if (previous?.kind === 'purchase') {
    const issued = new Set(
      previous.items.flatMap((i) => i.bills.map((v) => v.billId)),
    );
    live.purchases = live.purchases.filter((p) => !issued.has(p.id));
  }
  assertGeneration(generation);
  signal.throwIfAborted();
  const workspace = await currentWorkspace();
  if (
    workspace.settings !== w.settings &&
    canonical(workspace.settings) !== canonical(w.settings)
  )
    throw new Error('规则已变更，请重新预检');
  return checkedSnapshot(
    d,
    workspace,
    live,
    listBatches(),
    previous?.id,
    signal,
  );
}
export function assertReviewed(
  d: Draft,
  check: Inspection,
  confirmed: boolean,
) {
  if (check.blocked.length) throw new Error('请先排除全部阻止项');
  if (check.confirm.length && (!d.comment.trim() || !confirmed))
    throw new Error('请说明异常采购依据并确认风险');
}
const overlaps = (live: Evidence) => [
  ...new Map(
    live.team
      ?.filter((v) => !v.pending)
      .map((v) => [v.summary, { summary: v.summary, count: v.count }]),
  ).values(),
];
const typeCode = (kind: OrderBatch['kind'], s: Settings) =>
  kind === 'purchase'
    ? s.poType
    : kind === 'subcontract'
      ? 'WWDD01_SYS'
      : kind === 'packaging'
        ? ''
        : s.reqType;
export function freezeOrder(
  snapshot: Checked,
  settings: Settings,
  confirmed: boolean,
  approval?: Approval,
): OrderBatch {
  const { live, check, draft: d, fingerprint, evidence } = snapshot;
  const { orgId, userName, username } = useKingdeeStore.getState();
  const scope = identityKey(useKingdeeStore.getState());
  const [sheet, kind] = scenarios[d.scenario];
  if (!kind) throw new Error('此场景仅生成申请文件');
  if (
    !scope ||
    !orgId ||
    String(orgId) !== live.org ||
    businessDay() !== live.day
  )
    throw new Error('账号组织或业务日变化');
  if (canonical(settings) !== canonical(snapshot.basis.settings))
    throw new Error('核验后规则已修改，请重新核验');
  if (!draftSchema.safeParse(d).success)
    throw new Error('草稿格式或长度异常，请先核对');
  assertReviewed(d, check, confirmed);
  if (
    (check.review && !approval) ||
    (approval && approval.fingerprint !== fingerprint)
  )
    throw new Error('需取得当前版本的主管复核结果');
  const id = key();
  const { groups, sources } = splitTicket(d, id, sheet, kind);
  const t: Ticket = {
    version: 1,
    draft: d,
    org: live.org,
    day: live.day,
    billType: typeCode(kind, settings),
    currencies: settings.currencies,
    sources,
    checked: live.at,
    evidence,
    fingerprint,
    review: check.review,
    approval,
    overlaps: overlaps(live),
    risks: riskNotes(d, check.confirm),
    reference: d.rows.map((r) => check.facts.get(r.id)?.prices.latest ?? null),
  };
  const batch: OrderBatch = {
    id,
    kind,
    operator: userName || username,
    scope,
    createdAt: new Date().toISOString(),
    documentDate: live.day,
    filename: d.title,
    sheet,
    digest: fingerprint,
    corrections: [],
    center: t,
    sourceRows: sources.length,
    excluded: [],
    items: groups.map((lines, i) => ({
      id: id + '-' + (i + 1),
      lines,
      stage: 'new',
      status: 'ready',
      action: 'create',
      bills: [],
      attempts: [],
      message: '',
    })),
  };
  if (!validTicket(batch)) throw new Error('明细快照校验失败');
  for (const item of batch.items) businessModel(batch, item, orgId);
  return structuredClone(batch);
}
export async function beforeCreate(batch: OrderBatch, signal: AbortSignal) {
  const t = batch.center;
  if (!t || !validTicket(batch) || t.day !== businessDay())
    throw new Error('快照不完整或业务日变化，请复制未发送行重新预检');
  const next = await prepareOrder(t.draft, signal, undefined, batch);
  if (
    next.check.blocked.length ||
    next.fingerprint !== t.fingerprint ||
    t.evidence !== next.evidence ||
    t.review !== next.check.review
  )
    throw new Error(
      '库存、在途、资料、价格或风险已变化，未发送。请重新预检并确认。',
    );
  const settings = next.basis.settings;
  const confirmed = overlaps(next.live);
  if (canonical(t.risks) !== canonical(riskNotes(t.draft, next.check.confirm)))
    throw new Error('风险说明与预检结果不一致，请重新核对');
  if (
    t.billType !== typeCode(batch.kind, settings) ||
    canonical(t.currencies) !== canonical(settings.currencies) ||
    canonical(t.overlaps) !== canonical(confirmed) ||
    canonical(t.reference) !==
      canonical(
        t.draft.rows.map(
          (r) => next.check.facts.get(r.id)?.prices.latest ?? null,
        ),
      )
  )
    throw new Error('单据类型、币别、重复明细或比价依据与核验版本不一致');
  if (t.approval) {
    const { info, body } = await openShare(t.approval.id);
    if (
      info.id !== t.approval.id ||
      info.author !== t.approval.author ||
      info.category !== 'review' ||
      info.fingerprint !== t.fingerprint ||
      !(
        info.status === 'approved' ||
        (info.status === 'claimed' && info.claim === batch.id)
      ) ||
      canonical(body) !== canonical(reviewBody(t.draft, 'review', next.check))
    )
      throw new Error('团队复核内容或状态已变化，请重新核实');
    // Only claim after the local batch is durable. A failed claim can be retried with the same batch ID.
    const approval = t.approval;
    return () => claimApproval(approval, batch.id, t.fingerprint);
  }
  if (t.review) throw new Error('当前版本尚未完成主管复核');
}
export async function checkQuickPolicy(kind?: OrderBatch['kind']) {
  const { settings } = await currentWorkspace();
  const book = await (await import('../supply/store')).supplyLoad();
  if (
    Object.entries(settings.entryRules ?? {}).some(
      ([id, rule]) =>
        (!kind || scenarios[id as Draft['scenario']][1] === kind) &&
        rule?.required.length,
    )
  )
    throw Error('当前场景启用了必填列，请将明细移至下单中心核验后创建');
  if (book.rules.some((r) => r.enabled))
    throw Error('已配置业务规则，请在下单中心核验后创建');
  if (
    settings.requireReview ||
    settings.reviewExceptions ||
    settings.budgets.length
  )
    throw new Error(
      '本机已启用预算或主管复核，请将快捷导入的明细移至下单中心核验后创建',
    );
}
