import { vi } from 'vitest';
import axios from 'axios';
import {
  accountProtection,
  changeErpAccess,
  requireWriteAccess,
} from '@/apis/kingdee/access';
import { kingdeeApi } from '@/apis/kingdee/api';
import { useDiagnostics } from '@/store/useDiagnostics';
import {
  loadConnection,
  useKingdeeStore,
  privateNamespace,
} from '@/store/useKingdeeStore';
import {
  execute,
  getKingdeeConfig,
  loginByPassword,
  testAndConnect,
} from '@/apis/kingdee/client';

vi.mock('axios', () => ({ default: { post: vi.fn() } }));
const settings = {
  serverUrl: 'https://kingdee.example/k3cloud/',
  acctName: 'A',
  username: 'account',
  password: 'fake-secret',
};
const result = {
  data: {
    LoginResultType: 1,
    KDSVCSessionId: 'mock-session',
    Context: { CurrentOrganizationInfo: { ID: 1 } },
  },
};

beforeEach(() => {
  vi.mocked(axios.post).mockReset();
  localStorage.clear();
  useKingdeeStore.getState().clearSession();
});

it('切换账套时按规范化地址启用保护，其他账套不自动解除保护', async () => {
  vi.mocked(axios.post).mockResolvedValue(result);
  await accountProtection(settings.serverUrl, 'A', true);
  try {
    await testAndConnect({
      ...settings,
      serverUrl: 'https://KINGDEE.example/k3cloud',
    });
    expect(() => requireWriteAccess()).toThrow('只读保护');
    await testAndConnect({ ...settings, acctName: 'B' });
    expect(() => requireWriteAccess()).toThrow('只读保护');
    expect(axios.post).toHaveBeenCalledTimes(2);
  } finally {
    await changeErpAccess(false);
    await accountProtection(settings.serverUrl, 'A', false);
  }
});
it('migrates the old settings without restoring secrets and forgets the account', async () => {
  localStorage.setItem(
    'kingdee:kingdee',
    JSON.stringify({
      version: 0,
      state: { ...settings, sessionId: 'mock-session' },
    }),
  );
  await loadConnection();
  expect(useKingdeeStore.getState()).toMatchObject({
    acctName: 'A',
    password: '',
    sessionId: null,
  });
  expect(localStorage.getItem('kingdee:kingdee')).not.toMatch(
    /password|sessionId|fake-secret|mock-session/,
  );
  await useKingdeeStore.getState().setSettings(settings);
  useKingdeeStore.getState().setSession('mock-session', 'account', 1);
  expect(localStorage.getItem('kingdee:kingdee')).not.toMatch(
    /password|sessionId|fake-secret|mock-session/,
  );
  await useKingdeeStore.getState().forget();
  expect(localStorage.getItem('kingdee:kingdee')).toBeNull();
});

it('coalesces logins, ignores late success and never reconnects on a normal operation', async () => {
  await useKingdeeStore.getState().setSettings(settings);
  let finish!: (r: typeof result) => void;
  const promise = new Promise<typeof result>((resolve) => {
    finish = resolve;
  });
  const response = { promise, resolve: finish };
  vi.mocked(axios.post).mockReturnValue(response.promise);
  const login = loginByPassword();
  expect(loginByPassword()).toBe(login);
  useKingdeeStore.getState().clearSession();
  response.resolve(result);
  await expect(login).rejects.toThrow(/连接已变化/);
  expect(useKingdeeStore.getState().sessionId).toBeNull();
  await expect(execute('QueryBusinessInfo')).rejects.toThrow(/主动连接/);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

it('keeps an existing connection on candidate failure and never carries the session into the login', async () => {
  await useKingdeeStore.getState().setSettings(settings);
  useKingdeeStore.getState().setSession('private-session', 'Alice', 1);
  const before = privateNamespace('report');
  vi.mocked(axios.post)
    .mockResolvedValueOnce({ data: { LoginResultType: 0, Message: 'invalid' } })
    .mockResolvedValueOnce(result);
  await expect(testAndConnect({ ...settings, acctName: 'B' })).rejects.toThrow(
    'invalid',
  );
  expect(privateNamespace('report')).toBe(before);
  expect(JSON.stringify(vi.mocked(axios.post).mock.calls[0])).not.toContain(
    'private-session',
  );
  await testAndConnect({ ...settings, acctName: 'B' });
  expect(privateNamespace('report')).not.toBe(before);
  expect(useKingdeeStore.getState().acctName).toBe('B');
});

it('cancels the active HTTP query without changing login or recording an outage', async () => {
  await useKingdeeStore.getState().setSettings(settings);
  useKingdeeStore.getState().setSession('session', 'tester', 1);
  const { issues, lastQuery } = useDiagnostics.getState();
  const controller = new AbortController();
  vi.mocked(axios.post).mockImplementationOnce(
    (_url, _body, config) =>
      new Promise((_resolve, reject) => {
        const signal = config!.signal as AbortSignal;
        signal.addEventListener('abort', () => reject(new Error('cancelled')), {
          once: true,
        });
      }),
  );
  const query = kingdeeApi.queryBill({
    formId: 'TEST',
    fieldKeys: 'FID',
    signal: controller.signal,
  });
  expect(JSON.stringify(vi.mocked(axios.post).mock.calls[0][1])).not.toContain(
    'signal',
  );
  controller.abort();
  await expect(query).rejects.toMatchObject({ name: 'AbortError' });
  expect(useDiagnostics.getState()).toMatchObject({ issues, lastQuery });
  expect(useKingdeeStore.getState().sessionId).toBe('session');
});

it('将字符串组织内码与数字内码归入同一身份，非法内码不用于单据', async () => {
  await useKingdeeStore.getState().setSettings(settings);
  expect(getKingdeeConfig()).not.toHaveProperty('password');
  const namespaces = [];
  for (const ID of [1, '1', ' 001 ', 0, 'none', '1e2', '9007199254740993']) {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: { ...result.data, Context: { CurrentOrganizationInfo: { ID } } },
    });
    await loginByPassword();
    namespaces.push(privateNamespace('report'));
  }
  expect(new Set(namespaces.slice(0, 3)).size).toBe(1);
  expect(new Set(namespaces.slice(3)).size).toBe(1);
  expect(namespaces[3]).not.toBe(namespaces[0]);
  expect(useKingdeeStore.getState().orgId).toBeNull();
});
