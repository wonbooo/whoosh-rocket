import { useId, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { ChartSketch } from './ChartSketch';
import { chartExamples, chartName } from './chartGuide';
import { collection } from './moreCharts';
import { CHART_TYPES } from './chartSpec';
import type { ChartType } from './types';
import type { BoardTheme } from './themes';

const common: ChartType[] = [
  'bar',
  'line',
  'pie',
  'kpi',
  'bar-horizontal',
  'bar-stacked',
  'area',
  'donut',
];
const all: ChartType[] = collection.flatMap(([, keys]) => [...keys]);
export function ChartPicker({
  type,
  choose,
  theme,
  studio = false,
}: {
  type: ChartType;
  choose: (type: ChartType) => void;
  theme: BoardTheme;
  studio?: boolean;
}) {
  const name = useId();
  const [expanded, toggle] = useState(studio);
  const [category, filter] = useState('');
  const [input, search] = useState('');
  const query = input.trim().toLocaleLowerCase();
  const candidates =
    expanded || query
      ? (collection.find(([label]) => label === category)?.[1] ?? all)
      : common.includes(type)
        ? common
        : [...common, type];
  const shown = candidates.filter(
    (key) =>
      !query ||
      [chartName(key), key, chartExamples[key]]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">图表类型</legend>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label className="flex min-w-32 flex-1 items-center gap-2 rounded-lg border px-2.5 text-sm text-muted-foreground focus-within:border-primary">
          <Search aria-hidden size={15} />
          <input
            aria-label="搜索图表"
            className="w-0 min-w-0 flex-1 bg-transparent py-1.5 text-xs text-foreground outline-none"
            placeholder="搜图名或用途，如排名、占比"
            value={input}
            onChange={(e) => {
              search(e.target.value);
              filter('');
            }}
          />
          {input && (
            <button
              aria-label="清空搜索"
              type="button"
              onClick={() => search('')}
            >
              <X size={14} />
            </button>
          )}
        </label>
        {!studio && (
          <button
            type="button"
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 py-1 text-xs font-medium text-primary"
            onClick={() => {
              toggle(!expanded);
              search('');
              filter('');
            }}
          >
            {expanded
              ? '收起更多图表'
              : '更多图表（' + (CHART_TYPES.length - common.length) + '）'}
            <ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
          </button>
        )}
      </div>
      {expanded && (
        <div
          role="group"
          aria-label="按用途筛选图表"
          className="mb-3 flex flex-wrap gap-1"
        >
          {['', ...collection.map(([label]) => label)].map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={category === item}
              onClick={() => {
                filter(item);
                search('');
              }}
              className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {item || '全部 ' + all.length}
            </button>
          ))}
        </div>
      )}
      {!studio && (
        <p
          className="mb-2 text-xs leading-5 text-muted-foreground"
          aria-live="polite"
        >
          {chartName(type)} · {chartExamples[type]}
        </p>
      )}
      <div
        className={
          studio
            ? 'grid max-h-[clamp(17rem,56vh,45rem)] grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain pr-1'
            : 'grid grid-cols-3 gap-2 sm:grid-cols-4'
        }
      >
        {shown.map((key) => (
          <label
            key={key}
            title={chartExamples[key]}
            className="relative flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-center text-xs transition-colors hover:border-primary/60 hover:bg-muted/60 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:font-medium has-[:checked]:text-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring"
          >
            <input
              className="absolute inset-0 z-[1] h-full w-full cursor-pointer opacity-0"
              type="radio"
              name={name}
              value={key}
              checked={type === key}
              onChange={() => choose(key)}
            />
            <div className="h-10 w-full max-w-20">
              <ChartSketch mini type={key} theme={theme} />
            </div>
            {chartName(key)}
            {type === key && (
              <Check aria-hidden className="absolute right-1 top-1 size-3.5" />
            )}
          </label>
        ))}
      </div>
      {!shown.length && (
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          没有找到匹配的图表。
          <button
            type="button"
            onClick={() => {
              search('');
              filter('');
              toggle(true);
            }}
            className="text-primary underline"
          >
            查看全部
          </button>
        </div>
      )}
    </fieldset>
  );
}
