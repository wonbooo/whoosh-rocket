import { buildRiskSignals } from '@/features/supplier/riskSignals';
import {
  collectPages,
  IncompleteQueryError,
  uniqueEntry,
} from '@/apis/kingdee/pagination';
import { buildPortraits } from '@/features/supplier/portrait';
import { assignReceipts } from '@/features/supplier/receiptAllocation';
import {
  evaluateTimeliness,
  type PurchaseLine,
  type ArrivalReceipt,
} from '@/features/supplier/timeliness';
import {
  formatScore,
  ratingOf,
  scoreSuppliers,
} from '@/features/supplier/scorecard';
import { arrivalWindows } from '@/features/supplier/loadTimeliness';
import { vi } from 'vitest';

describe('完整分页', () => {
  it.each([1999, 2000, 2001, 19999, 20000, 20001])(
    '%d 行包含最后一笔',
    async (n) => {
      const read = vi.fn(async (start: number, size: number) => ({
        rows: Array.from(
          { length: Math.min(size, n - start) },
          (_, i) => start + i,
        ),
        truncated: start + size <= n,
      }));
      const result = await collectPages(read, { identity: String });
      expect(result.exhausted).toBe(true);
      expect(result.rows.at(-1)).toBe(n - 1);
      expect(read.mock.calls).toHaveLength(Math.floor(n / 2000) + 1);
    },
  );
  it('预算刚好取完和还剩一行分别处理', async () => {
    const read = (n: number) => (start: number, size: number) =>
      Promise.resolve({
        rows: Array(Math.min(size, n - start)).fill(1),
        truncated: n - start > size,
      });
    expect(
      (await collectPages(read(4), { maxRows: 4, pageSize: 2 })).exhausted,
    ).toBe(true);
    expect(
      await collectPages(read(5), { maxRows: 4, pageSize: 2 }),
    ).toMatchObject({ exhausted: false, nextStartRow: 4 });
  });
  it('重复分录、中断和错误游标不能当作完整结果', async () => {
    await expect(
      collectPages(async () => ({ rows: ['x'], truncated: true }), {
        pageSize: 1,
        identity: String,
      }),
    ).rejects.toThrow(IncompleteQueryError);
    await expect(
      collectPages(
        async (start) => {
          if (start) throw new Error('末页中断');
          return { rows: [1], truncated: true };
        },
        { pageSize: 1 },
      ),
    ).rejects.toThrow('末页中断');
    await expect(
      collectPages(
        async () => ({ rows: [1], truncated: true, nextStartRow: 0 }),
        { pageSize: 1 },
      ),
    ).rejects.toThrow('分页位置');
  });
});
const today = '2026-12-24';
const line = (
  id: string,
  overrides: Partial<PurchaseLine> = {},
): PurchaseLine => ({
  supplier: '甲',
  billNo: 'PO',
  entryId: id,
  materialName: '纸箱',
  materialNumber: 'M',
  orderQty: 10,
  deliveryDate: '2026-10-10',
  closed: false,
  excluded: false,
  orderDate: '2026-10-01',
  ...overrides,
});
const receipt = (
  qty: number,
  entryId = '',
  options: Partial<ArrivalReceipt> = {},
): ArrivalReceipt => ({
  entryId,
  billNo: 'PO',
  materialNumber: 'M',
  receiptNo: 'RK1',
  date: '2026-10-07',
  qty,
  ...options,
});
const base = {
  today,
  graceDays: 0,
  months: ['2026-10', '2026-11'],
  receipts: [],
  instock: [],
  inspect: [],
};
describe('收货归属与评分', () => {
  it('10件收货只抵20件订单的一半，先分摊再筛选', () => {
    const lines = [line('1'), line('2', { deliveryDate: '2026-11-02' })],
      receipts = [receipt(10)];
    const result = evaluateTimeliness({ ...base, lines, receipts });
    expect(result.suppliers[0]).toMatchObject({
      rate: 0.5,
      dueQty: 20,
      onTimeQty: 10,
    });
    expect(
      evaluateTimeliness({
        ...base,
        lines: [lines[1]],
        receipts,
        allocation: result.allocation,
      }).suppliers[0].onTimeQty,
    ).toBe(0);
    expect(result.details.some((d) => d.match === '交期顺序分摊')).toBe(true);
  });
  it('精确优先，退货冲减，超收不计入及时率，跨供应商留待核实', () => {
    const lines = [line('1'), line('2')];
    const result = assignReceipts(
      lines,
      [receipt(18), receipt(9, '1'), receipt(-3, '1')],
      today,
    );
    expect(result.byLine.get(lines[0])?.map((r) => r.qty)).toEqual([6, 4]);
    expect(result.byLine.get(lines[1])?.map((r) => r.qty)).toEqual([10]);
    expect(result.excess).toBe(4);
    const conflict = assignReceipts(
      [line('1'), line('2', { supplier: '乙' })],
      [receipt(5)],
      today,
    );
    expect(conflict.unmatched).toHaveLength(1);
    expect(conflict.bySupplier.size).toBe(0);
  });
  it('行金额逐行统计，入库单和采购单分别去重，同比按同期归属', () => {
    const lines = [line('1', { amount: 100 }), line('2', { amount: 200 })];
    expect(buildPortraits({ ...base, lines })[0].overdueAmount).toBe(300);
    const instock = [
      receipt(5, '', { amount: 50 }),
      receipt(5, '1', { receiptNo: 'RK2', amount: 70 }),
      receipt(10, '3', { amount: 100, date: '2025-10-02', receiptNo: 'RK3' }),
    ];
    const portraits = buildPortraits({
      ...base,
      lines,
      instock,
      referenceLines: [line('3', { deliveryDate: '2025-10-01' })],
    });
    expect(portraits[0]).toMatchObject({
      instockAmount: 120,
      previousInstockAmount: 100,
      instockOrderCount: 2,
      purchaseOrderCount: 1,
    });
    expect(scoreSuppliers(portraits)[0].amountChange).toBeCloseTo(0.2);
    expect(arrivalWindows(new Date(2026, 11, 24)).previous).toEqual({
      dateFrom: '2025-07-01',
      dateTo: '2026-01-01',
    });
  });
  it('单位不混算、样本不足无等级、权重为零不评分', () => {
    const portraits = buildPortraits({
      ...base,
      lines: [line('1', { unit: 'KG' }), line('2', { unit: 'PC' })],
      instock: [receipt(10, '1', { amount: 12 })],
    });
    expect(portraits[0].timeliness).toBeNull();
    expect(scoreSuppliers(portraits)[0].rating).toBeNull();
    expect(
      scoreSuppliers(portraits, {
        quality: 0,
        timeliness: 0,
        scale: 0,
        agility: 0,
      })[0].score,
    ).toBeNull();
  });
  it.each([74.96, 84.96, 84.99999999, 75, 85])(
    '临界分 %d 显示不跨级',
    (score) => {
      const text = formatScore(score);
      if (text.startsWith('<'))
        expect(Number(text.slice(1))).toBeGreaterThan(score);
      else expect(ratingOf(Number(text))).toBe(ratingOf(score));
    },
  );
});

