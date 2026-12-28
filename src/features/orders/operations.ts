import {
  orderGuard,
  reserveOperation,
  verifyProtection,
} from '../team/orderGuard';
import { requireWriteAccess } from '@/apis/kingdee/access';
import { reconcileDocument, record } from './reconcile';
import { whenHydrated } from '@/lib/persistedRecord';
import { noteIssue } from '@/store/useDiagnostics';
import { kingdeeApi } from '@/apis/kingdee/api';
import {
  flattenCreatedBills,
  readSaveOutcome,
  type CreatedBill,
} from '@/apis/kingdee/receipts';
import {
  placeAftersaleOrders,
  operateAftersaleBills,
} from '@/features/aftersale/requisition';
import {
  placePackagingOrders,
  operatePackagingBills,
} from '@/features/packaging/order';
import {
  placeSubcontractOrders,
  operateSubcontractBills,
} from '@/features/subcontract/order';
import type { AftersaleRow } from '@/features/aftersale/types';
import type { PackagingDetail } from '@/features/packaging/types';
import type { SubcontractRow } from '@/features/subcontract/types';
import { KINGDEE_FORM_IDS } from '@/types/kingdee';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';
import {
  actionLabels,
  assertScope,
  canRun,
  lockBatch,
  writingOrders,
  persistBatch,
  batchNamespace,
  listBatches,
  type OrderBatch,
  type BatchItem,
  type Stage,
  type Action,
} from './batches';

const forms = {
  purchase: KINGDEE_FORM_IDS.PURCHASE_ORDER,
  request: KINGDEE_FORM_IDS.PUR_REQUISITION,
  aftersale: KINGDEE_FORM_IDS.PUR_REQUISITION,
  packaging: KINGDEE_FORM_IDS.IN_STOCK_APPLY,
  subcontract: KINGDEE_FORM_IDS.SUB_SUBREQORDER,
};

async function create(batch: OrderBatch, item: BatchItem) {
  if (batch.center) {
    const generation = useKingdeeStore.getState().generation;
    const { saveDocument } = await import('../procurement/documents');
    assertGeneration(generation);
    requireWriteAccess();
    return saveDocument(batch, item);
  }
  const { kind, documentDate } = batch;
  if (kind === 'purchase' || kind === 'request')
    throw new Error('缺少下单快照');
  const orgId = useKingdeeStore.getState().orgId;
  if (!orgId) throw new Error('未确认组织');
  switch (kind) {
    case 'aftersale':
      return placeAftersaleOrders(
        item.lines as AftersaleRow[],
        orgId,
        undefined,
        documentDate,
      );
    case 'packaging':
      return placePackagingOrders(item.lines as PackagingDetail[], orgId);
    case 'subcontract':
      return placeSubcontractOrders(
        item.lines as SubcontractRow[],
        orgId,
        undefined,
        documentDate,
      );
  }
}
const operators = {
  purchase: async (
    action: 'submit' | 'audit' | 'push',
    bills: CreatedBill[],
  ) => {
    const generation = useKingdeeStore.getState().generation;
    const { operatePurchase } = await import('../procurement/documents');
    assertGeneration(generation);
    requireWriteAccess();
    return operatePurchase(action, bills);
  },
  request: operateAftersaleBills,
  aftersale: operateAftersaleBills,
  packaging: operatePackagingBills,
  subcontract: operateSubcontractBills,
};
const nextStage: Record<Action, Stage> = {
  create: 'created',
  submit: 'submitted',
  audit: 'audited',
  push: 'pushed',
};
const stages: Record<string, Stage> = {
  A: 'created',
  B: 'submitted',
  C: 'audited',
};
export interface VerifiedBill {
  stage: Stage;
  bill: CreatedBill;
  materialLines: string[];
  entries?: string[];
  createdAt: string;
}
export async function viewOriginal(
  batch: OrderBatch,
  item: BatchItem,
  candidate?: string,
): Promise<VerifiedBill> {
  assertScope(batch);
  const original = item.bills[0];
  const number = candidate?.trim() || original?.billNo || '';
  const billId = original?.billId || '';
  if ((!number && !billId) || /[,\r\n]/.test(number + billId))
    throw new Error('请输入一个完整的金蝶单号');
  const data = await kingdeeApi.viewBill({
    formId: forms[batch.kind],
    ...(billId ? { billId } : { number }),
  });
  assertScope(batch);
  const outcome = readSaveOutcome(data);
  if (!outcome.success) throw new Error(outcome.message || '原单查询失败');
  const result = record(record(data).Result);
  const doc = record(result.Result ?? result);
  const no = String(doc.BillNo ?? doc.FBillNo ?? doc.Number ?? '').trim();
  const id = String(doc.Id ?? doc.FID ?? doc.FId ?? '').trim();
  if (
    (number && number !== no) ||
    (billId && billId !== id) ||
    !id ||
    !no ||
    /[,\r\n]/.test(id + no)
  )
    throw new Error('原单单号或内码不匹配，不能关联');
  const status = String(doc.DocumentStatus ?? doc.FDocumentStatus ?? '');
  const stage = Object.hasOwn(stages, status) ? stages[status] : undefined;
  if (
    !stage ||
    [
      doc.CancelStatus,
      doc.FCancelStatus,
      doc.CloseStatus,
      doc.FCloseStatus,
    ].includes('B')
  )
    throw new Error('原单状态未知、已关闭或已作废，请在金蝶核实');
  const supplier = item.lines[0].supplier;
  const ticket = batch.center
    ? (await import('../procurement/documents')).reconcileTicket(
        doc,
        batch,
        item,
        useKingdeeStore.getState().orgId!,
      )
    : undefined;
  if (!ticket && (batch.kind === 'purchase' || batch.kind === 'request'))
    throw new Error('下单快照缺失');
  const materials =
    ticket?.materialLines ??
    reconcileDocument(
      doc,
      batch.kind as import('./types').OrderKind,
      batch.documentDate,
      item.lines,
      useKingdeeStore.getState().orgId,
      Boolean(candidate),
    );
  return {
    stage,
    bill: { billNo: no, billId: id, key: item.id, supplier },
    materialLines: materials,
    entries: ticket?.entries,
    createdAt: String(doc.CreateDate ?? doc.FCreateDate ?? ''),
  };
}

