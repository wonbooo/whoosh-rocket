import { useState, useRef } from 'react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { message } from './book';
import { toast } from '@/hooks/use-toast';
export function useAction() {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    lock = useRef(false);
  async function run(label: string, fn: () => unknown, success = '') {
    if (lock.current) return;
    const gen = useKingdeeStore.getState().generation;
    setError('');
    lock.current = true;
    setBusy(label);
    try {
      const result = await fn();
      if (
        success &&
        result !== false &&
        gen === useKingdeeStore.getState().generation
      )
        toast({ title: success });
    } catch (e) {
      if (gen === useKingdeeStore.getState().generation) setError(message(e));
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  return { busy, error, run, setError };
}
