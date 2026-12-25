import { useId } from 'react';
import { chartFill, type ChartPalette } from './chartSpec';

const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });

/** 表单没有目标值。表盘与水位按实际数值自动定标，不计算完成率。 */
function scale(value: number) {
  const magnitude = Math.abs(value);
  const base = magnitude ? 10 ** Math.floor(Math.log10(magnitude)) : 1;
  const upper =
    [1, 2, 5, 10]
      .map((multiplier) => multiplier * base)
      .find((n) => Number.isFinite(n) && n >= magnitude) ?? magnitude;
  const lower = value < 0 ? -upper : 0;
  return {
    lower,
    upper,
    fraction: lower ? (value / upper + 1) / 2 : value / upper,
  };
}

export function MetricGauge({
  type,
  value,
  unit,
  palette,
  seed,
}: {
  type: 'liquid' | 'gauge';
  value: number;
  unit: string;
  palette?: ChartPalette;
  seed: string;
}) {
  const id = useId();
  if (!Number.isFinite(value))
    return <p role="alert">数值超出显示范围，请缩小筛选范围。</p>;
  const { lower, upper, fraction } = scale(value);
  const color = chartFill(seed, palette?.colors ?? []);
  const track = palette?.grid ?? '#dce8e8';
  const line = 'M 16 82 A 64 64 0 0 1 144 82';
  const level = 94 - 88 * fraction;
  const caption = format.format(value) + (unit ? ' ' + unit : '');
  const range =
    '自动刻度 ' + format.format(lower) + ' 至 ' + format.format(upper);
  return (
    <div
      className="flex h-full min-h-0 flex-col items-center justify-center gap-1"
      role="img"
      aria-label={caption + '，' + range}
    >
      <svg
        className="min-h-0 w-full max-w-[280px] flex-1"
        viewBox="0 0 160 100"
        aria-hidden="true"
      >
        {type === 'gauge' ? (
          <>
            <path
              d={line}
              fill="none"
              stroke={track}
              strokeWidth="12"
              strokeLinecap="round"
            />
            {fraction > 0 && (
              <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth="12"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={fraction * 100 + ' 100'}
              />
            )}
            <g transform={'rotate(' + (fraction * 180 - 90) + ' 80 82)'}>
              <path d="M 76 82 L 80 31 L 84 82 Z" fill={color} />
              <circle cx="80" cy="82" r="6" fill={color} />
            </g>
          </>
        ) : (
          <>
            <defs>
              <clipPath id={id}>
                <circle cx="80" cy="50" r="44" />
              </clipPath>
            </defs>
            <circle
              cx="80"
              cy="50"
              r="47"
              fill="none"
              stroke={color}
              strokeWidth="2"
            />
            <g clipPath={'url(#' + id + ')'}>
              <circle cx="80" cy="50" r="44" fill={color} opacity=".08" />
              {fraction > 0 && (
                <path
                  d={
                    fraction >= 1
                      ? 'M 36 6 H 124 V 94 H 36 Z'
                      : 'M 36 ' + level + ' q 22 -8 44 0 t 44 0 V 100 H 36 Z'
                  }
                  fill={color}
                  opacity=".85"
                />
              )}
            </g>
          </>
        )}
      </svg>
      <strong className="max-w-full break-all text-center text-[clamp(1rem,5cqh,2rem)] leading-none tabular-nums">
        {caption}
      </strong>
      <span className="text-xs" style={{ color: palette?.muted }}>
        {range}
      </span>
    </div>
  );
}
