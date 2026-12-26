import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Chart } from '@antv/g2';
import { chartData, chartSpec, type ChartPalette } from './chartSpec';
import { chartTheme } from './chartTheme';
import {
  chartControls,
  canTexture,
  roughFinish,
  styleSpec,
  type ChartStyle,
} from './chartStyles';
import { plotWarning } from './extraSpec';
import { chartName } from './chartGuide';
import type { AggregatedRow } from './model';
import type { ChartType } from './types';
import { numericDistribution } from './moreCharts';

type PlotType = Exclude<ChartType, 'kpi' | 'liquid' | 'gauge'>;
type Selection = {
  dimension?: string;
  series?: string;
  data?: Selection;
  source?: { key?: string } | string;
  target?: { key?: string } | string;
  key?: string;
};

function selectedCategory(mark: Selection | undefined, type: PlotType) {
  if (!mark || numericDistribution(type)) return { dimension: '' };
  if (type === 'sankey' || type === 'chord') {
    const key =
      typeof mark.source === 'string'
        ? mark.source
        : (mark.source?.key ?? mark.key);
    if (key?.startsWith('出 · '))
      return {
        dimension: key.slice(4),
        series: (typeof mark.target === 'string'
          ? mark.target
          : mark.target?.key
        )?.slice(4),
      };
    return { dimension: '' };
  }
  const row = mark.data?.dimension != null ? mark.data : mark;
  return {
    dimension: String(row.dimension ?? ''),
    series:
      type === 'sunburst' && row.series === '全部'
        ? undefined
        : row.series || undefined,
  };
}

export const G2Plot = memo(function G2Plot({
  rows,
  type,
  split,
  palette,
  dark,
  legend,
  seed,
  look,
  onPoint,
}: {
  rows: AggregatedRow[];
  type: PlotType;
  split: boolean;
  palette?: ChartPalette;
  dark: boolean;
  legend: string;
  seed: string;
  look: ChartStyle;
  onPoint?: (dimension: string, series?: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const click = useRef(onPoint);
  useEffect(() => {
    click.current = onPoint;
  }, [onPoint]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const [revision, retry] = useState(0);
  const data = useMemo(() => chartData(rows, split), [rows, split]);
  const warning = useMemo(
    () => plotWarning(type, data, split),
    [data, type, split],
  );
  const textured = roughFinish(look.finish) && canTexture(type);
  const useBrush = textured && data.length <= 1500;
  useEffect(() => {
    const node = container.current;
    if (!node || warning || !data.length) return;
    // G2 writes position:relative to its container. Keep the absolute sizing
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
          chart.on('element:click', (e: { data?: { data?: Selection } }) => {
            if (!disposed && click.current) {
              const { dimension, series } = selectedCategory(
                e.data?.data,
                type,
              );
              click.current(dimension, series);
            }
          });
          const spec = chartSpec(
            type,
            data,
            split,
            legend,
            small,
            palette,
            chartTheme(dark),
            seed,
          );
          const controls = chartControls(type, look);
          const style = {
            ...look,
            finish:
              !canTexture(type) || (!useBrush && roughFinish(look.finish))
                ? ('classic' as const)
                : look.finish,
            labels: controls.labels ? look.labels : undefined,
            grid: controls.grid ? look.grid : undefined,
          };
          const reduced =
            type === 'word-cloud' ||
            data.length > 1000 ||
            !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          chart.options(
            styleSpec(spec, style, palette?.colors ?? [], dark, reduced),
          );
          await chart.render();
        }
        if (!disposed) setStatus('ready');
      } catch (e) {
        if (!disposed) {
          if (import.meta.env.DEV) console.warn('图表绘制失败', type, e);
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
  }, [
    type,
    split,
    palette,
    dark,
    legend,
    seed,
    look,
    warning,
    data,
    useBrush,
    revision,
  ]);

  if (warning)
    return (
      <p
        role="alert"
        data-chart-state="failed"
        className="m-auto max-w-md p-3 text-sm leading-6 text-amber-700 dark:text-amber-300"
      >
        {warning}
      </p>
    );
  if (!data.length) return <p className="m-auto text-xs">没有可绘制的数据</p>;
  return (
    <>
      {textured && !useBrush && (
        <p className="text-xs" style={{ color: palette?.muted }}>
          超过 1,500 个标记，已用标准画笔显示全部数据。
        </p>
      )}
      <div
        className="relative min-h-0 min-w-0 flex-1"
        data-chart-state={status}
      >
        <div
          className="absolute inset-0"
          ref={container}
          role="img"
          aria-label={
            chartName(type) + ' · ' + legend + ' · ' + data.length + ' 个数据点'
          }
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
    </>
  );
});
