import { packOrder, unpackOrder } from '../procurement/storage';
import { decodeBatch } from './batchValidation';
import { registerPendingWork } from '@/lib/usePendingWork';
import { businessDay } from '@/lib/businessDate';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  createRecord,
  recordKeys,
  replaceIfCurrent,
  whenHydrated,
} from '@/lib/persistedRecord';
import {
  identityKey,
  useKingdeeStore,
  privateNamespace,
} from '@/store/useKingdeeStore';
import type { BillAction, CreatedBill } from '@/apis/kingdee/receipts';
import {
  groupLines,
  type OrderLine,
  type OrderImport,
  type BatchKind,
} from './types';

export type Action = 'create' | BillAction;
export type Stage = 'new' | 'created' | 'submitted' | 'audited' | 'pushed';
export type Status =
  'ready' | 'sending' | 'failed' | 'unknown' | 'done' | 'replanned';
export interface BatchItem {
  id: string;
  lines: OrderLine[];
  stage: Stage;
  status: Status;
  action: Action;
  bills: CreatedBill[];
  candidates?: CreatedBill[];
  verified?: boolean;
  message: string;
  attempts: {
    id: string;
    at: string;
    finishedAt?: string;
    action: Action;
    result: Status;
    message?: string;
  }[];
  targetBills?: string[];
  entries?: string[];
  replan?: { id: string; at: string; actor: string; reason: string };
}
export interface OrderBatch {
  center?: import('../procurement/ticket').Ticket;
  id: string;
  scope: string;
  kind: BatchKind;
  operator: string;
  createdAt: string;
  documentDate: string;
  filename: string;
  digest: string;
  sheet: string;
  corrections: OrderImport['corrections'];
  items: BatchItem[];
  sourceRows: number;
  excluded: OrderLine[];
}
export const stageLabels: Record<Stage, string> = {
  new: '未创建',
  created: '已创建',
  submitted: '已提交',
  audited: '已审核',
  pushed: '已下推',
};
export const actionLabels: Record<Action, string> = {
  create: '创建',
  submit: '提交',
  audit: '审核',
  push: '下推',
};

export const statusText = (item: BatchItem) => {
  switch (item.status) {
    case 'replanned':
      return '已转新草稿';
    case 'ready':
      return '未发送';
    case 'unknown':
      return actionLabels[item.action] + '结果待核实';
    case 'sending':
      return actionLabels[item.action] + '中';
    case 'failed':
      return actionLabels[item.action] + '失败';
    case 'done':
      return (
        stageLabels[item.stage] +
        (item.verified || item.stage === 'pushed' ? '' : ' · 待回读')
      );
  }
};

const subscribers = new Set<() => void>();
let revision = 0;
const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
};
export function refreshBatchHistory() {
  notify();
}
function notify() {
  revision++;
  subscribers.forEach((f) => f());
}
const running = new Set<string>();
export function writingOrders() {
  return running.size > 0;
}
export function batchBusy(id: string) {
  return running.has(id);
}
export async function lockBatch<T>(id: string, fn: () => Promise<T>) {
  if (running.has(id)) throw new Error('该批次正在处理中');
  const release = registerPendingWork('正在处理金蝶单据');
  running.add(id);
  notify();
  try {
    return await fn();
  } finally {
    running.delete(id);
    notify();
    release();
  }
}
export function batchNamespace() {
  return privateNamespace('order-batches');
}

export function freezeBatch(
  data: OrderImport,
  selected: Set<string>,
): OrderBatch {
  const state = useKingdeeStore.getState();
  const scope = identityKey(state);
  if (!scope || !state.orgId) throw new Error('请连接金蝶并确认当前组织');
  if (data.issues.length) throw new Error('请先处理所有异常行');
  const rows = data.lines.filter((row) => selected.has(row.id));
  if (!rows.length || rows.length !== selected.size)
    throw new Error('请选择有效的下单明细');
  const items = groupLines(rows).map(({ rows }, i): BatchItem => ({
    id: data.id + '-' + (i + 1),
    lines: rows,
    stage: 'new',
    status: 'ready',
    action: 'create',
    bills: [],
    message: '',
    attempts: [],
  }));
  return structuredClone({
    id: data.id,
    scope,
    kind: data.kind,
    operator: state.userName || state.username,
    createdAt: new Date().toISOString(),
    documentDate: businessDay(),
    filename: data.filename,
    digest: data.digest,
    sheet: data.sheet,
    corrections: data.corrections,
    items,
    sourceRows: data.lines.length,
    excluded: data.lines.filter((row) => !selected.has(row.id)),
  });
}
export function assertScope(batch: OrderBatch) {
  if (!batch.scope || batch.scope !== identityKey(useKingdeeStore.getState()))
    throw new Error('当前账号或组织已经变化，请重开批次');
}

