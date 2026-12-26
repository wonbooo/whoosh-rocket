import type { G2Spec, Theme } from '@antv/g2';
import type { ChartDatum, ChartPalette } from './chartSpec';
import type { ChartType } from './types';
import { extraChart, extraCharts, type ExtraChart } from './moreCharts';
import { histogramBins } from './distributions';

const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const number = (value: unknown) => amount.format(Number(value));
const percent = (value: unknown) => number(value) + '%';
const onlyPositive = new Set([
  'pie',
  'donut',
  'rose',
  'radial',
  'semi-donut',
  'pack',
  'word-cloud',
  'treemap',
  'sunburst',
  'waffle',
  'pareto',
  'funnel',
  'pyramid',
  'ring-stack',
  'sankey',
  'chord',
  'percent-bar',
  'percent-horizontal',
  'percent-area',
]);
export const groupByCategory = (data: ChartDatum[]) => {
  const groups = new Map<string, ChartDatum[]>();
  for (const d of data) {
    let list = groups.get(d.dimension);
    if (!list) groups.set(d.dimension, (list = []));
    list.push(d);
  }
  return groups;
};
export function plotWarning(
  type: ChartType,
  data: ChartDatum[],
  split: boolean,
) {
  if (data.some((d) => !Number.isFinite(d.value)))
    return '包含无效数值，请先核对数据。';
  if (!data.length) return '';
  if (
    onlyPositive.has(type) &&
    (data.some((d) => d.value < 0) || data.every((d) => d.value === 0))
  )
    return '这种图需要非负数且合计大于零，请改用柱状图或调整筛选。';
  if (extraChart(type) && extraCharts[type][1] === 'matrix' && !split)
    return '请为这张图选择第二个分类字段。';
  if (
    type === 'dumbbell' &&
    (new Set(data.map((d) => d.series)).size !== 2 ||
      [...groupByCategory(data).values()].some((g) => g.length !== 2))
  )
    return '哑铃图需要两个系列，每组都应同时有两项数值。请补齐数据或改用区间柱图。';
  if (
    type.startsWith('percent-') &&
    [...groupByCategory(data).values()].some((g) => g.every((d) => !d.value))
  )
    return '有分类合计为零，无法计算组内占比。请调整筛选。';
  if (
    ['sankey', 'chord', 'pack', 'treemap', 'sunburst', 'word-cloud'].includes(
      type,
    ) &&
    data.length > 300
  )
    return '关联或标签超过 300 项，请先按类别筛选，再查看关系图。';
  if (type === 'waffle' && data.length > 100)
    return '华夫图最多区分 100 个分类，请先按大类分组。';
  if (type === 'moving-average' && data.length < 3)
    return '移动平均图至少需要三组数据。';
  return '';
}

export function runningData(
  type:
    | 'cumulative'
    | 'moving-average'
    | 'waterfall'
    | 'pareto'
    | 'mean-bar'
    | 'deviation'
    | 'diverging',
  input: ChartDatum[],
) {
  const data =
    type === 'pareto' ? [...input].sort((a, b) => b.value - a.value) : input;
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const mean = total / Math.max(1, data.length);
  let running = 0;
  return data.map((d, i) => {
    const start = running;
    running += d.value;
    const diff = d.value - mean;
    return {
      ...d,
      start,
      running,
      mean,
      diff,
      direction: (type === 'deviation' ? diff : d.value) < 0 ? '减少' : '增加',
      average:
        i >= 2
          ? (d.value + data[i - 1].value + data[i - 2].value) / 3
          : undefined,
      share: total ? (100 * d.value) / total : undefined,
      cumulativeShare: total ? (100 * running) / total : undefined,
    };
  });
}
export function waffleData(data: ChartDatum[]) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total <= 0) return [];
  const parts = data.map((d) => (d.value / total) * 100);
  const counts = parts.map(Math.floor);
  const order = parts
    .map((x, i) => ({ i, fraction: x - counts[i] }))
    .sort((a, b) => b.fraction - a.fraction);
  const remaining = 100 - counts.reduce((a, b) => a + b, 0);
  for (let i = 0; i < remaining; i++) counts[order[i].i]++;
  let n = 0;
  return data.flatMap((d, i) =>
    Array.from({ length: counts[i] }, () => {
      const id = n++;
      return {
        ...d,
        column: String(id % 10),
        row: String(Math.floor(id / 10)),
        share: parts[i],
      };
    }),
  );
}
export function bySeries(type: ExtraChart, data: ChartDatum[]) {
  return [...groupByCategory(data).values()].flatMap((items) => {
    const total = items.reduce((sum, d) => sum + d.value, 0);
    const ranks = new Map<number, number>();
    if (type === 'rank') {
      [...items]
        .sort((a, b) => b.value - a.value)
        .forEach((d, i) => {
          if (!ranks.has(d.value)) ranks.set(d.value, i + 1);
        });
    }
    return items.map((d) => ({
      ...d,
      rank: ranks.get(d.value),
      share: total ? (100 * d.value) / total : undefined,
    }));
  });
}

