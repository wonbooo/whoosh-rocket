import { describe, expect, it } from 'vitest';
import type { FieldCatalog } from '@/features/analysis/catalog';
import { aggregationProblem } from '@/features/analysis/sourceRules';
import { BOARD_TEMPLATES } from '@/features/analysis/templates';
import { defaultSettings, type Subject } from '@/features/insights/registry';
import {
  assess,
  demoReview,
  reviewOptions,
  reviewSheets,
} from '@/features/insights/review';
import { discrepancy } from '@/features/insights/controls';
import { buildQuery, parseRows, prepareRows } from '@/features/insights/read';
import { sampleData } from '@/features/insights/sample';
import { profiles, resolveFields } from '@/features/insights/sources';
import { analyze } from '@/features/insights/stats';
import { move, rangeFor } from '@/features/insights/dates';
import { type Line } from '@/features/insights/lines';
import { requestReference, verifyLinks } from '@/features/office/trace';
import { emptyOffice } from '@/features/office/book';
import { evaluate } from '@/features/office/inbox';

const day = '2024-02-29',
  prefs = emptyOffice().prefs;
const fixture = (extra: Partial<Line> = {}): Line => ({
  org: '2',
  bill: 'EX-001',
  entry: '75',
  fid: '10',
  date: '2024-02-28',
  id: 'example',
  item: 'X',
  unit: '件',
  vendor: 'SUP-X',
  due: day,
  ...extra,
});
const input = (id: Subject, rows: Line[]) => ({ ...sampleData(id, day), rows });
const summary = (id: Subject, rows: Line[]) =>
  analyze(input(id, rows), defaultSettings(id), day);
const events = (id: Subject, rows: Line[]) =>
  evaluate(input(id, rows), prefs, day);
function catalog(...fields: [string, string, string?][]): FieldCatalog {
  return {
    formId: 'fake',
    formName: '演示',
    fields: fields.map(([key, name, entity]) => ({
      key,
      name,
      entity: entity ?? 'FEntity',
      kind: 'number',
      lookupFormId: null,
      options: [],
    })),
  };
}
const query = (id: Subject) => {
  const p = profiles[id]!;
  return buildQuery(p, p.fields, rangeFor(defaultSettings(id), day), 2);
};

