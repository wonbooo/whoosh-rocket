import type { FieldCatalog, CatalogField } from '../analysis/catalog';
import { iso, move, distance, type Range } from '../insights/dates';
import type { Field } from './source';
import { sources, type SourceId } from './sources';
import { systemFields, type Scenario } from './definition';

export interface Binding {
  field: Field;
  raw: string;
  name?: string;
  meta: CatalogField;
}
export interface QueryPlan {
  source: SourceId;
  keys: string[];
  order: string;
  org: string;
  scope: number;
  exact?: string;
  single?: { fid: string; bill: string };
  conditions: string[];
  fid: string;
  entry?: string;
  bill: string;
  date?: string;
  range?: Range;
  audit?: string;
  cancel?: string;
  bindings: Record<string, Binding>;
}
export class MappingError extends Error {}
function key(value: string) {
  if (!/^F[A-Za-z0-9_]{1,96}$/.test(value))
    throw new MappingError('来源字段标识无效');
  return value;
}
const norm = (k: string) =>
  k
    .toLowerCase()
    .replace(/\s+/g, '')
    .replaceAll('（', '(')
    .replaceAll('）', ')');
function match(catalog: FieldCatalog, f: Field) {
  const byName = f.key.startsWith('@');
  const expected = norm(byName ? f.key.slice(1) : f.key);
  const found = catalog.fields.filter(
    (m) =>
      (byName ? norm(m.name) : norm(m.key)) === expected &&
      (!f.entity || norm(m.entity) === norm(f.entity)) &&
      (!f.extension || /^F_/i.test(m.key)),
  );
  const item = found[0];
  if (found.length !== 1)
    throw new MappingError(
      '「' +
        f.label +
        '」' +
        (found.length ? '有多个同名字段，请核对来源' : '缺少匹配的字段'),
    );
  if (f.expected && !f.expected.some((n) => norm(n) === norm(item.name)))
    throw new MappingError('「' + f.label + '」与来源字段的业务含义不符');
  if ((f.kind === 'code' || f.kind === 'ref') && item.kind !== 'lookup')
    throw new MappingError('「' + f.label + '」需匹配基础资料字段');
  if (
    (f.kind === 'number' && ['lookup', 'date', 'enum'].includes(item.kind)) ||
    (f.kind === 'date' && ['lookup', 'number', 'enum'].includes(item.kind))
  )
    throw new MappingError('「' + f.label + '」字段类型不匹配');
  key(item.key);
  return item;
}
export function checkRange(r: Range) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(r.from) ||
    !/^\d{4}-\d\d-\d\d$/.test(r.to) ||
    iso(r.from) > iso(r.to) ||
    r.to > '9999-12-30' ||
    distance(r.to, r.from) >= 366
  )
    throw new Error('请选择有效日期，单次最多 366 天');
  return r;
}
export function planFor(
  scene: Scenario,
  id: SourceId,
  catalog: FieldCatalog,
  orgId: number,
  range?: Range,
  exact?: string,
): QueryPlan {
  const s = sources[id];
  if (
    !scene.sources.includes(id) ||
    catalog.formId.toLowerCase() !== s.form.toLowerCase()
  )
    throw new MappingError('表单与业务场景不匹配');
  if (!Number.isSafeInteger(orgId) || orgId <= 0)
    throw new Error('请先选择当前组织');
  const core = (k: string, label: string) =>
    match(catalog, { key: k, label, kind: 'text' }).key;
  const bindings: Record<string, Binding> = {};
  const org = core(s.org, '业务组织');
  const fid =
    s.mode === 'voucher'
      ? 'FVOUCHERID'
      : s.primary
        ? core(s.primary, '编码')
        : 'FID';
  const bill =
    s.mode === 'master' || s.mode === 'inventory'
      ? fid
      : core('FBillNo', '单据编号');
  const date = s.date ? core(s.date, s.dateLabel ?? '日期') : undefined;
  const audit = ['bill', 'register', 'master', 'voucher', 'draft'].includes(
    s.mode,
  )
    ? core('FDocumentStatus', '单据状态')
    : undefined;
  const cancel =
    s.mode === 'bill' || s.mode === 'draft'
      ? core('FCancelStatus', '作废状态')
      : undefined;
  const conditions: string[] = [];
  if (audit && (s.mode === 'bill' || s.mode === 'register'))
    conditions.push(audit + " = 'C'");
  if (audit && s.mode === 'draft') conditions.push(audit + " <> 'C'");
  if (cancel) conditions.push(cancel + " = 'A'");
  if (date && range) {
    checkRange(range);
    conditions.push(
      date + " >= '" + range.from + "'",
      date + " < '" + move(range.to, 1) + "'",
    );
  }
  const ref = exact?.trim();
  if (ref) {
    if (!/^[\w.\-/]{1,96}$/.test(ref))
      throw new Error('单号或编码仅支持字母、数字、点、斜线、下划线和短横线');
    conditions.push(bill + " = '" + ref + "'");
  }
  const queries = [org, fid, bill, date, audit, cancel].filter(
    (k): k is string => !!k,
  );
  for (const name of scene.columns) {
    if (Object.hasOwn(systemFields, name)) continue;
    const field = s.fields[name];
    if (!field) throw new MappingError('未定义来源字段 ' + name);
    const meta = match(catalog, field);
    const raw =
      field.kind === 'code' || field.kind === 'ref'
        ? meta.key + '.FNumber'
        : meta.key;
    const title =
      field.kind === 'ref'
        ? meta.key + (field.auxiliary ? '.FDataValue' : '.FName')
        : undefined;
    bindings[name] = { field, raw, name: title, meta };
    queries.push(raw);
    if (title) queries.push(title);
  }
  let entry: string | undefined;
  if (!scene.header && s.entry) {
    const entity = s.entry.startsWith('@')
      ? bindings[s.entry.slice(1)]?.meta.entity
      : catalog.fields.find((x) => norm(x.entity) === norm(s.entry!))?.entity;
    if (!entity) throw new MappingError('找不到来源分录，无法确认是否重复');
    entry = key(entity) + (s.detail ? '_FDetailID' : '_FEntryID');
    queries.push(entry);
    // Query real detail rows instead of default values from an empty child join.
    if (
      s.detail ||
      s.entry.startsWith('@') ||
      [
        'arTerms',
        'apTerms',
        'receiptLink',
        'paymentLink',
        'purchaseTerms',
        'salesTerms',
      ].includes(id)
    )
      conditions.push(entry + ' > 0');
  }
  const keys = Array.from(new Set(queries));
  if (keys.length > 40) throw new MappingError('查询字段超过单次限制');
  const order = fid + ' ASC' + (entry ? ',' + entry + ' ASC' : '');
  return {
    source: id,
    keys,
    order,
    conditions,
    org,
    scope: orgId,
    exact: ref,
    fid,
    bill,
    entry,
    date,
    audit,
    cancel,
    bindings,
    range: date ? range : undefined,
  };
}

export function filterOf(plan: QueryPlan) {
  return [plan.org + ' = ' + plan.scope, ...plan.conditions].join(' AND ');
}
