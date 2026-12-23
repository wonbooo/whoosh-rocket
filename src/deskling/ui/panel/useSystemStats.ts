import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import type { SystemStats } from '../../types';

/** 系统资源：浮层打开时每秒拉一次；关闭后停止轮询。 */
export function useSystemStats(
  enabled: boolean,
  isDesktop: boolean,
): { stats: SystemStats | null; error: string } {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled || !isDesktop) return;
    let alive = true;
    const load = async (): Promise<void> => {
      try {
        const next = await invoke<SystemStats>('system_stats');
        if (alive) {
          setStats(next);
          setError('');
        }
      } catch (reason) {
        if (alive) setError(String(reason));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled, isDesktop]);

  return { stats, error };
}
