import { Link } from 'react-router-dom';
import { findBatchGroup, needsReview, type OrderBatch } from './batches';
import { batchLabels } from './types';

export function BatchList({
  batches,
  needle = '',
}: {
  batches: OrderBatch[];
  needle?: string;
}) {
  if (!batches.length)
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        当前范围暂无批次
      </p>
    );
  return (
    <ul className="divide-y rounded-xl border bg-background/80 text-sm">
      {batches.map((b) => {
        const count = needsReview(b);
        const index = findBatchGroup(b, needle);
        const focus = index >= 0 ? index : findBatchGroup(b);
        const replanned = b.items.filter(
          (i) => i.status === 'replanned',
        ).length;
        const failures = b.items.filter((i) => i.status === 'failed').length;
        const ready = b.items.filter(
          (i) => i.status === 'ready' || i.status === 'sending',
        ).length;
        return (
          <li key={b.id}>
            <Link
              to={
                '/batches/' +
                encodeURIComponent(b.id) +
                (focus >= 0 ? '?group=' + (focus + 1) : '')
              }
              className="flex flex-wrap items-center gap-3 p-4 hover:bg-muted/70"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{b.filename}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {batchLabels[b.kind].form} · {b.operator} ·{' '}
                  {new Date(b.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 truncate text-xs">
                  {b.items
                    .flatMap((i) => i.bills.map((v) => v.billNo || v.billId))
                    .join('、')}
                </p>
              </div>
              <span>
                已创建 {b.items.filter((i) => i.bills.length).length} /{' '}
                {b.items.length}
              </span>
              {replanned > 0 && <span>已转草稿 {replanned}</span>}
              {ready > 0 && <span>待完成 {ready}</span>}
              {count > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  待核实 {count}
                </span>
              )}
              {failures > 0 && (
                <span className="text-destructive">失败 {failures}</span>
              )}
              <span className="text-[var(--metric)]">
                {needle && index >= 0
                  ? '定位第 ' + (index + 1) + ' 组'
                  : count
                    ? '核实原单'
                    : failures
                      ? '处理失败'
                      : ready
                        ? '继续处理'
                        : '查看回单'}{' '}
                →
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
