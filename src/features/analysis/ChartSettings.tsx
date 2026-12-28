import { RotateCcw } from 'lucide-react';
import {
  chartControls,
  canTexture,
  chartColors,
  chartPalettes,
  defaultChartStyle,
  finishes,
  finishNames,
  indicator,
  paletteNames,
  type ChartStyle,
} from './chartStyles';
import type { BoardTheme } from './themes';
import type { ChartType } from './types';

export function TableSettings({
  value,
  choose,
}: {
  value?: 'plain' | 's2';
  choose: (view: 'plain' | 's2') => void;
}) {
  return (
    <fieldset className="mt-2 text-sm">
      <legend className="mb-2 font-medium">默认表格视图</legend>
      <div className="flex gap-2">
        {(['plain', 's2'] as const).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === (value ?? 'plain')}
            onClick={() => choose(key)}
            className="rounded-lg border px-3 py-2 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
          >
            {key === 'plain' ? '普通表格' : 'S2 明细表'}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        S2 可以冻结首列、拖动列宽和复制选区。两种视图沿用相同的分页与合计。
      </p>
    </fieldset>
  );
}

export function ChartSettings({
  type,
  theme,
  paletteOnly = false,
  look = defaultChartStyle,
  choose,
}: {
  type: ChartType;
  theme: BoardTheme;
  paletteOnly?: boolean;
  look?: ChartStyle;
  choose: (v: ChartStyle) => void;
}) {
  const patch = (changes: Partial<ChartStyle>) =>
    choose({ ...look, ...changes });
  const metric = indicator(type);
  const textures = canTexture(type);
  const controls = chartControls(type, look);
  return (
    <section
      data-guide="look"
      aria-label="图表样式"
      className="min-w-0 space-y-3"
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">图表配色</span>
        <button
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
          type="button"
          onClick={() =>
            paletteOnly
              ? patch({ palette: defaultChartStyle.palette })
              : choose(defaultChartStyle)
          }
        >
          <RotateCcw size={13} />
          {paletteOnly ? '还原配色' : '还原样式'}
        </button>
      </div>
      <div
        className="grid grid-cols-[repeat(auto-fit,minmax(77px,1fr))] gap-1.5"
        role="group"
        aria-label="选择配色"
      >
        {paletteNames.map((key) => {
          const colors =
            key === 'auto' ? theme.colors : chartColors(key, theme.dark);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={key === look.palette}
              onClick={() => patch({ palette: key })}
              className="flex min-w-0 flex-col gap-1.5 rounded-lg border p-1.5 text-xs text-muted-foreground hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary"
            >
              <span
                className="flex h-2.5 w-full overflow-hidden rounded"
                aria-hidden
              >
                {colors.slice(0, 5).map((color, i) => (
                  <i className="flex-1" key={i} style={{ background: color }} />
                ))}
              </span>
              <span className="w-full truncate">{chartPalettes[key][0]}</span>
            </button>
          );
        })}
      </div>
      {!paletteOnly && !metric && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="选择画笔"
        >
          <span className="mr-1 text-xs font-medium">画笔</span>
          {(textures ? finishes : finishes.slice(0, 1)).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === (textures ? look.finish : 'classic')}
              onClick={() => patch({ finish: key })}
              className="rounded-md border px-2.5 py-1.5 text-xs hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              {finishNames[key]}
            </button>
          ))}
          {!textures && (
            <span className="text-xs text-muted-foreground">
              此图使用标准画笔。
            </span>
          )}
        </div>
      )}
      {!paletteOnly && !metric && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {(['labels', 'grid', 'animation'] as const).map(
            (id, i) =>
              controls[id] && (
                <label
                  key={id}
                  className="flex cursor-pointer items-center gap-1.5"
                >
                  <input
                    type="checkbox"
                    className="accent-[var(--metric)]"
                    checked={
                      look[id] ??
                      (id === 'grid' ||
                        (id === 'labels' && controls.labelsDefault))
                    }
                    onChange={(e) => patch({ [id]: e.target.checked })}
                  />
                  {['数据标签', '网格线', '入场动画'][i]}
                </label>
              ),
          )}
          {textures && !controls.animation && (
            <span className="text-muted-foreground">
              手绘和纹理使用静态绘制。
            </span>
          )}
        </div>
      )}
    </section>
  );
}
