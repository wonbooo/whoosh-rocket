import * as XLSX from 'xlsx';
import { readFirstSheet } from '@/lib/excel';
import { excelSerialToYmd, toYmd } from '@/lib/businessDate';
import { redactDescription } from './privacy';
import { replaceIfCurrent, type PersistedRecord } from '@/lib/persistedRecord';

const STORAGE_KEY = 'months';

const REQUIRED_COLUMNS = [
  ['supplier', '厂家'],
  ['quantity', '数量（个）'],
  ['solution', '处理方案'],
  ['companyPay', '我司赔付金额'],
  ['factoryPay', '厂家赔付金额'],
  ['registeredAt', '登记日期'],
] as const;

const CATEGORY_LABELS = ['问题大类', '产品问题大类'] as const;
const LEGACY_MONTH_TOKENS = new Set(['旧系统', '无', '未知']);

type ColumnKey =
  (typeof REQUIRED_COLUMNS)[number][0] | 'category' | 'issue' | 'description';

const MISSING_TOKENS = new Set(['-', '—', '–', '－', '/', '／']);

export interface ComplaintEvent {
  supplier: string;
  quantity: number | null;
  companyPay: number | null;
  factoryPay: number | null;
  category: string;
  pending: boolean;
  issue?: string;
  description?: string;
  keywords?: string[];
}

export interface AftersaleMonth {
  month: string;
  version?: number;
  revision?: string;
  updatedAt?: string;
  operator?: string;
  previous?: AftersaleMonth;
  events: ComplaintEvent[];
  sheet?: AftersaleSheet;
}

export interface AftersaleUpload {
  months: AftersaleMonth[];
  skipped: {
    noDate: number;
    noSupplier: number;
  };
}

export interface AftersaleSheet {
  headers: string[];
  rows: string[][];
}

export interface SupplierSummary {
  supplier: string;
  eventCount: number;
  quantity: number;
  categories: string;
  closure: string;
  companyPay: number | null;
  factoryPay: number | null;
  companyPayText: string;
  factoryPayText: string;
  payRateText: string;
}

export interface NamedValue {
  name: string;
  value: number;
}

interface RawCell {
  value: unknown;
  text: string;
}

export function normalizeSupplier(raw: string): string {
  return raw.replace(/[\r\n]+/g, '').trim();
}

export function parseAftersaleQualityWorkbook(
  data: ArrayBuffer | Uint8Array,
): AftersaleUpload {
  const { sheet, date1904 } = readFirstSheet(data);
  return parseSheet(sheet, date1904);
}

export function supplierSummaries(events: ComplaintEvent[]): SupplierSummary[] {
  const groups = new Map<string, ComplaintEvent[]>();
  for (const event of events) {
    const list = groups.get(event.supplier);
    if (list) {
      list.push(event);
    } else {
      groups.set(event.supplier, [event]);
    }
  }
  const rows = [...groups.entries()].map(([supplier, list]) =>
    summarizeSupplier(supplier, list),
  );
  rows.sort((left, right) => {
    const pay = payRank(right.factoryPay) - payRank(left.factoryPay);
    if (pay !== 0) {
      return pay;
    }
    if (right.eventCount !== left.eventCount) {
      return right.eventCount - left.eventCount;
    }
    return left.supplier.localeCompare(right.supplier, 'zh');
  });
  return rows;
}

export function factoryPaySlices(rows: SupplierSummary[]): NamedValue[] {
  return rows
    .filter((row) => row.factoryPay != null && row.factoryPay > 0)
    .map((row) => ({ name: row.supplier, value: row.factoryPay ?? 0 }))
    .sort(
      (left, right) =>
        right.value - left.value || left.name.localeCompare(right.name, 'zh'),
    );
}

export function complaintBars(rows: SupplierSummary[]): NamedValue[] {
  return [...rows]
    .sort((left, right) => {
      if (right.eventCount !== left.eventCount) {
        return right.eventCount - left.eventCount;
      }
      const pay = payRank(right.factoryPay) - payRank(left.factoryPay);
      if (pay !== 0) {
        return pay;
      }
      return left.supplier.localeCompare(right.supplier, 'zh');
    })
    .map((row) => ({ name: row.supplier, value: row.eventCount }));
}

export function loadAftersaleMonths(record: PersistedRecord): AftersaleMonth[] {
  const raw = record.get(STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(isAftersaleMonth)
      .map((m) => sanitizeMonth(m))
      .sort((left, right) => left.month.localeCompare(right.month));
  } catch {
    return [];
  }
}

