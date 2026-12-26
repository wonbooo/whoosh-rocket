import { numericDistribution } from './moreCharts';
import { ArrowUp, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SuggestInput } from '@/components/shared/SuggestInput';
import type { FieldCatalog } from './catalog';
import { suggestedFields } from './fieldRecommendations';
import { FieldInput } from './FilterRows';
import { fieldOptions } from './filterOperators';
import { defaultFieldDisplay } from './model';
import { fieldLabels } from './presentation';
import { suggestColors } from './boardPresentation';
import type { BoardTheme } from './themes';
import type { Dataset, FieldRef } from './types';

interface Props {
  draft: Dataset;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  update: (patch: Partial<Dataset>) => void;
}

function QuickChoices({
  role,
  draft,
  catalog,
  theme,
  pick,
}: Omit<Props, 'update'> & {
  role: 'dimension' | 'measure' | 'columns' | 'series';
  pick: (key: string) => void;
}) {
  if (!catalog) return null;
  const fields = suggestedFields(catalog, role, draft.chartType)
    .filter((f) =>
      role === 'columns'
        ? !draft.columns.some((c) => c.field === f.key)
        : role === 'measure' || role === 'series'
          ? draft.dimension.field !== f.key &&
            (role !== 'measure' || draft.series?.field !== f.key)
          : true,
    )
    .slice(0, role === 'columns' ? 8 : 5);
  if (!fields.length) return null;
  return (
    <div className="mt-3 space-y-1.5 text-xs">
      <p style={{ color: theme.textMuted }}>
        {role === 'columns' ? '点选即可添加' : '常用字段'}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {fields.map((field) => (
          <button
            key={field.key}
            type="button"
            title={field.key}
            aria-pressed={
              role === 'columns' ? undefined : draft[role]?.field === field.key
            }
            className="max-w-full truncate rounded-md border px-2 py-1.5 hover:border-primary hover:text-primary aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
            onClick={() => pick(field.key)}
          >
            {field.name}
          </button>
        ))}
      </div>
    </div>
  );
}

const aggregates = [
  {
    id: 'sum',
    name: '求和',
    hint: '将选中字段的数值相加，例如数量或含税金额。',
  },
  { id: 'count', name: '行数', hint: '每一行算一次。同一张单据可能有多行。' },
  {
    id: 'billCount',
    name: '单据张数',
    hint: '同一张单据有多行也只算一张，按单据内码 FID 去重。',
  },
] as const;

export function AxisField({
  step,
  draft,
  theme,
  catalog,
  update,
}: Props & { step: 'dimension' | 'series' | 'measure' }) {
  const label = fieldLabels(draft.chartType)[step];
  const numeric = step === 'measure' || numericDistribution(draft.chartType);
  const ref = draft[step] ?? { field: '', display: 'name' };
  const change = (field: FieldRef) => update({ [step]: field });
  const samples = draft.chartType === 'boxplot';
  const needsField =
    samples || step !== 'measure' || draft.aggregation === 'sum';
  return (
    <div className="space-y-4">
      {step === 'measure' && !samples && (
        <div className="space-y-2">
          <div
            role="group"
            aria-label="统计方式"
            className="grid grid-cols-3 gap-1 rounded-lg p-1"
            style={{ background: theme.panelAlt }}
          >
            {aggregates.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={draft.aggregation === item.id}
                className="rounded-md px-1 py-2 text-sm transition-colors"
                style={
                  draft.aggregation === item.id
                    ? { background: theme.accent, color: theme.accentText }
                    : { color: theme.textMuted }
                }
                onClick={() => update({ aggregation: item.id })}
              >
                {item.name}
              </button>
            ))}
          </div>
          <p className="text-xs leading-5" style={{ color: theme.textMuted }}>
            {aggregates.find((a) => a.id === draft.aggregation)?.hint}
            {draft.aggregation === 'count' &&
            !draft.dimension.field &&
            !draft.filters.length
              ? ' 单一指标需要在「更多设置」中添加筛选条件，才能确定要统计的行。'
              : ''}
          </p>
        </div>
      )}
      {needsField && (
        <div>
          <FieldInput
            key={step}
            label={label}
            field={ref}
            catalog={catalog}
            theme={theme}
            kinds={numeric ? ['number'] : undefined}
            onChange={change}
          />
          <QuickChoices
            role={step}
            draft={draft}
            catalog={catalog}
            theme={theme}
            pick={(field) => {
              if (field !== ref.field)
                change({
                  field,
                  display: numeric
                    ? 'value'
                    : defaultFieldDisplay(catalog, field),
                });
            }}
          />
        </div>
      )}
    </div>
  );
}

const blank = (): FieldRef => ({ field: '', display: 'value' });
export function DetailFields({ draft, catalog, theme, update }: Props) {
  const columns = draft.columns;
  const replace = (i: number, column: FieldRef) =>
    update({ columns: columns.map((c, k) => (k === i ? column : c)) });
  const select = (i: number, field: string) => {
    if (columns[i]?.field === field) return;
    const column = { field, display: defaultFieldDisplay(catalog, field) };
    if (i < 0) update({ columns: [...columns, column] });
    else replace(i, column);
  };
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-sm">明细列</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={columns.length >= 256}
          onClick={() => update({ columns: [...columns, blank()] })}
        >
          <Plus aria-hidden />
          添加列
        </Button>
      </div>
      {columns.map((column, i) => {
        const kind = catalog?.fields.find((f) => f.key === column.field)?.kind;
        return (
          <div
            key={i}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1 gap-y-1.5 rounded-lg border p-2"
            style={{ borderColor: theme.border }}
          >
            <SuggestInput
              aria-label={`第 ${i + 1} 列`}
              value={column.field}
              placeholder="列字段"
              options={fieldOptions(catalog)}
              colors={suggestColors(theme)}
              onChange={(field) => select(i, field)}
            />
            <Button
              size="icon"
              variant="ghost"
              type="button"
              aria-label={`上移第 ${i + 1} 列`}
              disabled={!i}
              onClick={() => {
                const next = columns.slice();
                [next[i - 1], next[i]] = [next[i], next[i - 1]];
                update({ columns: next });
              }}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              type="button"
              aria-label={`移除第 ${i + 1} 列`}
              onClick={() =>
                update({ columns: columns.filter((_, k) => k !== i) })
              }
            >
              <X aria-hidden />
            </Button>
            {column.field && (!kind || kind === 'number' || column.sum) && (
              <label
                className="col-span-3 inline-flex w-fit items-center gap-2 text-xs"
                style={{ color: theme.textMuted }}
              >
                <input
                  type="checkbox"
                  aria-label={`求和 ${column.field}`}
                  checked={column.sum === true}
                  onChange={(e) => {
                    const next = { ...column };
                    if (e.target.checked) next.sum = true;
                    else delete next.sum;
                    replace(i, next);
                  }}
                />
                表尾显示合计
              </label>
            )}
          </div>
        );
      })}
      {columns.length < 256 && (
        <QuickChoices
          role="columns"
          draft={draft}
          catalog={catalog}
          theme={theme}
          pick={(key) =>
            select(
              columns.findIndex((c) => !c.field),
              key,
            )
          }
        />
      )}
    </div>
  );
}
