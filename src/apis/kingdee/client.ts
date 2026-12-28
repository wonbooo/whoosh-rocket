import {
  isKingdeeRead,
  requireWriteAccess,
  accountProtection,
  changeErpAccess,
  useErpAccess,
} from './access';
import { noteIssue } from '@/store/useDiagnostics';
import { invoke } from '@tauri-apps/api/core';
import {
  canReuseCredential,
  assertGeneration,
  normalizeServerUrl,
  type KingdeeConnectionSettings,
} from '@/store/useKingdeeStore';
import axios, { type AxiosError } from 'axios';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import type { KingdeeConfig, KingdeeLoginResult } from '@/types/kingdee';
import {
  isTauriRuntime,
  parseKingdeeBody,
  KINGDEE_JSON_HEADERS,
} from '@/apis/kingdee/transport';
import { isAuthFailure, wrapAuthError } from '@/apis/kingdee/utils';

const AUTH_SERVICES = [
  'AuthService.ValidateUser',
  'AccountService.GetDataCenterList',
];

export class KingdeeError extends Error {
  readonly payload?: unknown;

  constructor(message: string, payload?: unknown) {
    super(message);
    this.name = 'KingdeeError';
    this.payload = payload;
  }
}

export class KingdeeAuthError extends KingdeeError {
  constructor(payload: unknown) {
    super('金蝶认证失败', payload);
    this.name = 'KingdeeAuthError';
  }
}

export function getKingdeeConfig(): KingdeeConfig {
  const stored = useKingdeeStore.getState();
  return {
    serverUrl: normalizeServerUrl(
      stored.serverUrl || import.meta.env.VITE_KD_SERVER_URL || '',
    ),
    acctId: stored.acctName,
    username: stored.username,
    lcid: Number(import.meta.env.VITE_KD_LCID ?? 2052),
  };
}

function isAuthService(serviceName: string): boolean {
  return AUTH_SERVICES.some((item) => serviceName.includes(item));
}

function payloadMessage(payload: unknown): string | undefined {
  if (typeof payload === 'string' && payload.trim()) {
    return payload;
  }
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  return undefined;
}

export function formatLoginSuccessToast(
  result: KingdeeLoginResult,
  fallbackName = '',
): { title: string; description: string } {
  const userName = result.Context?.UserName?.trim() || fallbackName || '用户';
  const company =
    result.Context?.CustomName?.trim() ||
    result.Context?.DataCenterName?.trim() ||
    '';

  return {
    title: '登录成功',
    description: company ? `${userName}，${company}` : `欢迎回来，${userName}`,
  };
}

