import { useMemo, useEffect, useState } from 'react';
import { defaults, type Workspace, type Draft } from './model';
import { offload, inspectAsync } from './inspection';
import { inspectDraft, type Inspection } from './risk';
import type { Used } from './evidence';
import { businessDay } from '@/lib/businessDate';
export function usePreview(
  d: Draft,
  w: Workspace,
  org: string,
  used: Used[],
  verified?: Inspection,
) {
  const day = businessDay();
  const args = useMemo<Parameters<typeof inspectDraft>>(
    () => [d, w.settings, { org, used, pool: w, day }],
    [d, w, org, used, day],
  );
  const asyncCheck = !verified && offload(d);
  const immediate = useMemo(
    () => verified ?? (asyncCheck ? undefined : inspectDraft(...args)),
    [args, verified, asyncCheck],
  );
  const [result, write] = useState<{ key: typeof args; check: Inspection }>();
  const placeholder = useMemo(
    () => inspectDraft({ ...d, rows: [] }, defaults(), { org }),
    [d, org],
  );
  useEffect(() => {
    if (!asyncCheck) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      void inspectAsync(args, ctl.signal)
        .then((check) => {
          if (!ctl.signal.aborted) write({ key: args, check });
        })
        .catch(() => {
          if (!ctl.signal.aborted)
            write({ key: args, check: inspectDraft(...args) });
        });
    }, 85);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [args, asyncCheck]);
  const check = immediate ?? (result?.key === args ? result.check : undefined);
  return { check: check ?? placeholder, calculating: !check };
}
