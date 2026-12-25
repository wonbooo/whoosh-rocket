import { useState } from 'react';
import { ChartColumn, Check, ChevronDown, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ChartSketch } from './ChartSketch';
import { chartExamples, chartName } from './chartGuide';
import { orderedChartTypes, type Presentation } from './presentation';
import type { BoardTheme } from './themes';
import type { ChartType } from './types';

const common: ChartType[] = [
  'bar',
  'line',
  'pie',
  'kpi',
  'bar-horizontal',
  'bar-stacked',
  'area',
  'donut',
];
const more = orderedChartTypes()
  .map((c) => c.value)
  .filter((t) => !common.includes(t));

export function AddChart({
  onCancel,
  onAdd,
  theme,
}: {
  onCancel: () => void;
  onAdd: (choice: {
    chartType: ChartType;
    name: string;
    mode: Presentation;
  }) => void;
  theme: BoardTheme;
}) {
  const [mode, setMode] = useState<Presentation>('chart');
  const [type, setType] = useState<ChartType>('bar');
  const [name, setName] = useState('');
  const [expanded, setExpanded] = useState(false);
  const isChart = mode === 'chart';
  const shown = expanded
    ? [...common, ...more]
    : common.includes(type)
      ? common
      : [...common, type];
  const noun = isChart ? '图表' : '明细表';
  const label = '未命名' + noun;
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[92dvh] w-[min(94vw,39rem)] max-w-none grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-xl p-0">
        <div className="space-y-1 px-5 pb-3 pt-5">
          <DialogTitle>添加到看板</DialogTitle>
          <DialogDescription>
            选择图表或明细表，加入看板后点击新卡片，按提示选择表单和字段。
          </DialogDescription>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-2">
          <fieldset>
            <legend className="sr-only">展示方式</legend>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/65 p-1">
              {(['chart', 'detail'] as const).map((value) => {
                const Icon = value === 'chart' ? ChartColumn : Table2;
                return (
                  <label
                    key={value}
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-transparent py-2 text-sm text-muted-foreground has-[:checked]:border-border has-[:checked]:bg-background has-[:checked]:font-medium has-[:checked]:text-primary has-[:checked]:shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name="presentation"
                      value={value}
                      checked={mode === value}
                      onChange={() => setMode(value)}
                    />
                    <Icon className="size-4" aria-hidden />
                    {value === 'chart' ? '图表' : '明细表'}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="grid gap-1.5 text-sm">
            {noun}名称
            <Input
              maxLength={100}
              value={name}
              placeholder={label}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {isChart ? (
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm">图表类型</legend>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {shown.map((t) => (
                  <label
                    key={t}
                    className="relative grid min-w-0 cursor-pointer justify-items-center gap-1 rounded-lg border px-1 py-2 text-xs hover:bg-muted/70 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:font-medium has-[:checked]:text-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                  >
                    <input
                      className="sr-only"
                      type="radio"
                      name="chart-type"
                      value={t}
                      checked={type === t}
                      onChange={() => setType(t)}
                    />
                    <div className="h-10 w-16 sm:w-20">
                      <ChartSketch mini type={t} theme={theme} />
                    </div>
                    {chartName(t)}
                    {t === type && (
                      <Check
                        aria-hidden
                        className="absolute right-1 top-1 size-3.5"
                      />
                    )}
                  </label>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap items-start justify-between gap-2 text-xs leading-5 text-muted-foreground">
                <p className="min-w-36 flex-1" aria-live="polite">
                  {chartName(type)} · {chartExamples[type]}
                </p>
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="inline-flex items-center gap-1 font-medium text-primary"
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded
                    ? '收起更多图表'
                    : `更多图表（${common.length + more.length - shown.length}）`}
                  <ChevronDown
                    className={expanded ? 'size-3.5 rotate-180' : 'size-3.5'}
                  />
                </button>
              </div>
            </fieldset>
          ) : (
            <div className="space-y-3 rounded-lg border p-3">
              <div aria-hidden className="grid grid-cols-3 gap-x-3 gap-y-2">
                {Array.from({ length: 12 }, (_, i) => (
                  <div
                    key={i}
                    className={
                      i < 3
                        ? 'h-4 rounded bg-primary/20'
                        : 'h-2.5 rounded bg-muted'
                    }
                  />
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                逐行查看单据。配置时按顺序选列，还可以对数量或金额求和。
              </p>
            </div>
          )}
        </div>
        <DialogFooter className="mt-3 flex-row justify-end gap-2 border-t px-5 py-4 sm:space-x-0">
          <Button type="button" variant="ghost" onClick={onCancel}>
            取消
          </Button>
          <Button
            type="button"
            onClick={() =>
              onAdd({
                chartType: isChart ? type : 'bar',
                name: name.trim() || label,
                mode,
              })
            }
          >
            加入看板
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
