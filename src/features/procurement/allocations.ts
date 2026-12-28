import type { Used } from './evidence';
import { round, num, type Draft, type Workspace, type Row } from './model';

export type Distribution = {
  id: string;
  material: string;
  unit: string;
  original: number;
  limit: number;
  current: number;
  reserved: number;
  committed: number;
  pending: number;
  remaining: number;
  incompatible: boolean;
};
export function distributions(
  d: Draft,
  used: Used[],
  pool?: Pick<Workspace, 'drafts' | 'demand'>,
) {
  const totals = new Map<string, Distribution>();
  for (const r of d.rows) {
    const src = r.origin.split;
    if (!src) continue;
    if (!totals.has(src.id))
      totals.set(src.id, {
        id: src.id,
        material: src.material || r.material,
        unit: src.unit || r.unit,
        original: src.qty,
        limit: src.limit ?? src.qty,
        current: 0,
        reserved: 0,
        committed: 0,
        pending: 0,
        remaining: 0,
        incompatible: false,
      });
  }
  if (!totals.size) return totals;
  const occupied = new Set(used.map((u) => u.id));
  const pooled = new Set(
    pool?.demand.filter((v) => !v.closed).map((v) => v.row.id),
  );
  const addRow = (r: Row, field: 'current' | 'reserved') => {
    const src = r.origin.split;
    const v = totals.get(src?.id ?? r.id);
    if (!v) return;
    if (
      src &&
      (v.original !== src.qty ||
        (
          ['unit', 'material', 'spec', 'warehouse', 'owner', 'org'] as const
        ).some((k) => src[k] && src[k] !== r[k]))
    )
      v.incompatible = true;
    v.limit = Math.min(
      v.limit,
      src?.limit ?? Infinity,
      num(r.available) ?? Infinity,
    );
    v[field] = round(v[field] + (num(r.qty) ?? 0));
  };
  for (const r of d.rows) addRow(r, 'current');
  for (const entry of pool?.drafts ?? []) {
    if (entry.archived || entry.draft.id === d.id) continue;
    for (const r of entry.draft.rows)
      if (!occupied.has(r.id) && !pooled.has(r.id)) addRow(r, 'reserved');
  }
  for (const v of used) {
    const t = totals.get(v.origin.split?.id ?? v.id);
    if (t) {
      const field = v.pending ? 'pending' : 'committed';
      t[field] = round(t[field] + v.qty);
    }
  }
  for (const t of totals.values())
    t.remaining = round(
      Math.min(t.original, t.limit) -
        t.current -
        t.reserved -
        t.committed -
        t.pending,
    );
  return totals;
}
