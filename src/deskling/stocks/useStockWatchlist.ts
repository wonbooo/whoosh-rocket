import { useCallback, useEffect, useState } from 'react';
import {
  normalizeStockWatchlist,
  readStockWatchlist,
  STOCK_WATCHLIST_STORAGE_KEY,
  writeStockWatchlist,
} from './watchlist';

/** A 股自选：存 localStorage，多窗口通过 storage 事件同步。 */
export function useStockWatchlist() {
  const [watchlist, setWatchlist] = useState(readStockWatchlist);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key === STOCK_WATCHLIST_STORAGE_KEY) {
        setWatchlist(readStockWatchlist());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((value: unknown) => {
    const next = normalizeStockWatchlist(value);
    writeStockWatchlist(next);
    setWatchlist(next);
  }, []);

  return { watchlist, update };
}
