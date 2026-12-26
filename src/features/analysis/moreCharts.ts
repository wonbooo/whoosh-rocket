// 每个选项只声明一次。字段向导、图表选择器、导入校验与示例库共享相同的元数据。
export const extraCharts = {
  'smooth-line': [
    '平滑折线图',
    'category',
    '平滑展示变化趋势，适合连续的月度指标。',
  ],
  'step-line': [
    '阶梯折线图',
    'category',
    '查看采购单价或库存结余在各期的跳变。',
  ],
  'line-points': [
    '带点折线图',
    'category',
    '同时显示趋势和每个观测点，适合数据较少的月份。',
  ],
  'smooth-area': ['平滑面积图', 'category', '用连续曲面显示某项业务量的起伏。'],
  'radar-area': [
    '填充雷达图',
    'category',
    '比较多组在相同维度上的表现，各项需使用相同单位。',
  ],
  lollipop: ['棒棒糖图', 'category', '用细线和圆点强调各类别与零点的距离。'],
  bubble: ['气泡图', 'category', '高度表示数值，气泡面积强调绝对值大小。'],
  'moving-average': [
    '移动平均图',
    'sequence',
    '叠加连续 3 组的移动均值，前两组仅展示原值。建议按日期分组。',
  ],
  cumulative: [
    '累计趋势图',
    'sequence',
    '按图中顺序累计每一组的数值，建议按日期分组。',
  ],
  waterfall: [
    '瀑布图',
    'sequence',
    '按显示顺序累计收支，悬浮查看每组变化与累计余额。',
  ],
  pareto: [
    '帕累托图',
    'sequence',
    '按贡献降序排列，柱形为单项占比，折线为累计占比。',
  ],
  'mean-bar': [
    '均值对照图',
    'sequence',
    '用一条水平线对照所有分类的算术平均值。',
  ],
  deviation: ['离均差图', 'sequence', '显示各分类比平均值高出或低出的数额。'],
  diverging: ['正负条形图', 'sequence', '沿零线区分正负值，适合净收支和盈亏。'],
  funnel: [
    '漏斗图',
    'share',
    '从大到小比较各环节规模，按数值排序，不推断实际转化次序。',
  ],
  pyramid: ['金字塔图', 'share', '按数值从小到大排列层级，比较各层规模。'],
  'semi-donut': ['半环图', 'share', '在半圆内展示各类占比，适合宽屏看板。'],
  treemap: ['矩形树图', 'share', '以矩形面积表示贡献大小，适合比较多种物料。'],
  pack: ['圆形填充图', 'share', '以圆面积比较分类的相对规模。'],
  'word-cloud': [
    '词云图',
    'share',
    '用字的大小显示关键词权重。空间不足时可能省略小词。',
  ],
  waffle: [
    '华夫图',
    'share',
    '100 格表示整体，按最大余数法分配整数格，悬浮可查原值。',
  ],
  'percent-bar': [
    '百分比堆叠柱图',
    'matrix',
    '比较每个分类中不同系列所占的百分比。',
  ],
  'percent-horizontal': [
    '百分比堆叠条图',
    'matrix',
    '横向查看各组的构成比例，适合名称较长的分类。',
  ],
  'percent-area': [
    '百分比面积图',
    'matrix',
    '查看不同系列的贡献比例随时间如何变化。',
  ],
  'stacked-horizontal': [
    '堆叠条形图',
    'matrix',
    '横向对比分类总量以及各系列的组成。',
  ],
  'ring-stack': [
    '堆叠玫瑰图',
    'matrix',
    '按极坐标堆叠各系列，用半径比较总量。',
  ],
  sankey: [
    '桑基图',
    'matrix',
    '连接来源与去向，带宽表示流量。例如供应商到仓库的入库量。',
  ],
  chord: ['弦图', 'matrix', '用环形连线比较两组分类之间的流量和关联强度。'],
  'bubble-matrix': [
    '气泡矩阵图',
    'matrix',
    '交叉比较两个分类，圆面积表示绝对值，颜色表示数值。',
  ],
  rank: [
    '排名变化图',
    'matrix',
    '展示各期系列排名的升降，数值越高排名越靠前，并列同名次。',
  ],
  range: [
    '区间柱图',
    'matrix',
    '每组显示各系列的最低值与最高值，适合对比报价区间。',
  ],
  dumbbell: [
    '哑铃图',
    'matrix',
    '用线段连接同组两个系列的数值，适合比较两个渠道或期间。',
  ],
  sunburst: [
    '旭日图',
    'matrix',
    '内圈展示大类贡献，外圈展示每个系列在大类内的构成。',
  ],
  frequency: [
    '频数多边形',
    'distribution',
    '数值分箱后用折线连接每个区间的频数。',
  ],
  ecdf: [
    '累计分布图',
    'distribution',
    '按数值从小到大，查看不超过某个值的样本占比。',
  ],
} as const;

export type ExtraChart = keyof typeof extraCharts;
export type ExtraShape = (typeof extraCharts)[ExtraChart][1];
export const extraKeys = Object.keys(extraCharts) as ExtraChart[];
export function extraChart(type: string): type is ExtraChart {
  return Object.hasOwn(extraCharts, type);
}
export function numericDistribution(type: string) {
  return type === 'histogram' || type === 'frequency' || type === 'ecdf';
}

export const collection = [
  [
    '对比',
    [
      'bar',
      'bar-horizontal',
      'bar-stacked',
      'stacked-horizontal',
      'point',
      'lollipop',
      'bubble',
      'diverging',
      'mean-bar',
      'deviation',
      'range',
      'dumbbell',
    ],
  ],
  [
    '趋势',
    [
      'line',
      'line-points',
      'smooth-line',
      'step-line',
      'area',
      'area-stacked',
      'smooth-area',
      'moving-average',
      'cumulative',
      'waterfall',
      'rank',
    ],
  ],
  [
    '构成',
    [
      'pie',
      'donut',
      'semi-donut',
      'waffle',
      'percent-bar',
      'percent-horizontal',
      'percent-area',
      'pareto',
      'funnel',
      'pyramid',
      'treemap',
      'pack',
      'sunburst',
    ],
  ],
  [
    '关系',
    ['cell', 'heatmap', 'bubble-matrix', 'sankey', 'chord', 'word-cloud'],
  ],
  ['极坐标', ['radar', 'radar-area', 'rose', 'ring-stack', 'radial']],
  ['分布', ['histogram', 'boxplot', 'frequency', 'ecdf']],
  ['指标', ['kpi', 'gauge', 'liquid']],
] as const;
