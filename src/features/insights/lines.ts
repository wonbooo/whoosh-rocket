import type { Subject } from './registry';
import type { Range } from './dates';
export interface Line {
  id: string;
  org: string;
  bill: string;
  fid: string;
  entry: string;
  date: string;
  vendor?: string;
  vendorName?: string;
  item?: string;
  itemName?: string;
  spec?: string;
  unit?: string;
  currency?: string;
  warehouse?: string;
  owner?: string;
  buyer?: string;
  due?: string;
  billDue?: string;
  qty?: number;
  amount?: number;
  received?: number;
  stocked?: number;
  returned?: number;
  balance?: number;
  price?: number;
  inspected?: number;
  good?: number;
  bad?: number;
  remark?: string;
  threshold?: number;
  status?: string;
  stage?: string;
  retries?: number;
  company?: number;
  category?: string;
  duration?: number;
  source?: string;
  netAmount?: number;
  taxAmount?: number;
  taxPrice?: number;
  priceQty?: number;
  scheduled?: number;
  settled?: number;
  ordered?: number;
  inProcess?: number;
  picked?: number;
  picking?: string;
  reserved?: number;
  available?: number;
  stockState?: string;
  lot?: string;
  finished?: string;
}
export type Column = keyof Line;
export const titles: Record<Column, string> = {
  id: '行标识',
  org: '组织',
  bill: '单据编号',
  fid: '单据内码',
  entry: '分录内码',
  date: '日期',
  vendor: '供应商编码',
  vendorName: '供应商',
  item: '物料编码',
  itemName: '物料名称',
  spec: '规格',
  unit: '单位',
  currency: '币别',
  warehouse: '仓库',
  owner: '货主',
  buyer: '采购员',
  due: '交期',
  billDue: '表头到期日',
  qty: '数量',
  amount: '含税金额',
  received: '累计收料',
  stocked: '累计入库',
  returned: '退料数量',
  balance: '剩余量',
  price: '含税单价',
  inspected: '检验数',
  good: '合格数',
  bad: '不合格数',
  remark: '备注',
  threshold: '安全量',
  status: '状态',
  stage: '阶段',
  retries: '重试次数',
  company: '我司赔付',
  category: '分类',
  duration: '操作跨度（分）',
  source: '来源分录',
  netAmount: '分录不含税金额',
  taxAmount: '分录税额',
  taxPrice: '含税单价',
  priceQty: '计价数量',
  scheduled: '分期金额',
  settled: '已核销金额',
  ordered: '订单数量',
  inProcess: '关联数量',
  picked: '领补套数',
  picking: '领料状态',
  reserved: '预留量',
  available: '来源可用量',
  stockState: '库存状态',
  lot: '批号',
  finished: '完工日期',
};
export const order: Column[] = [
  'date',
  'due',
  'billDue',
  'bill',
  'vendorName',
  'vendor',
  'itemName',
  'item',
  'spec',
  'buyer',
  'category',
  'warehouse',
  'owner',
  'status',
  'stage',
  'finished',
  'picking',
  'stockState',
  'lot',
  'retries',
  'duration',
  'qty',
  'reserved',
  'available',
  'ordered',
  'inProcess',
  'picked',
  'scheduled',
  'settled',
  'received',
  'stocked',
  'returned',
  'balance',
  'threshold',
  'unit',
  'price',
  'amount',
  'currency',
  'inspected',
  'good',
  'bad',
  'company',
  'remark',
  'org',
  'entry',
  'fid',
  'source',
];
export const labels: Partial<Record<Subject, Partial<Record<Column, string>>>> =
  {
    arrivals: { balance: '待收料量' },
    variance: { balance: '收料减入库' },
    quality: { date: '检验日' },
    returns: { date: '退料日', qty: '退料量' },
    prices: { date: '下单日' },
    spend: { date: '下单日' },
    claims: {
      due: '登记日',
      date: '登记月份',
      bill: '月表行序',
      amount: '厂家赔付',
      vendorName: '厂家',
      qty: '件数',
      category: '问题大类',
    },
    batches: {
      bill: '文件',
      date: '创建日',
      category: '下单类型',
      vendor: '供应商',
      fid: '批次标识',
      entry: '组标识',
    },
    stock: {
      qty: '账面库存',
      unit: '基本单位',
      balance: '补货缺口',
      bill: '库存标识',
      date: '查询日',
    },
    sales: {
      vendorName: '客户',
      vendor: '客户编码',
      balance: '剩余未出量',
      due: '要货日期',
    },
    subcontract: {
      vendorName: '加工商',
      vendor: '加工商编码',
      stage: '业务状态',
      balance: '未入库量',
      stocked: '已入库量',
      due: '计划完工日',
    },
    payable: { due: '分期到期日', amount: '未核销金额', scheduled: '分期应付' },
    receivable: {
      vendor: '客户编码',
      vendorName: '客户',
      due: '分期到期日',
      amount: '未核销金额',
      scheduled: '分期应收',
    },
    packages: {
      date: '申请日',
      due: '预计入库日',
      qty: '申请量',
      stocked: '已入库量',
      balance: '未入库量',
      inProcess: '入库中数量',
      warehouse: '收货仓库',
      stage: '聚水潭提交标记',
    },
    requests: {
      date: '申请日',
      due: '到货日期',
      qty: '申请量',
      balance: '剩余数量',
      vendor: '建议供方编码',
      vendorName: '建议供应商',
      inProcess: '订单关联量',
    },
    receipts: {
      date: '收料日期',
      qty: '实收数量',
      stocked: '入库数量',
      balance: '实收减入库',
      bad: '拒收数量',
      duration: '滞留天数',
    },
    expiry: {
      date: '生产日期',
      due: '有效期至',
      bill: '库存标识',
      qty: '账面库存',
      unit: '基本单位',
      duration: '剩余天数',
    },
    feeding: {
      vendor: '加工商编码',
      vendorName: '加工商',
      stage: '业务状态',
      due: '计划完工日',
      balance: '未入库量',
      stocked: '已入库量',
    },
  };
