import { createRecord } from '@/lib/persistedRecord';
import { enrichMonthsWithKeywords } from '@/features/supplier/aftersaleKeywords';
import {
  loadAftersaleMonths,
  removeMonth,
  saveAftersaleMonth,
  saveAftersaleMonths,
  type AftersaleMonth,
} from '@/features/supplier/aftersaleQuality';

const make = (description: string, month = '2026-09'): AftersaleMonth => ({
  month,
  events: [
    {
      supplier: '甲',
      quantity: 1,
      companyPay: null,
      factoryPay: null,
      description,
      category: '包装',
      pending: false,
    },
  ],
});
const answer = '{"items":[{"i":1,"keywords":["漏气"]}]}';
function deferred() {
  let resolve!: (text: string) => void;
  const promise = new Promise<string>((yes) => {
    resolve = yes;
  });
  return { complete: () => promise, resolve };
}
it('ignores delayed writes with and without cancellation, rolls back as a new revision and purges old data', async () => {
  for (const cancel of [false, true]) {
    const record = createRecord('months-' + crypto.randomUUID());
    const v1 = await saveAftersaleMonth(record, make('旧数据'));
    let stopped = false;
    const pending = deferred();
    const job = enrichMonthsWithKeywords(record, v1, {
      complete: pending.complete,
      shouldCancel: () => stopped,
    });
    const v2 = await saveAftersaleMonth(record, make('新数据'));
    stopped = cancel;
    pending.resolve(answer);
    const result = await job;
    expect(result.status).toBe('partial');
    expect(result.message).toContain(cancel ? '已取消' : '已跳过 1 条');
    const loaded = loadAftersaleMonths(record);
    expect(loaded[0]).toMatchObject({
      version: 2,
      events: [{ description: '新数据' }],
      previous: { version: 1, events: [{ description: '旧数据' }] },
    });
    expect(loaded[0].events[0].keywords).toBeUndefined();
    await expect(
      saveAftersaleMonths(record, [make('过时确认')], v1),
    ).rejects.toThrow(/版本/);
    const v3 = await saveAftersaleMonths(record, [loaded[0].previous!], v2);
    expect(v3[0]).toMatchObject({
      version: 3,
      events: [{ description: '旧数据' }],
      previous: { version: 2 },
    });
    expect(v3[0].previous!.previous).toBeUndefined();
    await removeMonth(record, v3[0]);
    expect(loadAftersaleMonths(record)).toEqual([]);
  }
});
it('does not recreate a deleted month when the model responds, and merges disjoint results', async () => {
  const record = createRecord('months-' + crypto.randomUUID());
  const [one, two] = await saveAftersaleMonths(record, [
    make('旧数据'),
    make('新数据', '2026-10'),
  ]);
  const pending = deferred();
  const job = enrichMonthsWithKeywords(record, [one], {
    complete: pending.complete,
  });
  await enrichMonthsWithKeywords(record, [two], {
    complete: async () => answer,
  });
  pending.resolve(answer);
  await job;
  expect(loadAftersaleMonths(record).map((m) => m.events[0].keywords)).toEqual([
    ['漏气'],
    ['漏气'],
  ]);
  const next = deferred();
  const force = enrichMonthsWithKeywords(record, [one], {
    force: true,
    complete: next.complete,
  });
  await removeMonth(record, one);
  next.resolve(answer);
  expect((await force).message).toContain('已跳过 1 条');
  expect(loadAftersaleMonths(record).map((m) => m.month)).toEqual(['2026-10']);
});
it('retries malformed answers, keeps valid empty keyword lists and removes nonessential data', async () => {
  const record = createRecord('months-' + crypto.randomUUID());
  const rows = await saveAftersaleMonth(record, {
    ...make('破损，联系电话 13312345678，漏气'),
    sheet: {
      headers: ['厂家', '买家账号', '备注'],
      rows: [['甲', 'unneeded', 'private']],
    },
  });
  expect(record.get('months')).not.toMatch(/13312345678|unneeded|private/);
  const invalid = await enrichMonthsWithKeywords(record, rows, {
    complete: async () => '{ invalid',
  });
  expect(invalid).toMatchObject({ done: 0, total: 1, status: 'partial' });
  const valid = await enrichMonthsWithKeywords(record, rows, {
    complete: async () => '{ "items":[{"i":1,"keywords":[]}]}',
  });
  expect(valid).toMatchObject({ done: 1, total: 1, status: 'ready' });
  expect((await enrichMonthsWithKeywords(record, valid.months)).total).toBe(0);
});
