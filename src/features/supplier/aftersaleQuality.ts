import * as XLSX from 'xlsx';
import { readFirstSheet } from '@/lib/excel';
import { excelSerialToYmd, toYmd } from '@/lib/businessDate';
import { redactDescription } from './privacy';

// Keep the existing workbook entry point. Views read the lightweight data
// module directly, so only the importer/worker loads SheetJS.
export * from './aftersaleData';
import {
  REQUIRED_COLUMNS,
  CATEGORY_LABELS,
  normalizeHeader,
  normalizeSupplier,
  toCents,
  type AftersaleUpload,
  type AftersaleSheet,
  type ComplaintEvent,
} from './aftersaleData';
const LEGACY_MONTH_TOKENS = new Set(['旧系统', '无', '未知']);

type ColumnKey =
  (typeof REQUIRED_COLUMNS)[number][0] | 'category' | 'issue' | 'description';

const MISSING_TOKENS = new Set(['-', '—', '–', '－', '/', '／']);

interface RawCell {
  value: unknown;
  text: string;
}

export function parseAftersaleQualityWorkbook(
  data: ArrayBuffer | Uint8Array,
): AftersaleUpload {
  const { sheet, date1904 } = readFirstSheet(data);
  return parseSheet(sheet, date1904);
}

function parseSheet(sheet: XLSX.WorkSheet, date1904 = false): AftersaleUpload {
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1');
  const {
    row: headerRow,
    displayHeaders,
    headers,
  } = findHeaderRow(sheet, range);
  const columns = new Map<ColumnKey, number>();
  const missing: string[] = [];
  for (const [key, label] of REQUIRED_COLUMNS) {
    const normalized = normalizeHeader(label);
    const index = headers.findIndex((header) => header === normalized);
    if (index < 0) {
      missing.push(label);
    } else {
      columns.set(key, index);
    }
  }
  const categoryIndex = headers.findIndex((header) =>
    CATEGORY_LABELS.some((label) => normalizeHeader(label) === header),
  );
  if (categoryIndex < 0) {
    missing.push('问题大类');
  } else {
    columns.set('category', categoryIndex);
  }
  const issueIndex = headers.findIndex(
    (header) => header === normalizeHeader('问题小类'),
  );
  if (issueIndex >= 0) {
    columns.set('issue', issueIndex);
  }
  const descriptionIndex = headers.findIndex((header) =>
    header.startsWith(normalizeHeader('问题描述')),
  );
  if (descriptionIndex >= 0) {
    columns.set('description', descriptionIndex);
  }
  if (missing.length > 0) {
    throw new Error(`Excel 表头需包含${missing.join('、')}。`);
  }

  const skipped = { noDate: 0, noSupplier: 0 };
  const grouped = new Map<
    string,
    { events: ComplaintEvent[]; rows: string[][] }
  >();
  for (let row = headerRow + 1; row <= range.e.r; row += 1) {
    if (rowIsEmpty(sheet, row, range)) {
      continue;
    }
    const result = readEvent(sheet, row, columns, date1904);
    if (result.kind === 'empty') {
      continue;
    }
    if (result.kind === 'skip') {
      skipped[result.reason] += 1;
      continue;
    }
    const cells: string[] = [];
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      if (![...columns.values()].includes(column)) continue;
      cells.push(
        redactDescription(cellString(readCell(sheet, row, column)))
          .replace(/\r?\n/g, ' ')
          .trim(),
      );
    }
    let bucket = grouped.get(result.month);
    if (!bucket) {
      bucket = { events: [], rows: [] };
      grouped.set(result.month, bucket);
    }
    bucket.events.push(result.event);
    bucket.rows.push(cells);
  }
  if (grouped.size === 0) {
    throw new Error('Excel 没有客诉数据。');
  }
  const months = [...grouped.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, bucket]) => ({
      month,
      events: bucket.events,
      sheet: trimSheet(
        displayHeaders.filter((_, i) => [...columns.values()].includes(i)),
        bucket.rows,
      ),
    }));
  return { months, skipped };
}