export async function persistBatch(
  previous: OrderBatch | null,
  batch: OrderBatch,
) {
  // 回执始终写回发起批次的命名空间，即使用户已经切换账号。
  const ns = 'order-batches@' + batch.scope;
  await whenHydrated(ns);
  const record = createRecord(ns);
  const current = record.get(batch.id);
  if (previous === null && current !== null)
    throw new Error('此文件已创建批次，请打开批次记录');
  if (
    previous &&
    (!current || unpackOrder(current) !== JSON.stringify(previous)) &&
    JSON.stringify(recover(current, true)) !== JSON.stringify(previous)
  )
    throw new Error('批次已更新，请刷新后核对');
  const serialized = JSON.stringify(batch);
  if (
    !(await replaceIfCurrent(
      record,
      batch.id,
      current,
      batch.center ? packOrder(serialized) : serialized,
    ))
  )
    throw new Error('批次存在更新，请重新核对');
  notify();
}
function recover(value: string | null, interrupted = false): OrderBatch | null {
  if (!value) return null;
  const batch = decodeBatch(value);
  if (interrupted || !batchBusy(batch.id))
    for (const item of batch.items) {
      if (item.status === 'sending') {
        item.status = 'unknown';
        item.message = '操作中断，请先核实金蝶结果';
        const last = item.attempts.at(-1);
        if (last) last.result = 'unknown';
      }
    }
  return batch;
}

// 页面刷新只重解码内容变化的批次。切换身份即弃用旧缓存，避免重复解析整份历史。
const decoded = new Map<
  string,
  { raw: string; busy: boolean; batch: OrderBatch; cost: number }
>();
let lastScope = '';
let cachedSize = 0;
export function readBatchHistory(): { batches: OrderBatch[]; error?: string } {
  const scope = identityKey(useKingdeeStore.getState());
  if (scope !== lastScope) {
    decoded.clear();
    lastScope = scope;
    cachedSize = 0;
  }
  const batches: OrderBatch[] = [];
  if (!scope) return { batches };
  const ns = batchNamespace();
  const record = createRecord(ns);
  let damaged = 0;
  for (const key of recordKeys(ns)) {
    const raw = record.get(key);
    const busy = batchBusy(key);
    const entry = decoded.get(key);
    if (entry && entry.raw === raw && entry.busy === busy) {
      batches.push(entry.batch);
      continue;
    }
    if (entry) {
      decoded.delete(key);
      cachedSize -= entry.cost;
    }
    try {
      const batch = recover(raw);
      if (!raw || !batch || batch.scope !== scope || batch.id !== key) {
        damaged++;
        continue;
      }
      const cost = raw.startsWith('order-z1:')
        ? Number(raw.split(':', 2)[1])
        : raw.length;
      if (cachedSize + cost <= 16_000_000) {
        decoded.set(key, { raw, busy, batch, cost });
        cachedSize += cost;
      }
      batches.push(batch);
    } catch {
      damaged++;
    }
  }
  batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    batches,
    error: damaged
      ? `有 ${damaged} 条本机批次损坏或版本不兼容，已保留原记录。暂时无法完整核对重复单据，当前账号仅可查看。请检查本机备份并联系管理员。`
      : undefined,
  };
}
export function listBatches() {
  const history = readBatchHistory();
  if (history.error) throw new Error(history.error);
  return history.batches;
}
const emptyBatches: OrderBatch[] = [];
export function useBatches() {
  const identity = useKingdeeStore(identityKey);
  const version = useSyncExternalStore(subscribe, () => revision);
  const [state, setState] = useState<{
    identity: string;
    batches: OrderBatch[];
    error?: string;
  }>();
  useEffect(() => {
    if (!identity) return;
    let current = true;
    void whenHydrated(batchNamespace())
      .then(() => {
        if (current) setState({ identity, ...readBatchHistory() });
      })
      .catch(() => {
        if (current)
          setState({
            identity,
            batches: [],
            error: '读取批次失败，请先检查本地存储并重新加载',
          });
      });
    return () => {
      current = false;
    };
  }, [identity, version]);
  return state?.identity === identity
    ? { ...state, ready: true }
    : { batches: emptyBatches, ready: !identity, error: undefined };
}
export function canRun(kind: BatchKind, item: BatchItem, action: Action) {
  if (
    item.status === 'sending' ||
    item.status === 'unknown' ||
    item.status === 'replanned'
  )
    return false;
  if (item.status === 'failed' && item.action !== action) return false;
  if (action === 'create')
    return (
      item.stage === 'new' &&
      !item.bills.length &&
      (item.status === 'ready' || item.status === 'failed')
    );
  if (!item.verified || item.bills.length !== 1) return false;
  if (action === 'submit') return item.stage === 'created';
  if (action === 'audit') return item.stage === 'submitted';
  return kind === 'subcontract' && item.stage === 'audited';
}

export function verifiedItem(i: BatchItem) {
  return (
    !!i.verified &&
    i.stage !== 'new' &&
    i.bills.length === 1 &&
    i.status !== 'sending' &&
    i.status !== 'unknown'
  );
}
export function pendingVerification(item: BatchItem) {
  return (
    item.status === 'unknown' ||
    (item.status === 'done' && !item.verified && item.stage !== 'pushed')
  );
}
export function needsReview(batch: OrderBatch) {
  return batch.items.filter(pendingVerification).length;
}

export function findBatchGroup(batch: OrderBatch, needle = '') {
  if (needle)
    return batch.items.findIndex((item) =>
      [
        item.lines[0].supplier,
        ...[...item.bills, ...(item.candidates ?? [])].flatMap((bill) => [
          bill.billNo,
          bill.billId,
        ]),
        ...(item.targetBills ?? []),
      ].some((text) => text.toLowerCase().includes(needle)),
    );
  const review = batch.items.findIndex(pendingVerification);
  if (review >= 0) return review;
  const failed = batch.items.findIndex((i) => i.status === 'failed');
  return failed >= 0
    ? failed
    : batch.items.findIndex((i) => i.status === 'ready');
}
