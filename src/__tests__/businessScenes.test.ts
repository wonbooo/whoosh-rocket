import { describe, it, expect } from 'vitest';
import {
  workflows,
  workflowsFor,
  workflowLink,
  findWorkflows,
  workflowTeams,
} from '@/features/scenarios/flows';
import { readFileSync } from 'node:fs';
import { labelOf } from '@/features/scenarios/settings';
import { scenarios, sceneById, inSection } from '@/features/scenarios/registry';
import {
  sectionIds,
  sectionPath,
  scenarioPath,
} from '@/features/scenarios/sections';
import { sources, sourceIds } from '@/features/scenarios/sources';
import {
  scenarioSchema,
  dimensions,
  sceneRange,
  detailKeys,
  fieldOf,
} from '@/features/scenarios/settings';
import { demoRun } from '@/features/scenarios/demo';
import { gridOf, scenarioSheets } from '@/features/scenarios/output';
import { aggregate } from '@/features/scenarios/aggregate';
import { assess } from '@/features/scenarios/rows';
import { type Values } from '@/features/scenarios/definition';
import { scenePivot, sceneGrid } from '@/features/scenarios/pivot';
import {
  briefItem,
  briefSheets,
  calendarEntries,
  packsFor,
} from '@/features/scenarios/briefs';
import { findScenes } from '@/features/scenarios/find';
import { navigation } from '@/features/office/routes';
import { makePivot } from '@/features/office/pivot';
import {
  ALL_TEMPLATES,
  instantiateTemplate,
  instantiateImportedBoard,
} from '@/features/analysis/templates';
import { readBoardExport, boardExport } from '@/features/analysis/normalize';
import { FORM_OPTIONS } from '@/features/analysis/forms';
import {
  verifyCount,
  verifyTax,
  verifyStock,
  stageCheck,
  expires,
  deliveryCheck,
} from '@/features/scenarios/reviews';
const day = '2026-05-01';
const scene = (id: string) => sceneById('biz-' + id)!;

