import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { kingdeeApi } from '@/apis/kingdee/api';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { businessDay } from '@/lib/businessDate';
import { parseCatalog, type CatalogField } from '@/features/analysis/catalog';
import { sources, type SourceId } from '@/features/scenarios/sources';
import { sceneById, scenarios } from '@/features/scenarios/registry';
import { planFor, filterOf, type QueryPlan } from '@/features/scenarios/plan';
import { parseRows } from '@/features/scenarios/rows';
import { relatedScenes, restrictDocument } from '@/features/scenarios/related';
import {
  readScenario,
  createScenarioScan,
  readRelated,
  checkForm,
  businessForms,
} from '@/features/scenarios/run';
import { gridOf } from '@/features/scenarios/output';
import { sceneGrid, scenePivot } from '@/features/scenarios/pivot';
import { demoRun, demoRelated } from '@/features/scenarios/demo';
import { joinGrids, makePivot } from '@/features/office/pivot';

const day = '2026-06-30';
const scene = (id: string) => sceneById('biz-' + id)!;
const orgId = 12;
const base = (
  key: string,
  type: CatalogField['kind'] = 'text',
  name = key,
  entity = 'FBillHead',
): CatalogField => ({
  key,
  name,
  entity,
  kind: type,
  options: [],
  lookupFormId: type === 'lookup' ? 'BD_Test' : null,
});
const purchaseMeta = {
  Entrys: [
    {
      Key: 'FBillHead',
      Fields: [
        'FPurchaseOrgId',
        'FBillNo',
        'FDocumentStatus',
        'FCancelStatus',
        'FDate',
        'FSettleCurrId',
        'FSupplierId',
      ].map((Key) => ({
        Key,
        Name: Key,
        LookUpObjectFormId: Key.endsWith('Id') ? 'BD_Test' : undefined,
      })),
    },
    {
      Key: 'FPOOrderEntry',
      Fields: [
        'FMaterialId',
        'FSrcBillTypeId',
        'FDeliveryDate',
        'FGiveAway',
        'FEntryAmount',
        'FEntryTaxAmount',
        'FAllAmount',
      ].map((Key) => ({
        Key,
        Name: Key,
        LookUpObjectFormId: Key === 'FMaterialId' ? 'BD_Test' : undefined,
      })),
    },
  ],
};
const purchase = scene('purchase-tax');
const catalog = parseCatalog(sources.purchase.form, purchaseMeta);
const plan = planFor(purchase, 'purchase', catalog, orgId, {
  from: '2026-06-01',
  to: day,
});
const values: Record<string, string | number | null> = {
  FPurchaseOrgId: orgId,
  FID: 5,
  FBillNo: 'TEST',
  FDocumentStatus: 'C',
  FCancelStatus: 'A',
  FDate: day,
  'FSettleCurrId.FNumber': 'CNY',
  'FSupplierId.FName': '示例供应商',
  'FSupplierId.FNumber': 'A',
  'FMaterialId.FNumber': 'M',
  'FMaterialId.FName': '示例物料',
  FGiveAway: '0',
  FEntryAmount: 100,
  FEntryTaxAmount: 13,
  FAllAmount: 113,
  FPOOrderEntry_FEntryID: 1,
};
const sample = (extra: typeof values = {}, keys = plan.keys) =>
  keys.map((k) => ({ ...values, ...extra })[k]);
