import { webcrypto } from 'node:crypto';
import { vi, it, expect, beforeEach, afterEach } from 'vitest';
import {
  day,
  due,
  evidence,
  makeDraft,
  product,
  settings,
} from './procurementFixtures';
import { kingdeeApi } from '@/apis/kingdee/api';
import { useErpAccess } from '@/apis/kingdee/access';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { createRecord } from '@/lib/persistedRecord';
import {
  canRun,
  listBatches,
  pendingVerification,
  persistBatch,
  readBatchHistory,
  batchNamespace,
} from '@/features/orders/batches';
import { decodeBatch } from '@/features/orders/batchValidation';
import { executeBatch } from '@/features/orders/operations';
import { collectEvidence } from '@/features/procurement/live';
import {
  checkedSnapshot,
  prepareOrder,
  freezeOrder,
  beforeCreate,
  checkQuickPolicy,
} from '@/features/procurement/gate';
import {
  claimApproval,
  openShare,
  reviewBody,
} from '@/features/procurement/collaboration';
import {
  loadWorkspace,
  mutate,
  currentWorkspace,
  saveDraft,
} from '@/features/procurement/workspace';
import {
  draft,
  key,
  scenarios,
  schemaV1,
  type Draft,
  type Scenario,
} from '@/features/procurement/model';
import {
  businessModel,
  reconcileTicket,
} from '@/features/procurement/documents';
import { batchTrace, receiptSheets } from '@/features/procurement/trace';
import { riskNotes } from '@/features/procurement/riskNotes';
import { validTicket } from '@/features/procurement/ticket';
import { returnToDraft } from '@/features/procurement/replan';
import { committed } from '@/features/procurement/evidence';
import { statistics } from '@/features/procurement/statistics';

vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: {
    saveBill: vi.fn(),
    viewBill: vi.fn(),
    submitBill: vi.fn(),
    auditBill: vi.fn(),
    pushBill: vi.fn(),
  },
}));
vi.mock('@/features/procurement/live', () => ({ collectEvidence: vi.fn() }));
vi.mock('@/features/procurement/collaboration', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/features/procurement/collaboration')
  >()),
  claimApproval: vi.fn(),
  openShare: vi.fn(),
}));
const reply = {
  Result: {
    ResponseStatus: {
      IsSuccess: true,
      SuccessEntitys: [{ Number: 'PO0007', Id: 77 }],
    },
  },
};
const signal = () => new AbortController().signal;
const login = (u: string, org = 28) => {
  useKingdeeStore.setState({
    serverUrl: 'https://orders.invalid/',
    acctName: '模拟账套',
    username: u,
  });
  useKingdeeStore.getState().setSession('test-session', u, org);
};
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('隔离测试禁止外部请求');
    }),
  );
  vi.resetAllMocks();
  localStorage.clear();
  login('采购甲');
  useErpAccess.setState({ busy: false, locked: false, error: '' });
  await loadWorkspace(true);
  await mutate((w) => {
    w.settings = settings();
  });
  vi.mocked(collectEvidence).mockImplementation(async (d) =>
    evidence(d.scenario),
  );
  vi.mocked(kingdeeApi.saveBill).mockResolvedValue(reply);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
const prepared = async (d = makeDraft()) => {
  const snap = await prepareOrder(d, signal());
  expect(snap.check.blocked).toEqual([]);
  return snap;
};
async function batchOf(d = makeDraft()) {
  const snap = await prepared(d);
  return freezeOrder(snap, snap.basis.settings, true);
}
const send = (b: Awaited<ReturnType<typeof batchOf>>, first = true) =>
  executeBatch(
    b,
    'create',
    b.items.map((i) => i.id),
    first,
  );
