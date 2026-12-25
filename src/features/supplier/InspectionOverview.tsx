import { formatRate } from './aggregate';
import { formatQty } from './timeliness';
import type { inspectionSummary, receiptCoverage } from './inspectionSummary';

export function InspectionSummary({
  rows,
  coverage,
  selected,
  select,
}: {
  rows: ReturnType<typeof inspectionSummary>;
  coverage?: ReturnType<typeof receiptCoverage>;
  selected?: string;
  select: (unit: string) => void;
}) {
  if (!rows.length && !coverage?.total) return null;
  const events = rows.reduce((n, r) => n + r.events, 0);
  return (
    <div className="mb-4 overflow-auto rounded-xl border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">已检数量合格率 · 按检验单日</h3>
        <span
          className={
            events
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-muted-foreground'
          }
        >
          全部单位共 {events} 条不合格分录
        </span>
      </div>
      {rows.length > 0 && (
        <table className="mt-2 w-full whitespace-nowrap text-right text-xs tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-2 text-left">检验单位</th>
              <th>检验分录</th>
              <th>已检数量</th>
              <th>合格数量</th>
              <th>不合格数量</th>
              <th>不合格分录</th>
              <th>合格率</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.unit}
                className={row.unit === selected ? 'bg-muted/70' : 'border-t'}
              >
                <td className="py-1 text-left">
                  <button
                    className="rounded px-2 py-1 underline underline-offset-2"
                    type="button"
                    onClick={() => select(row.unit)}
                    aria-pressed={row.unit === selected}
                    aria-label={'查看检验单位 ' + row.unit}
                  >
                    {row.unit}
                  </button>
                </td>
                <td>{row.lines}</td>
                <td>{formatQty(row.quantity)}</td>
                <td>{formatQty(row.qualified)}</td>
                <td>{formatQty(row.quantity - row.qualified)}</td>
                <td
                  className={
                    row.events
                      ? 'font-medium text-amber-700 dark:text-amber-400'
                      : ''
                  }
                >
                  {row.events}
                </td>
                <td>
                  {formatRate(
                    row.quantity > 0 ? row.qualified / row.quantity : null,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {coverage && coverage.total > 0 && (
        <p className="mt-3 border-t pt-2 text-xs leading-5 text-muted-foreground">
          同期按收料日共 {coverage.total} 行，标记来料检验 {coverage.marked}{' '}
          行，未标记 {coverage.unmarked} 行，标记未知 {coverage.unknown} 行。
          已标记中，检验量不足实收量的待核记录 {coverage.pending} 行，缺检验量{' '}
          {coverage.missingQuantity}{' '}
          行。未标记的收料需另核免检依据。收料和检验可能跨月。
        </p>
      )}
      {selected && (
        <p className="mt-2 text-xs text-muted-foreground">
          以下检验图表按 {selected} 展示。合格率分母仅含已检数量。
        </p>
      )}
    </div>
  );
}