function generic(id: SourceId) {
  const s = sources[id];
  const columns = [
    s.org,
    'FBillNo',
    'FDocumentStatus',
    'FCancelStatus',
    s.date,
    s.primary,
  ]
    .filter((x): x is string => !!x)
    .map((k) => base(k));
  const fields = Object.values(s.fields).map((f, i) => {
    const custom = f.key.startsWith('@');
    const k = custom ? 'F_Test_' + i : f.key;
    return base(
      k,
      ['ref', 'code'].includes(f.kind)
        ? 'lookup'
        : f.kind === 'number'
          ? 'number'
          : 'text',
      custom ? f.key.slice(1) : (f.expected?.[0] ?? f.label),
      f.entity ?? s.entry ?? 'FBillHead',
    );
  });
  return {
    formId: s.form,
    formName: s.label,
    fields: [
      ...new Map(
        [...columns, ...fields].map((f) => [f.key.toLowerCase(), f]),
      ).values(),
    ],
  };
}
const rowFor = (p: QueryPlan, extra: Record<string, unknown> = {}) =>
  p.keys.map((k) =>
    Object.hasOwn(extra, k)
      ? extra[k]
      : k === p.org
        ? orgId
        : k === p.fid
          ? '7'
          : k === p.bill
            ? 'TEST'
            : k === p.entry
              ? '8'
              : k === p.date
                ? day
                : k === p.audit
                  ? 'C'
                  : k === p.cancel
                    ? 'A'
                    : null,
  );
describe('场景只读取数口径', () => {
  it('按组织和单据状态筛选，结束日期含全天，精确条件不能传表达式', () => {
    expect(filterOf(plan)).toBe(
      "FPurchaseOrgId = 12 AND FDocumentStatus = 'C' AND FCancelStatus = 'A' AND FDate >= '2026-06-01' AND FDate < '2026-07-01'",
    );
    expect(plan.keys).toContain('FAllAmount');
    expect(plan.keys).not.toContain('FAmount');
    expect(plan.order).toBe('FID ASC,FPOOrderEntry_FEntryID ASC');
    for (const n of [0, -1, NaN, 1.5])
      expect(() => planFor(purchase, 'purchase', catalog, n)).toThrow('组织');
    expect(() =>
      planFor(purchase, 'purchase', catalog, orgId, undefined, "x' OR '1'='1"),
    ).toThrow('单号');
    expect(
      filterOf(
        planFor(purchase, 'purchase', catalog, orgId, undefined, 'EX-01'),
      ),
    ).toContain("FBillNo = 'EX-01'");
  });
  it('拒绝越界、重复行、错位行、异常数值和错误状态，即使上游返回成功', () => {
    const run = (rows: unknown[]) => parseRows(purchase, plan, rows, day, 15);
    const { rows } = run([
      sample(),
      sample({ FPOOrderEntry_FEntryID: 2, FAllAmount: 120 }),
    ]);
    expect(rows[0].values).toMatchObject({
      supplier: '示例供应商 · A',
      calculated: 0,
      gift: '否',
      amount: 113,
    });
    expect(rows[1].values.calculated).toBe(7);
    for (const bad of [
      [sample(), sample()],
      [sample({ FPurchaseOrgId: 20 })],
      [sample({ FDate: '2026-07-01' })],
      [sample({ FDocumentStatus: 'B' })],
      [sample({ FCancelStatus: 'B' })],
      [sample({ FAllAmount: '1元' })],
      [sample({ FID: null })],
      [sample({ FPOOrderEntry_FEntryID: 0 })],
      [sample().slice(1)],
    ])
      expect(() => run(bad)).toThrow();
  });
  it('收料语义须匹配，遇到同名扩展、非法标识或错误表单停止', () => {
    const receipt = scene('receipt-quantity'),
      c = generic('receive');
    const make = () => planFor(receipt, 'receive', c, orgId);
    expect(make().bindings.received.raw).toBe('FMustQty');
    c.fields.find((f) => f.key === 'FMustQty')!.name = '应收数量';
    expect(make).toThrow('业务含义');
    const v = generic('vendor'),
      expiry = scene('permit');
    const license = v.fields.find((f) => f.name === '食品生产许可截止日期')!;
    v.fields.push({ ...license, key: 'F_Other' });
    expect(() => planFor(expiry, 'vendor', v, orgId)).toThrow('同名');
    v.fields.pop();
    license.key = 'F_Unsafe,FOther';
    expect(() => planFor(expiry, 'vendor', v, orgId)).toThrow('标识');
    expect(() => planFor(expiry, 'vendor', catalog, orgId)).toThrow('不匹配');
  });
  it('凭证使用专用主键，排除作废且拒绝未知标志，借贷不跨账簿相加', () => {
    const s = scene('ledger-check');
    const p = planFor(s, 'voucher', generic('voucher'), orgId);
    expect(p.fid).toBe('FVOUCHERID');
    expect(p.entry).toBeUndefined();
    const run = (v: unknown) =>
      parseRows(
        s,
        p,
        [rowFor(p, { FInvalid: v, FDebitTotal: 95, FCreditTotal: 95 })],
        day,
        7,
      );
    expect(run(0).rows[0].attention).toBe(false);
    expect(run(1).omitted).toBe(1);
    expect(() => run('?')).toThrow('作废');
  });
  it('表头、交货计划、应收计划、检验项目与主件子件使用不同来源主键', () => {
    for (const [slug, source, entry] of [
      ['contracts', 'contract', undefined],
      ['ap-plan', 'apTerms', 'FEntityPlan_FEntryID'],
      ['sales-schedule', 'saleDelivery', 'FOrderEntryPlan_FDetailID'],
      ['test-items', 'inspectionItem', 'FItemDetail_FDetailID'],
      ['components', 'component', 'FSubEntity_FDetailID'],
    ] as const) {
      const s = scene(slug),
        p = planFor(s, source, generic(source), orgId);
      expect(p.entry, slug).toBe(entry);
      if (entry) expect(filterOf(p)).toContain(entry + ' > 0');
      expect(p.keys.filter((k) => /_F(Entry|Detail)ID/i.test(k))).toHaveLength(
        entry ? 1 : 0,
      );
      if (slug === 'ap-plan') expect(p.date).toBe('FEndDate');
    }
  });
  it('外部系统单号仅保留有无，不进入明细或统计数据', () => {
    const s = scene('platform-trade'),
      p = planFor(s, 'salesOrder', generic('salesOrder'), orgId);
    const raw = rowFor(p, {
      [p.bindings.ticket.raw]: 'NEVER_INCLUDE_THIS',
      [p.bindings.sent.raw]: 'true',
    });
    const data = parseRows(s, p, [raw], day, 7);
    expect(data.rows[0].values).toMatchObject({ ticket: '有值', sent: '是' });
    expect(JSON.stringify(gridOf(s, data.rows))).not.toContain(
      'NEVER_INCLUDE_THIS',
    );
  });
});

