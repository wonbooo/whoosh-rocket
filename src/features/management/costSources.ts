import { inputColumns } from '@/lib/excelLayout';
import { fields } from '../operations/model';
import { numberValue, key } from '../insights/lines';
import { distance } from '../insights/dates';
import { readScenario } from '../scenarios/run';
import { liveBook } from '../operations/live';
import { tradeDefaults, priceTests } from '../operations/trade';
import { normalizeRow, validateTable } from '../operations/workbook';
import type { Sheet } from '../office/files';
import type { Grid } from '../office/workbooks';
import {
  type CostLine,
  type CostSet,
  type CostPeriod,
  type Bridge,
  type Basis,
  lineKey,
  inPeriod,
  decompose,
} from './cost';
const cols = {
  org: '组织内码',
  bill: '单据编号',
  fid: '单据内码',
  entry: '分录内码',
  date: '订单日期',
  vendor: '供应商编码',
  vendorName: '供应商名称',
  item: '物料编码',
  itemName: '物料名称',
  spec: '规格',
  unit: '采购单位',
  currency: '币别',
  qty: '数量',
  amount: '含税金额',
  netAmount: '未税金额',
  taxAmount: '税额',
  rate: '税率 %',
  voucher: '分摊明细编号',
  freight: '分摊运费',
  packaging: '分摊包装费',
  processing: '分摊加工费',
  contract: '合同含税单价',
  quote: '报价含税单价',
  confirmed: '低价确认依据',
};
const names = Object.keys(cols) as Array<keyof typeof cols>;
const extra = [
  'netAmount',
  'taxAmount',
  'rate',
  'freight',
  'packaging',
  'processing',
  'contract',
  'quote',
] as const;
export function costFile(lines: CostLine[] = []): Sheet[] {
  return [
    {
      name: '成本明细',
      role: 'input',
      columns: inputColumns(
        Object.values(cols),
        names
          .filter((k) => fields.orders.required.some((f) => f === k))
          .map((k) => cols[k]),
        {
          '税率 %': { format: 'tax', hint: '税率请带百分号，例如 13%。' },
          分摊明细编号: { hint: '有非零分摊费用时，请填写唯一明细编号。' },
          低价确认依据: { hint: '含税单价不超过 0.01 时，请填写核实依据。' },
        },
      ),
      rows: [Object.values(cols), ...lines.map((v) => names.map((k) => v[k]))],
    },
    {
      name: '说明',
      role: 'guide',
      rows: [
        ['项目', '填写方法'],
        [
          '范围',
          '深蓝列必填。只填审核生效的采购订单正向分录，排除取消、终止、赠品和退料。编号和内码用文本。',
        ],
        [
          '金额',
          '成交金额按采购单位取值。费用为同一币别下额外发生的含税金额，已含在采购价内的部分不可重复填写。',
        ],
        [
          '分摊',
          '将三项费用分摊至采购行，无此项填 0，未知留空。非零分摊必须填写唯一明细编号。',
        ],
        [
          '价格',
          '合同、报价均填采购单位的有效含税单价，先核对数量阶梯与有效期。税率带百分号输入，例如 13%。',
        ],
        ['低价', '含税单价小于等于 0.01 时必须填写核实依据。'],
        [
          '补录',
          '金蝶结果可下载此表补齐空白数据，保留原单据主键、信息与已有金额。',
        ],
      ],
    },
  ];
}
export function costFromFile(
  g: Grid,
  dates: CostPeriod,
  live?: CostSet,
): CostSet {
  const byId = new Map(live?.lines.map((v) => [lineKey(v), v]));
  if (live && (live.source !== '金蝶' || live.dates.period !== dates.period))
    throw new Error('仅能补充同期金蝶查询');
  const positions = names.map((k) => g.headers.indexOf(cols[k]));
  const seen = new Set<string>();
  const lines = g.rows.map((r, i) => {
    const source = Object.fromEntries(
      names.map((k, j) => [k, r[positions[j]] ?? '']),
    );
    try {
      const v: CostLine = normalizeRow('orders', source);
      if (!inPeriod(v, dates.current) && !inPeriod(v, dates.previous))
        throw new Error('订单日期不属于当前比较窗口');
      for (const k of extra) {
        const n = numberValue(source[k]);
        if (n != null && (n < 0 || n > 1e14))
          throw new Error('请检查' + cols[k]);
        v[k] = n;
      }
      v.voucher = String(source.voucher).trim();
      v.confirmed = String(source.confirmed).trim();
      if (!live) return v;
      const id = lineKey(v),
        origin = byId.get(id);
      if (!origin || seen.has(id)) throw new Error('重复或未匹配原采购行');
      seen.add(id);
      for (const k of names) {
        if (origin[k] != null && origin[k] !== '' && origin[k] !== v[k])
          throw new Error('不能修改已有的' + cols[k]);
      }
      return { ...origin, ...v };
    } catch (e) {
      throw new Error('第 ' + (i + 2) + ' 行 · ' + (e as Error).message);
    }
  });
  if (!lines.length) throw new Error('未找到成本分录');
  validateTable('orders', lines);
  const result: CostSet = live
    ? {
        ...live,
        lines: [...lines, ...live.lines.filter((r) => !seen.has(lineKey(r)))],
        notes: [
          ...live.notes,
          '已按采购行补录 ' + lines.length + ' 行本机数据。',
        ],
      }
    : {
        source: '工作簿',
        lines,
        dates,
        notes: [
          '工作簿按已审核有效采购订单正向分录处理，请另行核对单据状态和费用原始凭证。',
        ],
      };
  decompose(result, '含税到货');
  return result;
}
export async function loadCost(
  dates: CostPeriod,
  signal: AbortSignal,
  progress: (v: string) => void,
): Promise<CostSet> {
  const { current, previous } = dates;
  const options = {
    ...tradeDefaults,
    period: distance(current.to, current.from) + 1,
    previous: distance(current.from, previous.from),
  };
  progress('读取已审核采购分录及价格基准');
  const book = await liveBook(
    'deviations',
    current.to,
    '',
    options,
    signal,
    true,
  );
  const lines: CostLine[] = (book.tables.orders ?? []).filter(
    (v) => inPeriod(v, current) || inPeriod(v, previous),
  );
  const notes = [
    ...book.notes,
    '含税成交按采购数量计算，不使用其他计价单位的单价。合同与报价来自采购偏离分析的价格基准映射。',
  ];
  const lookup = new Map(lines.map((v) => [lineKey(v), v]));
  for (const t of priceTests(book, options)) {
    const x = lookup.get(lineKey(t.r));
    if (!x) continue;
    const ct = t.tests.find((z) => z.kind === '合同'),
      price = t.tests.find((z) => z.kind === '报价');
    x.contract = ct?.reference;
    x.quote = price?.reference;
    x.basisNote = [ct?.explanation, price?.explanation]
      .filter(Boolean)
      .join(' / ');
  }
  for (const period of [previous, current]) {
    if (!lines.some((v) => inPeriod(v, period))) continue;
    progress('核对订单价税 · ' + period.from + ' 至 ' + period.to);
    const reading = await readScenario(
      {
        id: 'biz-purchase-tax',
        period: 'custom',
        start: period.from,
        end: period.to,
      },
      signal,
      undefined,
      undefined,
      false,
      true,
    );
    signal.throwIfAborted();
    const money = new Map(
      reading.rows.map(({ values: v }) => [key(v.org, v.fid, v.entry), v]),
    );
    for (const v of lines.filter((r) => inPeriod(r, period))) {
      const m = money.get(lineKey(v));
      if (
        !m ||
        m.gift !== '否' ||
        v.date !== m.date ||
        v.bill !== m.bill ||
        v.currency !== m.currency ||
        typeof m.amount !== 'number' ||
        Math.abs(m.amount - v.amount!) > 1e-7
      ) {
        v.problem = '未匹配原单、赠品状态或价税来源不符';
        continue;
      }
      if (typeof m.net === 'number') v.netAmount = m.net;
      if (typeof m.taxAmount === 'number') v.taxAmount = m.taxAmount;
      if (v.netAmount == null || v.taxAmount == null)
        v.problem = '订单原始价税信息未核全';
    }
  }
  return { source: '金蝶', lines, notes, dates };
}
export function costResult(
  set: CostSet,
  v: Bridge,
  basis: Basis,
  byVendor: boolean,
  goal?: number,
): Sheet[] {
  const { dates } = set;
  return [
    {
      name: '降本分析',
      rows: [
        ['项目', '数值'],
        ['来源', set.source],
        ['期间', dates.period],
        ['本期', dates.current.from + ' 至 ' + dates.current.to],
        ['基期', dates.previous.from + ' 至 ' + dates.previous.to],
        ['组织', v.org],
        ['币别', v.currency],
        ['口径', basis],
        [
          '分组',
          byVendor ? '同物料同供应商' : '同物料跨供应商，价格含供方结构变化',
        ],
        ['本期已核', v.hasCurrent && v.parts.length ? v.actual : null],
        ['基期已核', v.hasPrior && v.parts.length ? v.old : null],
        ['期间覆盖', v.missing || '两期均有记录'],
        ['数量影响', v.missing ? null : v.volume],
        ['价格影响', v.missing ? null : -v.saving],
        ['新增', v.missing ? null : v.added],
        ['停购影响', v.missing ? null : -v.ceased],
        ['合计变动', v.missing || !v.parts.length ? null : v.change],
        ['价格节省', v.comparable ? v.saving : undefined],
        ['目标', goal],
        ['进度', v.ready && goal ? v.saving / goal : undefined],
        ['待核行', v.rejected.length],
        ...set.notes.map((s) => ['说明', s]),
      ],
    },
    {
      name: '同口径比较',
      rows: [
        [
          '物料',
          '规格',
          '单位',
          '供应商',
          '状态',
          '原量',
          '现量',
          '原价',
          '现价',
          '价格影响',
          '数量影响',
          '新增停购',
          '总变化',
          '本期最低含税价',
          '合同超支',
          '合同覆盖行数',
        ],
        ...v.parts.map((p) => [
          p.r.item,
          p.r.spec,
          p.r.unit,
          byVendor ? p.r.vendor : p.vendors + ' 家',
          p.status,
          v.hasPrior ? p.prior.qty : null,
          v.hasCurrent ? p.now.qty : null,
          p.prior.price,
          p.now.price,
          v.missing ? null : p.price,
          v.missing ? null : p.volume,
          v.missing ? null : p.mix,
          v.missing ? null : p.delta,
          p.best,
          p.contractImpact,
          p.contractCount,
        ]),
      ],
    },
    {
      name: '待核',
      rows: [
        ['单号', '内码', '分录', '待核原因'],
        ...v.rejected.map((p) => [p.v.bill, p.v.fid, p.v.entry, p.problem]),
      ],
    },
    ...costFile([
      ...v.parts.flatMap((p) => p.list),
      ...v.rejected.map((p) => p.v),
    ]),
  ];
}
