import { useState } from 'react';
import { RangePager } from '@/components/shared/RangePager';
import { orderDate, type OrderLine } from './types';

export function BatchLines({
  rows,
  label = '核对',
}: {
  rows: OrderLine[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const start = page * 50;
  return (
    <details
      className="mt-2 text-xs"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer">
        {label} {rows.length} 行
      </summary>
      {open && (
        <>
          <RangePager
            page={page}
            count={rows.length}
            size={50}
            label="明细"
            onPage={setPage}
          />
          {rows.slice(start, start + 50).map((r) => (
            <p key={r.id} className="my-1 break-all">
              第 {r.sourceRow} 行 · {r.materialNumber} × {r.qty}
              {r.unit} · {r.supplier} · {r.warehouse} · {orderDate(r)} ·{' '}
              {r.purchaser} {'owner' in r ? r.owner : ''}
            </p>
          ))}
        </>
      )}
    </details>
  );
}
