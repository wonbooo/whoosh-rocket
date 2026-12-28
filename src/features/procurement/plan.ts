import {
  fields,
  fieldKeys,
  num,
  round,
  scenarios,
  splitDate,
  type Draft,
  type Field,
  type Row,
} from './model';
import { calcPrice } from './pricing';

export function requiredFields(scene: Draft['scenario']): Field[] {
  const [, kind] = scenarios[scene];
  const result: Field[] = [
    'org',
    'supplier',
    'department',
    'currency',
    'priority',
  ];
  if (kind === 'packaging') result.push('owner', 'ownerType');
  if (kind !== 'request' && kind !== 'aftersale') result.push('buyer');
  if (splitDate(scene)) result.push('due');
  if (!kind) result.push('ref', 'warehouse', 'destination');
  return result;
}
export function partition(d: Draft, rows = d.rows) {
  const by = [
    ...new Set([...requiredFields(d.scenario), ...d.grouping.fields]),
  ];
  const limit = d.grouping.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    throw new Error('每单明细上限应在 1–200 之间');
  const groups = new Map<string, Map<string, Row[]>>();
  const ids = new Set<string>();
  for (const r of rows) {
    if (ids.has(r.id)) throw new Error('同一条明细不能重复分配');
    ids.add(r.id);
    const key = JSON.stringify(by.map((k) => r[k]));
    const group = groups.get(key) ?? new Map<string, Row[]>();
    const compatible = d.grouping.merge
      ? JSON.stringify([
          ...fieldKeys.filter((k) => k !== 'qty').map((k) => r[k]),
          r.offerId ?? '',
          r.freightId ?? '',
        ])
      : r.id;
    const set = group.get(compatible) ?? [];
    set.push(r);
    group.set(compatible, set);
    groups.set(key, group);
  }
  const result: {
    key: string;
    title: string;
    entries: { row: Row; sources: Row[] }[];
    part: number;
    count: number;
  }[] = [];
  for (const [key, map] of groups) {
    const items = [...map.values()];
    const first = items[0][0];
    const title =
      by
        .filter((k) => first[k])
        .map((k) => fields[k] + ' ' + first[k])
        .join(' · ') || '待补表头';
    for (let i = 0; i < items.length; i += limit) {
      const entries = items.slice(i, i + limit).map((sources) => ({
        sources,
        row:
          sources.length === 1
            ? sources[0]
            : {
                ...sources[0],
                qty: String(
                  round(sources.reduce((n, t) => n + (num(t.qty) ?? 0), 0)),
                ),
              },
      }));
      result.push({
        key: key + '/' + i,
        title,
        part: i / limit + 1,
        count: Math.ceil(items.length / limit),
        entries,
      });
    }
  }
  return result;
}
export type Plan = ReturnType<typeof partition>;
export function amountOf(
  entries: Plan[number]['entries'],
  charges: Map<string, number>,
) {
  let goods = 0,
    unpriced = 0,
    freight = 0;
  for (const e of entries) {
    const p = calcPrice(e.row);
    if (!p) unpriced++;
    else goods += p.amount;
    for (const s of e.sources) freight += charges.get(s.id) ?? 0;
  }
  return { goods: round(goods), freight: round(freight), unpriced };
}
