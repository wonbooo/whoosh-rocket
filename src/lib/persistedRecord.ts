import { noteIssue } from '@/store/useDiagnostics';
import { db } from '@/lib/db';

export interface PersistedRecord {
  get(key: string): string | null;
  set(key: string, value: string): void | Promise<void>;
  remove(key: string): void | Promise<void>;
  compareExchange?(
    key: string,
    expected: string | null,
    value: string | null,
  ): Promise<boolean>;
}

const memory = new Map<string, Map<string, string>>();
const hydrated = new Map<string, Promise<void>>();
const pendingWrites = new Map<string, Promise<void>>();

function memoryNamespace(namespace: string) {
  let bucket = memory.get(namespace);
  if (!bucket) {
    bucket = new Map();
    memory.set(namespace, bucket);
  }
  return bucket;
}

function memoryRecord(namespace: string): PersistedRecord {
  const bucket = memoryNamespace(namespace);
  const storageKey = (key: string) => namespace + ':' + key;
  // 浏览器只用于开发与演示。空间不足时向上抛出，不能把临时内存当作已保存。
  const record: PersistedRecord = {
    get: (key) =>
      typeof localStorage === 'undefined'
        ? (bucket.get(key) ?? null)
        : localStorage.getItem(storageKey(key)),
    set(key, value) {
      if (typeof localStorage === 'undefined') bucket.set(key, value);
      else localStorage.setItem(storageKey(key), value);
    },
    remove(key) {
      bucket.delete(key);
      if (typeof localStorage !== 'undefined')
        localStorage.removeItem(storageKey(key));
    },
    async compareExchange(key, expected, value) {
      if (record.get(key) !== expected) return false;
      if (value === null) record.remove(key);
      else record.set(key, value);
      return true;
    },
  };
  return record;
}

// 排队的是写入函数。前一次失败不能阻止下一次手工重试。
function trackWrite<T>(namespace: string, write: () => Promise<T>): Promise<T> {
  const previous = pendingWrites.get(namespace) ?? Promise.resolve();
  const tracked = previous.catch(() => undefined).then(write);
  const tail = tracked.then(() => undefined);
  pendingWrites.set(namespace, tail);
  void tail.then(
    () => {
      if (pendingWrites.get(namespace) === tail)
        pendingWrites.delete(namespace);
    },
    () => noteIssue('本机存储', '读写', '请检查存储空间和权限'),
  );
  return tracked;
}

export function whenPersisted(namespace: string) {
  return pendingWrites.get(namespace) ?? Promise.resolve();
}

export function createRecord(namespace: string): PersistedRecord {
  if (!db.isAvailable()) return memoryRecord(namespace);
  const bucket = memoryNamespace(namespace);
  void whenHydrated(namespace).catch(() => undefined);
  const commit = (key: string, value: string | null) => {
    if (value === null) bucket.delete(key);
    else bucket.set(key, value);
  };
  function save(key: string, value: string | null) {
    return trackWrite(namespace, async () => {
      await whenHydrated(namespace);
      if (value === null) await db.delete(namespace, key);
      else await db.put(namespace, key, value);
      commit(key, value);
    });
  }
  return {
    get: (key) => bucket.get(key) ?? null,
    set: save,
    remove: (key) => save(key, null),
    compareExchange(key, expected, value) {
      return trackWrite(namespace, async () => {
        await whenHydrated(namespace);
        const ok = await db.compareExchange(namespace, key, expected, value);
        commit(key, ok ? value : await db.get(namespace, key));
        return ok;
      });
    },
  };
}

export async function replaceIfCurrent(
  record: PersistedRecord,
  key: string,
  expected: string | null,
  value: string | null,
) {
  if (record.compareExchange)
    return record.compareExchange(key, expected, value);
  // 内存适配器（测试）在同一调用栈里完成读、写。
  if (record.get(key) !== expected) return false;
  if (value == null) await record.remove(key);
  else await record.set(key, value);
  return true;
}

export function recordKeys(namespace: string): string[] {
  if (db.isAvailable() || typeof localStorage === 'undefined')
    return [...memoryNamespace(namespace).keys()];
  const prefix = namespace + ':';
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length));
}

export function whenHydrated(namespace: string): Promise<void> {
  if (!db.isAvailable()) return Promise.resolve();
  let pending = hydrated.get(namespace);
  if (!pending) {
    pending = db
      .list(namespace)
      .then((entries) => {
        const bucket = memoryNamespace(namespace);
        for (const entry of entries) bucket.set(entry.key, entry.value);
      })
      .catch((error: unknown) => {
        hydrated.delete(namespace);
        noteIssue('本机存储', '初始化', '请检查存储空间和权限');
        throw error;
      });
    hydrated.set(namespace, pending);
  }
  return pending;
}
