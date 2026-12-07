import { isTauriRuntime } from '@/apis/kingdee/transport';
import {
  saveAftersaleMonths,
  type AftersaleMonth,
  type ComplaintEvent,
  type NamedValue,
} from '@/features/supplier/aftersaleQuality';
import {
  completeWithFreelm,
  freelmErrorMessage,
} from '@/features/supplier/freelm';
import type { PersistedRecord } from '@/lib/persistedRecord';

const CACHE_KEY = 'keyword-cache';
const BATCH_SIZE = 50;
const MAX_DESCRIPTION = 180;
const MAX_KEYWORDS = 3;
const MAX_KEYWORD_LENGTH = 12;
const MAX_CACHE_ENTRIES = 8000;

const GENERIC_WORDS = new Set([
  '产品',
  '包装',
  '客户',
  '问题',
  '售后',
  '商品',
  '厂家',
  '食品',
  '情况',
  '其他',
]);

const SYNONYMS: Record<string, string> = {
  发霉: '霉变',
  长霉: '霉变',
  霉斑: '霉变',
  霉点: '霉变',
  脱胶: '开胶',
  漏袋: '漏气',
  漏气袋: '漏气',
  日期不清: '日期模糊',
  日期不清晰: '日期模糊',
  日期看不清: '日期模糊',
  漏发: '少发',
  少件: '少发',
  少发货: '少发',
  破损: '包装破损',
  纸箱破损: '包装破损',
  外箱破损: '包装破损',
  结块了: '结块',
};

export interface KeywordStatus {
  status: 'idle' | 'running' | 'ready' | 'partial' | 'unavailable';
  done: number;
  total: number;
  message?: string;
}

export interface KeywordExtractionResult {
  months: AftersaleMonth[];
  status: 'ready' | 'partial' | 'unavailable';
  done: number;
  total: number;
  message?: string;
}

export interface KeywordExtractionOptions {
  complete?: (input: { system: string; user: string }) => Promise<string>;
  force?: boolean;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}

