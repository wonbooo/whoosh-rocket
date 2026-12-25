import { Check, ChevronRight, RefreshCw } from 'lucide-react';
import { SuggestInput } from '@/components/shared/SuggestInput';
import { Button } from '@/components/ui/button';
import { frequentForms } from './exampleCatalog';
import { FORM_OPTIONS, formLabel } from './forms';
import { isIdentifier } from './model';
import { suggestColors } from './boardPresentation';
import {
  stepCaption,
  stepIssue,
  type GuideStep,
  type Step,
} from './chartGuide';
import type { Dataset } from './types';
import type { BoardTheme } from './themes';
import type { FieldCatalog } from './catalog';
import type { useGuideCatalog } from './useGuideCatalog';

interface StepsProps {
  dataset: Dataset;
  catalog: FieldCatalog | null;
  steps: Step[];
  theme: BoardTheme;
  onSelect: (id: GuideStep) => void;
}
export function StepBar({
  dataset,
  catalog,
  steps,
  theme,
  active,
  onSelect,
}: StepsProps & { active: GuideStep }) {
  return (
    <nav
      aria-label="配置步骤"
      className="flex flex-wrap items-center gap-x-1 gap-y-2 text-xs sm:text-sm"
    >
      {steps.map((step, i) => {
        const selected = step.id === active;
        const done =
          step.id !== 'review' && !stepIssue(step.id, dataset, catalog);
        return (
          <div key={step.id} className="flex items-center gap-1">
            {i > 0 && (
              <ChevronRight aria-hidden className="size-3 opacity-40" />
            )}
            <button
              type="button"
              aria-current={selected ? 'step' : undefined}
              aria-label={`第 ${i + 1} 步，${step.label}`}
              onClick={() => onSelect(step.id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1.5 hover:bg-primary/5 sm:px-2"
              style={{
                color: selected
                  ? theme.accent
                  : done
                    ? theme.text
                    : theme.textMuted,
                fontWeight: selected ? 600 : 400,
              }}
            >
              <span
                className="grid size-5 place-items-center rounded-full border text-[11px]"
                style={{
                  color: selected
                    ? theme.accentText
                    : done
                      ? theme.accent
                      : theme.textMuted,
                  background: selected ? theme.accent : 'transparent',
                  borderColor: selected || done ? theme.accent : theme.border,
                }}
              >
                {done && !selected ? (
                  <Check className="size-3.5" aria-hidden />
                ) : (
                  i + 1
                )}
              </span>
              {step.label}
            </button>
          </div>
        );
      })}
    </nav>
  );
}

export function GuideSummary({
  dataset,
  catalog,
  steps,
  theme,
  onSelect,
}: StepsProps) {
  return (
    <div
      className="divide-y rounded-lg border px-3 text-sm"
      style={{ borderColor: theme.border }}
    >
      {steps
        .filter((step) => step.id !== 'review')
        .map((step) => (
          <button
            type="button"
            key={step.id}
            className="flex w-full items-center gap-3 py-2.5 text-left hover:text-primary"
            onClick={() => onSelect(step.id)}
          >
            <span
              className="w-16 shrink-0 text-xs"
              style={{ color: theme.textMuted }}
            >
              {step.label}
            </span>
            <span className="min-w-0 flex-1 break-words">
              {stepCaption(step.id, dataset, catalog) || '未选择'}
            </span>
            <ChevronRight
              aria-hidden
              className="size-3.5 shrink-0 opacity-50"
            />
          </button>
        ))}
    </div>
  );
}

const options = FORM_OPTIONS.map((o) => ({ value: o.id, label: formLabel(o) }));

export function SourceStep({
  formId,
  fields,
  theme,
  onChange,
}: {
  formId: string;
  fields: ReturnType<typeof useGuideCatalog>;
  theme: BoardTheme;
  onChange: (id: string) => void;
}) {
  const { connected, catalog, loading, error, reload } = fields;
  return (
    <div className="space-y-3 text-sm">
      <label className="grid gap-2" style={{ color: theme.textMuted }}>
        表单
        <SuggestInput
          aria-label="表单"
          value={formId}
          placeholder="输入中文名或标识筛选，如 销售订单"
          options={options}
          colors={suggestColors(theme)}
          onChange={onChange}
        />
      </label>
      {!formId && (
        <div className="flex flex-wrap gap-1.5">
          {frequentForms.map((item) => (
            <button
              key={item.id}
              type="button"
              className="rounded-lg border px-2.5 py-1.5 text-xs hover:border-primary hover:text-primary"
              onClick={() => onChange(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      {connected && formId && isIdentifier(formId) && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span
            className="text-xs"
            role="status"
            style={{ color: theme.textMuted }}
          >
            {loading
              ? '正在读取字段…'
              : catalog
                ? `已读取 ${catalog.fields.length} 个字段`
                : '可手动输入字段标识'}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={reload}
          >
            <RefreshCw aria-hidden />
            {catalog ? '重新读取' : '读取字段'}
          </Button>
        </div>
      )}
      {error && (
        <p
          className="break-words text-xs leading-5 text-destructive"
          role="alert"
        >
          {catalog ? '刷新失败，仍使用已读字段' : '读取字段失败'} · {error}
        </p>
      )}
      {!connected && (
        <p className="text-xs leading-5" style={{ color: theme.textMuted }}>
          {catalog
            ? '当前为离线示例字段，仅供体验。'
            : formId
              ? '此表单暂无示例字段，可以手动输入字段标识。'
              : '点击上方常用表单可试用离线示例字段。'}
          连接金蝶后可读取实际字段、使用推荐和预览数据。
        </p>
      )}
    </div>
  );
}
