import { vi } from 'vitest';
import {
  aggregateKeywords,
  enrichMonthsWithKeywords,
  hashDescription,
  keywordPrompt,
  keywordsForEvent,
  normalizeKeyword,
  parseKeywordResponse,
} from '@/features/supplier/aftersaleKeywords';
import {
  loadAftersaleMonths,
  saveAftersaleMonths,
  type AftersaleMonth,
  type ComplaintEvent,
} from '@/features/supplier/aftersaleQuality';
import { layoutWords } from '@/features/supplier/wordLayout';
import type { PersistedRecord } from '@/lib/persistedRecord';

function event(partial: Partial<ComplaintEvent> = {}): ComplaintEvent {
  return {
    supplier: '甲公司',
    quantity: null,
    companyPay: null,
    factoryPay: null,
    category: '设备包装',
    pending: false,
    ...partial,
  };
}

function memoryRecord(): PersistedRecord {
  const bucket = new Map<string, string>();
  return {
    get: (key) => bucket.get(key) ?? null,
    set: (key, value) => {
      bucket.set(key, value);
    },
    remove: (key) => {
      bucket.delete(key);
    },
  };
}

function monthsFixture(): AftersaleMonth[] {
  return [
    {
      month: '2026-09',
      events: [
        event({ description: '客户反馈包装漏气了' }),
        event({ description: '盒子开胶，粘不住' }),
        event({ description: '客户反馈包装漏气了' }),
      ],
    },
    {
      month: '2026-10',
      events: [event({ description: '拆开发现发霉了' })],
    },
  ];
}

function fakeComplete() {
  return vi.fn(async ({ user }: { system: string; user: string }) => {
    const items = user.split('\n').map((line) => {
      const dot = line.indexOf('.');
      const index = Number(line.slice(0, dot));
      const text = line.slice(dot + 1);
      const keywords = text.includes('漏气')
        ? ['漏气']
        : text.includes('开胶')
          ? ['开胶']
          : ['霉变'];
      return { i: index, keywords };
    });
    return `\`\`\`json\n${JSON.stringify({ items })}\n\`\`\``;
  });
}

describe('aftersale keywords', () => {
  it('normalizes synonyms and drops generic words', () => {
    expect(normalizeKeyword(' 发霉 ')).toBe('霉变');
    expect(normalizeKeyword('脱胶')).toBe('开胶');
    expect(normalizeKeyword('日期不清')).toBe('日期模糊');
    expect(normalizeKeyword('产品')).toBe('');
    expect(normalizeKeyword('漏气。')).toBe('漏气');
  });

  it('parses fenced JSON and keeps unique keywords', () => {
    const parsed = parseKeywordResponse(
      '```json\n{"items":[{"i":1,"keywords":["漏气","漏气袋","产品"]},{"i":2,"keywords":[]}]}\n```',
    );
    expect(parsed.get(1)).toEqual(['漏气']);
    expect(parsed.get(2)).toEqual([]);
    expect(parseKeywordResponse('not json').size).toBe(0);
  });

  it('numbers the prompt and keeps descriptions short', () => {
    const prompt = keywordPrompt(['第一段', '第二段']);
    expect(prompt).toBe('1. 第一段\n2. 第二段');
  });

  it('builds a stable hash for the same description', () => {
    expect(hashDescription('包装漏气')).toBe(hashDescription('包装漏气'));
    expect(hashDescription('包装漏气')).not.toBe(hashDescription('包装开胶'));
  });

  it('counts keywords per event and falls back to issue then category', () => {
    const counts = Object.fromEntries(
      aggregateKeywords([
        event({ keywords: ['漏气', '开胶'] }),
        event({ keywords: ['漏气'] }),
        event({ issue: '结块' }),
        event({ category: '设备包装' }),
        event({ keywords: ['漏气', '漏气'] }),
      ]).map((word) => [word.name, word.value]),
    );
    expect(counts).toEqual({
      漏气: 3,
      开胶: 1,
      结块: 1,
      设备包装: 1,
    });
  });

  it('falls back to issue when AI returns an empty list', () => {
    expect(keywordsForEvent(event({ keywords: [], issue: '漏气' }))).toEqual([
      '漏气',
    ]);
  });

  it('extracts keywords, persists them and reuses the cache', async () => {
    const record = memoryRecord();
    const months = await saveAftersaleMonths(record, monthsFixture());
    const complete = fakeComplete();
    const progress: Array<[number, number]> = [];

    const result = await enrichMonthsWithKeywords(record, months, {
      complete,
      onProgress: (done, total) => progress.push([done, total]),
    });

    expect(result.status).toBe('ready');
    expect(result.total).toBe(3);
    expect(result.done).toBe(3);
    expect(progress).toEqual([[3, 3]]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(result.months[0]?.events.map((item) => item.keywords)).toEqual([
      ['漏气'],
      ['开胶'],
      ['漏气'],
    ]);
    expect(result.months[1]?.events[0]?.keywords).toEqual(['霉变']);

    const stored = loadAftersaleMonths(record)
      .flatMap((month) => month.events)
      .map((item) => item.keywords);
    expect(stored).toEqual([['漏气'], ['开胶'], ['漏气'], ['霉变']]);

    const cached = await enrichMonthsWithKeywords(record, result.months, {
      complete,
    });
    expect(cached.status).toBe('ready');
    expect(cached.total).toBe(0);
    expect(complete).toHaveBeenCalledTimes(1);

    const forced = await enrichMonthsWithKeywords(record, result.months, {
      complete,
      force: true,
    });
    expect(forced.status).toBe('ready');
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('reports partial extraction without wiping stored months', async () => {
    const record = memoryRecord();
    const months = monthsFixture();
    const failing = vi.fn(async () => {
      throw new Error('FreeLM 没有响应。');
    });

    const result = await enrichMonthsWithKeywords(record, months, {
      complete: failing,
    });

    expect(result.status).toBe('partial');
    expect(result.message).toContain('FreeLM');
    expect(result.done).toBe(0);
    expect(result.months[0]?.events[0]?.keywords).toBeUndefined();
    expect(loadAftersaleMonths(record)).toEqual([]);
  });

  it('lays words out inside the box and scales by count', () => {
    const placed = layoutWords(
      [
        { name: '漏气', value: 100 },
        { name: '开胶', value: 50 },
        { name: '霉变', value: 10 },
      ],
      600,
      300,
    );
    expect(placed.length).toBeGreaterThan(0);
    for (const word of placed) {
      expect(word.x).toBeGreaterThan(0);
      expect(word.x).toBeLessThan(600);
      expect(word.y).toBeGreaterThan(0);
      expect(word.y).toBeLessThan(300);
    }
    const big = placed.find((word) => word.text === '漏气');
    const small = placed.find((word) => word.text === '霉变');
    expect(big).toBeDefined();
    expect(small).toBeDefined();
    expect((big?.fontSize ?? 0) >= (small?.fontSize ?? 0)).toBe(true);
  });
});
