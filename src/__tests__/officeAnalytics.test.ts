import { describe, expect, it } from 'vitest';
import {
  blankPivot,
  type Pivot,
  type Value,
} from '../features/office/pivotSchema';
import { joinGrids, makePivot } from '../features/office/pivot';
import { boardExport, readBoardExport } from '../features/analysis/normalize';
import { instantiateImportedBoard } from '../features/analysis/templates';
import {
  traceStep,
  traceKeys,
  paths,
  verifyLinks,
} from '../features/office/trace';
import { lookupFilter } from '../features/insights/read';
import type { Line } from '../features/insights/lines';
const a = {
  title: '订单',
  headers: ['组织', '编码', '日期', '金额', '预算', '币别'],
  rows: [
    ['1', 'A', '2026-01-01', 20, 100, 'CNY'],
    ['1', 'A', '2026-02-01', 30, 100, 'CNY'],
    ['1', 'B', '2026-02-01', 50, 0, 'CNY'],
  ],
};
const b = {
  title: '品类',
  headers: ['组织号', '物料', '分组', '数量'],
  rows: [
    ['1', 'A', '包材', 6],
    ['2', 'A', '工具', 9],
  ],
};
const keys = [
  { left: '编码', right: '物料' },
  { left: '组织', right: '组织号' },
];
function config(
  operation: Value['operation'],
  extra: Partial<Value> = {},
): Pivot {
  return {
    ...blankPivot(),
    rows: ['编码'],
    values: [{ name: '', field: '金额', operation, ...extra }],
  };
}
describe('多表透视', () => {
  it('组合键左关联保留未匹配项，拦截重复汇总', () => {
    expect(() => joinGrids(a, b, keys.slice(0, 1))).toThrow('唯一');
    const { grid, unmatched, repeated, unused } = joinGrids(a, b, keys);
    expect([unmatched, repeated, unused]).toEqual([1, true, 1]);
    expect(grid.rows).toHaveLength(3);
    expect(() =>
      makePivot(grid, config('sum', { field: '关联 · 数量' }), repeated),
    ).toThrow('多行');
    expect(
      makePivot(
        grid,
        config('distinct', { field: '关联 · 数量' }),
        repeated,
      ).table.at(-1)?.[1],
    ).toBe(1);
  });
  it.each([
    ['avg', 25],
    ['count', 2],
    ['sum', 50],
    ['max', 30],
    ['min', 20],
    ['distinct', 2],
    ['completion', 25],
    ['share', 50],
    ['rate', 25],
    ['difference', -150],
  ] as const)('正确计算 %s 和明细', (op, want) => {
    const result = makePivot(
      a,
      config(op, {
        other: op === 'share' ? undefined : '预算',
        threshold: 5,
        warning: 'above',
      }),
    );
    expect(result.table[1][1]).toBe(want);
    expect(result.results[0].cells[0].items).toHaveLength(2);
    expect(result.results[0].cells[0].alert).toBe(want > 5);
  });
  it('占比分母使用筛选后同列，零分母不显示为零', () => {
    const result = makePivot(a, {
      ...config('share'),
      columns: ['日期'],
      date: '日期',
      grain: 'month',
    });
    expect(result.table[1]).toEqual(['A', 100, 37.5, 50]);
    expect(
      makePivot(a, config('rate', { other: '预算' })).results[1].cells[0].note,
    ).toMatch('分母为零');
    expect(
      makePivot(a, {
        ...config('share'),
        filter: { field: '编码', value: 'A', exact: true },
      }).table[1][1],
    ).toBe(100);
  });
  it('跨币别合计明确不可比', () => {
    const g = {
      ...a,
      rows: [...a.rows, ['1', 'C', '2026-03-01', 8, 1, 'USD']],
    };
    expect(
      makePivot(g, config('sum')).results.at(-1)?.cells[0].value,
    ).toBeUndefined();
    expect(makePivot(g, config('sum')).results.at(-1)?.cells[0].note).toContain(
      '币别',
    );
  });
  it('看板导出、导入和另存保留规则，不泄漏工作表与数据行', () => {
    const o = {
      ...config('completion', { target: 200 }),
      keys,
      right: { kind: 'excel' as const },
    };
    const clean = JSON.stringify(
      boardExport(
        { id: 'A', name: '月报', widgets: [], filters: [], pivot: o },
        [],
      ),
    );
    expect(clean).not.toContain('CNY');
    const next = instantiateImportedBoard(readBoardExport(clean), '新月报');
    expect(next.dashboard.pivot).toEqual(o);
    expect(next.dashboard.id).not.toEqual('A');
    expect(() =>
      readBoardExport(clean.replace('completion', 'eval')),
    ).toThrow();
  });
});
describe('单据追踪', () => {
  const r = { entry: '1', org: '88', item: 'ab', source: '3' } as Line;
  it('同组织分录且物料一致才关联，组件领料可使用不同物料', () => {
    const child = { ...r, entry: '2', source: '1' };
    expect(verifyLinks([r], [child])).toEqual([child]);
    expect(() => verifyLinks([r], [{ ...child, org: '99' }])).toThrow();
    expect(() => verifyLinks([r], [{ ...child, item: '其他' }])).toThrow();
    expect(
      verifyLinks([r], [{ ...child, item: '原材料' }], false, true),
    ).toHaveLength(1);
    expect(() => verifyLinks([r, r], [child])).toThrow('重复');
    expect(verifyLinks([r], [{ ...r, entry: '3' }], true)).toHaveLength(1);
  });
  it('限制关联字段和分录内码，查询条件按字符串处理', () => {
    expect(traceKeys('FSource', ['1', '1', '4'])).toBe('FSource IN (1,4)');
    expect(() => traceKeys('FSource', ['1 OR 1'])).toThrow();
    expect(() => traceStep(paths.purchase[1], { form: '非标识' })).toThrow();
    expect(() =>
      traceStep(paths.sales[1], { source: paths.sales[1].fields.entry }),
    ).toThrow();
    expect(
      lookupFilter(
        { vendor: 'FSupplier.FNumber' },
        { by: 'vendor', value: "a'b", exact: true },
      ),
    ).toBe("(FSupplier.FNumber = 'a''b')");
  });
});
