import { useEffect, useRef, useState } from 'react';
import { marketSession } from '../stocks/session';
import { fetchStockQuotes, type StockQuote } from '../stocks/tencent';
import { readStockWatchlist } from '../stocks/watchlist';
import { fetchQuotes, type MarketQuote } from './biquote';
import { readWatchlist } from './watchlist';

const GLOBAL_REFRESH_MS = 20 * 1000;
const STOCK_LIVE_MS = 10 * 1000;
const STOCK_IDLE_MS = 60 * 1000;
const TICK_MS = 5000;

/**
 * 应用级行情缓存：给到价提醒、AI 上下文和持仓共用。
 * 面板自己仍按 5 秒轮询；这里即使在面板关闭时也低频拉一次。
 */
export function useMarketCenter() {
  const [globalWatchlist, setGlobalWatchlist] = useState(readWatchlist);
  const [stockWatchlist, setStockWatchlist] = useState(readStockWatchlist);
  const [globalQuotes, setGlobalQuotes] = useState<Record<string, MarketQuote>>(
    {},
  );
  const [stockQuotes, setStockQuotes] = useState<Record<string, StockQuote>>(
    {},
  );
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const globalRef = useRef(globalWatchlist);
  globalRef.current = globalWatchlist;
  const stockRef = useRef(stockWatchlist);
  stockRef.current = stockWatchlist;
  const busy = useRef(false);

  useEffect(() => {
    const sync = (): void => {
      setGlobalWatchlist(readWatchlist());
      setStockWatchlist(readStockWatchlist());
    };
    window.addEventListener('storage', sync);
    window.addEventListener('deskling:watchlist-changed', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('deskling:watchlist-changed', sync);
    };
  }, []);

  const globalKey = globalWatchlist.join(',');
  const stockKey = stockWatchlist.map((entry) => entry.symbol).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: 自选变化时重启轮询，key 是稳定签名
  useEffect(() => {
    let alive = true;
    let lastGlobal = 0;
    let lastStock = 0;
    const tick = async (): Promise<void> => {
      if (!alive || busy.current) return;
      const now = Date.now();
      const needGlobal =
        globalRef.current.length > 0 && now - lastGlobal >= GLOBAL_REFRESH_MS;
      const open = stockRef.current.some(
        (entry) => marketSession(entry.market).open,
      );
      const stockWait = open ? STOCK_LIVE_MS : STOCK_IDLE_MS;
      const needStock =
        stockRef.current.length > 0 && now - lastStock >= stockWait;
      if (!needGlobal && !needStock) return;
      busy.current = true;
      try {
        if (needGlobal) lastGlobal = now;
        if (needStock) lastStock = now;
        const [global, stock] = await Promise.all([
          needGlobal
            ? fetchQuotes(globalRef.current).catch(() => null)
            : Promise.resolve(null),
          needStock
            ? fetchStockQuotes(stockRef.current).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!alive) return;
        if (global) setGlobalQuotes(global);
        if (stock) setStockQuotes(stock);
        if (global || stock) setUpdatedAt(Date.now());
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), TICK_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [globalKey, stockKey]);

  return {
    globalWatchlist,
    stockWatchlist,
    globalQuotes,
    stockQuotes,
    updatedAt,
  };
}
