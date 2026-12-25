import * as XLSX from 'xlsx';
import { normalizeArrivalDate } from '@/lib/businessDate';
import { readFirstSheet, sheetRange } from '@/lib/excel';
import type { PackagingBasic } from '@/features/packaging/types';
import type { OrderImport, OrderKind, OrderLine } from './types';

export const AFTERSALE_COLUMNS = {
  material: '物料编码',
  qty: '申请数量',
  date: '到货日期',
  supplier: '建议供应商',
  purchaser: '采购员',
  warehouse: '仓库',
} as const;
export const SUBCONTRACT_COLUMNS = {
  materialName: '物料名称',
  material: '物料编码',
  qty: '数量',
  date: '计划完工时间',
  supplier: '供应商',
  purchaser: '采购员',
  warehouse: '仓库',
} as const;
const columns = {
  aftersale: AFTERSALE_COLUMNS,
  subcontract: SUBCONTRACT_COLUMNS,
  packaging: {
    material: '物料编码',
    qty: '申请数量',
    date: '预计入库时间',
    supplier: '供应商',
    purchaser: '采购员',
    warehouse: '收货仓库',
  },
};

function readQty(value: unknown) {
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || !/^\+?\d+(?:\.\d+)?$/.test(value.trim()))
  )
    return NaN;
  const n = Number(value);
  return n > 0 && n <= Number.MAX_SAFE_INTEGER ? n : NaN;
}

