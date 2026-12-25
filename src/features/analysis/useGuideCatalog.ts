import { exampleCatalog } from './exampleCatalog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { formatKingdeeError } from '@/apis/kingdee/client';
import { beginCatalogLoad } from './query';
import { isIdentifier } from './model';
import type { FieldCatalog } from './catalog';

export function useGuideCatalog(formId: string) {
  const scope = useKingdeeStore(connectionKey);
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const current = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState<{
    scope: string;
    catalog: FieldCatalog;
  } | null>(null);
  const example = useMemo(
    () => (connected ? null : exampleCatalog(formId)),
    [formId, connected],
  );
  const catalog = !connected
    ? example
    : loaded?.scope === scope && loaded.catalog.formId === formId
      ? loaded.catalog
      : null;
  const load = useCallback(
    (force: boolean) => {
      current.current?.abort();
      setError('');
      setLoading(false);
      const state = useKingdeeStore.getState();
      if (!connected || connectionKey(state) !== scope || !isIdentifier(formId))
        return;
      const request = new AbortController();
      current.current = request;
      const { cached, fresh } = beginCatalogLoad(
        { serverUrl: state.serverUrl, acctName: state.acctName },
        formId,
        { force, signal: request.signal },
      );
      if (cached) setLoaded({ scope, catalog: cached });
      setLoading(!cached);
      void fresh
        .then((value) => {
          if (request.signal.aborted) return;
          setLoaded({ scope, catalog: value });
        })
        .catch((e: unknown) => {
          if (!request.signal.aborted) setError(formatKingdeeError(e));
        })
        .finally(() => {
          if (!request.signal.aborted) setLoading(false);
        });
    },
    [formId, connected, scope],
  );
  useEffect(() => {
    setLoaded(null);
    load(false);
    return () => current.current?.abort();
  }, [load]);
  return { catalog, loading, error, connected, reload: () => load(true) };
}