describe('业务场景目录', () => {
  it('导航、表单、模板都有可达入口', () => {
    expect(sectionIds.length).toBeGreaterThanOrEqual(19);
    expect(scenarios.length).toBeGreaterThanOrEqual(181);
    expect(new Set(scenarios.map((s) => s.name)).size).toBe(scenarios.length);
    expect(new Set(FORM_OPTIONS.map((f) => f.id.toLowerCase())).size).toBe(
      FORM_OPTIONS.length,
    );
    expect(
      new Set(sourceIds.map((id) => sources[id].form)).size,
    ).toBeGreaterThanOrEqual(64);
    for (const id of sourceIds) {
      expect(
        FORM_OPTIONS.some((x) => x.id === sources[id].form),
        id,
      ).toBe(true);
      expect(
        scenarios.some((s) => s.sources.includes(id)),
        id,
      ).toBe(true);
    }
    for (const id of sectionIds) {
      expect(navigation.some((x) => x.to === sectionPath(id))).toBe(true);
      expect(inSection(id).length).toBeGreaterThanOrEqual(3);
    }
  });
  it('流程入口涵盖全部主题和场景，顺序链接与侧栏可互相定位', () => {
    expect(workflows).toHaveLength(34);
    expect(new Set(workflows.map((x) => x.id)).size).toBe(workflows.length);
    for (const f of workflows) {
      expect(f.steps.length).toBeGreaterThan(2);
      expect(new Set(f.steps).size).toBe(f.steps.length);
      expect(findWorkflows(f.team, f.title)).toContain(f);
      expect(workflowTeams).toContain(f.team);
      for (const [i, s] of f.steps.entries()) {
        expect(s?.id, f.id).toBeTruthy();
        expect(workflowLink(f, i)).toBe(scenarioPath(s) + '&flow=' + f.id);
      }
    }
    expect(findWorkflows('财务', '采购入库到付款')).toEqual([]);
    expect(findWorkflows('', 'AP_PAYBILL').length).toBeGreaterThan(0);
    const guide = readFileSync('docs/business-scenes.md', 'utf8');
    for (const s of scenarios) {
      expect(workflowsFor(s).length, s.name).toBeGreaterThan(0);
      expect(s.check, s.name).toBeDefined();
      expect(guide).toContain(
        '**' +
          s.name +
          '** · ' +
          s.sources.map((i) => sources[i].label).join('、') +
          ' · ' +
          s.metric.label,
      );
      const labels = dimensions(s).map((k) => labelOf(s, k));
      expect(new Set(labels).size, s.id).toBe(labels.length);
    }
  });
  it('保存的图表和表格设置可从配置往返，不接收查询内容', () => {
    const s = scene('fund-flow');
    const { dashboard, datasets } = instantiateTemplate(
      ALL_TEMPLATES.find((x) => x.id === s.id)!,
    );
    const style = {
      palette: 'citrus',
      finish: 'sketch',
      animation: false,
      labels: true,
      grid: false,
    };
    const view = scenarioSchema.parse({
      id: s.id,
      period: 'next7',
      group: 'month',
      only: true,
      chart: 'area',
      table: 's2',
      style,
    });
    dashboard.scenario = view;
    const packed = JSON.stringify(boardExport(dashboard, datasets));
    const imported = instantiateImportedBoard(
      readBoardExport(packed),
      '场景副本',
    ).dashboard.scenario;
    expect(imported).toEqual(view);
    expect(imported?.style).not.toBe(view.style);
    for (const extra of [
      { style: { ...style, html: 'x' } },
      { style: { ...style, finish: 'x' } },
      { exact: '单号' },
      { search: '搜索词' },
      { partition: 'USD' },
      { table: 'script' },
    ])
      expect(scenarioSchema.safeParse({ ...view, ...extra }).success).toBe(
        false,
      );
  });
  it('示例单据的单头字段在所有分录中保持一致', () => {
    for (const s of scenarios) {
      const rows = demoRun({ id: s.id }, day).rows;
      const seen = new Map<string, string>();
      for (const r of rows) {
        const head = [
          'supplier',
          'customer',
          'currency',
          'shop',
          'billDate',
          'businessType',
          'closed',
        ].map((k) => r.values[k]);
        const json = JSON.stringify(head);
        if (seen.has(r.doc)) expect(json, s.name).toBe(seen.get(r.doc));
        else seen.set(r.doc, json);
      }
    }
  });
  it('分组及搜索结果变化时保留用户选择的原币，不跳到其他币种', () => {
    const s = scene('fund-flow'),
      run = demoRun({ id: s.id }, day);
    const o = { group: 'form', measure: 'metric' as const, partition: 'USD' };
    const raw = run.rows.filter((r) => r.values.currency === 'USD');
    expect(raw.length).toBeGreaterThan(0);
    const total = raw.reduce((t, r) => t + Number(r.values.calculated), 0);
    for (const group of ['month', 'date', 'form', 'bill']) {
      const a = aggregate(s, run.rows, { ...o, group });
      expect(a.stats.value).toBeCloseTo(total);
      expect(a.groups.reduce((t, g) => t + (g.value ?? 0), 0)).toBeCloseTo(
        total,
      );
      expect(a.visible).toEqual(raw);
      expect(scenarioSheets(s, run, a, { ...o, group })[2].rows.length).toBe(
        raw.length + 1,
      );
    }
    const empty = aggregate(s, run.rows, { ...o, search: 'CNY' });
    expect(empty.unit).toBe('USD');
    expect(empty.stats.value).toBe(null);
    expect(empty.matches).toBeGreaterThan(0);
  });
  for (const id of sectionIds)
    it(id + ' 每个模板能独立导入、试算、导出和透视', () => {
      for (const s of inSection(id)) {
        const t = ALL_TEMPLATES.find((x) => x.id === s.id)!;
        expect(t.scenario?.id).toBe(s.id);
        const { dashboard, datasets } = instantiateTemplate(t);
        expect(dashboard.scenario).not.toBe(t.scenario);
        const exported = JSON.stringify(boardExport(dashboard, datasets));
        expect(exported).not.toContain('示例-');
        const copy = instantiateImportedBoard(
          readBoardExport(exported),
          '演示副本',
        );
        expect(copy.dashboard.scenario).toEqual(dashboard.scenario);
        expect(copy.dashboard.scenario).not.toBe(dashboard.scenario);
        expect(scenarioPath(s)).toContain('?scene=' + s.id);
        const run = demoRun({ id: s.id }, day);
        const by = { measure: 'metric' as const, group: s.group };
        const summary = aggregate(s, run.rows, by);
        expect(summary.stats.rows, s.id).toBeGreaterThan(0);
        expect(Number.isFinite(summary.stats.value), s.id).toBe(true);
        expect(summary.groups.reduce((n, x) => n + x.rows, 0)).toBe(
          summary.stats.rows,
        );
        expect(run.demo).toBe(true);
        expect(new Set(run.rows.map((r) => r.key)).size).toBe(run.rows.length);
        for (const key of detailKeys(s))
          expect(fieldOf(s, key), s.id + ' ' + key).toBeDefined();
        for (const group of dimensions(s))
          expect(scenarioSchema.safeParse({ id: s.id, group }).success).toBe(
            true,
          );
        const g = gridOf(s, run.rows);
        expect(new Set(g.headers).size, s.id).toBe(g.headers.length);
        const drill = aggregate(s, run.rows, {
          ...by,
          category: summary.groups[0].name,
        });
        expect(drill.details.length, s.id).toBe(summary.groups[0].rows);
        const sheets = scenarioSheets(s, run, drill, by);
        expect(sheets[2].rows.length).toBe(drill.details.length + 1);
        expect(sheets[2].name).toContain('虚构示例');
        const { grid } = sceneGrid(run);
        const pivot = scenePivot(run.options);
        expect(() => makePivot(grid, pivot), s.id).not.toThrow();
      }
    });
  it('拒绝伪造标识、查询表达式、不支持的分组、跨年过长和非法日期', () => {
    const id = scene('sales-book').id;
    for (const extra of [
      { id: 'constructor' },
      { query: 'any' },
      { group: 'amount' },
      { group: '__proto__' },
      { period: 'custom', start: '2025-02-29', end: '2025-03-01' },
      { period: 'custom', start: '2025-01-01', end: '2026-03-01' },
      { period: 'custom' },
      { horizon: 0 },
      { horizon: 366 },
      { rows: [] },
    ])
      expect(scenarioSchema.safeParse({ id, ...extra }).success).toBe(false);
    expect(sceneRange({ id, period: 'next7' }, day)).toEqual({
      from: day,
      to: '2026-05-07',
    });
    expect(sceneRange({ id, period: 'week' }, day)).toEqual({
      from: '2026-04-25',
      to: day,
    });
  });
  it('提问在本机优先匹配专用场景', () => {
    for (const [q, id] of [
      ['哪些食品生产许可证到期', 'permit'],
      ['有借贷不平衡的凭证吗', 'ledger-check'],
      ['本月资金净流入是多少', 'fund-flow'],
      ['销售分批发货', 'sales-schedule'],
      ['查看库存盘点差异', 'count-difference'],
    ])
      expect(findScenes(q)[0]?.id, q).toBe('biz-' + id);
    expect(findScenes('')).toEqual([]);
  });
  it('报表、预警和日历组合都可生成，空结果不误记为失败', () => {
    const range = { from: '2026-05-01', to: '2026-05-31' };
    for (const mode of ['report', 'alerts', 'calendar'] as const) {
      for (const pack of packsFor(mode)) {
        const items = pack.scenes.map((s) =>
          briefItem(
            s,
            demoRun(
              { id: s.id, period: 'custom', start: range.from, end: range.to },
              day,
            ),
            mode,
            range,
          ),
        );
        expect(briefSheets(items, pack.name, mode, range).length).toBe(
          items.length + 1,
        );
        if (mode === 'alerts')
          expect(items.every((i) => i.run.rows.every((r) => r.attention))).toBe(
            true,
          );
        if (mode === 'calendar') {
          const rows = calendarEntries(items);
          expect(rows.length, pack.name).toBeGreaterThan(0);
          expect(
            rows.every((x) => x.day >= range.from && x.day <= range.to),
          ).toBe(true);
        }
      }
    }
  });
});

