import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EnvironmentFacts, EnvironmentStore } from '../../types';

/** 自动刷新间隔：环境只用于背景与碎碎念，不必太勤。 */
const AUTO_REFRESH_MS = 15 * 60 * 1000;

/** 环境：出口 IP / 城市覆盖 → 城市 + 天气；结果给天气页、聊天与碎碎念共用。 */
export function useEnvironment(isDesktop: boolean): EnvironmentStore {
  const [facts, setFacts] = useState<EnvironmentFacts | null>(null);
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const query = useCallback(
    async (options?: { fresh?: boolean; city?: string; ip?: boolean }) => {
      if (!isDesktop) return null;
      const id = ++requestId.current;
      setLoading(true);
      setError('');
      try {
        const next = await invoke<EnvironmentFacts>('environment_get', {
          city: options?.city ?? null,
          fresh: options?.fresh ?? false,
          ip: options?.ip ?? false,
        });
        if (id !== requestId.current) return null;
        setFacts(next);
        return next;
      } catch (reason) {
        if (id === requestId.current) setError(String(reason));
        return null;
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [isDesktop],
  );

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    void (async () => {
      try {
        const saved = await invoke<string>('environment_get_city');
        if (alive && saved) setCity(saved);
      } catch {
        /* 没保存过城市就跟随 IP */
      }
      if (alive) void query();
    })();
    const timer = window.setInterval(() => void query(), AUTO_REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [isDesktop, query]);

  const detect = useCallback(async () => {
    const detected = await query({ fresh: true, ip: true });
    return detected?.city ?? null;
  }, [query]);

  const saveCity = useCallback(
    async (value: string) => {
      if (!isDesktop) return false;
      const trimmed = value.trim();
      try {
        await invoke('environment_set_city', { city: trimmed });
        setCity(trimmed);
        await query({ fresh: true });
        return true;
      } catch (reason) {
        setError(String(reason));
        return false;
      }
    },
    [isDesktop, query],
  );

  const refresh = useCallback(() => {
    void query({ fresh: true });
  }, [query]);

  return { facts, city, loading, error, query, detect, saveCity, refresh };
}