export function inspectOrderSheet(
  kind: OrderKind,
  sheet: XLSX.WorkSheet,
  options: {
    name?: string;
    date1904?: boolean;
    sheetCount?: number;
    filename?: string;
    digest?: string;
    id?: string;
  } = {},
): OrderImport {
  const range = sheetRange(sheet);
  const result: OrderImport = {
    kind,
    filename: options.filename || '',
    sheet: options.name || 'Sheet1',
    sheetCount: options.sheetCount ?? 1,
    digest: options.digest || '',
    id: options.id || crypto.randomUUID(),
    lines: [],
    issues: [],
    empty: 0,
    corrections: [],
  };
  const col = columns[kind],
    pack = kind === 'packaging';
  const cell = (r: number, c: number): XLSX.CellObject | undefined =>
    c < 0 ? undefined : sheet[XLSX.utils.encode_cell({ r, c })];
  const text = (r: number, c: number) => {
    const value = cell(r, c);
    return String(value?.w ?? value?.v ?? '').trim();
  };
  const rowText = (r: number) =>
    Array.from({ length: range.e.c + 1 }, (_, c) => text(r, c));
  const required = [
    col.material,
    col.qty,
    col.date,
    col.supplier,
    ...(pack ? ['货主'] : []),
  ];
  let header = range.s.r;
  if (pack && rowText(header).includes('基础信息')) header++;
  const headers = rowText(header);
  const missing = required.filter((label) => !headers.includes(label));
  if (missing.length)
    throw new Error('Excel 表头缺少' + missing.join('、') + '，请使用对应模板');
  for (const label of new Set([
    ...Object.values(col),
    '货主',
    '单位',
    '保管者',
  ])) {
    const count = headers.filter((h) => h === label).length;
    if (count > (pack && label === '货主' ? 2 : 1))
      throw new Error('第 ' + (header + 1) + ' 行表头重复：' + label);
  }
  const basicOwner = headers.indexOf('货主');
  const detailOwner = headers.indexOf('货主', basicOwner + 1);
  const groups = new Map<string, Map<string, PackagingBasic>>();
  const candidates = new Map<
    string,
    { explicit?: PackagingBasic; line: OrderLine }
  >();
  for (let r = header + 1; r <= range.e.r; r++) {
    const values = rowText(r);
    const row = r + 1;
    const read = (label: string) => values[headers.indexOf(label)] || '';
    if (!values.some(Boolean) && !values.some((_, c) => cell(r, c)?.f)) {
      result.empty++;
      continue;
    }
    const issue = (reason: string) => result.issues.push({ row, reason });
    if (
      values.some(
        (_, c) =>
          cell(r, c)?.t === 'e' || (cell(r, c)?.f && cell(r, c)?.v == null),
      )
    ) {
      issue('存在错误值或未计算的公式，请转为确定值');
      continue;
    }
    const supplier = read(col.supplier),
      purchaser = read(col.purchaser),
      materialNumber = read(col.material);
    let explicit: PackagingBasic | undefined;
    const owner = values[basicOwner] || '';
    if (pack && (supplier || owner || purchaser)) {
      if (!supplier || !owner) {
        issue('基础信息须同时填写供应商和货主');
        continue;
      }
      const choices = groups.get(owner) ?? new Map<string, PackagingBasic>();
      const key = JSON.stringify([supplier, purchaser, owner]);
      explicit = choices.get(key) ?? {
        id: 'b' + row,
        supplier,
        purchaser,
        owner,
      };
      choices.set(key, explicit);
      groups.set(owner, choices);
    }
    if (
      !materialNumber &&
      pack &&
      explicit &&
      values.every(
        (v, c) =>
          !v ||
          [
            headers.indexOf(col.supplier),
            headers.indexOf(col.purchaser),
            basicOwner,
          ].includes(c),
      )
    )
      continue;
    const reasons: string[] = [];
    if (!materialNumber) reasons.push('缺少物料编码');
    if (!pack && !supplier) reasons.push('缺少' + col.supplier);
    const dateCell = cell(r, headers.indexOf(col.date));
    let date = '';
    try {
      date = normalizeArrivalDate(dateCell?.v, dateCell?.w, options.date1904);
    } catch {
      reasons.push(col.date + '格式无效');
    }
    const qty = readQty(cell(r, headers.indexOf(col.qty))?.v);
    if (!Number.isFinite(qty)) reasons.push(col.qty + '无效');
    const detail = values[detailOwner] || owner;
    if (pack && !detail) reasons.push('明细缺少货主');
    if (reasons.length) {
      issue(reasons.join('，'));
      continue;
    }
    const common = {
      id: [result.id, result.sheet, row].join('/'),
      sourceRow: row,
      materialNumber,
      qty,
      supplier,
      purchaser,
      warehouse: read(col.warehouse),
      unit: read('单位') || read('计量单位'),
    };
    if (pack) {
      const line = {
        ...common,
        owner: detail,
        expectInDate: date,
        keeper: read('保管者'),
      };
      candidates.set(line.id, {
        line,
        explicit: explicit?.owner === detail ? explicit : undefined,
      });
    } else if (kind === 'aftersale')
      result.lines.push({ ...common, arrivalDate: date });
    else
      result.lines.push({
        ...common,
        materialName: read('物料名称'),
        planFinishDate: date,
      });
  }
  for (const { explicit, line } of candidates.values()) {
    if (!('owner' in line)) continue;
    const choices = [...(groups.get(line.owner)?.values() ?? [])];
    const selected =
      explicit ?? (choices.length === 1 ? choices[0] : undefined);
    if (!selected) {
      const reason =
        '明细货主 ' +
        line.owner +
        (choices.length
          ? ' 对应多个表头，请确认供应商及采购员'
          : ' 没有对应的基础信息');
      result.issues.push({
        row: line.sourceRow,
        reason,
        ...(choices.length ? { candidates: choices, line } : {}),
      });
    } else
      result.lines.push({
        ...line,
        supplier: selected.supplier,
        purchaser: selected.purchaser,
      });
  }
  result.issues.sort((a, b) => a.row - b.row);
  result.lines.sort((a, b) => a.sourceRow - b.sourceRow);
  if (!result.lines.length && !result.issues.length)
    throw new Error('Excel 没有可下单的明细');
  return result;
}

export function resolveOwner(
  data: OrderImport,
  row: number,
  id: string,
  operator: string,
): OrderImport {
  const issue = data.issues.find((i) => i.row === row);
  const choice = issue?.candidates?.find((c) => c.id === id);
  if (!issue?.line || !choice) throw new Error('候选表头已变化');
  return {
    ...data,
    issues: data.issues.filter((i) => i !== issue),
    lines: [
      ...data.lines,
      { ...issue.line, supplier: choice.supplier, purchaser: choice.purchaser },
    ].sort((a, b) => a.sourceRow - b.sourceRow),
    corrections: [
      ...data.corrections,
      {
        row,
        before: issue.reason,
        after: [choice.owner, choice.supplier, choice.purchaser].join(' / '),
        operator,
      },
    ],
  };
}
export function inspectOrder(
  kind: OrderKind,
  bytes: ArrayBuffer | Uint8Array,
  filename = '',
  digest = '',
) {
  const { sheet, ...meta } = readFirstSheet(bytes);
  return inspectOrderSheet(kind, sheet, { ...meta, filename, digest });
}
export function checkedLines(data: OrderImport) {
  if (data.issues.length)
    throw new Error(
      data.issues.map((i) => '第 ' + i.row + ' 行' + i.reason).join('\n'),
    );
  return data.lines;
}
