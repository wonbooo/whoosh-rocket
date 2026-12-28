import { describe, it, expect } from 'vitest';
import { originStatus, scenarioSheets } from '@/features/scenarios/output';
import { aggregate } from '@/features/scenarios/aggregate';
import { summarizeBrief } from '@/features/scenarios/briefs';
import { demoRun } from '@/features/scenarios/demo';
import { sceneById, scenarios } from '@/features/scenarios/registry';
import {
  compareLedger,
  applicationGrid,
  suggestedMap,
  ledgerColumns,
  inspect,
  referenceTemplate,
  stockId,
} from '@/features/management/accuracy';
import {
  reportPage,
  reportRequest,
} from '@/features/management/standardReport';
import { collectPages } from '@/apis/kingdee/pagination';
import { excelBytes } from '@/features/office/files';
import { asGrid } from '@/features/office/workbooks';
const today = '2026-12-27';
function fixture(id = 'biz-purchase-tax') {
  const scene = sceneById(id)!;
  const run = demoRun({ id }, today);
  const grid = applicationGrid(scene, run);
  const indexes = Object.fromEntries(
    ledgerColumns(scene).map((x, i) => [x.key, i]),
  );
  const check = () =>
    compareLedger(scene, run, grid, suggestedMap(scene, grid), 0.005);
  return { scene, run, grid, indexes, check };
}
describe('业务场景全量核对', () => {
  it('每个场景可生成唯一的列模板，主键明确', () => {
    for (const scene of scenarios) {
      const keys = referenceTemplate(scene)[0].rows[0];
      expect(new Set(keys).size, scene.name).toBe(keys.length);
      expect(keys).toContain('组织内码');
      expect(keys).toContain('单号或编码');
    }
  });
  it('标准明细可重新读入，无差异与容差', async () => {
    const { scene, run, grid, indexes, check } = fixture();
    const file = await excelBytes([
      { name: '标准', rows: [grid.headers, ...grid.rows] },
    ]);
    const other = asGrid('标准', file);
    expect(
      compareLedger(scene, run, other, suggestedMap(scene, other), 0).complete,
    ).toBe(true);
    grid.rows[0][indexes.amount] = Number(grid.rows[0][indexes.amount]) + 0.004;
    expect(check().matches).toBe(grid.rows.length);
    grid.rows[0][indexes.amount] = Number(grid.rows[0][indexes.amount]) + 1;
    expect(check().diff[0].issue).toBe('数值差异');
  });
  it('核销金额沿用金额容差，数量的小数差异和带分隔符的不同批号保留', () => {
    const a = fixture('biz-ar-plan');
    for (const k of ['applied', 'unsettled']) {
      const i = a.indexes[k];
      expect(i).toBeDefined();
      a.run.rows[0].values[k] = 100;
      a.grid.rows[0][i] = 100.005;
    }
    expect(a.check().diff.some((d) => d.issue === '数值差异')).toBe(false);
    a.grid.rows[0][a.indexes.applied] = 100.006;
    expect(a.check().diff.some((d) => d.issue === '数值差异')).toBe(true);
    const b = fixture(stockId);
    b.run.rows[0].values.lot = '甲 · 001';
    b.grid.rows[0][b.indexes.lot] = '乙 · 001';
    b.grid.rows[1][b.indexes.qty] =
      Number(b.run.rows[1].values.qty) + 0.00000001;
    const issues = b.check().diff;
    expect(
      issues.some((d) => d.issue === '业务维度不符' && d.actual === '甲 · 001'),
    ).toBe(true);
    expect(
      issues.some((d) => d.issue === '数值差异' && Math.abs(d.delta!) < 1e-7),
    ).toBe(true);
  });
  it('区分漏单、重复和空值，币别及日期不能串用', () => {
    const { grid, indexes, check } = fixture();
    grid.rows.pop();
    grid.rows.push([...grid.rows[2]]);
    grid.rows[0][indexes.currency] = 'XXX';
    grid.rows[1][indexes.date] = '2024-06-03';
    grid.rows[3][indexes.amount] = '';
    grid.rows[4][indexes.org] = '外部组织';
    const r = check();
    expect(r.complete).toBe(false);
    expect(r.diff.map((d) => d.issue)).toEqual(
      expect.arrayContaining([
        '标准报表缺行',
        '应用缺行',
        '键重复，暂停合并',
        '业务维度不符',
        '数值缺失',
        '日期或期间不一致',
        '组织不一致',
      ]),
    );
  });
  it('库存限制需互相独立，缺字段不会推定为零', () => {
    const { grid, indexes, check, run, scene } = fixture(stockId);
    for (const row of run.rows)
      Object.assign(row.values, {
        qty: 16,
        locked: 4,
        available: 10,
        state: '可用',
      });
    grid.rows = applicationGrid(scene, run).rows;
    expect(check().stockConfirmed).toBe(0);
    for (const row of grid.rows)
      Object.assign(row, {
        [indexes.frozen]: 1,
        [indexes.testing]: 1,
        [indexes.other]: 0,
      });
    expect(check().stockConfirmed).toBe(run.rows.length);
    grid.rows[0][indexes.other] = 1;
    grid.rows[1][indexes.lot] = '新批次';
    expect(check().stockConfirmed).toBe(run.rows.length - 2);
  });
  it('审核状态码和名称按相同含义核对，待审、缺失不认作已审核', () => {
    const { grid, indexes, check } = fixture();
    grid.rows[0][indexes.audit] = 'C';
    expect(check().complete).toBe(true);
    grid.rows[0][indexes.audit] = 'B';
    grid.rows[1][indexes.audit] = '';
    expect(check().diff.filter((d) => d.issue === '单据状态不符')).toHaveLength(
      2,
    );
  });
  it('多来源缺行时抑制合并指标，明细和单一来源仍可查，错误不计作零', () => {
    const { scene, run } = fixture(
      scenarios.find((s) => s.sources.length > 1)!.id,
    );
    run.rows = run.rows.filter((r) => r.source !== scene.sources[0]);
    run.perSource[0].count = 0;
    expect(originStatus(scene, run).hold).toBe(true);
    expect(originStatus(scene, run, scene.sources[1]).hold).toBe(false);
    expect(
      summarizeBrief({ scene, run }).every(
        (x) => x.value == null && x.status.includes('来源缺行'),
      ),
    ).toBe(true);
    expect(
      summarizeBrief({ scene, run, failure: '读取失败' })[0],
    ).toMatchObject({ rows: null, value: null });
    const o = { group: scene.group, measure: 'metric' as const };
    const summary = aggregate(scene, run.rows, o);
    const rows = scenarioSheets(scene, run, summary, o);
    expect(rows[0].rows.find((x) => x[0] === '所选口径总计')![1]).toBeNull();
    expect(rows[1].rows.slice(1).every((x) => x[1] == null)).toBe(true);
    expect(rows[2].rows.length).toBe(summary.details.length + 1);
  });
  it('无来源与空数据分别处理', () => {
    const { scene, run } = fixture(
      scenarios.find((s) => s.sources.length > 1)!.id,
    );
    run.rows = run.rows.filter((r) => r.source !== scene.sources[0]);
    run.perSource[0].count = 0;
    expect(inspect(scene, run).state).toBe('来源缺行');
    run.rows = [];
    run.perSource.forEach((r) => (r.count = 0));
    expect(inspect(scene, run).state).toBe('未取到记录');
    run.perSource.pop();
    expect(inspect(scene, run).state).toBe('读取不完整');
  });
  it('标准报表解析只接受明细和可信总行数，条件限定到当前组织和期间', () => {
    const { scene, run } = fixture();
    const spec = {
      form: 'RPT_BOOK',
      scheme: '',
      org: 'FOrg',
      from: 'FStart',
      to: 'FEnd',
      columns: Object.fromEntries(
        ledgerColumns(scene).map((c) => [c.key, 'F' + c.key]),
      ),
    };
    expect(() => reportRequest(scene, run, spec)).toThrow('实际查询');
    expect(
      reportRequest(scene, { ...run, demo: false, org: '10' }, spec).params
        .Model,
    ).toEqual({ FOrg: { FID: 10 }, FStart: '2026-11-28', FEnd: today });
    expect(
      reportPage({ Result: { Rows: [{ a: '1', b: 2 }], RowCount: '1' } }, [
        'a',
        'b',
      ]),
    ).toEqual({ rows: [['1', 2]], total: 1 });
    expect(() => reportPage({ Rows: [] }, [])).toThrow();
    expect(() => reportPage({ Rows: [[2, 3]], RowCount: 1 }, ['a'])).toThrow();
  });
  it('短页继续探测，标记截断或重复时不使用不完整结果', async () => {
    const sizes: number[] = [];
    const x = await collectPages(
      async (start) => {
        sizes.push(start);
        return { rows: [1, 2, 3].slice(start, start + 2), truncated: false };
      },
      { pageSize: 5, maxRows: 3, verifyEnd: true, identity: String },
    );
    expect(x.exhausted).toBe(true);
    expect(sizes).toEqual([0, 2, 3]);
    await expect(
      collectPages(async () => ({ rows: [1], truncated: false }), {
        verifyEnd: true,
        identity: String,
      }),
    ).rejects.toThrow('重复分录');
  });
});
