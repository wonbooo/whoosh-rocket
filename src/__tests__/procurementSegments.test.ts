import { it, vi, expect, beforeEach, afterEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { emptyWorkspace, draft, row } from '@/features/procurement/model';
import {
  segmentWorkspace,
  segmentChanges,
  centerKey,
  readSegments,
} from '@/features/procurement/segments';
import { createRecord, commitRecords, recordKeys } from '@/lib/persistedRecord';
import {
  currentWorkspace,
  saveDraft,
  loadWorkspace,
} from '@/features/procurement/workspace';
import { privateNamespace } from '@/store/useKingdeeStore';
import { editRow, storeDraft } from '@/features/procurement/drafts';
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const data = (n = 300) =>
  draft(
    'purchase',
    Array.from({ length: n }, (_, i) =>
      row({ material: 'm' + i, qty: '2' }, '手工', i + 1),
    ),
  );
it('从旧工作区迁移并恢复全部版本，复用未变片段，单行修改只产生一个新片段', async () => {
  const w = emptyWorkspace(),
    d = data();
  storeDraft(w, d, '用户', true);
  const a = await segmentWorkspace(w),
    ns = 'order-center@a';
  expect(a.data.size).toBe(4);
  expect(await commitRecords(segmentChanges(ns, null, new Map(), a))).toBe(
    true,
  );
  const next = {
    ...d,
    rev: 2,
    rows: [editRow(d.rows[0], { qty: '3' }), ...d.rows.slice(1)],
  };
  storeDraft(w, next, '用户', true);
  const b = await segmentWorkspace(w, a.data);
  const diff = segmentChanges(ns, a.raw, a.data, b);
  expect(diff).toHaveLength(2);
  expect(await commitRecords(diff)).toBe(true);
  const loaded = (await readSegments(b.raw, createRecord(ns))).value;
  expect(loaded).toEqual(w);
  expect(loaded.drafts[0].versions[0].rows[0].qty).toBe('2');
  expect(loaded.drafts[0].draft.rows[0].qty).toBe('3');
  expect(loaded.drafts[0].draft.rows[280]).toBe(
    loaded.drafts[0].versions[0].rows[280],
  );
});
it('旧数据首次大保存转分块，损坏后不允许继续写入或当作空工作区', async () => {
  const ns = privateNamespace('order-center'),
    store = createRecord(ns);
  await store.set(centerKey, JSON.stringify(emptyWorkspace()));
  await loadWorkspace(true);
  const d = data();
  await saveDraft(d, true);
  expect(store.get(centerKey)?.startsWith('order-index-2:')).toBe(true);
  await loadWorkspace(true);
  expect((await currentWorkspace()).drafts[0].draft).toEqual(d);
  const key = recordKeys(ns).find((k) => k.startsWith('piece-'))!;
  const before = store.get(centerKey);
  await store.set(key, '{}');
  await expect(currentWorkspace()).rejects.toThrow('已变化');
  await expect(loadWorkspace(true)).rejects.toThrow('暂停');
  await expect(saveDraft(d)).rejects.toThrow('暂停');
  expect(store.get(centerKey)).toBe(before);
  localStorage.clear();
  await loadWorkspace(true);
});
it('多键比较遇到并发变更或新批次不会落下部分写入', async () => {
  const ns = 'order-batches@a',
    store = createRecord(ns);
  await store.set('p', 'new');
  const changes = [
    { namespace: ns, key: 'a', expected: null, value: 'draft' },
    { namespace: ns, key: 'p', expected: 'old', value: 'stale' },
  ];
  expect(await commitRecords(changes)).toBe(false);
  expect(
    await commitRecords(changes.slice(0, 1), [{ namespace: ns, keys: [] }]),
  ).toBe(false);
  expect(store.get('a')).toBeNull();
  expect(store.get('p')).toBe('new');
});
it('模拟浏览器容量耗尽时回滚之前所有改动', async () => {
  const ns = 'order-center@a',
    store = createRecord(ns);
  await store.set('one', 'raw');
  const orig = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    k,
    v,
  ) {
    if (k.endsWith(':two')) throw Error('quota');
    orig.call(this, k, v);
  });
  await expect(
    commitRecords([
      { namespace: ns, key: 'one', expected: 'raw', value: null },
      { namespace: ns, key: 'two', expected: null, value: 'v' },
    ]),
  ).rejects.toThrow('quota');
  expect(store.get('one')).toBe('raw');
});
