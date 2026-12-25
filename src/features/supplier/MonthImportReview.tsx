import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  monthDifference,
  paymentComparison,
  type AftersaleMonth,
  type AftersaleUpload,
} from './aftersaleQuality';

export interface MonthImportPlan {
  file: string;
  expected: AftersaleMonth[];
  parsed: AftersaleUpload;
}

export function MonthImportReview({
  plan,
  saving,
  onSave,
  onCancel,
}: {
  plan: MonthImportPlan;
  saving: boolean;
  onSave: (selected: AftersaleMonth[]) => void;
  onCancel: () => void;
}) {
  const { expected, parsed, file } = plan;
  const [selected, setSelected] = useState(
    () => new Set(parsed.months.length === 1 ? [parsed.months[0].month] : []),
  );
  const rows = useMemo(() => {
    const existing = new Map(expected.map((m) => [m.month, m]));
    return parsed.months.map((next) => {
      const current = existing.get(next.month);
      return {
        next,
        current,
        diff: monthDifference(current, next),
        company: paymentComparison(current, next, 'companyPay'),
        factory: paymentComparison(current, next, 'factoryPay'),
      };
    });
  }, [parsed, expected]);
  const chosen = rows.filter(({ next }) => selected.has(next.month));
  const replaced = chosen.filter(({ current }) => current).length;
  const added = chosen.length - replaced;
  return (
    <section
      aria-label="月表导入预览"
      className="flex min-h-0 flex-col gap-3 text-sm"
    >
      <div>
        <p className="break-all font-semibold">
          {file} · {rows.length} 个月份
        </p>
        <p className="mt-1 text-muted-foreground">
          选中的已有月份会整月覆盖。按同厂家未匹配行估计变更，统计字段相同的行也保留。赔付按已填金额汇总，单位为元。
        </p>
        {!!(parsed.skipped.noDate || parsed.skipped.noSupplier) && (
          <p className="mt-1 text-amber-700 dark:text-amber-300">
            将跳过缺登记日期 {parsed.skipped.noDate} 行、缺厂家{' '}
            {parsed.skipped.noSupplier} 行。
          </p>
        )}
      </div>
      {rows.length > 1 && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={saving}
            className="underline"
            onClick={() =>
              setSelected(new Set(rows.map((row) => row.next.month)))
            }
          >
            全选月份
          </button>
          {rows.some((row) => row.current) &&
            rows.some((row) => !row.current) && (
              <button
                type="button"
                disabled={saving}
                className="underline"
                onClick={() =>
                  setSelected(
                    new Set(
                      rows
                        .filter((row) => !row.current)
                        .map((row) => row.next.month),
                    ),
                  )
                }
              >
                仅选新增月份
              </button>
            )}
          <button
            type="button"
            disabled={saving || !selected.size}
            className="underline"
            onClick={() => setSelected(new Set())}
          >
            取消全选
          </button>
        </div>
      )}
      <div className="min-h-20 space-y-2 overflow-y-auto pr-1">
        {rows.map(({ next, current, diff, company, factory }) => (
          <label
            key={next.month}
            className={
              'flex cursor-pointer items-start gap-2 rounded-lg border p-3 ' +
              (selected.has(next.month) ? 'border-primary bg-muted/60' : '')
            }
          >
            <input
              type="checkbox"
              className="mt-1 size-4 shrink-0"
              aria-label={'导入 ' + next.month}
              checked={selected.has(next.month)}
              disabled={saving}
              onChange={(e) => {
                const copy = new Set(selected);
                if (e.target.checked) copy.add(next.month);
                else copy.delete(next.month);
                setSelected(copy);
              }}
            />
            <span className="min-w-0 space-y-1">
              <span className="block font-semibold">
                {next.month} ·{' '}
                {current ? '覆盖 V' + (current.version ?? 1) : '新增月份'} ·{' '}
                {current?.events.length ?? 0} → {next.events.length} 行
              </span>
              <span className="block">
                新增 {diff.added} · 删除 {diff.removed} · 估计变更{' '}
                {diff.changed}
                {diff.repeated
                  ? ' · 另有 ' + diff.repeated + ' 行统计字段相同'
                  : ''}
              </span>
              <span className="flex flex-wrap gap-x-4 tabular-nums text-muted-foreground">
                <span>我司赔付 {company}</span>
                <span>厂家赔付 {factory}</span>
              </span>
            </span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <span className="mr-auto" role="status">
          已选 {chosen.length} / {rows.length} 个月 · 新增 {added} · 覆盖{' '}
          {replaced}
        </span>
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          放弃导入
        </Button>
        <Button
          disabled={saving || chosen.length === 0}
          onClick={() => onSave(chosen.map((row) => row.next))}
        >
          {saving
            ? '正在保存…'
            : replaced
              ? added
                ? '确认导入并覆盖'
                : '确认覆盖'
              : '确认导入'}
        </Button>
      </div>
    </section>
  );
}
