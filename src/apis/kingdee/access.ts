import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { pendingWork } from '@/lib/usePendingWork';
import { isTauriRuntime } from './transport';

const root = 'Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.';
const reads = new Set(
  [
    'ExecuteBillQuery',
    'BillQuery',
    'QueryBusinessInfo',
    'QueryGroupInfo',
    'View',
    'GetSysReportData',
  ].map((name) => root + name),
);
reads.add('Kingdee.BOS.WebApi.ServicesStub.AuthService.ValidateUser');
reads.add(
  'Kingdee.BOS.ServiceFacade.ServicesStub.Account.AccountService.GetDataCenterList',
);

export const isKingdeeRead = (service: string) => reads.has(service);

export const useErpAccess = create<{
  locked: boolean;
  busy: boolean;
  error: string;
}>(() => ({ locked: false, busy: false, error: '' }));

export async function accountProtection(
  server: string,
  account: string,
  enabled?: boolean,
) {
  if (!server || !account.trim()) throw new Error('请先选择账套');
  if (isTauriRuntime())
    return invoke<boolean>('kingdee_default_read_only', {
      server,
      account,
      enabled: enabled ?? null,
    });
  const key =
    'whoosh:read-only:' +
    JSON.stringify([server, account.trim().toLowerCase()]);
  if (enabled === true) localStorage.setItem(key, '1');
  else if (enabled === false) localStorage.removeItem(key);
  return localStorage.getItem(key) === '1';
}
export function requireWriteAccess() {
  const state = useErpAccess.getState();
  if (state.busy || state.error)
    throw new Error('无法确认金蝶读写模式，已阻止写入。请在系统设置重新核对。');
  if (state.locked) throw new Error('金蝶只读保护已开启，未发送写入请求');
}

export function useWriteBlocked() {
  return useErpAccess((s) => s.locked || s.busy || !!s.error);
}

// 本次运行的保护与默认登录偏好分开。没有偏好的新账号不会自动解除当前保护。
export async function changeErpAccess(enabled?: boolean) {
  const state = useErpAccess.getState();
  if (state.busy) return;
  if (enabled && pendingWork().includes('正在处理金蝶单据'))
    throw new Error('仍有单据处理中，请在完成后开启保护');
  useErpAccess.setState({ busy: true });
  try {
    const locked = isTauriRuntime()
      ? await invoke<boolean>('kingdee_read_only', { enabled: enabled ?? null })
      : (enabled ?? state.locked);
    if (typeof locked !== 'boolean') throw new Error('无法确认金蝶访问模式');
    useErpAccess.setState({ locked, error: '', busy: false });
  } catch (e) {
    useErpAccess.setState({
      busy: false,
      error: typeof e === 'string' ? e : '读取金蝶保护状态失败，已暂停写入',
    });
  }
}