function viewed(b: Awaited<ReturnType<typeof batchOf>>, status = 'A') {
  const body = businessModel(b, b.items[0], 28) as Record<string, unknown>;
  const k =
    b.kind === 'purchase'
      ? 'FPOOrderEntry'
      : b.kind === 'subcontract'
        ? 'FTreeEntity'
        : 'FEntity';
  const rows = body[k] as Record<string, unknown>[];
  body[k] = rows
    .map((r, i) => ({ ...r, FID: 77, FEntryID: 111 + i }))
    .reverse();
  return {
    Result: {
      ResponseStatus: { IsSuccess: true },
      Result: { ...body, Id: 77, BillNo: 'PO0007', DocumentStatus: status },
    },
  };
}

it('草稿作用域含账号、组织，登录切换后拒绝滞后的写入', async () => {
  const d = makeDraft(),
    generation = useKingdeeStore.getState().generation;
  await saveDraft(d, true);
  login('采购甲', 29);
  expect((await currentWorkspace()).drafts).toHaveLength(0);
  await expect(saveDraft(d, false, generation)).rejects.toThrow();
  login('采购乙');
  expect((await currentWorkspace()).drafts).toHaveLength(0);
  login('采购甲');
  expect((await currentWorkspace()).drafts[0].versions[0]).toEqual(d);
});
it('其他窗口先修改时，保留原文并暂停保存、创建和覆盖', async () => {
  const table = createRecord(privateNamespace('order-center'));
  const data = await currentWorkspace();
  table.set('workspace-v1', JSON.stringify({ ...data, active: 'other' }));
  await expect(saveDraft(makeDraft())).rejects.toThrow('其他窗口');
  expect(JSON.parse(table.get('workspace-v1')!).active).toBe('other');
  await expect(currentWorkspace()).rejects.toThrow();
});
it('服务仅改变字段顺序和核验时刻时，已核版本可恢复', async () => {
  const d = makeDraft(),
    w = await currentWorkspace();
  const e = evidence();
  e.masters.material!.push({ code: 'M02', name: '备用', active: true });
  const first = await checkedSnapshot(d, w, e, []);
  e.at = '2026-01-01T00:00:00Z';
  e.masters.material!.reverse();
  const reversed = Object.fromEntries(Object.entries(d).reverse()) as Draft;
  const next = await checkedSnapshot(reversed, schemaV1.parse(w), e, []);
  expect(first.fingerprint).toBe(next.fingerprint);
  expect(first.evidence).toBe(next.evidence);
});
it.each([
  'purchase',
  'request',
  'aftersale',
  'packaging',
  'subcontract',
] as const)(
  '模拟 %s 按实际表头和分录回读，乱序也绑定到正确的内码',
  async (scene) => {
    const owner =
      scene === 'packaging'
        ? {
            owner: 'ORG1',
            ownerType: '组织',
            keeper: 'S01',
            keeperType: '供应商',
          }
        : {};
    const d = draft(scene, [
      product(owner),
      product({ ...owner, qty: '5', due: day }),
    ]);
    d.comment = '测试';
    const b = await batchOf(d);
    expect(decodeBatch(JSON.stringify(b))).toEqual(b);
    const model = businessModel(b, b.items[0], 28);
    if (scene === 'purchase')
      expect(model).toMatchObject({
        FBillTypeID: { FNumber: 'BUY' },
        FPurchaseOrgId: { Id: 28 },
        FPOOrderFinance: {
          FSettleCurrId: { FNumber: 'PRE001' },
          FIsIncludedTax: true,
        },
        FPOOrderEntry: [
          {
            FQty: 10,
            FTaxPrice: 5,
            FEntryTaxRate: 13,
            FUnitId: { FNumber: 'PCS' },
          },
          { FQty: 5 },
        ],
      });
    if (scene === 'request' || scene === 'aftersale')
      expect(model).toMatchObject({
        FEntity: [
          {
            FReqQty: 10,
            FTAXPRICE: 5,
            FTAXRATE: 13,
            FEvaluatePrice: 4.42477876,
          },
          { FReqQty: 5 },
        ],
      });
    if (scene === 'subcontract')
      expect(model).toMatchObject({
        FTreeEntity: [
          { FSupplierId: { FNumber: 'S01' }, FRequestOrgId: { Id: 28 } },
          { FQty: 5 },
        ],
      });
    if (scene === 'packaging')
      expect(model).toMatchObject({
        F_PRZG_HZ: { FNumber: 'ORG1' },
        FEntity: [
          { F_PRZG_DW: { FNumber: 'PCS' } },
          { F_PRZG_BGZ1: { FNumber: 'S01' } },
        ],
      });
    const data = viewed(b);
    vi.mocked(kingdeeApi.viewBill).mockResolvedValue(data);
    const saved = await send(b);
    expect(kingdeeApi.saveBill).toHaveBeenCalledWith({
      formId: scenarios[scene][2],
      model,
    });
    expect(kingdeeApi.submitBill).not.toHaveBeenCalled();
    expect(saved.items[0]).toMatchObject({
      entries: ['111', '112'],
      verified: true,
      stage: 'created',
      status: 'done',
    });
    expect(saved.items[0].attempts[0].finishedAt).toBeTruthy();
    expect(canRun(b.kind, saved.items[0], 'create')).toBe(false);
    expect(canRun(b.kind, saved.items[0], 'submit')).toBe(true);
    expect(listBatches()[0]).toEqual(saved);
    expect(committed([saved])).toHaveLength(2);
    await expect(send(saved, false)).rejects.toThrow();
    expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
  },
);
it.each(['extra', 'transfer', 'change', 'returns'] as Scenario[])(
  '%s 未提供自动写入路径',
  async (scene) => {
    const d = makeDraft(scene);
    const snap = await checkedSnapshot(
      d,
      await currentWorkspace(),
      evidence(scene),
      [],
    );
    expect(() => freezeOrder(snap, settings(), true)).toThrow('申请文件');
    expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  },
);
it('相容明细合并仍能还原两条原需求和分配量', async () => {
  const d = draft('purchase', [product(), product({ qty: '2' })]);
  d.comment = '确认不是重复采购';
  d.grouping.merge = true;
  const b = await batchOf(d);
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed(b));
  const saved = await send(b);
  expect(saved.items[0].lines).toHaveLength(1);
  expect(saved.items[0].lines[0].qty).toBe(12);
  expect(committed([saved]).map((r) => r.qty)).toEqual([10, 2]);
  expect(statistics([saved], '日').lines[0]).toMatchObject({
    amount: 60,
    qty: 12,
  });
});
it('只读拦截在网络和本地登记之前', async () => {
  const b = await batchOf();
  useErpAccess.setState({ locked: true });
  await expect(send(b)).rejects.toThrow('只读');
  expect(collectEvidence).toHaveBeenCalledTimes(1);
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  expect(listBatches()).toHaveLength(0);
});
it('预检通过后库存、审批规则、价格或币别发生变化均停止写入', async () => {
  const b = await batchOf();
  const live = evidence();
  live.stock[0].qty += 1;
  live.stock[0].available += 1;
  vi.mocked(collectEvidence).mockResolvedValueOnce(live);
  await expect(send(b)).rejects.toThrow('未发送');
  const tampered = structuredClone(b);
  tampered.center!.currencies[0].erp = 'Other';
  await expect(send(tampered)).rejects.toThrow('币别');
  const compromised = structuredClone(b);
  compromised.center!.draft.rows[0].price = '49';
  await expect(send(compromised)).rejects.toThrow('未发送');
  const altered = structuredClone(b);
  altered.items[0].lines[0].qty = 100;
  expect(validTicket(altered)).toBe(false);
  expect(() => decodeBatch(JSON.stringify(altered))).toThrow('不完整');
  await mutate((w) => {
    w.settings.requireReview = true;
  });
  await expect(send(b)).rejects.toThrow('未发送');
  await expect(checkQuickPolicy()).rejects.toThrow('主管复核');
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  expect(listBatches()).toHaveLength(0);
});
it('确认风险时同时需要书面依据和主动勾选', async () => {
  const d = makeDraft('purchase', { qty: '10', minimum: '12' });
  const snap = await prepared(d);
  expect(() => freezeOrder(snap, settings(), true)).toThrow('依据');
  const withNote = await prepared({ ...d, comment: '已确认' });
  expect(() => freezeOrder(withNote, settings(), false)).toThrow('依据');
  expect(() => freezeOrder(withNote, settings(), true)).not.toThrow();
});
it('主管审批与原始内容一一对应，先登记本地批次再关联，关联失败可按同一编号恢复', async () => {
  await mutate((w) => {
    w.settings.requireReview = true;
  });
  const snap = await prepared();
  const s = snap.basis.settings;
  expect(() => freezeOrder(snap, s, true)).toThrow('主管');
  const approval = {
    id: key(),
    author: key(),
    space: key(),
    fingerprint: snap.fingerprint,
  };
  expect(() =>
    freezeOrder(snap, s, true, { ...approval, fingerprint: '0'.repeat(64) }),
  ).toThrow('主管');
  const b = freezeOrder(snap, s, true, approval);
  const body = reviewBody(snap.draft, 'review', snap.check);
  const info = {
    ...approval,
    title: snap.draft.title,
    category: 'review' as const,
    owner: key(),
    version: 2,
    status: 'approved' as const,
    at: new Date().toISOString(),
    note: '同意',
    claim: null,
  };
  vi.mocked(openShare)
    .mockResolvedValueOnce({ body: { ...body, comment: '已更改' }, info })
    .mockResolvedValue({ body, info });
  await expect(send(b)).rejects.toThrow('复核内容');
  expect(listBatches()).toHaveLength(0);
  vi.mocked(claimApproval)
    .mockImplementationOnce(async () => {
      expect(listBatches()[0].id).toBe(b.id);
      throw new Error('团队暂时不可达');
    })
    .mockResolvedValue(undefined);
  await expect(send(b)).rejects.toThrow('暂时不可达');
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed(b));
  const saved = await send(listBatches()[0], false);
  expect(saved.items[0].verified).toBe(true);
  expect(claimApproval).toHaveBeenLastCalledWith(
    approval,
    b.id,
    snap.fingerprint,
  );
});
it('回单缺分录、重复内码、串组织、税价或数量变化均不能继续提交', async () => {
  const b = await batchOf();
  const item = b.items[0];
  const doc: Record<string, unknown> = viewed(b).Result.Result;
  const lines = doc.FPOOrderEntry as Record<string, unknown>[];
  for (const change of [
    { FQty: 11 },
    { FTaxPrice: 11 },
    { FEntryTaxRate: 0 },
    { FUnitId: null },
    { FEntryID: '' },
    { FReceiveOrgId: { Id: 2 } },
  ]) {
    expect(() =>
      reconcileTicket(
        { ...doc, FPOOrderEntry: [{ ...lines[0], ...change }] },
        b,
        item,
        28,
      ),
    ).toThrow();
  }
  expect(() =>
    reconcileTicket({ ...doc, FPurchaseOrgId: { Id: 29 } }, b, item, 28),
  ).toThrow('表头');
  expect(() =>
    reconcileTicket({ ...doc, FPOOrderEntry: [] }, b, item, 28),
  ).toThrow('明细');
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue({
    Result: {
      ResponseStatus: { IsSuccess: true },
      Result: { ...doc, FPOOrderEntry: [{ ...lines[0], FTaxPrice: 11 }] },
    },
  });
  const saved = await send(b);
  expect(saved.items[0]).toMatchObject({
    stage: 'created',
    status: 'done',
    verified: false,
  });
  expect(pendingVerification(saved.items[0])).toBe(true);
  expect(canRun(saved.kind, saved.items[0], 'submit')).toBe(false);
  expect(statistics([saved], '日').lines).toHaveLength(0);
  await expect(send(saved, false)).rejects.toThrow();
  expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
});
it('超时或未知回执锁定，明确失败可单独重试，统计保留失败次数', async () => {
  const b = await batchOf();
  vi.mocked(kingdeeApi.saveBill).mockResolvedValueOnce({
    Result: {
      ResponseStatus: {
        IsSuccess: false,
        Errors: [{ Message: '模拟明确失败' }],
      },
    },
  });
  const failed = await send(b);
  expect(failed.items[0].status).toBe('failed');
  expect(committed([failed])).toHaveLength(0);
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed(b));
  const ok = await send(failed, false);
  expect(statistics([ok], '日')).toMatchObject({
    failed: 1,
    retried: 1,
    verified: 1,
  });
  const next = await batchOf({
    ...makeDraft('purchase', { due: day }),
    comment: '另一需求',
  });
  vi.mocked(kingdeeApi.saveBill).mockRejectedValueOnce(new Error('模拟超时'));
  const unknown = await send(next);
  expect(unknown.items[0].status).toBe('unknown');
  expect(committed([unknown])[0].pending).toBe(true);
  await expect(send(unknown, false)).rejects.toThrow();
  expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(3);
});
it('缺失原单来源标记或跨组织不能绕过再次核验', async () => {
  const b = await batchOf(makeDraft('purchase', { due }));
  const copy = structuredClone(b);
  copy.center!.sources = [[2]];
  await expect(beforeCreate(copy, signal())).rejects.toThrow('快照');
  login('采购乙', 29);
  await expect(send(b)).rejects.toThrow();
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
});
it('明确失败的分组转回草稿，保留来源并停止旧批次重试，意外中断可恢复', async () => {
  const b = await batchOf();
  vi.mocked(kingdeeApi.saveBill).mockResolvedValueOnce({
    Result: {
      ResponseStatus: { IsSuccess: false, Errors: [{ Message: '模拟拒绝' }] },
    },
  });
  const failed = await send(b);
  const next = await returnToDraft(failed, '单价需更正');
  const transferred = listBatches()[0];
  expect(next.rows).toEqual(b.center!.draft.rows);
  expect(next.id).not.toBe(b.center!.draft.id);
  expect(transferred.items[0]).toMatchObject({
    status: 'replanned',
    replan: { id: next.id, reason: '单价需更正' },
  });
  expect(committed([transferred])).toEqual([]);
  expect(canRun(b.kind, transferred.items[0], 'create')).toBe(false);
  await expect(send(transferred, false)).rejects.toThrow();
  await expect(returnToDraft(transferred, '恢复', next.id)).rejects.toThrow(
    '已保存',
  );
  await mutate((w) => {
    w.drafts = [];
    w.active = '';
  });
  const recovered = await returnToDraft(transferred, '恢复', next.id);
  expect(recovered.id).toBe(next.id);
  expect(recovered.rows).toEqual(next.rows);
});
it('回执未知时暂停后续分组，不能转回未完成组或继续创建', async () => {
  const d = makeDraft();
  d.rows.push(product({ priority: '紧急', due: day }));
  const b = await batchOf(d);
  vi.mocked(kingdeeApi.saveBill).mockRejectedValueOnce(new Error('模拟断开'));
  const unknown = await send(b);
  expect(unknown.items.map((i) => i.status)).toEqual(['unknown', 'ready']);
  await expect(returnToDraft(unknown, '重做')).rejects.toThrow('未知');
  await expect(
    executeBatch(unknown, 'create', [unknown.items[1].id]),
  ).rejects.toThrow('待核');
  expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
});