describe('入库与收料冲突隔离', () => {
  it.each([
    { billNo: 'other' },
    { materialNumber: 'wrong' },
    { unit: 'KG' },
    { entryId: '404' },
  ])('不以冲突数据核销采购订单，独立供应商不受影响 %o', (patch) => {
    const lines = [
      line('1', { unit: 'PC' }),
      line('2', { unit: 'PC', supplier: '乙', billNo: 'B' }),
    ];
    const instock = [receipt(10, '1', patch)];
    const a = assignReceipts(lines, instock, today);
    expect(a.byLine.size).toBe(0);
    expect(a.bySupplier.size).toBe(0);
    expect(a.unmatched[0].match).toContain('不符');
    const results = buildPortraits({
      ...base,
      lines,
      instock,
      timelinessSource: 'instock',
    });
    expect(results.find((p) => p.supplier === '甲')?.unmatched).toBe(1);
    expect(results.find((p) => p.supplier === '乙')?.unmatched).toBe(0);
  });
  it('退货只冲减已有收货并保留原始有符号金额', () => {
    const l = line('1');
    const first = receipt(10, '1', { amount: 50 });
    const second = receipt(4, '1', { date: '2026-10-12', amount: 20 });
    const refund = receipt(-4, '1', { date: '2026-10-08', amount: -20 });
    const a = assignReceipts([l], [second, first, refund], today);
    expect(a.byLine.get(l)?.map((r) => [r.qty, r.amount])).toEqual([
      [6, 30],
      [4, 20],
    ]);
    expect(a.bySupplier.get('甲')?.map((r) => r.amount)).toEqual([50, -20, 20]);
    const b = assignReceipts([l], [refund, second], today);
    expect(b.byLine.get(l)?.[0].qty).toBe(4);
    expect(b.unmatched[0]).toMatchObject({ date: '2026-10-08', qty: -4 });
  });
  it('逾期数量按单位列出，不混加', () => {
    const portraits = buildPortraits({
      ...base,
      lines: [line('1', { unit: 'KG' }), line('2', { unit: 'PC' })],
    });
    expect(portraits[0].overdueQty).toBeNull();
    const overdue = buildRiskSignals(portraits).find(
      (s) => s.kind === 'overdue',
    );
    expect(overdue?.facts).toContain('10KG、10PC');
  });
  it('本单分录按单据内码和分录内码联合核对，不误删跨单同号或同一采购关联的收货', async () => {
    const identity = uniqueEntry('FID,FPOORDERENTRYID,FInStockEntry_FEntryID');
    const rows = [
      [1, 90, 2],
      [2, 90, 2],
      [2, 90, 3],
    ];
    const result = await collectPages(
      async (start, size) => ({
        rows: rows.slice(start, start + size),
        truncated: start + size < rows.length,
      }),
      { identity, pageSize: 2 },
    );
    expect(result.rows).toHaveLength(3);
    expect(result.exhausted).toBe(true);
    await expect(
      collectPages(
        async (start) => ({
          rows: start ? [[1, 91, 2]] : rows.slice(0, 2),
          truncated: !start,
        }),
        { identity, pageSize: 2 },
      ),
    ).rejects.toThrow('跨页出现重复分录');
  });
  it('同页重复有效分录也阻止汇总，空值和 0 不作为唯一键', async () => {
    const identity = uniqueEntry('FId,FEntryID');
    const zeros = () =>
      Promise.resolve({
        rows: [
          [1, '0'],
          [1, '0'],
          [1, 0],
          [1, ''],
        ],
        truncated: false,
      });
    expect((await collectPages(zeros, { identity })).rows).toHaveLength(4);
    const repeat = () =>
      Promise.resolve({
        rows: [
          [1, '1'],
          [1, 1],
        ],
        truncated: false,
      });
    await expect(collectPages(repeat, { identity })).rejects.toThrow(
      '同页出现重复分录',
    );
  });
});
