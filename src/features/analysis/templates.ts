import { scenarios } from '../scenarios/registry';
import { templates as insightTemplates } from '../insights/registry';
import { approved, openOrder } from './sourceRules';
import type {
  ChartType,
  Dashboard,
  Dataset,
  SavedBoardTemplate,
  FieldDisplay,
  FieldRef,
  Filter,
  RelativeDate,
  Widget,
} from './types';

type FieldSpec = readonly [string, FieldDisplay, boolean?];
interface DatasetSpec {
  name: string;
  formId?: string;
  dimension?: FieldSpec;
  measure?: FieldSpec;
  aggregation: Dataset['aggregation'];
  columns?: FieldSpec[];
  filters: Filter[];
  followUp?: boolean;
  limit?: number;
  chartType: ChartType;
  span?: 12 | 6;
  height?: number;
  sources?: string[];
}
export interface BoardTemplate {
  scenario?: Dashboard['scenario'];
  insight?: Dashboard['insight'];
  id: string;
  name: string;
  description: string;
  build: () => { datasets: Dataset[] };
}
export interface InstantiatedBoard {
  datasets: Dataset[];
  dashboard: Dashboard;
}
function relative(
  field: string,
  value: RelativeDate,
  operator: Filter['operator'] = 'eq',
): Filter {
  return { field, operator, value, valueMode: 'relativeDate' };
}
function ref([field, display, sum]: FieldSpec): FieldRef {
  return sum ? { field, display, sum: true } : { field, display };
}
function qty(field: string): FieldSpec {
  return [field, 'value', true];
}
function dataset(spec: DatasetSpec, templateId: string): Dataset {
  return {
    id: 'template:' + templateId + ':' + spec.name,
    name: spec.name,
    formId: spec.formId ?? 'PUR_PurchaseOrder',
    dimension: ref(spec.dimension ?? ['FMaterialId', 'name']),
    series: null,
    seriesCases: [],
    measure: spec.measure ? ref(spec.measure) : { field: '', display: 'value' },
    aggregation: spec.aggregation,
    columns: (spec.columns ?? []).map(ref),
    filters: spec.filters.map((f) => ({ ...f })),
    limit: spec.limit ?? 20,
    chartType: spec.chartType,
    followUp: spec.followUp
      ? templateId === 'purchase-follow-up'
        ? 'recent'
        : 'backlog'
      : undefined,
    origin: { templateId, version: 2 },
  };
}
const identity: FieldSpec[] = [
  ['FBillNo', 'value'],
  ['FPurchaseOrgId', 'name'],
  ['FSupplierId', 'name'],
  ['FMaterialId', 'name'],
  ['FDeliveryDate', 'value'],
  ['FUnitId', 'name'],
];
const detail = [
  ...identity,
  qty('FQty'),
  qty('FReceiveQty'),
  qty('FStockInQty'),
  qty('FRemainStockINQty'),
];
const receiveDetail = [
  ...identity,
  qty('FQty'),
  qty('FReceiveQty'),
  qty('FStockInQty'),
];
const waiting: Filter[] = [
  ...openOrder,
  { field: 'FRemainStockINQty', operator: 'gt', value: '0' },
];
const dueToday = [...waiting, relative('FDeliveryDate', 'today')];
const overdue = [...waiting, relative('FDeliveryDate', 'today', 'lt')];
const incoming: Filter[] = [
  ...waiting,
  { field: 'FReceiveQty', operator: 'gt', value: '0' },
  {
    field: 'FStockInQty',
    operator: 'lt',
    value: 'FReceiveQty',
    valueMode: 'field',
  },
];
const month = [...approved, relative('FDate', 'thisMonth')];
const bySupplier: FieldSpec = ['FSupplierId', 'name'];
function orders(
  name: string,
  filters: Filter[],
  followUp = false,
): DatasetSpec {
  return {
    name,
    filters,
    aggregation: 'billCount',
    chartType: 'kpi',
    height: 4,
    followUp,
  };
}
function list(
  name: string,
  filters: Filter[],
  columns: FieldSpec[] = detail,
  followUp = false,
): DatasetSpec {
  return {
    name,
    filters,
    columns,
    aggregation: 'count',
    chartType: 'bar',
    span: 12,
    followUp,
  };
}
function daily(name: string, formId: string, sources?: string[]): DatasetSpec {
  return {
    name,
    formId,
    dimension: ['FDate', 'value'],
    measure: ['FAllAmount', 'value'],
    aggregation: 'sum',
    filters: month,
    chartType: 'bar',
    span: sources ? 12 : 6,
    sources,
  };
}
const purchaseInbound: DatasetSpec[] = [
  orders('今日应入库订单', dueToday),
  orders('逾期订单数', overdue, true),
  orders('收料待入库订单数', incoming),
  orders('本月采购数', month),
  list('今日应入库订单明细', dueToday),
  list('逾期订单数明细', overdue, detail, true),
  list('收料待入库订单明细', incoming),
  list('本月采购明细', month, [...identity, qty('FQty'), qty('FAllAmount')]),
  list('订单收料明细', approved, receiveDetail),
  daily('采购金额·订单', 'PUR_PurchaseOrder', [
    '采购金额·入库',
    '采购金额·退料',
  ]),
  daily('采购金额·入库', 'STK_InStock'),
  daily('采购金额·退料', 'PUR_MRB'),
  {
    name: '逾期订单统计',
    dimension: ['FDeliveryDate', 'value'],
    aggregation: 'count',
    filters: overdue,
    followUp: true,
    chartType: 'bar',
  },
  {
    name: '供应商排名',
    dimension: bySupplier,
    measure: ['FAllAmount', 'value'],
    aggregation: 'sum',
    filters: approved,
    chartType: 'bar-horizontal',
  },
];
const chasing: DatasetSpec[] = [
  orders('逾期未到单据', overdue, true),
  {
    name: '逾期未到分录',
    filters: overdue,
    aggregation: 'count',
    chartType: 'kpi',
    height: 4,
    followUp: true,
  },
  {
    name: '按供应商跟催 · 单据张数',
    dimension: bySupplier,
    filters: overdue,
    aggregation: 'billCount',
    chartType: 'bar-horizontal',
    followUp: true,
  },
  {
    name: '交期分布 · 欠量行数',
    dimension: ['FDeliveryDate', 'value'],
    filters: overdue,
    aggregation: 'count',
    chartType: 'bar',
    followUp: true,
  },
  list(
    '逐单核对 · 原单剩余量',
    overdue,
    [
      ...identity,
      ['FPOOrderEntry_FEntryID', 'value'],
      qty('FQty'),
      qty('FReceiveQty'),
      qty('FStockInQty'),
      qty('FMrbQty'),
      qty('FRemainStockINQty'),
    ],
    true,
  ),
];
function supplierAmount(name: string, formId: string): DatasetSpec {
  const purchaseOnly: Filter[] =
    formId === 'STK_InStock'
      ? [{ field: 'FSRCBILLTYPEID', operator: 'neq', value: 'SAL_OUTSTOCK' }]
      : [];
  return {
    name,
    formId,
    dimension: bySupplier,
    measure: ['FAllAmount', 'value'],
    aggregation: 'sum',
    filters: [...approved, ...purchaseOnly, relative('FDate', 'last6Months')],
    chartType: 'bar-horizontal',
  };
}
const supplier: DatasetSpec[] = [
  supplierAmount('采购金额 · 按下单日', 'PUR_PurchaseOrder'),
  supplierAmount('入库金额 · 按入库日', 'STK_InStock'),
  supplierAmount('退料金额 · 按退料日', 'PUR_MRB'),
  {
    name: '不合格分录 · 按检验单日',
    formId: 'QM_InspectBill',
    dimension: bySupplier,
    aggregation: 'count',
    filters: [
      ...approved,
      relative('FDate', 'last6Months'),
      { field: 'FUnqualifiedQty', operator: 'gt', value: '0' },
    ],
    chartType: 'bar-horizontal',
  },
  {
    name: '不合格检验明细',
    formId: 'QM_InspectBill',
    filters: [
      ...approved,
      relative('FDate', 'last6Months'),
      { field: 'FUnqualifiedQty', operator: 'gt', value: '0' },
    ],
    columns: [
      ['FBillNo', 'value'],
      ['FDate', 'value'],
      ['FSupplierId', 'name'],
      ['FMaterialId', 'name'],
      ['FUnitID', 'name'],
      qty('FInspectQty'),
      qty('FQualifiedQty'),
      qty('FUnqualifiedQty'),
      ['FMemo', 'value'],
    ],
    aggregation: 'count',
    chartType: 'bar',
    span: 12,
  },
];
const specs = new Map<string, DatasetSpec[]>();
function define(
  id: string,
  name: string,
  description: string,
  items: DatasetSpec[],
): BoardTemplate {
  specs.set(id, items);
  return {
    id,
    name,
    description,
    build: () => ({ datasets: items.map((s) => dataset(s, id)) }),
  };
}
export const BOARD_TEMPLATES: BoardTemplate[] = [
  define(
    'purchase-inbound',
    '采购入库看板',
    '今日应入库、逾期和待入库按单据去重。本月三类含税金额按日并列，可查明细与历史供应商排名。',
    purchaseInbound,
  ),
  define(
    'purchase-follow-up',
    '采购交期催办',
    '按订单剩余量核对逾期欠量。可切换收料或入库、交期范围与宽限天数，逐行查看原单。',
    chasing,
  ),
  define(
    'supplier-performance',
    '供应商履约与质量',
    '近六个月按组织和供应商核对采购、入库、退料及检验异常，可展开履约率、风险预警和综合评分。',
    supplier,
  ),
];
export const ALL_TEMPLATES: BoardTemplate[] = [
  ...BOARD_TEMPLATES,
  ...insightTemplates,
  ...scenarios.map(({ id, name, purpose }) => ({
    id,
    name,
    description: purpose,
    scenario: { id },
    build: () => ({ datasets: [] }),
  })),
];
export function templateSpans(templateId: string) {
  return (specs.get(templateId) ?? []).map((s) => s.span ?? 6);
}
export function instantiateTemplate(
  template: BoardTemplate,
  dashboardName = template.name,
): InstantiatedBoard {
  const { datasets } = template.build();
  const items = specs.get(template.id);
  const dashboardId = crypto.randomUUID();
  const copies = datasets.map((d) => ({
    ...d,
    id: crypto.randomUUID(),
    dashboardId,
  }));
  const byName = new Map(copies.map((d) => [d.name, d.id]));
  let cursor = 0,
    y = 0,
    rowHeight = 0;
  const widgets: Widget[] = copies.map((d, i) => {
    const spec = items?.[i];
    const width = spec?.span ?? 6,
      height = spec?.height ?? 8;
    if (cursor + width > 12) {
      y += rowHeight;
      rowHeight = 0;
      cursor = 0;
    }
    const layout = { x: cursor, y, w: width, h: height };
    cursor += width;
    rowHeight = Math.max(rowHeight, height);
    return {
      id: crypto.randomUUID(),
      title: d.name,
      datasetId: d.id,
      chartType: d.chartType,
      sources: (spec?.sources ?? []).map((name) => byName.get(name)!),
      layout,
    };
  });
  return {
    datasets: copies,
    dashboard: {
      ...(template.scenario
        ? { scenario: structuredClone(template.scenario) }
        : {}),
      ...(template.insight ? { insight: { ...template.insight } } : {}),
      ...(template.id === 'supplier-performance'
        ? { review: 'supplier' as const }
        : {}),
      id: dashboardId,
      name: dashboardName.trim() || template.name,
      filters: [],
      widgets,
    },
  };
}

