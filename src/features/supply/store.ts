import { useEffect, useSyncExternalStore } from 'react';
import {
  assertGeneration,
  privateNamespace,
  useKingdeeStore,
  connectionKey,
} from '@/store/useKingdeeStore';
import {
  createRecord,
  replaceIfCurrent,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import { registerPendingWork } from '@/lib/usePendingWork';
import { packOrder, unpackOrder } from '../procurement/storage';
import { blank, parseBook, journal, type Book } from './records';
import { rehearsal } from './demo';
import { businessDay } from '@/lib/businessDate';

export const supplyKey = 'purchase-v1';
const init = () => {
  const s = useKingdeeStore.getState();
  return {
    scope: connectionKey(s),
    gen: s.generation,
    actor: s.userName || s.username || '本机离线',
    ns: privateNamespace('supply', s),
    online: !!s.sessionId,
    raw: null as null | string,
    real: blank(),
    trial: undefined as Book | undefined,
    reading: undefined as Promise<void> | undefined,
    view: { book: blank(), demo: false, busy: false, ready: false, error: '' },
  };
};
let active = init();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function notify() {
  listeners.forEach((f) => f());
}
function patch(t: typeof active, v: Partial<typeof active.view>) {
  t.view = { ...t.view, ...v };
  if (t === active) notify();
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) {
    active = init();
    notify();
  }
});
export async function supplyLoad(refresh = false) {
  if (refresh) {
    if (active.view.busy) throw Error('保存中，请稍后再试');
    active = init();
    notify();
  }
  const t = active;
  t.reading ??= (async () => {
    try {
      if (t.online) {
        await whenPersisted(t.ns);
        await whenHydrated(t.ns);
        t.raw = createRecord(t.ns).get(supplyKey);
        if (t.raw) t.real = parseBook(JSON.parse(unpackOrder(t.raw)));
      }
      assertGeneration(t.gen);
      patch(t, { ready: true, book: t.real });
    } catch (e) {
      patch(t, {
        error: '本机供应记录读取失败，已暂停保存。' + (e as Error).message,
      });
    }
  })();
  await t.reading;
  assertGeneration(t.gen);
  if (t !== active || !t.view.ready)
    throw Error(t.view.error || '工作区已变化');
  return t.real;
}
export async function supplySave(
  base: Book,
  fn: (b: Book) => void,
  description: string,
  gen = active.gen,
) {
  const t = active;
  assertGeneration(gen);
  if (t.view.busy || base !== t.view.book || !t.view.ready)
    throw Error('资料已经变化，请重新核对');
  const trial = t.view.demo;
  const finish = registerPendingWork('保存供应与履约资料');
  patch(t, { busy: true });
  try {
    const next = structuredClone(base);
    fn(next);
    journal(next, t.actor, '操作记录', '供应与履约', description);
    if (
      !trial &&
      t.online &&
      (JSON.stringify(next.rules) !== JSON.stringify(base.rules) ||
        JSON.stringify(next.priorRules) !== JSON.stringify(base.priorRules))
    ) {
      const { requireCapability } = await import('../team/orderPolicy');
      await requireCapability('rules');
      assertGeneration(t.gen);
    }
    const checked = parseBook(next);
    if (trial) t.trial = checked;
    else {
      if (t.online) {
        const raw = packOrder(JSON.stringify(checked));
        if (raw.length > 24e6) throw Error('供应资料过大，请先备份并分期归档');
        if (
          !(await replaceIfCurrent(createRecord(t.ns), supplyKey, t.raw, raw))
        )
          throw Error('其他窗口已更新，请重新载入');
        t.raw = raw;
      }
      t.real = checked;
    }
    assertGeneration(gen);
    patch(t, { book: checked });
  } finally {
    finish();
    patch(t, { busy: false });
  }
}
export function useSupply() {
  const scope = useKingdeeStore(connectionKey);
  const view = useSyncExternalStore(subscribe, () => active.view);
  useEffect(() => {
    void supplyLoad().catch(() => {});
  }, [scope]);
  const t = active;
  return {
    ...view,
    online: t.online,
    actor: t.actor,
    gen: t.gen,
    save: (fn: (b: Book) => void, desc: string) =>
      supplySave(view.book, fn, desc, t.gen),
    switchDemo: (reset = false) => {
      if (t !== active || view !== t.view || view.busy || !view.ready) return;
      if (!t.trial || reset) t.trial = rehearsal(businessDay());
      const demo = reset || !view.demo;
      patch(t, { book: demo ? t.trial : t.real, demo });
    },
  };
}
export function getSupplySnapshot() {
  return active.view;
}

export function supplySnapshot() {
  const t = active;
  assertGeneration(t.gen);
  if (!t.view.ready || t.view.busy || t.view.error)
    throw Error('供应资料还在读取或保存中');
  return { value: t.real, raw: t.raw, ns: t.ns };
}
