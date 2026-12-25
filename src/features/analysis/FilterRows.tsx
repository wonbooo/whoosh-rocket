import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SuggestInput } from '@/components/shared/SuggestInput';
import { SelectMenu } from '@/components/shared/SelectMenu';
import { controlKind } from '@/features/analysis/catalog';
import type { FieldCatalog, FieldKind } from '@/features/analysis/catalog';
import { knownOptions } from '@/features/analysis/enums';
import { defaultFieldDisplay } from '@/features/analysis/model';
import { searchLookup, type LookupMatch } from '@/features/analysis/query';
import type { BoardTheme } from '@/features/analysis/themes';
import type { FieldRef, Filter } from '@/features/analysis/types';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { suggestColors } from './boardPresentation';

import {
  clauseAfterField,
  fieldOptions,
  RELATIVE_DATE_LABELS,
  operatorsFor,
  clauseAfterOperator,
  displayedOperator,
  isRelativeToken,
  type ClauseValue,
} from './filterOperators';

function valueOptions(catalog: FieldCatalog | null, field: string) {
  const fromCatalog = catalog?.fields.find((item) => item.key === field.trim());
  return fromCatalog && fromCatalog.options.length > 0
    ? fromCatalog.options
    : knownOptions(field);
}

function lookupChoices(
  value: string,
  valueLabel: string | undefined,
  hits: LookupMatch[],
): { value: string; label: string }[] {
  const names = new Map(hits.map((hit) => [hit.number, hit.name]));
  if (value && valueLabel) {
    names.set(value, valueLabel);
  }
  const options = [...names].map(([number, name]) => ({
    value: number,
    label: `${name}（${number}）`,
  }));
  if (value && !names.has(value)) {
    options.unshift({ value, label: value });
  }
  return options;
}

