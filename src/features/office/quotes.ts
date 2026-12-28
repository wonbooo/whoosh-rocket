import { inputColumns, type Sheet } from '@/lib/excelLayout';
import type { Grid } from './workbooks';
import { numberValue, key, group, type Line } from '../insights/lines';
import { orderTemplate } from '../orders/templates';
import type { OrderKind } from '../orders/types';
import { workbookBytes } from '@/lib/downloadWorkbook';
export const quoteColumns = [
  '物料编码',
  '物料名称',
  '规格',
  '单位',
  '采购数量',
  '供应商编码',
  '供应商名称',
  '币别',
  '含税单价',
  '未税单价',
  '税率(%)',
  '运费',
  '起订量',
  '交期(天)',
];
export const quoteExamples = [
  [
    'M001',
    '外箱',
    '中号',
    '个',
    500,
    'S001',
    '云杉包装',
    'CNY',
    2.3,
    '',
    '',
    80,
    500,
    4,
  ],
  [
    'M001',
    '外箱',
    '中号',
    '个',
    500,
    'S002',
    '晴川包装',
    'CNY',
    '',
    1.91,
    13,
    50,
    600,
    6,
  ],
  [
    'M002',
    '条码贴',
    '小号',
    '张',
    1000,
    'S002',
    '晴川包装',
    'CNY',
    0.28,
    '',
    '',
    10,
    1000,
    3,
  ],
];
export function quoteTemplate(): Sheet[] {
  const columns = inputColumns(
    quoteColumns,
    ['物料编码', '单位', '采购数量', '供应商编码', '币别'],
    {
      含税单价: { hint: '含税单价和未税单价只填一种。' },
      未税单价: { hint: '填未税单价时还需填写税率。' },
      '税率(%)': {
        format: 'tax',
        hint: '税率请带百分号，例如 13%。免税请填 0%。',
      },
      '交期(天)': { hint: '按整天填写，例如 7。' },
    },
  );
  return [
    { name: '报价', role: 'input', columns, rows: [quoteColumns] },
    {
      name: '填写示例',
      role: 'example',
      columns,
      footerRows: 1,
      rows: [
        quoteColumns,
        ...quoteExamples,
        [
          '填写方法',
          '在第一张表填写。深蓝列必填，单价二选一。填写未税单价时需同时填税率，例如 13%。',
        ],
      ],
    },
  ];
}
export interface Quote {
  id: string;
  code: string;
  name: string;
  spec: string;
  unit: string;
  vendor: string;
  company: string;
  currency: string;
  price: number;
  net?: number;
  tax?: number;
  requested: number;
  qty: number;
  shipping: number;
  days?: number;
  minimum: number;
  total: number;
  source: string;
}
const alias: Record<string, string[]> = {
  物料编码: ['商品编码', '物料代码'],
  单位: ['采购单位', '计量单位'],
  采购数量: ['数量', '需求量'],
  供应商编码: ['供应商', '供应商代码'],
  币别: ['币种', '结算币别'],
  未税单价: ['不含税单价'],
  '税率(%)': ['税率', '税率（%）', '税率（％）'],
  '交期(天)': ['交期天数', '交期（天）'],
};
export function parseQuotes(grids: Grid[]): Quote[] {
  return grids.flatMap((g, j) =>
    g.rows.map((r, i) => {
      try {
        const get = (k: string) => {
          const keys = [k, ...(alias[k] ?? [])];
          const indexes = g.headers.flatMap((h, i) =>
            keys.includes(h) ? [i] : [],
          );
          if (indexes.length > 1) throw new Error('字段重复 ' + k);
          return String(r[indexes[0]] ?? '').trim();
        };
        const code = get('物料编码'),
          vendor = get('供应商编码'),
          unit = get('单位'),
          currency = get('币别').toUpperCase(),
          name = get('物料名称'),
          company = get('供应商名称'),
          spec = get('规格');
        if (!code || !vendor || !unit || !currency)
          throw new Error('需填写物料编码、供应商编码、单位、币别');
        const requested = numberValue(get('采购数量')),
          net = numberValue(get('未税单价')),
          gross = numberValue(get('含税单价'));
        const tax = numberValue(get('税率(%)').replace(/[%％]$/, '')),
          shipping = numberValue(get('运费')) ?? 0,
          minimum = numberValue(get('起订量')) ?? 0,
          days = numberValue(get('交期(天)'));
        if (
          !requested ||
          requested < 0 ||
          shipping < 0 ||
          minimum < 0 ||
          (days != null && (!Number.isInteger(days) || days < 0)) ||
          (tax != null && (tax > 100 || tax < 0))
        )
          throw new Error('请检查数量、交期、税率和运费');
        if (gross != null && net != null)
          throw new Error('含税价和未税价只填一种');
        const price =
          gross ?? (net != null && tax != null ? net * (1 + tax / 100) : 0);
        if (price <= 0) throw new Error('需提供含税价，或者填写未税价和税率');
        const qty = Math.max(requested, minimum),
          total =
            Math.round((price * qty + shipping + Number.EPSILON) * 100) / 100;
        if (!Number.isSafeInteger(Math.round(total * 100)))
          throw new Error('报价总额超出范围');
        return {
          id: j + '-' + i,
          code,
          name,
          spec,
          unit,
          vendor,
          company,
          currency,
          price,
          net: net ?? undefined,
          tax: tax ?? undefined,
          requested,
          qty,
          shipping,
          minimum,
          days,
          total,
          source: g.title,
        };
      } catch (e) {
        throw new Error(
          g.title +
            ' · 第 ' +
            (i + 2) +
            ' 行 · ' +
            (e instanceof Error ? e.message : '报价无法读取'),
        );
      }
    }),
  );
}
export const quoteKey = (q: Quote) =>
  key(q.code, q.spec, q.unit, q.currency, q.requested);
