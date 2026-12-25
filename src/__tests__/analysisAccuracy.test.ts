import { describe, expect, it, vi } from 'vitest';
import {
  aggregate,
  compileFilters,
  fieldKeys,
  validateDataset,
} from '@/features/analysis/model';
import { queryChart, queryMerged } from '@/features/analysis/merge';
import {
  deadlineBefore,
  defaultBoardScope,
  scopedDataset,
} from '@/features/analysis/boardScope';
import {
  BOARD_TEMPLATES,
  instantiateTemplate,
  instantiateImportedBoard,
  instantiateSavedTemplate,
} from '@/features/analysis/templates';
import { boardExport, readBoardExport } from '@/features/analysis/normalize';
import { orgFilter, sourceFor } from '@/features/analysis/sourceRules';
import { validateDependencies } from '@/features/analysis/validation';
import type { Dataset } from '@/features/analysis/types';

const day = '2026-12-25';
const today = new Date(day + 'T12:00:00');
type Values = Record<string, number | string | null>;
function order(extra: Values = {}): Values {
  return {
    FID: 1,
    FBillNo: 'PO1',
    FPOOrderEntry_FEntryID: 1,
    FPurchaseOrgId: 11,
    FReceiveOrgId: 22,
    'FPurchaseOrgId.FName': '一厂',
    'FMaterialId.FName': '物料甲',
    'FSupplierId.FName': '甲供',
    'FSupplierId.FNumber': 'A01',
    FDocumentStatus: 'C',
    FCancelStatus: 'A',
    FCloseStatus: 'A',
    FMRPCloseStatus: 'A',
    FMRPFreezeStatus: 'A',
    FMRPTerminateStatus: 'A',
    FDate: '2026-12-01',
    FDeliveryDate: '2026-12-22T23:59:59',
    FQty: 10,
    FStockInQty: 8,
    FReceiveQty: 9,
    FRemainStockINQty: 2,
    FRemainReceiveQty: 1,
    FAllAmount: 100,
    'FUnitId.FNumber': 'BOX',
    'FUnitId.FName': '箱',
    'FSettleCurrId.FNumber': 'CNY',
    ...extra,
  };
}
function instantiate(id: string) {
  return instantiateTemplate(BOARD_TEMPLATES.find((t) => t.id === id)!);
}
function projected(keys: string, rows: Values[]) {
  return rows.map((row) => keys.split(',').map((k) => row[k]));
}
function result(dataset: Dataset, rows: Values[]) {
  return aggregate(projected(fieldKeys(dataset), rows), dataset, today);
}
function purchase(name: string) {
  return instantiate('purchase-inbound').datasets.find((d) => d.name === name)!;
}

