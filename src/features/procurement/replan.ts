import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import {
  assertScope,
  lockBatch,
  persistBatch,
  listBatches,
  type OrderBatch,
  type BatchItem,
} from '../orders/batches';
import { draft, key, type Draft } from './model';
import { currentWorkspace, mutate } from './workspace';
import { storeDraft } from './drafts';
import { validTicket } from './ticket';

export const movable = (item: BatchItem) =>
  item.stage === 'new' &&
  (item.status === 'ready' || item.status === 'failed') &&
  !item.bills.length &&
  !item.candidates?.length;
export const uncertain = (batch: OrderBatch) =>
  batch.items.some(
    (i) =>
      i.status === 'sending' ||
      i.status === 'unknown' ||
      (i.stage !== 'new' && !i.verified),
  );
export function returnToDraft(
  batch: OrderBatch,
  reason: string,
  recoverId = '',
) {
  const { generation, userName, username } = useKingdeeStore.getState();
  const actor = userName || username;
  return lockBatch(batch.id, async () => {
    const ticket = batch.center;
    assertScope(batch);
    const w = await currentWorkspace();
    assertGeneration(generation);
    if (
      !actor ||
      !ticket ||
      !validTicket(batch) ||
      uncertain(batch) ||
      !reason.trim() ||
      reason.length > 2048
    )
      throw new Error('请先确认原单、处理未知回执并填写转回依据');
    const all = listBatches();
    const id = recoverId || key();
    if (
      w.drafts.some((v) => v.draft.id === id) ||
      all.some((v) => v.center?.draft.id === id)
    )
      throw new Error('对应草稿已保存或已登记为批次，请先核对');
    const next = structuredClone(batch);
    const groups = next.items.filter((v) =>
      recoverId ? v.replan?.id === recoverId : movable(v),
    );
    if (!groups.length) throw new Error('没有可以转为草稿的分组');
    const rows = groups.flatMap((i) =>
      i.lines.flatMap((l) =>
        ticket.sources[l.sourceRow - 1].map((n) => ticket.draft.rows[n]),
      ),
    );
    const original = ticket.draft;
    const t: Draft = {
      ...draft(
        original.scenario,
        structuredClone(rows),
        '重新预检 · ' + original.title.slice(0, 180),
      ),
      id,
      grouping: original.grouping,
      comment: '',
      period: original.period,
      count: original.count,
    };
    const at = new Date().toISOString();
    t.edits.push({
      actor,
      at,
      description: '从未完成批次转回，保留原始明细和需求分配',
      row: '',
      field: '原批次',
      before: batch.id,
      after: id,
    });
    if (!recoverId) {
      if (w.drafts.length >= 100)
        throw new Error('草稿箱已满，请先导出并移除旧草稿');
      for (const i of groups) {
        i.status = 'replanned';
        i.replan = { id, at, actor, reason: reason.trim() };
        i.message = '已转新草稿并停止原组重试 · ' + reason.trim();
      }
      // First make the old groups non-sendable. The durable reference can restore the draft
      // if the second write is interrupted, even across devices with isolated local storage.
      await persistBatch(batch, next);
    }
    assertGeneration(generation);
    await mutate(
      (book) => storeDraft(book, t, actor, false),
      '转回新草稿 ' + id + ' · 原批次 ' + batch.id,
      generation,
    );
    return t;
  });
}