export function label(id: Subject, k: Column) {
  return labels[id]?.[k] ?? titles[k];
}
export type DataSet = {
  id: Subject;
  rows: Line[];
  /** 按安全量分组保留本次查询行，供库存核对使用，不写入看板配置。 */
  stockSources?: ReadonlyMap<string, readonly Line[]>;
  range: Range;
  notes: string[];
  source: string;
  at: number;
  demo?: boolean;
};
export const fmt = (n: number | undefined | null, digits = 3) =>
  n == null || !Number.isFinite(n)
    ? '—'
    : n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
export const key = (...parts: unknown[]) => JSON.stringify(parts);
export const supplierKey = (r: Line) => key(r.org, r.vendor ?? r.vendorName);
export const materialKey = (r: Line) => key(r.org, r.item, r.spec, r.unit);
export const pairKey = (r: Line) =>
  key(r.org, r.vendor ?? r.vendorName, r.item, r.spec, r.unit);
export const vendorLabel = (r: Line) =>
  [r.vendorName, r.vendor].filter(Boolean).join(' · ') || '未提供';
export const itemLabel = (r: Line) =>
  [r.itemName, r.item, r.spec, r.unit].filter(Boolean).join(' · ') || '未提供';
export const sum = <T>(rows: readonly T[], fn: (r: T) => number) =>
  rows.reduce((a, b) => a + fn(b), 0);
export const distinct = (rows: Line[], fn: (r: Line) => unknown) =>
  new Set(rows.map(fn)).size;
export const bills = (rows: Line[]) => distinct(rows, (r) => key(r.org, r.fid));
export function group<T>(rows: T[], by: (r: T) => string) {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = by(row),
      bucket = out.get(k);
    if (bucket) bucket.push(row);
    else out.set(k, [row]);
  }
  return out;
}
export function dimensionKey(id: Subject, r: Line) {
  const currency = [
    'spend',
    'prices',
    'returns',
    'payable',
    'receivable',
  ].includes(id)
    ? r.currency
    : '';
  const unit = ['variance', 'quality'].includes(id) ? r.unit : '';
  return key(r.org, currency, unit);
}
export function dimensionLabel(id: Subject, r: Line) {
  return (
    (JSON.parse(dimensionKey(id, r)) as string[]).filter(Boolean).join(' / ') ||
    '当前身份'
  );
}
export function match(rows: Line[], text = '', buyer = '') {
  const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(
    (r) =>
      (!buyer || r.buyer === buyer) &&
      terms.every((t) =>
        [
          r.bill,
          r.vendor,
          r.vendorName,
          r.item,
          r.itemName,
          r.spec,
          r.buyer,
          r.warehouse,
          r.owner,
          r.lot,
          r.picking,
          r.stockState,
          r.stage,
          r.org,
          r.category,
          r.status,
          r.remark,
          r.entry,
        ].some((v) => v?.toLowerCase().includes(t)),
      ),
  );
}
export function numberValue(v: unknown): number | undefined {
  if (v == null || String(v).trim() === '') return undefined;
  const str = String(v).trim();
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(str))
    throw new Error('数值字段格式异常，已停止计算');
  const n = Number(str.replaceAll(',', ''));
  if (!Number.isFinite(n)) throw new Error('数值字段超出范围');
  return n;
}