describe('系统内置采购与供应商模板', () => {
  it.each(BOARD_TEMPLATES)(
    '$name 的布局、筛选、内置功能与数据集可独立保存和导入',
    (template) => {
      const { datasets, dashboard } = instantiateTemplate(template);
      expect(datasets.length).toBeGreaterThan(0);
      expect(datasets.every((d) => d.origin?.version === 2)).toBe(true);
      expect(() =>
        validateDependencies(datasets, dashboard.widgets, []),
      ).not.toThrow();
      const json = JSON.stringify(boardExport(dashboard, datasets));
      expect(json).not.toContain('dashboardId');
      expect(json).not.toContain('origin');
      const parsed = readBoardExport(json);
      for (const copy of [
        instantiateImportedBoard(parsed, '导入'),
        instantiateSavedTemplate(parsed, '复制'),
      ]) {
        expect(copy.dashboard.review).toBe(dashboard.review);
        expect(copy.dashboard.review === 'supplier').toBe(
          template.id === 'supplier-performance',
        );
        expect(copy.datasets.map((d) => [d.aggregation, d.followUp])).toEqual(
          datasets.map((d) => [d.aggregation, d.followUp]),
        );
        expect(
          copy.datasets.every((d) => !datasets.some((src) => d.id === src.id)),
        ).toBe(true);
        expect(() =>
          validateDependencies(copy.datasets, copy.dashboard.widgets, []),
        ).not.toThrow();
        copy.datasets[0].filters[0].value = '改动';
        expect(parsed.datasets[0].filters[0].value).toBe('C');
      }
    },
  );
  it('同单跨物料与日期时按单据去重，分组内也按内码分别计数', () => {
    const rows = [
      order(),
      order({
        FPOOrderEntry_FEntryID: 2,
        'FMaterialId.FName': '乙',
        FDate: '2026-12-02',
      }),
      order({ FID: 2, FPOOrderEntry_FEntryID: 3, FBillNo: 'PO2' }),
    ];
    const d = purchase('本月采购数');
    const r = result(
      { ...d, series: { field: 'FDate', display: 'value' } },
      rows,
    );
    expect(r).toMatchObject({ billTotal: 2, matched: 3 });
    expect(r.rows.map((g) => g.value)).toEqual([2, 1]);
    expect(result(d, [order({ FID: null })]).problem).toContain('单据标识');
    expect(result(d, []).billTotal).toBe(0);
  });
  it('今日、逾期、待入库、月度的卡片和明细复用同一套条件', () => {
    const rows = [
      order(),
      order({ FID: 2, FDeliveryDate: day + 'T19:59:59' }),
      order({ FID: 3, FCloseStatus: 'B' }),
      order({ FID: 4, FCancelStatus: 'B' }),
      order({ FID: 5, FMRPCloseStatus: 'B' }),
      order({ FID: 6, FMRPTerminateStatus: 'B' }),
      order({ FID: 7, FMRPFreezeStatus: 'B' }),
      order({ FID: 8, FRemainStockINQty: 0 }),
      order({ FID: 9, FDocumentStatus: 'A' }),
      order({ FID: 10, FDate: '2024-01-01', FDeliveryDate: '2025-09-30' }),
      order({ FID: 11, FDeliveryDate: '' }),
    ];
    for (const [kpi, table, expected] of [
      ['今日应入库订单', '今日应入库订单明细', 1],
      ['逾期订单数', '逾期订单数明细', 2],
      ['收料待入库订单数', '收料待入库订单明细', 4],
      ['本月采购数', '本月采购明细', 8],
    ] as const) {
      const d = purchase(kpi),
        detail = purchase(table);
      expect(d.filters).toEqual(detail.filters);
      expect(result(d, rows).billTotal, kpi).toBe(expected);
      expect(result(detail, rows).detail, table).toHaveLength(expected);
    }
    expect(purchase('逾期订单统计').filters).toEqual(
      purchase('逾期订单数').filters,
    );
  });
  it('跟催模板在收料、入库、交期、组织与宽限切换后所有图表使用同一批有效分录', () => {
    const { datasets } = instantiate('purchase-follow-up');
    const defaults = defaultBoardScope(datasets);
    expect(defaults).toEqual({
      basis: 'instock',
      period: 'last6Months',
      grace: 2,
    });
    const rows = [
      order(),
      order({ FPOOrderEntry_FEntryID: 2, FRemainReceiveQty: 0 }),
      order({ FID: 2, FDeliveryDate: '2026-12-23' }),
      order({ FID: 3, FDeliveryDate: '2026-06-30' }),
      order({ FID: 4, FPurchaseOrgId: 25, FReceiveOrgId: 75 }),
      order({ FID: 5, FDeliveryDate: '2026-07-01' }),
    ];
    const current = datasets.map((d) =>
      scopedDataset(
        d,
        { ...defaults, organization: { role: 'purchase', id: 11 } },
        day,
      ),
    );
    expect(
      new Set(current.map((d) => compileFilters(d.filters, today))).size,
    ).toBe(1);
    expect(result(current[0], rows)).toMatchObject({
      billTotal: 2,
      matched: 3,
    });
    expect(result(current[1], rows).rows[0].value).toBe(3);
    expect(result(current[2], rows).rows[0].value).toBe(2);
    expect(result(current[3], rows).rows.map((r) => r.dimension)).toEqual([
      '2026-07-01',
      '2026-12-22',
    ]);
    expect(result(current[4], rows).detail).toHaveLength(3);
    const receive = datasets.map((d) =>
      scopedDataset(
        d,
        {
          period: 'all',
          grace: 0,
          basis: 'receive',
          organization: { role: 'stock', id: 22 },
        },
        day,
      ),
    );
    expect(result(receive[0], rows)).toMatchObject({
      billTotal: 4,
      matched: 4,
    });
    expect(fieldKeys(receive[4])).toContain('FRemainReceiveQty');
    expect(fieldKeys(receive[4])).not.toContain('FRemainStockINQty');
    expect(fieldKeys(datasets[4])).toContain('FRemainStockINQty');
    expect(deadlineBefore('2024-03-01', 1)).toBe('2024-02-29');
    expect(deadlineBefore('2026-01-01', 2)).toBe('2025-12-30');
  });
  it('组织过滤映射到来源表单，不能在无法确定组织时放宽范围', () => {
    expect(
      [
        'PUR_PurchaseOrder',
        'PUR_ReceiveBill',
        'STK_InStock',
        'PUR_MRB',
        'QM_InspectBill',
      ].map((f) => orgFilter(f, { role: 'purchase', id: 8 })[0].field),
    ).toEqual([
      'FPurchaseOrgId',
      'FPurOrgId',
      'FPurchaseOrgId',
      'FPurchaseOrgId',
      'FSourceOrgId',
    ]);
    expect(() => orgFilter('未知表', { role: 'stock', id: 2 })).toThrow();
    expect(() =>
      orgFilter('PUR_PurchaseOrder', { role: 'purchase', id: 0 }),
    ).toThrow();
  });
  it('按日期归并时间戳，拒绝混币、单位不一致或部分缺失金额的合计', async () => {
    const amount = purchase('采购金额·订单');
    expect(
      result(amount, [
        order({ FDate: '2026-12-31T23:59:59' }),
        order({ FDate: '2026-12-31T10:20:00' }),
        order({ FDate: '2027-01-01' }),
      ]).rows,
    ).toEqual([{ dimension: '2026-12-31', series: { '': 200 }, value: 200 }]);
    expect(
      result(amount, [order(), order({ FAllAmount: '1,2' })]),
    ).toMatchObject({ skipped: 1, rows: [] });
    expect(
      result(amount, [order(), order({ 'FSettleCurrId.FNumber': 'EUR' })])
        .problem,
    ).toContain('币别');
    const qty = {
      ...amount,
      measure: { field: 'FQty', display: 'value' as const },
    };
    expect(
      result(qty, [order(), order({ 'FUnitId.FNumber': 'PC' })]).rows,
    ).toHaveLength(0);
    const merged = await queryMerged(
      [amount, purchase('采购金额·入库')].map((d) => ({
        dataset: d,
        legend: d.name,
      })),
      async (params) => ({
        truncated: false,
        rows: projected(params.fieldKeys, [
          order({
            'FSettleCurrId.FNumber':
              params.formId === 'STK_InStock' ? 'USD' : 'CNY',
            FInStockEntry_FEntryID: 2,
          }),
        ]),
      }),
      today,
    );
    expect(merged.problem).toContain('币别');
    expect(merged.rows).toEqual([]);
  });
  it('同名供应商按编码与组织拆分。相同金额不能作为单据去重依据', () => {
    const ranking = purchase('供应商排名');
    const r = result(ranking, [
      order(),
      order({ 'FSupplierId.FNumber': 'A02' }),
      order({ FPurchaseOrgId: 12 }),
      order({ FID: 2 }),
    ]);
    expect(r.rows.map((x) => x.value)).toEqual([200, 100, 100]);
    expect(
      result(ranking, [order(), order({ 'FSupplierId.FName': '甲供（新名）' })])
        .rows,
    ).toMatchObject([{ value: 200 }]);
    const header = {
      ...ranking,
      measure: { field: 'FBillAllAmount', display: 'value' as const },
    };
    const a = order({ FBillAllAmount: 100 });
    expect(result(header, [a, { ...a, FID: 2 }]).rows[0].value).toBe(200);
    expect(result(header, [a, a]).problem).toContain('重复单据');
  });
  it('来源不明确时不重复计入，跨单据比较只并列，来源为空的独立采购入库依然保留', async () => {
    const datasets = [
      purchase('采购金额·订单'),
      purchase('采购金额·入库'),
      purchase('采购金额·退料'),
    ];
    const sources = datasets.map((d) => ({ dataset: d, legend: d.name }));
    const query = vi.fn(async (input: { fieldKeys: string }) => ({
      rows: projected(input.fieldKeys, [order()]),
      truncated: false,
    }));
    const r = await queryMerged(sources, query, today);
    expect(r.comparisonOnly).toBe(true);
    expect(r.rows[0].series).toEqual({
      '采购金额·订单': 100,
      '采购金额·入库': 100,
      '采购金额·退料': 100,
    });
    query.mockClear();
    await expect(
      queryMerged([sources[0], sources[0]], query, today),
    ).rejects.toThrow('来源名称');
    expect(query).not.toHaveBeenCalled();
    const instock = instantiate('supplier-performance').datasets.find(
      (d) => d.formId === 'STK_InStock',
    )!;
    expect(compileFilters(instock.filters, today)).toContain(
      "FSRCBILLTYPEID <> 'SAL_OUTSTOCK' OR FSRCBILLTYPEID IS NULL",
    );
    expect(
      result(instock, [
        order({ FSRCBILLTYPEID: null }),
        order({ FSRCBILLTYPEID: 'SAL_OUTSTOCK' }),
      ]).rows[0].value,
    ).toBe(100);
  });
  it('明细和过滤展开单头金额时，在发出查询前阻止误算', async () => {
    const d = purchase('采购金额·订单');
    const query = vi.fn();
    for (const extra of [
      { dimension: { field: 'FMaterialId', display: 'name' as const } },
      { filters: [{ field: 'FQty', operator: 'gt' as const, value: '0' }] },
      {
        columns: [
          { field: 'FQty', display: 'value' as const },
          { field: 'FBillAllAmount', display: 'value' as const, sum: true },
        ],
      },
    ]) {
      const invalid = {
        ...d,
        measure: { field: 'FBillAllAmount', display: 'value' as const },
        ...extra,
      };
      expect(validateDataset(invalid).message).toContain('单头金额');
      await expect(queryChart(invalid, query, today)).rejects.toThrow(
        '单头金额',
      );
    }
    expect(query).not.toHaveBeenCalled();
  });
  it('逐个内置来源使用本单分录作为分页排序键', async () => {
    for (const template of BOARD_TEMPLATES)
      for (const d of template.build().datasets) {
        const source = sourceFor(d.formId)!;
        await queryChart(
          d,
          async (p) => {
            expect(p.orderString, d.name).toBe(
              'FID ASC,' + source.entry + ' ASC',
            );
            expect(
              p.fieldKeys.split(',').filter((k) => k === source.entry),
            ).toHaveLength(1);
            expect(p.filterString).toContain("FCancelStatus = 'A'");
            return { truncated: false, rows: [] };
          },
          today,
        );
      }
  });
});
