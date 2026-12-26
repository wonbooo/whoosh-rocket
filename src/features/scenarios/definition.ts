import type { Section } from './sections';
import type { SourceId } from './sources';
import type { Field } from './source';
export type Value = string | number | null;
export type Values = Record<string, Value>;
export type Finding = {
  status: string;
  attention: boolean;
  calculated?: number | null;
};
export interface Check {
  fields: string[];
  run: (row: Values, day: string, horizon: number, source: SourceId) => Finding;
  calculated?: string;
  due?: string;
}
export interface Metric {
  label: string;
  kind: 'rows' | 'documents' | 'sum' | 'rate';
  field?: string;
  denominator?: string;
  unit?: 'currency' | 'unit' | 'priceUnit';
}
export const documents: Metric = { label: '单据数', kind: 'documents' };
export const lines: Metric = { label: '记录数', kind: 'rows' };
export const qty = (field: string, label: string): Metric => ({
  label,
  kind: 'sum',
  field,
  unit: 'unit',
});
export const priced = (field: string, label: string): Metric => ({
  label,
  kind: 'sum',
  field,
  unit: 'priceUnit',
});
export const money = (field: string, label: string): Metric => ({
  label,
  kind: 'sum',
  field,
  unit: 'currency',
});
export const rate = (
  field: string,
  denominator: string,
  label: string,
): Metric => ({ label, kind: 'rate', field, denominator, unit: 'unit' });
export interface Scenario {
  id: string;
  name: string;
  purpose: string;
  section: Section;
  sources: SourceId[];
  columns: string[];
  group: string;
  metric: Metric;
  check?: Check;
  header: boolean;
}
export const systemFields: Record<string, Field> = {
  form: { key: '', label: '来源表单', kind: 'text' },
  bill: { key: '', label: '单号 / 编码', kind: 'text' },
  org: { key: '', label: '组织内码', kind: 'text' },
  fid: { key: '', label: '来源主键', kind: 'text' },
  entry: { key: '', label: '分录内码', kind: 'text' },
  date: { key: '', label: '业务日期', kind: 'date' },
  month: { key: '', label: '业务月', kind: 'text' },
  status: { key: '', label: '核对结果', kind: 'text' },
  calculated: { key: '', label: '计算值', kind: 'number' },
  audit: { key: '', label: '单据状态', kind: 'text' },
};
export const keys = (fields: string) => fields.split(/\s+/).filter(Boolean);
export function section(section: Section) {
  return (
    id: string,
    name: string,
    purpose: string,
    source: SourceId | SourceId[],
    group: string,
    display: string,
    metric: Metric = lines,
    check?: Check,
    header = false,
  ): Scenario => {
    const sources = Array.isArray(source) ? source : [source];
    const columns = [
      ...new Set(
        [
          group,
          ...keys(display),
          ...(check?.fields ?? []),
          metric.field,
          metric.denominator,
          metric.unit,
        ].filter((k): k is string => !!k),
      ),
    ];
    return {
      section,
      id: 'biz-' + id,
      name,
      purpose,
      sources,
      columns,
      group,
      metric,
      check,
      header,
    };
  };
}