describe('透视表口径', () => {
  it('场景透视不能把不同币种、缺失单位、价格参数或真假数据直接合计', () => {
    const run = demoRun({ id: 'biz-fund-flow' }, day);
    const { grid } = sceneGrid(run);
    const o = scenePivot(run.options);
    const inspect = (g: typeof grid) =>
      JSON.stringify(makePivot(g, { ...o, rows: [], showTotals: true }));
    expect(inspect(grid)).toContain('跨组织');
    grid.rows.forEach((row) => {
      row[grid.headers.indexOf('币别')] = '';
    });
    expect(inspect(grid)).toContain('跨组织');
    const { grid: cost } = sceneGrid(demoRun({ id: 'biz-retail' }, day));
    expect(
      JSON.stringify(
        makePivot(cost, {
          ...o,
          rows: [],
          values: [{ name: '', operation: 'sum', field: '建议零售价' }],
        }),
      ),
    ).toContain('不可直接合计');
    expect(() => joinGrids(grid, { ...cost, demo: false }, [])).toThrow('虚构');
  });
});

describe('同单与同档核对', () => {
  it('只提供相同表单、组织及状态的目标，示例保持同一来源主键并且不混用组织', () => {
    const active = new Set<string>();
    for (const s of scenarios) {
      const run = demoRun({ id: s.id }, day);
      for (const src of s.sources) {
        const row = run.rows.find((r) => r.source === src)!;
        for (const target of relatedScenes(s, src)) {
          active.add(s.id);
          expect(sources[target.sources[0]].form).toBe(sources[src].form);
          expect(target.sources.length).toBe(1);
          expect(target.id).not.toBe(s.id);
          const res = demoRelated({ run, row }, target);
          expect(res.rows.length).toBeGreaterThan(0);
          expect(
            res.rows.every(
              (r) =>
                r.values.bill === row.values.bill &&
                r.values.fid === row.values.fid &&
                r.values.org === row.values.org,
            ),
          ).toBe(true);
        }
      }
    }
    expect(active.size).toBeGreaterThanOrEqual(145);
    expect(relatedScenes(purchase, 'voucher')).toEqual([]);
  });
  it('来源内码与编码条件必须来自允许的格式，不允许扩大查询范围', () => {
    const basic = planFor(purchase, 'purchase', catalog, orgId);
    const ref = {
      form: sources.purchase.form,
      fid: '5',
      quoted: false,
      bill: 'A',
    };
    expect(() => restrictDocument(plan, ref)).toThrow('范围');
    for (const fid of [
      '0',
      '-7',
      '52 OR 1=1',
      '1.2',
      '42;a',
      '4a',
      '1'.repeat(21),
    ])
      expect(() => restrictDocument(basic, { ...ref, fid })).toThrow();
    const master = planFor(scene('permit'), 'vendor', generic('vendor'), orgId);
    const mRef = {
      ...ref,
      form: sources.vendor.form,
      quoted: true,
      fid: '商家-001',
    };
    expect(filterOf(restrictDocument(master, mRef))).toContain(
      "FNumber = '商家-001'",
    );
    expect(() =>
      restrictDocument(master, { ...mRef, fid: "A' OR '1'='1" }),
    ).toThrow();
  });
});
describe('只读请求边界', () => {
  const before = useKingdeeStore.getState();
  beforeEach(() => {
    useKingdeeStore.setState({ sessionId: 'fixture', orgId, generation: 210 });
    vi.spyOn(kingdeeApi, 'queryMetadata').mockResolvedValue(purchaseMeta);
    vi.spyOn(kingdeeApi, 'queryBill').mockImplementation(
      async ({ fieldKeys }) => ({
        rows: [sample({ FDate: businessDay() }, fieldKeys.split(','))],
        rowCount: 1,
        truncated: false,
      }),
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useKingdeeStore.setState(before);
  });
  it('批量核对只在本批复用字段，重新取分录并探测末页，切组织后拒绝旧任务', async () => {
    const signal = new AbortController().signal;
    const read = createScenarioScan(signal);
    const query = vi
      .mocked(kingdeeApi.queryBill)
      .mockImplementation(async ({ startRow, fieldKeys }) => ({
        rows: startRow
          ? []
          : [sample({ FDate: businessDay() }, fieldKeys.split(','))],
        rowCount: startRow ? 0 : 1,
        truncated: false,
      }));
    for (const check of [read, read, createScenarioScan(signal)]) {
      expect((await check({ id: purchase.id })).rows).toHaveLength(1);
    }
    expect(kingdeeApi.queryMetadata).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.map(([p]) => p.startRow)).toEqual([
      0, 1, 0, 1, 0, 1,
    ]);
    useKingdeeStore.setState({ orgId: orgId + 1 });
    await expect(read({ id: purchase.id })).rejects.toThrow('连接已变化');
    expect(query).toHaveBeenCalledTimes(6);
  });
  it('同单核对限定当前组织和单头，不沿用明细日期，错单和错号均拦截', async () => {
    const { signal } = new AbortController();
    const run = await readScenario({ id: purchase.id }, signal);
    const request = () =>
      readRelated({ run, row: run.rows[0] }, scene('source-coverage'), signal);
    const res = await request();
    expect(res.rows).toHaveLength(1);
    const call = vi.mocked(kingdeeApi.queryBill).mock.calls[1][0];
    expect(call.filterString).toContain('FPurchaseOrgId = 12');
    expect(call.filterString).toContain("FDocumentStatus = 'C'");
    expect(call.filterString).toContain('FID = 5');
    expect(call.filterString).not.toContain('FDate');
    expect(res.single).toBe(true);
    const invalidRecords: (typeof values)[] = [
      { FID: 6 },
      { FBillNo: 'WRONG' },
      { FPurchaseOrgId: 13 },
    ];
    for (const extra of invalidRecords) {
      vi.mocked(kingdeeApi.queryBill).mockImplementationOnce(
        async ({ fieldKeys }) => ({
          rows: [sample(extra, fieldKeys.split(','))],
          rowCount: 1,
          truncated: false,
        }),
      );
      await expect(request()).rejects.toThrow();
    }
  });
  it('拒绝跨表、伪造、示例和已切换连接的来源，不请求服务器', async () => {
    const { signal } = new AbortController();
    const run = await readScenario({ id: purchase.id }, signal);
    const row = run.rows[0],
      other = scene('source-coverage');
    const demo = demoRun({ id: purchase.id }, day);
    await expect(
      readRelated({ run, row }, scene('outgoing'), signal),
    ).rejects.toThrow('同一表单');
    await expect(
      readRelated({ run, row: { ...row } }, other, signal),
    ).rejects.toThrow();
    await expect(
      readRelated({ run: demo, row: demo.rows[0] }, other, signal),
    ).rejects.toThrow();
    useKingdeeStore.setState({ generation: 211 });
    await expect(readRelated({ run, row }, other, signal)).rejects.toThrow(
      '连接',
    );
    expect(kingdeeApi.queryMetadata).toHaveBeenCalledTimes(1);
    expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(1);
  });
  it('表单总览最多请求一行组织字段，场景预检只读三行', async () => {
    const ctl = new AbortController();
    const item = businessForms.find((f) => f.form === catalog.formId)!;
    vi.mocked(kingdeeApi.queryBill).mockResolvedValueOnce({
      rows: [[orgId]],
      rowCount: 1,
      truncated: false,
    });
    const status = await checkForm(item, ctl.signal);
    expect(status.state).toBe('sample');
    expect(kingdeeApi.queryBill).toHaveBeenCalledWith(
      expect.objectContaining({
        fieldKeys: 'FPurchaseOrgId',
        limit: 1,
        topCount: 1,
      }),
    );
    const result = await readScenario(
      { id: purchase.id },
      ctl.signal,
      undefined,
      undefined,
      true,
    );
    expect(result.rows).toHaveLength(1);
    expect(kingdeeApi.queryBill).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 3, topCount: 3 }),
    );
  });
  it('未登录、取消、会话变化、分页截断或业务错误都不以示例补位', async () => {
    const read = (signal = new AbortController().signal) =>
      readScenario({ id: purchase.id }, signal);
    useKingdeeStore.setState({ sessionId: null });
    await expect(read()).rejects.toThrow('连接');
    useKingdeeStore.setState({ sessionId: 'fixture' });
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(read(cancelled.signal)).rejects.toThrow();
    expect(kingdeeApi.queryMetadata).not.toHaveBeenCalled();
    vi.mocked(kingdeeApi.queryBill).mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
      truncated: true,
    });
    await expect(read()).rejects.toThrow('不完整');
    vi.mocked(kingdeeApi.queryBill).mockRejectedValueOnce(new Error('PRIVATE'));
    await expect(read()).rejects.toThrow('读取失败');
    vi.mocked(kingdeeApi.queryMetadata).mockImplementationOnce(async () => {
      useKingdeeStore.setState({ generation: 211 });
      return purchaseMeta;
    });
    await expect(read()).rejects.toThrow('连接');
    expect(kingdeeApi.queryBill).toHaveBeenCalledTimes(2);
  });
  it('区分空表、字段不可用和读取失败', async () => {
    const item = businessForms.find((f) => f.form === catalog.formId)!;
    const probe = () => checkForm(item, new AbortController().signal);
    vi.mocked(kingdeeApi.queryBill).mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
      truncated: false,
    });
    expect((await probe()).state).toBe('empty');
    vi.mocked(kingdeeApi.queryBill).mockRejectedValueOnce(new Error());
    expect((await probe()).state).toBe('denied');
    vi.mocked(kingdeeApi.queryMetadata).mockResolvedValueOnce({});
    expect((await probe()).state).toBe('unavailable');
  });
});
