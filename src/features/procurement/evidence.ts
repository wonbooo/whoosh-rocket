import type { OrderBatch } from '../orders/batches';
import { orderDate } from '../orders/types';
import { businessDay } from '@/lib/businessDate';
import {
  dayText,
  round,
  type Scenario,
  type Row,
  type Offer,
  type Origin,
  type Demand,
} from './model';
import type { PriceSample } from './pricing';

export type Master =
  | 'material'
  | 'supplier'
  | 'warehouse'
  | 'buyer'
  | 'owner'
  | 'keeper'
  | 'department'
  | 'unit'
  | 'org'
  | 'destination'
  | 'currency';
export type Profile = {
  code: string;
  name: string;
  spec?: string;
  unit?: string;
  buyUnit?: string;
  priceUnit?: string;
  subUnit?: string;
  warehouse?: string;
  buyer?: string;
  department?: string;
  group?: string;
  minimum?: number;
  safety?: number;
  barcode?: string;
  canBuy?: boolean;
  short?: string;
  license?: string;
  contract?: string;
  active: boolean;
  type?: string;
};
export type Stock = {
  id: string;
  org: string;
  owner: string;
  warehouse: string;
  material: string;
  unit: string;
  spec: string;
  qty: number;
  locked: number;
  available: number;
  state: string;
};
export type Purchase = PriceSample & {
  owner?: string;
  receiveOrg?: string;
  id: string;
  entry: string;
  org: string;
  buyer: string;
  warehouse: string;
  name: string;
  department: string;
  due: string;
  tax?: number;
  gross?: number;
  received: number;
  stocked: number;
  returned: number;
  pending: number;
  active: boolean;
  approved: boolean;
  priceUnit: string;
  changed: string;
};
export type Vendor = {
  supplier: string;
  status: string;
  eligible: boolean;
  quality?: number;
  onTime?: number;
  alerts: string[];
};
export type SourceQty = {
  ref: string;
  entry: string;
  material: string;
  unit: string;
  open: number;
  due?: string;
  warehouse?: string;
};
export type Evidence = {
  rules?: import('../supply/records').Rule[];
  defects?: { supplier: string; material: string; count: number }[];
  day: string;
  org: string;
  at: string;
  masters: Partial<Record<Master, Profile[]>>;
  purchases: Purchase[];
  stock: Stock[];
  offers: Offer[];
  vendors: Vendor[];
  sources: SourceQty[];
  missing: string[];
  forms: string[];
  history: PriceSample[];
  types?: { code: string; name: string }[];
  claims?: string[];
  team?: { id: string; summary: string; count: number; pending: boolean }[];
};
export const emptyEvidence = (day: string, org = ''): Evidence => ({
  day,
  org,
  at: '',
  masters: {},
  purchases: [],
  stock: [],
  offers: [],
  vendors: [],
  sources: [],
  missing: [],
  forms: [],
  history: [],
});
export function stockBalance(
  r: Row,
  stock: Stock[],
  purchases: Purchase[],
  org: string,
  day = businessDay(),
  missing: string[] = [],
) {
  const incomplete = missing.some((v) => v.startsWith('采购在途'));
  const stockMissing = missing.some((v) => v.startsWith('即时库存'));
  const all = (stockMissing ? [] : stock).filter(
    (t) =>
      t.material === r.material &&
      t.org === org &&
      t.unit === r.unit &&
      (t.spec === r.spec || !r.spec) &&
      r.warehouse &&
      t.warehouse === r.warehouse &&
      (!r.owner || t.owner === r.owner),
  );
  const restricted = all.some((t) =>
    /^(冻结|待检|不合格|禁用|不可用|隔离|报废)/.test(t.state),
  );
  const conflict = all.some(
    (t) =>
      ![t.qty, t.locked, t.available].every(Number.isFinite) ||
      Math.abs(round(t.qty - t.locked - t.available)) > 0.000001 ||
      t.locked < 0 ||
      t.available < 0 ||
      t.qty < 0,
  );
  const distinct = new Set(
    all.map((t) => JSON.stringify([t.owner, t.spec, t.state])),
  );
  const issue = !all.length
    ? '未取得同仓同单位的库存'
    : conflict
      ? '来源可用与基本库存减预留不一致'
      : distinct.size !== 1
        ? '货主、规格或库存状态不唯一'
        : !all[0].state
          ? '库存状态缺失'
          : restricted
            ? '库存状态受限'
            : '';
  const sum = (k: 'qty' | 'locked' | 'available') =>
    all.length ? round(all.reduce((n, t) => n + t[k], 0)) : undefined;
  const candidates = purchases.filter(
    (t) =>
      t.org === org &&
      t.active &&
      t.pending > 0 &&
      t.material === r.material &&
      r.unit === t.unit &&
      (!r.spec || r.spec === t.spec),
  );
  const owners = new Set(all.map((t) => t.owner));
  const belongs = (t: Purchase) =>
    (!t.receiveOrg || t.receiveOrg === org) &&
    (r.owner
      ? t.owner === r.owner
      : owners.size <= 1 && (!t.owner || owners.has(t.owner)));
  const uncertain = candidates.filter(
    (t) =>
      t.approved &&
      t.due > day &&
      t.warehouse === r.warehouse &&
      ((!t.owner && (!!r.owner || owners.size > 1)) ||
        (!r.owner && owners.size > 1) ||
        t.receiveOrg === ''),
  );
  const confirmed = candidates.filter(
    (t) =>
      belongs(t) &&
      t.receiveOrg !== '' &&
      t.approved &&
      t.due &&
      t.due > day &&
      r.warehouse &&
      t.warehouse === r.warehouse,
  );
  const open = confirmed.filter((t) => t.due <= dayText(r.due));
  const unknown = incomplete || uncertain.length > 0;
  const horizon =
    !unknown && r.origin.horizon
      ? round(
          confirmed.reduce(
            (n, t) => (t.due <= r.origin.horizon! ? n + t.pending : n),
            0,
          ),
        )
      : undefined;
  const transit = unknown
    ? undefined
    : round(open.reduce((n, t) => n + t.pending, 0));
  const available = issue ? undefined : sum('available');
  return {
    qty: sum('qty'),
    locked: sum('locked'),
    reported: sum('available'),
    available,
    issue,
    state: all[0]?.state,
    transit,
    horizon,
    expected:
      available == null || transit == null
        ? undefined
        : round(available + transit),
    unknown,
    stockMissing,
    uncertain,
    open,
    message: stockMissing
      ? '即时库存未取全'
      : incomplete
        ? '在途未取全'
        : uncertain.length
          ? '在途货主或收货组织待核'
          : issue,
    other: candidates.length - open.length,
  };
}
export function sourceId(o: Origin) {
  if (o.group) return o.group;
  if (o.ref && o.entry && ['生产', '销售', '委外', '售后'].includes(o.kind))
    return JSON.stringify([o.kind, o.ref, o.entry]);
  return '';
}
export function allocationKey(scene: Scenario, r: Row) {
  const fixed = sourceId(r.origin);
  if (fixed) return fixed;
  if (!r.ref || !r.entry) return '';
  const kind =
    scene === 'sales'
      ? '销售'
      : scene === 'production'
        ? '生产'
        : scene === 'extra'
          ? '委外'
          : scene === 'reship'
            ? '售后'
            : '';
  return kind ? JSON.stringify([kind, r.ref, r.entry]) : '';
}
export type Used = {
  detail?: Row;
  erpCurrency?: string;
  source?: string;
  demand?: string;
  origin: Origin;
  qty: number;
  draft: string;
  date: string;
  batch: string;
  bill: string;
  id: string;
  pending: boolean;
  kind: OrderBatch['kind'];
  verified: boolean;
  material: string;
  unit: string;
  supplier: string;
  warehouse: string;
  due: string;
  item: string;
  line: number;
};
export function committed(batches: OrderBatch[], skip?: string) {
  const used: Used[] = [];
  for (const b of batches) {
    if (b.id === skip) continue;
    for (const item of b.items) {
      if (
        item.stage === 'new' &&
        (item.status === 'failed' || item.status === 'replanned')
      )
        continue;
      const pending =
        item.stage === 'new' ||
        !item.verified ||
        item.status === 'unknown' ||
        item.status === 'sending';
      for (const line of item.lines) {
        const sources = b.center?.sources[line.sourceRow - 1];
        const details = sources?.map((i) => b.center!.draft.rows[i]) ?? [
          undefined,
        ];
        for (const detail of details)
          used.push({
            source:
              b.center && detail
                ? allocationKey(b.center.draft.scenario, detail)
                : undefined,
            detail,
            erpCurrency:
              b.center?.currencies.find((c) => c.currency === detail?.currency)
                ?.erp || detail?.currency,
            demand: detail?.demand,
            draft: b.center?.draft.id ?? '',
            date: b.documentDate,
            origin: detail?.origin ?? {
              kind: '历史批次',
              file: b.filename,
              sheet: b.sheet,
              row: line.sourceRow,
            },
            qty: detail ? Number(detail.qty) : line.qty,
            batch: b.id,
            bill: item.bills[0]?.billNo ?? '',
            id: detail?.id ?? line.id,
            pending,
            kind: b.kind,
            verified: !pending,
            material: line.materialNumber,
            unit: line.unit,
            supplier: line.supplier,
            warehouse: line.warehouse,
            due: dayText(orderDate(line)),
            item: item.id,
            line: line.sourceRow,
          });
      }
    }
  }
  return used;
}
type SavedDraft = { archived: boolean; draft: { id: string; rows: Row[] } };
export function demandLedger(used: Used[], drafts: SavedDraft[], ignore = '') {
  const records = new Map<string, Used[]>(),
    reservedByDemand = new Map<string, number>();
  const occupied = new Set<string>();
  for (const u of used) {
    if (!u.demand) continue;
    const list = records.get(u.demand) ?? [];
    list.push(u);
    records.set(u.demand, list);
    occupied.add(u.id);
  }
  for (const entry of drafts) {
    if (entry.archived || entry.draft.id === ignore) continue;
    for (const r of entry.draft.rows) {
      if (!r.demand || occupied.has(r.id)) continue;
      const q = Number(r.qty);
      if (q > 0 && Number.isFinite(q))
        reservedByDemand.set(
          r.demand,
          round((reservedByDemand.get(r.demand) ?? 0) + q),
        );
    }
  }
  return (d: Demand) => {
    const committed = records.get(d.id) ?? [];
    const sum = (list: Used[]) => round(list.reduce((n, t) => n + t.qty, 0));
    const submitted = sum(committed.filter((u) => !u.pending)),
      pending = sum(committed.filter((u) => u.pending));
    const reserved = reservedByDemand.get(d.id) ?? 0;
    return {
      submitted,
      pending,
      reserved,
      open: round(Number(d.row.qty) - submitted - pending - reserved),
      committed,
    };
  };
}
export function demandStatus(
  d: Demand,
  used: Used[],
  drafts: SavedDraft[],
  ignore = '',
) {
  return demandLedger(used, drafts, ignore)(d);
}
