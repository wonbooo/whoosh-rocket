import { ChartSettings, TableSettings } from './ChartSettings';
import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, Sparkles } from 'lucide-react';
import { useDecision } from '@/components/shared/useDecision';
import { usePendingWork } from '@/lib/usePendingWork';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { resolveDataset, validateDataset } from './model';
import { presentDataset, presentationOf } from './presentation';
import type { BoardTheme } from './themes';
import type { Dataset, Filter } from './types';
import type { BoardScope } from './boardScope';
import { panelStyle } from './boardPresentation';
import {
  guideSteps,
  stepIssue,
  clearSourceFields,
  type GuideStep,
} from './chartGuide';
import { AdvancedFields } from './AdvancedFields';
import { AxisField, DetailFields } from './GuideFields';
import { GuideCanvas } from './GuideCanvas';
import { GuideSummary, SourceStep, StepBar } from './GuideControls';
import { useGuideCatalog } from './useGuideCatalog';
import { useGuidePreview } from './GuidePreview';
import { FieldAdvisor } from './FieldAdvisor';

export function DatasetEditor({
  dataset,
  theme,
  boardScope,
  boardFilters,
  merged,
  onCancel,
  onSave,
}: {
  dataset: Dataset;
  theme: BoardTheme;
  boardScope?: BoardScope;
  boardFilters?: Filter[];
  merged?: boolean;
  onCancel: () => void;
  onSave: (dataset: Dataset) => void;
}) {
  const decision = useDecision();
  const [draft, setDraft] = useState(dataset);
  // 空白明细表即使暂时删光列，也要留在选列步骤。
  const mode = presentationOf(dataset);
  const fields = useGuideCatalog(draft.formId);
  const { catalog } = fields;
  const steps = guideSteps(dataset.chartType, mode, catalog);
  const presented = useMemo(
    () => resolveDataset(presentDataset(draft, mode), catalog),
    [draft, mode, catalog],
  );
  const [active, setActive] = useState<GuideStep>(
    () =>
      steps.find((step) => stepIssue(step.id, dataset, null))?.id ?? 'review',
  );
  const index = steps.findIndex((s) => s.id === active);
  const current = steps[index];
  const [issue, setIssue] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [advising, setAdvising] = useState(false);
  const preview = useGuidePreview(
    presented,
    catalog,
    theme,
    boardScope,
    boardFilters,
  );
  const changed = JSON.stringify(dataset) !== JSON.stringify(draft);
  usePendingWork('数据集草稿', changed);
  const update = (patch: Partial<Dataset>) => {
    setIssue('');
    setDraft((prev) => ({ ...prev, ...patch }));
  };
  const chooseSource = async (id: string) => {
    const formId = id.trim();
    if (formId === draft.formId) return;
    const hasFields =
      draft.dimension.field ||
      draft.measure.field ||
      draft.series ||
      draft.columns.some((c) => c.field) ||
      draft.filters.length ||
      draft.seriesCases.length;
    if (hasFields) {
      const confirmed = await decision.confirm(
        '更换表单会清除当前图表的字段、明细列和筛选条件。仍可返回看板放弃未保存的更改。',
        '更换数据源？',
        '更换表单',
      );
      if (!confirmed) return;
      update({
        ...clearSourceFields(formId),
        origin: undefined,
        followUp: undefined,
        ...(mode === 'detail'
          ? { columns: [{ field: '', display: 'value' }], aggregation: 'count' }
          : {}),
      });
      setAdvanced(false);
    } else update({ formId });
    setActive('source');
  };
  const firstMissing = () =>
    steps.find((step) => stepIssue(step.id, presented, catalog));
  const navigate = (id: GuideStep) => {
    preview.close();
    setIssue('');
    if (id !== 'source' && stepIssue('source', presented, catalog)) {
      setActive('source');
      setIssue(stepIssue('source', presented, catalog));
      return;
    }
    if (id === 'review') {
      const missing = firstMissing();
      if (missing) {
        setActive(missing.id);
        setIssue(stepIssue(missing.id, presented, catalog));
        return;
      }
    }
    setActive(id);
  };
  const next = () => {
    const problem = stepIssue(active, presented, catalog);
    if (problem) {
      setIssue(problem);
      return;
    }
    navigate(steps[index + 1].id);
  };
  const validate = () => {
    const missing = firstMissing();
    if (missing) {
      navigate(missing.id);
      setIssue(stepIssue(missing.id, presented, catalog));
      return false;
    }
    const check = validateDataset(presented, mode, catalog);
    if (!check.valid) {
      if (/条件|过滤|拆分/.test(check.message)) setAdvanced(true);
      setIssue(check.message);
      return false;
    }
    setIssue('');
    return true;
  };
  const back = async () => {
    if (
      !changed ||
      (await decision.confirm('当前数据集的修改尚未保存。放弃并返回看板？'))
    )
      onCancel();
  };
  const common = {
    dataset: presented,
    steps,
    theme,
    catalog,
    onSelect: navigate,
  };
  const fieldProps = { draft, catalog, theme, update };
  const muted = { color: theme.textMuted };
  return (
    <div className="mx-auto flex min-w-0 max-w-[90rem] flex-col gap-4">
      {decision.dialog}
      <header className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void back()}
        >
          <ArrowLeft aria-hidden />
          返回看板
        </Button>
        <span aria-hidden className="mx-1 h-4 border-l" />
        <Input
          aria-label="数据集名称"
          maxLength={256}
          className="h-9 min-w-32 max-w-xs flex-1 border-transparent bg-transparent text-base font-semibold shadow-none hover:border-input"
          value={draft.name}
          onChange={(e) => update({ name: e.target.value })}
        />
        <div className="ml-auto">
          <StepBar {...common} active={active} />
        </div>
      </header>

      <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(19rem,39%)]">
        <GuideCanvas
          {...common}
          active={active}
          mode={mode}
          preview={preview.content}
          onShowSketch={preview.close}
        />
        <section
          aria-label="当前步骤"
          className="flex min-w-0 flex-col gap-4 rounded-xl border p-4 sm:p-5"
          style={panelStyle(theme)}
        >
          <div aria-live="polite" className="space-y-2">
            <p className="text-xs font-medium" style={{ color: theme.accent }}>
              第 {index + 1} 步 / 共 {steps.length} 步
            </p>
            <h2 className="text-lg font-semibold">{current.question}</h2>
            <p className="text-sm leading-6" style={muted}>
              {current.hint}
            </p>
          </div>
          {!fields.connected && catalog && active !== 'source' && (
            <p className="text-xs" style={muted}>
              离线示例字段 · 连接后以实际表单为准
            </p>
          )}
          {active !== 'source' &&
            fields.connected &&
            (fields.loading || fields.error) && (
              <div role="status" className="text-xs leading-5" style={muted}>
                {fields.loading ? (
                  '正在读取字段…'
                ) : (
                  <>
                    {catalog
                      ? '字段刷新失败，仍使用已读字段。'
                      : '读取字段失败，可以重试或手动输入字段标识。'}
                    <button
                      type="button"
                      className="ml-1 underline"
                      onClick={fields.reload}
                    >
                      重新读取
                    </button>
                  </>
                )}
              </div>
            )}
          {active === 'review' && merged && (
            <p role="note" className="text-xs leading-5" style={muted}>
              当前只预览此数据集。返回看板后可查看与其他来源的合并结果。
            </p>
          )}
          {active === 'review' && preview.scopeNote && (
            <p role="note" className="text-xs leading-5" style={muted}>
              {preview.scopeNote}
            </p>
          )}
          {active === 'source' ? (
            <SourceStep
              formId={draft.formId}
              fields={fields}
              theme={theme}
              onChange={(id) => void chooseSource(id)}
            />
          ) : active === 'columns' ? (
            <DetailFields {...fieldProps} />
          ) : active === 'review' ? (
            <>
              <GuideSummary {...common} />
              {mode === 'detail' ? (
                <TableSettings
                  value={draft.tableView}
                  choose={(tableView) => update({ tableView })}
                />
              ) : (
                <ChartSettings
                  type={draft.chartType}
                  theme={theme}
                  look={draft.chartStyle}
                  choose={(chartStyle) => update({ chartStyle })}
                />
              )}
            </>
          ) : (
            <AxisField {...fieldProps} step={active} />
          )}
          {catalog && catalog.fields.length > 0 && fields.connected && (
            <button
              type="button"
              className="inline-flex w-fit items-center gap-1.5 rounded-md py-1 text-sm font-medium hover:underline"
              style={{ color: theme.accent }}
              onClick={() => setAdvising(true)}
            >
              <Sparkles aria-hidden className="size-4" />
              FreeLLM 推荐字段
            </button>
          )}
          {issue && (
            <p
              className="break-words rounded-md bg-destructive/5 p-2 text-sm text-destructive"
              role="alert"
            >
              {issue}
            </p>
          )}
          <div
            className="mt-1 flex flex-wrap items-center justify-end gap-2 border-t pt-4"
            style={{ borderColor: theme.border }}
          >
            {index > 0 && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className="mr-auto"
                onClick={() => navigate(steps[index - 1].id)}
              >
                上一步
              </Button>
            )}
            {active !== 'review' ? (
              <Button type="button" onClick={next}>
                下一步
                <ArrowRight aria-hidden />
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={preview.busy}
                  onClick={() => {
                    if (!validate()) return;
                    if (!fields.connected) {
                      setIssue('请先连接金蝶，再预览实际数据。');
                      return;
                    }
                    void preview.run();
                  }}
                >
                  <Eye aria-hidden />
                  {preview.busy ? '查询中…' : '预览'}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    if (validate()) onSave(presented);
                  }}
                >
                  保存数据集
                </Button>
              </>
            )}
          </div>
          {active === 'review' && (
            <p className="text-xs leading-5" style={muted}>
              保存数据集后，回到看板点击「保存布局」保留修改。
            </p>
          )}
        </section>
      </div>
      <AdvancedFields
        {...fieldProps}
        mode={mode}
        open={advanced}
        onOpenChange={setAdvanced}
      />
      {advising && fields.connected && catalog && (
        <FieldAdvisor
          dataset={draft}
          mode={mode}
          catalog={catalog}
          onClose={() => setAdvising(false)}
          onApply={(next) => {
            preview.close();
            setIssue('');
            setDraft(next);
            setAdvising(false);
            setActive('review');
          }}
        />
      )}
    </div>
  );
}
