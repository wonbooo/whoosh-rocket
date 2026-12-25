import { lazy, Suspense, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { OrganizationScope } from './sourceRules';
import { panelStyle } from './boardPresentation';
import type { BoardTheme } from './themes';

const Evaluation = lazy(() =>
  import('@/features/supplier/SupplierEvaluationPage').then((m) => ({
    default: m.SupplierEvaluationPage,
  })),
);

export function SupplierReview({
  organization,
  theme,
}: {
  organization?: OrganizationScope;
  theme: BoardTheme;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border" style={panelStyle(theme)}>
      <button
        type="button"
        className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">
            履约率、质量、风险与综合评分
          </span>
          <span className="text-xs" style={{ color: theme.textMuted }}>
            展开后按上方组织读取六个月的原单。评价区可单独选供应商和月份，下方图表的自定义条件仅作用于图表。
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm">
          {open ? '收起评价' : '展开评价'}
          <ChevronDown className={'h-4 w-4 ' + (open ? 'rotate-180' : '')} />
        </span>
      </button>
      {open && (
        <div className="rounded-b-xl bg-background text-foreground">
          <Suspense fallback={<p className="p-4 text-sm">正在加载评价面板…</p>}>
            <Evaluation embedded={{ organization }} />
          </Suspense>
        </div>
      )}
    </section>
  );
}
