import {
  extraCharts,
  extraKeys,
  type ExtraChart,
  numericDistribution,
} from './moreCharts';
import { CHART_TYPES } from './chartSpec';
import { isIdentifier } from './model';
import {
  chartShape,
  fieldLabels,
  fieldNeeds,
  type Presentation,
} from './presentation';
import type { FieldCatalog } from './catalog';
import { FORM_OPTIONS } from './forms';
import type { ChartType, Dataset } from './types';

export type GuideStep =
  'source' | 'dimension' | 'series' | 'measure' | 'columns' | 'review';
export interface Step {
  id: GuideStep;
  label: string;
  question: string;
  hint: string;
}

export const chartName = (type: ChartType) =>
  CHART_TYPES.find((t) => t.value === type)!.label;

export const chartExamples: Record<ChartType, string> = {
  ...(Object.fromEntries(
    extraKeys.map((type) => [type, extraCharts[type][2]]),
  ) as Record<ExtraChart, string>),
  bar: '比较不同类别的高低，例如各供应商的采购金额。',
  'bar-horizontal': '横向比较各类别的大小，适合名称较长的项目。',
  'bar-stacked': '在每根柱子里分颜色显示组成，例如各月不同物料的采购金额。',
  line: '看数值如何变化，例如每月的销售额。',
  area: '同时看变化趋势和数值大小，例如各月的入库数量。',
  'area-stacked': '看不同类别对总量的贡献如何变化。',
  point: '每个点代表一组，观察哪些组的数值特别高或低。',
  pie: '比较各部分占比，例如每类物料占总采购额的比例。',
  donut: '用圆环显示各部分在整体中的占比。',
  rose: '用扇形的长短比较各类数值。',
  radar: '沿多个方向展示各分类的差异。',
  radial: '用圆弧长短比较不同项目的数值。',
  heatmap: '用颜色深浅比较两个分类的交叉结果，例如各仓库每月的入库量。',
  cell: '用方格比较两组分类，例如各供应商和物料的组合。',
  histogram: '把一个数值字段分成区间，观察频次分布。',
  boxplot: '查看数值的分布范围和异常点。',
  gauge: '用表盘显示合计值，刻度随数值自动调整。',
  liquid: '用水位显示合计值，刻度随数值自动调整。',
  kpi: '突出一个数字，例如本月订单张数。',
};

function groupingHint(type: ChartType, catalog?: FieldCatalog | null) {
  const shape = chartShape(type);
  const sample = catalog?.fields.find(
    (f) => f.kind === 'lookup' && /客户|供应商|物料|仓库|部门/.test(f.name),
  )?.name;
  const example = sample
    ? `例如按「${sample}」分组。`
    : '可以选择日期或业务分类。';
  if (shape === 'distribution')
    return '选择一个数值字段，图表会按区间显示频次。';
  if (
    shape === 'sequence' ||
    (shape === 'matrix' && !['heatmap', 'cell'].includes(type))
  )
    return chartExamples[type];
  if (shape === 'matrix') return '选一个分类作为列，下一步再选每一行代表什么。';
  if (shape === 'share') return '每个类别占一份。' + example;
  if (type === 'bar-horizontal') return '每个类别显示为一条横条。' + example;
  if (type === 'bar' || type === 'bar-stacked')
    return '每个类别显示为一根柱子。' + example;
  return example + '日期也可以按月汇总。';
}
export function guideSteps(
  type: ChartType,
  mode: Presentation,
  catalog?: FieldCatalog | null,
): Step[] {
  const needs = fieldNeeds(mode, type);
  const labels = fieldLabels(type);
  const shape = chartShape(type);
  const steps: Step[] = [
    {
      id: 'source',
      label: '数据源',
      question: '数据来自哪张表单？',
      hint: '选择一张金蝶表单，后面的步骤就能从中挑选字段。',
    },
  ];
  if (needs.columns)
    steps.push({
      id: 'columns',
      label: '明细列',
      question: '表里要显示哪些列？',
      hint: '按顺序选择字段，每个字段显示为一列。可为数量、金额等数值列勾选合计。',
    });
  if (needs.dimension)
    steps.push({
      id: 'dimension',
      label: labels.dimension,
      question:
        shape === 'distribution'
          ? '想观察哪个数值的分布？'
          : shape === 'matrix'
            ? labels.dimension + '代表什么？'
            : '按什么分组？',
      hint: groupingHint(type, catalog),
    });
  if (needs.seriesRequired)
    steps.push({
      id: 'series',
      label: labels.series,
      question: labels.series + '代表什么？',
      hint: ['heatmap', 'cell'].includes(type)
        ? '选择另一种分类。每个格子会显示所在行和列交叉后的结果。'
        : '选择与第一项不同的分类字段。' + chartExamples[type],
    });
  if (needs.measure)
    steps.push({
      id: 'measure',
      label: labels.measure,
      question:
        type === 'boxplot'
          ? '想看哪个数值的分布？'
          : shape === 'matrix'
            ? labels.measure + '代表什么？'
            : shape === 'share'
              ? '每一份的大小代表什么？'
              : shape === 'single'
                ? '想看哪个汇总数字？'
                : '想比较什么数值？',
      hint:
        type === 'boxplot'
          ? '每一行都是一个样本。箱子标出中间一半的数值，横线表示中位数。'
          : type === 'bar' || type === 'bar-stacked'
            ? '柱子越高，数值越大。可以加总数值，也可以按行或单据计数。'
            : type === 'bar-horizontal'
              ? '横条越长，数值越大。可以比较金额、数量或单据张数。'
              : '例如把金额相加，或按单据内码统计张数。',
    });
  steps.push({
    id: 'review',
    label: '确认',
    question: '核对分析内容',
    hint: '点击下面的字段可以修改。需要限定日期或范围时，可在「更多设置」添加筛选条件。',
  });
  return steps;
}

