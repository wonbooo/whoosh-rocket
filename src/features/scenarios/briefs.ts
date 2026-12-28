import type { Range } from '../insights/dates';
import type { Sheet } from '../office/files';
import { sceneById } from './registry';
import { detailKeys, labelOf } from './settings';
import type { Scenario } from './definition';
import { gridOf, originStatus, rangeText } from './output';
import type { Run } from './run';
import { aggregate, display, partitionOf } from './aggregate';

const packs = {
  report: [
    ['采购执行', 'purchase-tax order-transit inbound-gap mrb-stock'],
    ['销售履约', 'sales-book sales-fill outgoing returns'],
    ['渠道收支', 'shop-order shop-outgoing shop-ar shop-cash'],
    ['仓储流转', 'direct transfer-out transfer-in count-difference'],
    ['委外与质量', 'sub-progress sub-issue sub-plan qualify'],
    ['资金与核销', 'ar-plan ap-plan fund-flow fund-fees'],
    ['会计复核', 'ar-invoice ap-invoice ledger-check ledger-post'],
    ['商品运营', 'assortment launch product-storage retail'],
  ],
  alerts: [
    ['证照与档案', 'permit partner-contract certification report-dates'],
    ['价格与合同', 'pending-contract contracts price-expiry minimum-price'],
    ['库存与盘点', 'stock-check stock-sign count-difference transfer-out'],
    ['出库与退货', 'outgoing expiry-dispatch sales-return-gap tracking'],
    ['交付与质检', 'sub-progress sub-plan reject production-date'],
    ['收付差异', 'ap-estimate ar-received ap-actual ledger-check'],
    [
      '回传缺项',
      'platform-trade warehouse-trade ding-approval mobile-logistics',
    ],
  ],
  calendar: [
    ['交货安排', 'po-schedule sales-schedule'],
    ['收付款计划', 'ar-collection ap-terms po-advance sales-collection'],
    ['证照与合同', 'permit partner-contract certification report-dates'],
    ['价格与用料到期', 'price-expiry sales-price bom-expiry'],
  ],
} as const;
export type BriefMode = keyof typeof packs;
export function packsFor(mode: BriefMode) {
  return packs[mode].map(([name, ids]) => ({
    name,
    scenes: ids.split(' ').map((slug) => sceneById('biz-' + slug)!),
  }));
}
export interface BriefItem {
  scene: Scenario;
  run: Run;
  failure?: string;
}
export function briefItem(
  scene: Scenario,
  run: Run,
  mode: BriefMode,
  range: Range,
): BriefItem {
  if (mode === 'report') return { scene, run };
  const due = scene.check?.due ?? 'date';
  const rows = run.rows.filter((r) => {
    if (mode === 'alerts') return r.attention;
    const date = r.values[due];
    return typeof date === 'string' && date >= range.from && date <= range.to;
  });
  return { scene, run: { ...run, rows } };
}
export function summarizeBrief({ scene, run, failure }: BriefItem) {
  const status = failure || originStatus(scene, run).note;
  const parts = new Map<string, Run['rows']>();
  for (const r of run.rows) {
    const name = partitionOf(scene.metric, r);
    if (!parts.has(name)) parts.set(name, []);
    parts.get(name)!.push(r);
  }
  if (!parts.size) parts.set('', []);
  return Array.from(parts, ([unit, rows]) => {
    const { stats } = aggregate(scene, rows, {
      group: scene.group,
      measure: 'metric',
    });
    return {
      scope: rangeText(scene, run),
      name: scene.name,
      unit,
      metric:
        scene.metric.label + (scene.metric.kind === 'rate' ? '（%）' : ''),
      ...stats,
      status:
        status ||
        (!stats.rows
          ? '筛选后无匹配行'
          : stats.skipped
            ? '有未参与计算的行'
            : '已读取'),
      rows: failure ? null : stats.rows,
      docs: failure ? null : stats.docs,
      attention: failure ? null : stats.attention,
      skipped: failure ? null : stats.skipped,
      value: status ? null : stats.value,
      formatted: status ? '—' : display(stats.value, scene.metric),
    };
  });
}
export function briefSheets(
  items: BriefItem[],
  title: string,
  mode: BriefMode,
  range: Range,
): Sheet[] {
  const summary: Sheet = {
    name: '汇总',
    headerRow: 4,
    rows: [
      [title, items[0].run.demo ? '虚构示例' : '当前组织 ' + items[0].run.org],
      [
        mode === 'calendar' ? '日程范围' : '单据日期范围',
        range.from + ' 至 ' + range.to,
      ],
      [
        '范围说明',
        mode === 'alerts'
          ? '仅列需关注的行，快照按查询时点'
          : mode === 'calendar'
            ? '仅按指定期间的到期日或交货日列示'
            : '各业务独立统计，同一笔业务可在多个环节出现',
      ],
      [
        '场景',
        '查询范围',
        '指标',
        '计量口径',
        '指标值',
        '单据或档案',
        '记录数',
        '关注行数',
        '未计入指标',
        '来源情况',
      ],
      ...items
        .flatMap(summarizeBrief)
        .map((x) => [
          x.name,
          x.scope,
          x.metric,
          x.unit,
          x.value,
          x.docs,
          x.rows,
          x.attention,
          x.skipped,
          x.status,
        ]),
    ],
  };
  return [
    summary,
    ...items.map(({ scene, run, failure }) => {
      const g = gridOf(scene, run.rows);
      return {
        name: scene.name,
        headerRow: 2,
        rows: [
          [scene.purpose, failure || originStatus(scene, run).note],
          g.headers,
          ...g.rows,
        ],
      };
    }),
  ];
}
export function calendarEntries(items: BriefItem[]) {
  return items
    .flatMap(({ scene, run }) => {
      const date = scene.check?.due ?? 'date';
      const cols = detailKeys(scene);
      return run.rows.map((r) => ({
        day: String(r.values[date]),
        scene,
        bill: r.values.bill,
        row: r,
        field: labelOf(scene, date),
        title:
          ['name', 'supplier', 'customer', 'item', 'parent']
            .filter((k) => cols.includes(k) && r.values[k])
            .map((k) => r.values[k])
            .join(' · ') || String(r.values.form),
      }));
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}
