import type { ExcelColumn, ExcelFormat } from '@/lib/excelLayout';
import { excelSerialToYmd } from '@/lib/businessDate';
import { sheetRange } from '@/lib/excel';
import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import { iso } from '../insights/dates';
import { numberValue } from '../insights/lines';
import type { Cell, Sheet } from '../office/files';
import {
  type Column,
  type Row,
  type TableId,
  type Book,
  fields,
  dates,
  numeric,
  columnName,
  createBook,
  identity,
  primary,
  primaryRow,
  selectedTables,
  optionalLive,
} from './model';
import { family, type Operation } from './catalog';

function readText(n: unknown) {
  if (typeof n === 'number' && !Number.isSafeInteger(n))
    throw new Error('标识请使用文本格式，防止精度丢失');
  const value = String(n ?? '').trim();
  if (value.length > 200 || Array.from(value).some((v) => v.charCodeAt(0) < 32))
    throw new Error('字段过长或包含控制字符');
  return value;
}
const intFields: Column[] = [
  'priority',
  'lead',
  'cycle',
  'aisle',
  'bay',
  'level',
];
const movementKinds = ['入库', '退回入库', '消耗', '其他出库'];
const purchaseStages = [
  '采购申请',
  '采购订单',
  '收料通知',
  '采购入库',
  '采购退料',
];
const approvalStates = ['已审核', '待核对', '已作废'];
const offerKinds = ['报价', '合同'];

export function normalizeRow(
  t: TableId,
  raw: Partial<Record<Column, unknown>>,
  date1904 = false,
): Row {
  const spec = fields[t];
  const data: Partial<Record<Column, string | number>> = {};
  for (const k of spec.columns) {
    const v = raw[k];
    if (v == null || String(v).trim() === '') {
      if (spec.required.includes(k)) throw new Error('缺少' + columnName(t, k));
      continue;
    }
    if (dates.has(k)) {
      if (
        typeof v !== 'number' &&
        !/^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{2}:\d{2}.*)?$/.test(
          String(v).trim(),
        )
      )
        throw new Error(columnName(t, k) + ' 应为年月日');
      data[k] = iso(
        typeof v === 'number'
          ? excelSerialToYmd(v, date1904)
          : String(v).trim(),
      );
    } else if (numeric.has(k)) {
      const n = numberValue(v);
      if (n == null || !Number.isFinite(n) || Math.abs(n) > 1e14)
        throw new Error('请检查' + columnName(t, k));
      if (intFields.includes(k) && (!Number.isSafeInteger(n) || n > 1000000))
        throw new Error(columnName(t, k) + ' 应为整数');
      if (n < 0 && !(t === 'stock' && ['qty', 'available'].includes(k)))
        throw new Error(columnName(t, k) + ' 不能为负数');
      if (
        n === 0 &&
        (['pack', 'price', 'aisle', 'bay', 'level'].includes(k) ||
          (k === 'qty' &&
            ['moves', 'incoming', 'orders', 'delays', 'refunds'].includes(t)))
      )
        throw new Error(columnName(t, k) + ' 应大于零');
      data[k] = n;
    } else data[k] = readText(v);
  }
  const row = {
    org: '',
    bill: '',
    fid: '',
    entry: '',
    date: '',
    id: '',
    ...data,
  } as Row;
  if (!row.org || row.org === '0' || row.entry === '0' || row.fid === '0')
    throw new Error('组织、单据内码或分录标识无效');
  if (t === 'stock') row.bill = row.fid;
  if (t === 'orders') {
    if (!(row.amount! > 0)) throw new Error('成交金额应为正数');
    row.price = row.amount! / row.qty!;
  }
  if (t === 'moves' && !movementKinds.includes(row.kind!))
    throw new Error('无法识别流水类型');
  if (t === 'steps' && !purchaseStages.includes(row.stage!))
    throw new Error('请核对采购环节');
  if (t === 'payables' || t === 'payments') row.stage = spec.title;
  if (row.status)
    row.status =
      ({ C: '已审核', A: '待核对', B: '待核对' } as Record<string, string>)[
        row.status
      ] ?? row.status;
  if (row.status && !approvalStates.includes(row.status))
    throw new Error('请核对审核或作废状态');
  if (
    t === 'offers' &&
    (!offerKinds.includes(row.kind!) || row.due! < row.date)
  )
    throw new Error('请核对基准类型及有效期');
  if (
    t === 'inspections' &&
    Math.abs(row.good! + row.bad! - row.inspected!) > 1e-7
  )
    throw new Error('合格与不合格数之和不等于检验数');
  if (t === 'policy' && row.cost != null && !row.currency)
    throw new Error('提供单位成本时必须填写币别');
  if (
    (row.parent || row.parentFid || row.parentEntry) &&
    !(row.parent && row.parentFid && row.parentEntry)
  )
    throw new Error('来源环节、来源单据及来源分录必须同时填写');
  row.id = identity(t, row);
  return row;
}
export function validateTable(t: TableId, rows: Row[]) {
  const seen = new Set<string>();
  for (const row of rows) {
    const id = identity(t, row);
    if (seen.has(id))
      throw new Error(
        fields[t].title +
          ' 存在重复记录，已停止计算。请核对组织、单据和分录内码。',
      );
    seen.add(id);
  }
  return rows;
}
function fieldFormat(key: Column): ExcelFormat {
  if (dates.has(key)) return 'date';
  if (!numeric.has(key)) return 'text';
  if (intFields.includes(key)) return 'integer';
  if (key === 'cost' || key === 'price') return 'price';
  if (key === 'amount' || key === 'balance') return 'amount';
  return 'quantity';
}

