import { fmt, group, key, sum } from '../insights/lines';
import { inventoryId, stockId } from './model';
import { type Inventory, type StockPoint, locationKey } from './inventory';
export type Mode = '可用量' | '补货' | '库龄' | '库存行数';
export const modes: Mode[] = ['可用量', '补货', '库龄', '库存行数'];
export const palettes: Record<Mode, [string, string, string, string]> = {
  可用量: ['数量一致', '独立限制吻合，待确认', '差额或异常', '未核实'],
  补货: ['无需补货', '建议补货', '缺货风险', '待核对'],
  库龄: ['未见呆滞', '库龄达到阈值', '存在呆滞', '资料不足'],
  库存行数: ['1 条', '2–4 条', '5 条及以上', '未提供'],
};
export const paints = ['#25c9af', '#f4ad49', '#fa6b65', '#7990ac'];
const rank = (codes: number[]) =>
  codes.includes(2) ? 2 : codes.includes(1) ? 1 : codes.includes(3) ? 3 : 0;
export function warehouseSlots(report: Inventory, wh: string, slow = 90) {
  const groups = new Map(report.byItem.map((g) => [g.id, g]));
  const order = new Intl.Collator('zh', { numeric: true });
  const pts = report.details
    .filter((s) => s.r.warehouse === wh)
    .sort((a, b) => order.compare(a.r.fid, b.r.fid));
  const by = group(
    pts,
    (s) => locationKey(s) ?? key('unmapped', inventoryId(s.r)),
  );
  let index = 0;
  return Array.from(by, ([id, points]) => {
    const mapped = !!locationKey(points[0]);
    const loc = points[0].loc;
    const zone = mapped ? loc?.zone || '未标区域' : '无坐标 · 示意区';
    const aisle = mapped ? loc!.aisle! : Math.floor(index / 32) + 1;
    const bay = mapped ? loc!.bay! : 1 + Math.floor((index % 32) / 4);
    const level = mapped ? loc!.level! : 1 + (index++ % 4);
    const row = key(zone, mapped, aisle);
    const items = Array.from(
      new Set(points.map((p) => groups.get(stockId(p.r))!)),
    );
    const codes: Record<Mode, number> = {
      可用量: rank(
        points.map((p) =>
          !p.issue ? 0 : p.status.startsWith('与独立') ? 1 : 2,
        ),
      ),
      补货: rank(
        items.map((g) =>
          g.plan.issues.length
            ? 3
            : g.plan.firstRisk
              ? 2
              : g.plan.suggestion
                ? 1
                : 0,
        ),
      ),
      库龄: rank(
        items.map((g) =>
          !g.flow || g.idleUnknown
            ? 3
            : g.idle
              ? 2
              : g.flow.layers.some((l) => (l.days ?? 0) >= slow)
                ? 1
                : 0,
        ),
      ),
      库存行数: points.length >= 5 ? 2 : points.length >= 2 ? 1 : 0,
    };
    return {
      id,
      zone,
      row,
      aisle,
      bay,
      level,
      mapped,
      points,
      items,
      codes,
      label: [zone, aisle + ' 巷', bay + ' 架', level + ' 层'].join(' / '),
    };
  }).sort(
    (a, b) =>
      Number(b.mapped) - Number(a.mapped) ||
      order.compare(a.zone, b.zone) ||
      a.aisle - b.aisle ||
      a.bay - b.bay ||
      a.level - b.level,
  );
}
export type Slot = ReturnType<typeof warehouseSlots>[number];
export function stockAmounts(points: StockPoint[]) {
  return Array.from(
    group(points, (p) => p.r.unit!),
    ([unit, values]) =>
      fmt(
        sum(values, (p) => p.r.qty!),
        6,
      ) +
      ' ' +
      unit,
  ).join(' · ');
}
// Compress sparse rack identifiers by rank. Never allocate a 3D array indexed by an untrusted rack identifier.
export function rackLayout(slots: Slot[]) {
  const aisles = [...new Set(slots.map((s) => s.row))];
  const bays = [...new Set(slots.map((s) => s.bay))].sort((a, b) => a - b);
  const levels = [...new Set(slots.map((s) => s.level))].sort((a, b) => a - b);
  const rank = (values: (string | number)[]) =>
    new Map(values.map((v, i) => [v, i]));
  const rowIx = rank(aisles),
    bayIx = rank(bays),
    levelIx = rank(levels);
  const maxRow = 6,
    maxBay = 10,
    maxLevel = 6;
  const positions = slots.map((slot) => {
    const row = rowIx.get(slot.row)!,
      b = bayIx.get(slot.bay)!,
      l = levelIx.get(slot.level)!;
    return {
      slot,
      x: b % maxBay,
      z: row % maxRow,
      y: l % maxLevel,
      page: key(
        Math.floor(row / maxRow),
        Math.floor(b / maxBay),
        Math.floor(l / maxLevel),
      ),
    };
  });
  return Array.from(group(positions, (p) => p.page).values());
}
export type Position = ReturnType<typeof rackLayout>[number][number];
