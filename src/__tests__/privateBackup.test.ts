import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { sealBackup, openBackup } from '@/features/office/vault';
import {
  restorePrivateBackup,
  createPrivateBackup,
  preparePrivateRestore,
} from '@/features/office/fullBackup';
import { receiptChanges, lockRestored } from '@/features/office/receiptRestore';
import { useKingdeeStore, identityKey } from '@/store/useKingdeeStore';
import { loadWorkspace as analysis } from '@/features/analysis/store';
import { reloadOffice, updateOffice, useOffice } from '@/features/office/book';
import {
  saveDraft,
  currentWorkspace,
  loadWorkspace,
  mutate,
} from '@/features/procurement/workspace';
import { supplyLoad, supplySave } from '@/features/supply/store';
import {
  checksum,
  encode,
  attachmentNs,
  attachmentContent,
} from '@/features/supply/attachments';
import { meta } from '@/features/supply/records';
import { rehearsal } from '@/features/supply/demo';
import {
  canRun,
  persistBatch,
  batchNamespace,
  listBatches,
  type OrderBatch,
} from '@/features/orders/batches';
import { recoveryRows, recoverySheets } from '@/features/orders/recovery';
import { createRecord } from '@/lib/persistedRecord';
import { normalizeArrivalDate } from '@/lib/businessDate';
import { makeDraft } from './procurementFixtures';
const pass = '这是测试用途的独立口令';
const gen = () => useKingdeeStore.getState().generation;
function login(user = '模拟用户') {
  useKingdeeStore.setState((s) => ({
    sessionId: 'mock-session-value',
    acctName: '模拟账套',
    orgId: 12,
    serverUrl: 'https://offline.invalid',
    username: user,
    generation: s.generation + 1,
  }));
}
async function setup() {
  analysis();
  reloadOffice();
  await Promise.all([loadWorkspace(true), supplyLoad(true)]);
  await vi.waitFor(() => expect(useOffice.getState().ready).toBe(true));
}
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw Error('本机备份不应联网');
    }),
  );
  localStorage.clear();
  login();
  await setup();
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const batch = (): OrderBatch => ({
  id: 'B1',
  scope: identityKey(useKingdeeStore.getState()),
  kind: 'aftersale',
  operator: '测试',
  createdAt: new Date().toISOString(),
  documentDate: '2026-12-01',
  filename: '测试.xlsx',
  digest: 'digest',
  sheet: '明细',
  corrections: [],
  sourceRows: 1,
  excluded: [],
  items: [
    {
      id: 'B1-1',
      lines: [
        {
          sourceRow: 2,
          id: 'B1/明细/2',
          materialNumber: 'TEST',
          qty: 1,
          supplier: 'S',
          unit: 'EA',
          purchaser: 'A',
          warehouse: 'WH',
          arrivalDate: normalizeArrivalDate('2026-12-25'),
        },
      ],
      action: 'create',
      stage: 'new',
      status: 'ready',
      attempts: [],
      message: '',
      bills: [],
    },
  ],
});
it('独立随机加密，错误口令与内容篡改都不能解密', async () => {
  const value = '订单不应以明文出现';
  const a = await sealBackup(value, pass),
    b = await sealBackup(value, pass);
  expect(a).not.toEqual(b);
  expect(new TextDecoder().decode(a)).not.toContain(value);
  expect(await openBackup(a, pass)).toBe(value);
  await expect(openBackup(a, pass + '!')).rejects.toThrow('口令');
  b[b.length - 1] ^= 17;
  await expect(openBackup(b, pass)).rejects.toThrow('损坏');
});
it('全量加密恢复联通看板、办公、草稿、规则资料和附件，旧待发批次不可直接再发送', async () => {
  const d = makeDraft();
  await saveDraft(d, true);
  await updateOffice((t) => {
    t.favorites = ['test-favorite'];
  }, gen());
  const raw = new TextEncoder().encode('真实数据不会参与此测试'),
    v = {
      ...meta('测试'),
      digest: await checksum(raw),
      name: '证据.txt',
      ref: 'PO_TEST',
      kind: '承诺',
      type: 'text/plain',
      size: raw.length,
    };
  await createRecord(attachmentNs(v.id)).set('data', encode(raw));
  await supplySave(
    await supplyLoad(),
    (t) => {
      t.files = [v];
      t.data.stock = rehearsal('2026-01-01').data.stock;
    },
    '测试附件',
  );
  await persistBatch(null, batch());
  const bytes = await createPrivateBackup(pass);
  const plain = await openBackup(bytes, pass);
  expect(plain).not.toContain('mock-session-value');
  await mutate((w) => {
    w.drafts = [];
    w.active = '';
  });
  await updateOffice((t) => {
    t.favorites = [];
  }, gen());
  await createRecord(batchNamespace()).remove('B1');
  await createRecord(attachmentNs(v.id)).remove('data');
  await supplySave(
    await supplyLoad(),
    (t) => {
      t.files = [];
      t.data.stock = [];
    },
    '测试重置',
  );
  const p = await preparePrivateRestore(bytes, pass);
  expect(p.receipt).toMatchObject({ added: 1, kept: 0, review: 1 });
  expect((await currentWorkspace()).drafts).toEqual([]);
  await restorePrivateBackup(p, false);
  expect((await currentWorkspace()).drafts[0].draft).toEqual(d);
  expect((await supplyLoad()).data.stock).toHaveLength(3);
  expect([...(await attachmentContent(v))]).toEqual([...raw]);
  await vi.waitFor(() =>
    expect(useOffice.getState().book.favorites).toEqual(['test-favorite']),
  );
  const r = listBatches()[0];
  expect(r.items[0].status).toBe('unknown');
  expect(canRun(r.kind, r.items[0], 'create')).toBe(false);
  expect(recoveryRows([r])[0]).toMatchObject({
    stage: '待核实',
    link: '/batches/B1?group=1',
  });
  expect(recoverySheets(recoveryRows([r]))[1].rows[1][3]).toBe('TEST');
});
it('预览后有修改或切换账号会停止，防止覆盖最新记录', async () => {
  const bytes = await createPrivateBackup(pass);
  const preview = await preparePrivateRestore(bytes, pass);
  await saveDraft(makeDraft());
  await expect(restorePrivateBackup(preview, false)).rejects.toThrow('变动');
  expect((await currentWorkspace()).drafts).toHaveLength(1);
  login('其他用户');
  await setup();
  await expect(preparePrivateRestore(bytes, pass)).rejects.toThrow('原服务器');
});
it('已有回执保持不变，历史冲突不能覆盖，发送中导入后仅能核实', () => {
  const original = batch(),
    local = new Map([[original.id, JSON.stringify(original)]]);
  const x = receiptChanges(original.scope, local, [original]);
  expect(x.added).toBe(0);
  expect(x.changes[0].expected).toBe(x.changes[0].value);
  const changed = { ...original, digest: 'another' };
  expect(receiptChanges(original.scope, local, [changed]).conflicts).toEqual([
    'B1',
  ]);
  original.items[0].status = 'sending';
  expect(lockRestored(original).items[0].status).toBe('unknown');
});