export function formCaption(id: string, catalog: FieldCatalog | null) {
  return FORM_OPTIONS.find((f) => f.id === id)?.name ?? catalog?.formName ?? id;
}
export function fieldCaption(key: string, catalog: FieldCatalog | null) {
  return catalog?.fields.find((f) => f.key === key)?.name || key;
}
export function stepCaption(
  id: GuideStep,
  d: Dataset,
  catalog: FieldCatalog | null,
): string {
  switch (id) {
    case 'source':
      return formCaption(d.formId, catalog);
    case 'dimension':
    case 'series': {
      const ref = d[id];
      if (!ref?.field) return '';
      return (
        fieldCaption(ref.field, catalog) + (ref.groupByMonth ? '（按月）' : '')
      );
    }
    case 'measure':
      if (d.chartType === 'boxplot')
        return d.measure.field
          ? fieldCaption(d.measure.field, catalog) + '分布'
          : '';
      return d.aggregation === 'count'
        ? '查询行数'
        : d.aggregation === 'billCount'
          ? '单据张数'
          : d.measure.field
            ? fieldCaption(d.measure.field, catalog) + '合计'
            : '';
    case 'columns':
      return d.columns.length
        ? d.columns
            .map(
              (c) => fieldCaption(c.field, catalog) + (c.sum ? '（合计）' : ''),
            )
            .join('、')
        : '';
    case 'review':
      return '';
  }
}

// 步骤只判断自己需要的字段，最终预览和保存仍统一通过 validateDataset。
export function stepIssue(
  id: GuideStep,
  d: Dataset,
  catalog: FieldCatalog | null,
): string {
  const valid = (key: string) => isIdentifier(key.trim());
  switch (id) {
    case 'source':
      return valid(d.formId) ? '' : '请选择表单，或输入有效的表单标识。';
    case 'dimension':
    case 'series': {
      const key = d[id]?.field ?? '';
      if (!valid(key))
        return '请选择' + fieldLabels(d.chartType)[id] + '字段。';
      const f = catalog?.fields.find((x) => x.key === key);
      if (id === 'series' && key.trim() === d.dimension.field.trim())
        return '请选择与 X 轴不同的分类字段。';
      if (numericDistribution(d.chartType) && f && f.kind !== 'number')
        return '分布字段需要选择数值。';
      return '';
    }
    case 'measure': {
      if (d.aggregation !== 'sum' && d.chartType !== 'boxplot') return '';
      if (!valid(d.measure.field))
        return d.chartType === 'boxplot'
          ? '请选择一个数值字段作为样本。'
          : '请选择要相加的数值字段，或切换到计数。';
      const f = catalog?.fields.find((x) => x.key === d.measure.field);
      return f && f.kind !== 'number'
        ? d.chartType === 'boxplot'
          ? '请改选数值字段作为样本。'
          : '求和需要选择数值字段。'
        : '';
    }
    case 'columns':
      if (!d.columns.length) return '请至少选择一列。';
      if (d.columns.some((c) => !valid(c.field)))
        return '还有未选择字段的列，请补全或移除。';
      return '';
    case 'review':
      return '';
  }
}

export function clearSourceFields(formId: string): Partial<Dataset> {
  return {
    formId,
    dimension: { field: '', display: 'name' },
    series: null,
    seriesCases: [],
    measure: { field: '', display: 'value' },
    columns: [],
    filters: [],
    aggregation: 'sum',
  };
}
