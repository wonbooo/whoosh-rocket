import { useEffect, useRef, useState } from 'react';
import type { S2Options, SpreadSheet } from '@antv/s2';
import { pivotColumnWidth, sheetConfig, type SheetModel } from './sheetModel';
import { useAppearance } from '@/theme/appearance';

export function SheetCanvas({
  model,
  onPick,
  onFallback,
  compact = false,
}: {
  model: SheetModel;
  onPick?: (row: number, column: number) => void;
  onFallback?: () => void;
  compact?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const select = useRef(onPick);
  const dark = useAppearance((s) => s.scene.dark);
  const [state, update] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [retry, repeat] = useState(0);
  useEffect(() => {
    select.current = onPick;
  }, [onPick]);
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    let disposed = false,
      frame = 0,
      busy = false,
      pending = false;
    let width = 0,
      height = 0;
    let sheet: SpreadSheet | undefined;
    // A small scrollable viewport replaces thousands of React cells. Isolate
    // the instance so an old asynchronous render cannot overwrite a new one.
    const mount = document.createElement('div');
    root.append(mount);
    update('loading');
    async function paint() {
      if (disposed || !root || !root.clientWidth || !root.clientHeight) return;
      if (busy) {
        pending = true;
        return;
      }
      if (width === root.clientWidth && height === root.clientHeight) return;
      width = root.clientWidth;
      height = root.clientHeight;
      busy = true;
      try {
        if (!sheet) {
          const [{ PivotSheet, TableSheet, S2Event }] = await Promise.all([
            import('@antv/s2'),
            import('@antv/s2/dist/s2.min.css'),
          ]);
          if (disposed) return;
          const pivot = !!model.pivot;
          const options: S2Options = {
            width,
            height,
            showDefaultHeaderActionIcon: !pivot,
            tooltip: { enable: false },
            frozen: pivot
              ? { rowHeader: true }
              : { colCount: width >= 480 && model.headers.length > 1 ? 2 : 1 },
            interaction: {
              copy: { enable: true },
              hoverHighlight: true,
              resize: true,
            },
            style: {
              layoutWidthType: 'adaptive',
              dataCell: { height: compact ? 29 : 34 },
              colCell: {
                width: pivot ? pivotColumnWidth(model.headers) : 136,
                widthByField: pivot ? undefined : { rowId: 56 },
                hideValue: pivot,
              },
            },
          };
          const Sheet = pivot ? PivotSheet : TableSheet;
          const current = new Sheet(mount, sheetConfig(model), options);
          sheet = current;
          current.setThemeCfg({ name: dark ? 'dark' : 'default' });
          if (pivot) {
            current.on(S2Event.DATA_CELL_CLICK, (event) => {
              if (disposed) return;
              const meta = current.getCell(event.target)?.getMeta() as {
                query?: { rowId?: string; colId?: string };
              };
              const row = Number(meta?.query?.rowId),
                col = Number(meta?.query?.colId);
              if (
                Number.isInteger(row) &&
                col >= 1 &&
                col < model.headers.length &&
                model.rows[row]
              )
                select.current?.(row, col);
            });
          }
          await current.render();
        } else {
          sheet.changeSheetSize(width, height);
          await sheet.render(false);
        }
        if (!disposed) update('ready');
      } catch (e) {
        if (!disposed) {
          if (import.meta.env.DEV) console.warn('S2 表格加载失败', e);
          update('failed');
        }
      } finally {
        busy = false;
        if (pending && !disposed) {
          pending = false;
          schedule();
        }
      }
    }
    function schedule() {
      if (frame || disposed) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        void paint();
      });
    }
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(schedule);
    observer?.observe(root);
    void paint();
    return () => {
      disposed = true;
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      sheet?.destroy();
      mount.remove();
    };
  }, [model, dark, compact, retry]);
  return (
    <div
      className="relative h-full min-h-24 w-full min-w-0 overflow-hidden rounded-lg"
      data-sheet-state={state}
    >
      <div
        role="region"
        aria-label={model.pivot ? 'S2 透视表' : 'S2 明细表'}
        className="absolute inset-0 overflow-hidden"
        ref={host}
      />
      {state === 'loading' && (
        <p
          role="status"
          className="absolute inset-0 grid place-content-center text-xs"
        >
          正在加载交互表格…
        </p>
      )}
      {state === 'failed' && (
        <div
          className="absolute inset-0 flex flex-wrap items-center justify-center gap-2 bg-background p-2 text-xs"
          role="alert"
        >
          交互表格暂时不可用
          <button
            type="button"
            className="underline"
            onClick={() => repeat((n) => n + 1)}
          >
            重新加载
          </button>
          {onFallback && (
            <button type="button" className="underline" onClick={onFallback}>
              使用普通表格
            </button>
          )}
        </div>
      )}
    </div>
  );
}
