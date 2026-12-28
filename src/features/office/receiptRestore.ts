import { decodeBatch } from '../orders/batchValidation';
import type { OrderBatch, BatchItem } from '../orders/batches';
import { packOrder } from '../procurement/storage';
import type { RecordChange } from '@/lib/db';

// A backup can be older than the last upload. It must never grant the ability
// to replay an order simply because no newer receipt exists on this computer.
export function lockRestored(batch: OrderBatch) {
  const result = structuredClone(batch);
  for (const item of result.items) {
    if (item.stage === 'pushed' || item.status === 'replanned') continue;
    if (item.status === 'done' && item.bills.length) {
      item.verified = false;
      item.message = '从备份恢复，继续前请回读原单';
    } else {
      if (item.status === 'sending') {
        const last = item.attempts.at(-1);
        if (last) last.result = 'unknown';
      }
      item.status = 'unknown';
      item.message =
        '备份可能早于最后一次发送，需在原批次核实。' +
        item.message.slice(0, 500);
    }
  }
  return decodeBatch(JSON.stringify(result));
}
function covers(local: BatchItem, backup: BatchItem) {
  if (JSON.stringify(local) === JSON.stringify(backup)) return true;
  if (local.id !== backup.id || local.attempts.length < backup.attempts.length)
    return false;
  if (
    backup.bills.some(
      (v) =>
        !local.bills.some(
          (t) => v.billId === t.billId && v.billNo === t.billNo,
        ),
    )
  )
    return false;
  const prefix = backup.attempts.every(
    (v, i) => local.attempts[i]?.id === v.id,
  );
  if (!prefix) return false;
  if (local.status === 'unknown') return true;
  if (backup.status === 'replanned' && local.replan?.id !== backup.replan?.id)
    return false;
  return (
    local.attempts.length > backup.attempts.length ||
    backup.status === 'ready' ||
    (local.status === 'done' &&
      backup.status === 'done' &&
      local.stage === backup.stage)
  );
}
export function receiptChanges(
  scope: string,
  current: Map<string, string>,
  incoming: OrderBatch[],
) {
  const namespace = 'order-batches@' + scope;
  const changes: RecordChange[] = [],
    conflicts: string[] = [];
  let kept = 0,
    added = 0,
    review = 0;
  const source = new Map(incoming.map((v) => [v.id, v]));
  if (
    source.size !== incoming.length ||
    incoming.some((v) => v.scope !== scope)
  )
    throw Error('备份批次存在重复或账号不匹配');
  for (const [key, expected] of current) {
    const local = decodeBatch(expected),
      old = source.get(key);
    if (local.id !== key || local.scope !== scope)
      throw Error('本机批次标识不一致，请先检查原始记录');
    if (
      old &&
      (old.digest !== local.digest ||
        old.kind !== local.kind ||
        old.items.length !== local.items.length ||
        local.items.some((v, i) => !covers(v, old.items[i])))
    )
      conflicts.push(key);
    changes.push({ namespace, key, expected, value: expected });
    kept++;
  }
  for (const batch of incoming) {
    if (current.has(batch.id)) continue;
    const value = lockRestored(batch);
    review += value.items.filter(
      (i) =>
        i.status === 'unknown' ||
        (i.status === 'done' && !i.verified && i.stage !== 'pushed'),
    ).length;
    changes.push({
      namespace,
      key: batch.id,
      expected: null,
      value: packOrder(JSON.stringify(value)),
    });
    added++;
  }
  return { changes, conflicts, review, kept, added };
}
