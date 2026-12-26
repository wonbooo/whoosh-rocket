import { useEffect, useRef, useState } from 'react';
import type { Chart } from '@antv/g2';

export type ChartSetup = (
  chart: Chart,
  compact: boolean,
  active: () => boolean,
) => void;
export function ChartCanvas({
  setup,
  label,
  useBrush = false,
  fillHeight = false,
  empty = false,
}: {
  setup: ChartSetup;
  label: string;
  useBrush?: boolean;
  fillHeight?: boolean;
  empty?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const [revision, retry] = useState(0);
  useEffect(() => {
    const node = container.current;
    if (!node || empty) return;
    // G2 writes position:relative to its container. Keep the flex sizing
    // element separate so removing a canvas never collapses the next plot.
    const mount = document.createElement('div');
    mount.style.cssText = 'width:100%;height:100%';
    node.appendChild(mount);
    let chart: Chart | undefined;
    let disposed = false,
      rendering = false,
      pending = false;
    let width = 0,
      height = 0,
      compact = false,
      frame = 0;
    setStatus('loading');
    // Keep the canvas and its listeners across grid drags. Coalesce resize bursts
    // and never start a second G2 render while an asynchronous layout is running.
    async function draw() {
      if (!node || disposed || !node.clientWidth || !node.clientHeight) return;
      if (rendering) {
        pending = true;
        return;
      }
      const w = node.clientWidth,
        h = node.clientHeight;
      if (w === width && h === height) return;
      width = w;
      height = h;
      const small = h < 220 || w < 320;
      rendering = true;
      try {
        if (chart && compact === small) await chart.changeSize(w, h);
        else {
          compact = small;
          chart?.destroy();
          chart = undefined;
          const [{ Chart }, plugin] = await Promise.all([
            import('@antv/g2'),
            useBrush
              ? import('@antv/g-plugin-rough-canvas-renderer')
              : undefined,
          ]);
          if (disposed) return;
          chart = new Chart({
            container: mount,
            width: w,
            height: h,
            ...(plugin
              ? {
                  plugins: [
                    new plugin.Plugin({
                      roughRendering: (element) => {
                        if (element.className !== 'element') return false;
                        // G 6 keeps Rough-specific attributes outside parsedStyle. The
                        // renderer reads parsedStyle, so copy only the brush parameters.
                        const pen = element.parsedStyle as Record<
                          string,
                          unknown
                        >;
                        for (const key of [
                          'fillStyle',
                          'roughness',
                          'bowing',
                          'seed',
                          'fillWeight',
                          'hachureGap',
                          'hachureAngle',
                          'dashOffset',
                          'dashGap',
                          'preserveVertices',
                        ]) {
                          const value = element.getAttribute(key);
                          if (value != null) pen[key] = value;
                        }
                        if (!pen.lineWidth) pen.lineWidth = 1.25;
                        return true;
                      },
                    }),
                  ],
                }
              : {}),
          });
          setup(chart, small, () => !disposed);
          await chart.render();
        }
        if (!disposed) setStatus('ready');
      } catch (e) {
        if (!disposed) {
          if (import.meta.env.DEV) console.warn('图表绘制失败', e);
          setStatus('failed');
        }
      } finally {
        rendering = false;
        if (disposed) chart?.destroy();
        if (pending && !disposed) {
          pending = false;
          schedule();
        }
      }
    }
    function schedule() {
      if (disposed || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        void draw();
      });
    }
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(schedule);
    observer?.observe(node);
    void draw();
    return () => {
      disposed = true;
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      mount.remove();
      if (!rendering) chart?.destroy();
    };
  }, [setup, useBrush, revision, empty]);
  if (empty)
    return (
      <div
        role="img"
        aria-label={label}
        className="grid h-full min-h-0 w-full flex-1 place-items-center text-xs text-muted-foreground"
      >
        暂无可绘图数据
      </div>
    );
  return (
    <div
      className={
        'relative flex min-h-0 min-w-0 w-full flex-1 flex-col' +
        (fillHeight ? ' h-full' : '')
      }
      data-chart-state={status}
    >
      <div
        className="relative min-h-0 w-full flex-1"
        ref={container}
        role="img"
        aria-label={label}
      />
      {status === 'loading' && (
        <span
          className="pointer-events-none absolute inset-0 grid place-content-center text-xs"
          role="status"
        >
          正在绘图…
        </span>
      )}
      {status === 'failed' && (
        <div
          role="alert"
          className="absolute inset-0 grid place-content-center gap-2 rounded-md bg-background p-2 text-sm"
        >
          图表绘制失败，请检查字段或调整图形样式。
          <button className="underline" onClick={() => retry((n) => n + 1)}>
            重新绘制
          </button>
        </div>
      )}
    </div>
  );
}
