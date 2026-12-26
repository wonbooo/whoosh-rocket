import { redactDescription } from './privacy';
import { replaceIfCurrent, type PersistedRecord } from '@/lib/persistedRecord';

const STORAGE_KEY = 'months';

export const REQUIRED_COLUMNS = [
  ['supplier', '厂家'],
  ['quantity', '数量（个）'],
  ['solution', '处理方案'],
  ['companyPay', '我司赔付金额'],
  ['factoryPay', '厂家赔付金额'],
  ['registeredAt', '登记日期'],
] as const;

export const CATEGORY_LABELS = ['问题大类', '产品问题大类'] as const;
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

export function normalizeSupplier(raw: string): string {
  return raw.replace(/[\r\n]+/g, '').trim();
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

export function normalizeHeader(label: string): string {
  return label.replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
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

export function toCents(value: number): number {
  return Math.round(value * 100);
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
