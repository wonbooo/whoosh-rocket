import { z } from 'zod';
import { useEffect, useState } from 'react';
import {
  createRecord,
  whenHydrated,
  replaceIfCurrent,
} from '@/lib/persistedRecord';
import { normalizeArrivalDate } from '@/lib/businessDate';
import {
  connectionKey,
  privateNamespace,
  assertGeneration,
  useKingdeeStore,
} from '@/store/useKingdeeStore';
import { orderDate, type OrderLine } from '../orders/types';
import {
  writingOrders,
  type OrderBatch,
  type BatchItem,
  type Action,
} from '../orders/batches';
import { teamDigest, sendTeam, useTeam } from './client';

const schema = z.object({
  space: z.string().uuid(),
  endpoint: z.string().max(1024),
  team: z.string().max(96),
  facts: z.boolean().optional(),
  managed: z.boolean().optional(),
});
export type Protection = z.infer<typeof schema>;
const name = 'team-order-protection-v1';
const ns = () => privateNamespace('procurement-office');
export async function orderGuard() {
  const n = ns();
  await whenHydrated(n);
  const raw = createRecord(n).get(name);
  if (raw === null) return undefined;
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    throw new Error('本机团队防重配置无效，请先到团队协作重新确认');
  }
}
export async function setProtection(enabled: boolean, facts = false) {
  if (writingOrders()) throw new Error('请等待本次金蝶单据处理结束');
  const state = useKingdeeStore.getState(),
    { data, endpoint } = useTeam.getState();
  if (!state.sessionId || !data || data.me.role === 'viewer')
    throw new Error('请连接账套与可办理业务的团队成员');
  const n = ns();
  await whenHydrated(n);
  assertGeneration(state.generation);
  if (writingOrders() || data !== useTeam.getState().data)
    throw new Error('状态已变化，请重新确认团队防重');
  const binding = schema.parse({
    space: data.space,
    endpoint,
    team: data.me.team,
    ...(facts ? { facts: true } : {}),
    ...(data.access?.version || data.access?.quotaVersion
      ? { managed: true }
      : {}),
  });
  const record = createRecord(n);
  const raw = record.get(name);
  if (raw) {
    const saved = schema.parse(JSON.parse(raw));
    if (
      saved.space !== data.space ||
      saved.endpoint !== endpoint ||
      saved.team !== data.me.team
    )
      throw Error('先连接绑定的原团队');
    if (
      !enabled &&
      data.me.role !== 'admin' &&
      (data.access?.version || data.access?.needs || saved.managed)
    )
      throw Error('已配置团队权限，请联系本组织管理员核对后停用');
  }
  if (
    !(await replaceIfCurrent(
      record,
      name,
      raw,
      enabled ? JSON.stringify(binding) : null,
    ))
  )
    throw new Error('原设置已变化，请重新确认');
  assertGeneration(state.generation);
  window.dispatchEvent(new Event('whoosh-guard'));
  return enabled ? binding : undefined;
}
export function useProtection() {
  const scope = useKingdeeStore(connectionKey);
  const [value, set] = useState<{
    protection?: Protection;
    error?: string;
    scope?: string;
  }>({});
  useEffect(() => {
    let active = true;
    function refresh() {
      void orderGuard()
        .then((protection) => {
          if (active) set({ protection, scope });
        })
        .catch(() => {
          if (active) set({ error: '未能核对团队防重配置', scope });
        });
    }
    refresh();
    window.addEventListener('whoosh-guard', refresh);
    return () => {
      active = false;
      window.removeEventListener('whoosh-guard', refresh);
    };
  }, [scope]);
  return value.scope === scope ? value : {};
}
const normal = (s?: string) => (s ?? '').trim().toUpperCase();
export async function operationFingerprint(
  batch: OrderBatch,
  item: BatchItem,
  action: Action,
) {
  const base = ['whoosh-order-v1', batch.kind, action];
  if (action !== 'create') {
    const number = normal(item.bills[0]?.billNo);
    if (!number) throw new Error('原单号未核实，无法进行团队防重');
    return teamDigest(JSON.stringify([...base, number]));
  }
  // Only fields present in the ERP request. Workbook name, row order, operator and local IDs vary between devices.
  const values = item.lines
    .map((r) =>
      JSON.stringify([
        normal(r.supplier),
        normal(r.materialNumber),
        normal(r.purchaser),
        normal(r.warehouse),
        'owner' in r ? normal(r.owner) : '',
        'keeper' in r ? normal(r.keeper) : '',
        normalizeArrivalDate(orderDate(r)),
        r.qty,
      ]),
    )
    .sort();
  return teamDigest(JSON.stringify([...base, values]));
}
export async function businessLineKey(r: {
  supplier: string;
  material: string;
  warehouse: string;
  owner: string;
  due: string;
}) {
  return teamDigest(
    JSON.stringify([
      'order-line-v1',
      normal(r.supplier),
      normal(r.material),
      normal(r.warehouse),
      normal(r.owner),
      normalizeArrivalDate(r.due),
    ]),
  );
}
export async function lineKeys(lines: OrderLine[]) {
  return [
    ...new Set(
      await Promise.all(
        lines.map((r) =>
          businessLineKey({
            supplier: r.supplier,
            material: r.materialNumber,
            warehouse: r.warehouse,
            owner: 'owner' in r ? r.owner : '',
            due: orderDate(r),
          }),
        ),
      ),
    ),
  ];
}
export function verifyProtection(v?: Protection) {
  const { data, endpoint } = useTeam.getState();
  if (!v) {
    if (data?.access?.needs || data?.access?.version)
      throw Error('团队已配置操作权限，请先在跨设备防重中启用本机保护');
    return;
  }
  if (v.managed && !data?.access)
    throw Error('团队权限配置不可用，请核对团队版本和连接');
  if (data?.access?.needs && !v.facts)
    throw Error('请到团队协作确认额度登记范围');
  if (
    v.space !== data?.space ||
    v.endpoint !== endpoint ||
    v.team !== data.me.team ||
    data.me.role === 'viewer'
  )
    throw new Error('本机已启用团队防重，请先连接原团队并核对权限');
}
export async function reserveOperation(
  v: Protection | undefined,
  batch: OrderBatch,
  item: BatchItem,
  action: Action,
  generation: number,
) {
  if (!v) return;
  let fingerprint = await operationFingerprint(batch, item, action);
  const attempt = item.attempts.at(-1)!.id;
  assertGeneration(generation);
  verifyProtection(v);
  const lines =
    action === 'create' &&
    item.lines.length <= 5000 &&
    z.string().uuid().safeParse(batch.id).success
      ? await lineKeys(item.lines)
      : undefined;
  assertGeneration(generation);
  verifyProtection(v);
  const reviewed = batch.center?.overlaps.filter((t) =>
    lines?.includes(t.summary),
  );
  const confirmed = reviewed?.map((t) => t.summary) ?? [];
  if (lines?.length && batch.center?.draft.comment.trim()) {
    // An explicit, reviewed repeat must not replace the permanent lock for the first order.
    // Scope this new attempt to exactly one group. The team server rechecks per-line counts atomically.
    const prior = batch.items.filter(
      (v) => v.id !== item.id && v.verified && v.stage !== 'new',
    );
    const known = new Set(confirmed);
    if (prior.length && known.size < lines.length) {
      for (const value of await lineKeys(prior.flatMap((v) => v.lines)))
        known.add(value);
    }
    if (lines.every((k) => known.has(k)))
      fingerprint = await teamDigest(
        JSON.stringify([
          'order-confirmed-repeat-v1',
          fingerprint,
          batch.id,
          item.id,
        ]),
      );
  }
  assertGeneration(generation);
  verifyProtection(v);
  const access = useTeam.getState().data?.access;
  const facts =
    access?.needs && v.facts
      ? await (
          await import('./orderPolicy')
        ).reservationFacts(v.space, batch, item)
      : undefined;
  assertGeneration(generation);
  verifyProtection(v);
  const reservation = await sendTeam('reserve', {
    ...(facts ? { facts, approval: batch.center?.approval?.id } : {}),
    ...(access
      ? { policyVersion: access.version, quotaVersion: access.quotaVersion }
      : {}),
    ...(lines ? { batch: batch.id, lines, confirmed, reviewed } : {}),
    fingerprint,
    attempt,
    kind: batch.kind,
    action,
  });
  z.object({ attempt: z.literal(attempt), status: z.literal('held') }).parse(
    reservation,
  );
  return async (status: BatchItem['status']) => {
    assertGeneration(generation);
    verifyProtection(v);
    const result =
      status === 'done' || status === 'failed' ? status : 'unknown';
    const confirmation = await sendTeam('finish', {
      fingerprint,
      attempt,
      status: result,
    });
    z.object({ attempt: z.literal(attempt), status: z.literal(result) }).parse(
      confirmation,
    );
  };
}
