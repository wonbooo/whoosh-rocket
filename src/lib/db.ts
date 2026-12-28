import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';

export interface DbEntry {
  key: string;
  value: string;
}

export type Replacement = { expected: string | null; value: string };

export type RecordChange = {
  namespace: string;
  key: string;
  expected: string | null;
  value: string | null;
};
export type NamespaceCheck = { namespace: string; keys: string[] };
export const db = {
  commit(changes: RecordChange[], checks: NamespaceCheck[]): Promise<boolean> {
    return invoke('db_commit_records', { changes, checks });
  },
  isAvailable: isTauriRuntime,

  restoreOffice(
    identity: string,
    workspace: Replacement,
    office: Replacement,
  ): Promise<boolean> {
    return invoke('restore_office', { identity, workspace, office });
  },

  get(namespace: string, key: string): Promise<string | null> {
    return invoke<string | null>('db_get', { namespace, key });
  },

  put(namespace: string, key: string, value: string): Promise<void> {
    return invoke<void>('db_put', { namespace, key, value });
  },

  compareExchange(
    namespace: string,
    key: string,
    expected: string | null,
    value: string | null,
  ): Promise<boolean> {
    return invoke('db_compare_exchange', { namespace, key, expected, value });
  },

  delete(namespace: string, key: string): Promise<void> {
    return invoke<void>('db_delete', { namespace, key });
  },

  async list(namespace: string): Promise<DbEntry[]> {
    const rows = await invoke<[string, string][]>('db_list', { namespace });
    return rows.map(([key, value]) => ({ key, value }));
  },
};
