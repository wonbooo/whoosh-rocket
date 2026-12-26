import { key, type Line } from '../insights/lines';
import type { Operation, Family } from './catalog';
import { family } from './catalog';

export type Row = Line & {
  opening?: number;
  openingDate?: string;
  through?: string;
  horizon?: string;
  lead?: number;
  cycle?: number;
  minOrder?: number;
  pack?: number;
  cost?: number;
  frozen?: number;
  testing?: number;
  other?: number;
  zone?: string;
  aisle?: number;
  bay?: number;
  level?: number;
  priority?: number;
  kind?: string;
  parent?: string;
  parentFid?: string;
  parentEntry?: string;
  transaction?: string;
};
export const captions = {
  org: '组织',
  warehouse: '仓库',
  owner: '货主',
  item: '物料编码',
  itemName: '物料名称',
  spec: '规格',
  unit: '单位',
  date: '日期',
  bill: '单据编号',
  fid: '单据内码',
  entry: '分录内码',
  vendor: '供应商编码',
  vendorName: '供应商名称',
  currency: '币别',
  qty: '数量',
  amount: '含税金额',
  due: '到期日',
  stockState: '库存状态',
  reserved: '预留',
  available: '来源可用量',
  threshold: '安全库存',
  opening: '期初库存',
  openingDate: '期初入库日',
  through: '流水核对至',
  horizon: '在途核对至',
  lead: '采购周期天',
  cycle: '复核周期天',
  minOrder: '起订量',
  pack: '包装倍数',
  cost: '单位成本',
  frozen: '独立冻结',
  testing: '独立待检',
  other: '其他独立限制',
  zone: '区域',
  aisle: '巷道',
  bay: '货架',
  level: '层',
  priority: '同日顺序',
  kind: '业务类型',
  lot: '批号',
  inspected: '检验数',
  good: '合格数',
  bad: '不合格数',
  balance: '未核销金额',
  price: '含税单价',
  stage: '环节',
  parent: '来源环节',
  parentFid: '来源单据内码',
  parentEntry: '来源分录内码',
  status: '状态',
  transaction: '基准编号',
} as const;
export type Column = keyof typeof captions;
const dimensions = [
  'org',
  'owner',
  'warehouse',
  'item',
  'spec',
  'unit',
] as const;
const references = [
  'org',
  'vendor',
  'item',
  'spec',
  'unit',
  'currency',
] as const;
const bill = ['org', 'bill', 'fid', 'entry', 'date'] as const;
const finance = [
  ...bill,
  'parent',
  'parentFid',
  'parentEntry',
  'currency',
  'amount',
  'status',
] as const;
const item = ['vendor', 'item', 'unit'] as const;
const names = ['itemName', 'spec', 'vendorName'] as const;
function sheet(
  title: string,
  required: readonly Column[],
  optional: readonly Column[],
  note: string,
  rename: Partial<Record<Column, string>> = {},
) {
  return {
    title,
    required,
    optional,
    note,
    rename,
    columns: [...required, ...optional],
  };
}
export const fields = {
  stock: sheet(
    '即时库存',
    [
      'org',
      'fid',
      'date',
      'owner',
      'warehouse',
      'item',
      'unit',
      'qty',
      'reserved',
      'available',
      'stockState',
    ],
    ['spec', 'itemName', 'threshold', 'lot'],
    '按基本单位填实账快照，库存标识为每条库存行的唯一内码。',
    { fid: '库存标识', qty: '基本库存', unit: '基本单位', date: '快照日' },
  ),
  locations: sheet(
    '库位与限制',
    ['org', 'fid'],
    ['zone', 'aisle', 'bay', 'level', 'frozen', 'testing', 'other'],
    '按库存标识匹配。限制量只填互不重叠且不含预留的量，确认无该项填 0，未知留空。',
    { fid: '库存标识' },
  ),
  policy: sheet(
    '库存参数',
    dimensions.filter((k) => k !== 'spec').concat(),
    [
      'spec',
      'date',
      'through',
      'opening',
      'openingDate',
      'horizon',
      'threshold',
      'lead',
      'cycle',
      'minOrder',
      'pack',
      'cost',
      'currency',
    ],
    '每组一行，开始日之前的结存为期初。流水核对至和在途核对至表示已核全的截止日，零流水也需核实。',
    { date: '流水开始日', unit: '基本单位' },
  ),
  moves: sheet(
    '库存流水',
    [
      ...dimensions.filter((k) => k !== 'spec'),
      'date',
      'bill',
      'entry',
      'kind',
      'qty',
    ],
    ['spec', 'priority'],
    '填正数。类型为入库、退回入库、消耗、其他出库。仅消耗计入日均需求。同日不同方向需按实际顺序编号。',
    { unit: '基本单位' },
  ),
  incoming: sheet(
    '在途采购',
    [...dimensions.filter((k) => k !== 'spec'), 'bill', 'entry', 'due', 'qty'],
    ['spec'],
    '只列有效、未到货的采购分录，单位与库存一致。没有在途时保留空表及表头。',
    { due: '预计到货日', qty: '未到货量', unit: '基本单位' },
  ),
  orders: sheet(
    '采购成交',
    [...bill, ...item, 'currency', 'qty', 'amount'],
    names,
    '每行一条已审核的有效采购分录，含税金额与采购单位数量对应，剔除赠品、取消和终止行。',
  ),
  delays: sheet(
    '待交付',
    [...bill, ...item, 'due', 'qty'],
    names,
    '仅有效、尚有待收货量的订单行。',
    { due: '交货日', qty: '待收料量' },
  ),
  inspections: sheet(
    '来料检验',
    [...bill, ...item, 'inspected', 'good', 'bad'],
    names,
    '按检验单位填实检、合格和不合格数量。',
  ),
  refunds: sheet(
    '采购退料',
    [...bill, ...item, 'qty'],
    names,
    '退料次数按退料单内码去重。正数数量，仅已审核的退料记录。',
  ),
  offers: sheet(
    '价格基准',
    [
      ...references.filter((k) => k !== 'spec'),
      'transaction',
      'kind',
      'price',
      'date',
      'due',
    ],
    ['spec', 'qty'],
    '类型为报价或合同，含税不含运费。有效期含首尾两天。起订量空白代表无门槛。',
    { date: '生效日', due: '截止日', qty: '起订量' },
  ),
  steps: sheet(
    '采购流转',
    [...bill, 'stage', 'item', 'unit', 'qty', 'status'],
    ['parent', 'parentFid', 'parentEntry', 'vendor', 'itemName', 'spec'],
    '环节为采购申请、采购订单、收料通知、采购入库、采购退料。按来源内码关联订单或收料行。状态为已审核、已作废或待核对。',
  ),
  payables: sheet(
    '应付分录',
    finance,
    ['item', 'balance', 'due'],
    '一行一条可追溯应付分录，来源为采购入库或采购订单，未核销余额仅供核对。',
    { amount: '应付金额' },
  ),
  payments: sheet(
    '付款分录',
    finance,
    [],
    '按实际核销关联拆分，每笔分摊须有唯一分录内码，来源为应付分录。',
    { amount: '已付分摊金额' },
  ),
};
export type TableId = keyof typeof fields;
export const tableIds = Object.keys(fields) as TableId[];
export const familyTables: Record<Family, TableId[]> = {
  inventory: ['stock', 'locations', 'policy', 'moves', 'incoming'],
  trade: ['orders', 'delays', 'inspections', 'refunds', 'offers'],
  chain: ['steps', 'payables', 'payments'],
};
export function selectedTables(op: Operation): TableId[] {
  switch (op) {
    case 'availability':
      return ['stock', 'locations'];
    case 'aging':
      return ['stock', 'policy', 'moves'];
    case 'deviations':
      return ['orders', 'offers'];
    default:
      return familyTables[family(op)];
  }
}
export const primary = (type: Family): TableId =>
  type === 'inventory' ? 'stock' : type === 'trade' ? 'orders' : 'steps';
