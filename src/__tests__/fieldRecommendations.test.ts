import {
  buildFieldRequest,
  recommendedDataset,
  suggestedFields,
} from '@/features/analysis/fieldRecommendations';
import { guideSteps, stepIssue } from '@/features/analysis/chartGuide';
import { orderedChartTypes } from '@/features/analysis/presentation';
import type { FieldCatalog, CatalogField } from '@/features/analysis/catalog';
import type { Dataset, ChartType } from '@/features/analysis/types';

const field = (
  key: string,
  name: string,
  kind: CatalogField['kind'],
): CatalogField => ({
  key,
  name,
  kind,
  entity: '表单内部信息',
  lookupFormId: kind === 'lookup' ? 'BD_PRIVATE' : null,
  options: [{ value: '001', label: '不可传出的选项值' }],
});
const catalog: FieldCatalog = {
  formId: 'SAL_SaleOrder',
  formName: '销售订单',
  fields: [
    field('FID', '内码', 'number'),
    field('FCustId', '客户', 'lookup'),
    field('FMaterialId', '物料', 'lookup'),
    field('FDate', '日期', 'date'),
    field('FQty', '数量', 'number'),
    field('FBillNo', '编号', 'text'),
    field('FBillAllAmount', '单头金额', 'number'),
  ],
};
const draft: Dataset = {
  id: 'ds-private',
  name: '不能外发的名称',
  formId: catalog.formId,
  chartType: 'bar',
  aggregation: 'sum',
  dimension: { field: '', display: 'name' },
  series: null,
  seriesCases: [],
  measure: { field: '', display: 'value' },
  limit: 20,
  columns: [],
  filters: [{ field: 'FBillNo', operator: 'eq', value: '隐私单号' }],
};
const keys = catalog.fields.map((f) => f.key);
const apply = (next: unknown, type: ChartType = 'bar', allowed = keys) =>
  recommendedDataset(
    JSON.stringify(next),
    'chart',
    { ...draft, chartType: type },
    catalog,
    allowed,
  );

it('54 种图和明细表按需要生成引导步骤，条形图先定位分类所在的纵轴', () => {
  const types = orderedChartTypes();
  expect(types).toHaveLength(54);
  for (const { value } of types) {
    const steps = guideSteps(value, 'chart');
    const middle = ['gauge', 'liquid', 'kpi'].includes(value)
      ? ['measure']
      : [
            'cell',
            'heatmap',
            'percent-bar',
            'percent-horizontal',
            'percent-area',
            'stacked-horizontal',
            'ring-stack',
            'sankey',
            'chord',
            'bubble-matrix',
            'rank',
            'range',
            'dumbbell',
            'sunburst',
          ].includes(value)
        ? ['dimension', 'series', 'measure']
        : ['histogram', 'frequency', 'ecdf'].includes(value)
          ? ['dimension']
          : ['dimension', 'measure'];
    expect(steps.map((step) => step.id)).toEqual([
      'source',
      ...middle,
      'review',
    ]);
    expect(guideSteps(value, 'detail').map((s) => s.id)).toEqual([
      'source',
      'columns',
      'review',
    ]);
  }
  expect(guideSteps('bar-horizontal', 'chart').map((s) => s.label)).toEqual([
    '数据源',
    'Y 轴',
    'X 轴',
    '确认',
  ]);
  expect(guideSteps('heatmap', 'chart').map((s) => s.label)).toEqual([
    '数据源',
    'X 轴',
    'Y 轴',
    '颜色',
    '确认',
  ]);
  expect(guideSteps('pie', 'chart').map((s) => s.label)).toEqual([
    '数据源',
    '分类',
    '数值',
    '确认',
  ]);
  expect(guideSteps('bar', 'chart', catalog)[1].hint).toContain('客户');
  expect(stepIssue('columns', draft, catalog)).toContain('至少选择一列');
});

it('请求只有图形、表单与候选字段，不含枚举值、引用表、业务字段值或编辑内容', () => {
  const { user, system } = buildFieldRequest('chart', 'bar', catalog);
  expect(JSON.parse(user)).toEqual({
    chart: '柱状图',
    form: { id: catalog.formId, name: catalog.formName },
    fields: expect.arrayContaining(
      catalog.fields.map(({ key, name, kind }) => ({ key, name, kind })),
    ),
  });
  expect(user + system).not.toMatch(
    /表单内部信息|BD_PRIVATE|不可传出的选项值|不能外发|隐私单号|ds-private/,
  );
  expect(suggestedFields(catalog, 'measure', 'bar').map((f) => f.key)).toEqual([
    'FQty',
    'FBillAllAmount',
  ]);
});

