import { numericDistribution } from './moreCharts';
import type { ReactNode } from 'react';
import { Database, MousePointer2, PencilLine } from 'lucide-react';
import { ChartSketch } from './ChartSketch';
import { chartShape, type Presentation } from './presentation';
import {
  fieldCaption,
  stepCaption,
  type GuideStep,
  type Step,
} from './chartGuide';
import { panelStyle } from './boardPresentation';
import type { FieldCatalog } from './catalog';
import type { BoardTheme } from './themes';
import type { Dataset } from './types';

function TableSketch({
  dataset,
  catalog,
  theme,
}: {
  dataset: Dataset;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
}) {
  const selected = dataset.columns.some((c) => c.field);
  const labels = selected
    ? dataset.columns.map((c) => fieldCaption(c.field, catalog) || '待选择')
    : ['列 1', '列 2', '列 3'];
  return (
    <div
      aria-hidden
      className="w-full overflow-x-auto rounded-lg border"
      style={{ borderColor: theme.border }}
    >
      <div
        className="grid min-w-full"
        style={{
          gridTemplateColumns: `repeat(${labels.length}, minmax(76px,1fr))`,
        }}
      >
        {labels.map((label, i) => (
          <div key={i} className="min-w-0">
            <div
              title={label}
              className="truncate border-b px-2 py-3 text-xs font-medium"
              style={{
                color: selected ? theme.accent : theme.textMuted,
                background: theme.panelAlt,
                borderColor: theme.border,
              }}
            >
              {label}
            </div>
            {[45, 67, 80, 55, 71].map((width, j) => (
              <div
                key={j}
                className="border-b px-3 py-4 last:border-0"
                style={{ borderColor: theme.border }}
              >
                <div
                  className="h-2 rounded"
                  style={{
                    background: theme.textMuted,
                    width: `${((width + i * 13) % 62) + 24}%`,
                    opacity: selected ? 0.28 : 0.12,
                  }}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function GuideCanvas({
  dataset,
  catalog,
  theme,
  mode,
  steps,
  active,
  onSelect,
  preview,
  onShowSketch,
}: {
  dataset: Dataset;
  catalog: FieldCatalog | null;
  theme: BoardTheme;
  mode: Presentation;
  steps: Step[];
  active: GuideStep;
  onSelect: (id: GuideStep) => void;
  preview: ReactNode;
  onShowSketch: () => void;
}) {
  const type = dataset.chartType;
  const shape = chartShape(type);
  const detail = mode === 'detail';
  const cartesian =
    !detail &&
    (shape === 'matrix' ||
      shape === 'category' ||
      shape === 'sequence' ||
      shape === 'distribution') &&
    type !== 'radar';
  const horizontal = type === 'bar-horizontal';
  const y = horizontal
    ? 'dimension'
    : shape === 'matrix'
      ? 'series'
      : 'measure';
  const x = horizontal ? 'measure' : 'dimension';
  const pin = (id: GuideStep) => {
    const step = steps.find((s) => s.id === id);
    if (!step) return null;
    const selected = id === active;
    const count =
      id === 'columns' ? dataset.columns.filter((c) => c.field).length : 0;
    const value =
      id === 'columns'
        ? count
          ? '已选 ' + count + ' 列'
          : ''
        : stepCaption(id, dataset, catalog);
    const label = value
      ? step.label + ' · ' + value
      : {
          source: '选择表单',
          columns: '选择明细列',
          dimension: step.label + ' · 选字段',
          measure: step.label + ' · 选指标',
          series: step.label + ' · 选字段',
          review: '',
        }[id];
    return (
      <button
        type="button"
        aria-label={`图中配置${step.label}`}
        aria-current={selected ? 'step' : undefined}
        title={label}
        onClick={() => onSelect(id)}
        className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors hover:border-primary hover:shadow-sm focus-visible:outline-offset-2"
        style={{
          background: selected ? theme.accent : theme.panelAlt,
          color: selected ? theme.accentText : theme.text,
          borderColor: selected ? theme.accent : theme.border,
          boxShadow: selected
            ? `0 0 0 3px color-mix(in srgb,${theme.accent} 15%, transparent)`
            : undefined,
        }}
      >
        {id === 'source' ? (
          <Database aria-hidden className="size-3.5 shrink-0" />
        ) : null}
        <span className="max-w-[15rem] truncate font-medium">{label}</span>
        {selected ? (
          <MousePointer2 aria-hidden className="size-3.5 shrink-0" />
        ) : (
          <PencilLine aria-hidden className="size-3 shrink-0 opacity-70" />
        )}
      </button>
    );
  };
  return (
    <section
      aria-label={preview ? '数据预览' : '配置示意图'}
      className="flex min-w-0 flex-col rounded-xl border p-3 sm:p-5"
      style={panelStyle(theme)}
    >
      <div className="mb-2 sm:mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
        {pin('source')}
        {preview ? (
          <button
            type="button"
            className="rounded-md border px-2 py-1 text-xs"
            onClick={onShowSketch}
          >
            返回示意图
          </button>
        ) : (
          <span className="text-xs" style={{ color: theme.textMuted }}>
            示意图 · 示例数据
          </span>
        )}
      </div>
      {preview ? (
        <div className="min-w-0 flex-1">{preview}</div>
      ) : (
        <>
          <div
            className="flex min-w-0 flex-1 flex-col justify-center gap-1 sm:gap-3 rounded-lg border border-dashed p-2 sm:p-4"
            style={{ borderColor: theme.border }}
          >
            {detail ? (
              <TableSketch dataset={dataset} catalog={catalog} theme={theme} />
            ) : (
              <>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  {cartesian
                    ? pin(y)
                    : shape === 'single'
                      ? null
                      : pin('dimension')}
                  {shape === 'matrix' ? pin('measure') : null}
                  {numericDistribution(type) ? (
                    <span
                      className="text-xs"
                      style={{ color: theme.textMuted }}
                    >
                      频次 · 自动计算
                    </span>
                  ) : null}
                  {shape === 'category' &&
                  (dataset.series || dataset.seriesCases.length > 0) ? (
                    <span
                      className="max-w-full truncate text-xs"
                      style={{ color: theme.textMuted }}
                    >
                      图例 ·{' '}
                      {dataset.seriesCases.length
                        ? '按条件拆分'
                        : stepCaption('series', dataset, catalog)}
                    </span>
                  ) : null}
                </div>
                <div className="h-[clamp(6rem,16vh,9rem)] min-w-0 md:h-[clamp(9rem,27vh,17rem)]">
                  <ChartSketch
                    type={type}
                    theme={theme}
                    active={active}
                    split={!!dataset.series || !!dataset.seriesCases.length}
                  />
                </div>
              </>
            )}
            <div className="flex min-w-0 justify-center">
              {detail ? pin('columns') : cartesian ? pin(x) : pin('measure')}
            </div>
          </div>
          <p
            className="mt-3 hidden text-center text-xs md:block"
            style={{ color: theme.textMuted }}
          >
            点击图中标记可切换配置项。完成后点「预览」查看实际数据。
          </p>
        </>
      )}
    </section>
  );
}