export function normalizeKeyword(raw: string): string {
  const base = raw
    .replace(/[\s，。、；;,.!?！？：:'"“”‘’()（）【】[\]{}]/g, '')
    .trim();
  if (!base) {
    return '';
  }
  const mapped = SYNONYMS[base] ?? base;
  if (GENERIC_WORDS.has(mapped)) {
    return '';
  }
  return mapped.slice(0, MAX_KEYWORD_LENGTH);
}

export function keywordsForEvent(event: ComplaintEvent): string[] {
  const stored = Array.isArray(event.keywords)
    ? event.keywords.filter(
        (keyword): keyword is string => typeof keyword === 'string',
      )
    : [];
  const issue = typeof event.issue === 'string' ? event.issue : '';
  const category = typeof event.category === 'string' ? event.category : '';
  const source =
    stored.length > 0 ? stored : issue ? [issue] : category ? [category] : [];
  return [...new Set(source.map(normalizeKeyword).filter(Boolean))];
}

function descriptionOf(event: ComplaintEvent): string {
  return typeof event.description === 'string' ? event.description.trim() : '';
}

export function aggregateKeywords(
  events: ComplaintEvent[],
  limit = 80,
): NamedValue[] {
  const counts = new Map<string, number>();
  for (const event of events) {
    for (const keyword of keywordsForEvent(event)) {
      counts.set(keyword, (counts.get(keyword) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort(
      (left, right) =>
        right.value - left.value || left.name.localeCompare(right.name, 'zh'),
    )
    .slice(0, limit);
}

export function hashDescription(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function parseKeywordResponse(text: string): Map<number, string[]> {
  const result = new Map<number, string[]>();
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return result;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return result;
  }
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) {
    return result;
  }
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as { i?: unknown; keywords?: unknown };
    const index = Number(record.i);
    if (!Number.isInteger(index) || index < 1) {
      continue;
    }
    const keywords = Array.isArray(record.keywords)
      ? record.keywords
          .filter((keyword): keyword is string => typeof keyword === 'string')
          .map(normalizeKeyword)
          .filter(Boolean)
      : [];
    result.set(index, [...new Set(keywords)].slice(0, MAX_KEYWORDS));
  }
  return result;
}

export function keywordPrompt(texts: string[]): string {
  return texts
    .map(
      (text, index) =>
        `${index + 1}. ${text.replace(/\s+/g, ' ').trim().slice(0, MAX_DESCRIPTION)}`,
    )
    .join('\n');
}

export const KEYWORD_SYSTEM = [
  '你是食品售后数据整理助手。用户给出一批售后问题描述，请为每条提取 1-3 个简短的中文问题关键词（2-8 个字），例如“漏气”“开胶”“霉变”“日期模糊”“少发”“包装破损”。',
  '要求：合并同义词并使用最常见的说法（发霉→霉变，脱胶→开胶）；不要输出“产品”“包装”“客户”“问题”这类泛词；同一条内不要重复。',
  '只输出一个 JSON 对象，不要使用 Markdown。格式：{"items":[{"i":1,"keywords":["漏气"]}]}',
  'i 必须与输入编号一致；无法提取时 keywords 输出空数组。',
].join('');

type KeywordCache = Record<string, string[]>;

function loadCache(record: PersistedRecord): KeywordCache {
  const raw = record.get(CACHE_KEY);
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const cache: KeywordCache = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        Array.isArray(value) &&
        value.every((item) => typeof item === 'string')
      ) {
        cache[key] = value;
      }
    }
    return cache;
  } catch {
    return {};
  }
}

async function saveCache(
  record: PersistedRecord,
  cache: KeywordCache,
): Promise<void> {
  const entries = Object.entries(cache);
  const trimmed =
    entries.length > MAX_CACHE_ENTRIES
      ? Object.fromEntries(entries.slice(-MAX_CACHE_ENTRIES))
      : cache;
  await record.set(CACHE_KEY, JSON.stringify(trimmed));
}

function assignKeywords(
  months: AftersaleMonth[],
  cache: KeywordCache,
): AftersaleMonth[] {
  return months.map((month) => ({
    ...month,
    events: month.events.map((event) => {
      const text = descriptionOf(event);
      if (!text) {
        return event;
      }
      const keywords = cache[hashDescription(text)];
      if (!keywords) {
        return event;
      }
      return { ...event, keywords };
    }),
  }));
}

export async function enrichMonthsWithKeywords(
  record: PersistedRecord,
  months: AftersaleMonth[],
  options: KeywordExtractionOptions = {},
): Promise<KeywordExtractionResult> {
  const descriptions = new Map<string, string>();
  for (const month of months) {
    for (const event of month.events) {
      const text = descriptionOf(event);
      if (!text) {
        continue;
      }
      if (
        !options.force &&
        Array.isArray(event.keywords) &&
        event.keywords.length > 0
      ) {
        continue;
      }
      descriptions.set(hashDescription(text), text);
    }
  }
  const cache = loadCache(record);
  const pending = [...descriptions.entries()].filter(
    ([hash]) => options.force || !(hash in cache),
  );
  const total = pending.length;
  if (total === 0) {
    return {
      months: assignKeywords(months, cache),
      status: 'ready',
      done: 0,
      total: 0,
    };
  }

  const complete =
    options.complete ?? (isTauriRuntime() ? completeWithFreelm : null);
  if (!complete) {
    return {
      months,
      status: 'unavailable',
      done: 0,
      total,
      message: '当前不是桌面端',
    };
  }

  let done = 0;
  let status: 'ready' | 'partial' = 'ready';
  let message: string | undefined;
  for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
    if (options.shouldCancel?.()) {
      status = 'partial';
      message = '解析已取消';
      break;
    }
    const batch = pending.slice(offset, offset + BATCH_SIZE);
    try {
      const answer = await complete({
        system: KEYWORD_SYSTEM,
        user: keywordPrompt(batch.map(([, text]) => text)),
      });
      const parsed = parseKeywordResponse(answer);
      batch.forEach(([hash], index) => {
        cache[hash] = parsed.get(index + 1) ?? [];
      });
      done += batch.length;
      options.onProgress?.(done, total);
    } catch (error) {
      status = 'partial';
      message = freelmErrorMessage(error);
      break;
    }
  }

  await saveCache(record, cache);
  const next = assignKeywords(months, cache);
  if (done > 0) {
    await saveAftersaleMonths(record, next);
  }
  return { months: next, status, done, total, message };
}
