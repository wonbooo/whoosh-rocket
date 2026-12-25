import { controlKind, type FieldCatalog, type FieldKind } from './catalog';
import type { FilterOperator, FilterValueMode, RelativeDate } from './types';
import { RELATIVE_DATES } from './model';
export const RELATIVE_DATE_LABELS: Record<RelativeDate, string> = {
  today: '今天',
  thisMonth: '本月',
  thisYear: '今年',
  last6Months: '最近 6 个月',
};

const COMPARE_LABELS: Record<FilterOperator, string> = {
  eq: '等于',
  neq: '不等于',
  contains: '包含',
  notContains: '不包含',
  gt: '大于',
  lt: '小于',
};

export interface ClauseValue {
  field: string;
  operator: FilterOperator;
  value: string;
  valueMode?: FilterValueMode;
  valueLabel?: string;
}

export function operatorsFor(
  kind: FieldKind,
): { value: string; label: string }[] {
  if (kind === 'date') {
    return [
      { value: 'eq', label: COMPARE_LABELS.eq },
      { value: 'neq', label: COMPARE_LABELS.neq },
      { value: 'gt', label: COMPARE_LABELS.gt },
      { value: 'lt', label: COMPARE_LABELS.lt },
      ...RELATIVE_DATES.map((token) => ({
        value: token,
        label: RELATIVE_DATE_LABELS[token],
      })),
    ];
  }
  if (kind === 'lookup') {
    return ['eq', 'neq', 'contains', 'notContains'].map((value) => ({
      value,
      label: COMPARE_LABELS[value as FilterOperator],
    }));
  }
  if (kind === 'enum') {
    return ['eq', 'neq'].map((value) => ({
      value,
      label: COMPARE_LABELS[value as FilterOperator],
    }));
  }
  if (kind === 'number') {
    return ['eq', 'neq', 'gt', 'lt'].map((value) => ({
      value,
      label: COMPARE_LABELS[value as FilterOperator],
    }));
  }
  return ['eq', 'neq', 'contains', 'notContains'].map((value) => ({
    value,
    label: COMPARE_LABELS[value as FilterOperator],
  }));
}

export function isRelativeToken(value: string): value is RelativeDate {
  return (RELATIVE_DATES as string[]).includes(value);
}

export function displayedOperator(clause: ClauseValue): string {
  if (
    clause.valueMode === 'relativeDate' &&
    clause.operator === 'eq' &&
    isRelativeToken(clause.value)
  ) {
    return clause.value;
  }
  return clause.operator;
}

export function clauseAfterOperator(
  clause: ClauseValue,
  next: string,
): Partial<ClauseValue> {
  if (isRelativeToken(next)) {
    return {
      operator: 'eq',
      valueMode: 'relativeDate',
      value: next,
      valueLabel: undefined,
    };
  }
  const operator = next as FilterOperator;
  if (clause.valueMode === 'relativeDate' && clause.operator === 'eq') {
    return {
      operator,
      value: '',
      valueMode: undefined,
      valueLabel: undefined,
    };
  }
  if (clause.valueMode === 'relativeDate' && operator === 'eq') {
    return {
      operator,
      value: '',
      valueMode: undefined,
      valueLabel: undefined,
    };
  }
  return { operator };
}

export function clauseAfterField(
  clause: ClauseValue,
  field: string,
  catalog: FieldCatalog | null,
): Partial<ClauseValue> {
  const kind = controlKind(catalog, field);
  const allowed = new Set(operatorsFor(kind).map((item) => item.value));
  if (!allowed.has(displayedOperator(clause))) {
    return {
      field,
      operator: 'eq',
      value: '',
      valueMode: undefined,
      valueLabel: undefined,
    };
  }
  if (clause.valueMode === 'relativeDate' && kind !== 'date') {
    return {
      field,
      value: '',
      valueMode: undefined,
      valueLabel: undefined,
    };
  }
  if (clause.valueMode === 'lookup' && kind !== 'lookup') {
    return {
      field,
      value: '',
      valueMode: undefined,
      valueLabel: undefined,
    };
  }
  return { field };
}

export function fieldOptions(
  catalog: FieldCatalog | null,
  kinds?: FieldKind[],
) {
  const fields = catalog?.fields ?? [];
  const matched = kinds
    ? fields.filter((field) => kinds.includes(field.kind))
    : fields;
  const visible = kinds && matched.length === 0 ? fields : matched;
  return visible.map((field) => ({
    value: field.key,
    label: `${field.name}（${field.key}）`,
  }));
}