it('回读校验返回的价税合计，保持不含运费的金额口径', async () => {
  const b = await batchOf({
    ...makeDraft('purchase', { qty: '1', price: '10.075', freight: '6' }),
    comment: '已确认可用库存，另购样品',
  });
  const doc = viewed(b).Result.Result as Record<string, unknown>;
  const entry = (doc.FPOOrderEntry as Record<string, unknown>[])[0];
  entry.AllAmount = '10.08';
  expect(reconcileTicket(doc, b, b.items[0], 28).entries).toEqual(['111']);
  for (const changed of [10.07, 10.09, 16.08, '', null, '未核']) {
    entry.AllAmount = changed;
    expect(() => reconcileTicket(doc, b, b.items[0], 28)).toThrow('价税合计');
  }
  entry.AllAmount = 10.07;
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue({
    Result: { ResponseStatus: { IsSuccess: true }, Result: doc },
  });
  const saved = await send(b);
  expect(saved.items[0].verified).toBeFalsy();
  expect(canRun(saved.kind, saved.items[0], 'submit')).toBe(false);
  expect(canRun(saved.kind, saved.items[0], 'create')).toBe(false);
  expect(statistics([saved], '日').verified).toBe(0);
});
it('批次快照可按源行追溯合并明细、单号、价格、运费和经办记录', async () => {
  const a = product({ freight: '8', freightId: 'Q1' }),
    v = product({ qty: '2', freight: '8', freightId: 'Q1' });
  const d = draft('purchase', [a, v]);
  d.comment = '已复核两笔需求';
  d.grouping.merge = true;
  const b = await batchOf(d);
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(viewed(b));
  const saved = await send(b);
  const traces = batchTrace(saved),
    sheets = receiptSheets(saved);
  expect(traces).toHaveLength(1);
  expect(traces[0]).toMatchObject({
    p: { amount: 60 },
    freight: 8,
    entry: '111',
    bill: 'PO0007',
    verified: '已核实',
    erpCurrency: 'PRE001',
  });
  expect(sheets[1].rows[1].slice(20, 25)).toEqual([5, 4.42477876, 13, 60, 8]);
  expect(
    sheets[2].rows.slice(1).map((v) => [v[2], v[4], v[11], v[15]]),
  ).toEqual([
    [1, '111', 10, 8],
    [2, '111', 2, 0],
  ]);
  expect(sheets[3].rows.length).toBeGreaterThan(1);
  expect(sheets[5].rows[1][4]).toBe('创建');
});
it('大批次压缩后能重新读取和续办，禁止其他窗口用旧版本覆盖', async () => {
  const d = draft(
    'purchase',
    Array.from({ length: 300 }, () => product()),
  );
  d.comment = '模拟 300 个独立来源';
  const b = await batchOf(d);
  const record = createRecord(batchNamespace());
  await persistBatch(null, b);
  expect(record.get(b.id)).toMatch(/^order-z1:/);
  const first = listBatches()[0];
  expect(first).toEqual(b);
  const changed = structuredClone(first);
  changed.items[0].message = '核实中';
  await persistBatch(first, changed);
  expect(readBatchHistory().batches[0]).toEqual(changed);
  await expect(persistBatch(first, b)).rejects.toThrow('更新');
  expect(listBatches()[0].items[0].message).toBe('核实中');
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
});
it('同类风险按行号区间合并，保留第 1000 行后的确认项', () => {
  const d = draft(
    'purchase',
    Array.from({ length: 1203 }, () => product()),
  );
  const issues = d.rows.map((v) => ({
    row: v.id,
    level: '确认' as const,
    message: '缺少证照',
    code: 'certificate',
    field: 'supplier' as const,
  }));
  expect(riskNotes(d, issues)).toEqual([
    '第 1–1203 行 · 供应商编码 · 缺少证照',
  ]);
  expect(
    riskNotes(
      d,
      issues.filter((_, i) => i !== 17),
    ),
  ).toEqual(['第 1–17、19–1203 行 · 供应商编码 · 缺少证照']);
});