type Options = Record<string, unknown>;
export function buildExtraChart(
  type: ExtraChart,
  data: ChartDatum[],
  split: boolean,
  legend: string,
  compact: boolean,
  palette: ChartPalette | undefined,
  theme: Theme | undefined,
  colors: string[],
  seed: string,
): G2Spec {
  const text = palette?.text ?? '#273450';
  const muted = palette?.muted ?? '#69768A';
  const grid = palette?.grid ?? '#DEE3EB';
  const paper = palette?.panel ?? '#fff';
  const baseColor =
    seed === 'studio'
      ? colors[0]
      : (colors[
          Array.from(seed).reduce(
            (s, c) => (31 * s + c.charCodeAt(0)) >>> 0,
            0,
          ) % colors.length
        ] ?? colors[0]);
  const axisStyle = {
    title: false,
    labelAutoHide: true,
    labelAutoEllipsis: true,
    labelFill: muted,
    labelOpacity: 1,
    labelFontSize: compact ? 10 : 12,
  };
  const axis = {
    x: { ...axisStyle, grid: false },
    y: { ...axisStyle, gridStroke: grid, gridStrokeOpacity: 1 },
  };
  const categoryScale = { color: { range: colors } };
  const common = {
    theme,
    axis,
    scale: categoryScale,
    legend:
      compact || !split
        ? false
        : { color: { position: 'bottom', title: false } },
    animate: false,
  };
  const color = split ? { color: 'series' } : {};
  const xy = { x: 'dimension', y: 'value', ...color };
  const paint = split ? {} : { fill: baseColor };
  const ink = split ? {} : { stroke: baseColor };
  const val = (field = 'value', name = legend, fmt = number) => ({
    field,
    name,
    valueFormatter: fmt,
  });
  const info = (...items: Options[]) => ({
    title: 'dimension',
    items: [
      ...(split ? [{ field: 'series', name: '系列' }] : []),
      ...(items.length ? items : [val()]),
    ],
  });
  const spec = (options: Options) =>
    ({ ...common, data, ...options }) as G2Spec;
  const view = (children: Options[], extra?: Options) =>
    spec({ type: 'view', children, ...extra });
  const line = {
    type: 'line',
    encode: xy,
    tooltip: info(),
    style: { ...ink, lineWidth: 2.4 },
  };
  const point = {
    type: 'point',
    encode: { ...xy, shape: 'point', size: compact ? 3 : 4.2 },
    style: { ...paint, stroke: paper, lineWidth: 1.2 },
    tooltip: info(),
  };
  const transposed = { transform: [{ type: 'transpose' }] };
  switch (type) {
    case 'smooth-line':
    case 'step-line':
      return spec({
        ...line,
        encode: { ...xy, shape: type === 'smooth-line' ? 'smooth' : 'hv' },
      });
    case 'line-points':
      return view([line, point]);
    case 'smooth-area':
    case 'radar-area': {
      const encode = type === 'smooth-area' ? { ...xy, shape: 'smooth' } : xy;
      return view(
        [
          {
            type: 'area',
            encode,
            style: { ...paint, fillOpacity: 0.32 },
            tooltip: false,
          },
          { ...line, encode },
          ...(type === 'radar-area' ? [point] : []),
        ],
        type === 'radar-area'
          ? {
              coordinate: { type: 'polar', outerRadius: 0.86 },
              axis: {
                x: { ...axisStyle, grid: true },
                y: { ...axisStyle, grid: true, gridConnect: 'line' },
              },
            }
          : {},
      );
    }
    case 'lollipop':
      return view([
        {
          type: 'interval',
          encode: xy,
          style: { ...paint, maxWidth: 3 },
          tooltip: false,
          ...(split ? { transform: [{ type: 'dodgeX' }] } : {}),
        },
        {
          ...point,
          encode: { ...xy, shape: 'point', size: 5.5 },
          ...(split ? { transform: [{ type: 'dodgeX' }] } : {}),
        },
      ]);
    case 'bubble':
    case 'bubble-matrix': {
      const matrix = type === 'bubble-matrix';
      return spec({
        ...point,
        data: data.map((d) => ({ ...d, weight: Math.abs(d.value) })),
        encode: {
          ...xy,
          ...(matrix ? { y: 'series', color: 'value' } : {}),
          size: 'weight',
          shape: 'point',
        },
        legend:
          matrix && !compact
            ? { size: false, color: { title: false, position: 'bottom' } }
            : false,
        scale: {
          ...categoryScale,
          size: { type: 'sqrt', domainMin: 0, range: [3, compact ? 12 : 24] },
          ...(matrix
            ? {
                y: { type: 'band' },
                x: { type: 'band' },
                color: { type: 'linear', range: [colors[1], colors[0]] },
              }
            : {}),
        },
        style: { ...paint, fillOpacity: 0.74, stroke: paper, lineWidth: 1 },
      });
    }
    case 'moving-average':
    case 'cumulative':
    case 'waterfall':
    case 'pareto':
    case 'mean-bar':
    case 'deviation':
    case 'diverging': {
      const rows = runningData(type, data);
      const bar = {
        type: 'interval',
        encode: xy,
        style: { fill: baseColor, fillOpacity: 0.72 },
        tooltip: info(),
      };
      const overlay = (key: string, name: string, fmt = number) => ({
        ...line,
        encode: { ...xy, y: key },
        style: { stroke: colors[1], lineWidth: 2.8 },
        tooltip: info(val(key, name, fmt)),
      });
      if (type === 'pareto')
        return view(
          [
            {
              ...bar,
              encode: { ...xy, y: 'share' },
              tooltip: info(val(), val('share', '贡献', percent)),
            },
            overlay('cumulativeShare', '累计贡献', percent),
          ],
          {
            data: rows,
            scale: { ...categoryScale, y: { domain: [0, 100] } },
            axis: { ...axis, y: { ...axis.y, labelFormatter: percent } },
          },
        );
      if (type === 'moving-average')
        return view(
          [bar, { ...overlay('average', '近三组平均'), data: rows.slice(2) }],
          { data: rows },
        );
      if (type === 'cumulative')
        return view([bar, overlay('running', '累计')], { data: rows });
      if (type === 'mean-bar')
        return view(
          [
            bar,
            {
              ...overlay('mean', '分类均值'),
              style: { stroke: colors[1], lineWidth: 2, lineDash: [6, 3] },
            },
          ],
          { data: rows },
        );
      const bridge = type === 'waterfall';
      const delta = type === 'deviation';
      return spec({
        type: 'interval',
        data: rows,
        encode: {
          ...xy,
          y: bridge ? ['running', 'start'] : delta ? 'diff' : 'value',
          color: 'direction',
        },
        coordinate: type === 'diverging' ? transposed : undefined,
        style: { radius: 2 },
        scale: {
          color: { domain: ['增加', '减少'], range: [colors[0], '#E36258'] },
        },
        tooltip: bridge
          ? info(val(), val('start', '起点'), val('running', '累计'))
          : delta
            ? info(val(), val('mean', '均值'), val('diff', '离均差'))
            : info(),
      });
    }
    case 'funnel':
    case 'pyramid':
      return spec({
        type: 'interval',
        axis: false,
        coordinate: transposed,
        scale: { ...categoryScale, x: { padding: 0.015 } },
        data: [...data].sort((a, b) =>
          type === 'pyramid' ? a.value - b.value : b.value - a.value,
        ),
        style: { reverse: type === 'pyramid' },
        encode: { x: 'dimension', y: 'value', color: 'dimension', shape: type },
        transform: [{ type: 'symmetryY' }],
        labels: compact
          ? []
          : [
              {
                text: 'dimension',
                position: 'inside',
                style: { fill: '#fff', fontWeight: 600 },
                transform: [{ type: 'overlapHide' }],
              },
            ],
        tooltip: info(),
      });
    case 'semi-donut':
      return spec({
        type: 'interval',
        axis: false,
        coordinate: {
          type: 'theta',
          startAngle: -Math.PI,
          endAngle: 0,
          innerRadius: 0.62,
          outerRadius: 0.94,
        },
        encode: { y: 'value', color: 'dimension' },
        transform: [{ type: 'stackY' }],
        style: { inset: 1.4, radius: 3 },
        tooltip: info(),
        legend: compact
          ? false
          : { color: { position: 'bottom', title: false } },
      });
    case 'waffle':
      return spec({
        type: 'cell',
        axis: false,
        data: waffleData(data),
        encode: { x: 'column', y: 'row', color: 'dimension' },
        scale: {
          ...categoryScale,
          x: { domain: Array.from({ length: 10 }, (_, i) => String(i)) },
          y: { domain: Array.from({ length: 10 }, (_, i) => String(i)) },
        },
        style: { inset: 1.4, radius: 3 },
        legend: compact
          ? false
          : { color: { position: 'bottom', title: false } },
        tooltip: info(val(), val('share', '占比', percent)),
      });
    case 'word-cloud':
      return spec({
        type: 'wordCloud',
        axis: false,
        encode: { text: 'dimension', value: 'value', color: 'dimension' },
        layout: {
          font: 'sans-serif',
          fontSize: [compact ? 10 : 14, compact ? 30 : 56],
          padding: 3,
          rotate: () => 0,
        },
        style: { fontFamily: 'sans-serif' },
        tooltip: info(),
      });
    case 'pack':
    case 'treemap': {
      const hierarchy = {
        name: '全部',
        children: data.map((d) => ({ ...d, name: d.dimension })),
      };
      return spec({
        type,
        axis: false,
        data: { value: hierarchy },
        encode: {
          value: 'value',
          color: (d: { data: ChartDatum }) => d.data.dimension ?? '全部',
        },
        layout: { padding: 3, paddingInner: 3, paddingOuter: 0 },
        style: {
          labelText: (d: { data: ChartDatum; r?: number }) =>
            (d.r ?? 40) > 16 ? (d.data.dimension ?? '') : '',
          labelFill: text,
          labelStroke: paper,
          labelLineWidth: 2,
          stroke: paper,
          lineWidth: 1,
          fillOpacity: (d: { depth: number }) => (d.depth === 0 ? 0 : 0.87),
        },
        tooltip: {
          title: (d: { data: ChartDatum }) => d.data.dimension ?? '全部',
          items: [val()],
        },
      });
    }
    case 'percent-bar':
    case 'percent-horizontal':
    case 'percent-area':
    case 'stacked-horizontal':
    case 'ring-stack': {
      const pct = type.startsWith('percent');
      const polar = type === 'ring-stack';
      const area = type === 'percent-area';
      return spec({
        type: area ? 'area' : 'interval',
        data: pct ? bySeries(type, data) : data,
        encode: { ...xy, y: pct ? 'share' : 'value' },
        transform: [{ type: 'stackY' }],
        coordinate: polar
          ? { type: 'polar', innerRadius: 0.18 }
          : type.endsWith('horizontal')
            ? transposed
            : undefined,
        axis: polar
          ? { x: axis.x, y: false }
          : pct
            ? { ...axis, y: { ...axis.y, labelFormatter: percent } }
            : axis,
        scale: pct
          ? { ...categoryScale, y: { domain: [0, 100] } }
          : categoryScale,
        style: area ? { fillOpacity: 0.78 } : { inset: 0.5 },
        tooltip: pct ? info(val(), val('share', '组内占比', percent)) : info(),
      });
    }
    case 'sankey':
    case 'chord': {
      // 节点加前缀，左右同名也不会被合成一个自环。
      const links = data
        .filter((d) => d.value > 0)
        .map((d) => ({
          source: '出 · ' + d.dimension,
          target: '入 · ' + d.series,
          value: d.value,
        }));
      return spec({
        type,
        data: { value: { links } },
        axis: false,
        legend: false,
        encode: {
          nodeKey: 'key',
          nodeColor: 'key',
          linkColor: (d: { source: { key: string } | string }) =>
            typeof d.source === 'string' ? d.source : d.source.key,
          value: 'value',
        },
        style: {
          labelText: 'key',
          labelFontSize: compact ? 9 : 11,
          labelFill: text,
          labelStroke: paper,
          labelLineWidth: 2,
          linkFillOpacity: 0.42,
          nodeStroke: paper,
          nodeLineWidth: 1,
        },
        tooltip: {
          node: { title: 'key', items: [val()] },
          link: {
            title: (d: {
              source: { key: string } | string;
              target: { key: string } | string;
            }) =>
              (typeof d.source === 'string' ? d.source : d.source.key) +
              ' → ' +
              (typeof d.target === 'string' ? d.target : d.target.key),
            items: [val()],
          },
        },
      });
    }
    case 'sunburst': {
      let end = 0;
      const slices = [];
      for (const [dimension, items] of groupByCategory(data)) {
        const start = end;
        for (const d of items) {
          slices.push({ ...d, x: [end, (end += d.value)], y: [1, 2] });
        }
        slices.push({
          dimension,
          series: '全部',
          value: end - start,
          x: [start, end],
          y: [0, 1],
        });
      }
      return spec({
        type: 'rect',
        axis: false,
        legend: false,
        data: slices,
        coordinate: { type: 'polar', innerRadius: 0.18 },
        encode: { x: 'x', y: 'y', color: 'dimension' },
        scale: {
          ...categoryScale,
          x: { domain: [0, end] },
          y: { domain: [0, 2] },
        },
        style: {
          inset: 1,
          fillOpacity: (d: ChartDatum) => (d.series === '全部' ? 1 : 0.65),
        },
        labels: compact
          ? []
          : [
              {
                position: 'inside',
                text: (d: ChartDatum) =>
                  d.series === '全部' ? d.dimension : d.series,
                style: { fill: text, stroke: paper, lineWidth: 2 },
                transform: [{ type: 'overlapHide' }],
              },
            ],
        tooltip: info(),
      });
    }
    case 'rank': {
      const encode = { ...xy, y: 'rank' };
      return view(
        [
          { ...line, encode, tooltip: false },
          { ...point, encode, tooltip: info(val(), val('rank', '排名')) },
        ],
        {
          data: bySeries(type, data),
          scale: {
            ...categoryScale,
            y: {
              range: [0, 1],
              nice: false,
              zero: false,
              tickMethod: () =>
                [...new Set(bySeries(type, data).map((r) => r.rank))].sort(
                  (a, b) => a! - b!,
                ),
            },
          },
        },
      );
    }
    case 'range':
    case 'dumbbell': {
      const ranges = [...groupByCategory(data)].map(([dimension, items]) => {
        let low = Infinity,
          high = -Infinity;
        for (const d of items) {
          low = Math.min(low, d.value);
          high = Math.max(high, d.value);
        }
        return { dimension, low, high, difference: high - low };
      });
      const bar = {
        type: 'interval',
        data: ranges,
        encode: { x: 'dimension', y: ['high', 'low'] },
        tooltip: {
          title: 'dimension',
          items: [
            val('low', '最低'),
            val('high', '最高'),
            val('difference', '差额'),
          ],
        },
        style: {
          fill: baseColor,
          fillOpacity: 0.55,
          maxWidth: type === 'dumbbell' ? 3 : 36,
        },
      };
      return view(
        [bar, point],
        type === 'dumbbell' ? { coordinate: transposed } : {},
      );
    }
    case 'frequency':
      return view([line, point], { data: histogramBins(data) });
    case 'ecdf': {
      let cumulative = 0;
      const total = data.reduce((s, d) => s + d.value, 0);
      const rows = [...data]
        .sort((a, b) => Number(a.dimension) - Number(b.dimension))
        .map((d) => ({
          ...d,
          x: Number(d.dimension),
          share: (100 * (cumulative += d.value)) / total,
        }));
      return spec({
        type: 'line',
        data: rows,
        encode: { x: 'x', y: 'share', shape: 'hv' },
        style: { ...ink, lineWidth: 2.6 },
        scale: { y: { domain: [0, 100] } },
        axis: { ...axis, y: { ...axis.y, labelFormatter: percent } },
        tooltip: info(val('value', '频数'), val('share', '累计比例', percent)),
      });
    }
  }
}
