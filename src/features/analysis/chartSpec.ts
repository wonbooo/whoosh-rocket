import {
  extraChart,
  extraCharts,
  extraKeys,
  type ExtraChart,
} from './moreCharts';
import { buildExtraChart } from './extraSpec';
import type { G2Spec, Theme } from '@antv/g2';
import { histogramBins } from './distributions';
import type { AggregatedRow } from '@/features/analysis/model';
import type { ChartType, Dataset } from '@/features/analysis/types';
import { LIGHT_SERIES } from '@/theme/palette';

const FALLBACK_COLORS = [...LIGHT_SERIES];

const numberFormat = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 6,
});

export const CHART_TYPES: { value: ChartType; label: string }[] = [
  { value: 'bar', label: '柱状图' },
  { value: 'bar-horizontal', label: '条形图' },
  { value: 'bar-stacked', label: '堆叠柱状图' },
  { value: 'line', label: '折线图' },
  { value: 'area', label: '面积图' },
  { value: 'area-stacked', label: '堆叠面积图' },
  { value: 'point', label: '散点图' },
  { value: 'pie', label: '饼图' },
  { value: 'donut', label: '环形图' },
  { value: 'rose', label: '玫瑰图' },
  { value: 'radar', label: '雷达图' },
  { value: 'radial', label: '玉珏图' },
  { value: 'cell', label: '色块图' },
  { value: 'heatmap', label: '热力图' },
  { value: 'histogram', label: '直方图' },
  { value: 'boxplot', label: '箱线图' },
  { value: 'gauge', label: '仪表盘' },
  { value: 'liquid', label: '水波图' },
  { value: 'kpi', label: '指标卡' },
  ...extraKeys.map((value) => ({ value, label: extraCharts[value][0] })),
];

export interface ChartDatum {
  dimension: string;
  series: string;
  value: number;
}

export function chartData(rows: AggregatedRow[], split: boolean): ChartDatum[] {
  const data: ChartDatum[] = [];
  for (const row of rows) {
    if (split) {
      for (const [series, value] of Object.entries(row.series)) {
        if (series) {
          data.push({ dimension: row.dimension, series, value });
        }
      }
    } else {
      data.push({ dimension: row.dimension, series: '', value: row.value });
    }
  }
  return data;
}

interface ChartShape {
  type: string;
  coordinate?: Record<string, unknown>;
  transform: { type: string; y?: string }[];
  colorBy: 'none' | 'series' | 'dimension' | 'value';
  slider: boolean;
  labels: boolean;
}