function linkedElsewhere(batch: OrderBatch, id: string, bill: CreatedBill) {
  return listBatches().some(
    (b) =>
      forms[b.kind] === forms[batch.kind] &&
      b.items.some(
        (i) =>
          (batch.id !== b.id || i.id !== id) &&
          i.bills.some(
            (v) =>
              (v.billNo && v.billNo === bill.billNo) ||
              (v.billId && v.billId === bill.billId),
          ),
      ),
  );
}

async function runAction(
  batch: OrderBatch,
  item: BatchItem,
  action: Action,
  generation: number,
) {
  if (action === 'create') {
    const result = await create(batch, item);
    const returned = flattenCreatedBills(result.succeeded);
    if (result.failed.length) {
      item.candidates = [
        ...returned,
        ...result.failed.flatMap((f) => f.candidates ?? []),
      ];
      item.status =
        result.failed.some((f) => f.unknown) || result.succeeded.length
          ? 'unknown'
          : 'failed';
      item.message = result.failed.map((f) => f.message).join('，');
      return;
    }
    if (returned.length !== 1 || linkedElsewhere(batch, item.id, returned[0])) {
      item.candidates = returned;
      throw new Error(
        returned.length !== 1
          ? '未取得唯一回单，请在金蝶核单'
          : '该回单已关联其他分组，请核实',
      );
    }
    item.bills = returned;
  } else {
    let current: VerifiedBill;
    try {
      current = await viewOriginal(batch, item);
      if (current.stage !== item.stage) throw new Error('原单状态已变化');
    } catch (error) {
      item.status = 'failed';
      item.verified = false;
      item.message =
        (error instanceof Error ? error.message : '核单失败') +
        '，未发送，请刷新核单';
      return;
    }
    assertGeneration(generation);
    const result = await operators[batch.kind](action, [current.bill]);
    if (
      'candidates' in result &&
      Array.isArray(result.candidates) &&
      result.candidates.length
    )
      item.candidates = result.candidates;
    if (!result.success) {
      item.status =
        'unknown' in result && result.unknown ? 'unknown' : 'failed';
      item.message = result.message;
      return;
    }
    if (action === 'push') {
      const targets =
        'numbers' in result && Array.isArray(result.numbers)
          ? result.numbers
          : [];
      if (
        !targets.length ||
        new Set(targets).size !== targets.length ||
        targets.some((t) => !t || /[,\r\n]/.test(t))
      )
        throw new Error(
          '下推返回的目标单号缺失或有歧义，请在金蝶核实已生成的采购订单',
        );
      item.targetBills = targets;
    }
  }
  item.stage = nextStage[action];
  delete item.candidates;
  item.status = 'done';
  // The audited source was verified immediately before push. Target orders are matched separately.
  if (action === 'push') return;
  item.verified = false;
  try {
    assertGeneration(generation);
    const current = await viewOriginal(batch, item);
    if (
      action !== 'create' &&
      current.stage !== item.stage &&
      !(action === 'submit' && current.stage === 'audited')
    ) {
      throw new Error('金蝶状态尚未更新');
    }
    item.stage = current.stage;
    item.bills = [current.bill];
    if (current.entries) item.entries = current.entries;
    item.verified = true;
  } catch {
    // 已取得成功回执，不能由于二次查询失败而重新发送。
    item.message = '已收到成功回执，原单状态待核实';
  }
}

