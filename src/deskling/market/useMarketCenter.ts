import { useSyncExternalStore, useEffect } from 'react';
import { quoteFeed } from './quoteFeed';
export function useQuoteSnapshot() {
  return useSyncExternalStore(
    quoteFeed.subscribe,
    quoteFeed.get,
    quoteFeed.get,
  );
}
export function useMarketCenter(enabled = true, primary = true) {
  const data = useQuoteSnapshot();
  useEffect(() => {
    if (enabled) return quoteFeed.start(primary);
  }, [enabled, primary]);
  return data;
}
