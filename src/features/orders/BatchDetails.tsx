import { useWriteBlocked } from '@/apis/kingdee/access';
import { useDecision } from '@/components/shared/useDecision';
import { Link } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  actionLabels,
  batchBusy,
  canRun,
  pendingVerification,
  stageLabels,
  statusText,
  type Action,
  type BatchItem,
  type OrderBatch,
} from './batches';
import { executeBatch, resolveItem, viewOriginal } from './operations';
import { RangePager } from '@/components/shared/RangePager';
import { BatchLines } from './BatchLines';
import { batchLabels, quantityText } from './types';
import { checkMasters } from './masterData';

const TicketDetails = lazy(() => import('../procurement/TicketDetails'));

export function BatchDetails({
  batch,
  focusGroup = -1,
}: {
  batch: OrderBatch;
  focusGroup?: number;
}) {
  const decision = useDecision();
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [expanded, expand] = useState(false);
  const [checking, setChecking] = useState(false);
  const busy = batchBusy(batch.id) || checking;
  const writeBlocked = useWriteBlocked();
  const handle = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setChecking(true);
    setError('');
    try {
      await fn();
      setSelected([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };
  const actions: Action[] =
    batch.kind === 'subcontract'
      ? ['submit', 'audit', 'push']
      : ['submit', 'audit'];
  const firstGroup =
    Number.isInteger(focusGroup) &&
    focusGroup >= 0 &&
    focusGroup < batch.items.length
      ? focusGroup
      : -1;
  const [cursor, setCursor] = useState(firstGroup);
  const [page, setPage] = useState(Math.max(0, Math.floor(firstGroup / 50)));
  const rowRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (cursor >= 0) rowRef.current?.focus();
  }, [cursor, page]);
  const pending = batch.items.flatMap((item, index) =>
    pendingVerification(item) ||
    item.status === 'failed' ||
    item.status === 'ready'
      ? [index]
      : [],
  );
  const showNext = () => {
    const next = pending.find((i) => i > cursor) ?? pending[0];
    if (next === undefined) return;
    if (next === cursor) rowRef.current?.focus();
    setCursor(next);
    setPage(Math.floor(next / 50));
  };
  const ordered = batch.items.some((i) => i.bills.length);
  const chosen = new Set(selected);
  const eligible = actions.map((action) => ({
    action,
    ids: batch.items
      .filter((i) => canRun(batch.kind, i, action))
      .map((i) => i.id),
  }));
  const pendingIds = batch.items
    .filter((i) => i.status === 'ready' && canRun(batch.kind, i, 'create'))
    .map((i) => i.id);
  const run = async (action: Action, ids: string[]) => {
    const targets = new Set(ids);
    if (action === 'create') {
      const lines = batch.items
        .filter((i) => targets.has(i.id))
        .flatMap((i) => i.lines);
      const data = batch.center
        ? { issues: [], unverified: [] }
        : await checkMasters(lines);
      if (data.issues.length) throw new Error(data.issues.join('，'));
      if (
        !(await decision.confirm(
          [
            '仅创建选定的 ' + ids.length + ' 组，合计 ' + quantityText(lines),
            batch.filename +
              ' · ' +
              batch.operator +
              ' · 原业务日 ' +
              batch.documentDate,
            batch.center
              ? '将按冻结快照重新检查资料、在途、价格及审批。'
              : batch.kind === 'aftersale'
                ? '估价和含税单价使用默认值 0.01'
                : '',
            ...data.unverified,
            '请确认已核对金蝶原单、组织、仓库和数量。',
          ].join('\n'),
        ))
      )
        return;
    } else if (
      !(await decision.confirm(
        [
          '确认' + actionLabels[action] + '选中的 ' + ids.length + ' 张单据？',
          ...batch.items
            .filter((i) => targets.has(i.id))
            .map((i) =>
              [
                i.bills[0].billNo,
                i.lines[0].supplier,
                quantityText(i.lines),
              ].join(' · '),
            ),
          action === 'push'
            ? '将按金蝶默认转换规则生成采购订单。请先确认没有重复下推。'
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
      ))
    )
      return;
    await executeBatch(batch, action, ids);
  };
  const verify = async (item: BatchItem) => {
    const number = item.bills.length
      ? undefined
      : (
          await decision.prompt(
            '请输入已在金蝶查到的原单单号。系统将比对供应商、物料、数量及原单返回的仓库、交期等字段。',
            '原单单号',
          )
        )?.trim();
    if (!number && !item.bills.length) return;
    const viewed = await viewOriginal(batch, item, number);
    if (
      number &&
      !(await decision.confirm(
        [
          '关联 ' +
            viewed.bill.billNo +
            ' · ' +
            viewed.bill.supplier +
            ' · ' +
            stageLabels[viewed.stage],
          viewed.createdAt,
          ...viewed.materialLines,
          '请在金蝶逐行核对组织、仓库、交期和操作人后确认。',
        ].join('\n'),
      ))
    )
      return;
    await resolveItem(batch, item.id, { bill: viewed });
  };
  const unresolved = batch.items.filter(pendingVerification).length;
  const failures = batch.items.filter((i) => i.status === 'failed').length;
  const failedIds = batch.items
    .filter((i) => i.status === 'failed' && canRun(batch.kind, i, 'create'))
    .map((i) => i.id);
  return (
    <section className="space-y-3 text-sm">
      {decision.dialog}
      <header>
        <p className="font-semibold">
          {batchLabels[batch.kind].form} · {batch.filename}
        </p>
        <p className="mt-1 break-all text-xs text-muted-foreground">
          {batch.sheet} · {batch.operator} · 业务日 {batch.documentDate} ·{' '}
          {new Date(batch.createdAt).toLocaleString()} · 批次 {batch.id}
        </p>
      </header>
      <div
        role="status"
        className="flex flex-wrap gap-4 rounded-lg bg-muted/60 p-3"
      >
        {batch.center ? (
          <span>
            原始需求 {batch.center.draft.rows.length} 行 · 分单后{' '}
            {batch.sourceRows} 行
          </span>
        ) : (
          <span>原表 {batch.sourceRows} 行</span>
        )}
        <span>排除 {batch.excluded.length} 行</span>
        <span>
          已创建 {batch.items.filter((i) => i.bills.length).length} 组
        </span>
        <span>未发送 {pendingIds.length} 组</span>
        <span>失败 {failures} 组</span>
        <span>待核实 {unresolved} 组</span>
        {!!pending.length && (
          <button className="underline" type="button" onClick={showNext}>
            {cursor >= 0 && pending.length > 1 ? '下一处待处理' : '定位待处理'}
          </button>
        )}
        {busy && <b>正在处理，离开页面不会撤销已发送的操作。</b>}
      </div>
      {batch.center && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              type="button"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? '收起批次快照' : '查看快照与价格'}
            </Button>
            <span className="text-xs text-muted-foreground">
              版本 {batch.center.draft.rev} ·{' '}
              {batch.center.approval ? '已关联主管复核' : '无需团队复核'}
            </span>
            {pending.length > 0 && !busy && (
              <Link
                className="text-xs underline"
                to="/orders?center=exceptions"
              >
                前往异常处理
              </Link>
            )}
          </div>
          {expanded && (
            <Suspense fallback={<p>正在读取快照…</p>}>
              <TicketDetails batch={batch} />
            </Suspense>
          )}
        </>
      )}
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      <RangePager
        page={page}
        size={50}
        count={batch.items.length}
        label="分组"
        onPage={(next) => {
          setPage(next);
          setCursor(-1);
        }}
      />
      {ordered && batch.items.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span>已选 {selected.length} 张</span>
          {eligible
            .filter((a) => a.ids.length > 0)
            .map(({ action, ids }) => (
              <Button
                key={action}
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setSelected(ids)}
              >
                选中全部可{actionLabels[action]}的 {ids.length} 张
              </Button>
            ))}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || !selected.length}
            onClick={() => setSelected([])}
          >
            取消选择
          </Button>
        </div>
      )}
      <div
        className="max-h-[56vh] min-h-[180px] overflow-x-auto overflow-y-auto rounded-lg border"
        role="region"
        aria-label="批次回单"
        tabIndex={0}
      >
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              {['供应商 / 数量', '单号', '本次结果', '处理'].map((c) => (
                <th key={c} className="px-3 py-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {batch.items
              .slice(page * 50, page * 50 + 50)
              .map((item, localIndex) => {
                const index = page * 50 + localIndex;
                const active = index === cursor;
                const bill = item.bills[0];
                const selectable = actions.some((a) =>
                  canRun(batch.kind, item, a),
                );
                return (
                  <tr
                    key={item.id}
                    className={
                      'scroll-mt-12 border-t align-top ' +
                      (active ? 'bg-muted/70 outline-offset-[-2px]' : '')
                    }
                    ref={active ? rowRef : undefined}
                    tabIndex={active ? -1 : undefined}
                    aria-current={active ? 'true' : undefined}
                  >
                    <td className="p-3">
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          aria-label={
                            '选择单据 ' +
                            (bill?.billNo || bill?.billId || item.id)
                          }
                          disabled={busy || !selectable}
                          checked={chosen.has(item.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, item.id]
                                : selected.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>
                          <span className="text-xs text-muted-foreground">
                            第 {index + 1} 组 ·{' '}
                          </span>
                          {item.lines[0].supplier}
                        </span>
                      </label>
                      <span className="text-xs text-muted-foreground">
                        {quantityText(item.lines)}
                      </span>
                      <BatchLines rows={item.lines} />
                    </td>
                    <td className="p-3">
                      {bill?.billNo || bill?.billId || '—'}
                      {item.candidates?.map((v, i) => (
                        <p key={i} className="text-xs">
                          待核对 {v.billNo || '无单号'} · 内码{' '}
                          {v.billId || '无'}
                        </p>
                      ))}
                      {item.targetBills?.map((no) => (
                        <p key={no}>目标 {no}</p>
                      ))}
                    </td>
                    <td className="max-w-xs break-words p-3">
                      <span
                        className={
                          item.status === 'failed'
                            ? 'text-destructive'
                            : item.status === 'unknown'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'font-medium'
                        }
                      >
                        {statusText(item)}
                      </span>
                      <p className="text-xs">{item.message}</p>
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer">操作记录</summary>
                        {item.attempts.map((a) => (
                          <p key={a.id} className="break-all">
                            <span className="select-all">尝试编号 {a.id}</span>
                            {' · '}
                            {new Date(a.at).toLocaleString()} ·{' '}
                            {actionLabels[a.action]} ·{' '}
                            {
                              {
                                replanned: '已转新草稿',
                                ready: '未发送',
                                sending: '处理中',
                                failed: '失败',
                                unknown: '待核实',
                                done: '成功',
                              }[a.result]
                            }{' '}
                            {a.message} · {a.id}
                          </p>
                        ))}
                      </details>
                    </td>
                    <td className="p-2">
                      {canRun(batch.kind, item, 'create') && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy || writeBlocked}
                          onClick={() =>
                            void handle(() => run('create', [item.id]))
                          }
                        >
                          {item.status === 'ready' ? '继续创建' : '重试本组'}
                        </Button>
                      )}
                      {!batch.center &&
                        item.status === 'failed' &&
                        item.action === 'create' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={async () => {
                              const warehouse = await decision.prompt(
                                '输入本组全部明细的新仓库编码，变更将记入本批次',
                                '修正仓库',
                                item.lines[0]?.warehouse,
                              );
                              if (warehouse)
                                void handle(() =>
                                  resolveItem(batch, item.id, { warehouse }),
                                );
                            }}
                          >
                            修正仓库
                          </Button>
                        )}
                      {item.status === 'unknown' && item.action === 'push' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={async () => {
                            const number = await decision.prompt(
                              '先在金蝶核对采购订单的源单、供应商和数量。填写本次已下推的所有目标单号，以英文逗号分隔。',
                              '核实下推结果',
                            );
                            if (!number) return;
                            const reason = await decision.prompt(
                              '请填写核对人和源单、目标单关联依据。确认后将关闭本次下推。',
                              '填写核对依据',
                            );
                            if (reason)
                              void handle(() =>
                                resolveItem(batch, item.id, {
                                  target: number,
                                  reason,
                                }),
                              );
                          }}
                        >
                          核实目标单
                        </Button>
                      )}
                      {(bill || item.status === 'unknown') &&
                        !(
                          item.action === 'push' && item.status === 'unknown'
                        ) &&
                        item.stage !== 'pushed' && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handle(() => verify(item))}
                          >
                            核实原单
                          </Button>
                        )}
                      {item.status === 'unknown' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={async () => {
                            const reason = await decision.prompt(
                              '仅在已向金蝶确认本次未' +
                                actionLabels[item.action] +
                                '时填写核对人及依据。查询为空不能证明操作失败。',
                              '填写核对人及依据',
                            );
                            if (
                              reason &&
                              (await decision.confirm(
                                '确认本次操作确实未生效，解除本组重试锁定？',
                              ))
                            )
                              void handle(() =>
                                resolveItem(batch, item.id, { reason }),
                              );
                          }}
                        >
                          确认未{actionLabels[item.action]}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {batch.excluded.length > 0 && (
        <BatchLines rows={batch.excluded} label="已排除" />
      )}
      {batch.corrections.length > 0 && (
        <details>
          <summary>人工更正 {batch.corrections.length} 处</summary>
          {batch.corrections.map((c, i) => (
            <p key={i}>
              第 {c.row} 行 · {c.before || '空'} → {c.after} · {c.operator}
            </p>
          ))}
        </details>
      )}
      <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-background py-3">
        <span className="mr-auto text-xs text-muted-foreground">
          {writeBlocked
            ? '当前仅可核对，已暂停金蝶写入'
            : '仅操作状态已核实的回单，最终权限由金蝶校验'}
        </span>
        {pendingIds.length > 1 && (
          <Button
            disabled={busy || writeBlocked}
            onClick={() => void handle(() => run('create', pendingIds))}
          >
            继续创建未发送的 {pendingIds.length} 组
          </Button>
        )}
        {failedIds.length > 1 && (
          <Button
            disabled={busy || writeBlocked}
            onClick={() => void handle(() => run('create', failedIds))}
          >
            重试失败的 {failedIds.length} 组
          </Button>
        )}
        {ordered &&
          eligible.map(({ action, ids }) => (
            <Button
              key={action}
              variant={action === 'submit' ? 'default' : 'outline'}
              disabled={
                busy ||
                writeBlocked ||
                selected.length === 0 ||
                ids.filter((id) => chosen.has(id)).length !== chosen.size
              }
              onClick={() => void handle(() => run(action, selected))}
            >
              {actionLabels[action]}
            </Button>
          ))}
      </footer>
    </section>
  );
}