export async function executeBatch(
  batch: OrderBatch,
  action: Action,
  ids: string[],
  first = false,
  onRegistered?: () => void,
) {
  requireWriteAccess();
  if (action === 'create' && writingOrders())
    throw new Error('已有批次正在处理中，请稍后再核对');
  if (
    batch.center &&
    action === 'create' &&
    batch.items.some(
      (v) => v.status === 'unknown' || (v.stage !== 'new' && !v.verified),
    )
  )
    throw new Error('请先核实本批次中待核的单据');
  return lockBatch(batch.id, async () => {
    requireWriteAccess();
    assertScope(batch);
    const generation = useKingdeeStore.getState().generation;
    await whenHydrated(batchNamespace());
    assertGeneration(generation);
    const protection = await orderGuard();
    assertGeneration(generation);
    verifyProtection(protection);
    // 先确认所有历史批次可读，才有条件执行防重检查。
    listBatches();
    const selected = new Set(ids);
    if (
      !selected.size ||
      selected.size !== ids.length ||
      batch.items.filter(
        (i) => selected.has(i.id) && canRun(batch.kind, i, action),
      ).length !== ids.length
    )
      throw new Error('仅可操作状态符合条件的单据');
    let claim: (() => Promise<void>) | undefined;
    if (action === 'create') {
      const { beforeCreate, checkQuickPolicy } =
        await import('../procurement/gate');
      assertGeneration(generation);
      if (batch.center || batch.kind === 'purchase' || batch.kind === 'request')
        claim = await beforeCreate(batch, new AbortController().signal);
      else await checkQuickPolicy(batch.kind);
      assertGeneration(generation);
      requireWriteAccess();
      verifyProtection(protection);
    }
    if (first) {
      await persistBatch(null, batch);
      onRegistered?.();
    }
    if (claim) {
      assertGeneration(generation);
      await claim();
      assertGeneration(generation);
      requireWriteAccess();
      verifyProtection(protection);
    }
    let saved = batch;
    for (const id of ids) {
      requireWriteAccess();
      assertScope(saved);
      assertGeneration(generation);
      const active = structuredClone(saved);
      const item = active.items.find((i) => i.id === id)!;
      item.status = 'sending';
      item.action = action;
      item.message = '';
      item.attempts.push({
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        action,
        result: 'sending',
      });
      await persistBatch(saved, active);
      const next = structuredClone(active);
      const updated = next.items.find((i) => i.id === id)!;
      let entered = false;
      let finish: Awaited<ReturnType<typeof reserveOperation>>;
      try {
        finish = await reserveOperation(
          protection,
          next,
          updated,
          action,
          generation,
        );
        verifyProtection(protection);
        requireWriteAccess();
        assertScope(next);
        assertGeneration(generation);
        entered = true;
        await runAction(next, updated, action, generation);
      } catch (error) {
        updated.status = entered ? 'unknown' : 'failed';
        updated.message =
          (entered ? '' : '未向金蝶发送 · ') +
          (error instanceof Error ? error.message : '未收到有效回执');
      }
      if (finish) {
        try {
          await finish(
            next.center &&
              action === 'create' &&
              updated.status === 'done' &&
              !updated.verified
              ? 'unknown'
              : updated.status,
          );
        } catch {
          updated.message = [updated.message, '团队回执待核，请勿重复发送']
            .filter(Boolean)
            .join(' · ');
        }
      }
      const attempt = updated.attempts.at(-1)!;
      if (updated.status === 'unknown' || updated.status === 'failed')
        noteIssue('金蝶写单', '核单', '请在原批次核实');
      attempt.result = updated.status;
      attempt.finishedAt = new Date().toISOString();
      attempt.message = updated.message;
      try {
        await persistBatch(active, next);
      } catch {
        throw new Error('回执未能保存，已停止后续操作。请先在金蝶核实原单。');
      }
      saved = next;
      if (
        batch.center &&
        action === 'create' &&
        (updated.status === 'unknown' ||
          (updated.status === 'done' && !updated.verified))
      )
        break;
    }
    if (
      typeof window !== 'undefined' &&
      action === 'create' &&
      saved.items
        .filter((i) => selected.has(i.id))
        .every((i) => i.status === 'done')
    )
      window.dispatchEvent(new Event('wo-created'));
    return saved;
  });
}

