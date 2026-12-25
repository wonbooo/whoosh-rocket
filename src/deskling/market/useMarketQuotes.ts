import { useQuoteSnapshot } from '../market/useMarketCenter';
import { quoteFeed } from '../market/quoteFeed';
const refresh = () => quoteFeed.refresh('global');
export function useMarketQuotes() {
  const data = useQuoteSnapshot();
  return {
    quotes: data.globalQuotes,
    updatedAt: data.globalAt,
    error: data.globalError,
    loading: data.loading,
    refresh,
  };
}