function fieldOptions(t: TableId): Partial<Record<Column, ExcelColumn>> {
  return {
    kind: { choices: t === 'moves' ? movementKinds : offerKinds },
    stage: { choices: purchaseStages },
    status: { choices: approvalStates },
    parent: {
      choices:
        t === 'payments'
          ? ['应付分录']
          : t === 'payables'
            ? ['采购入库', '采购订单']
            : purchaseStages,
      hint: '有来源时，请一起填写来源环节、来源单据内码和来源分录内码。',
    },
    priority: { hint: '同一天有不同方向的流水时，按发生顺序填整数。' },
  };
}

export function tableSheet(t: TableId, rows: Row[] = [], input = false): Sheet {
  const columns = fields[t].columns;
  const options = fieldOptions(t);
  return {
    name: fields[t].title,
    role: input ? 'input' : undefined,
    columns: columns.map((key) => ({
      format: fieldFormat(key),
      ...(input && {
        required: fields[t].required.includes(key),
        ...options[key],
      }),
    })),
    rows: [
      columns.map((k) => columnName(t, k)),
      ...rows.map((r) => columns.map((k) => r[k])),
    ],
  };
}
export function sourceSheets(
  op: Operation,
  data?: Book,
  supplement = false,
): Sheet[] {
  const tabs = selectedTables(op).filter(
    (t) => !supplement || optionalLive.includes(t),
  );
  return [
    {
      name: '填表说明',
      role: 'guide',
      inputs: { B2: { format: 'date' } },
      columns: [{ width: 19 }, { width: 54 }, { width: 54 }],
      rows: [
        ['工作表', '说明', '必填列'],
        [
          '核对基准日',
          data?.day ?? '',
          '深蓝列必填。黄色格留空时按导入日，库存按快照日。',
        ],
        ...tabs.map((t) => [
          fields[t].title,
          fields[t].note,
          fields[t].required.map((k) => columnName(t, k)).join('、'),
        ]),
        [
          '核对范围',
          '一份文件仅限同一组织。编码、内码及分录标识请用文本，日期用 YYYY-MM-DD。公式请先转成值。每日库存只用一个快照日。',
        ],
        [
          '补充工作表',
          '在金蝶查询后单独选择补充表。状态、计量单位、规格、组织及内码必须与来源一致。缺少依据不会补零。',
        ],
        [
          '数据性质',
          data?.source === '示例'
            ? '虚构示例，仅用于演练。请使用空模板装载业务数据。'
            : '自行校验来源和完整性后使用。',
        ],
      ],
    },
    ...tabs.map((t) => tableSheet(t, data?.tables[t] ?? [], true)),
  ];
}

