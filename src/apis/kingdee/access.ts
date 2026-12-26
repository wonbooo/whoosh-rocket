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

export function requireWriteAccess() {
  const state = useErpAccess.getState();
  if (state.busy || state.error)
    throw new Error('无法确认金蝶读写模式，已阻止写入。请在系统设置重新核对。');
  if (state.locked) throw new Error('金蝶只读保护已开启，未发送写入请求');
}

export function useWriteBlocked() {
  return useErpAccess((s) => s.locked || s.busy || !!s.error);
}

// 只影响当前进程，不写入账套设置或备份。切换账号后继续保护。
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
