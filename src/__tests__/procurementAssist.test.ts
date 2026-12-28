import { vi, it, expect, afterEach } from 'vitest';
import {
  day,
  evidence,
  makeDraft,
  product,
  settings,
  due,
} from './procurementFixtures';
import { draft, key, shift } from '@/features/procurement/model';
import { editRow, copyRows } from '@/features/procurement/drafts';
import {
  applySuggestions,
  candidates,
  matchMappings,
} from '@/features/procurement/suggestions';
import { packOrder, unpackOrder } from '@/features/procurement/storage';
import { inspectDraft } from '@/features/procurement/risk';
import {
  getOffer,
  offerDraft,
  plannedRow,
  quoteDraftFor,
  quickRestock,
} from '@/features/procurement/sources';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import {
  directory,
  query,
  readPurchases,
  asNumber,
  poColumns,
} from '@/features/procurement/read';
import type { Book } from '@/features/operations/model';
import type { InventoryGroup } from '@/features/operations/inventory';
import type { Forecast, Projection } from '@/features/management/planning';
import {
  parseQuotes,
  quoteColumns,
  quoteExamples,
} from '@/features/office/quotes';
import type { Grid } from '@/features/office/workbooks';
import { criticalFields, compatibleForm } from '@/features/procurement/live';
vi.mock('@/apis/kingdee/api', () => ({ kingdeeApi: { queryBill: vi.fn() } }));
function login(org = 28) {
  useKingdeeStore.setState({
    serverUrl: 'https://orders.invalid/',
    username: 'mock',
    acctName: 'TEST',
  });
  useKingdeeStore.getState().setSession('session', 'mock', org);
}
afterEach(() => vi.resetAllMocks());
it('批量映射按供应商隔离，拒绝歧义、禁用或失效预览，不改已有内容', () => {
  const s = settings();
  const link = { supplier: 'S01', supplierItem: 'V-1', material: 'M01' };
  s.mappings = [link, { ...link, supplier: 'S02', material: 'M02' }];
  const r = product({
    material: '',
    supplierItem: 'V-1',
    name: '',
    spec: '',
    department: '',
  });
  const profiles = evidence().masters;
  profiles.buyer![0].department = 'D02';
  const check = () =>
    candidates(matchMappings([r], s), 'purchase', profiles, [], false);
  const ready = check();
  expect(ready[0].changes).toMatchObject({
    material: 'M01',
    name: 'M01',
    spec: '白',
    department: 'D02',
  });
  const next = applySuggestions([r], ready, new Set([r.id]))[0];
  expect(next).toMatchObject({
    material: 'M01',
    price: '5',
    qty: '10',
    supplier: 'S01',
    buyer: 'B01',
  });
  expect(() =>
    applySuggestions([{ ...r, price: '7' }], ready, new Set([r.id])),
  ).toThrow('变化');
  profiles.material![0].active = false;
  expect(check()[0].issues[0]).toContain('禁用');
  s.mappings.push({ ...link, material: 'M03' });
  expect(check()[0].issues[0]).toContain('多个');
  expect(() => applySuggestions([r], check(), new Set([r.id]))).toThrow();
  expect(
    inspectDraft(
      draft('purchase', [{ ...r, material: '未登记' }]),
      s,
    ).blocked.map((t) => t.code),
  ).toContain('mapping');
  expect(
    inspectDraft(draft('purchase', [next]), s).confirm.map((t) => t.code),
  ).toContain('ambiguous');
});
it('更换供应商、物料、规格、币别或单位后原定价失效，正常改数保留原价', () => {
  const r = product({ priceRef: 'H', priceNote: '依据', freight: '3' });
  for (const k of ['supplier', 'material', 'spec', 'currency', 'unit']) {
    const next = editRow(r, { [k]: '别的' });
    expect(next).toMatchObject({
      price: '',
      tax: '',
      priceRef: '',
      freight: '',
      priceNote: '',
    });
  }
  expect(editRow(r, { qty: '4' }).price).toBe('5');
  expect(
    copyRows([{ ...r, priceSource: '临时估价', price: '0.01' }], due)[0].price,
  ).toBe('');
});
it('比价移交保留有效期、起订量、税率、币别和原始输入，不接收示例或跨组织', () => {
  login();
  const grids = [
    { title: '模拟报价', headers: quoteColumns, rows: quoteExamples },
  ] as Grid[];
  const list = parseQuotes(grids),
    info = {
      buyer: 'B01',
      owner: '',
      keeper: '',
      date: due,
      validTo: shift(day, 30),
      warehouse: 'W01',
    };
  expect(() => quoteDraftFor(list, info, 'purchase', true)).toThrow('示例');
  const d = quoteDraftFor(list, info, 'purchase');
  for (const [i, r] of d.rows.entries()) {
    const q = list[i];
    expect(r.price).toBe(String(q.net ?? q.price));
    expect(r).toMatchObject({
      currency: q.currency,
      from: day,
      until: info.validTo,
      freight: String(q.shipping),
      priceSource: '报价',
      tax: q.tax == null ? '' : String(q.tax),
      qty: String(Math.max(q.minimum, q.requested)),
    });
  }
  const url = new URL(offerDraft(d), 'http://localhost'),
    id = url.searchParams.get('offer')!;
  expect(getOffer(id)).toEqual(d);
  login(29);
  expect(getOffer(id)).toBeUndefined();
});
it('补货试算复用来源、库存和覆盖期在途，示例或跨组织拒绝转单', () => {
  login();
  const book = { day, source: '金蝶' } as unknown as Book;
  const g = {
    r: {
      org: '28',
      warehouse: 'W01',
      item: 'M01',
      unit: 'PCS',
      owner: 'ORG1',
      spec: '白',
    },
    plan: {
      minimum: 6,
      pack: 4,
      issues: [],
      free: 4,
      lead: 2,
      suggestion: 12,
      to: due,
      inbound: 5,
    },
  } as unknown as InventoryGroup;
  const quick = quickRestock(book, [g]);
  const f = {
    quantity: 12,
    free: 4,
    urgent: 3,
    regular: 8,
    end: due,
    firstGap: shift(day, 1),
    rate: 1,
    safety: 5,
    eta: shift(day, 4),
    timeline: [{ inbound: 5 }],
  } as unknown as Projection;
  const v = plannedRow(book, g, { currency: 'CNY' } as Forecast, f, '加急');
  expect(v).toMatchObject({
    qty: '8',
    origin: { stock: '4', max: 8, inbound: 5, mode: '加急' },
  });
  expect(v.origin.group).toBe(quick.rows[0].origin.group);
  expect(() => quickRestock({ ...book, source: '示例' }, [g])).toThrow();
  login(29);
  expect(() => quickRestock(book, [g])).toThrow('组织');
});
it('普通与大记录可无损恢复，压缩损坏会停止读取', () => {
  expect(unpackOrder(packOrder('{"a":1}'))).toBe('{"a":1}');
  const data = JSON.stringify({
    ...makeDraft(),
    rows: Array.from({ length: 1200 }, (_, i) =>
      product({ material: 'M-' + i, remark: '中文，+ / 文字' }),
    ),
  });
  const packed = packOrder(data);
  expect(unpackOrder(packed)).toEqual(data);
  expect(packed.length).toBeLessThan(data.length * 0.3);
  expect(() => unpackOrder(packed.slice(0, -8) + 'AAAAAAAA')).toThrow();
  expect(() => unpackOrder('order-z1:250000000:ZQ==')).toThrow();
});
it('采购单表单还需核对财务实体及仓库的基础资料表', () => {
  const form = 'PUR_PurchaseOrder';
  const metadata = (lookup: string) => ({
    Entrys: [
      {
        Key: 'FPOOrderEntry',
        Fields: criticalFields[form]
          .filter((k) => k !== 'FSettleCurrId')
          .map((Key) => ({
            Key,
            Name: Key,
            LookUpObjectFormId: Key === 'F_PRZG_Warehouse' ? lookup : undefined,
          })),
      },
      {
        Key: 'FPOOrderFinance',
        Fields: [{ Key: 'FSettleCurrId', Name: '币别' }],
      },
    ],
  });
  expect(compatibleForm(form, metadata('BD_STOCK'))).toBe(true);
  expect(compatibleForm(form, metadata('BD_MATERIAL'))).toBe(false);
  expect(compatibleForm('PUR_POChange', {})).toBe(false);
});
const mockRows = (rows: unknown[][], truncated = false) => {
  vi.mocked(kingdeeApi.queryBill).mockResolvedValue({
    rows,
    truncated,
  } as Awaited<ReturnType<typeof kingdeeApi.queryBill>>);
};
it('查询拒绝字段截断、跨组织、重复分录和精度丢失', async () => {
  login();
  const run = () =>
    query(
      'PUR_PurchaseOrder',
      { org: 'FPurchaseOrgId', id: 'FID', entry: 'FEntryId' },
      'FPurchaseOrgId = 28',
    );
  for (const list of [
    [[29, 1, 2]],
    [[28, 1]],
    [
      [28, 1, 2],
      [28, 1, 2],
    ],
    [[28, Number.MAX_SAFE_INTEGER + 1, 1]],
    [[28, null, 1]],
  ]) {
    mockRows(list);
    await expect(run()).rejects.toThrow();
  }
  mockRows([[28, 1, 2]], true);
  await expect(run()).rejects.toThrow('上限');
  expect(() => asNumber('')).toThrow();
  expect(() => asNumber('一')).toThrow();
});
it('基础资料的搜索缓存跨组织清空，完整匹配不用关键词缓存', async () => {
  login();
  mockRows([['S1', '甲', 'C', 'A', 28, '甲']]);
  expect((await directory('supplier', [], undefined, '甲'))[0].active).toBe(
    true,
  );
  await directory('supplier', [], undefined, '甲');
  expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(1);
  await directory('supplier', ['S1']);
  expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(2);
  login(29);
  await expect(directory('supplier', [], undefined, '甲')).rejects.toThrow(
    '其他组织',
  );
  expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(3);
});
it('只使用金蝶提供的剩余入库字段，不能以申请、收料或退料推算在途', async () => {
  login();
  const data: Record<string, unknown> = {
    org: '28',
    id: '77',
    entry: '91',
    ref: 'PO',
    date: day,
    supplier: 'S1',
    material: 'M',
    unit: 'U',
    qty: 9,
    amount: 100,
    received: 6,
    stocked: 5,
    returned: 2,
    pending: 3,
    cancel: 'A',
    status: 'C',
    close: 'A',
    stop: 'A',
    freeze: 'A',
    terminate: 'A',
    due,
  };
  mockRows([Object.keys(poColumns).map((k) => data[k] ?? '')]);
  const result = await readPurchases('FID = 77');
  expect(result[0]).toMatchObject({
    pending: 3,
    stocked: 5,
    active: true,
    approved: true,
  });
  expect(
    vi.mocked(kingdeeApi.queryBill).mock.calls[0][0].filterString,
  ).toContain('FPurchaseOrgId = 28');
});
it('查阅中切换组织时丢弃旧请求', async () => {
  login();
  vi.mocked(kingdeeApi.queryBill).mockImplementationOnce(async () => {
    login(29);
    return { rows: [[28]], truncated: false } as Awaited<
      ReturnType<typeof kingdeeApi.queryBill>
    >;
  });
  await expect(
    query('test', { org: 'FOrgId' }, 'FOrgId = 28'),
  ).rejects.toThrow();
  expect(key()).toHaveLength(36);
});
