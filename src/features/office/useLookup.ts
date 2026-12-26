import { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
export function useLookup() {
  const { state } = useLocation(),
    scope = useKingdeeStore(connectionKey);
  const [query, change] = useState(
    state?.scope === scope && typeof state?.keyword === 'string'
      ? (state.keyword as string)
      : '',
  );
  const ref = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ref.current?.abort(), []);
  const start = () => {
    ref.current?.abort();
    const c = new AbortController();
    ref.current = c;
    return c.signal;
  };
  const link = (v: string) => ({ scope, keyword: v, exact: true });
  return {
    query,
    change,
    link,
    exact: !!(
      state?.exact &&
      state?.scope === scope &&
      query === state?.keyword
    ),
    start,
  };
}
