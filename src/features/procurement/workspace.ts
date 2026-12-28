import { useEffect, useSyncExternalStore } from 'react';
import {
  createRecord,
  commitRecords,
  whenHydrated,
  whenPersisted,
} from '@/lib/persistedRecord';
import { registerPendingWork } from '@/lib/usePendingWork';
import {
  connectionKey,
  useKingdeeStore,
  privateNamespace,
  assertGeneration,
} from '@/store/useKingdeeStore';
import { emptyWorkspace, schemaV1, type Workspace, type Draft } from './model';
import { storeDraft, editEvent } from './drafts';
import { packOrder } from './storage';
import type { Encoded } from './pieces';
import {
  centerKey as KEY,
  readSegments,
  segmentWorkspace,
  segmentChanges,
  needsSegments,
  isSegmented,
} from './segments';
const meter = (
  raw: string | null,
  parts: Map<string, Encoded>,
  writes = 0,
) => ({
  segmented: isSegmented(raw),
  pieces: parts.size,
  writes,
  bytes: [...parts.values()].reduce(
    (n, p) => n + p.body.length,
    raw?.length ?? 0,
  ),
});
const create = () => {
  const s = useKingdeeStore.getState();
  return {
    scope: connectionKey(s),
    gen: s.generation,
    ns: privateNamespace('order-center', s),
    actor: s.userName || s.username || '本机离线',
    raw: null as string | null,
    parts: new Map<string, Encoded>(),
    tail: Promise.resolve(),
    start: undefined as Promise<void> | undefined,
    pending: 0,
    snapshot: {
      stats: meter(null, new Map()),
      value: emptyWorkspace(),
      ready: false,
      error: '',
      busy: false,
    },
  };
};
type Store = ReturnType<typeof create>;
let active = create();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
function emit(t: Store, patch: Partial<Store['snapshot']>) {
  t.snapshot = { ...t.snapshot, ...patch };
  if (t === active) listeners.forEach((f) => f());
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) {
    active = create();
    emit(active, {});
  }
});
export async function loadWorkspace(refresh = false) {
  if (refresh) {
    if (active.pending) throw new Error('正在保存，请稍后重试');
    active = create();
    emit(active, {});
  }
  const t = active;
  if (!t.start)
    t.start = (async () => {
      try {
        await whenPersisted(t.ns).catch(() => {});
        await whenHydrated(t.ns);
        const raw = createRecord(t.ns).get(KEY);
        const { value, data } =
          raw === null
            ? { value: emptyWorkspace(), data: new Map<string, Encoded>() }
            : await readSegments(raw, createRecord(t.ns));
        t.raw = raw;
        t.parts = data;
        emit(t, { ready: true, error: '', value, stats: meter(raw, data) });
      } catch {
        emit(t, {
          ready: false,
          error:
            '本机下单记录无法完整读取，已保留原记录并暂停保存与写单。请核对本机存储。',
        });
      }
    })();
  await t.start;
  assertGeneration(t.gen);
  if (t !== active) throw new Error('本机记录已切换，请重新打开');
  if (t.snapshot.error || !t.snapshot.ready)
    throw new Error(t.snapshot.error || '下单记录尚未就绪');
  return t.snapshot.value;
}
export function useWorkspace() {
  const scope = useKingdeeStore(connectionKey);
  const state = useSyncExternalStore(subscribe, () => active.snapshot);
  useEffect(() => {
    void loadWorkspace().catch(() => {});
  }, [scope]);
  return state;
}
async function serialize(next: Workspace) {
  const raw = JSON.stringify(next);
  if (raw.length > 72000000)
    throw new Error('下单记录超过容量，请先导出并移除旧草稿');
  if (raw.length >= 256 * 1024 && typeof Worker !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const worker = new Worker(new URL('./pack.worker.ts', import.meta.url), {
        type: 'module',
      });
      const stop = () => {
        clearTimeout(timer);
        worker.terminate();
      };
      const timer = setTimeout(() => {
        stop();
        reject(new Error('保存大草稿超时，请保留当前页面并重试'));
      }, 45000);
      worker.onerror = () => {
        stop();
        reject(new Error('下单记录压缩失败，原记录已保留'));
      };
      worker.onmessage = ({ data }) => {
        stop();
        if (data.error || !data.raw)
          reject(new Error(data.error || '没有生成有效的下单记录'));
        else resolve(data.raw);
      };
      worker.postMessage(raw);
    });
  }
  const parsed = schemaV1.safeParse(next);
  if (!parsed.success)
    throw new Error(
      '记录格式或数量超限，请检查 ' + parsed.error.issues[0].path.join('.'),
    );
  return packOrder(raw);
}
export function mutate(
  operation: (w: Workspace) => void,
  label = '',
  expected = active.gen,
  draftOnly = false,
) {
  const t = active;
  const release = registerPendingWork('正在保存下单记录');
  t.pending++;
  emit(t, { busy: true });
  const write = t.tail.then(async () => {
    assertGeneration(expected);
    if (t !== active) throw new Error('当前账号已变化');
    const value = await loadWorkspace();
    const next: Workspace = draftOnly
      ? {
          ...value,
          drafts: value.drafts.map((v) => ({
            ...v,
            versions: v.versions.slice(),
          })),
          events: value.events.slice(),
        }
      : structuredClone(value);
    operation(next);
    if (label) next.events.unshift(editEvent(t.actor, label));
    next.events = next.events.slice(0, 1000);
    if (!draftOnly) {
      if (JSON.stringify(next.settings) === JSON.stringify(value.settings))
        next.settings = value.settings;
      else {
        const { requireCapability } = await import('../team/orderPolicy');
        await requireCapability('rules');
        if (
          JSON.stringify(next.settings.offers) !==
          JSON.stringify(value.settings.offers)
        )
          await requireCapability('editPrice');
      }
      if (JSON.stringify(next.demand) === JSON.stringify(value.demand))
        next.demand = value.demand;
    }
    const { raw, data } =
      isSegmented(t.raw) || needsSegments(next)
        ? await segmentWorkspace(next, t.parts)
        : { raw: await serialize(next), data: new Map<string, Encoded>() };
    if (raw === t.raw) return;
    if (raw.length > 24000000)
      throw new Error('下单记录超过容量，请先导出并移除旧草稿');
    assertGeneration(expected);
    const record = createRecord(t.ns);
    if ([...t.parts.values()].some((v) => record.get(v.id) !== v.body))
      throw Error('明细变动或缺失，请重新读取后操作');
    const changes = segmentChanges(t.ns, t.raw, t.parts, { raw, data });
    if (
      !(await commitRecords(changes, [], () =>
        assertGeneration(expected),
      ).catch((e) => {
        if (
          e instanceof Error &&
          (e.name === 'QuotaExceededError' || /quota/i.test(e.message))
        )
          throw new Error(
            '本机存储空间不足，原记录已保留。请先导出复核稿并移除旧草稿或清单。',
          );
        throw e;
      }))
    ) {
      emit(t, {
        error: '下单记录已由其他窗口修改，请先导出当前编辑内容，再重新读取。',
      });
      throw new Error(t.snapshot.error);
    }
    t.raw = raw;
    t.parts = data;
    emit(t, {
      value: next,
      error: '',
      stats: meter(raw, data, changes.length),
    });
  });
  const saved = write.finally(() => {
    t.pending--;
    emit(t, { busy: t.pending > 0 });
    release();
  });
  t.tail = saved.catch(() => {});
  return saved;
}
export function saveDraft(d: Draft, checkpoint = false, expected = active.gen) {
  const actor = active.actor;
  return mutate((w) => storeDraft(w, d, actor, checkpoint), '', expected, true);
}
export async function currentWorkspace() {
  const t = active;
  await t.tail;
  assertGeneration(t.gen);
  const data = await loadWorkspace();
  if (
    t !== active ||
    t.pending ||
    t.snapshot.error ||
    createRecord(t.ns).get(KEY) !== t.raw ||
    [...t.parts.values()].some((v) => createRecord(t.ns).get(v.id) !== v.body)
  )
    throw new Error('下单记录已变化或仍在保存，请重新核对');
  return data;
}

export async function prepareWorkspaceRestore(w: Workspace) {
  const t = active;
  const before = await currentWorkspace();
  const next =
    needsSegments(w) || isSegmented(t.raw)
      ? await segmentWorkspace(w, t.parts)
      : { raw: await serialize(w), data: new Map<string, Encoded>() };
  if (t !== active || before !== t.snapshot.value || t.pending)
    throw Error('草稿已变化，请重新预览备份');
  const changes = segmentChanges(t.ns, t.raw, t.parts, next);
  return changes;
}
