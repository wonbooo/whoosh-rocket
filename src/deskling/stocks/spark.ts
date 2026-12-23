import type { StockBar } from './tencent';

export type SparkRange = {
  min: number;
  max: number;
  first: number;
  last: number;
};

export function sparkRange(bars: readonly StockBar[]): SparkRange | null {
  if (bars.length === 0) return null;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    if (bar.close < min) min = bar.close;
    if (bar.close > max) max = bar.close;
  }
  return {
    min,
    max,
    first: bars[0]?.close ?? 0,
    last: bars[bars.length - 1]?.close ?? 0,
  };
}

/** K 线的最高/最低价范围（蜡烛图用，不是收盘价范围）。 */
export function barRange(
  bars: readonly StockBar[],
): { min: number; max: number } | null {
  if (bars.length === 0) return null;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    if (bar.low < min) min = bar.low;
    if (bar.high > max) max = bar.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

/** 简单移动平均；不足窗口的位置返回 null。 */
export function movingAverage(
  bars: readonly StockBar[],
  window: number,
): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0;
  for (const [index, bar] of bars.entries()) {
    sum += bar.close;
    if (index >= window) sum -= bars[index - window]?.close ?? 0;
    out.push(index >= window - 1 ? sum / window : null);
  }
  return out;
}

/** 把收盘价映射成 viewBox 0..width / 0..height 的折线点串。 */
export function sparkPoints(
  bars: readonly StockBar[],
  width = 100,
  height = 28,
  pad = 1,
): string {
  const range = sparkRange(bars);
  if (!range) return '';
  const span = range.max - range.min;
  return bars
    .map((bar, index) => {
      const x =
        bars.length === 1 ? width / 2 : (index / (bars.length - 1)) * width;
      const ratio = span > 0 ? (bar.close - range.min) / span : 0.5;
      const y = pad + (1 - ratio) * (height - pad * 2);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
}

export function sparkTone(bars: readonly StockBar[]): 'up' | 'down' | 'flat' {
  const range = sparkRange(bars);
  if (!range) return 'flat';
  if (range.last > range.first) return 'up';
  if (range.last < range.first) return 'down';
  return 'flat';
}