describe('计算与核对口径', () => {
  function model(id: string, values: Values[]) {
    const s = scene(id);
    return {
      s,
      rows: values.map((v, i) =>
        assess(
          s,
          s.sources[i % s.sources.length],
          String(v.bill ?? i),
          String(i),
          v,
          day,
          30,
        ),
      ),
    };
  }
  it('合格率按同单位有效数量的合计求比，分母无效不当作零', () => {
    const { s, rows } = model('qualify', [
      {
        supplier: '甲',
        unit: '件',
        bill: '1',
        good: 90,
        bad: 10,
        inspected: 100,
      },
      { supplier: '甲', unit: '件', bill: '1', good: 0, bad: 1, inspected: 1 },
      { supplier: '乙', unit: '件', good: 10, inspected: 0 },
      { supplier: '乙', unit: '箱', good: 1, inspected: 2, bad: 1 },
      { supplier: '乙', good: 1, inspected: 3, bad: 2 },
    ]);
    const o = { group: 'supplier', measure: 'metric' as const };
    const view = aggregate(s, rows, o);
    expect(view.stats.value).toBeCloseTo(9000 / 101);
    expect(view.stats).toMatchObject({ skipped: 1, docs: 2, rows: 3 });
    expect(view.groups.find((g) => g.name === '乙')?.value).toBeNull();
    expect(aggregate(s, rows, { ...o, partition: '箱' }).stats.value).toBe(50);
    expect(
      aggregate(s, rows, { ...o, partition: '缺少计量口径' }).stats.value,
    ).toBeNull();
    expect(aggregate(s, rows, { ...o, measure: 'documents' }).stats.value).toBe(
      4,
    );
  });
  it('四种收退款正确确定方向，排除反向异常，隔离币种和账簿', () => {
    const { s, rows } = model(
      'fund-flow',
      [100, 20, 90, 40, -3, 15].map((amount, i) => ({
        amount,
        currency: i === 5 ? 'EUR' : 'CNY',
      })),
    );
    const o = { group: 'form', measure: 'metric' as const };
    expect(aggregate(s, rows, o).stats).toMatchObject({
      value: 30,
      skipped: 1,
      attention: 1,
    });
    expect(aggregate(s, rows, { ...o, partition: 'EUR' }).stats.value).toBe(
      -15,
    );
    const gl = model('ledger-net', [
      { book: '一', currency: 'CNY', debitLine: 100, creditLine: 20 },
      { book: '二', currency: 'CNY', debitLine: 0, creditLine: 35 },
    ]);
    expect(
      aggregate(gl.s, gl.rows, { ...o, partition: '二 / CNY' }).stats.value,
    ).toBe(-35);
  });
  it('空值、零、税额、实盘、退货和来源可用量分别处理', () => {
    const source = 'purchase';
    const run = (check: typeof verifyTax, v: Values) =>
      check.run(v, day, 7, source);
    expect(
      run(verifyTax, { amount: 0.3, net: 0.1, taxAmount: 0.2 }),
    ).toMatchObject({ attention: false, calculated: 0 });
    expect(run(verifyTax, { amount: 12, net: 12 }).attention).toBe(true);
    expect(
      run(verifyCount, { actual: 18, book: 20, gain: 0, loss: 2 }).calculated,
    ).toBe(-2);
    expect(
      run(verifyCount, { actual: 18, book: 20, gain: 1, loss: 3 }).status,
    ).toBe('盈亏量待核');
    expect(
      run(verifyStock, { qty: 30, locked: 4, available: 30 }),
    ).toMatchObject({ attention: true, calculated: -4 });
    expect(
      run(deliveryCheck, { qty: 10, out: 9, balance: 1, returned: 2 }).status,
    ).toContain('退货');
    expect(
      run(stageCheck, { stage: '7', balance: 10, due: '2026-04-01' }).status,
    ).toContain('已结案');
    expect(run(expires(), { until: '2026-05-08' }).status).toBe('即将到期');
    expect(run(expires(), { until: '2026-05-09' }).attention).toBe(false);
    expect(run(expires(), { until: day }).status).toBe('今日到期');
  });
});