// “未落单”必须由操作人给出核对依据，空查询本身不能解除锁定。
export async function resolveItem(
  batch: OrderBatch,
  id: string,
  decision:
    | { bill: VerifiedBill }
    | { reason: string }
    | { warehouse: string }
    | { target: string; reason: string },
) {
  return lockBatch(batch.id, async () => {
    assertScope(batch);
    listBatches();
    const next = structuredClone(batch);
    const item = next.items.find((i) => i.id === id)!;
    if (!item || item.status === 'sending' || item.status === 'replanned')
      throw new Error('当前单据不可操作');
    if ('bill' in decision) {
      if (
        item.stage === 'pushed' ||
        (item.action === 'push' && item.status === 'unknown')
      )
        throw new Error('下推需单独核实目标订单');
      const current = decision.bill;
      if (
        batch.center &&
        (!current.entries ||
          current.entries.length !== item.lines.length ||
          new Set(current.entries).size !== item.lines.length)
      )
        throw new Error('请先核对每条金蝶分录内码');
      const used = linkedElsewhere(batch, id, current.bill);
      if (used) throw new Error('该单据已关联到其他分组，不能重复关联');
      if (
        item.bills.length &&
        item.bills.some(
          (b) =>
            (b.billNo && b.billNo !== current.bill.billNo) ||
            (b.billId && b.billId !== current.bill.billId),
        )
      )
        throw new Error('原单标识不一致');
      if (item.status === 'unknown' && item.stage === current.stage)
        throw new Error('状态未变化，不能据此确定上次操作失败');
      if (
        item.stage !== 'new' &&
        (['created', 'submitted', 'audited'] as Stage[]).indexOf(
          current.stage,
        ) < (['created', 'submitted', 'audited'] as Stage[]).indexOf(item.stage)
      )
        throw new Error('状态回退，需在金蝶单独处理');
      item.bills = [current.bill];
      if (current.entries) item.entries = current.entries;
      delete item.candidates;
      item.stage = current.stage;
      item.verified = true;
      item.status = 'done';
      item.message = '已核实原单';
    } else if ('target' in decision) {
      if (
        item.action !== 'push' ||
        item.status !== 'unknown' ||
        item.stage !== 'audited' ||
        batch.kind !== 'subcontract' ||
        !decision.reason.trim()
      )
        throw new Error('请核实下推结果并填写依据');
      const targets = decision.target.split(/[,，]/).map((no) => no.trim());
      if (
        targets.some((no) => !no || /[\r\n]/.test(no)) ||
        targets.length !== new Set(targets).size
      )
        throw new Error('目标单号为空或重复');
      item.targetBills = targets;
      delete item.candidates;
      item.stage = 'pushed';
      item.status = 'done';
      item.message = '人工核实已下推 · ' + decision.reason.trim();
    } else if ('warehouse' in decision) {
      if (batch.center)
        throw new Error('已冻结价格和分配关系，请复制失败明细并重新预检');
      if (
        !canRun(batch.kind, item, 'create') ||
        item.status !== 'failed' ||
        !decision.warehouse.trim()
      )
        throw new Error('仅能修正明确创建失败的分组');
      for (const line of item.lines) {
        next.corrections.push({
          row: line.sourceRow,
          before: line.warehouse,
          after: decision.warehouse.trim(),
          operator: next.operator,
        });
        line.warehouse = decision.warehouse.trim();
      }
      item.message = '已修正仓库，需重新核对后重试';
    } else {
      if (item.status !== 'unknown' || !decision.reason.trim())
        throw new Error('请填写金蝶核对依据');
      item.status = 'failed';
      item.message =
        '已人工确认未' +
        actionLabels[item.action] +
        '：' +
        decision.reason.trim();
    }
    item.attempts.push({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action: item.action,
      result: item.status,
      message: item.message,
    });
    await persistBatch(batch, next);
    return next;
  });
}