export function formatKingdeeError(error: unknown): string {
  if (error instanceof KingdeeError) {
    const extra = payloadMessage(error.payload);
    if (extra && extra !== error.message) {
      return extra;
    }
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return '请检查连接信息';
}

import { pooledRead, resetReads, clearReadCache } from './readPool';
let connection = new AbortController();
useKingdeeStore.subscribe((state, prev) => {
  if (state.generation !== prev.generation) {
    const previous = connection;
    connection = new AbortController();
    previous.abort();
    resetReads();
  }
});

function makeBody(parameters: unknown[]) {
  return {
    format: 1,
    useragent: 'ApiClient',
    rid: crypto.randomUUID(),
    parameters,
    timestamp: String(Math.floor(Date.now() / 1000)),
    v: '1.0',
  };
}

async function postJson<T>(
  server: string,
  service: string,
  parameters: unknown[],
  session: string | null,
  signal: AbortSignal,
): Promise<T> {
  if (!server) throw new KingdeeError('请检查金蝶服务地址');
  signal.throwIfAborted();
  const body = makeBody(parameters);
  if (isTauriRuntime()) {
    const cancel = () => {
      void invoke('kingdee_cancel', { rid: body.rid }).catch(() => undefined);
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const text = await invoke<string>('kingdee_request', {
        server,
        service,
        body,
        session,
      });
      return parseKingdeeBody<T>(text);
    } catch (error) {
      throw new KingdeeError(
        typeof error === 'string' ? error : '金蝶未返回有效响应',
      );
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  const url = server + service + '.common.kdsvc';
  try {
    const { data } = await axios.post<T>(
      '/__kingdee?target=' + encodeURIComponent(url),
      body,
      {
        timeout: 120000,
        signal,
        headers: {
          ...KINGDEE_JSON_HEADERS,
          ...(session ? { 'kdservice-sessionid': session } : {}),
        },
      },
    );
    return data;
  } catch (error) {
    const { response } = error as AxiosError;
    throw new KingdeeError(
      payloadMessage(response?.data) ||
        (response
          ? '金蝶接口 HTTP ' + response.status
          : '金蝶连接失败，请检查网络和服务器地址'),
    );
  }
}

export async function execute<T = unknown>(
  serviceName: string,
  parameters: unknown[] = [],
  signal?: AbortSignal,
): Promise<T> {
  const auth = isAuthService(serviceName);
  if (!isKingdeeRead(serviceName)) requireWriteAccess();
  const { generation, sessionId } = useKingdeeStore.getState();
  if (!auth && !sessionId) throw new KingdeeError('未连接金蝶，请主动连接');
  const op = auth
    ? '连接'
    : isKingdeeRead(serviceName)
      ? '金蝶查询'
      : '金蝶写单';
  const linked = signal
    ? AbortSignal.any([signal, connection.signal])
    : connection.signal;
  const url = getKingdeeConfig().serverUrl;
  const post = (s: AbortSignal) =>
    postJson<T>(url, serviceName, parameters, auth ? null : sessionId, s);
  if (op === '金蝶写单') clearReadCache();
  const data = await (
    op === '金蝶查询'
      ? pooledRead<T>(
          serviceName.split('.').at(-1)!,
          parameters,
          linked,
          post,
          signal,
        )
      : post(linked)
  ).catch((error: unknown) => {
    signal?.throwIfAborted();
    if (generation === useKingdeeStore.getState().generation)
      noteIssue(
        op,
        '请求',
        op === '金蝶写单' ? '请在原批次核实' : '请检查网络和连接配置',
      );
    throw error;
  });
  signal?.throwIfAborted();
  assertGeneration(generation);
  if (!auth && isAuthFailure(data)) {
    useKingdeeStore.getState().expireSession();
    noteIssue(op, '请求', '请重新登录');
    throw new KingdeeAuthError(wrapAuthError(data));
  }
  return data;
}

export async function executeForm<T = unknown>(
  method: string,
  formId: string,
  data: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return execute<T>(
    `Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.${method}`,
    [formId, JSON.stringify(data)],
    signal,
  );
}

export async function executeData<T = unknown>(
  method: string,
  data: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return execute<T>(
    `Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.${method}`,
    [data],
    signal,
  );
}

const logins = new Map<number, Promise<KingdeeLoginResult>>();
// 同一代连接只发起一次登录。任何写请求都不会因登录而自动重放。
export function loginByPassword() {
  const state = useKingdeeStore.getState();
  const id = state.generation;
  const pending = logins.get(id);
  if (pending) return pending;
  const login = authenticate(state, false).finally(() => logins.delete(id));
  logins.set(id, login);
  return login;
}

export function testAndConnect(settings: KingdeeConnectionSettings) {
  return authenticate(settings, true);
}

async function authenticate(
  settings: KingdeeConnectionSettings,
  replace: boolean,
) {
  const { generation } = useKingdeeStore.getState();
  const server = normalizeServerUrl(settings.serverUrl);
  if (
    !server ||
    !settings.acctName ||
    !settings.username ||
    (!settings.password && !canReuseCredential(settings))
  ) {
    throw new KingdeeError('请先在设置中填写有效的金蝶连接信息');
  }
  const result = await postJson<KingdeeLoginResult>(
    server,
    'Kingdee.BOS.WebApi.ServicesStub.AuthService.ValidateUser',
    [
      settings.acctName,
      settings.username,
      settings.password || null,
      getKingdeeConfig().lcid,
    ],
    null,
    connection.signal,
  ).finally(async () => {
    // The native login command may have engaged an account guard even on a failed login.
    if (isTauriRuntime()) await changeErpAccess();
  });
  assertGeneration(generation);
  if (result?.LoginResultType !== 1) {
    throw new KingdeeError(
      result?.Message || '登录失败，请核对账套、用户名、密码和登录权限',
    );
  }
  const id =
    result.KDSVCSessionId ||
    result.Context?.SessionId ||
    result.Context?.UserToken;
  if (!id) throw new KingdeeError('登录成功但未返回会话 ID');
  if (
    !isTauriRuntime() &&
    (await accountProtection(server, settings.acctName))
  ) {
    await changeErpAccess(true);
    if (!useErpAccess.getState().locked)
      throw new KingdeeError('请先确认只读保护状态');
  }
  assertGeneration(generation);
  if (replace)
    await useKingdeeStore
      .getState()
      .setSettings({ ...settings, serverUrl: server }, generation);
  assertGeneration(generation + (replace ? 1 : 0));
  const org = result.Context?.CurrentOrganizationInfo;
  const value = String(org?.ID ?? '').trim();
  const orgId = /^\d+$/.test(value) ? Number(value) : NaN;
  useKingdeeStore
    .getState()
    .setSession(
      id,
      result.Context?.UserName ?? settings.username,
      Number.isSafeInteger(orgId) && orgId > 0 ? orgId : null,
      org?.Name ?? null,
    );
  return result;
}

export async function getDataCenters(): Promise<unknown> {
  return execute(
    'Kingdee.BOS.ServiceFacade.ServicesStub.Account.AccountService.GetDataCenterList',
  );
}