export async function parseBook(
  bytes: ArrayBuffer,
  op: Operation,
  today: string,
  supplement = false,
) {
  if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES)
    throw new Error('请使用不超过 16 MB 的非空 Excel');
  const x = await import('xlsx');
  const tabs = selectedTables(op).filter(
    (t) => !supplement || optionalLive.includes(t),
  );
  const names = tabs.map((t) => fields[t].title);
  const workbook = x.read(bytes, {
    type: 'array',
    cellDates: false,
    cellHTML: false,
    cellNF: true,
    sheetRows: 50001,
    sheets: [...names, '填表说明'],
  });
  const example = workbook.Sheets['填表说明'];
  const isDemo =
    !!example &&
    Object.values(example).some(
      (v) =>
        typeof v === 'object' &&
        v &&
        'v' in v &&
        String(v.v).startsWith('虚构示例'),
    );
  if (isDemo && supplement) throw new Error('不能将虚构示例补入在线结果');
  const book = createBook(today, isDemo ? '示例' : '工作簿');
  let cells = 0;
  if (example?.['!ref']) {
    const range = sheetRange(example);
    cells = (range.e.r + 1) * (range.e.c + 1);
    if (example.A2?.v === '核对基准日') {
      const date = example.B2;
      if (date?.f || date?.t === 'e') throw new Error('核对基准日请填写日期值');
      if (date && String(date.v ?? '').trim()) {
        const day = iso(
          typeof date.v === 'number'
            ? excelSerialToYmd(date.v, !!workbook.Workbook?.WBProps?.date1904)
            : String(date.v).trim(),
        );
        if (day > today) throw new Error('核对基准日不能晚于今天');
        if (supplement && day !== today)
          throw new Error('补充表与当前查询日期不一致');
        book.day = day;
      }
    }
  }
  const orgs = new Set<string>();
  for (const t of tabs) {
    const name = fields[t].title,
      sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const { s, e } = sheetRange(sheet);
    cells += (e.r + 1) * (e.c + 1);
    if (cells > 2000000) throw new Error('一次最多核对 200 万个单元格');
    const cell = (r: number, c: number): Cell => {
      const v = sheet[x.utils.encode_cell({ r, c })];
      if (!v) return '';
      if (v.f || v.t === 'e')
        throw new Error(
          name + ' 第 ' + (r + 1) + ' 行存在公式或错误值，请先粘贴为值',
        );
      return v.v ?? '';
    };
    const columns = new Map<string, number>();
    for (let c = s.c; c <= e.c; c++) {
      const label = String(cell(s.r, c)).trim();
      if (!label || columns.has(label))
        throw new Error(name + ' 表头存在重复或空列');
      columns.set(label, c);
    }
    for (const k of fields[t].required)
      if (!columns.has(columnName(t, k)))
        throw new Error(name + ' 缺少列 ' + columnName(t, k));
    const rows: Row[] = [];
    for (let i = s.r + 1; i <= e.r; i++) {
      const input: Partial<Record<Column, Cell>> = {};
      for (const k of fields[t].columns) {
        const c = columns.get(columnName(t, k));
        if (c == null) continue;
        const val = cell(i, c);
        if (val == null || !String(val).trim()) continue;
        if (typeof val === 'number' && !numeric.has(k) && !dates.has(k)) {
          if (!Number.isSafeInteger(val) || String(val).length > 15)
            throw new Error(name + ' 第 ' + (i + 1) + ' 行的编号需用文本保存');
          input[k] = sheet[x.utils.encode_cell({ r: i, c })]?.w ?? val;
        } else input[k] = val;
      }
      if (!Object.keys(input).length) continue;
      try {
        const row = normalizeRow(
          t,
          input,
          !!workbook.Workbook?.WBProps?.date1904,
        );
        rows.push(row);
        orgs.add(row.org);
      } catch (e) {
        throw new Error(
          name +
            ' 第 ' +
            (i + 1) +
            ' 行 · ' +
            (e instanceof Error ? e.message : '数据无效'),
        );
      }
    }
    book.tables[t] = validateTable(t, rows);
  }
  if (orgs.size > 1) throw new Error('发现多个组织，请按组织拆分后导入');
  if (!supplement && !primaryRow(book, op))
    throw new Error(
      op === 'supplierRisk'
        ? '请填写采购成交、待交付、来料检验或采购退料'
        : '请填写主表 ' + fields[primary(family(op))].title,
    );
  if (supplement && !Object.keys(book.tables).length)
    throw new Error('未匹配到可用的补充表');
  const days = new Set(book.tables.stock?.map((r) => r.date));
  if (days.size > 1) throw new Error('库存快照日期不一致');
  if (days.size) book.day = Array.from(days)[0];
  if (book.day > today) throw new Error('不能使用未来日期的库存快照');
  for (const id of [
    'orders',
    'inspections',
    'refunds',
    'delays',
    'steps',
    'payables',
    'payments',
  ] as const) {
    if (book.tables[id]?.some((r) => r.date > book.day))
      throw new Error(fields[id].title + ' 存在晚于核对基准日的业务日期');
  }
  return book;
}
