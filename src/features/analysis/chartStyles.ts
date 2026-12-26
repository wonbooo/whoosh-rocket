import type { G2Spec } from '@antv/g2';
import { z } from 'zod';
import { LIGHT_SERIES, DARK_SERIES } from '@/theme/palette';
import type { ChartPalette } from './chartSpec';
import type { ChartType } from './types';

export const paletteNames = [
  'auto',
  'lake',
  'citrus',
  'lilac',
  'porcelain',
  'sunset',
  'spectrum',
  'ink',
  'accessible',
] as const;
export const finishes = [
  'classic',
  'soft',
  'outline',
  'sketch',
  'hatch',
  'cross',
  'dots',
  'weave',
  'dashes',
] as const;
export const chartStyleSchema = z.object({
  palette: z.enum(paletteNames),
  finish: z.enum(finishes),
  labels: z.boolean().optional(),
  grid: z.boolean().optional(),
  animation: z.boolean().optional(),
});
export type ChartStyle = z.infer<typeof chartStyleSchema>;
export const defaultChartStyle: ChartStyle = {
  palette: 'auto',
  finish: 'classic',
};
export const chartPalettes: Record<ChartStyle['palette'], [string, string[]]> =
  {
    auto: ['跟随工作台', []],
    lake: [
      '湖光青瓷',
      [
        '#087F79',
        '#229ABB',
        '#74C2AE',
        '#3566B1',
        '#F6B956',
        '#A66592',
        '#B7A963',
        '#5A809F',
      ],
    ],
    citrus: [
      '柑橘果园',
      [
        '#EC792B',
        '#65A352',
        '#F6BE45',
        '#2F7B68',
        '#D8575B',
        '#AFBF58',
        '#BF7444',
        '#65B3AE',
      ],
    ],
    lilac: [
      '暮色花园',
      [
        '#7759CA',
        '#F087AC',
        '#3C9FC3',
        '#EDAA47',
        '#987AD6',
        '#4F72BE',
        '#52B098',
        '#B44874',
      ],
    ],
    porcelain: [
      '青花蓝调',
      [
        '#204D9C',
        '#347DBE',
        '#1196A1',
        '#73A7DC',
        '#687BCE',
        '#53748F',
        '#54B7C7',
        '#927DB0',
      ],
    ],
    sunset: [
      '日落海岸',
      [
        '#DD545B',
        '#F09942',
        '#545AB8',
        '#33A9A1',
        '#EDBE63',
        '#BE5388',
        '#D07B4B',
        '#447C97',
      ],
    ],
    spectrum: [
      '城市霓虹',
      [
        '#785BF4',
        '#009FCD',
        '#E24A9D',
        '#00AF8D',
        '#F88D24',
        '#3583E8',
        '#B563DE',
        '#A5AC23',
      ],
    ],
    ink: [
      '灰阶印刷',
      [
        '#282B33',
        '#656D77',
        '#A6AFB8',
        '#454F57',
        '#879099',
        '#BFC6CC',
        '#58616B',
        '#737780',
      ],
    ],
    accessible: [
      '色觉友好',
      [
        '#0072B2',
        '#E69F00',
        '#009E73',
        '#CC79A7',
        '#D55E00',
        '#56B4E9',
        '#998821',
        '#707070',
      ],
    ],
  };
export const finishNames: Record<ChartStyle['finish'], string> = {
  classic: '标准',
  soft: '柔和',
  outline: '描边',
  sketch: '手绘',
  hatch: '斜线纹理',
  cross: '交叉网格',
  dots: '圆点纹理',
  weave: '折线编织',
  dashes: '短划纹理',
};
const brush: Partial<Record<ChartStyle['finish'], string>> = {
  sketch: 'solid',
  hatch: 'hachure',
  cross: 'cross-hatch',
  dots: 'dots',
  weave: 'zigzag',
  dashes: 'dashed',
};
export function roughFinish(finish: ChartStyle['finish']) {
  return !!brush[finish];
}
export function chartColors(id: ChartStyle['palette'], dark: boolean) {
  if (id === 'auto') return [...(dark ? DARK_SERIES : LIGHT_SERIES)];
  const colors = chartPalettes[id][1];
  // Lift the darkest tones on dark panels without changing the series order.
  return dark
    ? colors.map(
        (c) =>
          '#' +
          (c.slice(1).match(/../g) ?? [])
            .map((pair) => {
              const n = parseInt(pair, 16);
              return Math.round(n + (255 - n) * 0.24)
                .toString(16)
                .padStart(2, '0');
            })
            .join(''),
      )
    : colors;
}
export function styledPalette(
  base: ChartPalette | undefined,
  style: ChartStyle,
  dark: boolean,
): ChartPalette | undefined {
  if (style.palette === 'auto') return base;
  return {
    text: dark ? '#E3ECFF' : '#20354A',
    muted: dark ? '#B4C0CF' : '#5C6F80',
    grid: dark ? '#465465' : '#DDE5EE',
    ...base,
    colors: chartColors(style.palette, dark),
  };
}

export const indicator = (type: ChartType) =>
  ['kpi', 'liquid', 'gauge'].includes(type);
export const canTexture = (type: ChartType) =>
  !indicator(type) && !['word-cloud', 'boxplot'].includes(type);

