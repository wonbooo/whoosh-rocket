import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Table } from '../office/Common';
import { useAction } from '../office/useAction';
import { saveSheets } from '../office/files';
import type { OrderBatch } from '../orders/batches';
import { batchTrace, receiptSheets } from './trace';
import { formatOrigin } from './model';

export default function TicketDetails({ batch }: { batch: OrderBatch }) {
  const { busy, run, error } = useAction();
  const [filter, search] = useState('');
  const t = batch.center!;
  const rows = useMemo(() => batchTrace(batch), [batch]);
  const keyword = filter.trim().toLowerCase();
  const items = keyword
    ? rows.filter((v) =>
        [
          v.bill,
          v.entry,
          v.r.material,
          v.r.name,
          v.r.supplier,
          v.r.priceRef,
          ...v.sources.flatMap(({ row: r }) => [
            formatOrigin(r.origin),
            r.ref,
            r.entry,
            r.demand,
          ]),
        ].some((k) => k?.toLowerCase().includes(keyword)),
      )
    : rows;
  return (
    <section className="wo-wrap rounded-lg border p-3" aria-label="下单快照">
      <div className="wo-row spread">
        <div>
          <h3 className="font-medium">
            {batch.sheet} · {t.billType || '随表单'} · 组织 {t.org}
          </h3>
          <p className="wo-sub">
            核验于 {new Date(t.checked).toLocaleString()} · {items.length} /{' '}
            {rows.length} 条分录。金额按冻结价格计算，运费仅用于本机预算。
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={!!busy}
          onClick={() =>
            run('导出快照', () =>
              saveSheets(batch.filename + ' · 批次快照', receiptSheets(batch)),
            )
          }
        >
          {busy ? '正在导出…' : '导出批次快照'}
        </Button>
      </div>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      <input
        className="wo-field w-full"
        aria-label="搜索批次快照"
        placeholder="单号、分录、物料、供应商、价格依据、来源文件或需求"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      <Table
        size={10}
        key={keyword}
        columns={[
          '组 / 行',
          '单号 / 分录',
          '状态',
          '物料',
          '供应商',
          '数量',
          '含税单价',
          '未税单价',
          '税率',
          '含税金额',
          '分配运费',
          '币别',
          '计价口径',
          '价格依据',
          '来源分配',
        ]}
        items={items}
        render={(v) => [
          v.group + ' / ' + v.line,
          [v.bill, v.entry].filter(Boolean).join(' / ') || '—',
          v.status,
          v.r.material,
          v.r.supplier,
          v.r.qty + ' ' + v.r.unit,
          v.p?.gross ?? (v.r.priceSource === '临时估价' ? v.r.price : '—'),
          v.p?.net,
          v.p?.tax == null ? '—' : v.p.tax + '%',
          v.p?.amount,
          v.p ? v.freight : undefined,
          v.r.currency || '—',
          v.usage,
          [v.r.price && v.r.priceSource, v.r.priceRef, v.r.priceNote]
            .filter(Boolean)
            .join(' · ') || '—',
          <details key={v.r.id}>
            <summary className="cursor-pointer">{v.sources.length} 行</summary>
            {v.sources.map(({ row: r, index }) => (
              <p
                className="my-1 max-w-xs whitespace-normal break-all"
                key={index}
              >
                第 {index} 行 · {formatOrigin(r.origin)} · {r.qty} {r.unit}{' '}
                {[r.ref, r.entry, r.demand].filter(Boolean).join(' / ')}
              </p>
            ))}
          </details>,
        ]}
      />
      {t.draft.comment && (
        <p className="whitespace-pre-wrap break-all text-sm">
          采购依据 · {t.draft.comment}
        </p>
      )}
      {!!t.risks.length && (
        <details>
          <summary className="cursor-pointer">
            已确认风险 {t.risks.length} 项
          </summary>
          <ol className="list-decimal pl-5 text-xs">
            {t.risks.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
