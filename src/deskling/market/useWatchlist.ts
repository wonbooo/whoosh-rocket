import { useCallback, useEffect, useState } from 'react';
import {
  normalizeWatchlist,
  readWatchlist,
  WATCHLIST_STORAGE_KEY,
  writeWatchlist,
} from './watchlist';

/** 自选行情列表：存 localStorage，多窗口通过 storage 事件同步。 */
export function useWatchlist() {
  const [watchlist, setWatchlist] = useState<string[]>(readWatchlist);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key === WATCHLIST_STORAGE_KEY) {
        setWatchlist(readWatchlist());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((value: string[]) => {
    const next = normalizeWatchlist(value);
    writeWatchlist(next);
    setWatchlist(next);
  }, []);

  return { watchlist, update };
}
