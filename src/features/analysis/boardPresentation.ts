import type { SuggestColors } from '@/components/shared/SuggestInput';
import type { BoardTheme } from '@/features/analysis/themes';
import type { Dataset, Widget } from '@/features/analysis/types';

export function panelStyle(theme: BoardTheme): React.CSSProperties {
  return {
    background: theme.panel,
    borderColor: theme.border,
    color: theme.text,
    boxShadow: theme.dark
      ? `0 0 24px ${theme.accent}14`
      : '0 1px 2px rgba(0, 0, 0, 0.05)',
  };
}

export function suggestColors(theme: BoardTheme): SuggestColors {
  return {
    panel: theme.panel,
    panelAlt: theme.panelAlt,
    border: theme.border,
    text: theme.text,
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

export function duplicateName(name: string, names: string[]): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && names.some((item) => item.trim() === trimmed);
}

export function widgetTitle(widget: Widget, datasets: Dataset[]): string {
  const name = datasets
    .find((dataset) => dataset.id === widget.datasetId)
    ?.name.trim();
  return name || widget.title || '未命名图表';
}
