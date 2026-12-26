import { useCallback, useMemo } from 'react';
import { ChartCanvas, type ChartSetup } from '../analysis/ChartCanvas';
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
  const points = useMemo(() => latePoints(bars), [bars]);
  const names = useMemo(() => bars.map((bar) => bar.name).reverse(), [bars]);
  return (
    <StackChart
      label={lateChartLabel(bars)}
      points={points}
      names={names}
      horizontal
    />
  );
}
export function MonthArrivalChart({ bars }: { bars: MonthBar[] }) {
  const points = useMemo(() => monthPoints(bars), [bars]);
  const names = useMemo(() => bars.map((bar) => bar.month), [bars]);
  return (
    <StackChart
      label={monthChartLabel(bars)}
      points={points}
      names={names}
      horizontal={false}
    />
  );
}
function StackChart({
  label,
  points,
  names,
  horizontal,
}: {
  label: string;
  points: StackPoint[];
  names: string[];
  horizontal: boolean;
}) {
  const mode = useColorMode();
  const setup = useCallback<ChartSetup>(
    (chart) => {
      const series = horizontal ? [...LATE_SERIES] : [...MONTH_SERIES];
      chart.options({
        type: 'interval',
        theme: chartTheme(mode === 'dark'),
        data: points,
        ...(horizontal
          ? { coordinate: { transform: [{ type: 'transpose' }] } }
          : {}),
        transform: [{ type: 'stackY' }],
        encode: { x: 'name', y: 'value', color: 'series' },
        scale: {
          x: { domain: names },
          color: {
            domain: series,
            range: series.map(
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
    },
    [points, names, mode, horizontal],
  );
  return (
    <ChartCanvas
      label={label}
      setup={setup}
      fillHeight
      empty={!points.length}
    />
  );
}
