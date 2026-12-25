import { useSyncExternalStore } from 'react';
import { businessDay } from './businessDate';

// 整个窗口的看板共享一个时钟。最小化期间跨日，重新获得焦点时立即重新核对。
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!stop) {
    let day = businessDay();
    const update = () => {
      const next = businessDay();
      if (day === next) return;
      day = next;
      for (const notify of listeners) notify();
    };
    const timer = window.setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    stop = () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
    }
  };
}
export function useBusinessDay() {
  return useSyncExternalStore(subscribe, businessDay);
}
