import { useEffect, useState, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import {
  useKingdeeStore,
  privateNamespace,
  identityKey,
} from '@/store/useKingdeeStore';
import { createRecord, whenHydrated } from '@/lib/persistedRecord';

const subscribers = new Set<() => void>();
const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};
const notify = () => subscribers.forEach((fn) => fn());
const enabled = new Map<string, string>();
const pending = new Set<string>();
export function useAiConsent(
  purpose: 'supplier' | 'analysis-fields' | 'office' = 'supplier',
) {
  const scope = useKingdeeStore(identityKey);
  const key = privateNamespace(`${purpose}-ai`);
  const saved = useSyncExternalStore(subscribe, () => enabled.get(key));
  const [error, setError] = useState('');
  const [destination, setDestination] = useState('');
  const available = !!scope && isTauriRuntime();
  useEffect(() => {
    setDestination('');
    setError('');
    if (!available) return;
    let current = true;
    void whenHydrated(key)
      .then(() => {
        if (!current || pending.has(key)) return;
        const value = createRecord(key).get('enabled');
        if (value) enabled.set(key, value);
        else enabled.delete(key);
        notify();
      })
      .catch(() => {
        if (current) {
          enabled.delete(key);
          notify();
          setError('读取 AI 偏好失败，已停用');
        }
      });
    void invoke<string>('freelm_destination')
      .then((value) => {
        if (current) setDestination(value);
      })
      .catch(() => {
        if (current) setError('无法核实模型服务地址');
      });
    return () => {
      current = false;
    };
  }, [available, key]);
  async function set(value: boolean) {
    if (
      !available ||
      pending.has(key) ||
      identityKey(useKingdeeStore.getState()) !== scope ||
      (value && !destination)
    )
      return;
    pending.add(key);
    if (!value) {
      enabled.delete(key);
      notify();
    }
    try {
      await createRecord(key).set('enabled', value ? destination : '0');
      if (value) enabled.set(key, destination);
      notify();
      setError('');
    } catch {
      setError(
        value
          ? 'AI 偏好保存失败，请重试'
          : '本次已停用，未能更新本机记录，请在重启后复核。',
      );
    } finally {
      pending.delete(key);
    }
  }
  return {
    active: available && !!destination && saved === destination,
    set,
    available,
    destination,
    error:
      error ||
      (destination && saved && saved !== '0' && saved !== destination
        ? '服务地址或模型已变化，请重新确认后启用。'
        : ''),
    isEnabled: () =>
      !!destination &&
      enabled.get(key) === destination &&
      identityKey(useKingdeeStore.getState()) === scope,
  };
}