function findHeaderRow(
  sheet: XLSX.WorkSheet,
  range: XLSX.Range,
): { row: number; headers: string[]; displayHeaders: string[] } {
  let candidate: {
    row: number;
    headers: string[];
    displayHeaders: string[];
  } | null = null;
  for (let row = range.s.r; row <= range.e.r; row += 1) {
    const displayHeaders: string[] = [];
    const headers: string[] = [];
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      const label = cellString(readCell(sheet, row, column)).trim();
      displayHeaders[column] = label;
      headers[column] = normalizeHeader(label);
    }
    const hasSupplier = headers.includes('厂家');
    const hasQuantity = headers.includes('数量(个)');
    if (hasSupplier && hasQuantity) {
      return { row, headers, displayHeaders };
    }
    if (!candidate && hasSupplier) {
      candidate = { row, headers, displayHeaders };
    }
  }
  if (candidate) {
    return candidate;
  }
  throw new Error(
    'Excel 表头需包含厂家、数量（个）、处理方案、我司赔付金额、厂家赔付金额、登记日期、问题大类。',
  );
}

type RowResult =
  | { kind: 'event'; event: ComplaintEvent; month: string }
  | { kind: 'skip'; reason: 'noDate' | 'noSupplier' }
  | { kind: 'empty' };

function readEvent(
  sheet: XLSX.WorkSheet,
  row: number,
  columns: Map<ColumnKey, number>,
  date1904: boolean,
): RowResult {
  const supplierCell = readCell(sheet, row, columns.get('supplier') ?? -1);
  const quantityCell = readCell(sheet, row, columns.get('quantity') ?? -1);
  const solutionCell = readCell(sheet, row, columns.get('solution') ?? -1);
  const companyCell = readCell(sheet, row, columns.get('companyPay') ?? -1);
  const factoryCell = readCell(sheet, row, columns.get('factoryPay') ?? -1);
  const categoryCell = readCell(sheet, row, columns.get('category') ?? -1);
  const issueCell = readCell(sheet, row, columns.get('issue') ?? -1);
  const descriptionCell = readCell(
    sheet,
    row,
    columns.get('description') ?? -1,
  );
  const dateCell = readCell(sheet, row, columns.get('registeredAt') ?? -1);
  const supplier = normalizeSupplier(cellString(supplierCell));
  const quantityText = cellString(quantityCell).trim();
  const solutionText = cellString(solutionCell).trim();
  const companyText = cellString(companyCell).trim();
  const factoryText = cellString(factoryCell).trim();
  const category = firstSegment(categoryCell);
  const issue = optionalText(issueCell);
  const description = redactDescription(optionalText(descriptionCell));
  const dateText = cellString(dateCell).trim();
  if (
    !supplier &&
    !quantityText &&
    !solutionText &&
    !companyText &&
    !factoryText &&
    !category &&
    !dateText &&
    !numericValue(quantityCell) &&
    !numericValue(companyCell) &&
    !numericValue(factoryCell) &&
    !numericValue(dateCell)
  ) {
    return { kind: 'empty' };
  }
  const month = yearMonth(dateCell, date1904);
  if (!month) {
    return { kind: 'skip', reason: 'noDate' };
  }
  if (!supplier) {
    return { kind: 'skip', reason: 'noSupplier' };
  }
  return {
    kind: 'event',
    month,
    event: {
      supplier,
      quantity: parseQuantity(quantityCell, row),
      companyPay: parseAmount(companyCell, row, '我司赔付金额'),
      factoryPay: parseAmount(factoryCell, row, '厂家赔付金额'),
      category,
      pending: solutionText === '待跟进',
      ...(issue ? { issue } : {}),
      ...(description ? { description } : {}),
    },
  };
}

function optionalText(cell: RawCell): string {
  const text = cellString(cell).replace(/\r?\n/g, ' ').trim();
  if (!text || MISSING_TOKENS.has(text)) {
    return '';
  }
  return text;
}

function numericText(line: string, quantity = false): number | null {
  // 保留千分组直至格式校验完成，避免将 1,2 等异常内容当作 12。
  const value = quantity ? line.replace(/\s*个$/, '').trim() : line.trim();
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(value))
    return null;
  const n = Number(value.replaceAll(',', ''));
  return Number.isFinite(n) &&
    Math.abs(n) <= Number.MAX_SAFE_INTEGER / (quantity ? 1 : 100)
    ? n
    : null;
}

