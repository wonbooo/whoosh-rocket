import { describe, expect, it, vi } from 'vitest';
import {
  evaluateTimeliness,
  followUpTotals,
  formatQty,
  type ArrivalReceipt,
  type PurchaseLine,
} from '@/features/supplier/timeliness';
import { assignReceipts } from '@/features/supplier/receiptAllocation';
import {
  confirmedReturns,
  type Replenishment,
} from '@/features/supplier/replenishment';
import {
  buildPortraits,
  prepareArrivalData,
} from '@/features/supplier/portrait';
import { comparePrices } from '@/features/supplier/purchasePrice';
import {
  scoreSuppliers,
  formatWan,
  formatRatioChange,
} from '@/features/supplier/scorecard';
import { buildRiskSignals } from '@/features/supplier/riskSignals';
import {
  inspectionSummary,
  receiptCoverage,
} from '@/features/supplier/inspectionSummary';
import {
  monthOverallRate,
  productDetails,
  supplierMonthRates,
  type InspectLine,
} from '@/features/supplier/aggregate';
import { EMPTY_PANEL_FILTER } from '@/features/supplier/panelFilter';
import { loadInspectLines } from '@/features/supplier/load';
import { loadArrivalSources } from '@/features/supplier/loadTimeliness';
import { kingdeeApi } from '@/apis/kingdee/api';
import { sourceFor } from '@/features/analysis/sourceRules';
vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: { queryMetadata: vi.fn(), queryBill: vi.fn() },
}));

const day = '2026-12-25';
const now = new Date(day + 'T12:00:00');
const months = [
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
];
const order: PurchaseLine = {
  supplier: '甲供',
  orgId: '7',
  supplierNumber: 'S01',
  billNo: 'PO1',
  entryId: '1',
  materialName: '螺母',
  materialNumber: 'M1',
  unit: 'BOX',
  deliveryDate: '2026-12-10',
  orderDate: '2026-12-01',
  orderQty: 10,
  amount: 100,
  excluded: false,
  closed: false,
  currency: 'CNY',
};
const receipt: ArrivalReceipt = {
  supplier: order.supplier,
  entryId: order.entryId,
  billNo: order.billNo,
  receiptNo: 'IN1',
  receiptEntry: '99',
  unit: 'BOX',
  materialNumber: 'M1',
  qty: 10,
  date: '2026-12-10',
  amount: 100,
  currency: 'CNY',
};
const inspection: InspectLine = {
  supplier: order.supplier,
  unit: 'BOX',
  materialNumber: 'M1',
  materialName: '螺母',
  remark: '破损',
  qualifiedQty: 9,
  arrivalQty: 10,
  month: '2026-12',
};
const replenishment: Replenishment = {
  entryId: '1',
  billNo: 'PO1',
  receiptNo: 'RET1',
  materialNumber: 'M1',
  date: '2026-12-14',
  unit: 'BOX',
  qty: 3,
  mode: '需补货',
};
const base = {
  lines: [order],
  inspect: [],
  instock: [receipt],
  receipts: [receipt],
  today: day,
  graceDays: 2,
  months,
  timelinessSource: 'instock' as const,
};

