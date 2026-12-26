import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import type { BillQueryParams } from '@/types/kingdee';
import { useOffice } from '@/features/office/book';
import {
  liveBook,
  mappingKey,
  checkMapping,
  type Mapping,
} from '@/features/operations/live';
import { tradeDefaults } from '@/features/operations/trade';
import { purchaseChain } from '@/features/operations/chain';
import { stockDetails } from '@/features/operations/inventory';
import { type Operation } from '@/features/operations/catalog';
import * as trace from '@/features/office/trace';
import { demoBook, sampleOrder } from '@/features/operations/demo';

const day = '2026-12-26',
  orig = useKingdeeStore.getState();
type Raw = Record<string, string | number>;
const stockRow: Raw = {
  FID: '326',
  FStockOrgId: '100',
  'FMaterialId.FNumber': 'A1',
  'FMaterialId.FName': '样品',
  'FMaterialId.FSpecification': 'S',
  'FBaseUnitId.FNumber': '卷',
  'FStockId.FNumber': 'W1',
  'FOwnerId.FNumber': 'O1',
  FBaseQty: 15,
  'FStockStatusId.FName': '正常',
  FBaseLockQty: 3,
  FBaseAVBQty: 10,
  FSafeQty: 9,
};
const orderRow: Raw = {
  FID: '25',
  FPOOrderEntry_FEntryID: '27',
  FBillNo: 'PO70',
  FDate: day,
  FDeliveryDate: day,
  FPurchaseOrgId: 100,
  'FSupplierId.FNumber': '01',
  'FSupplierId.FName': '测试供应商',
  'FMaterialId.FNumber': '0001',
  'FMaterialId.FName': '包装',
  'FMaterialId.FSpecification': '中号',
  'FUnitId.FNumber': '张',
  FQty: 15,
  FRemainReceiveQty: 8,
  FAllAmount: 30,
  'FSettleCurrId.FNumber': 'CNY',
  'FPurchaserId.FName': '采购员',
};
const locations: Mapping = {
  form: 'EXT_Slot',
  org: 'FOrg',
  fid: 'FSrc',
  frozen: 'FFrozen',
  testing: 'FTest',
  other: 'FOther',
  aisle: 'FAisle',
  bay: 'FBay',
  level: 'FLayer',
};
const rows: Record<string, Raw[]> = {};
const ask = (op: Operation, c = new AbortController()) =>
  liveBook(op, day, sampleOrder, tradeDefaults, c.signal);
