import type { Entry } from '../supply/catalog';
import type { Profile } from './evidence';
import { applyEntryDefaults, editRow } from './drafts';
import { row, round, type Draft, type Settings } from './model';
import { validQuantity } from './amounts';
export type Candidate = {
  material: string;
  name: string;
  spec: string;
  unit: string;
  warehouse: string;
  org: string;
  owner: string;
  group: string;
};
export function localCodes(
  stock: Entry<'stock'>[],
  code: string,
  org: string,
  warehouse: string,
) {
  const unique = new Map<string, Candidate>();
  for (const v of stock) {
    if (
      (org && v.org !== org) ||
      (warehouse && v.warehouse !== warehouse) ||
      (v.item !== code && v.barcode !== code) ||
      v.status === '停售'
    )
      continue;
    const item = {
      material: v.item,
      name: v.name,
      spec: v.spec,
      unit: v.unit,
      org: v.org,
      owner: v.owner,
      warehouse: v.warehouse,
      group: v.group,
    };
    unique.set(JSON.stringify(item), item);
  }
  return [...unique.values()];
}
export function onlineCodes(
  list: Profile[],
  code: string,
  org: string,
  warehouse: string,
): Candidate[] {
  return list
    .filter(
      (v) =>
        v.active &&
        v.canBuy !== false &&
        (v.code === code || v.barcode === code),
    )
    .map((p) => ({
      material: p.code,
      name: p.name,
      spec: p.spec ?? '',
      unit: p.buyUnit || p.unit || '',
      warehouse: warehouse || p.warehouse || '',
      org,
      owner: '',
      group: p.group ?? '',
    }));
}
export function scanUpdate(
  d: Draft,
  s: Settings,
  item: Candidate,
  code: string,
  inputs: { supplier: string; due: string; qty: string },
  merge: boolean,
) {
  if (!validQuantity(inputs.qty))
    throw Error('单次数量必须大于 0，最多 8 位小数');
  const r = applyEntryDefaults(
    row({
      ...item,
      ...inputs,
      origin: { kind: '扫码', file: '', sheet: code, row: d.rows.length + 1 },
    }),
    d.scenario,
    s,
  );
  const found = merge
    ? d.rows.filter(
        (v) =>
          v.origin.kind === '扫码' &&
          v.origin.sheet === code &&
          !v.origin.split &&
          !v.demand &&
          !v.offerId &&
          !v.ref &&
          !v.price &&
          !v.priceRef &&
          !v.freight &&
          !Object.keys(v.issues).length &&
          validQuantity(v.qty) &&
          (
            [
              'material',
              'spec',
              'unit',
              'org',
              'owner',
              'supplier',
              'due',
              'warehouse',
              'department',
              'buyer',
              'currency',
              'group',
              'remark',
              'assignee',
              'destination',
              'keeper',
              'reason',
            ] as const
          ).every((k) => v[k] === r[k]),
      )
    : [];
  if (found.length !== 1) return { r, replace: false };
  const qty = String(round(Number(found[0].qty) + Number(inputs.qty)));
  if (!validQuantity(qty)) throw Error('累计数量超出可录入范围');
  return { r: editRow(found[0], { qty }), replace: true };
}