it('大量字段时控制输入大小，始终保留可用的数值候选，拒绝本次没有发出的字段', () => {
  const big = {
    ...catalog,
    fields: [
      ...Array.from({ length: 1800 }, (_, i) =>
        field('FIELD' + i, '字段'.repeat(60), 'text'),
      ),
      ...catalog.fields,
    ],
  };
  const packet = buildFieldRequest('chart', 'bar', big);
  expect(packet.user.length).toBeLessThanOrEqual(16000);
  expect(packet.keys).toContain('FQty');
  expect(packet.keys).toContain('FID');
  expect(buildFieldRequest('detail', 'bar', big).keys).not.toContain('FID');
  expect(packet.keys).not.toContain('FIELD1799');
  expect(
    recommendedDataset(
      '{"dimension":"FIELD1799","aggregation":"count"}',
      'chart',
      draft,
      big,
      packet.keys,
    ),
  ).toBeNull();
});

it('按月分组、去重、矩阵、明细列仅映射已知字段，保留既有筛选和列合计', () => {
  const monthly = apply({
    dimension: 'FDate',
    groupByMonth: true,
    aggregation: 'sum',
    measure: 'FQty',
  });
  expect(monthly?.dimension).toEqual({
    field: 'FDate',
    display: 'value',
    groupByMonth: true,
  });
  expect(monthly?.filters).toEqual(draft.filters);
  expect(apply({ aggregation: 'billCount' }, 'kpi')?.aggregation).toBe(
    'billCount',
  );
  const matrix = apply(
    { dimension: 'FCustId', series: 'FMaterialId', aggregation: 'count' },
    'heatmap',
  );
  expect(matrix?.dimension.display).toBe('name');
  expect(matrix?.series?.field).toBe('FMaterialId');
  const result = recommendedDataset(
    '{"columns":["FCustId","FQty"]}',
    'detail',
    { ...draft, columns: [{ field: 'FQty', display: 'value', sum: true }] },
    catalog,
    keys,
  );
  expect(result?.columns).toEqual([
    { field: 'FCustId', display: 'name' },
    { field: 'FQty', display: 'value', sum: true },
  ]);
  expect(
    recommendedDataset(
      '{"columns":["FCustId","FCustId"]}',
      'detail',
      draft,
      catalog,
      keys,
    ),
  ).toBeNull();
  expect(apply({ dimension: 'FQty' }, 'histogram')?.dimension.field).toBe(
    'FQty',
  );
  expect(apply({ dimension: 'FDate' }, 'histogram')).toBeNull();
  expect(apply({ dimension: 'FID' }, 'histogram')).toBeNull();
  expect(
    apply({ dimension: 'FCustId', aggregation: 'count' }, 'heatmap'),
  ).toBeNull();
});

it('箱线图需要逐行数值样本，不能采用行数或单据张数代替样本', () => {
  const { system } = buildFieldRequest('chart', 'boxplot', catalog);
  expect(system).toContain('样本');
  expect(system).not.toMatch(/billCount|为 count/);
  expect(
    apply({ dimension: 'FCustId', aggregation: 'count' }, 'boxplot'),
  ).toBeNull();
  expect(
    apply(
      { dimension: 'FCustId', aggregation: 'sum', measure: 'FQty' },
      'boxplot',
    )?.measure.field,
  ).toBe('FQty');
});

it.each([
  {},
  { dimension: 'Missing', aggregation: 'count' },
  { dimension: 'FMaterialId', aggregation: 'sum', measure: 'FCustId' },
  { dimension: 'FMaterialId', aggregation: 'sum', measure: 'FID' },
  { dimension: 'FID', aggregation: 'count' },
  { dimension: 'FMaterialId', aggregation: 'sum', measure: 'FBillAllAmount' },
  {
    dimension: 'FMaterialId',
    aggregation: 'sum',
    measure: 'FQty',
    filters: [],
  },
  { dimension: 'FDate', aggregation: 'count', measure: 'FQty' },
  { dimension: 'FDate', aggregation: 'count', columns: ['FQty'] },
  { dimension: 'FCustId', groupByMonth: true, aggregation: 'count' },
  { dimension: 'FQty', aggregation: 'sum', measure: 'FQty' },
  { dimension: 'FCustId', aggregation: 'count', goal: '任意附加说明' },
])('不应用无效或越界建议 %j', (answer) => expect(apply(answer)).toBeNull());

it('拒绝非 JSON、过长输出、错表或已过期的候选集', () => {
  expect(
    recommendedDataset('invalid', 'chart', draft, catalog, keys),
  ).toBeNull();
  expect(
    recommendedDataset(' '.repeat(8193), 'chart', draft, catalog, keys),
  ).toBeNull();
  expect(
    recommendedDataset(
      '{"dimension":"FDate","aggregation":"count"}',
      'chart',
      draft,
      { ...catalog, formId: 'F_OTHER' },
      keys,
    ),
  ).toBeNull();
  expect(
    apply({ dimension: 'FDate', aggregation: 'count' }, 'bar', ['FQty']),
  ).toBeNull();
});
