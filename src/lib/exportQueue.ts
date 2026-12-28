import { useSyncExternalStore } from 'react';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { registerPendingWork } from './usePendingWork';

export type State =
  | '排队中'
  | '生成中'
  | '等待保存'
  | '已保存'
  | '已发起下载'
  | '已取消'
  | '失败';
export type ExportItem = {
  id: number;
  name: string;
  time: number;
  end?: number;
  size: number;
  state: State;
  percent: number;
  path?: string;
  reason?: string;
  retry: boolean;
};
export type Generate = (
  signal: AbortSignal,
  progress: (percent: number) => void,
) => Promise<Blob>;
export type Report = (patch: Partial<ExportItem>) => void;
type Task = {
  info: ExportItem;
  ctrl: AbortController;
  scope: string;
  done: () => void;
  resolve: (ok: boolean) => void;
  exec: (
    ctrl: AbortSignal,
    report: Report,
    guard: () => void,
  ) => Promise<boolean>;
  weight: number;
};
let id = 0,
  active: Task | undefined,
  history: ExportItem[] = [];
const waiting: Task[] = [];
const retry = new Map<number, Pick<Task, 'weight' | 'exec' | 'scope'>>();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const exportHistory = () => history;
export const useExportQueue = () =>
  useSyncExternalStore(subscribe, exportHistory);
function publish(items: ExportItem[]) {
  history = items;
  listeners.forEach((fn) => fn());
}
function update(t: Task, patch: Partial<ExportItem>) {
  if (t.scope !== connectionKey(useKingdeeStore.getState())) return;
  t.info = { ...t.info, ...patch };
  publish(history.map((v) => (v.id === t.info.id ? t.info : v)));
}
export function clearExports() {
  retry.clear();
  publish(history.filter((i) => !i.end));
}
function settle(t: Task, ok = false) {
  const { state, id, name } = t.info;
  if (
    state === '失败' &&
    t.scope === connectionKey(useKingdeeStore.getState()) &&
    !/\.(lic|wrbackup)$/i.test(name) &&
    t.weight < 24 * 1024 * 1024
  ) {
    retry.set(id, { weight: t.weight, exec: t.exec, scope: t.scope });
    while (
      retry.size > 3 ||
      [...retry.values()].reduce((n, v) => n + v.weight, 0) > 32 * 1024 * 1024
    )
      retry.delete(retry.keys().next().value!);
  }
  update(t, { end: Date.now(), retry: retry.has(id) });
  let kept = 0;
  publish(
    history
      .filter((i) => !i.end || ++kept <= 60)
      .map((i) => (i.retry && !retry.has(i.id) ? { ...i, retry: false } : i)),
  );
  for (const k of retry.keys())
    if (!history.some((v) => v.id === k)) retry.delete(k);
  t.done();
  t.resolve(ok);
}
async function pump() {
  if (active) return;
  const t = waiting.shift();
  if (!t) return;
  active = t;
  const guard = () => {
    if (
      t.ctrl.signal.aborted ||
      t.scope !== connectionKey(useKingdeeStore.getState())
    )
      throw Error('导出已取消');
  };
  let ok = false;
  try {
    guard();
    update(t, { state: '生成中', percent: 1 });
    ok = await t.exec(t.ctrl.signal, (patch) => update(t, patch), guard);
  } catch (e) {
    update(t, {
      state: t.ctrl.signal.aborted ? '已取消' : '失败',
      reason: e instanceof Error ? e.message : String(e),
    });
  } finally {
    if (t.ctrl.signal.aborted && !ok) update(t, { state: '已取消' });
    settle(t, ok);
    active = undefined;
    void pump();
  }
}
export function queueExport(name: string, weight: number, exec: Task['exec']) {
  return new Promise<boolean>((resolve) => {
    const info: ExportItem = {
      id: ++id,
      time: Date.now(),
      size: 0,
      percent: 0,
      name,
      state: '排队中',
      retry: false,
    };
    const t = {
      info,
      resolve,
      weight,
      exec,
      ctrl: new AbortController(),
      scope: connectionKey(useKingdeeStore.getState()),
      done: registerPendingWork('正在生成或保存文件'),
    };
    waiting.push(t);
    publish([info, ...history]);
    void pump();
  });
}
export function cancelExport(id: number) {
  if (active?.info.id === id && active.info.state === '生成中') {
    active.ctrl.abort();
    return;
  }
  const pos = waiting.findIndex((v) => v.info.id === id);
  if (pos < 0) return;
  const [t] = waiting.splice(pos, 1);
  t.ctrl.abort();
  update(t, { state: '已取消' });
  settle(t);
}
export function retryExport(id: number) {
  const t = retry.get(id),
    item = history.find((v) => v.id === id);
  if (!item || !t || t.scope !== connectionKey(useKingdeeStore.getState()))
    return Promise.resolve(false);
  retry.delete(id);
  publish(history.map((v) => (v.id === id ? { ...v, retry: false } : v)));
  return queueExport(item.name, t.weight, t.exec);
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) === connectionKey(p)) return;
  retry.clear();
  publish([]);
  active?.ctrl.abort();
  for (const t of waiting.splice(0)) {
    t.ctrl.abort();
    settle(t);
  }
});
