import { formatStockPercent, formatStockPrice } from '../../stocks/format';
import {
  barRange,
  movingAverage,
  sparkRange,
  sparkTone,
} from '../../stocks/spark';
import type { KlinePeriod, StockBar } from '../../stocks/tencent';

const TONE_TEXT = {
  up: 'text-[#d94f3d]',
  down: 'text-[#2e9e4f]',
  flat: 'text-[rgba(43,43,43,0.5)]',
} as const;

const PERIODS: Array<{ id: KlinePeriod; label: string }> = [
  { id: 'day', label: '日K' },
  { id: 'week', label: '周K' },
  { id: 'month', label: '月K' },
  { id: 'm5', label: '5分' },
  { id: 'm15', label: '15分' },
  { id: 'm60', label: '60分' },
];

const PRICE_TOP = 2;
const PRICE_BOTTOM = 46;
const VOLUME_TOP = 50;
const VOLUME_BOTTOM = 64;
const WIDTH = 100;

function upColor(open: number, close: number): string {
  return close >= open ? '#d94f3d' : '#2e9e4f';
}

/** 自选行下方的 K 线图：蜡烛 + 成交量 + MA5/MA10，日/周/月切换。 */
export function StockChart({
  name,
  bars,
  period,
  onPeriodChange,
  onInfo,
  expanded = false,
  loading,
  error,
  onClose,
}: {
  name: string;
  bars: readonly StockBar[];
  period: KlinePeriod;
  onPeriodChange: (period: KlinePeriod) => void;
  onInfo: () => void;
  expanded?: boolean;
  loading: boolean;
  error: string;
  onClose: () => void;
}) {
  const range = barRange(bars);
  const tone = sparkTone(bars);
  const closes = sparkRange(bars);
  const change =
    closes && closes.first > 0
      ? ((closes.last - closes.first) / closes.first) * 100
      : 0;
  const maxVolume = Math.max(...bars.map((bar) => bar.volume), 1);
  const span = range ? Math.max(range.max - range.min, 0.0001) : 1;
  const slot = WIDTH / Math.max(bars.length, 1);
  const body = Math.max(0.3, slot * 0.62);
  const xAt = (index: number): number => (index + 0.5) * slot;
  const yAt = (value: number): number =>
    PRICE_BOTTOM -
    ((value - (range?.min ?? 0)) / span) * (PRICE_BOTTOM - PRICE_TOP);
  const maPoints = (window: number): string =>
    movingAverage(bars, window)
      .map((value, index) =>
        value === null
          ? null
          : `${xAt(index).toFixed(2)},${yAt(value).toFixed(2)}`,
      )
      .filter(Boolean)
      .join(' ');
  const ma5 = maPoints(5);
  const ma10 = maPoints(10);
  const start = bars[0]?.date.slice(5) ?? '';
  const end = bars[bars.length - 1]?.date.slice(5) ?? '';

  return (
    <div
      className={
        expanded
          ? 'flex min-h-0 flex-1 flex-col'
          : 'shrink-0 border-t border-black/[0.08] pt-1.5'
      }
    >
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="min-w-0 max-w-[120px] truncate font-semibold text-[#2b2b2b]">
          {name}
        </span>
        <div className="flex items-center gap-0.5">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`rounded px-1 py-0.5 text-[10px] ${
                period === item.id
                  ? 'bg-white text-[#2b2b2b] shadow-sm'
                  : 'text-[rgba(43,43,43,0.45)] hover:bg-white/60'
              }`}
              onClick={() => onPeriodChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {range && (
          <span
            className={`shrink-0 font-semibold tabular-nums ${TONE_TEXT[tone]}`}
          >
            {formatStockPercent(change)}
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          title="查看 AKTools 资料"
          className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onInfo}
        >
          资料
        </button>
        <button
          type="button"
          title="收起走势"
          className="shrink-0 rounded-md px-1.5 text-[14px] leading-none text-[rgba(43,43,43,0.35)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {loading ? (
        <div
          className={`flex items-center text-[11px] text-[rgba(43,43,43,0.45)] ${
            expanded ? 'min-h-0 flex-1' : 'h-[132px]'
          }`}
        >
          K 线加载中…
        </div>
      ) : error ? (
        <div
          className={`flex items-center text-[11px] text-[#d94f3d] ${
            expanded ? 'min-h-0 flex-1' : 'h-[132px]'
          }`}
        >
          {error}
        </div>
      ) : !range ? (
        <div
          className={`flex items-center text-[11px] text-[rgba(43,43,43,0.45)] ${
            expanded ? 'min-h-0 flex-1' : 'h-[132px]'
          }`}
        >
          暂无 K 线数据
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${WIDTH} 66`}
          preserveAspectRatio="none"
          className={
            expanded ? 'mt-1 min-h-0 w-full flex-1' : 'mt-1 h-[132px] w-full'
          }
          role="img"
          aria-label={`${name} ${PERIODS.find((item) => item.id === period)?.label ?? ''} 走势`}
        >
          {[0.25, 0.5, 0.75].map((ratio) => (
            <line
              key={ratio}
              x1="0"
              x2={WIDTH}
              y1={PRICE_TOP + ratio * (PRICE_BOTTOM - PRICE_TOP)}
              y2={PRICE_TOP + ratio * (PRICE_BOTTOM - PRICE_TOP)}
              stroke="rgba(43,43,43,0.06)"
              strokeWidth="0.2"
            />
          ))}
          <line
            x1="0"
            x2={WIDTH}
            y1={VOLUME_BOTTOM}
            y2={VOLUME_BOTTOM}
            stroke="rgba(43,43,43,0.08)"
            strokeWidth="0.2"
          />
          {bars.map((bar, index) => {
            const color = upColor(bar.open, bar.close);
            const x = xAt(index);
            const yOpen = yAt(bar.open);
            const yClose = yAt(bar.close);
            const volumeHeight =
              (bar.volume / maxVolume) * (VOLUME_BOTTOM - VOLUME_TOP) || 0.2;
            return (
              <g key={`${bar.date}-${index}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={yAt(bar.high)}
                  y2={yAt(bar.low)}
                  stroke={color}
                  strokeWidth="0.25"
                />
                <rect
                  x={x - body / 2}
                  y={Math.min(yOpen, yClose)}
                  width={body}
                  height={Math.max(0.2, Math.abs(yClose - yOpen))}
                  fill={color}
                />
                <rect
                  x={x - body / 2}
                  y={VOLUME_BOTTOM - volumeHeight}
                  width={body}
                  height={volumeHeight}
                  fill={color}
                  opacity="0.35"
                />
              </g>
            );
          })}
          {ma5 && (
            <polyline
              points={ma5}
              fill="none"
              stroke="#b8860b"
              strokeWidth="0.4"
              opacity="0.8"
            />
          )}
          {ma10 && (
            <polyline
              points={ma10}
              fill="none"
              stroke="#4a7dff"
              strokeWidth="0.4"
              opacity="0.75"
            />
          )}
        </svg>
      )}

      {range && !loading && !error && (
        <div className="mt-0.5 flex items-center justify-between text-[10px] tabular-nums text-[rgba(43,43,43,0.4)]">
          <span>{start}</span>
          <span>
            高 {formatStockPrice(range.max)} · 低 {formatStockPrice(range.min)}{' '}
            · MA5 金 · MA10 蓝
          </span>
          <span>{end}</span>
        </div>
      )}
    </div>
  );
}