describe('欠量与有效实收', () => {
  it('多单位催办与分录逐条对平，关单的历史未交保留标识，超收按原数对账', () => {
    const lines = [
      { ...order, stockInQty: 11 },
      { ...order, entryId: '2', remainingStockQty: 3 },
      {
        ...order,
        entryId: '3',
        billNo: 'PO2',
        unit: 'PC',
        remainingStockQty: 4,
      },
      { ...order, entryId: '4', closed: true },
      { ...order, entryId: '5', excluded: true },
      { ...order, entryId: '6', deliveryDate: '2026-12-23' },
    ];
    const receipts = [{ ...receipt, qty: 12 }];
    const allocation = assignReceipts(lines, receipts, day, 'instock');
    const result = evaluateTimeliness({
      ...base,
      lines,
      receipts,
      allocation,
      source: 'instock',
    });
    expect(result.allocation.differences).toMatchObject([
      { actual: 12, target: 11 },
    ]);
    expect(result.allocation.excess).toBe(2);
    expect(result.suppliers[0].matureOnTimeQty).toBe(10);
    expect(result.details.find((row) => row.entryId === '4')?.match).toContain(
      '已关单',
    );
    expect(result.details.find((row) => row.entryId === '5')?.match).toContain(
      '业务关闭',
    );
    const totals = followUpTotals(lines, allocation, 'instock', day, 2);
    expect(totals).toEqual({
      lines: 2,
      bills: 2,
      byUnit: new Map([
        ['BOX', 3],
        ['PC', 4],
      ]),
    });
    expect(result.overdue.map((row) => row.overdueQty)).toEqual([3, 4]);
  });
  it('单位缺失或不一致时拒绝直接合计，明确采购单位与换算数量后允许匹配', () => {
    const wrong = { ...receipt, unit: 'PC', qty: 240, purchaseQty: 10 };
    for (const row of [wrong, { ...receipt, unit: undefined }]) {
      expect(assignReceipts([order], [row], day, 'instock').ambiguous).toBe(1);
    }
    const normalized = { ...wrong, purchaseUnit: 'BOX' };
    const result = assignReceipts([order], [normalized], day, 'instock');
    expect(result.byLine.get(order)?.[0]).toMatchObject({
      qty: 10,
      unit: 'BOX',
    });
    expect(result.bySupplier.get(order.supplier)?.[0]).toBe(normalized);
    expect(
      confirmedReturns(
        { ...order, unit: undefined, stockInQty: 7 },
        'instock',
        [receipt],
        [replenishment],
      ),
    ).toEqual([]);
  });
  it('宽限期同时影响到期量和连续月份，切换口径不重复分配', () => {
    const input = {
      ...base,
      lines: [{ ...order, deliveryDate: '2026-11-30' }],
      today: '2026-12-02',
    };
    const prepared = prepareArrivalData(input);
    const [p] = buildPortraits({ ...input, prepared });
    expect(p.monthTimeliness.find((m) => m.month === '2026-11')?.settled).toBe(
      false,
    );
    expect(p.timeliness).toBeNull();
    const [q] = buildPortraits({ ...input, prepared, graceDays: 1 });
    expect(q.monthTimeliness.find((m) => m.month === '2026-11')?.settled).toBe(
      true,
    );
    expect(q.timeliness).toBe(0);
    expect(q.monthTimeliness.at(-1)?.settled).toBe(false);
    expect(
      buildPortraits({
        ...input,
        prepared,
        graceDays: 1,
        timelinessSource: 'receive',
      }),
    ).toEqual(
      buildPortraits({ ...input, graceDays: 1, timelinessSource: 'receive' }),
    );
  });
  it('小额、小数量和同比方向可读，同期缺价与无记录分开', () => {
    expect(formatWan(32.5)).toBe('0.00325');
    expect(formatWan(0.01)).toBe('0.000001');
    expect(formatQty(0.00001)).toBe('0.00001');
    expect(formatRatioChange(-0.0001)).toContain('下降');
    const [p] = buildPortraits({
      ...base,
      instock: [
        receipt,
        { ...receipt, date: '2025-12-11', amount: null, entryId: '12' },
      ],
    });
    const [score] = scoreSuppliers([p]);
    expect(score.changeReason).toBe('同期金额不完整');
    expect(score.amountChange).toBeNull();
  });
  it('履约率只计算已过宽限截止日的承诺，本期进度仍包含未到期数', () => {
    const result = evaluateTimeliness({
      ...base,
      lines: [
        order,
        { ...order, entryId: '2', deliveryDate: '2026-12-23' },
        { ...order, entryId: '3', deliveryDate: '2026-12-29' },
      ],
      receipts: [receipt, { ...receipt, entryId: '3', qty: 5 }],
    });
    expect(result.suppliers[0]).toMatchObject({
      matureQty: 10,
      matureOnTimeQty: 10,
      dueQty: 30,
      progress: 0.5,
      rate: 1,
      pendingQty: 15,
    });
    expect(result.monthRates[0].months.at(-1)?.rate).toBe(1);
    expect(result.overdue).toEqual([]);
    const pending = evaluateTimeliness({
      ...base,
      lines: [{ ...order, deliveryDate: '2026-12-23' }],
    });
    expect(pending.suppliers[0].rate).toBeNull();
    expect(pending.monthRates[0].months.at(-1)?.rate).toBeNull();
  });
  it('补料按原单余额催办，实际事件不对平时提示差异，不回写日期', () => {
    const line = {
      ...order,
      stockInQty: 7,
      receivedQty: 10,
      remainingStockQty: 3,
      remainingReceiveQty: 0,
      mrbQty: 3,
    };
    const result = evaluateTimeliness({
      ...base,
      lines: [line],
      source: 'instock',
    });
    expect(result.overdue[0]).toMatchObject({
      overdueQty: 3,
      basis: '订单剩余量',
      amount: 30,
    });
    expect(result.allocation.differences).toHaveLength(1);
    expect(result.details[0].actualDate).toBe(receipt.date);
    expect(
      evaluateTimeliness({ ...base, lines: [line], source: 'receive' }).overdue,
    ).toEqual([]);
    const p = buildPortraits({ ...base, lines: [line] })[0];
    expect(p.balanceDifferences).toBe(1);
    expect(scoreSuppliers([p])[0].withheld).toContain('收退数量待核对');
  });
  it('先冲减超收再截到订单数量。未改变累计量的退料不冲减', () => {
    const over = { ...receipt, qty: 12, amount: 120 };
    const line = {
      ...order,
      stockInQty: 9,
      receivedQty: 12,
      mrbQty: 4,
      remainingStockQty: 1,
    };
    const input = {
      ...base,
      lines: [line],
      receipts: [over],
      instock: [over],
      returns: [replenishment, { ...replenishment, qty: 1, mode: '不补' }],
    };
    const r = evaluateTimeliness({ ...input, source: 'instock' });
    expect(r.allocation.adjustments).toHaveLength(1);
    expect(r.allocation.differences).toEqual([]);
    expect(r.suppliers[0].rate).toBeCloseTo(0.9);
    expect(r.overdue[0].overdueQty).toBe(1);
    expect(
      evaluateTimeliness({ ...input, source: 'receive' }).allocation
        .adjustments,
    ).toHaveLength(0);
    expect(buildPortraits(input)[0].instockAmount).toBe(120);
    expect(over.qty).toBe(12);
  });
  it('拒绝物料、单位、采购分录不符或存在多种解释的冲减，不提前扣未来退料', () => {
    const line = { ...order, stockInQty: 7 };
    for (const changed of [
      { materialNumber: 'X' },
      { unit: 'KG' },
      { entryId: '2' },
      { billNo: 'PO2' },
    ]) {
      expect(
        confirmedReturns(
          line,
          'instock',
          [receipt],
          [{ ...replenishment, ...changed }],
        ),
      ).toHaveLength(0);
    }
    expect(
      confirmedReturns(
        line,
        'instock',
        [receipt],
        [replenishment, { ...replenishment, mode: '另一模式' }],
      ),
    ).toHaveLength(0);
    expect(
      assignReceipts([line], [receipt], day, 'instock', [
        { ...replenishment, date: '2027-01-01' },
      ]).adjustments,
    ).toHaveLength(0);
  });
  it('补回历史关单样本和交付天数，冻结和终止分录不用于履约，业务关闭单不再催办', () => {
    const line = { ...order, closed: true, excluded: true };
    const p = buildPortraits({
      ...base,
      lines: [
        line,
        { ...order, entryId: '2', excluded: true },
        { ...order, entryId: '3', halted: true, excluded: true },
      ],
    })[0];
    expect(p).toMatchObject({
      purchaseAmount: 200,
      purchaseOrderCount: 1,
      orderSamples: 2,
      deliveryDays: 9,
      overdueLines: 0,
    });
  });
  it('采购与库存计量不同只在采购单位匹配时换算', () => {
    const stock = {
      ...receipt,
      unit: 'PC',
      qty: 120,
      purchaseUnit: 'BOX',
      purchaseQty: 10,
    };
    expect(
      assignReceipts([order], [stock], day).byLine.get(order)?.[0].qty,
    ).toBe(10);
    expect(
      assignReceipts([order], [{ ...stock, purchaseUnit: 'KG' }], day)
        .ambiguous,
    ).toBe(1);
  });
});

