import { useMemo, useState } from 'react';
import type { LayoutItem } from 'react-grid-layout';
import { buildQuadrant, type RateAxis } from '@/features/supplier/quadrant';
import { QuadrantChart } from '@/features/supplier/QuadrantChart';
import { DashboardGrid } from '@/features/supplier/DashboardGrid';
import type { SupplierPortrait } from '@/features/supplier/portrait';
import { RATE_TARGET } from '@/features/supplier/supplierTargets';

const LAYOUT_KEY = 'supplier-quadrant-layout';
const WIDGETS = [{ id: 'matrix', title: '四象限矩阵' }] as const;
const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: 'matrix', x: 0, y: 0, w: 12, h: 16, minW: 4, minH: 8 },
];

export function QuadrantPanel({
  portraits,
  ready,
  loading,
}: {
  portraits: SupplierPortrait[];
  ready: boolean;
  loading: boolean;
}) {
  const [axis, setAxis] = useState<RateAxis>('timeliness');
  const [chosenCurrency, setCurrency] = useState('');
  const model = useMemo(
    () => buildQuadrant(portraits, axis, chosenCurrency),
    [axis, portraits, chosenCurrency],
  );
  const xLabel = axis === 'timeliness' ? '已到期及时率' : '已检数量合格率';

  return (
    <section id="supplier-quadrant" className="mt-8 scroll-mt-24">
      <h2 className="mb-3 text-lg font-medium">供应商四象限矩阵</h2>
      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          正在汇总供应商指标…
        </p>
      ) : !ready ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          连接金蝶后，这里按真实供应商的及时率或合格率、采购金额和单量绘制。
        </p>
      ) : portraits.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          当前筛选下没有供应商。
        </p>
      ) : (
        <DashboardGrid
          storageKey={LAYOUT_KEY}
          widgets={[...WIDGETS]}
          defaultLayout={DEFAULT_LAYOUT}
          render={() => (
            <MatrixCard
              axis={axis}
              xLabel={xLabel}
              model={model}
              onAxis={setAxis}
              onCurrency={setCurrency}
            />
          )}
        />
      )}
    </section>
  );
}

function MatrixCard({
  axis,
  xLabel,
  model,
  onAxis,
  onCurrency,
}: {
  axis: RateAxis;
  xLabel: string;
  model: ReturnType<typeof buildQuadrant>;
  onAxis: (axis: RateAxis) => void;
  onCurrency: (currency: string) => void;
}) {
  const { points, target, meanAmount, summary, currency, currencies } = model;
  const yLabel = '采购含税额（万' + (currency ? ' ' + currency : '') + '）';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className="mb-2 flex flex-wrap items-center justify-between gap-3"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          横轴为{xLabel}，纵轴为按交期汇总的{yLabel}，气泡大小为采购单量。
          参考线为目标 {RATE_TARGET * 100}% 和当前币别的金额均值。
        </p>
        {currencies.length > 1 && (
          <label className="flex items-center gap-2 text-sm">
            采购币别
            <select
              className="rounded border border-current/20 bg-transparent px-2 py-1"
              aria-label="象限采购币别"
              value={currency}
              onChange={(event) => onCurrency(event.target.value)}
            >
              {currencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex rounded-lg border border-zinc-200 p-0.5 text-sm dark:border-zinc-700">
          {(
            [
              ['timeliness', '及时率'],
              ['quality', '合格率'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={axis === value}
              className={
                axis === value
                  ? 'rounded-md bg-[var(--metric)] px-3 py-1 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'rounded-md px-3 py-1 text-zinc-600 dark:text-zinc-300'
              }
              onClick={() => onAxis(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {meanAmount == null ? (
        <p className="my-auto text-center text-sm text-zinc-500 dark:text-zinc-400">
          当前范围没有同时具备{xLabel}
          、同币别采购金额和单量的供应商。可以切换指标或调整筛选。
        </p>
      ) : (
        <QuadrantChart
          yLabel={yLabel}
          points={points}
          target={target}
          meanAmount={meanAmount}
          xLabel={xLabel}
        />
      )}
      <p className="mt-3 shrink-0 text-sm text-zinc-600 dark:text-zinc-300">
        {summary}
      </p>
    </div>
  );
}
