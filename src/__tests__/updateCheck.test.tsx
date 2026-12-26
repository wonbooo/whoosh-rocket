import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { registerPendingWork } from '@/lib/usePendingWork';
import { UpdateButton } from '@/components/shared/UpdateOffer';

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  os: 'windows',
}));
vi.mock('@/lib/platform', async (original) => {
  return {
    ...(await original<typeof import('@/lib/platform')>()),
    get desktopOS() {
      return mocks.os;
    },
  };
});
beforeEach(() => {
  mocks.os = 'windows';
  mocks.check.mockReset();
  mocks.relaunch.mockReset();
});
vi.mock('@/apis/kingdee/transport', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }));
it.each(['macos', 'linux'])('%s 不主动检查或安装 Windows 更新', async (os) => {
  mocks.os = os;
  await act(async () => {
    render(<UpdateButton />);
  });
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(mocks.check).not.toHaveBeenCalled();
  expect(mocks.relaunch).not.toHaveBeenCalled();
});
it('can retry after failure and distinguishes no update from an error', async () => {
  const user = userEvent.setup();
  mocks.check
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce(null);
  render(<UpdateButton />);
  const retry = await screen.findByRole('button', { name: /检查失败/ });
  await user.click(retry);
  expect(
    await screen.findByRole('button', { name: /已是最新版/ }),
  ).toBeInTheDocument();
});
it('blocks installation with pending work, supports retry and releases the resource', async () => {
  const user = userEvent.setup();
  const close = vi.fn(async () => undefined);
  const downloadAndInstall = vi
    .fn()
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce(undefined);
  mocks.check.mockResolvedValueOnce({
    version: '1.2.3',
    downloadAndInstall,
    close,
  });
  const view = render(<UpdateButton />);
  await user.click(await screen.findByRole('button', { name: '有可用更新' }));
  const done = registerPendingWork('正在处理金蝶单据');
  const submit = screen.getByRole('button', { name: '确定' });
  try {
    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('暂不能安装');
    expect(downloadAndInstall).not.toHaveBeenCalled();
  } finally {
    done();
  }
  await user.click(submit);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(/更新没有完成/),
  );
  expect(mocks.relaunch).not.toHaveBeenCalled();
  await user.click(submit);
  await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledOnce());
  view.unmount();
  expect(close).toHaveBeenCalledOnce();
});