function config(
  t: 'locations' | 'payables' | 'payments' | 'offers' | 'moves' | 'policy',
  m: Mapping,
) {
  useOffice.setState((s) => ({
    book: { ...s.book, mapping: { ...s.book.mapping, [mappingKey(t)]: m } },
  }));
}
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
  for (const k of Object.keys(rows)) delete rows[k];
  rows.STK_Inventory = [{ ...stockRow }];
  rows.PUR_PurchaseOrder = [{ ...orderRow }];
  rows.EXT_Slot = [
    {
      FOrg: 100,
      FSrc: 326,
      FFrozen: 2,
      FTest: 0,
      FOther: 0,
      FAisle: 1,
      FBay: 2,
      FLayer: 3,
    },
  ];
  vi.spyOn(kingdeeApi, 'queryMetadata').mockImplementation(async (form) => {
    if (!rows[form]?.length) throw new Error('无字段权限');
    const keys = [
      ...new Set(Object.keys(rows[form][0]).map((k) => k.split('.')[0])),
    ];
    return {
      Result: {
        NeedReturnData: {
          Name: form,
          Entrys: [
            {
              Key: 'FPOOrderEntry',
              Fields: keys.map((Key) => ({ Key, Name: Key })),
            },
          ],
        },
      },
    };
  });
  vi.spyOn(kingdeeApi, 'queryBill').mockImplementation(
    async <T>(args: BillQueryParams) => {
      const result = rows[args.formId]?.map((r) =>
        args.fieldKeys.split(',').map((k) => r[k]),
      ) as T[];
      return { rows: result, rowCount: result.length, truncated: false };
    },
  );
  useKingdeeStore.setState({
    sessionId: 'test-session',
    orgId: 100,
    generation: useKingdeeStore.getState().generation + 1,
    username: '示例',
    acctName: '联调用例',
    serverUrl: 'https://example.invalid',
  });
  await vi.waitFor(() => expect(useOffice.getState().ready).toBe(true));
});
afterEach(() => {
  vi.restoreAllMocks();
  useKingdeeStore.setState({
    ...orig,
    generation: useKingdeeStore.getState().generation + 1,
  });
  vi.unstubAllGlobals();
  localStorage.clear();
});
describe('仅使用模拟数据的金蝶桥接', () => {
  it('读取即时库存底行和独立限制，所有查询限定组织', async () => {
    config('locations', locations);
    const book = await ask('availability');
    expect(book.source).toBe('金蝶');
    expect(book.tables.stock?.[0]).toMatchObject({
      fid: '326',
      threshold: 9,
      qty: 15,
      available: 10,
    });
    expect(stockDetails(book)[0]).toMatchObject({
      delta: 2,
      residual: 0,
      loc: { level: 3 },
    });
    const calls = vi.mocked(kingdeeApi.queryBill).mock.calls;
    expect(calls.map((c) => c[0].formId)).toEqual([
      'STK_Inventory',
      'EXT_Slot',
    ]);
    expect(calls.map((c) => c[0].filterString)).toEqual([
      'FStockOrgId = 100',
      'FOrg = 100',
    ]);
  });
  it('工作表标识、字段白名单和必填项必须完整，不能重复解释同列', () => {
    expect(() =>
      checkMapping('locations', { ...locations, form: 'INVALID TABLE' }),
    ).toThrow(/表单/);
    expect(() =>
      checkMapping('locations', { ...locations, org: 'x and y' }),
    ).toThrow(/组织/);
    expect(() =>
      checkMapping('locations', { ...locations, fid: 'FOrg' }),
    ).toThrow(/重复/);
    expect(() => checkMapping('locations', { ...locations, org: '' })).toThrow(
      /组织/,
    );
  });
  it('缺少扩展元数据不查询数据，组织错误不合并到结果', async () => {
    config('locations', { ...locations, other: 'FNoAccess' });
    const d = await ask('warehouse');
    expect(d.tables.locations).toBeUndefined();
    expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(1);
    expect(d.notes.join()).toContain('元数据');
    config('locations', locations);
    rows.EXT_Slot[0].FOrg = 200;
    const invalid = await ask('warehouse');
    expect(invalid.tables.locations).toBeUndefined();
    expect(invalid.notes.join()).toContain('超出当前组织');
    rows.STK_Inventory[0].FStockOrgId = '200';
    await expect(ask('warehouse')).rejects.toThrow(/组织/);
  });
  it('使用行价税合计和成交数量，交期采用待收料量，缺质量表降级提示', async () => {
    const b = await ask('supplierRisk');
    expect(b.tables.orders?.[0]).toMatchObject({ price: 2, qty: 15 });
    expect(b.tables.delays?.[0]).toMatchObject({ qty: 8, due: day });
    expect(b.tables.inspections).toBeUndefined();
    expect(b.notes.join()).toContain('来料检验 未接入');
    const input = vi.mocked(kingdeeApi.queryBill).mock.calls[0][0];
    expect(input.fieldKeys.split(',')).toContain('FAllAmount');
    expect(input.filterString).toContain("FDocumentStatus = 'C'");
    expect(input.filterString).toContain("FCancelStatus = 'A'");
    expect(input.filterString).toContain('FPurchaseOrgId = 100');
  });
  it('价格基准按交集日期只读查询，报价类型代码只在本机转换', async () => {
    const m = {
      form: 'EXT_Offer',
      org: 'FOrg',
      vendor: 'FSupplier',
      item: 'FMaterial',
      unit: 'FUnit',
      currency: 'FCurr',
      transaction: 'FNo',
      kind: 'FKind',
      price: 'FPrice',
      date: 'FStart',
      due: 'FEnd',
      approved: 'FApprove',
      cancel: 'FCancel',
      'code-报价': 'PRICE, 01',
    };
    expect(() =>
      checkMapping('offers', { ...m, 'code-合同': '02，01' }),
    ).toThrow(/多个业务类型/);
    config('offers', m);
    const base = {
      FOrg: 100,
      FSupplier: '01',
      FMaterial: '0001',
      FUnit: '张',
      FCurr: 'CNY',
      FNo: 'Q1',
      FKind: '01',
      FPrice: 1.55,
      FStart: '2026-09-01',
      FEnd: '2026-12-30',
      FApprove: 'C',
      FCancel: 'A',
    };
    rows.EXT_Offer = [
      base,
      { ...base, FNo: 'Q2', FEnd: '2026-11-26' },
      { ...base, FNo: 'Q3', FStart: '2026-12-27' },
    ];
    const b = await ask('deviations');
    expect(
      b.tables.offers?.map((x) => [x.kind, x.transaction, x.price]),
    ).toEqual([['报价', 'Q1', 1.55]]);
    expect(
      vi.mocked(kingdeeApi.queryBill).mock.calls.at(-1)?.[0].filterString,
    ).toBe(
      "FOrg = 100 AND FApprove = 'C' AND FCancel = 'A' AND FStart < '2026-12-27' AND FEnd >= '2026-11-27'",
    );
    rows.EXT_Offer = [{ ...base, FKind: '03' }];
    const invalid = await ask('deviations');
    expect(invalid.tables.offers).toBeUndefined();
    expect(invalid.notes.join()).toContain('基准类型');
  });
  it('没有与库存匹配的起始日时不查全量流水，匹配后只取快照范围', async () => {
    const dims = {
      org: 'FOrg',
      owner: 'FOwner',
      item: 'FItem',
      warehouse: 'FStock',
      spec: 'FSpec',
      unit: 'FUnit',
    };
    const base = {
      FOrg: 100,
      FOwner: 'O1',
      FItem: 'A1',
      FStock: 'W1',
      FSpec: 'S',
      FUnit: '卷',
    };
    config('moves', {
      ...dims,
      form: 'EXT_Flow',
      date: 'FDate',
      bill: 'FBill',
      entry: 'FEntry',
      kind: 'FKind',
      qty: 'FQty',
      approved: 'FApproved',
      cancel: 'FCancel',
      'code-消耗': 'OUT',
    });
    config('policy', { ...dims, form: 'EXT_Start', date: 'FFrom' });
    rows.EXT_Start = [{ ...base, FItem: '另一种物料', FFrom: '2026-02-01' }];
    rows.EXT_Flow = [
      {
        ...base,
        FDate: '2026-12-21',
        FBill: 'CK-1',
        FEntry: '111',
        FKind: 'OUT',
        FQty: 20,
        FApproved: 'C',
        FCancel: 'A',
      },
    ];
    const skip = await ask('aging');
    expect(skip.notes.join()).toContain('没有匹配的流水开始日');
    expect(
      vi
        .mocked(kingdeeApi.queryBill)
        .mock.calls.some((c) => c[0].formId === 'EXT_Flow'),
    ).toBe(false);
    rows.EXT_Start.push({ ...base, FFrom: '2026-12-20' });
    const b = await ask('aging');
    expect(b.tables.moves?.[0]).toMatchObject({
      kind: '消耗',
      bill: 'CK-1',
      qty: 20,
    });
    expect(
      vi.mocked(kingdeeApi.queryBill).mock.calls.at(-1)?.[0].filterString,
    ).toContain("FDate >= '2026-12-20' AND FDate < '2026-12-27'");
  });
  it('取消查询或切换账号不会把旧记录送回界面', async () => {
    const stopped = new AbortController();
    stopped.abort();
    await expect(ask('replenishment', stopped)).rejects.toThrow();
    expect(kingdeeApi.queryBill).not.toHaveBeenCalled();
    vi.mocked(kingdeeApi.queryBill).mockImplementationOnce(async () => {
      useKingdeeStore.setState((s) => ({ generation: s.generation + 1 }));
      return { rows: [], rowCount: 0, truncated: false };
    });
    await expect(ask('availability')).rejects.toThrow();
  });
  it('应付读取范围锁定本订单和入库单，付款只查关联应付，作废行不计入', async () => {
    const { tables } = demoBook('procurement', day);
    const ordered = tables.steps!.filter((r) => r.stage === '采购订单');
    vi.spyOn(trace, 'traceOrder').mockResolvedValue([
      { stage: '采购订单', form: 'PUR_PurchaseOrder', rows: ordered },
      {
        stage: '采购入库',
        form: 'STK_InStock',
        rows: tables
          .steps!.filter((r) => r.stage === '采购入库')
          .map((r) => ({ ...r, source: r.entry })),
      },
    ]);
    const m = {
      org: 'FOrg',
      bill: 'FBillNo',
      fid: 'FID',
      entry: 'FEntryID',
      date: 'FDate',
      status: 'FStatus',
      cancel: 'FCancelStatus',
      currency: 'FCurr',
      amount: 'FSum',
      parent: 'FSourceForm',
      parentFid: 'FSourceBillId',
      parentEntry: 'FSourceRow',
    };
    config('payables', { ...m, form: 'AP_Test', balance: 'FRest' });
    config('payments', { ...m, form: 'PAY_Test' });
    const base = {
      FOrg: '100',
      FEntryID: '111',
      FStatus: 'C',
      FCancelStatus: 'A',
      FDate: day,
      FCurr: 'CNY',
      FSum: '1290.00',
      FSourceRow: '111',
    };
    rows.AP_Test = [
      {
        ...base,
        FID: '72',
        FBillNo: 'AP-8',
        FRest: 0,
        FSourceForm: 'STK_InStock',
        FSourceBillId: '6400',
      },
    ];
    rows.PAY_Test = [
      {
        ...base,
        FID: '99',
        FBillNo: 'P-2',
        FSourceForm: 'AP_Test',
        FSourceBillId: '72',
      },
      {
        ...base,
        FCancelStatus: 'B',
        FID: '100',
        FBillNo: 'P-3',
        FSourceForm: 'AP_Test',
        FSourceBillId: '72',
      },
    ];
    const b = await ask('procurement'),
      result = purchaseChain(b, sampleOrder);
    expect(b.notes).toEqual([]);
    expect(result.reconciliation[0]).toMatchObject({
      paid: 1290,
      difference: 0,
    });
    expect(result.list[6].active).toHaveLength(1);
    rows.AP_Test.push(
      { ...rows.AP_Test[0], FID: '73', FSourceForm: 'SAL_OutStock' },
      { ...rows.AP_Test[0], FID: '74', FSourceRow: '999' },
    );
    rows.PAY_Test.push({
      ...rows.PAY_Test[0],
      FID: '110',
      FSourceForm: 'OTHER',
    });
    const strict = await ask('procurement');
    expect(strict.tables.payables?.map((r) => r.fid)).toEqual(['72']);
    expect(strict.tables.payments?.map((r) => r.fid)).toEqual(['99', '100']);
    expect(strict.notes.join()).toMatch(/应付分录 有 2 条.*付款分录 有 1 条/);
    const filters = vi
      .mocked(kingdeeApi.queryBill)
      .mock.calls.map((c) => c[0].filterString);
    expect(filters.slice(0, 2)).toEqual([
      'FOrg = 100 AND FSourceBillId IN (6200,6400)',
      'FOrg = 100 AND FSourceBillId IN (72)',
    ]);
  });
});
