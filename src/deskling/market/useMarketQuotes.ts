import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchQuotes, type MarketQuoteMap } from './biquote';

/** 浮层打开时的刷新间隔；biquote 限流很宽，但没必要更密。 */
const REFRESH_MS = 5000;

/** 行情轮询：只在浮层打开时拉取，关闭后停止。 */
export function useMarketQuotes(active: boolean, watchlist: readonly string[]) {
  const [quotes, setQuotes] = useState<MarketQuoteMap>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const symbolsRef = useRef(watchlist);
  symbolsRef.current = watchlist;
  const requestId = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const symbols = symbolsRef.current;
    const id = ++requestId.current;
    if (symbols.length === 0) {
      setQuotes({});
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await fetchQuotes(symbols);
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

  const key = [...watchlist].sort().join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: 自选内容变化时要重新拉取，key 是它的稳定签名
  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, key, refresh]);

  return { quotes, loading, error, updatedAt, refresh };
}
