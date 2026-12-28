import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import axios from 'axios';
import {
  changeErpAccess,
  requireWriteAccess,
  useErpAccess,
  isKingdeeRead,
} from '@/apis/kingdee/access';
import { executeForm, execute, testAndConnect } from '@/apis/kingdee/client';
import { registerPendingWork } from '@/lib/usePendingWork';
import * as transport from '@/apis/kingdee/transport';

vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<typeof import('@tauri-apps/api/core')>()),
  invoke: vi.fn(),
}));
const root = 'Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.';
afterEach(() => {
  useErpAccess.setState({ busy: false, locked: false, error: '' });
  vi.restoreAllMocks();
  vi.mocked(invoke).mockReset();
});
describe('金蝶只读保护', () => {
  it('本机默认保护即使在登录失败时生效也会同步到界面', async () => {
    vi.spyOn(transport, 'isTauriRuntime').mockReturnValue(true);
    vi.mocked(invoke)
      .mockRejectedValueOnce('模拟登录失败')
      .mockResolvedValueOnce(true);
    await expect(
      testAndConnect({
        serverUrl: 'https://account.example/k3cloud',
        acctName: 'A',
        username: 'demo',
        password: 'fixture',
      }),
    ).rejects.toThrow('模拟登录失败');
    expect(invoke).toHaveBeenLastCalledWith('kingdee_read_only', {
      enabled: null,
    });
    expect(useErpAccess.getState().locked).toBe(true);
    expect(() => requireWriteAccess()).toThrow('只读保护');
  });
  it('只放行完整查询服务名，未知服务和所有单据写入在调用前就拒绝', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockRejectedValue(new Error('不应联网'));
    await changeErpAccess(true);
    expect(useErpAccess.getState().locked).toBe(true);
    for (const method of [
      'ExecuteBillQuery',
      'BillQuery',
      'View',
      'QueryBusinessInfo',
      'GetSysReportData',
      'QueryGroupInfo',
    ])
      expect(isKingdeeRead(root + method)).toBe(true);
    expect(
      isKingdeeRead('Kingdee.BOS.WebApi.ServicesStub.AuthService.ValidateUser'),
    ).toBe(true);
    for (const method of [
      'Save',
      'BatchSave',
      'Draft',
      'Submit',
      'Audit',
      'WorkflowAudit',
      'UnAudit',
      'Delete',
      'Allocate',
      'ExcuteOperation',
      'Push',
      'SwitchOrg',
      'ViewMore',
      'Other',
    ]) {
      expect(isKingdeeRead(root + method)).toBe(false);
      await expect(executeForm(method, 'Fake', {})).rejects.toThrow('只读保护');
    }
    await expect(execute('other.ExecuteBillQuery')).rejects.toThrow('只读保护');
    expect(post).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    await changeErpAccess();
    expect(() => requireWriteAccess()).toThrow('只读保护');
    await changeErpAccess(false);
    expect(() => requireWriteAccess()).not.toThrow();
  });
  it('进行中的写单不允许切换为已保护状态', async () => {
    const done = registerPendingWork('正在处理金蝶单据');
    try {
      await expect(changeErpAccess(true)).rejects.toThrow('处理中');
    } finally {
      done();
    }
    expect(useErpAccess.getState().locked).toBe(false);
  });
  it('本机模式未确认、读取失败和并发切换时阻止写入，重读成功才恢复', async () => {
    vi.spyOn(transport, 'isTauriRuntime').mockReturnValue(true);
    vi.mocked(invoke)
      .mockRejectedValueOnce('无法确认')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const check = changeErpAccess();
    expect(() => requireWriteAccess()).toThrow('无法确认');
    await changeErpAccess(false);
    expect(invoke).toHaveBeenCalledTimes(1);
    await check;
    expect(() => requireWriteAccess()).toThrow('无法确认');
    await changeErpAccess();
    expect(invoke).toHaveBeenLastCalledWith('kingdee_read_only', {
      enabled: null,
    });
    expect(() => requireWriteAccess()).toThrow('只读保护');
    await changeErpAccess(false);
    expect(invoke).toHaveBeenLastCalledWith('kingdee_read_only', {
      enabled: false,
    });
    expect(() => requireWriteAccess()).not.toThrow();
  });
});