describe('账套抽查的业务口径', () => {
  it('三张综合看板与十六个在线来源可抽查，本机项目不调用接口', () => {
    expect(reviewOptions).toHaveLength(19);
    expect(reviewOptions.map((o) => o.id)).not.toContain('claims');
    expect(reviewOptions.map((o) => o.id)).not.toContain('batches');
    expect(demoReview('stock', day).issues).toBe(1);
    expect(demoReview('packages', day).issues).toBe(1);
    expect(demoReview('arrivals', day).state).toBe('已抽查');
    expect(assess('expiry', [], day).state).toBe('无样本');
  });
  it('出具摘要时不带单号、人员、仓库或实际金额', () => {
    const line = fixture({
      vendorName: '演示经办人',
      qty: 23846,
      reserved: 4,
      available: 0,
    });
    const result = assess('stock', [line], day);
    const out = JSON.stringify(reviewSheets([result], false, 'today', 30));
    expect(out).toContain('待核对');
    for (const s of ['EX-001', '演示经办人', 'SUP-X', '23846'])
      expect(out).not.toContain(s);
  });
  it('采购价税和计价数量分开核对，多项异常同一行只记一次', () => {
    const line = fixture({
      qty: 6,
      amount: 11.3,
      netAmount: 10,
      taxAmount: 1.3,
      priceQty: 2,
      taxPrice: 5.65,
      currency: 'CNY',
    });
    const result = assess('prices', [line], day);
    expect(result.state).toBe('已抽查');
    expect(result.checks[1]).toContain('1 / 1');
    const wrong = assess('prices', [{ ...line, amount: 12 }], day);
    expect(wrong.issues).toBe(1);
    expect(wrong.checks.join('')).toMatch(/税额.*计价数量/);
    const missing = assess('prices', [{ ...line, taxPrice: undefined }], day);
    expect(missing.checks[1]).toContain('0 / 1');
  });
  it('禁止把采购实付预付子表混到物料分录或作为含税金额', () => {
    const d = BOARD_TEMPLATES[0].build().datasets[0];
    const custom = {
      ...d,
      formId: 'PUR_PurchaseOrder',
      dimension: { field: 'FMaterialId', display: 'name' as const },
      aggregation: 'sum' as const,
      measure: { field: 'FAmount', display: 'value' as const },
      columns: [],
    };
    expect(aggregationProblem(custom)).toContain('FAllAmount');
    expect(
      aggregationProblem({
        ...custom,
        measure: { ...custom.measure, field: 'FAllAmount' },
      }),
    ).toBeUndefined();
    expect(() =>
      resolveFields('prices', catalog(), { amount: 'FAmount' }),
    ).toThrow('预付');
    expect(() =>
      resolveFields(
        'spend',
        catalog(['FCustom', '金额', 'FOrderActualPaySubEntity']),
        { amount: 'FCustom' },
      ),
    ).toThrow('预付');
  });
  it('核对基本库存，错误方向相反的两条差额不相互抵消，也不报警', () => {
    const a = fixture({
      qty: 10,
      reserved: 2,
      available: 0,
      threshold: 18,
      warehouse: 'WH',
      stockState: '待检',
    });
    const b = fixture({
      ...a,
      id: 'other',
      qty: 0,
      reserved: 0,
      available: 8,
      stockState: '可用',
    });
    const rows = prepareRows('stock', [a, b]);
    expect(rows).toMatchObject([
      {
        qty: 10,
        available: 8,
        reserved: 2,
        balance: undefined,
        status: '可用量待核对',
        stockState: '待检、可用',
      },
    ]);
    expect(summary('stock', rows).metrics[1].value).toBeUndefined();
    expect(events('stock', rows).alerts).toEqual([]);
    expect(assess('stock', [a, b], day).issues).toBe(2);
    const trial = prepareRows('stock', [a, b], undefined, {}, day, 'book');
    expect(trial[0]).toMatchObject({
      balance: 10,
      available: 8,
      status: '试算 · 需补货',
    });
    expect(events('stock', trial).alerts).toEqual([]);
    expect(
      events('stock', prepareRows('stock', [{ ...a, available: 8 }])).alerts,
    ).toHaveLength(0);
    expect(
      events(
        'stock',
        prepareRows('stock', [{ ...a, stockState: '正常', available: 8 }]),
      ).alerts,
    ).toHaveLength(1);
    expect(
      prepareRows(
        'stock',
        [{ ...a, reserved: undefined }],
        undefined,
        {},
        day,
        'book',
      )[0].balance,
    ).toBeUndefined();
  });
  it('即时库存使用基本单位，不同货主、仓库和单位不能合并', () => {
    expect(query('stock').keys).toEqual(
      expect.arrayContaining([
        'FBaseQty',
        'FBaseLockQty',
        'FBaseAVBQty',
        'FBaseUnitId.FNumber',
        'FStockStatusId.FName',
      ]),
    );
    const r = fixture({
      qty: 1,
      reserved: 0,
      available: 1,
      owner: 'A',
      warehouse: 'W',
    });
    expect(
      prepareRows('stock', [
        r,
        { ...r, owner: 'B' },
        { ...r, warehouse: 'V' },
        { ...r, unit: '箱' },
      ]),
    ).toHaveLength(4);
  });
  it('实收必须按元数据语义匹配，拒收和退料分别列示，满七天才提醒', () => {
    const a = catalog(['FMustQty', '实收数量'], ['FActReceiveQty', '交货数量']);
    expect(resolveFields('receipts', a).fields.qty).toBe('FMustQty');
    expect(
      resolveFields(
        'receipts',
        catalog(['FMustQty', '应收数量'], ['FReal', '实收数']),
      ).fields.qty,
    ).toBe('FReal');
    expect(
      resolveFields('receipts', catalog(['FMustQty', '计划数量'])).missing,
    ).toContain('qty');
    const r = fixture({
      qty: 22,
      stocked: 9,
      returned: 2,
      bad: 1,
      date: move(day, -7),
    });
    const rows = prepareRows(
      'receipts',
      [
        r,
        { ...r, stocked: 22 },
        { ...r, stocked: 25 },
        { ...r, id: 'x', date: move(day, -6) },
      ],
      undefined,
      {},
      day,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      duration: 7,
      balance: 13,
      status: '退拒待核对',
    });
    expect(events('receipts', rows).alerts).toHaveLength(1);
    expect(assess('receipts', [{ ...r, stocked: 25 }], day).issues).toBe(1);
  });
  it('效期正负方向和闰日边界正确，生产日为空时不补查询日', () => {
    const p = profiles.expiry!,
      q = query('expiry');
    expect(q.filterString).toContain('FBaseQty > 0');
    expect(q.filterString).toContain("FExpiryDate < '2024-03-30'");
    const data = q.keys.map((k) =>
      k === 'FExpiryDate' ? day : k === 'FProduceDate' ? '' : '1',
    );
    const parsed = parseRows('expiry', p, p.fields, q.keys, [data], day);
    expect(parsed[0].date).toBe('');
    expect(assess('expiry', parsed, day).checks[0]).toContain('缺少生产日期');
    const days = [-1, 0, 1, 6, 7, 29, 30];
    const rows = prepareRows(
      'expiry',
      days.map((d) =>
        fixture({
          id: String(d),
          due: move(day, d),
          qty: 7,
          warehouse: 'W',
          lot: 'L',
        }),
      ),
      undefined,
      {},
      day,
    );
    expect(rows.map((r) => r.duration)).toEqual(days);
    expect(rows.map((r) => r.status)).toEqual([
      '已过期',
      '今天到期',
      '七天内到期',
      '七天内到期',
      '三十天内到期',
      '三十天内到期',
      '后续到期',
    ]);
    expect(summary('expiry', rows).metrics.map((m) => m.value)).toEqual([
      1, 1, 1, 3,
    ]);
    expect(events('expiry', rows).calendar[0].day).toBe('2024-02-28');
  });
  it.each(['receivable', 'payable'] as const)(
    '%s 分期到期日优先，账款余额同分录核对，禁止跨币别相加',
    (id) => {
      const meta = catalog(
        ['FNotVerificateAmount', '未核销余额', 'FEntityPlan'],
        ['FEndDate', '到期日', 'FEntityPlan'],
        ['FEndDate_H', '到期日', 'FBillHead'],
        ['FHeadAmount', '金额', 'FBillHead'],
      );
      expect(resolveFields(id, meta).fields.entry).toBe('FEntityPlan_FEntryID');
      expect(() => resolveFields(id, meta, { due: 'FEndDate_H' })).toThrow(
        '分期',
      );
      expect(() => resolveFields(id, meta, { settled: 'FHeadAmount' })).toThrow(
        '分期',
      );
      expect(() =>
        resolveFields(id, meta, { entry: 'FEntity_FEntryID' }),
      ).toThrow('分期');
      expect(query(id).filterString).toContain('FNotVerificateAmount > 0');
      const r = fixture({
        billDue: '2024-03-05',
        scheduled: 130,
        settled: 30,
        amount: 100,
        currency: 'CNY',
      });
      expect(assess(id, [r], day).checks[0]).toContain('采用分期');
      expect(assess(id, [{ ...r, settled: 10 }], day).issues).toBe(1);
      const rows = prepareRows(
        id,
        [r, { ...r, id: 'past', entry: '76', due: move(day, -1) }],
        undefined,
        {},
        day,
      );
      expect(summary(id, rows).metrics.map((m) => m.value)).toEqual([
        200, 100, 100, 100,
      ]);
      expect(events(id, rows).calendar[0].day).toBe(day);
      expect(() => summary(id, [...rows, { ...r, currency: 'USD' }])).toThrow(
        '币别',
      );
    },
  );
  it('委外不将完工待入库当作生产逾期，不把结案或结算余额当待办', () => {
    const base = fixture({
      qty: 10,
      stocked: 4,
      balance: 6,
      due: move(day, -3),
      vendor: undefined,
    });
    const raw = ['1', '2', '3', '5', '6', '7'].map((stage) => ({
      ...base,
      id: stage,
      stage,
    }));
    const rows = prepareRows('subcontract', raw, undefined, {}, day);
    expect(rows.map((r) => r.stage)).toEqual([
      '计划',
      '计划确认',
      '下达',
      '完工',
    ]);
    expect(summary('subcontract', rows).metrics.map((m) => m.value)).toEqual([
      3, 3, 1, 4,
    ]);
    expect(events('subcontract', rows).alerts).toHaveLength(3);
    expect(query('subcontract').filterString).toContain(
      "FStatus IN ('1','2','3','5')",
    );
    expect(query('subcontract').keys).toContain('FTreeEntity_FEntryID');
    expect(query('feeding').filterString).toContain("FStatus IN ('1','2','3')");
    expect(prepareRows('feeding', raw)).toHaveLength(3);
    const feeding = prepareRows(
      'feeding',
      ['1', '2', '3', '4'].map((picking) => ({
        ...base,
        picking,
        id: picking,
        stage: '3',
      })),
    );
    expect(feeding.map((r) => r.picking)).toEqual([
      '未领料',
      '部分领料',
      '全部领料',
      '超额领料',
    ]);
    expect(events('feeding', feeding).alerts).toHaveLength(3);
    expect(() => prepareRows('feeding', [{ ...base, stage: 'X' }])).toThrow(
      '状态',
    );
  });
  it('包材入库中不二次扣减，采购申请的订单量与关联量不同要提示', () => {
    const r = fixture({
      qty: 25,
      stocked: 10,
      balance: 15,
      inProcess: 5,
      stage: 'true',
    });
    expect(prepareRows('packages', [r])[0]).toMatchObject({
      balance: 15,
      status: '入库中',
      stage: '已标记提交',
    });
    expect(discrepancy('requests', { ...r, ordered: 10 })).toContain('关联量');
    expect(discrepancy('requests', { ...r, ordered: 10, inProcess: 10 })).toBe(
      '',
    );
    expect(query('packages').filterString).toContain("F_PRZG_GBZT = 'A'");
    expect(query('packages').filterString).toContain('F_PRZG_WRKSL > 0');
    expect(query('requests').filterString).toContain('FRemainQty > 0');
    expect(query('sales').filterString).toContain("FMRPFreezeStatus = 'A'");
    expect(
      discrepancy('quality', { ...r, good: 3, bad: 6, inspected: 10 }),
    ).toContain('检验量');
  });
  it('采购申请仅接受明确的来源表、表单和有效内码，二次核对原单内码及物料', () => {
    const link = {
      source: '8',
      sourceBillId: '45',
      sourceTable: 'T_PUR_REQENTRY',
      sourceForm: 'PUR_Requisition',
    };
    expect(requestReference({ ...link, sourceTable: 'OTHER' })).toEqual({});
    expect(requestReference({ ...link, sourceBillId: '000' })).toEqual({});
    expect(requestReference({ ...link, sourceForm: 'other' })).toEqual({});
    const row = fixture({ entry: '8', fid: '45' }),
      orders = [{ ...fixture(), ...requestReference(link) }];
    expect(verifyLinks(orders, [row], true)).toHaveLength(1);
    expect(() => verifyLinks(orders, [{ ...row, fid: '46' }], true)).toThrow(
      '单据内码',
    );
    expect(() =>
      verifyLinks(orders, [{ ...row, item: 'Other' }], true),
    ).toThrow('物料');
    expect(() => verifyLinks(orders, [{ ...row, org: '3' }], true)).toThrow(
      '关联',
    );
  });
});