const labelledByDefault = [
  'cell',
  'pie',
  'donut',
  'sunburst',
  'funnel',
  'pyramid',
];
export function chartControls(type: ChartType, look: ChartStyle) {
  return {
    labels:
      !indicator(type) &&
      ![
        'boxplot',
        'sankey',
        'chord',
        'pack',
        'treemap',
        'word-cloud',
        'waffle',
        'ecdf',
      ].includes(type),
    grid:
      !indicator(type) &&
      ![
        'pie',
        'donut',
        'rose',
        'radial',
        'semi-donut',
        'sunburst',
        'funnel',
        'pyramid',
        'ring-stack',
        'sankey',
        'chord',
        'pack',
        'treemap',
        'word-cloud',
        'waffle',
      ].includes(type),
    animation:
      !indicator(type) &&
      (!canTexture(type) || !roughFinish(look.finish)) &&
      type !== 'word-cloud',
    labelsDefault: labelledByDefault.includes(type),
  };
}
const labelNumber = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 3,
});
type Mark = {
  type?: string;
  style?: Record<string, unknown>;
  axis?: false | Record<string, unknown>;
  encode?: Record<string, unknown>;
  animate?: unknown;
  labels?: unknown[];
  coordinate?: { type?: string };
  children?: Mark[];
};
export function styleSpec(
  spec: G2Spec,
  style: ChartStyle,
  colors: string[],
  dark: boolean,
  reduceMotion: boolean,
) {
  const { finish } = style;
  const pattern = brush[finish];
  // chartSpec always creates a fresh specification. Never mutate the catalog, dataset or palette.
  function decorate(mark: Mark, addLabels = true): Mark {
    const next = { ...mark };
    if (reduceMotion || !style.animation || pattern) next.animate = false;
    else delete next.animate;
    if (style.grid === false && mark.axis !== false) {
      const axis = mark.axis;
      const noGrid = (v: unknown) =>
        v === false
          ? false
          : { ...(typeof v === 'object' ? v : {}), grid: false };
      next.axis = { ...axis, x: noGrid(axis?.x), y: noGrid(axis?.y) };
    }
    if (mark.children) {
      // One set of labels, even when the view combines a line and its points.
      const anchor =
        mark.coordinate?.type === 'polar'
          ? mark.children.find((c) => c.type === 'line')
          : (mark.children.find((c) => c.type === 'point') ??
            mark.children.find((c) => c.type === 'interval') ??
            mark.children.at(-1));
      next.children = mark.children.map((child) =>
        decorate(child, child === anchor),
      );
      return next;
    }
    const kind = mark.type ?? '';
    const series = mark.encode?.color;
    const isLine = kind === 'line' || kind === 'lineY' || kind === 'link';
    const fields = { ...mark.style };
    if (pattern) {
      const pen = {
        fillStyle: pattern,
        roughness: finish === 'sketch' ? 1.25 : 0.36,
        bowing: finish === 'sketch' ? 1.3 : 0.3,
        seed: 42,
        hachureGap: finish === 'dots' ? 6 : 5,
        fillWeight: finish === 'dots' ? 2.5 : 1.5,
        hachureAngle: -38,
        dashOffset: 4,
        dashGap: 3,
        preserveVertices: true,
      };
      if (kind === 'sankey' || kind === 'chord') {
        for (const [key, value] of Object.entries(pen))
          for (const prefix of ['node', 'link'])
            fields[prefix + key[0].toUpperCase() + key.slice(1)] = value;
      } else Object.assign(fields, pen);
      if (isLine && finish !== 'sketch') {
        fields.lineDash =
          finish === 'dots'
            ? [1, 5]
            : finish === 'cross'
              ? [9, 4, 2, 4]
              : finish === 'weave'
                ? [3, 2]
                : finish === 'dashes'
                  ? [4, 4]
                  : [10, 5];
        fields.lineWidth = 2.5;
      }
      if (!isLine && !fields.stroke && !series && kind !== 'wordCloud')
        fields.stroke = fields.fill ?? colors[0];
    }
    if (finish === 'soft') {
      if (kind === 'interval') fields.radius = 6;
      if (!isLine) fields.fillOpacity = kind === 'area' ? 0.28 : 0.76;
      else {
        fields.lineWidth = 3;
        fields.lineCap = 'round';
      }
    }
    if (finish === 'outline' && !isLine && kind !== 'wordCloud') {
      fields.fillOpacity = 0.22;
      fields.lineWidth = 1.8;
      if (!fields.stroke)
        fields.stroke =
          typeof fields.fill === 'string'
            ? fields.fill
            : dark
              ? '#B8CFDF'
              : '#425A70';
    }
    if (Object.keys(fields).length) next.style = fields;
    if (
      style.labels &&
      addLabels &&
      ['interval', 'point', 'cell', 'line', 'area'].includes(kind) &&
      !mark.labels?.length
    ) {
      const measure = mark.encode?.y;
      const label =
        measure === 'share' || measure === 'rank' || measure === 'diff'
          ? measure
          : 'value';
      const text = (row: Record<string, unknown>) => {
        const value = row[label];
        return typeof value === 'number'
          ? labelNumber.format(value) + (label === 'share' ? '%' : '')
          : '';
      };
      next.labels = [
        {
          text,
          position:
            kind === 'cell' || measure === 'share' || Array.isArray(measure)
              ? 'inside'
              : 'top',
          style: {
            fontSize: 11,
            fill: dark ? '#D9E6FA' : '#334155',
            stroke: dark ? '#122138' : '#fff',
            lineWidth: 2,
          },
          transform: [{ type: 'overlapHide' }],
        },
      ];
    } else if (style.labels === false) next.labels = [];
    return next;
  }
  return decorate(spec as Mark) as G2Spec;
}
