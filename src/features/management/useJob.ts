import { useEffect, useRef, useState } from 'react';
import { useAction } from '../office/useAction';
import { queryGuard } from '@/apis/kingdee/pagination';
export function useJob() {
  const job = useAction();
  const ctl = useRef<AbortController | null>(null),
    [progress, show] = useState('');
  useEffect(() => () => ctl.current?.abort(), []);
  function start(
    label: string,
    fn: (
      signal: AbortSignal,
      progress: (v: string) => void,
      guard: () => void,
    ) => unknown,
    success = '',
  ) {
    return job.run(
      label,
      async () => {
        const c = new AbortController();
        ctl.current = c;
        const guard = queryGuard(c.signal);
        show(label);
        try {
          const result = await fn(
            c.signal,
            (s) => {
              guard();
              show(s);
            },
            guard,
          );
          guard();
          return result;
        } catch (e) {
          if (c.signal.aborted) return false;
          throw e;
        } finally {
          ctl.current = null;
          show('');
        }
      },
      success,
    );
  }
  return { ...job, start, progress, stop: () => ctl.current?.abort() };
}