export async function saveAftersaleMonth(
  record: PersistedRecord,
  month: AftersaleMonth,
): Promise<AftersaleMonth[]> {
  return saveAftersaleMonths(record, [month]);
}

export function editableMonths(record: PersistedRecord) {
  const raw = record.get(STORAGE_KEY);
  if (!raw) return { raw, months: [] as AftersaleMonth[] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('已保存月表损坏，请先恢复备份');
  }
  if (
    !Array.isArray(parsed) ||
    !parsed.every(isAftersaleMonth) ||
    new Set(parsed.map((m) => m.month)).size !== parsed.length
  )
    throw new Error('已保存月表损坏，请先恢复备份');
  return { raw, months: parsed.map((m) => sanitizeMonth(m)) };
}

export async function saveAftersaleMonths(
  record: PersistedRecord,
  uploads: AftersaleMonth[],
  expected?: AftersaleMonth[],
  operator?: string,
): Promise<AftersaleMonth[]> {
  const { raw, months } = editableMonths(record);
  const replaced = new Set(uploads.map((i) => i.month));
  if (replaced.size !== uploads.length || !uploads.every(isAftersaleMonth))
    throw new Error('待保存月份重复或格式无效');
  const next = months.filter((item) => !replaced.has(item.month));
  for (const source of uploads) {
    const old = months.find((item) => item.month === source.month);
    if (expected) {
      const before = expected.find((item) => item.month === source.month);
      if (!!before !== !!old || before?.revision !== old?.revision)
        throw new Error('月份版本已变化，请重新预览');
    }
    const value = sanitizeMonth(source);
    const previous = old ? { ...old, previous: undefined } : undefined;
    const version = (old ? (old.version ?? 1) : 0) + 1;
    next.push({
      ...value,
      operator,
      version,
      revision: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      previous,
    });
  }
  next.sort((a, b) => a.month.localeCompare(b.month));
  if (!(await replaceIfCurrent(record, STORAGE_KEY, raw, JSON.stringify(next))))
    throw new Error('月表刚刚被更新，请重新核对');
  return next;
}

export async function removeMonth(
  record: PersistedRecord,
  target: AftersaleMonth,
) {
  const { raw, months } = editableMonths(record);
  const saved = months.find((m) => m.month === target.month);
  if (!saved || saved.revision !== target.revision)
    throw new Error('月表已变化');
  const next = months.filter((m) => m !== saved);
  if (!(await replaceIfCurrent(record, STORAGE_KEY, raw, JSON.stringify(next))))
    throw new Error('月表已更新，请刷新');
  return next;
}

// 同月重传或删除后，旧任务不能恢复原表。并行异月任务仅合并各自匹配的关键词。
export async function patchKeywords(
  record: PersistedRecord,
  patches: AftersaleMonth[],
  cancel?: () => boolean,
) {
  const byMonth = new Map(patches.map((m) => [m.month, m]));
  const proposals = patches.reduce(
    (sum, m) => sum + m.events.filter((e) => e.keywords).length,
    0,
  );
  for (let attempt = 0; attempt < 5; attempt++) {
    const { raw, months } = editableMonths(record);
    if (cancel?.()) return { months, skipped: proposals };
    let applied = 0;
    const next = months.map((current) => {
      const patch = byMonth.get(current.month);
      if (!patch || !current.revision || patch.revision !== current.revision)
        return current;
      const events = current.events.map((event, index) => {
        const proposed = patch.events[index];
        if (
          !proposed?.keywords ||
          proposed.description !== event.description ||
          proposed.supplier !== event.supplier
        )
          return event;
        applied++;
        return { ...event, keywords: proposed.keywords };
      });
      return { ...current, events };
    });
    if (!applied || cancel?.()) return { months, skipped: proposals };
    if (await replaceIfCurrent(record, STORAGE_KEY, raw, JSON.stringify(next)))
      return { months: next, skipped: proposals - applied };
  }
  throw new Error('月表持续更新，关键词未保存，请重试');
}

