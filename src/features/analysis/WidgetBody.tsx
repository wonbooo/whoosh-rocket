import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WidgetChart } from './WidgetChart';
import { chartName } from './chartGuide';
import { ChartSketch } from './ChartSketch';
import { presentationOf } from './presentation';
import type { BoardTheme } from '@/features/analysis/themes';
import type { Dataset, Filter, Widget } from '@/features/analysis/types';
import { panelStyle, widgetTitle } from './boardPresentation';

export function WidgetBody({
  widget,
  onConfigure,
  datasets,
  filters,
  theme,
}: {
  widget: Widget;
  onConfigure: (widget: Widget) => void;
  datasets: Dataset[];
  filters: Filter[];
  theme: BoardTheme;
}) {
  const dataset = datasets.find((item) => item.id === widget.datasetId);
  if (
    !dataset ||
    widget.sources.some((id) => !datasets.some((d) => d.id === id && d.formId))
  ) {
    return (
      <p className="text-sm" style={{ color: theme.textMuted }}>
        数据源缺失，已暂停合并查询。
      </p>
    );
  }
  if (!dataset.formId.trim()) {
    const detail = presentationOf(dataset) === 'detail';
    return (
      <button
        type="button"
        className="group flex h-full min-h-20 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-2 text-center transition-colors hover:bg-primary/5 focus-visible:outline-offset-2"
        style={{ borderColor: theme.border }}
        aria-label={`配置${detail ? '明细表' : chartName(dataset.chartType)}，选择表单和字段`}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => onConfigure(widget)}
      >
        {detail ? (
          <span
            aria-hidden
            className="grid h-24 max-h-[45%] w-52 max-w-[75%] grid-cols-3 gap-1 overflow-hidden rounded-lg border p-2"
          >
            {Array.from({ length: 12 }, (_, i) => (
              <span
                key={i}
                className={
                  i < 3
                    ? 'rounded-sm bg-primary/30'
                    : 'rounded-sm bg-primary/10'
                }
              />
            ))}
          </span>
        ) : (
          <span
            aria-hidden
            className="h-32 max-h-[48%] w-full min-h-0 opacity-65 transition-opacity group-hover:opacity-100"
          >
            <ChartSketch type={dataset.chartType} theme={theme} />
          </span>
        )}
        <span className="text-xs" style={{ color: theme.textMuted }}>
          {detail ? '明细表' : chartName(dataset.chartType)}示意 · 待配置
        </span>
        <span
          className="rounded-md px-3 py-1.5 text-xs font-medium"
          style={{ background: theme.accent, color: theme.accentText }}
        >
          选择表单和字段
        </span>
      </button>
    );
  }
  return (
    <WidgetChart
      dataset={dataset}
      chartType={widget.chartType}
      sources={widget.sources
        .map((id) => datasets.find((item) => item.id === id))
        .filter((item): item is Dataset => Boolean(item))}
      filters={filters}
      theme={theme}
    />
  );
}

export function WidgetTabs({
  members,
  editing,
  onRemove,
  datasets,
  filters,
  theme,
  onConfigure,
  onDetach,
  onExpand,
}: {
  members: Widget[];
  editing: boolean;
  onRemove: (widget: Widget) => void;
  datasets: Dataset[];
  filters: Filter[];
  theme: BoardTheme;
  onConfigure: (widget: Widget) => void;
  onDetach: (widget: Widget) => void;
  onExpand: (widget: Widget) => void;
}) {
  const [active, setActive] = useState(members[0]?.id ?? '');
  const current = members.find((member) => member.id === active) ?? members[0];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-center gap-1">
        <div className="widget-drag flex min-w-0 flex-1 cursor-move gap-1 overflow-auto">
          {members.map((member) => {
            const selected = member.id === current?.id;
            return (
              <button
                key={member.id}
                type="button"
                className="shrink-0 rounded-md px-2.5 py-1 text-xs"
                style={{
                  background: selected ? theme.accent : theme.panelAlt,
                  color: selected ? theme.accentText : theme.textMuted,
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => setActive(member.id)}
              >
                {widgetTitle(member, datasets)}
              </button>
            );
          })}
        </div>
        {current ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="放大"
              aria-label="放大"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => onExpand(current)}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="配置数据集"
              aria-label="配置数据集"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => onConfigure(current)}
            >
              <Settings className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="拆出来单独显示"
              disabled={!editing}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => onDetach(current)}
            >
              拆出
            </Button>
            {editing ? (
              <Button
                variant="ghost"
                size="sm"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => onRemove(current)}
              >
                移除
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {current ? (
          <WidgetBody
            widget={current}
            onConfigure={onConfigure}
            datasets={datasets}
            filters={filters}
            theme={theme}
          />
        ) : null}
      </div>
    </div>
  );
}

export function ExpandedWidget({
  widget,
  datasets,
  filters,
  theme,
  onClose,
  onConfigure,
}: {
  widget: Widget;
  datasets: Dataset[];
  filters: Filter[];
  theme: BoardTheme;
  onClose: () => void;
  onConfigure: (widget: Widget) => void;
}) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col p-6"
      style={{ background: theme.background, color: theme.text }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-medium">{widget.title}</h2>
        <div className="flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="缩小"
            aria-label="缩小"
            onClick={onClose}
          >
            <Minimize2 className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="配置数据集"
            aria-label="配置数据集"
            onClick={() => onConfigure(widget)}
          >
            <Settings className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto rounded-xl border p-4"
        style={panelStyle(theme)}
      >
        <WidgetBody
          widget={widget}
          onConfigure={onConfigure}
          datasets={datasets}
          filters={filters}
          theme={theme}
        />
      </div>
    </div>
  );
}
