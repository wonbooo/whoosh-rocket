import { it, describe, expect } from 'vitest';
import { demoBook } from '../features/operations/demo';
import {
  inventoryReport,
  planDefaults,
} from '../features/operations/inventory';
import {
  forecastDefaults,
  forecast,
  orderDemand,
  demandModes,
  forecastSheets,
} from '../features/management/planning';
import {
  vendorExample,
  summarizeVendors,
} from '../features/management/vendors';
import { move } from '../features/insights/dates';
import type { ScoreRow } from '../features/supplier/scorecard';
const day = '2026-12-27';
const stock = () =>
  inventoryReport(demoBook('replenishment', day), planDefaults).byItem[0];
const config = () => forecastDefaults(stock());
describe('补货计划', () => {
  it('默认沿用基础口径，新增需求在跨年窗口中去重，支持明确的独立增量', () => {
    const g = stock(),
      o = config(),
      base = forecast(g, day, o);
    expect(base.suggested).toBe(g.plan.suggestion);
    const demand = [{ ref: 'o', due: move(day, 8), qty: 100 }];
    const use = forecast(g, day, {
      ...o,
      demand,
      season: 150,
      holiday: 2,
      buffer: 3,
    });
    expect(use.timeline).toHaveLength(g.plan.period + 5);
    expect(use.timeline[7].need).toBe(100);
    expect(use.eta).toBe('2027-01-11');
    expect(
      forecast(g, day, { ...o, demand, mode: demandModes[1] }).timeline[7].need,
    ).toBeCloseTo(100 + 8 * g.plan.daily!);
  });
  it('到货当日先收货，晚到的大额在途不得抵消此前的缺口', () => {
    const g = stock();
    g.incoming = [{ ...g.r, qty: 500, due: move(day, 4) }];
    const f = forecast(g, day, {
      ...config(),
      demand: [{ ref: 'SO', due: move(day, 3), qty: 150 }],
    });
    expect(f.firstRisk).toBe(move(day, 3));
    expect(f.timeline[3].remaining).toBe(g.plan.free! + 500 - 150);
    expect(f.timeline.at(-1)?.missing).toBe(0);
    expect(f.beforeArrival).toBe(150 - g.plan.free!);
    expect(f.regular).toBe(0);
    expect(f.urgent).toBe(f.beforeArrival + g.plan.safety!);
    expect(f.left).toBe(f.urgent);
    expect(Math.max(...f.timeline.map((t) => t.uncovered))).toBe(f.left);
    expect(f.timeline.at(-1)?.uncovered).toBe(0);
    expect(f.suggested % g.plan.pack!).toBe(0);
    expect(f.suggested).toBeGreaterThanOrEqual(
      150 - g.plan.free! + g.plan.safety!,
    );
  });
  it('库存、在途、销售未分配和人工调整边界', () => {
    const rows = inventoryReport(
      demoBook('replenishment', day),
      planDefaults,
    ).byItem;
    const o = config(),
      g = rows[0];
    expect(() =>
      forecast(rows[1], day, { ...o, quantity: 120, reason: '临时' }),
    ).toThrow('核对');
    expect(() => forecast(g, day, { ...o, holiday: 90 })).toThrow('核对在途');
    expect(() =>
      forecast(g, day, { ...o, quantity: 101, reason: '人工' }),
    ).toThrow('包装');
    expect(() => forecast(g, day, { ...o, quantity: 120 })).toThrow('理由');
    const row = {
      ...g.r,
      entry: '1',
      bill: 'SO1',
      due: move(day, 6),
      balance: 2,
    };
    const list = orderDemand(
      g,
      [row, { ...row, unit: '其他' }, { ...row, org: '2' }],
      day,
    );
    expect(list).toEqual([{ ref: 'SO1 / 1', due: row.due, qty: 0, max: 2 }]);
    expect(() =>
      forecast(g, day, { ...o, demand: [{ ...list[0], qty: 3 }] }),
    ).toThrow('未交');
    expect(() =>
      forecast(g, day, { ...o, demand: [...list, ...list] }),
    ).toThrow('重复');
  });
  it('预算只提示超支，资质及履约质量缺失时无法被选为首选', () => {
    const g = stock(),
      o = { ...config(), quantity: 120, reason: '打样', budget: 20 };
    const events = vendorExample(day).map((v) => ({
      ...v,
      item: g.r.item!,
      spec: g.r.spec!,
      unit: g.r.unit!,
    }));
    const profiles = summarizeVendors(events, day);
    const f = forecast(g, day, o, profiles);
    expect(f.quantity).toBe(120);
    expect(f.excess).toBeCloseTo(120 * g.policy!.cost! - 20);
    expect(f.best).toBeUndefined();
    expect(f.candidates[0].issues).toContain('超预算');
    const scores = new Map(
      profiles.map((p) => [
        p.code,
        {
          timeliness: 1,
          quality: p.code === 'DEMO-01' ? 0.8 : 1,
          score: 91,
        } as ScoreRow,
      ]),
    );
    const late = forecast(
      g,
      day,
      { ...o, budget: 5000 },
      summarizeVendors(events, day, scores),
    );
    expect(late.best).toBeUndefined();
    expect(
      late.candidates.find((v) => v.v.vendor === 'DEMO-02')!.issues,
    ).toContain('晚于首次安全缺口');
    const valid = forecast(
      g,
      day,
      { ...o, budget: 5000 },
      summarizeVendors(
        events.map((v) => ({ ...v, lead: 1 })),
        day,
        scores,
      ),
    );
    expect(valid.best?.v.vendor).toBe('DEMO-02');
    expect(forecastSheets(g, day, o, f, '示例')[0].rows.flat()).toContain(
      '打样',
    );
  });
});
