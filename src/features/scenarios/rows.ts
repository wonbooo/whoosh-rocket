import { numberValue } from '../insights/lines';
import { iso } from '../insights/dates';
import { knownOptions } from '../analysis/enums';
import type { Scenario, Value, Values } from './definition';
import { sources, type SourceId } from './sources';
import type { Binding, QueryPlan } from './plan';

export interface ScenarioRow {
  source: SourceId;
  doc: string;
  key: string;
  values: Values;
  attention: boolean;
}
export interface Reading {
  rows: ScenarioRow[];
  omitted: number;
}
const plain = (x: unknown) => {
  if (x == null) return '';
  if (typeof x === 'object') throw new Error('返回了非标量字段，请核对来源');
  return String(x).trim();
};
const identifier = (x: unknown) => {
  if (typeof x === 'number' && !Number.isSafeInteger(x))
    throw new Error('来源内码超出安全范围');
  return plain(x);
};
const dayOf = (s: string) =>
  !s || /^(?:0001|0000)[/-]/.test(s) ? null : iso(s);
const yesOrNo = (s: string) => {
  if (/^(?:1|true|y|yes|是|已作废)$/i.test(s)) return '是';
  if (/^(?:0|false|n|no|否|未作废)$/i.test(s)) return '否';
  return null;
};
function valueOf(b: Binding, cell: (name: string) => unknown): Value {
  const value = plain(cell(b.raw));
  if (b.field.kind === 'presence')
    return value && value !== '0' ? '有值' : '未填';
  if (b.field.kind === 'ref') {
    const title = plain(cell(b.name!));
    return value
      ? title && title !== value
        ? title + ' · ' + value
        : value
      : null;
  }
  if (!value) return null;
  switch (b.field.kind) {
    case 'number':
      return numberValue(value) ?? null;
    case 'date':
      return dayOf(value);
    case 'flag':
      return (
        yesOrNo(value) ??
        yesOrNo(b.meta.options.find((o) => o.value === value)?.label ?? '')
      );
    case 'code':
      return value;
    default:
      return b.meta.options.find((o) => o.value === value)?.label ?? value;
  }
}
function reader(p: QueryPlan) {
  const indexes = new Map(p.keys.map((k, i) => [k, i]));
  return (raw: unknown) => {
    if (
      !raw ||
      typeof raw !== 'object' ||
      (Array.isArray(raw)
        ? raw.length !== p.keys.length
        : !p.keys.every((k) => Object.hasOwn(raw, k)))
    )
      throw new Error('来源字段数量不匹配，已停止计算');
    return (name: string): unknown =>
      Array.isArray(raw)
        ? raw[indexes.get(name)!]
        : (raw as Record<string, unknown>)[name];
  };
}
function ids(p: QueryPlan, cell: (name: string) => unknown) {
  const org = identifier(cell(p.org)),
    fid = identifier(cell(p.fid));
  if (org !== String(p.scope)) throw new Error('结果组织不一致，已停止计算');
  if (!fid || (p.fid !== 'FNumber' && fid === '0'))
    throw new Error('来源主键缺失，已停止计算');
  const entry = p.entry ? identifier(cell(p.entry)) : '';
  const doc = JSON.stringify([sources[p.source].form, org, fid]);
  return { org, fid, entry, doc, key: JSON.stringify([doc, entry]) };
}
export function identify(p: QueryPlan) {
  const read = reader(p);
  return (raw: unknown) => ids(p, read(raw)).key;
}
export function assess(
  scene: Scenario,
  source: SourceId,
  doc: string,
  key: string,
  values: Values,
  today: string,
  horizon: number,
): ScenarioRow {
  const finding = scene.check?.run(values, today, horizon, source);
  const status = finding?.status ?? '已读取';
  const calculated = finding?.calculated ?? null;
  if (calculated !== null && !Number.isFinite(calculated))
    throw new Error('计算结果超出范围');
  const m = scene.metric;
  const invalid =
    m.kind === 'sum' || m.kind === 'rate'
      ? !values[m.unit!]
        ? '计量口径缺失'
        : source === 'voucher' && !values.book
          ? '缺少账簿'
          : typeof (m.field === 'calculated'
                ? calculated
                : values[m.field!]) !== 'number'
            ? '缺少有效数值'
            : m.denominator && !(Number(values[m.denominator]) > 0)
              ? '分母无效'
              : ''
      : '';
  values.status = invalid && !finding?.attention ? invalid : status;
  values.calculated = calculated;
  return {
    source,
    doc,
    key,
    values,
    attention: !!finding?.attention || !!invalid,
  };
}
export function parseRows(
  scene: Scenario,
  p: QueryPlan,
  rawRows: unknown[],
  today: string,
  horizon: number,
): Reading {
  const s = sources[p.source];
  const rows: ScenarioRow[] = [];
  const seen = new Set<string>();
  const read = reader(p),
    bindings = Object.entries(p.bindings);
  let omitted = 0;
  for (const raw of rawRows) {
    const cell = read(raw);
    const { org, fid, entry, doc, key } = ids(p, cell);
    if (seen.has(key)) throw new Error('来源记录重复，已停止计算');
    seen.add(key);
    const bill = identifier(cell(p.bill));
    if (p.single && (p.single.fid !== fid || p.single.bill !== (bill || fid)))
      throw new Error('返回了其他记录或单号已变更，已停止核对');
    if (p.exact && bill.toLowerCase() !== p.exact.toLowerCase())
      throw new Error('来源单号与指定条件不符，已停止计算');
    const date = p.date ? dayOf(plain(cell(p.date))) : null;
    const audit = p.audit ? plain(cell(p.audit)) : '';
    if (
      (p.audit &&
        (s.mode === 'bill' || s.mode === 'register') &&
        audit !== 'C') ||
      (s.mode === 'draft' && (!audit || audit === 'C')) ||
      (p.cancel && plain(cell(p.cancel)) !== 'A')
    )
      throw new Error('单据状态与筛选条件不一致，已停止计算');
    if (p.range && (!date || date < p.range.from || date > p.range.to))
      throw new Error('业务日期不在查询范围内，已停止计算');
    if (p.entry && (!entry || entry === '0')) {
      const entity = p.entry.replace(/_F(?:Entry|Detail)ID$/i, '');
      // A left join can supply zero numeric defaults for a child that does not exist.
      if (
        bindings.some(([, b]) => {
          const value = plain(cell(b.raw));
          return (
            b.meta.entity === entity &&
            value !== '' &&
            !(
              /^(?:0(?:\.0+)?|false)$/i.test(value) &&
              ['number', 'enum', 'lookup'].includes(b.meta.kind)
            )
          );
        })
      )
        throw new Error('分录主键缺失，已停止计算');
      omitted++;
      continue;
    }
    const values: Values = {
      form: s.label,
      org,
      fid,
      bill: bill || fid,
      entry: entry || null,
      date,
      month: date?.slice(0, 7) ?? null,
      audit:
        knownOptions('FDocumentStatus').find((x) => x.value === audit)?.label ??
        (audit || null),
    };
    for (const [k, b] of bindings) values[k] = valueOf(b, cell);
    if (s.mode === 'voucher') {
      if (values.invalid === '是') {
        omitted++;
        continue;
      }
      if (values.invalid !== '否')
        throw new Error('无法确认凭证作废状态，已停止计算');
    }
    rows.push(assess(scene, p.source, doc, key, values, today, horizon));
  }
  return { rows, omitted };
}
