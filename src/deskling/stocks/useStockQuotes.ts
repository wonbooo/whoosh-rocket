import { useQuoteSnapshot } from '../market/useMarketCenter';
import { quoteFeed } from '../market/quoteFeed';
const refresh = () => quoteFeed.refresh('stock');
export function useStockQuotes() {
  const data = useQuoteSnapshot();
  return {
    quotes: data.stockQuotes,
    updatedAt: data.stockAt,
    error: data.stockError,
    loading: data.loading,
    refresh,
  };
}