function parseQuantity(cell: RawCell, row: number): number | null {
  if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
    return cell.value;
  }
  const source = cellString(cell).trim();
  if (!source) {
    return null;
  }
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const numbers: number[] = [];
  for (const line of lines) {
    if (MISSING_TOKENS.has(line)) {
      continue;
    }
    const value = numericText(line, true);
    if (value == null) {
      throw new Error(
        `第 ${row + 1} 行数量无效。数量（个）列限数字或以“个”结尾，其他单位请先核实换算。`,
      );
    }
    numbers.push(value);
  }
  if (numbers.length === 0) {
    return null;
  }
  return numbers.reduce((sum, value) => sum + value, 0);
}

function parseAmount(cell: RawCell, row: number, label: string): number | null {
  if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
    return toCents(cell.value) / 100;
  }
  const source = cellString(cell).trim();
  if (!source) {
    return null;
  }
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const numbers: number[] = [];
  for (const line of lines) {
    if (MISSING_TOKENS.has(line)) {
      continue;
    }
    const value = numericText(line);
    if (value == null) {
      throw new Error(
        `第 ${row + 1} 行${label}无效。请填写十进制金额，千分位需每三位一组。`,
      );
    }
    numbers.push(value);
  }
  if (numbers.length === 0) {
    return null;
  }
  return toCents(numbers.reduce((sum, value) => sum + value, 0)) / 100;
}

function yearMonth(cell: RawCell, date1904 = false): string | null {
  if (cell.value instanceof Date && !Number.isNaN(cell.value.getTime())) {
    return formatMonth(cell.value.getFullYear(), cell.value.getMonth() + 1);
  }
  if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
    return excelSerialToYmd(cell.value, date1904).slice(0, 7).replace('/', '-');
  }
  const text = cellString(cell).trim();
  if (!text || MISSING_TOKENS.has(text) || LEGACY_MONTH_TOKENS.has(text)) {
    return null;
  }
  const match = text.match(
    /^(\d{4})[./年-](\d{1,2})(?:[./月-](\d{1,2})日?)?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/,
  );
  if (match?.[3]) toYmd(Number(match[1]), Number(match[2]), Number(match[3]));
  if (!match) {
    throw new Error('登记日期无效');
  }
  return formatMonth(Number(match[1]), Number(match[2]));
}

function formatMonth(year: number, month: number): string {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new Error('登记日期无效');
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function firstSegment(cell: RawCell): string {
  for (const part of cellString(cell).split(/\r?\n/)) {
    const trimmed = part.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return '';
}

function numericValue(cell: RawCell): boolean {
  return typeof cell.value === 'number' && Number.isFinite(cell.value);
}

function rowIsEmpty(
  sheet: XLSX.WorkSheet,
  row: number,
  range: XLSX.Range,
): boolean {
  for (let column = range.s.c; column <= range.e.c; column += 1) {
    const cell = readCell(sheet, row, column);
    if (cell.text.trim() || (cell.value != null && String(cell.value).trim())) {
      return false;
    }
  }
  return true;
}

function readCell(sheet: XLSX.WorkSheet, row: number, column: number): RawCell {
  if (column < 0) {
    return { value: null, text: '' };
  }
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })] as
    { v?: unknown; w?: string } | undefined;
  if (!cell) {
    return { value: null, text: '' };
  }
  return { value: cell.v ?? null, text: String(cell.w ?? '') };
}

function cellString(cell: RawCell): string {
  if (typeof cell.value === 'string') {
    return cell.value;
  }
  if (cell.text) {
    return cell.text;
  }
  if (cell.value == null) {
    return '';
  }
  return String(cell.value);
}

function trimSheet(headers: string[], rows: string[][]): AftersaleSheet {
  let last = headers.length - 1;
  while (
    last >= 0 &&
    !headers[last] &&
    rows.every((row) => !(row[last] ?? '').trim())
  ) {
    last -= 1;
  }
  const width = Math.max(last + 1, 0);
  return {
    headers: headers.slice(0, width),
    rows: rows.map((row) => row.slice(0, width)),
  };
}
