// Read-only request sharing. Do not retain business rows, filters or identifiers in diagnostics.
export type ReadResult = '成功' | '失败' | '已取消' | '复用元数据';
export type ReadEvent = {
  id: number;
  form: string;
  method: string;
  start: number;
  elapsed: number;
  wait: number;
  retry: number;
  shared: number;
  state: ReadResult;
};
type Run = (signal: AbortSignal) => Promise<unknown>;
type Subscriber = { ok: (result: unknown) => void; fail: (e: unknown) => void };
type Work = {
  key: string;
  form: string;
  method: string;
  run: Run;
  controller: AbortController;
  watch: Set<Subscriber>;
  entered: number;
  shared: number;
  epoch: number;
  meta: boolean;
  exclusive: boolean;
  id: number;
};
const pending: Work[] = [],
  jobs = new Map<string, Work>();
const cache = new Map<string, { value: unknown; until: number }>();
const exclusive = new WeakSet<AbortSignal>();
const maxParallel = 4;
let epoch = 0,
  sequence = 0,
  active = 0;
let snapshot = { events: [] as ReadEvent[], active, queued: 0, cached: 0 };
const subscribers = new Set<() => void>();
export const readSnapshot = () => snapshot;
export function subscribeReads(f: () => void) {
  subscribers.add(f);
  return () => {
    subscribers.delete(f);
  };
}
function emit(event?: ReadEvent) {
  snapshot = {
    events: event ? [event, ...snapshot.events].slice(0, 200) : snapshot.events,
    active,
    queued: pending.length,
    cached: cache.size,
  };
  subscribers.forEach((f) => f());
}
export function clearReadCache() {
  cache.clear();
  epoch++;
  emit();
}
export function resetReads() {
  clearReadCache();
  for (const w of jobs.values()) w.controller.abort();
  pending.splice(0);
  jobs.clear();
  snapshot = { active, events: [], queued: 0, cached: 0 };
  emit();
}
export function freshReads(signal: AbortSignal) {
  exclusive.add(signal);
  return signal;
}
export function cancelReadQueue() {
  for (const w of jobs.values()) if (!w.exclusive) w.controller.abort();
  drain();
}
function cacheable(value: unknown) {
  let v = value;
  for (let depth = 0; depth < 4 && v && typeof v === 'object'; depth++) {
    const object = v as Record<string, unknown>;
    if (
      object.ResponseStatus &&
      (object.ResponseStatus as { IsSuccess?: boolean }).IsSuccess !== true
    )
      return false;
    if (
      ['Fields', 'Entrys', 'Entry'].some(
        (key) => Array.isArray(object[key]) && object[key].length,
      )
    )
      return true;
    v = object.NeedReturnData ?? object.Result;
  }
  return false;
}
const cancelled = () => new DOMException('查询已取消', 'AbortError');
const transient = (e: unknown) =>
  e instanceof Error &&
  /^(金蝶接口 HTTP (502|503|504)|HTTP (502|503|504))$/.test(e.message);
function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(cancelled());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 300);
    signal.addEventListener('abort', abort, { once: true });
  });
}
async function perform(w: Work) {
  const start = Date.now(),
    signal = w.controller.signal;
  let state: ReadResult = '成功',
    retry = 0;
  try {
    let value;
    try {
      value = await w.run(signal);
    } catch (e) {
      if (signal.aborted || w.exclusive || !transient(e)) throw e;
      retry = 1;
      await pause(signal);
      signal.throwIfAborted();
      value = await w.run(signal);
    }
    signal.throwIfAborted();
    if (w.meta && !w.exclusive && w.epoch === epoch && cacheable(value)) {
      if (cache.size >= 36) cache.delete(cache.keys().next().value!);
      cache.set(w.key, {
        value: structuredClone(value),
        until: Date.now() + 120000,
      });
    }
    const clone = w.watch.size > 1;
    for (const sub of [...w.watch])
      sub.ok(clone ? structuredClone(value) : value);
  } catch (e) {
    state = signal.aborted ? '已取消' : '失败';
    for (const sub of [...w.watch]) sub.fail(signal.aborted ? cancelled() : e);
  } finally {
    if (jobs.get(w.key) === w) jobs.delete(w.key);
    active--;
    emit(
      w.epoch === epoch
        ? {
            id: w.id,
            form: w.form,
            method: w.method,
            state,
            retry,
            start,
            shared: w.shared,
            wait: start - w.entered,
            elapsed: Date.now() - start,
          }
        : undefined,
    );
    drain();
  }
}
function drain() {
  while (pending.length && active < maxParallel) {
    const w = pending.shift()!;
    if (w.controller.signal.aborted || !w.watch.size) {
      if (jobs.get(w.key) === w) jobs.delete(w.key);
      continue;
    }
    active++;
    void perform(w);
  }
  emit();
}
export function pooledRead<T>(
  method: string,
  args: unknown[],
  signal: AbortSignal,
  run: Run,
  original?: AbortSignal,
): Promise<T> {
  if (signal.aborted) return Promise.reject(cancelled());
  const meta = method === 'QueryBusinessInfo';
  if (!meta && method !== 'BillQuery' && method !== 'ExecuteBillQuery')
    return run(signal) as Promise<T>;
  const urgent = !!original && exclusive.has(original);
  const name = (args[0] as { FormId?: unknown })?.FormId;
  const form =
    typeof name === 'string' && /^[a-zA-Z0-9_]{1,96}$/.test(name)
      ? name
      : '其他表单';
  const key = urgent
    ? 'fresh-' + ++sequence
    : JSON.stringify([epoch, method, args]);
  const hit = meta && !urgent && cache.get(key);
  if (hit && hit.until > Date.now()) {
    emit({
      id: ++sequence,
      method,
      form,
      start: Date.now(),
      elapsed: 0,
      wait: 0,
      shared: 0,
      retry: 0,
      state: '复用元数据',
    });
    return Promise.resolve(structuredClone(hit.value) as T);
  }
  if (hit) cache.delete(key);
  let task = jobs.get(key);
  if (!task || task.controller.signal.aborted) {
    task = {
      form,
      key,
      id: ++sequence,
      method,
      run,
      watch: new Set(),
      entered: Date.now(),
      controller: new AbortController(),
      epoch,
      shared: 0,
      meta,
      exclusive: urgent,
    };
    jobs.set(key, task);
    if (urgent) pending.unshift(task);
    else pending.push(task);
  } else task.shared++;
  const w = task;
  const result = new Promise<T>((resolve, reject) => {
    const release = () => {
      signal.removeEventListener('abort', abort);
      w.controller.signal.removeEventListener('abort', abort);
      w.watch.delete(sub);
    };
    const sub: Subscriber = {
      ok: (value) => {
        release();
        resolve(value as T);
      },
      fail: (e) => {
        release();
        reject(e);
      },
    };
    const abort = () => {
      sub.fail(cancelled());
      if (!w.watch.size) {
        if (jobs.get(w.key) === w) jobs.delete(w.key);
        const i = pending.indexOf(w);
        if (i >= 0) pending.splice(i, 1);
        w.controller.abort();
        emit();
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    w.controller.signal.addEventListener('abort', abort, { once: true });
    w.watch.add(sub);
  });
  drain();
  return result;
}
