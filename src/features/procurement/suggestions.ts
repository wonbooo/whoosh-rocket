import { editRow, materialMappings, type Patch } from './drafts';
import {
  fields,
  isPriced,
  visibleFields,
  type Field,
  type Row,
  type Settings,
  type Scenario,
} from './model';
import type { Profile, Master } from './evidence';
import type { OrderBatch } from '../orders/batches';
import { checkDirectory } from './read';

type Values = Partial<Record<Master, Profile[]>>;
export type Suggestion = {
  row: Row;
  changes: Patch;
  sources: string[];
  issues: string[];
  index: number;
};
export function matchMappings(rows: Row[], s: Settings) {
  const matches = materialMappings(s);
  return rows.map((r, i): Suggestion => {
    const choices = matches(r);
    const issues: string[] = [],
      changes: Patch = {},
      sources: string[] = [];
    if (r.supplierItem) {
      if (!r.supplier) issues.push('缺供应商，无法查料号');
      else if (!choices.length) issues.push('未登记供应商料号');
      else if (r.material && !choices.includes(r.material))
        issues.push('已填物料与映射不一致');
      else if (!r.material) {
        if (choices.length !== 1) issues.push('多个物料可选，请手工匹配');
        else if (!r.issues.material) {
          changes.material = choices[0];
          sources.push('料号映射');
        }
      }
    }
    return { row: r, index: i, changes, issues, sources };
  });
}
const grouped = (items: Profile[] | undefined) => {
  const profiles = new Map<string, Profile[]>();
  for (const p of items ?? []) {
    const list = profiles.get(p.code) ?? [];
    list.push(p);
    profiles.set(p.code, list);
  }
  return profiles;
};
export function candidates(
  proposals: Suggestion[],
  scene: Scenario,
  values: Values,
  batches: OrderBatch[],
  allowHistory: boolean,
) {
  const materials = grouped(values.material),
    buyers = grouped(values.buyer);
  const visible = new Set(visibleFields(scene));
  const prior = new Map<string, Map<Field, Set<string>>>();
  if (allowHistory)
    for (const b of batches) {
      if (!b.center || b.center.draft.scenario !== scene) continue;
      for (const entry of b.items) {
        if (!entry.verified || entry.status !== 'done' || entry.stage === 'new')
          continue;
        for (const line of entry.lines) {
          const row =
            b.center.draft.rows[b.center.sources[line.sourceRow - 1][0]];
          const k = JSON.stringify([
            row.material,
            row.spec,
            row.unit,
            row.supplier,
          ]);
          const one = prior.get(k) ?? new Map<Field, Set<string>>();
          for (const f of [
            'warehouse',
            'buyer',
            'department',
            'currency',
          ] as Field[]) {
            if (!row[f]) continue;
            const set = one.get(f) ?? new Set<string>();
            set.add(row[f]);
            one.set(f, set);
          }
          prior.set(k, one);
        }
      }
    }
  return proposals.map((t): Suggestion => {
    const r = t.row,
      changes = { ...t.changes },
      issues = [...t.issues],
      sources = new Set(t.sources);
    const fill = (field: Field, v: string | undefined, source: string) => {
      if (
        !visible.has(field) ||
        !v ||
        r[field] ||
        changes[field] ||
        r.issues[field]
      )
        return;
      changes[field] = v;
      sources.add(source);
    };
    const code = r.material || changes.material;
    const options = code ? materials.get(code) : undefined;
    if (
      code &&
      values.material &&
      (!options || options.length !== 1 || !options[0].active)
    )
      issues.push('物料不存在、已禁用或候选不唯一');
    else if (options?.length === 1) {
      const item = options[0],
        source = '物料档案';
      const unit =
        scene === 'subcontract'
          ? item.subUnit
          : isPriced(scene)
            ? item.buyUnit
            : item.unit;
      if (r.spec && item.spec && r.spec !== item.spec)
        issues.push('规格不一致，请先核实');
      else {
        fill('name', item.name, source);
        fill('spec', item.spec, source);
        fill('group', item.group, source);
        fill('warehouse', item.warehouse, source);
        const current = r.unit || changes.unit;
        // Enter units explicitly when a number was already given: no implicit conversion of an existing demand.
        if (!current && r.qty && unit)
          issues.push('已有数量，请手工核实单位 ' + unit);
        else fill('unit', unit, source);
        if (item.minimum && item.buyUnit === (r.unit || changes.unit))
          fill('minimum', String(item.minimum), source);
        if (item.safety != null && item.unit === (r.unit || changes.unit))
          fill('safety', String(item.safety), source);
      }
    }
    const records = prior.get(
      JSON.stringify([
        code,
        r.spec || changes.spec || '',
        r.unit || changes.unit || '',
        r.supplier,
      ]),
    );
    if (records && r.supplier && !issues.length) {
      for (const [f, set] of records) {
        if (r[f] || changes[f] || !visible.has(f)) continue;
        if (set.size === 1) fill(f, [...set][0], '已核历史');
        else issues.push(fields[f] + '有多个历史值');
      }
    }
    const buyer = r.buyer || changes.buyer;
    const directory = buyer ? buyers.get(buyer) : undefined;
    if (directory?.length === 1 && directory[0].active)
      fill('department', directory[0].department, '采购员档案');
    if (Object.keys(r.issues).length) issues.push('原表存在异常值，请手工处理');
    return { ...t, changes, sources: [...sources], issues };
  });
}
export async function suggest(
  rows: Row[],
  scene: Scenario,
  s: Settings,
  org: string,
  history: OrderBatch[],
  useHistory: boolean,
  signal: AbortSignal,
) {
  const list = matchMappings(rows, s);
  const source = org
    ? await checkDirectory(
        list.map((v) => ({ ...v.row, ...v.changes })),
        s,
        org,
        signal,
        false,
        ['material', 'buyer'],
      )
    : { result: {}, missing: [] };
  signal.throwIfAborted();
  return {
    items: candidates(list, scene, source.result, history, useHistory),
    missing: source.missing,
  };
}
export function applySuggestions(
  rows: Row[],
  items: Suggestion[],
  selected: Set<string>,
) {
  const proposals = new Map(
    items
      .filter((t) => selected.has(t.row.id) && !t.issues.length)
      .map((t) => [t.row.id, t]),
  );
  if (!proposals.size) throw new Error('请选择可补全的明细');
  return rows.map((r) => {
    const proposal = proposals.get(r.id);
    if (!proposal) return r;
    if (proposal.row !== r) throw new Error('当前草稿有变化，请重新匹配');
    return editRow(r, proposal.changes);
  });
}