type PlotType = Exclude<ChartType, 'kpi' | 'liquid' | 'gauge'>;
const SHAPES: Record<Exclude<PlotType, ExtraChart>, ChartShape> = {
  bar: {
    type: 'interval',
    transform: [{ type: 'dodgeX' }],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  'bar-horizontal': {
    type: 'interval',
    coordinate: { transform: [{ type: 'transpose' }] },
    transform: [{ type: 'dodgeX' }],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  'bar-stacked': {
    type: 'interval',
    transform: [{ type: 'stackY' }],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  line: {
    type: 'line',
    transform: [],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  area: {
    type: 'area',
    transform: [],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  'area-stacked': {
    type: 'area',
    transform: [{ type: 'stackY' }],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  point: {
    type: 'point',
    transform: [],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
  pie: {
    type: 'interval',
    coordinate: { type: 'theta', outerRadius: 0.8 },
    transform: [{ type: 'stackY' }],
    colorBy: 'dimension',
    slider: false,
    labels: true,
  },
  donut: {
    type: 'interval',
    coordinate: { type: 'theta', innerRadius: 0.5, outerRadius: 0.8 },
    transform: [{ type: 'stackY' }],
    colorBy: 'dimension',
    slider: false,
    labels: true,
  },
  rose: {
    type: 'interval',
    coordinate: { type: 'polar' },
    transform: [],
    colorBy: 'dimension',
    slider: false,
    labels: false,
  },
  radar: {
    type: 'line',
    coordinate: { type: 'polar' },
    transform: [],
    colorBy: 'series',
    slider: false,
    labels: false,
  },
  radial: {
    type: 'interval',
    coordinate: { type: 'radial', innerRadius: 0.2, endAngle: Math.PI },
    transform: [],
    colorBy: 'dimension',
    slider: false,
    labels: false,
  },
  cell: {
    type: 'cell',
    transform: [],
    colorBy: 'value',
    slider: false,
    labels: false,
  },
  heatmap: {
    // 两个离散分类的交叉表，不是连续坐标的密度估计。
    type: 'cell',
    transform: [],
    colorBy: 'value',
    slider: false,
    labels: false,
  },
  histogram: {
    type: 'interval',
    transform: [],
    colorBy: 'none',
    slider: false,
    labels: false,
  },
  boxplot: {
    type: 'boxplot',
    transform: [],
    colorBy: 'series',
    slider: true,
    labels: false,
  },
};

export interface ChartPalette {
  colors: string[];
  text: string;
  muted: string;
  grid: string;
  panel?: string;
  panelAlt?: string;
}

/** 同一张图稳定取一种配色，不同图表落到调色板的不同位置。 */
export function chartFill(seed: string, colors: string[]): string {
  const palette = colors.length > 0 ? colors : FALLBACK_COLORS;
  let hash = 0;
  const text = seed.trim() || 'chart';
  for (let index = 0; index < text.length; index += 1) {
    hash = (Math.imul(hash, 31) + text.charCodeAt(index)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function chartSpec(
  chartType: PlotType,
  rawData: ChartDatum[],
  split: boolean,
  legend: string,
  compact = false,
  palette?: ChartPalette,
  theme?: Theme,
  colorSeed = '',
): G2Spec {
  if (extraChart(chartType))
    return buildExtraChart(
      chartType,
      rawData,
      split,
      legend,
      compact,
      palette,
      theme,
      palette?.colors ?? FALLBACK_COLORS,
      colorSeed,
    );
  const shape = SHAPES[chartType];
  const histogram = chartType === 'histogram';
  const matrix = shape.colorBy === 'value';
  const data = histogram ? histogramBins(rawData) : rawData;
  const singleColor = histogram || (shape.colorBy === 'series' && !split);
  const colorBy = singleColor ? 'none' : shape.colorBy;
  const grouped =
    shape.transform.some((item) => item.type === 'dodgeX') && split;
  const encode: Record<string, string | undefined> = {
    ...(shape.coordinate?.type === 'theta' ? {} : { x: 'dimension' }),
    y: matrix ? 'series' : 'value',
    color: colorBy === 'none' ? undefined : colorBy,
  };
  const colors = palette?.colors ?? FALLBACK_COLORS;
  const labelColor = palette?.muted ?? '#71717a';
  const gridColor = palette?.grid ?? 'rgba(0, 0, 0, 0.08)';
  const fill =
    colorSeed === 'studio' ? colors[0] : chartFill(colorSeed, colors);
  const markStyle: Record<string, unknown> = {};
  if (chartType === 'line' || chartType === 'radar') {
    markStyle.lineWidth = 2;
  }
  if (chartType === 'point') {
    markStyle.r = 4;
    markStyle.lineWidth = 1.5;
  }
  if (matrix) {
    markStyle.inset = chartType === 'cell' ? 3 : 0.5;
    markStyle.radius = chartType === 'cell' ? 5 : 0;
  }
  if (singleColor) {
    markStyle.fill = shape.type === 'line' ? 'none' : fill;
    markStyle.stroke = fill;
    if (chartType === 'boxplot')
      Object.assign(markStyle, {
        boxFill: fill,
        boxFillOpacity: 0.58,
        boxStroke: fill,
        pointStroke: fill,
        pointFill: fill,
      });
    if (chartType === 'area' || chartType === 'area-stacked') {
      markStyle.fillOpacity = 0.35;
      markStyle.lineWidth = 2;
    }
  }
  const days =
    data.length > 0 &&
    data.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.dimension));
  const sameYear =
    days &&
    data.every(
      (row) => row.dimension.slice(0, 4) === data[0].dimension.slice(0, 4),
    );
  return {
    type: shape.type,
    theme,
    data,
    encode,
    transform: grouped
      ? shape.transform
      : shape.transform.filter((item) => item.type !== 'dodgeX'),
    coordinate: (shape.coordinate ?? { type: 'cartesian' }) as never,
    scale: matrix
      ? {
          x: { type: 'band' },
          y: { type: 'band' },
          color: {
            type: 'linear',
            range: [palette?.panelAlt ?? '#e4f1ef', fill],
          },
        }
      : {
          ...(histogram ? { x: { type: 'band', paddingInner: 0.02 } } : {}),
          y: { nice: true, ...(chartType === 'radar' ? { zero: true } : {}) },
          color: { range: colors },
        },
    axis:
      chartType === 'radar'
        ? {
            x: {
              title: false,
              labelFill: labelColor,
              labelOpacity: 1,
              grid: true,
            },
            y: {
              title: false,
              grid: true,
              gridConnect: 'line',
              labelFill: labelColor,
            },
          }
        : shape.slider || matrix || histogram
          ? {
              x: {
                title: false,
                labelFill: labelColor,
                labelOpacity: 1,
                labelFontSize: compact ? 10 : 12,
                labelAutoRotate: false,
                labelAutoHide: true,
                labelAutoEllipsis: !days,
                ...(sameYear && compact
                  ? {
                      labelFormatter: (value: string) => String(value).slice(5),
                    }
                  : {}),
                size: compact ? 24 : 48,
                grid: false,
              },
              y: {
                title: false,
                labelFill: labelColor,
                labelOpacity: 1,
                labelFontSize: compact ? 10 : 12,
                gridStroke: gridColor,
                gridStrokeOpacity: 1,
              },
            }
          : false,
    legend:
      colorBy === 'none' ||
      compact ||
      (matrix && chartType === 'cell' && data.length <= 36)
        ? false
        : {
            color: {
              position: 'bottom',
              title: false,
              layout: { justifyContent: 'center' },
            },
          },
    slider:
      shape.slider && !compact
        ? {
            x: {
              labelFormatter: (value: unknown) => String(value),
              style: { showLabel: false, showLabelOnInteraction: true },
            },
          }
        : false,
    style: Object.keys(markStyle).length > 0 ? markStyle : undefined,
    labels:
      chartType === 'cell' && data.length <= 36 && !compact
        ? [
            {
              position: 'inside',
              text: (datum: ChartDatum) => numberFormat.format(datum.value),
              style: {
                fill: palette?.text ?? '#172625',
                stroke: palette?.panel ?? '#fff',
                lineWidth: 3,
                fillOpacity: 1,
                fontWeight: 600,
              },
            },
          ]
        : shape.labels
          ? [
              {
                position: 'outside',
                text: (datum: ChartDatum) => datum.dimension,
              },
            ]
          : undefined,
    tooltip:
      chartType === 'boxplot'
        ? {
            box: {
              items: ['下须', '下四分位数', '中位数', '上四分位数', '上须'].map(
                (name, i) => ({ channel: 'y' + (i || ''), name }),
              ),
            },
            point: { items: [{ channel: 'y', name: '离群值' }] },
          }
        : {
            title: 'dimension',
            items: [
              ...(matrix ? [{ field: 'series', name: '行' }] : []),
              {
                field: 'value',
                name: split && !matrix ? undefined : legend,
                valueFormatter: (value) => numberFormat.format(Number(value)),
              },
            ],
          },
    interaction: shape.slider ? { sliderWheel: { minRange: 0.02 } } : undefined,
  } as G2Spec;
}

export function legendLabel(dataset: Dataset): string {
  if (
    dataset.series &&
    dataset.chartType !== 'cell' &&
    dataset.chartType !== 'heatmap'
  )
    return dataset.series.field;
  if (dataset.aggregation === 'billCount') return '单据张数';
  if (dataset.aggregation === 'count') return '行数';
  return dataset.measure.field;
}