function LookupValueInput({
  formId,
  value,
  valueLabel,
  theme,
  onChange,
}: {
  formId: string;
  value: string;
  valueLabel?: string;
  theme: BoardTheme;
  onChange: (patch: Partial<ClauseValue>) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const [hits, setHits] = useState<LookupMatch[]>([]);

  useEffect(() => {
    const trimmed = keyword.trim();
    if (!connected || !formId || trimmed.length < 1) {
      setHits([]);
      return;
    }
    const request = new AbortController();
    setHits([]);
    const timer = window.setTimeout(() => {
      void searchLookup(formId, trimmed, undefined, request.signal)
        .then((found) => {
          if (!request.signal.aborted) {
            setHits(found);
          }
        })
        .catch(() => {
          if (!request.signal.aborted) {
            setHits([]);
          }
        });
    }, 300);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [formId, keyword, connected]);

  const names = new Map(hits.map((hit) => [hit.number, hit.name]));
  if (value && valueLabel) {
    names.set(value, valueLabel);
  }

  return (
    <SuggestInput
      value={value}
      options={lookupChoices(value, valueLabel, hits)}
      placeholder="搜索名称或编码"
      colors={suggestColors(theme)}
      onQuery={setKeyword}
      onChange={(next) =>
        onChange({
          value: next,
          valueLabel: names.get(next),
          valueMode: 'lookup',
        })
      }
    />
  );
}

export function ClauseValueControl({
  clause,
  catalog,
  theme,
  onChange,
}: {
  clause: ClauseValue;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  onChange: (patch: Partial<ClauseValue>) => void;
}) {
  if (clause.valueMode === 'field') {
    return (
      <div className="min-w-0 flex-1">
        <SuggestInput
          value={clause.value}
          placeholder="比较字段"
          options={fieldOptions(catalog)}
          colors={suggestColors(theme)}
          onChange={(value) => onChange({ value, valueMode: 'field' })}
        />
      </div>
    );
  }
  if (
    clause.valueMode === 'relativeDate' &&
    clause.operator === 'eq' &&
    isRelativeToken(clause.value)
  ) {
    return null;
  }

  const kind = controlKind(catalog, clause.field);
  if (kind === 'date') {
    const relativeLabel =
      clause.valueMode === 'relativeDate' && isRelativeToken(clause.value)
        ? RELATIVE_DATE_LABELS[clause.value]
        : '';
    const dateValue =
      relativeLabel || !/^\d{4}-\d{2}-\d{2}$/.test(clause.value)
        ? ''
        : clause.value;
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {relativeLabel ? (
          <span className="shrink-0 text-sm" style={{ color: theme.text }}>
            {relativeLabel}
          </span>
        ) : null}
        <Input
          type="date"
          aria-label="值"
          className="min-w-0 flex-1"
          value={dateValue}
          onChange={(event) =>
            onChange({
              value: event.target.value,
              valueMode: event.target.value ? 'literal' : undefined,
              valueLabel: undefined,
            })
          }
        />
      </div>
    );
  }
  if (kind === 'lookup') {
    const formId =
      catalog?.fields.find((item) => item.key === clause.field.trim())
        ?.lookupFormId ?? '';
    return (
      <div className="min-w-0 flex-1">
        <LookupValueInput
          formId={formId}
          value={clause.value}
          valueLabel={clause.valueLabel}
          theme={theme}
          onChange={onChange}
        />
      </div>
    );
  }
  if (kind === 'enum') {
    const options = valueOptions(catalog, clause.field);
    return (
      <SelectMenu
        aria-label="值"
        className="min-w-0 flex-1"
        value={
          options.some((option) => option.value === clause.value)
            ? clause.value
            : ''
        }
        placeholder="请选择"
        colors={suggestColors(theme)}
        options={[{ value: '', label: '请选择' }, ...options]}
        onChange={(value) =>
          onChange({ value, valueMode: undefined, valueLabel: undefined })
        }
      />
    );
  }
  if (kind === 'number') {
    return (
      <Input
        type="number"
        aria-label="值"
        className="min-w-0 flex-1"
        placeholder="值"
        value={clause.value}
        onChange={(event) =>
          onChange({
            value: event.target.value,
            valueMode: undefined,
            valueLabel: undefined,
          })
        }
      />
    );
  }
  return (
    <Input
      aria-label="值"
      className="min-w-0 flex-1"
      placeholder="值"
      value={clause.value}
      onChange={(event) =>
        onChange({
          value: event.target.value,
          valueMode: undefined,
          valueLabel: undefined,
        })
      }
    />
  );
}

export function ClauseOperator({
  clause,
  catalog,
  theme,
  onChange,
}: {
  clause: ClauseValue;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  onChange: (patch: Partial<ClauseValue>) => void;
}) {
  return (
    <SelectMenu
      aria-label="比较符"
      className="w-40 shrink-0"
      value={displayedOperator(clause)}
      colors={suggestColors(theme)}
      options={operatorsFor(controlKind(catalog, clause.field))}
      onChange={(next) => onChange(clauseAfterOperator(clause, next))}
    />
  );
}

export function FilterRows({
  filters,
  catalog,
  theme,
  onChange,
}: {
  filters: Filter[];
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  onChange: (filters: Filter[]) => void;
}) {
  const updateAt = (index: number, patch: Partial<Filter>) =>
    onChange(
      filters.map((filter, current) =>
        current === index ? { ...filter, ...patch } : filter,
      ),
    );
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm" style={{ color: theme.textMuted }}>
          过滤条件
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            onChange([...filters, { field: '', operator: 'eq', value: '' }])
          }
        >
          添加条件
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        {filters.map((filter, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <div className="min-w-[min(100%,10rem)] flex-1">
              <SuggestInput
                value={filter.field}
                placeholder="字段"
                options={fieldOptions(catalog)}
                colors={suggestColors(theme)}
                onChange={(field) =>
                  updateAt(index, clauseAfterField(filter, field, catalog))
                }
              />
            </div>
            <ClauseOperator
              clause={filter}
              catalog={catalog}
              theme={theme}
              onChange={(patch) => updateAt(index, patch)}
            />
            <ClauseValueControl
              clause={filter}
              catalog={catalog}
              theme={theme}
              onChange={(patch) => updateAt(index, patch)}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange(filters.filter((_, current) => current !== index))
              }
            >
              移除
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

function catalogKind(
  catalog: FieldCatalog | null,
  field: string,
): FieldKind | null {
  return (
    catalog?.fields.find((item) => item.key === field.trim())?.kind ?? null
  );
}

export function FieldInput({
  label,
  field,
  catalog,
  theme,
  kinds,
  onChange,
}: {
  label: string;
  field: FieldRef;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  kinds?: FieldKind[];
  onChange: (field: FieldRef) => void;
}) {
  const kind = catalogKind(catalog, field.field);
  const applyField = (next: string) => {
    const same = next === field.field;
    const selected: FieldRef = {
      field: next,
      display: same
        ? field.display
        : kinds?.includes('number')
          ? 'value'
          : defaultFieldDisplay(catalog, next),
    };
    if (catalogKind(catalog, next) === 'date' && field.groupByMonth) {
      selected.groupByMonth = true;
    }
    onChange(selected);
  };
  return (
    <div
      className="flex flex-col gap-1.5 text-sm"
      style={{ color: theme.textMuted }}
    >
      {label}
      <SuggestInput
        aria-label={label}
        value={field.field}
        placeholder="输入中文名或字段标识筛选"
        options={fieldOptions(catalog, kinds)}
        colors={suggestColors(theme)}
        onChange={applyField}
      />
      {kind === 'date' ? (
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            aria-label={`${label}是否按月分组`}
            checked={field.groupByMonth === true}
            onChange={(event) => {
              const next = { ...field };
              if (event.target.checked) {
                next.groupByMonth = true;
              } else {
                delete next.groupByMonth;
              }
              onChange(next);
            }}
          />
          是否按月分组
        </label>
      ) : null}
    </div>
  );
}
