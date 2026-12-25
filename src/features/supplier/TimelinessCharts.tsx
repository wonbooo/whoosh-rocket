import { useEffect, useRef } from 'react';
import { Chart } from '@antv/g2';
import { chartTheme } from '@/features/analysis/chartTheme';
import { useColorMode } from '@/theme/mode';
import {
  formatQty,
  type LateBar,
  type MonthBar,
} from '@/features/supplier/timeliness';

interface StackPoint {
  name: string;
  series: string;
  value: number;
}

const LATE_SERIES = ['逾期已交货', '逾期未交货', '未到期未交货'] as const;
const MONTH_SERIES = [
  '准时已交货',
  '逾期已交货',
  '未到期未交货',
  '逾期未交货',
] as const;
const DARK_SERIES_COLOR: Record<string, string> = {
  准时已交货: '#16A34A',
  逾期已交货: '#EA580C',
  未到期未交货: '#0284C7',
  逾期未交货: '#E11D48',
};

const LIGHT_SERIES_COLOR: Record<string, string> = {
  准时已交货: '#087F79',
  逾期已交货: '#C4A574',
  未到期未交货: '#3AA89A',
  逾期未交货: '#8C6B45',
};

function lateChartLabel(bars: LateBar[]): string {
  const body = bars
    .map(
      (bar) =>
        `${bar.name} 逾期已交货 ${formatQty(bar.lateQty)}、逾期未交货 ${formatQty(bar.overdueQty)}、未到期未交货 ${formatQty(bar.pendingQty)}`,
    )
    .join('、');
  return `逾期与未交货：${body}`;
}

function monthChartLabel(bars: MonthBar[]): string {
  const body = bars
    .map(
      (bar) =>
        `${bar.month} 准时已交货 ${formatQty(bar.onTimeQty)}、逾期已交货 ${formatQty(bar.lateQty)}、未到期未交货 ${formatQty(bar.pendingQty)}、逾期未交货 ${formatQty(bar.overdueQty)}`,
    )
    .join('、');
  return `月度到货结构：${body}`;
}

function latePoints(bars: LateBar[]): StackPoint[] {
  return bars.flatMap((bar) =>
    LATE_SERIES.map((series) => ({
      name: bar.name,
      series,
      value:
        series === '逾期已交货'
          ? bar.lateQty
          : series === '逾期未交货'
            ? bar.overdueQty
            : bar.pendingQty,
    })),
  );
}

function monthPoints(bars: MonthBar[]): StackPoint[] {
  return bars.flatMap((bar) =>
    MONTH_SERIES.map((series) => ({
      name: bar.month,
      series,
      value:
        series === '准时已交货'
          ? bar.onTimeQty
          : series === '逾期已交货'
            ? bar.lateQty
            : series === '未到期未交货'
              ? bar.pendingQty
              : bar.overdueQty,
    })),
  );
}

export function LateArrivalChart({ bars }: { bars: LateBar[] }) {
  const names = bars.map((bar) => bar.name);
  return (
    <StackChart
      label={lateChartLabel(bars)}
      points={latePoints(bars)}
      names={names.slice().reverse()}
      series={[...LATE_SERIES]}
      horizontal
    />
  );
}

export function MonthArrivalChart({ bars }: { bars: MonthBar[] }) {
  return (
    <StackChart
      label={monthChartLabel(bars)}
      points={monthPoints(bars)}
      names={bars.map((bar) => bar.month)}
      series={[...MONTH_SERIES]}
      horizontal={false}
    />
  );
}

function StackChart({
  label,
  points,
  names,
  series,
  horizontal,
}: {
  label: string;
  points: StackPoint[];
  names: string[];
  series: string[];
  horizontal: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mode = useColorMode();
  const pointsRef = useRef(points);
  const namesRef = useRef(names);
  const seriesRef = useRef(series);
  pointsRef.current = points;
  namesRef.current = names;
  seriesRef.current = series;
  const signature = points
    .map((point) => `${point.name}:${point.series}:${point.value}`)
    .join('|');

  useEffect(() => {
    const node = container.current;
    const currentPoints = pointsRef.current;
    if (!node || currentPoints.length === 0) {
      return;
    }
    let chart: Chart | null = null;
    let width = -1;
    let height = -1;
    const render = () => {
      const nextWidth = node.clientWidth;
      const nextHeight = node.clientHeight;
      if (chart && nextWidth === width && nextHeight === height) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      chart?.destroy();
      chart = null;
      try {
        const currentNames = namesRef.current;
        const currentSeries = seriesRef.current;
        chart = new Chart({ container: node, autoFit: true });
        chart.options({
          type: 'interval',
          theme: chartTheme(mode === 'dark'),
          data: pointsRef.current,
          ...(horizontal
            ? { coordinate: { transform: [{ type: 'transpose' }] } }
            : {}),
          transform: [{ type: 'stackY' }],
          encode: { x: 'name', y: 'value', color: 'series' },
          scale: {
            x: { domain: currentNames },
            color: {
              domain: currentSeries,
              range: currentSeries.map(
                (item) =>
                  (mode === 'dark' ? DARK_SERIES_COLOR : LIGHT_SERIES_COLOR)[
                    item
                  ] ?? '#087F79',
              ),
            },
          },
          axis: { x: { title: false }, y: { title: false } },
          legend: { color: { position: 'bottom' } },
          tooltip: { title: 'name' },
        });
        void Promise.resolve(chart.render()).catch(() => {
          chart?.destroy();
          chart = null;
        });
      } catch {
        chart?.destroy();
        chart = null;
      }
    };
    render();
    const observer = new ResizeObserver(render);
    observer.observe(node);
    return () => {
      observer.disconnect();
      chart?.destroy();
    };
  }, [horizontal, mode, signature]);

  return (
    <div
      ref={container}
      className="h-full min-h-0 w-full flex-1"
      role="img"
      aria-label={label}
    />
  );
}
