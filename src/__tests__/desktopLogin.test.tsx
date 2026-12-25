import { invoke } from '@tauri-apps/api/core';
import { waitFor, render, screen, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { canReuseCredential, useKingdeeStore } from '@/store/useKingdeeStore';
import { SettingsDialog } from '@/components/shared/SettingsDialog';
import { testAndConnect } from '@/apis/kingdee/client';

it('桌面重启只恢复公开连接字段，凭据仅供原账号重连，切换或忘记时失效', async () => {
  const saved = {
    serverUrl: 'https://erp.example/',
    acctName: 'A',
    username: 'buyer',
    remember: true,
  };
  const credential = { ...saved, password: '' };
  const put = vi.fn();
  const close = vi.fn();
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'db_list')
      return [
        [
          'kingdee',
          JSON.stringify({
            version: 1,
            state: { ...saved, cookie: 'private', orgId: 1, extra: 'unused' },
          }),
        ],
      ];
    if (command === 'kingdee_request')
      return JSON.stringify({
        LoginResultType: 1,
        KDSVCSessionId: 's',
        Context: { CurrentOrganizationInfo: { ID: 1 } },
      });
    if (command === 'db_put') put(args);
    if (['db_put', 'db_delete', 'kingdee_credential'].includes(command)) return;
    throw Error(command);
  });
  try {
    const { unmount } = render(<SettingsDialog open onOpenChange={close} />);
    const password = await screen.findByPlaceholderText(/留空使用/);
    expect(password).toHaveValue('');
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        value: JSON.stringify({ version: 1, state: saved }),
      }),
    );
    expect(canReuseCredential(credential)).toBe(true);
    for (const patch of [
      { acctName: 'B' },
      { username: 'other' },
      { serverUrl: 'https://other.example/' },
      { remember: false },
    ]) {
      expect(canReuseCredential({ ...credential, ...patch })).toBe(false);
      await expect(testAndConnect({ ...credential, ...patch })).rejects.toThrow(
        /设置中填写/,
      );
    }
    fireEvent.click(screen.getByRole('button', { name: '测试并连接' }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(invoke).toHaveBeenCalledWith(
      'kingdee_request',
      expect.objectContaining({
        body: expect.objectContaining({
          parameters: ['A', 'buyer', null, expect.any(Number)],
        }),
      }),
    );
    expect(useKingdeeStore.getState().sessionId).toBe('s');
    expect(invoke).not.toHaveBeenCalledWith(
      'kingdee_credential',
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: '忘记账号' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认' }));
    await waitFor(() => expect(useKingdeeStore.getState().username).toBe(''));
    expect(invoke).toHaveBeenCalledWith('kingdee_credential', {
      account: JSON.stringify([saved.serverUrl, 'A', 'buyer']),
      password: null,
    });
    expect(invoke).toHaveBeenCalledWith('db_delete', {
      namespace: 'kingdee',
      key: 'kingdee',
    });
    expect(canReuseCredential(credential)).toBe(false);
    unmount();
    await useKingdeeStore
      .getState()
      .setSettings({ ...credential, password: 'test-value' });
    expect(useKingdeeStore.getState().password).toBe('');
    expect(useKingdeeStore.getState().hasSettings()).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