export function instantiateSavedTemplate(
  template: SavedBoardTemplate,
  dashboardName: string,
): InstantiatedBoard {
  return instantiateBoard(template, dashboardName.trim(), template.id);
}

/** 把别人导出的看板配置变成一块全新的看板，数据集和图表都换新 id。 */
export function instantiateImportedBoard(
  board: SavedBoardTemplate,
  dashboardName: string,
): InstantiatedBoard {
  return instantiateBoard(board, dashboardName.trim(), null);
}

function instantiateBoard(
  board: SavedBoardTemplate,
  name: string,
  templateId: string | null,
): InstantiatedBoard {
  const dashboardId = crypto.randomUUID();
  const idMap = new Map(
    board.datasets.map((dataset) => [dataset.id, crypto.randomUUID()]),
  );
  const datasets = board.datasets.map((dataset) => {
    const next = {
      ...structuredClone(dataset),
      id: idMap.get(dataset.id) ?? crypto.randomUUID(),
      dashboardId,
    };
    if (templateId) {
      next.origin = { templateId };
    } else {
      delete next.origin;
    }
    return next;
  });
  return {
    datasets,
    dashboard: {
      id: dashboardId,
      ...(board.pivot ? { pivot: structuredClone(board.pivot) } : {}),
      ...(board.scenario ? { scenario: structuredClone(board.scenario) } : {}),
      ...(board.insight ? { insight: { ...board.insight } } : {}),
      ...(board.review ? { review: board.review } : {}),
      name,
      filters: board.filters.map((filter) => ({ ...filter })),
      widgets: board.widgets.map((widget) => ({
        ...widget,
        id: crypto.randomUUID(),
        datasetId: idMap.get(widget.datasetId) ?? widget.datasetId,
        sources: widget.sources.map((source) => idMap.get(source) ?? source),
        layout: { ...widget.layout },
      })),
    },
  };
}
