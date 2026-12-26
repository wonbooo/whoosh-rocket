import { memo, useEffect, useMemo, useRef, useCallback } from 'react';
import { ChartCanvas, type ChartSetup } from './ChartCanvas';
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
  const click = useRef(onPoint);
  useEffect(() => {
    click.current = onPoint;
  }, [onPoint]);
  const data = useMemo(() => chartData(rows, split), [rows, split]);
  const warning = useMemo(
    () => plotWarning(type, data, split),
    [data, type, split],
  );
  const textured = roughFinish(look.finish) && canTexture(type);
  const useBrush = textured && data.length <= 1500;
  const setup = useCallback<ChartSetup>(
    (chart, small, active) => {
      chart.on('element:click', (e: { data?: { data?: Selection } }) => {
        if (active() && click.current) {
          const { dimension, series } = selectedCategory(e.data?.data, type);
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
    },
    [type, data, split, legend, palette, dark, seed, look, useBrush],
  );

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
      <ChartCanvas
        setup={setup}
        useBrush={useBrush}
        label={
          chartName(type) + ' · ' + legend + ' · ' + data.length + ' 个数据点'
        }
      />
    </>
  );
});
