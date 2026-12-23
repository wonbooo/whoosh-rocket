import { useEffect, useState } from 'react';
import type { StockEntry } from './model';
import { fetchStockKline, type KlinePeriod, type StockBar } from './tencent';

const CACHE_TTL = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: StockBar[] }>();

const COUNT: Record<KlinePeriod, number> = {
  day: 60,
  week: 52,
  month: 36,
  m5: 60,
  m15: 60,
  m60: 48,
};

/** 某只股票某个周期的 K 线；同一只股票同周期 10 分钟内复用缓存。 */
export function useStockKline(entry: StockEntry | null, period: KlinePeriod) {
  const [bars, setBars] = useState<StockBar[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const symbol = entry?.symbol ?? '';

  useEffect(() => {
    if (!entry || !symbol) {
      setBars([]);
      setError('');
      setLoading(false);
      return;
    }
    const key = `${symbol}:${period}`;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL) {
      setBars(cached.bars);
      setError('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setBars([]);
    setError('');
    setLoading(true);
    fetchStockKline(entry, period, COUNT[period], controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        cache.set(key, { at: Date.now(), bars: next });
        setBars(next);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [entry, period, symbol]);

  return { bars, loading, error };
}
