import { calcPrice, validQuantity } from './amounts';
import { businessDay } from '@/lib/businessDate';
import {
  dayText,
  entryFields,
  defaultGrouping,
  fields,
  formatOrigin,
  key,
  MAX_ROWS,
  num,
  round,
  row,
  scenarios,
  shift,
  type Demand,
  type Draft,
  type Edit,
  type Field,
  type Grouping,
  type Row,
  type Scenario,
  type Settings,
  type Workspace,
} from './model';
import { orderDate, type OrderImport, type OrderLine } from '../orders/types';

export type Patch = Partial<Record<Field, string>>;
const changedPrice: Field[] = [
  'currency',
  'material',
  'spec',
  'unit',
  'supplier',
  'price',
  'priceSource',
  'priceRef',
  'basis',
  'tax',
  'from',
  'until',
  'freight',
];
export function editRow(r: Row, patch: Patch): Row {
  const keys = (Object.keys(patch) as Field[]).filter(
    (f) => r[f] !== patch[f] || r.issues[f],
  );
  if (!keys.length) return r;
  const issues = { ...r.issues };
  for (const f of keys) delete issues[f];
  const next = {
    ...r,
    ...patch,
    issues,
    edited: [...new Set([...r.edited, ...keys])],
  };
  const changedIdentity = keys.some(
    (k) =>
      ['supplier', 'currency', 'material', 'unit', 'spec'].includes(k) &&
      !!r[k],
  );
  if (changedIdentity && (r.price || r.priceRef || r.freight)) {
    for (const f of [
      'price',
      'tax',
      'freight',
      'priceRef',
      'priceNote',
      'from',
      'until',
    ] as const) {
      if (patch[f] === undefined) {
        next[f] = '';
        delete next.issues[f];
      }
    }
    if (patch.priceSource == null) next.priceSource = '手工';
    delete next.offerId;
    delete next.freightId;
  }
  if (
    keys.some(
      (k) => changedPrice.includes(k) && !(k === 'tax' && !r.tax && r.offerId),
    )
  ) {
    if (r.offerId) {
      delete next.offerId;
      if (patch.priceSource == null) next.priceSource = '手工';
      if (patch.priceNote == null) next.priceNote = '';
    }
    if (keys.some((k) => ['supplier', 'currency', 'freight'].includes(k)))
      delete next.freightId;
  }
  return next;
}
export function editEvent(
  actor: string,
  description: string,
  row = '',
  field = '',
  before = '',
  after = '',
): Edit {
  return {
    actor,
    at: new Date().toISOString(),
    description: description.slice(0, 256),
    row,
    field,
    before: before.slice(0, 256),
    after: after.slice(0, 256),
  };
}
export function change(
  d: Draft,
  patch: Partial<Draft>,
  actor: string,
  description: string,
): Draft {
  const next = { ...d, ...patch };
  if (next.rows.length > MAX_ROWS)
    throw new Error('每份草稿最多 ' + MAX_ROWS + ' 行，请拆分导入');
  const edits: Edit[] = [];
  const add = (r: Row, f: string, b: string, a: string) =>
    edits.push(editEvent(actor, description, r.id, f, b, a));
  if (patch.rows) {
    const prior = new Map(d.rows.map((r) => [r.id, r]));
    const ids = new Set<string>();
    for (const r of patch.rows) {
      if (ids.has(r.id)) throw new Error('明细标识重复，请重新选择来源');
      ids.add(r.id);
      const old = prior.get(r.id);
      if (!old) add(r, '新增', '', r.material + ' × ' + r.qty);
      else if (old !== r)
        for (const f of Object.keys(fields) as Field[])
          if (r[f] !== old[f]) add(r, fields[f], old[f], r[f]);
      prior.delete(r.id);
    }
    for (const r of prior.values())
      add(r, '删除', r.material + ' × ' + r.qty, '');
  }
  if (!edits.length) edits.push(editEvent(actor, description));
  return {
    ...next,
    rev: d.rev + 1,
    updated: new Date().toISOString(),
    edits: d.edits.concat(edits).slice(-30000),
  };
}
export function bulkEdit(
  rows: Row[],
  selection: Set<string>,
  patch: Patch,
  onlyEmpty = false,
) {
  if (!selection.size) throw new Error('请先勾选明细');
  return rows.map((r) =>
    selection.has(r.id)
      ? editRow(
          r,
          onlyEmpty
            ? Object.fromEntries(
                Object.entries(patch).filter(([f]) => !r[f as Field]),
              )
            : patch,
        )
      : r,
  );
}
export function replaceScene(d: Draft, s: Scenario): Partial<Draft> {
  const grouping = defaultGrouping();
  const title = d.title.startsWith(scenarios[d.scenario][0])
    ? scenarios[s][0] + ' · ' + businessDay()
    : d.title;
  if (
    d.scenario !== s &&
    d.rows.some((r) => r.origin.max != null || r.origin.kind === '售后')
  )
    throw new Error('已绑定原单、售后记录或补货计划，切换场景请新建草稿');
  if (d.rows.some((r) => r.demand))
    throw new Error('需求池分配已绑定业务场景，请从需求池重新分配');
  return { scenario: s, grouping, title };
}
export function copyRows(
  rows: Row[],
  due: string,
  source: Row['origin']['kind'] = '历史批次',
) {
  if (!dayText(due)) throw new Error('请填写有效的新交期');
  const freightGroups = new Map<string, string>();
  const earliest = rows
    .map((r) => dayText(r.due))
    .filter(Boolean)
    .sort()[0];
  return rows.map((r, i) => {
    if (r.freightId && !freightGroups.has(r.freightId))
      freightGroups.set(r.freightId, key());
    const old = dayText(r.due);
    const date =
      old && earliest
        ? shift(
            due,
            Math.round((Date.parse(old) - Date.parse(earliest)) / 86400000),
          )
        : due;
    return {
      ...r,
      id: key(),
      due: date,
      deadline: '',
      available: '',
      demand: undefined,
      offerId: undefined,
      freightId: r.freightId ? freightGroups.get(r.freightId) : undefined,
      origin: {
        kind: source,
        row: i + 1,
        sheet: '',
        file: formatOrigin(r.origin).slice(0, 256),
      },
      edited: ['due'] as Field[],
      ref: r.origin.kind === '金蝶订单' ? r.ref : '',
      entry: '',
      originalQty: '',
      originalDate: '',
      originalPrice: '',
      price: r.priceSource === '临时估价' ? '' : r.price,
      priceSource: '手工',
      priceRef: '',
      priceNote: '',
      from: '',
      until: '',
    };
  });
}
export function splitRow(
  target: Row,
  parts: { qty: string; supplier: string; due: string }[],
) {
  const original = num(target.qty);
  if (
    !original ||
    !validQuantity(target.qty) ||
    parts.length < 2 ||
    parts.some((p) => !validQuantity(p.qty) || !dayText(p.due))
  )
    throw new Error('请填写至少两批有效数量与日期');
  const total = parts.reduce((n, p) => n + Number(p.qty), 0);
  if (round(total - original) !== 0)
    throw new Error('各批合计 ' + round(total) + ' 必须等于原数量 ' + original);
  const freightId = target.freightId || key();
  const split = target.origin.split ?? {
    id: target.id,
    qty: original,
    material: target.material,
    spec: target.spec,
    unit: target.unit,
    warehouse: target.warehouse,
    org: target.org,
    owner: target.owner,
    limit: num(target.available),
  };
  return parts.map((p, i) => {
    const different = p.supplier !== target.supplier;
    const r = editRow(target, {
      ...p,
      ...(different
        ? {
            price: '',
            priceRef: '',
            priceNote: '',
            priceSource: '手工',
            tax: '',
            freight: '',
            from: '',
            until: '',
          }
        : {}),
    });
    return {
      ...r,
      id: i ? key() : target.id,
      origin: { ...target.origin, split },
      freightId: different ? undefined : freightId,
    };
  });
}
export function periodic(rows: Row[], count: number, period: number) {
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(period) ||
    period < 1 ||
    period > 365 ||
    count < 2 ||
    count > 52 ||
    !rows.length ||
    rows.length * count > MAX_ROWS
  )
    throw new Error(
      '间隔 1–365 天，共 2–52 期，展开后不超过 ' + MAX_ROWS + ' 行',
    );
  if (
    rows.some(
      (r) => r.demand || r.origin.split || r.origin.max || !dayText(r.due),
    )
  )
    throw new Error('请先填好交期，已分配的需求不能重复生成');
  return rows.flatMap((r) =>
    Array.from({ length: count }, (_, i) =>
      i
        ? {
            ...editRow(r, { due: shift(dayText(r.due), period * i) }),
            id: key(),
            freightId: undefined,
          }
        : r,
    ),
  );
}
export function convertUnit(r: Row, c: Settings['conversions'][number]) {
  const qty = num(r.qty);
  if (
    r.material !== c.material ||
    r.unit !== c.from ||
    !qty ||
    !c.ref.trim() ||
    c.from === c.to ||
    c.ratio <= 0 ||
    r.demand ||
    r.origin.split ||
    r.origin.max
  )
    throw new Error(
      '单位换算需匹配物料、原单位与换算依据，已分配需求不能变更单位',
    );
  const patch: Patch = {
    qty: String(round(qty * c.ratio)),
    unit: c.to,
    basis: r.basis,
    tax: r.tax,
    freight: r.freight,
    priceSource: '手工',
    priceNote:
      '换算依据 ' + c.ref + '，1 ' + c.from + ' = ' + c.ratio + ' ' + c.to,
  };
  for (const k of [
    'minimum',
    'pack',
    'safety',
    'usage',
    'available',
    'originalQty',
  ] as const) {
    if (r[k]) {
      if (num(r[k]) == null) throw new Error('请先核实' + fields[k]);
      patch[k] = String(round(Number(r[k]) * c.ratio));
    }
  }
  for (const k of ['price', 'originalPrice'] as const) {
    if (r[k]) {
      if (!num(r[k])) throw new Error('请先核实' + fields[k]);
      patch[k] = String(round(Number(r[k]) / c.ratio));
    }
  }
  if (
    !num(patch.qty!) ||
    (r.price &&
      (!num(patch.price!) ||
        Math.abs(
          Number(r.price) * qty - Number(patch.price) * Number(patch.qty),
        ) >= 0.005))
  )
    throw new Error('换算精度不足，数量或金额会变化，请手工核实');
  const next = editRow(r, patch);
  const originalPrice = calcPrice(r);
  if (originalPrice && calcPrice(next)?.amount !== originalPrice.amount)
    throw new Error('换算精度不足，含税行金额会变化，请手工核实');
  return next;
}
export function fromOrderLine(
  r: OrderLine,
  file: string,
  sheet: string,
  kind: Row['origin']['kind'] = '历史批次',
) {
  return row({
    material: r.materialNumber,
    qty: String(r.qty),
    name: 'materialName' in r ? r.materialName : '',
    unit: r.unit,
    buyer: r.purchaser,
    supplier: r.supplier,
    warehouse: r.warehouse,
    owner: 'owner' in r ? r.owner : '',
    keeper: 'keeper' in r ? r.keeper : '',
    due: dayText(orderDate(r)),
    origin: { kind, file, sheet, row: r.sourceRow },
  });
}
export function fromImport(data: OrderImport) {
  if (data.issues.length) throw new Error('请用多表导入打开原文件修正异常');
  return data.lines.map((r) =>
    fromOrderLine(r, data.filename, data.sheet, 'Excel'),
  );
}
export function poolRows(
  rows: Row[],
  scene: Scenario,
  existing: Demand[],
): Demand[] {
  const active = existing.filter((v) => !v.closed);
  const known = new Set(active.map((d) => d.row.id));
  const result: Demand[] = [];
  for (const r of rows) {
    if (
      !r.material ||
      !validQuantity(r.qty) ||
      !r.unit ||
      !dayText(r.due) ||
      r.demand ||
      known.has(r.id) ||
      Object.keys(r.issues).length
    )
      throw new Error(
        '请检查物料、单位、正数量、交期和错误值，已入池明细不能再次加入',
      );
    const id = key();
    known.add(r.id);
    result.push({
      id,
      row: r,
      at: new Date().toISOString(),
      scenario: scene,
      closed: false,
    });
  }
  return result;
}
export function assignDemand(
  d: Demand,
  remaining: number,
  qty: string,
  supplier: string,
  due: string,
) {
  if (
    d.closed ||
    !validQuantity(qty) ||
    Number(qty) > remaining ||
    !dayText(due)
  )
    throw new Error('分配超过剩余需求或交期无效');
  const r = editRow(d.row, { qty, due, supplier });
  return {
    ...r,
    id: key(),
    demand: d.id,
    freightId: r.freightId ?? d.id,
    ...(supplier !== d.row.supplier
      ? {
          price: '',
          priceRef: '',
          priceNote: '',
          priceSource: '手工',
          tax: '',
          freight: '',
          freightId: undefined,
        }
      : {}),
  };
}
export function storeDraft(
  w: Workspace,
  d: Draft,
  actor: string,
  checkpoint = false,
) {
  const previous = w.drafts.find((v) => v.draft.id === d.id);
  if (previous?.archived) throw new Error('草稿已归档，请复制后重新复核');
  if (previous) {
    if (
      checkpoint &&
      JSON.stringify(previous.versions.at(-1)) !== JSON.stringify(d)
    ) {
      previous.versions.push(d);
      previous.versions = previous.versions.slice(-12);
    }
    previous.draft = d;
  } else {
    if (w.drafts.length >= 100)
      throw new Error('草稿已满，请先导出并移除旧草稿');
    w.drafts.unshift({
      draft: d,
      archived: false,
      versions: checkpoint ? [d] : [],
    });
  }
  if (checkpoint)
    w.events.unshift(
      editEvent(actor, '保存版本', d.id, '版本', '', String(d.rev)),
    );
  w.active = d.id;
}
export function versionDiff(a: Draft, b: Draft) {
  const old = new Map(a.rows.map((r) => [r.id, r]));
  const result: {
    material: string;
    field: string;
    before: string;
    after: string;
  }[] = [];
  for (const r of b.rows) {
    const prev = old.get(r.id);
    if (!prev)
      result.push({
        material: r.material,
        field: '新增',
        before: '',
        after: r.qty + ' ' + r.unit,
      });
    else
      for (const f of Object.keys(fields) as Field[])
        if (r[f] !== prev[f])
          result.push({
            material: r.material,
            field: fields[f],
            before: prev[f],
            after: r[f],
          });
    old.delete(r.id);
  }
  for (const r of old.values())
    result.push({
      material: r.material,
      field: '删除',
      before: r.qty + ' ' + r.unit,
      after: '',
    });
  return result;
}
export function groupingName(grouping: Grouping) {
  return [
    '按必需表头',
    ...grouping.fields.map((k) => fields[k]),
    grouping.limit + ' 行/单',
    grouping.merge ? '合并相容明细' : '保留原行',
  ].join(' · ');
}

type Candidates = Map<string, Set<string>>;
export function materialMappings(s: Settings) {
  const map: Candidates = new Map();
  for (const m of s.mappings) {
    const k = JSON.stringify([m.supplier, m.supplierItem]);
    const list = map.get(k) ?? new Set();
    list.add(m.material);
    map.set(k, list);
  }
  return (r: Row) => [
    ...(map.get(JSON.stringify([r.supplier, r.supplierItem])) ?? []),
  ];
}

export function applyEntryDefaults(r: Row, scene: Scenario, s: Settings) {
  const defaults = s.entryRules?.[scene]?.defaults;
  if (!defaults || r.demand || r.origin.split || r.offerId || r.ref || r.entry)
    return r;
  const patch: Patch = {};
  for (const k of entryFields) {
    const v = defaults[k];
    if (!v || r[k] || r.issues[k] || r.edited.includes(k)) continue;
    if (
      (r.price || r.priceRef || r.freight) &&
      ['supplier', 'currency', 'unit'].includes(k)
    )
      continue;
    patch[k] = v;
  }
  return editRow(r, patch);
}