export function primaryRow(book: Book, op: Operation) {
  const first = book.tables[primary(family(op))]?.[0];
  if (op !== 'supplierRisk') return first;
  return (
    first ??
    book.tables.inspections?.[0] ??
    book.tables.delays?.[0] ??
    book.tables.refunds?.[0]
  );
}
export const optionalLive: TableId[] = [
  'locations',
  'policy',
  'moves',
  'incoming',
  'offers',
  'payables',
  'payments',
];
export const columnName = (sheet: TableId, k: Column) =>
  fields[sheet].rename[k] ?? captions[k];
export const numeric = new Set<Column>([
  'qty',
  'amount',
  'available',
  'reserved',
  'threshold',
  'cost',
  'opening',
  'lead',
  'cycle',
  'minOrder',
  'pack',
  'frozen',
  'testing',
  'other',
  'aisle',
  'bay',
  'level',
  'priority',
  'inspected',
  'good',
  'bad',
  'balance',
  'price',
]);
export const dates = new Set<Column>([
  'date',
  'due',
  'openingDate',
  'through',
  'horizon',
]);
export type Book = {
  tables: Partial<Record<TableId, Row[]>>;
  source: '示例' | '工作簿' | '金蝶';
  time: number;
  day: string;
  notes: string[];
  supplemental?: TableId[];
  unverified?: string[];
};
export function createBook(day: string, source: Book['source']): Book {
  return { tables: {}, day, source, time: Date.now(), notes: [] };
}
export const round = (n: number) => Number(n.toPrecision(13));
export const stockId = (r: Row) =>
  key(r.org, r.owner, r.warehouse, r.item, r.spec ?? '', r.unit);
export const tradingId = (r: Row) =>
  key(r.org, r.vendor, r.item, r.spec ?? '', r.unit, r.currency);
export const sku = (r: Row) => key(r.org, r.item, r.spec ?? '', r.unit);
export const ref = (r: Row) => key(r.org, r.stage, r.fid, r.entry);
export const inventoryId = (r: Row) => key(r.org, r.fid);
export function identity(t: TableId, r: Row) {
  if (t === 'stock' || t === 'locations') return inventoryId(r);
  if (t === 'policy') return stockId(r);
  if (t === 'offers')
    return key(tradingId(r), r.kind, r.transaction, r.date, r.qty ?? 0);
  if (t === 'steps') return ref(r);
  if (t === 'moves' || t === 'incoming') return key(r.org, r.bill, r.entry);
  return key(r.org, r.fid, r.entry);
}
