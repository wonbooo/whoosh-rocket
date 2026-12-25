import { useEffect, useSyncExternalStore } from 'react';
const tasks = new Map<symbol, string>();
const subscriptions = new Set<() => void>();
const changed = () => subscriptions.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  subscriptions.add(fn);
  return () => {
    subscriptions.delete(fn);
  };
};
export function pendingWork() {
  return [...new Set(tasks.values())].join('、');
}
export function usePendingSummary() {
  return useSyncExternalStore(subscribe, pendingWork, pendingWork);
}
export function registerPendingWork(name: string) {
  const key = Symbol();
  tasks.set(key, name);
  changed();
  return () => {
    tasks.delete(key);
    changed();
  };
}
export function usePendingWork(name: string, enabled: boolean) {
  useEffect(() => {
    if (enabled) return registerPendingWork(name);
  }, [name, enabled]);
}