describe('跨期原单金额、同品价格和有条件的评级', () => {
  it('原单供应商改名时，按组织和编码对齐入库、质检与订单，保留跨组织边界', () => {
    const renamed = {
      ...receipt,
      supplier: '曾用名 · S01 / 7',
      supplierNumber: 'S01',
      orgId: '7',
    };
    const second = {
      ...renamed,
      entryId: 'old',
      supplier: '甲供 · S01 / 8',
      orgId: '8',
      amount: 200,
    };
    const rows = buildPortraits({
      ...base,
      instock: [renamed, second],
      inspect: [
        {
          ...inspection,
          supplier: '曾用名 · S01 / 7',
          supplierNumber: 'S01',
          orgId: '7',
        },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.supplier === order.supplier)).toMatchObject({
      instockAmount: 100,
      quality: 0.9,
      timeliness: 1,
    });
    expect(rows.find((r) => r.supplier === second.supplier)).toMatchObject({
      instockAmount: 200,
      quality: null,
    });
    expect(renamed.supplier).toContain('曾用名');
  });
  it('两期均按入库单直接汇总，已匹配行不重复，同单多行不多计单量，剔除销售来源', () => {
    const other = {
      ...receipt,
      entryId: '299',
      billNo: 'PO0',
      receiptNo: 'IN2',
      amount: 40,
    };
    const p = buildPortraits({
      ...base,
      instock: [
        receipt,
        other,
        { ...other, amount: 20, receiptEntry: '100' },
        { ...other, date: '2025-12-03', amount: 125 },
        { ...other, sourceType: 'SAL_OUTSTOCK', amount: 0, receiptNo: 'SALE1' },
        { ...other, date: '2027-01-01', amount: 200 },
      ],
    })[0];
    expect(p).toMatchObject({
      instockAmount: 160,
      previousInstockAmount: 125,
      directOnlyLines: 2,
      instockOrderCount: 2,
    });
    expect(scoreSuppliers([p])[0].amountChange).toBeCloseTo(0.28);
  });
  it('没有本期交期的供应商也能按原单计入金额，缺失金额和不同币别不得混算', () => {
    const all = buildPortraits({
      ...base,
      lines: [],
      instock: [
        { ...receipt, supplier: '乙供', amount: 54 },
        receipt,
        { ...receipt, currency: 'EUR' },
      ],
    });
    expect(all.find((p) => p.supplier === '乙供')).toMatchObject({
      purchaseAmount: null,
      instockAmount: 54,
      instockOrderCount: 1,
    });
    const mixed = all.find((p) => p.supplier === '甲供')!;
    expect(mixed.instockAmount).toBeNull();
    expect(scoreSuppliers([mixed])[0].withheld).toContain('币别不一致');
    const missing = buildPortraits({
      ...base,
      instock: [receipt, { ...receipt, amount: null }],
    })[0];
    expect(missing.instockAmount).toBeNull();
    expect(scoreSuppliers([missing])[0].withheld).toContain('入库金额不完整');
  });
  it('同品按采购月和本期采购量固定权重。换物料、规格、币别、组织或单位不能产生可比价', () => {
    const old = { ...order, orderDate: '2026-07-09', amount: 200 };
    const newMaterial = { ...order, materialNumber: 'NEW', amount: 900 };
    expect(comparePrices([old, order, newMaterial])).toMatchObject({
      priceChange: -0.5,
      priceItems: 1,
      priceCoverage: 0.1,
    });
    for (const change of [
      { specification: '大' },
      { orgId: '新组织' },
      { currency: 'USD' },
      { unit: 'KG' },
      { currency: undefined },
      { unit: undefined },
      { orgId: undefined },
      { supplierNumber: undefined },
      { materialNumber: '其他' },
    ]) {
      expect(
        comparePrices([old, { ...order, ...change }]).priceChange,
      ).toBeNull();
    }
    expect(
      comparePrices([
        old,
        order,
        { ...order, orderDate: '2027-01-01', amount: null },
      ]).priceChange,
    ).toBeNull();
    const p = buildPortraits({
      ...base,
      priceLines: [old, { ...order, amount: 220, deliveryDate: '2027-01-03' }],
    })[0];
    expect(p.priceChange).toBeCloseTo(0.1);
    expect(
      buildRiskSignals([p]).find((signal) => signal.kind === 'price')?.facts,
    ).toContain('覆盖当月金额 100.0%');
  });
  it('高试算分不能排在有效评级之前', () => {
    const only = buildPortraits({
      ...base,
      lines: [],
      instock: [],
      inspect: [{ ...inspection, qualifiedQty: 10 }],
    })[0];
    const rated = {
      ...only,
      supplier: '乙供',
      purchaseAmount: 30,
      instockAmount: 30,
      quality: 0.6,
      timeliness: 0.5,
      deliveryDays: 12,
      orderSamples: 3,
      matureSamples: 3,
      inspectionSamples: 3,
    };
    const rows = scoreSuppliers([only, rated]);
    expect(rows[0].rating).toBe('C');
    expect(rows[1]).toMatchObject({
      trialScore: 100,
      score: null,
      rating: null,
    });
  });
});

describe('检验单位和收料覆盖', () => {
  it('按真实单位汇总原因，全单位提示异常分录，混合单位不得按总数量计算合格率', () => {
    const rows = [inspection, { ...inspection, unit: 'KG', qualifiedQty: 8 }];
    expect(
      inspectionSummary(rows, EMPTY_PANEL_FILTER).map((x) => x.events),
    ).toEqual([1, 1]);
    expect(monthOverallRate(rows, '2026-12')).toBeNull();
    expect(supplierMonthRates(rows, ['2026-12'])[0].months[0].rate).toBeNull();
    expect(productDetails(rows, '', '').map((x) => x.reasonSummary)).toEqual([
      '破损共计1BOX',
      '破损共计2KG',
    ]);
    const p = buildPortraits({ ...base, inspect: rows })[0];
    expect(p.quality).toBeNull();
    expect(
      buildRiskSignals([p]).find((s) => s.id === 'quality-events')?.facts,
    ).toContain('2 条');
  });
  it('未标记与未知不等同免检，收料覆盖限定到收料日与所选供应商', () => {
    const rows = [
      receipt,
      { ...receipt, inspectionRequired: true, inspectedQty: 6 },
      { ...receipt, inspectionRequired: false },
      { ...receipt, inspectionRequired: true },
      { ...receipt, date: '2025-12-01' },
      { ...receipt, supplier: '乙供' },
    ];
    expect(
      receiptCoverage(
        rows,
        { ...EMPTY_PANEL_FILTER, supplier: '甲供' },
        day,
        months,
      ),
    ).toEqual({
      total: 4,
      marked: 2,
      unmarked: 1,
      unknown: 1,
      pending: 1,
      missingQuantity: 1,
    });
  });
});

type TableRow = Record<string, string | number | boolean>;
const forms = [
  'PUR_PurchaseOrder',
  'PUR_ReceiveBill',
  'STK_InStock',
  'PUR_MRB',
  'QM_InspectBill',
];
const lineFields: Record<string, Record<string, string>> = {
  PUR_PurchaseOrder: {
    FQty: '采购数量',
    FDeliveryDate: '交货日期',
    FMRPCloseStatus: '业务关闭',
    FMRPFreezeStatus: '业务冻结',
    FMRPTerminateStatus: '业务终止',
    FAllAmount: '价税合计',
    FReceiveQty: '累计收料量',
    FStockInQty: '累计入库量',
    FRemainStockINQty: '剩余入库量',
    FRemainReceiveQty: '剩余收料量',
    FMrbQty: '退料数量',
  },
  PUR_ReceiveBill: {
    FOrderBillNo: '订单单号',
    FPOORDERENTRYID: '采购订单分录内码',
    FMustQty: '实收数量',
    FCheckInComing: '来料检验',
    FCheckQty: '检验数量',
  },
  STK_InStock: {
    FPOOrderNo: '订单单号',
    FPOORDERENTRYID: '采购订单分录内码',
    FRealQty: '实收数量',
    FAllAmount: '价税合计',
    FSRCBILLTYPEID: '源单类型',
  },
  PUR_MRB: {
    FORDERNO: '订单单号',
    FPOORDERENTRYID: '采购订单分录内码',
    FCarryUnitId: '采购单位',
    FREPLENISHQTY: '补料数量',
    FMRMODE: '方式',
    FMRTYPE: '类型',
    FREPLENISHMODE: '补料方式',
  },
  QM_InspectBill: {
    FInspectQty: '检验数量',
    FQualifiedQty: '合格数',
    FUnqualifiedQty: '不合格数',
    FMemo: '备注',
    FReceiveQty: '收料数量',
  },
};
function catalog(formId: string) {
  const cfg = sourceFor(formId)!;
  function entity(Key: string, fields: Record<string, string>) {
    return {
      Key,
      Fields: Object.entries(fields).map(([key, text]) => ({
        Key: key,
        Name: [{ Key: 2052, Value: text }],
        FieldType: text.includes('日期') ? 61 : 56,
        ...(/供应商|物料|单位|币别/.test(text)
          ? { LookUpObjectFormId: 'BD_TEST' }
          : {}),
      })),
    };
  }
  return {
    Result: {
      NeedReturnData: {
        Name: [{ Key: 2052, Value: formId }],
        Entrys: [
          entity('FBillHead', {
            FDate: '单据日期',
            FCancelStatus: '作废状态',
            FCloseStatus: '关闭状态',
            FBillNo: '单据编号',
            FSupplierId: '供应商',
            [cfg.purchase]: '采购组织',
            [cfg.stock]: '收货组织',
            FSettleCurrId: '结算币别',
            FBillAllAmount: '价税合计',
          }),
          entity(cfg.entry.replace('_FEntryID', ''), {
            FMaterialId: '物料编码',
            FUnitId: '计量单位',
            ...lineFields[formId],
          }),
        ],
      },
    },
  };
}

describe('模拟金蝶只读元数据与单据查询', () => {
  it('五个来源按本单分录排序，独立核对跨期原单、单据余额、补料冲减、检验和采购日', async () => {
    const common: TableRow = {
      'FSupplierId.FName': '甲供',
      'FSupplierId.FNumber': 'SUP-1',
      'FMaterialId.FNumber': 'M1',
      'FMaterialId.FName': '螺母',
      'FUnitId.FNumber': 'BOX',
      'FSettleCurrId.FNumber': 'CNY',
      FDate: '2026-12-10',
      FID: 1,
      FBillNo: 'PO1',
      FPOORDERENTRYID: 10,
    };
    const records: Record<string, TableRow[]> = {
      PUR_PurchaseOrder: [
        {
          ...common,
          FDate: '2026-12-01',
          FPOOrderEntry_FEntryID: 10,
          FQty: 10,
          FAllAmount: 100,
          FDeliveryDate: '2026-12-10',
          FCloseStatus: 'A',
          FMRPCloseStatus: 'A',
          FMRPFreezeStatus: 'A',
          FMRPTerminateStatus: 'A',
          FReceiveQty: 10,
          FStockInQty: 7,
          FRemainStockINQty: 3,
          FRemainReceiveQty: 0,
          FMrbQty: 3,
        },
      ],
      PUR_ReceiveBill: [
        {
          ...common,
          FBillNo: 'R1',
          FDetailEntity_FEntryID: 11,
          FOrderBillNo: 'PO1',
          FMustQty: 10,
          FCheckInComing: true,
          FCheckQty: 10,
        },
      ],
      STK_InStock: [
        {
          ...common,
          FBillNo: 'I1',
          FInStockEntry_FEntryID: 12,
          FPOOrderNo: 'PO1',
          FRealQty: 6,
          FAllAmount: 60,
        },
        {
          ...common,
          FBillNo: 'I1',
          FInStockEntry_FEntryID: 13,
          FPOOrderNo: 'PO1',
          FRealQty: 4,
          FAllAmount: 40,
        },
        {
          ...common,
          FID: 2,
          FBillNo: 'I2',
          FInStockEntry_FEntryID: 14,
          FPOOrderNo: 'PO0',
          FPOORDERENTRYID: 9,
          FRealQty: 2,
          FAllAmount: 34,
        },
        {
          ...common,
          FID: 3,
          FBillNo: 'I3',
          FInStockEntry_FEntryID: 15,
          FSRCBILLTYPEID: 'SAL_OUTSTOCK',
          FPOOrderNo: 'SALE',
          FPOORDERENTRYID: 0,
          FRealQty: 2,
          FAllAmount: 0,
        },
      ],
      PUR_MRB: [
        {
          ...common,
          FDate: '2026-12-14',
          FBillNo: 'T1',
          FPURMRBENTRY_FEntryID: 16,
          FORDERNO: 'PO1',
          FREPLENISHQTY: 3,
          'FCarryUnitId.FNumber': 'BOX',
          FMRMODE: 'M',
          FMRTYPE: 'T',
          FREPLENISHMODE: 'N',
        },
      ],
      QM_InspectBill: [
        {
          ...common,
          FDate: '2026-12-13',
          FBillNo: 'Q1',
          FEntity_FEntryID: 17,
          FInspectQty: 8,
          FReceiveQty: 10,
          FQualifiedQty: 7,
          FUnqualifiedQty: 1,
          FMemo: '破损',
        },
      ],
    };
    const checked = new Set<string>();
    vi.mocked(kingdeeApi.queryMetadata).mockImplementation(async (formId) =>
      catalog(formId),
    );
    vi.mocked(kingdeeApi.queryBill).mockImplementation(async (params) => {
      const { formId, filterString, fieldKeys, orderString } = params;
      checked.add(formId);
      const cfg = sourceFor(formId)!;
      expect(orderString, formId).toBe('FID ASC,' + cfg.entry + ' ASC');
      expect(filterString).toContain("FDocumentStatus = 'C'");
      expect(filterString).toContain("FCancelStatus = 'A'");
      expect(filterString).toContain(cfg.purchase + " = '7'");
      const keys = fieldKeys.split(',');
      expect(new Set(keys.map((k) => k.toUpperCase())).size).toBe(keys.length);
      const rows = filterString?.includes(">= '2026-12-01'")
        ? records[formId].map((row) =>
            keys.map((k) => (k === cfg.purchase ? 7 : (row[k] ?? ''))),
          )
        : [];
      return { rows, rowCount: rows.length, truncated: false };
    });
    const scope = { role: 'purchase' as const, id: 7 };
    const data = await loadArrivalSources(now, undefined, scope);
    const inspect = await loadInspectLines(now, undefined, scope);
    expect([...checked].sort()).toEqual([...forms].sort());
    expect(data.notices).toEqual([]);
    expect(data.returns).toHaveLength(1);
    expect(data.priceLines).toHaveLength(1);
    expect(data.lines[0]).toMatchObject({
      supplier: '甲供 · SUP-1 / 7',
      stockInQty: 7,
      remainingStockQty: 3,
      remainingReceiveQty: 0,
      unit: 'BOX',
      billId: '1',
    });
    expect(data.instock.slice(0, 2).map((r) => r.receiptEntry)).toEqual([
      '12',
      '13',
    ]);
    expect(data.instock.slice(0, 2).map((r) => r.entryId)).toEqual([
      '10',
      '10',
    ]);
    expect(inspect[0]).toMatchObject({
      unit: 'BOX',
      arrivalQty: 8,
      entryId: '17',
      billNo: 'Q1',
    });
    const portraits = buildPortraits({
      ...base,
      ...data,
      inspect,
      receipts: data.receive,
    });
    expect(portraits).toHaveLength(1);
    expect(portraits[0]).toMatchObject({
      purchaseOrderCount: 1,
      purchaseAmount: 100,
      instockAmount: 134,
      instockOrderCount: 2,
      directOnlyLines: 1,
      overdueQty: 3,
      quality: 0.875,
      timeliness: 0.7,
      balanceDifferences: 0,
    });
    expect(
      receiptCoverage(data.receive, EMPTY_PANEL_FILTER, day, months),
    ).toMatchObject({ marked: 1, pending: 0 });
  });
});
