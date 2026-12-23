import { useCallback, useEffect, useRef, useState } from 'react';
import type { StockEntry } from './model';
import { stockSession, todayInShanghai } from './session';
import {
  fetchStockQuotes,
  MARKET_CLOCK_SYMBOL,
  type StockQuote,
} from './tencent';

/** 开市时 5 秒刷新；休市/收盘后 60 秒刷新一次就够。 */
const LIVE_REFRESH_MS = 5000;
const IDLE_REFRESH_MS = 60 * 1000;

export function useStockQuotes(
  active: boolean,
  watchlist: readonly StockEntry[],
) {
  const [quotes, setQuotes] = useState<Record<string, StockQuote>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const symbolsRef = useRef(watchlist);
  symbolsRef.current = watchlist;
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  const requestId = useRef(0);
  const lastAttempt = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const entries = symbolsRef.current;
    if (entries.length === 0) {
      setQuotes({});
      setError('');
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    lastAttempt.current = Date.now();
    setLoading(true);
    try {
      const next = await fetchStockQuotes(entries);
      if (id !== requestId.current) return;
      setQuotes(next);
      setError('');
      setUpdatedAt(Date.now());
    } catch (reason) {
      if (id !== requestId.current) return;
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  const key = watchlist
    .map((entry) => entry.symbol)
    .sort()
    .join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: 自选变化时要重新拉取，key 是它的稳定签名
  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const clock = quotesRef.current[MARKET_CLOCK_SYMBOL];
      const live = stockSession().open && clock?.date === todayInShanghai();
      const wait = live ? LIVE_REFRESH_MS : IDLE_REFRESH_MS;
      if (Date.now() - lastAttempt.current >= wait) void refresh();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, key, refresh]);

  return { quotes, loading, error, updatedAt, refresh };
}
