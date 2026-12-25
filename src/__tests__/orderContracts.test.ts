import { vi } from 'vitest';
import { kingdeeApi } from '@/apis/kingdee/api';
import { workbookBytes } from '@/lib/downloadWorkbook';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { freezeBatch, listBatches } from '@/features/orders/batches';
import { executeBatch, viewOriginal } from '@/features/orders/operations';
import { orderTemplate } from '@/features/orders/templates';
import { inspectOrder } from '@/features/orders/preflight';

vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: {
    saveBill: vi.fn(async () => ({
      ResponseStatus: {
        IsSuccess: true,
        SuccessEntitys: [{ Number: 'D1', Id: 7 }],
      },
    })),
    viewBill: vi.fn(async () => ({
      Result: {
        Result: { Id: 7, BillNo: 'D1', DocumentStatus: 'A' },
        ResponseStatus: { IsSuccess: true },
      },
    })),
  },
}));

const stock = { FNumber: 'W01' },
  org = { Id: 28 },
  supplier = { FNumber: 'S001' },
  buyer = { FNumber: 'P01' },
  owner = { FNumber: 'H001' };
const date = '2027-01-15';
const headerDay = '2026-12-31';
const examples = [
  { material: { FNumber: 'M001' }, qty: 10 },
  { material: { FNumber: 'M002' }, qty: 20 },
];
const expected = {
  packaging: {
    formId: 'PRZG_RKSQD',
    model: {
      F_PRZG_GYS: supplier,
      F_PRZG_CGY: buyer,
      F_PRZG_HZ: owner,
      FEntity: examples.map(({ material, qty }) => ({
        F_PRZG_WLBM: material,
        F_PRZG_SHCK: stock,
        F_PRZG_HZ1: owner,
        F_PRZG_YJRKRQ: date,
        F_PRZG_SQSL: qty,
        F_PRZG_BGZ1: { FNumber: 'K01' },
      })),
    },
  },
  subcontract: {
    formId: 'SUB_SUBREQORDER',
    model: {
      FBillTypeID: { FNumber: 'WWDD01_SYS' },
      FDate: headerDay,
      FSupplierId: supplier,
      FPurchaseId: buyer,
      FSubOrgId: org,
      FTreeEntity: examples.map(({ material, qty }) => ({
        FMaterialId: material,
        FQty: qty,
        FPlanFinishDate: date,
        FSupplierId: supplier,
        F_PRZG_procure: buyer,
        FStockId: stock,
        FStockInOrgId: org,
        FRequireOrgId: org,
      })),
    },
  },
  aftersale: {
    formId: 'PUR_Requisition',
    model: {
      FBillTypeID: { FNumber: 'CGSQD01_SYS' },
      FRequestType: 'Material',
      FApplicationDate: headerDay,
      FCurrencyId: { FNumber: 'PRE001' },
      FExchangeTypeId: { FNumber: 'HLTX01_SYS' },
      FApplicationOrgId: org,
      FEntity: examples.map(({ material, qty }) => ({
        FMaterialId: material,
        FReqQty: qty,
        FArrivalDate: date,
        FSuggestSupplierId: supplier,
        FStockId: stock,
        FPurchaserId: buyer,
        FPurchaseOrgId: org,
        FRequireOrgId: org,
        FReceiveOrgId: org,
        FEvaluatePrice: 0.01,
        FTAXPRICE: 0.01,
      })),
    },
  },
};
afterEach(() => {
  vi.useRealTimers();
});
it.each(['packaging', 'subcontract', 'aftersale'] as const)(
  '%s V2 template to exact Kingdee save payload across midnight',
  async (kind) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T15:59:59Z'));
    localStorage.clear();
    vi.clearAllMocks();
    useKingdeeStore.setState({
      acctName: 'A',
      username: '采购',
      serverUrl: 'https://test.example/',
    });
    useKingdeeStore.getState().setSession('session', '采购', org.Id);
    const template = orderTemplate(kind);
    expect(() => inspectOrder(kind, workbookBytes(template))).toThrow(
      'Excel 没有可下单的明细',
    );
    expect(template.examples?.flat()).toContain('模板版本 2');
    const sample = template.examples!.slice(
      template.rows.length,
      template.rows.length + 2,
    );
    const bytes = workbookBytes({
      ...template,
      rows: [...template.rows, ...sample],
    });
    const data = inspectOrder(kind, bytes, '模板.xlsx');
    expect(data.sheetCount).toBe(2);
    expect(data.issues).toEqual([]);
    expect(data.lines).toHaveLength(2);
    const batch = freezeBatch(data, new Set(data.lines.map((l) => l.id)));
    expect(batch.items).toHaveLength(1);
    expect(batch.documentDate).toBe(headerDay);
    vi.setSystemTime(new Date('2026-12-31T16:00:01Z'));
    const original = (partial: Record<string, unknown>) => {
      vi.mocked(kingdeeApi.viewBill).mockResolvedValueOnce({
        Result: {
          ResponseStatus: { IsSuccess: true },
          Result: {
            ...expected[kind].model,
            Id: 7,
            BillNo: 'D1',
            DocumentStatus: 'A',
            ...partial,
          },
        },
      });
      return viewOriginal(batch, batch.items[0], 'D1');
    };
    await expect(original({})).resolves.toMatchObject({ stage: 'created' });
    if (kind !== 'packaging') {
      const property = kind === 'subcontract' ? 'FTreeEntity' : 'FEntity';
      const lines =
        kind === 'subcontract'
          ? expected.subcontract.model.FTreeEntity
          : expected.aftersale.model.FEntity;
      await expect(
        original({
          [property]: [{ ...lines[0], FRequireOrgId: { Id: 41 } }, lines[1]],
        }),
      ).rejects.toThrow('组织');
      await expect(
        original({
          [property]: [{ ...lines[0], FStockId: { FNumber: 'bad' } }, lines[1]],
        }),
      ).rejects.toThrow('仓库');
      await expect(
        original({
          [kind === 'subcontract' ? 'FDate' : 'FApplicationDate']: '2027-01-01',
        }),
      ).rejects.toThrow('业务日期');
    }
    await executeBatch(batch, 'create', [batch.items[0].id], true);
    expect(vi.mocked(kingdeeApi.saveBill).mock.calls).toStrictEqual([
      [expected[kind]],
    ]);
    expect(listBatches()[0].items[0].status).toBe('done');
  },
);
