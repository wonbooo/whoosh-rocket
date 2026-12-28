import { noteIssue } from '@/store/useDiagnostics';
import {
  db,
  type Replacement,
  type RecordChange,
  type NamespaceCheck,
} from '@/lib/db';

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

// Keep writes ordered with regular saves. Desktop uses one SQLite transaction.
export async function restoreOfficePair(
  identity: string,
  workspace: Replacement,
  office: Replacement,
) {
  if (!identity) throw new Error('请先连接账套');
  const left = 'analysis@' + identity,
    right = 'procurement-office@' + identity;
  const a = 'workspace-v2',
    b = 'office-v1';
  if (!db.isAvailable()) {
    const x = memoryRecord(left),
      y = memoryRecord(right);
    if (x.get(a) !== workspace.expected || y.get(b) !== office.expected)
      return false;
    x.set(a, workspace.value);
    try {
      y.set(b, office.value);
    } catch (e) {
      if (workspace.expected === null) x.remove(a);
      else x.set(a, workspace.expected);
      throw e;
    }
    return true;
  }
  return together([left, right], async () => {
    await Promise.all([whenHydrated(left), whenHydrated(right)]);
    const ok = await db.restoreOffice(identity, workspace, office);
    if (ok) {
      memoryNamespace(left).set(a, workspace.value);
      memoryNamespace(right).set(b, office.value);
    } else {
      const values = await Promise.all([db.get(left, a), db.get(right, b)]);
      for (const [ns, key, value] of [
        [left, a, values[0]],
        [right, b, values[1]],
      ] as const) {
        if (value === null) memoryNamespace(ns).delete(key);
        else memoryNamespace(ns).set(key, value);
      }
    }
    return ok;
  });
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

// Compare every observed value before publishing any part of a multi-record save.
// Register a barrier on all affected namespaces synchronously to avoid deadlocks
// with old single-record saves and keep adjacent autosaves in submission order.
function together<T>(names: string[], fn: () => Promise<T>) {
  const previous = names.map((ns) => whenPersisted(ns).catch(() => {}));
  const write = Promise.all(previous).then(fn);
  const tail = write.then(() => {});
  for (const ns of names) pendingWrites.set(ns, tail);
  void tail.then(
    () => {
      for (const ns of names)
        if (pendingWrites.get(ns) === tail) pendingWrites.delete(ns);
    },
    () => noteIssue('本机存储', '读写', '请检查存储空间和权限'),
  );
  return write;
}
export async function commitRecords(
  changes: RecordChange[],
  checks: NamespaceCheck[] = [],
  before?: () => void,
) {
  const names = [...new Set([...changes, ...checks].map((v) => v.namespace))];
  if (!changes.length) return true;
  const ids = changes.map((v) => JSON.stringify([v.namespace, v.key]));
  if (new Set(ids).size !== ids.length) throw Error('同一存储记录重复写入');
  if (!db.isAvailable()) {
    const execute = () => {
      before?.();
      for (const c of checks)
        if (
          JSON.stringify(recordKeys(c.namespace).sort()) !==
          JSON.stringify([...c.keys].sort())
        )
          return false;
      for (const c of changes)
        if (memoryRecord(c.namespace).get(c.key) !== c.expected) return false;
      const changed: RecordChange[] = [];
      const put = (c: RecordChange, value: string | null) => {
        const store = memoryRecord(c.namespace);
        if (value === null) store.remove(c.key);
        else store.set(c.key, value);
      };
      try {
        const size = (c: RecordChange) =>
          (c.value?.length ?? 0) - (c.expected?.length ?? 0);
        for (const c of [...changes].sort((a, b) => size(a) - size(b))) {
          if (c.expected === c.value) continue;
          put(c, c.value);
          changed.push(c);
        }
        return true;
      } catch (e) {
        for (const c of changed.reverse()) put(c, c.expected);
        throw e;
      }
    };
    return typeof navigator !== 'undefined' && navigator.locks?.request
      ? navigator.locks.request('whoosh-records', execute)
      : execute();
  }
  return together(names, async () => {
    await Promise.all(names.map(whenHydrated));
    before?.();
    const ok = await db.commit(changes, checks);
    if (ok) {
      for (const { namespace, key, value } of changes) {
        const bucket = memoryNamespace(namespace);
        if (value === null) bucket.delete(key);
        else bucket.set(key, value);
      }
    } else {
      await Promise.all(
        names.map(async (ns) => {
          const entries = await db.list(ns),
            bucket = memoryNamespace(ns);
          bucket.clear();
          for (const item of entries) bucket.set(item.key, item.value);
        }),
      );
    }
    return ok;
  });
}
