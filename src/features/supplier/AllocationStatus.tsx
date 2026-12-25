import { RangePager } from '@/components/shared/RangePager';
import { useMemo, useState } from 'react';
import type { ReceiptAllocation } from './receiptAllocation';
import { formatQty } from './timeliness';

function Entries<T>({
  label,
  rows,
  describe,
}: {
  label: string;
  rows: T[];
  describe: (row: T) => string;
}) {
  const [requested, setPage] = useState(0);
  const page = Math.max(
    0,
    Math.min(requested, Math.ceil(rows.length / 50) - 1),
  );
  if (!rows.length) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer font-medium">
        {label} · {rows.length} 条
      </summary>
      <RangePager
        label={label}
        size={50}
        page={page}
        count={rows.length}
        onPage={setPage}
      />
      <ol>
        {rows.slice(page * 50, (page + 1) * 50).map((row, i) => (
          <li key={i}>{describe(row)}</li>
        ))}
      </ol>
    </details>
  );
}

export function AllocationStatus({
  result,
  months,
}: {
  result: ReceiptAllocation;
  months: string[];
}) {
  const summary = useMemo(() => {
    const period = new Set(months);
    const prev = new Set(
      months.map((m) => String(Number(m.slice(0, 4)) - 1) + m.slice(4)),
    );
    const current = result.unmatched.filter((r) =>
      period.has(r.date.slice(0, 7)),
    );
    const previous = result.unmatched.filter((r) =>
      prev.has(r.date.slice(0, 7)),
    );
    const unrelated = result.nonPurchase.filter((r) =>
      period.has(r.date.slice(0, 7)),
    ).length;
    const differences = result.differences.filter((r) =>
      period.has(r.line.deliveryDate.slice(0, 7)),
    );
    const adjustments = result.adjustments.filter((r) =>
      period.has(r.date.slice(0, 7)),
    );
    const cross = current.filter((r) => r.supplier && r.amount != null).length;
    let estimate = 0;
    for (const list of result.byLine.values())
      for (const r of list)
        if (r.match === '交期顺序分摊' && period.has(r.date.slice(0, 7)))
          estimate++;
    return {
      current,
      previous,
      unrelated,
      differences,
      adjustments,
      cross,
      estimate,
    };
  }, [result, months]);
  const {
    current,
    previous,
    unrelated,
    differences,
    adjustments,
    cross,
    estimate,
  } = summary;
  if (
    !result.unmatched.length &&
    !result.excess &&
    !unrelated &&
    !estimate &&
    !differences.length &&
    !adjustments.length
  )
    return null;
  const describe = (r: ReceiptAllocation['unmatched'][number]) =>
    [
      r.match || '待核对',
      r.date,
      '原单 ' + (r.receiptNo || '—'),
      '原单分录 ' + (r.receiptEntry || '—'),
      '订单 ' + (r.billNo || '—'),
      '采购分录 ' + (r.entryId || '—'),
      r.materialNumber,
      formatQty(r.qty) + ' ' + (r.unit || '单位未提供'),
      r.amount == null ? '' : r.amount + ' ' + (r.currency || '币别未提供'),
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <details className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-xs leading-6">
      <summary className="cursor-pointer">
        来源核对 · 当期未匹配订单 {current.length} 行 · 累计量差异{' '}
        {differences.length} 行 · 补料冲减 {adjustments.length} 笔 ·
        销售出库来源 {unrelated} 行
      </summary>
      <p>
        覆盖所选月份全部供应商与单位。按实际单据日核对收退，累计量差异按采购交期归月。销售出库来源单列，排除在采购分析外。
      </p>
      <p>
        未匹配中 {cross} 行可按原单供应商计入金额。去年同期未匹配{' '}
        {previous.length} 行，其他窗口未匹配{' '}
        {result.unmatched.length - current.length - previous.length}{' '}
        行。按交期顺序分摊 {estimate} 行。
      </p>
      <p>
        全部取数范围超收{' '}
        {[...result.excessByUnit]
          .map(([u, q]) => formatQty(q) + ' ' + u)
          .join('、') || '0'}
        。超收不提高履约率。只冲减能与采购分录累计量核对一致的补料。
      </p>
      <Entries
        label="累计量待核实"
        rows={differences}
        describe={({ line, actual, target, reason }) =>
          [
            reason,
            line.supplier,
            line.billNo,
            '采购分录 ' + line.entryId,
            '实收分配 ' + formatQty(actual),
            '原单累计 ' + formatQty(target),
            line.unit,
          ].join(' · ')
        }
      />
      <Entries label="本期补料冲减" rows={adjustments} describe={describe} />
      <Entries label="本期未匹配" rows={current} describe={describe} />
      <Entries label="同期未匹配" rows={previous} describe={describe} />
    </details>
  );
}