export function monthDifference(
  current: AftersaleMonth | undefined,
  next: AftersaleMonth,
) {
  // 表格没有稳定的客诉编号，先抵消完全相同的记录，再按同厂家剩余数量估算变更。
  const signature = (r: ComplaintEvent) =>
    JSON.stringify([
      r.supplier,
      r.quantity,
      r.companyPay,
      r.factoryPay,
      r.category,
      r.pending,
      r.issue,
      r.description,
    ]);
  const remaining = new Map<string, number>(),
    old = new Map<string, number>();
  for (const e of current?.events ?? []) {
    const key = signature(e);
    remaining.set(key, (remaining.get(key) || 0) + 1);
    old.set(e.supplier, (old.get(e.supplier) || 0) + 1);
  }
  const incoming = new Map<string, number>();
  const distinct = new Set<string>();
  for (const e of next.events) {
    const key = signature(e);
    distinct.add(key);
    const count = remaining.get(key) || 0;
    if (count > 0) {
      remaining.set(key, count - 1);
      old.set(e.supplier, old.get(e.supplier)! - 1);
    } else incoming.set(e.supplier, (incoming.get(e.supplier) || 0) + 1);
  }
  let changed = 0,
    added = 0,
    removed = 0;
  for (const [s, count] of incoming) {
    const same = Math.min(count, old.get(s) || 0);
    changed += same;
    added += count - same;
  }
  for (const count of old.values()) removed += count;
  return {
    added,
    removed: removed - changed,
    changed,
    repeated: next.events.length - distinct.size,
  };
}

// 同汇总表按分计算。未填写金额时保留空值，避免把信息缺失误报成赔付归零。
export function paymentComparison(
  current: AftersaleMonth | undefined,
  next: AftersaleMonth,
  key: 'companyPay' | 'factoryPay',
) {
  function paid(month?: AftersaleMonth) {
    let total: number | null = null;
    let missing = 0;
    for (const event of month?.events ?? []) {
      const value = event[key];
      if (value == null) missing++;
      else total = (total ?? 0) + toCents(value);
    }
    return {
      total,
      missing,
      text: formatMoney(total == null ? null : total / 100),
    };
  }
  const before = paid(current);
  const after = paid(next);
  const change =
    before.total === null || after.total === null
      ? null
      : after.total - before.total;
  const delta =
    change === null
      ? ''
      : change === 0
        ? '（持平）'
        : '（' + (change > 0 ? '+' : '') + formatMoney(change / 100) + '）';
  const incomplete = before.missing || after.missing;
  return (
    (current ? before.text + ' → ' : '') +
    after.text +
    (incomplete
      ? '（未填 ' +
        (current ? before.missing + ' → ' : '') +
        after.missing +
        ' 行）'
      : delta)
  );
}

