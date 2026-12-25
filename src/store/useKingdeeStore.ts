import { resetDiagnostics } from './useDiagnostics';
import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { createRecord, whenHydrated } from '@/lib/persistedRecord';

export interface KingdeeConnectionSettings {
  serverUrl: string;
  acctName: string;
  username: string;
  password: string;
  remember?: boolean;
}

export interface KingdeeState extends KingdeeConnectionSettings {
  sessionId: string | null;
  userName: string | null;
  orgId: number | null;
  orgName: string | null;
  generation: number;
  disconnected: boolean;
  notice: string;
  setSettings: (
    settings: KingdeeConnectionSettings,
    expectedGeneration?: number,
  ) => Promise<void>;
  setSession: (
    sessionId: string,
    userName?: string | null,
    orgId?: number | null,
    orgName?: string | null,
  ) => void;
  clearSession: () => void;
  expireSession: () => void;
  forget: () => Promise<void>;
  hasSettings: () => boolean;
}

export function normalizeServerUrl(input: string) {
  try {
    const url = new URL(input.trim());
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      return '';
    return url.href.replace(/\/+$/, '') + '/';
  } catch {
    return '';
  }
}

function publicSettings(settings: KingdeeConnectionSettings) {
  return {
    serverUrl: settings.serverUrl,
    acctName: settings.acctName,
    username: settings.username,
    remember: Boolean(settings.remember && isTauriRuntime()),
  };
}
const empty = {
  serverUrl: '',
  acctName: '',
  username: '',
  password: '',
  remember: false,
};
const signedOut = {
  sessionId: null,
  userName: null,
  orgId: null,
  orgName: null,
  disconnected: true,
};

export function credentialKey(s: KingdeeConnectionSettings) {
  return JSON.stringify([
    normalizeServerUrl(s.serverUrl),
    s.acctName,
    s.username,
  ]);
}
export function canReuseCredential(
  value: KingdeeConnectionSettings,
  stored = useKingdeeStore.getState(),
) {
  return !!(
    isTauriRuntime() &&
    stored.remember &&
    value.remember &&
    stored.username &&
    stored.acctName &&
    normalizeServerUrl(stored.serverUrl) &&
    credentialKey(stored) === credentialKey(value)
  );
}

export function identityKey(s: KingdeeState) {
  if (!s.sessionId) return '';
  return JSON.stringify([
    normalizeServerUrl(s.serverUrl) || s.serverUrl,
    s.acctName,
    s.orgId,
    s.username || s.userName,
  ]);
}
export function connectionKey(s: KingdeeState) {
  return JSON.stringify([identityKey(s), s.generation]);
}
export function privateNamespace(base: string, s = useKingdeeStore.getState()) {
  const id = identityKey(s);
  return id ? base + '@' + id : base + '@offline';
}

export function assertGeneration(expected: number) {
  if (useKingdeeStore.getState().generation !== expected)
    throw new Error('连接已变化，请在当前账套重新操作');
}

async function keyring(s: KingdeeConnectionSettings, password: string | null) {
  if (!isTauriRuntime()) return;
  await invoke('kingdee_credential', { account: credentialKey(s), password });
}

const settingsKey = 'kingdee';
function writeSettings(s: KingdeeConnectionSettings) {
  return createRecord(settingsKey).set(
    settingsKey,
    JSON.stringify({ version: 1, state: publicSettings(s) }),
  );
}

let mutation = Promise.resolve();
function enqueue(change: () => Promise<void>) {
  const result = mutation.then(change);
  mutation = result.catch(() => undefined);
  return result;
}

export const useKingdeeStore = create<KingdeeState>((set, get) => ({
  ...empty,
  ...signedOut,
  generation: 0,
  notice: '',
  setSettings: (settings, expectedGeneration = get().generation) =>
    enqueue(async () => {
      await whenHydrated(settingsKey);
      assertGeneration(expectedGeneration);
      const prev = get();
      const next = { ...settings, ...publicSettings(settings) };
      const changed = credentialKey(prev) !== credentialKey(next);
      if (next.remember) {
        if (next.password) await keyring(next, next.password);
        else if (changed || !prev.remember) throw new Error('请重新输入密码');
      }
      if (prev.remember && (changed || !next.remember))
        await keyring(prev, null);
      assertGeneration(expectedGeneration);
      await writeSettings(next);
      assertGeneration(expectedGeneration);
      set({
        ...next,
        password: next.remember ? '' : next.password,
        ...signedOut,
        notice: '',
        generation: prev.generation + 1,
      });
    }),
  setSession: (sessionId, userName = null, orgId = null, orgName = null) =>
    set((state) => ({
      sessionId,
      userName,
      orgId,
      orgName,
      notice: '',
      disconnected: false,
      generation: state.generation + 1,
    })),
  clearSession: () =>
    set((state) => ({
      ...signedOut,
      password: '',
      notice: '',
      generation: state.generation + 1,
    })),
  expireSession: () =>
    set((state) => ({
      ...signedOut,
      disconnected: false,
      notice: '会话已过期，请重新连接',
      generation: state.generation + 1,
    })),
  forget: () =>
    enqueue(async () => {
      const current = get();
      current.clearSession();
      if (current.remember) await keyring(current, null);
      await createRecord(settingsKey).remove(settingsKey);
      set({ ...empty, notice: '' });
    }),
  hasSettings: () => {
    const s = get();
    return Boolean(
      s.serverUrl && s.acctName && s.username && (s.password || s.remember),
    );
  },
}));

let loading: Promise<void> | undefined;
export function loadConnection() {
  if (!loading) {
    const generation = useKingdeeStore.getState().generation;
    loading = whenHydrated(settingsKey)
      .then(async () => {
        if (generation !== useKingdeeStore.getState().generation) return;
        const raw = createRecord(settingsKey).get(settingsKey);
        if (!raw) return;
        const data = JSON.parse(raw);
        if (
          !data ||
          typeof data !== 'object' ||
          Array.isArray(data) ||
          (data.version !== undefined &&
            data.version !== 0 &&
            data.version !== 1)
        )
          throw new Error('本机连接格式不兼容，请重新填写。');
        const s = data?.state ?? data;
        const text = (value: unknown) =>
          typeof value === 'string' ? value.trim() : '';
        const settings = {
          ...empty,
          serverUrl: normalizeServerUrl(text(s?.serverUrl)),
          acctName: text(s?.acctName),
          username: text(s?.username),
          remember:
            data.version === 1 && s?.remember === true && isTauriRuntime(),
        };
        // 旧版没有储存密码的单独同意。迁移只保留公开连接字段，不导入旧会话。
        const legacy = !!(s?.password || s?.sessionId);
        const sanitized = JSON.stringify({
          version: 1,
          state: publicSettings(settings),
        });
        if (raw !== sanitized) await writeSettings(settings);
        if (generation === useKingdeeStore.getState().generation) {
          useKingdeeStore.setState({
            ...settings,
            notice: legacy ? '旧版登录信息已清除，请重新输入密码' : '',
          });
        }
      })
      .catch((error) => {
        loading = undefined;
        throw error;
      });
  }
  return loading;
}

useKingdeeStore.subscribe((next, prev) => {
  if (connectionKey(next) !== connectionKey(prev)) resetDiagnostics();
});