export function plans(rows: Quote[]) {
  return [...group(rows, quoteKey)].map(([id, quotes]) => ({
    id,
    quotes: quotes
      .slice()
      .sort(
        (a, b) =>
          a.total - b.total || (a.days ?? Infinity) - (b.days ?? Infinity),
      ),
  }));
}
export function latestQuote(q: Quote, rows: Line[]) {
  const list = rows.filter(
    (r) =>
      r.item === q.code &&
      r.unit === q.unit &&
      r.currency === q.currency &&
      (r.spec ?? '') === q.spec &&
      r.qty! > 0 &&
      r.amount! > 0,
  );
  const day = list.reduce((d, r) => (r.date > d ? r.date : d), '');
  const same = list.filter((r) => r.date === day);
  return same.length
    ? {
        day,
        price:
          same.reduce((v, r) => v + r.amount!, 0) /
          same.reduce((v, r) => v + r.qty!, 0),
      }
    : null;
}
export function quoteFile(
  selected: Quote[],
  kind: OrderKind,
  info: {
    date: string;
    buyer: string;
    warehouse: string;
    owner: string;
    keeper: string;
  },
) {
  if (
    !selected.length ||
    !info.date ||
    !info.warehouse ||
    !info.buyer ||
    (kind === 'packaging' && (!info.owner || !info.keeper))
  )
    throw new Error('请勾选报价并填写预检所需的编码和日期');
  if (new Set(selected.map((q) => q.code)).size !== selected.length)
    throw new Error(
      '同一物料有多组单位、需求量或币别，预检前请每个编码只选一组',
    );
  const template = orderTemplate(kind),
    sheet = { ...template, rows: template.rows.map((row) => [...row]) };
  sheet.rows.at(-1)!.push('单位');
  const { date, buyer, warehouse, owner, keeper } = info;
  for (const q of selected) {
    const row =
      kind === 'packaging'
        ? [
            q.vendor,
            buyer,
            owner,
            q.code,
            warehouse,
            q.qty,
            owner,
            date.replaceAll('-', '/'),
            keeper,
          ]
        : [
            ...(kind === 'subcontract' ? [q.name || q.code] : []),
            q.code,
            q.qty,
            date.replaceAll('-', '/'),
            q.vendor,
            buyer,
            warehouse,
          ];
    sheet.rows.push([...row, q.unit]);
  }
  return new File(
    [
      workbookBytes({
        rows: sheet.rows,
        headerRow: sheet.headerRow,
        columns: [...(sheet.columns ?? []), { format: 'text' }],
        merges: sheet.merges?.map((m) =>
          m.s.c === 0 ? m : { ...m, e: { ...m.e, c: m.e.c + 1 } },
        ),
      }),
    ],
    '询价选单-' + date + '.xlsx',
    {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  );
}