function normalizeHeader(label: string): string {
  return label.replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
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

function summarizeSupplier(
  supplier: string,
  events: ComplaintEvent[],
): SupplierSummary {
  let quantity = 0;
  let companyCents: number | null = null;
  let factoryCents: number | null = null;
  let pending = 0;
  const categories = new Map<string, number>();
  for (const event of events) {
    if (event.quantity != null) {
      quantity += event.quantity;
    }
    if (event.companyPay != null) {
      companyCents = (companyCents ?? 0) + toCents(event.companyPay);
    }
    if (event.factoryPay != null) {
      factoryCents = (factoryCents ?? 0) + toCents(event.factoryPay);
    }
    if (event.pending) {
      pending += 1;
    }
    if (event.category) {
      categories.set(event.category, (categories.get(event.category) ?? 0) + 1);
    }
  }
  const companyPay = companyCents == null ? null : companyCents / 100;
  const factoryPay = factoryCents == null ? null : factoryCents / 100;
  const closed = events.length - pending;
  return {
    supplier,
    eventCount: events.length,
    quantity,
    categories: categoryText(categories),
    closure: `已结案 ${closed}个，待跟进 ${pending}个`,
    companyPay,
    factoryPay,
    companyPayText: formatMoney(companyPay),
    factoryPayText: formatMoney(factoryPay),
    payRateText: formatRate(companyPay, factoryPay),
  };
}

function categoryText(categories: Map<string, number>): string {
  const parts = [...categories.entries()].sort((left, right) => {
    if (right[1] !== left[1]) {
      return right[1] - left[1];
    }
    return left[0].localeCompare(right[0], 'zh');
  });
  if (parts.length === 0) {
    return '—';
  }
  return parts.map(([name, count]) => `${name} ${count}个`).join('、');
}

function formatMoney(value: number | null): string {
  if (value == null) {
    return '—';
  }
  return value.toFixed(2);
}

function formatRate(company: number | null, factory: number | null): string {
  if (company == null || company === 0 || factory == null) {
    return '—';
  }
  return `${((factory / company) * 100).toFixed(2)}%`;
}

function payRank(value: number | null): number {
  return value == null ? Number.NEGATIVE_INFINITY : value;
}

function toCents(value: number): number {
  return Math.round(value * 100);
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

export function aftersalePreview(month: AftersaleMonth): AftersaleSheet {
  if (month.sheet && month.sheet.headers.length > 0) {
    return month.sheet;
  }
  return {
    headers: [
      '厂家',
      '数量（个）',
      '产品问题大类',
      '我司赔付金额',
      '厂家赔付金额',
      '结案',
    ],
    rows: month.events.map((event) => [
      event.supplier,
      event.quantity == null ? '' : String(event.quantity),
      event.category,
      event.companyPay == null ? '' : String(event.companyPay),
      event.factoryPay == null ? '' : String(event.factoryPay),
      event.pending ? '待跟进' : '',
    ]),
  };
}

function sanitizeMonth(
  month: AftersaleMonth,
  withHistory = true,
): AftersaleMonth {
  const src = normalizeSheet(month.sheet);
  const allowed = new Set<string>([
    ...REQUIRED_COLUMNS.map(([, label]) => normalizeHeader(label)),
    ...CATEGORY_LABELS,
    '问题小类',
    '产品名称',
  ]);
  const keep = src?.headers.map(
    (header) =>
      allowed.has(normalizeHeader(header)) ||
      normalizeHeader(header).startsWith('问题描述'),
  );
  const sheet = src
    ? {
        headers: src.headers.filter((_, i) => keep?.[i]),
        rows: src.rows.map((row) =>
          row.filter((_, i) => keep?.[i]).map(redactDescription),
        ),
      }
    : undefined;
  return {
    month: month.month,
    version: month.version,
    revision: month.revision,
    updatedAt: month.updatedAt,
    operator: typeof month.operator === 'string' ? month.operator : undefined,
    events: month.events.map((e) => ({
      supplier: e.supplier,
      quantity: e.quantity,
      companyPay: e.companyPay,
      factoryPay: e.factoryPay,
      category: e.category,
      pending: e.pending,
      ...(typeof e.issue === 'string'
        ? { issue: redactDescription(e.issue) }
        : {}),
      ...(Array.isArray(e.keywords) &&
      e.keywords.every((k) => typeof k === 'string')
        ? { keywords: e.keywords.map(redactDescription) }
        : {}),
      ...(typeof e.description === 'string'
        ? { description: redactDescription(e.description) }
        : {}),
    })),
    sheet,
    previous:
      withHistory &&
      isAftersaleMonth(month.previous) &&
      month.previous.month === month.month
        ? sanitizeMonth(month.previous, false)
        : undefined,
  };
}

function normalizeSheet(value: unknown): AftersaleSheet | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Partial<AftersaleSheet>;
  if (!Array.isArray(record.headers) || !Array.isArray(record.rows)) {
    return undefined;
  }
  if (record.headers.some((header) => typeof header !== 'string')) {
    return undefined;
  }
  const rows: string[][] = [];
  for (const row of record.rows) {
    if (!Array.isArray(row) || row.some((cell) => typeof cell !== 'string')) {
      return undefined;
    }
    rows.push(row);
  }
  return { headers: record.headers, rows };
}

function isAftersaleMonth(value: unknown): value is AftersaleMonth {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<AftersaleMonth>;
  return (
    typeof record.month === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(record.month) &&
    (record.version === undefined ||
      (Number.isSafeInteger(record.version) && record.version > 0)) &&
    (record.revision === undefined ||
      (typeof record.revision === 'string' && !!record.revision)) &&
    (record.updatedAt === undefined || typeof record.updatedAt === 'string') &&
    Array.isArray(record.events) &&
    record.events.every(isComplaintEvent)
  );
}

function isComplaintEvent(value: unknown): value is ComplaintEvent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<ComplaintEvent>;
  return (
    typeof record.supplier === 'string' &&
    (record.quantity == null || typeof record.quantity === 'number') &&
    (record.companyPay == null || typeof record.companyPay === 'number') &&
    (record.factoryPay == null || typeof record.factoryPay === 'number') &&
    typeof record.category === 'string' &&
    typeof record.pending === 'boolean'
  );
}
