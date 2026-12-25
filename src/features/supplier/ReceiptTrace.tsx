import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SupplierPortrait } from './portrait';
import { formatRate } from './aggregate';
import { formatQty } from './timeliness';

export function ReceiptTrace({
  portrait,
  onClose,
}: {
  portrait: SupplierPortrait;
  onClose: () => void;
}) {
  const [page, setPage] = useState(0);
  const rows = portrait.traces ?? [];
  const units = new Map<
    string,
    { due: number; onTime: number; mature: number; matureOnTime: number }
  >();
  for (const r of rows) {
    const key = r.unit || '单位未提供';
    const group = units.get(key) ?? {
      due: 0,
      onTime: 0,
      mature: 0,
      matureOnTime: 0,
    };
    // 一行订单可拆为多次收货，只对分配后的量求和。
    const qty = r.onTimeQty + r.lateQty + r.undeliveredQty;
    group.onTime += r.onTimeQty;
    group.due += qty;
    if (r.mature) {
      group.mature += qty;
      group.matureOnTime += r.onTimeQty;
    }
    units.set(key, group);
  }
  const size = 30;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="left-auto right-0 top-0 flex h-dvh max-w-4xl translate-x-0 translate-y-0 flex-col sm:rounded-none">
        <DialogTitle>{portrait.supplier} · 到货分录追溯</DialogTitle>
        <DialogDescription>
          按订单要求交期归月。同一行分批收货时仅列各次分配的数量。按交期顺序分摊的记录请核对原单。
        </DialogDescription>
        <div className="max-h-44 shrink-0 space-y-2 overflow-auto">
          {[...units].map(([unit, n]) => (
            <div
              key={unit}
              className="rounded-lg border px-3 py-2 text-sm tabular-nums"
            >
              <p className="font-medium">
                {unit} · 已到期履约率{' '}
                {n.mature ? formatRate(n.matureOnTime / n.mature) : '未到期'}
                {' · 准时 '}
                {formatQty(n.matureOnTime)} / 应交 {formatQty(n.mature)}
              </p>
              <p className="text-muted-foreground">
                本期准时进度 {formatRate(n.due ? n.onTime / n.due : null)}
                {' · 准时 '}
                {formatQty(n.onTime)} / 应交 {formatQty(n.due)} · 未到期承诺{' '}
                {formatQty(n.due - n.mature)}
              </p>
            </div>
          ))}
        </div>
        <div className="min-h-0 overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="sticky top-0 bg-card">
              <tr>
                {[
                  '订单 / 分录',
                  '物料',
                  '是否到期',
                  '交期 / 实到',
                  '到货单 / 分录',
                  '关联依据',
                  '准时',
                  '迟交',
                  '未到',
                  '单位',
                ].map((t) => (
                  <th className="p-2" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * size, (page + 1) * size).map((r, i) => (
                <tr key={i} className="border-t">
                  {[
                    r.billNo + ' / ' + (r.entryId || '—'),
                    r.materialNumber || r.materialName,
                    r.mature ? '已到期' : '未到期',
                    r.deliveryDate + ' / ' + (r.actualDate || '—'),
                    (r.receiptNo || '—') + ' / ' + (r.receiptEntry || '—'),
                    r.match || '待到货',
                    formatQty(r.onTimeQty),
                    formatQty(r.lateQty),
                    formatQty(r.undeliveredQty),
                    r.unit || '—',
                  ].map((t, j) => (
                    <td className="p-2" key={j}>
                      {t}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex gap-4 text-sm">
          共 {rows.length} 条
          <button disabled={!page} onClick={() => setPage((p) => p - 1)}>
            上一页
          </button>
          <button
            disabled={(page + 1) * size >= rows.length}
            onClick={() => setPage((p) => p + 1)}
          >
            下一页
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
