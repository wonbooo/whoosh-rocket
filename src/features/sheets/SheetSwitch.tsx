import { useState, type ReactNode } from 'react';
import { SheetCanvas } from './SheetCanvas';
import type { SheetModel } from './sheetModel';

export function SheetSwitch({
  model,
  initial = 'plain',
  children,
  onPick,
  compact = false,
  summary,
  hint,
}: {
  model: SheetModel;
  children: ReactNode | (() => ReactNode);
  initial?: 's2' | 'plain';
  onPick?: (row: number, column: number) => void;
  compact?: boolean;
  summary?: ReactNode;
  hint?: string;
}) {
  const [mode, choose] = useState(initial);
  const enabled = mode === 's2';
  const plain = () => (typeof children === 'function' ? children() : children);
  if (!model.rows.length || !model.headers.length) return plain();
  return (
    <>
      <div
        className="flex shrink-0 flex-wrap items-center gap-2 pb-2 text-xs"
        data-no-export=""
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="inline-flex shrink-0 items-center rounded-lg border p-0.5"
          role="group"
          aria-label="表格视图"
        >
          {(['plain', 's2'] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              className="rounded-md px-2 py-1 font-medium hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => choose(id)}
            >
              {id === 'plain'
                ? '普通表格'
                : model.pivot
                  ? 'S2 透视表'
                  : 'S2 明细表'}
            </button>
          ))}
        </div>
        {enabled && (
          <span className="max-w-full opacity-75">
            {hint ?? model.rows.length + ' 行'} ·{' '}
            {model.pivot ? '点击结果查看来源' : '拖动列边缘调整宽度'} ·
            选区可复制
          </span>
        )}
      </div>
      {enabled ? (
        <div
          className={
            compact ? 'flex min-h-24 flex-1 flex-col' : 'flex min-w-0 flex-col'
          }
          style={
            compact
              ? undefined
              : {
                  height:
                    'min(52vh,' +
                    Math.max(145, model.rows.length * 34 + 63) +
                    'px)',
                }
          }
        >
          <div className="min-h-24 flex-1">
            <SheetCanvas
              model={model}
              onPick={onPick}
              compact={compact}
              onFallback={() => choose('plain')}
            />
          </div>
          {summary}
        </div>
      ) : (
        plain()
      )}
    </>
  );
}
