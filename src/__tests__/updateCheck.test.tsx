import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import type { DownloadEvent } from '@tauri-apps/plugin-updater';
import { pendingWork, registerPendingWork } from '@/lib/usePendingWork';
import { exportDiagnostics, useDiagnostics } from '@/store/useDiagnostics';
import { UpdateButton } from '@/components/shared/UpdateOffer';

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  invoke: vi.fn(),
  toast: vi.fn(),
  desktop: true,
}));
vi.mock('@/apis/kingdee/transport', () => ({
  isTauriRuntime: () => mocks.desktop,
}));
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }));

beforeEach(() => {
  mocks.desktop = true;
  mocks.invoke.mockReset().mockResolvedValue('app');
  mocks.check.mockReset();
  mocks.relaunch.mockReset().mockResolvedValue(undefined);
  mocks.toast.mockReset();
});

const checkState = () => useDiagnostics.getState().check.state;
function offer() {
  const update = {
    version: '1.2.3',
    body: '本次更新说明',
    close: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue(undefined),
    install: vi.fn().mockResolvedValue(undefined),
  };
  mocks.check.mockResolvedValueOnce(update);
  return update;
}
async function openOffer() {
  const user = userEvent.setup();
  const update = offer();
  const view = render(<UpdateButton />);
  await user.click(await screen.findByRole('button', { name: '有可用更新' }));
  const start = () =>
    user.click(screen.getByRole('button', { name: '下载并更新' }));
  return { user, update, view, start };
}

it('浏览器内不请求桌面权限和更新', async () => {
  mocks.desktop = false;
  render(<UpdateButton />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(mocks.invoke).not.toHaveBeenCalled();
  expect(mocks.check).not.toHaveBeenCalled();
});

it.each([null, 'pacman'])(
  '无法安全替换的安装形式 %s 不发起更新',
  async (bundle) => {
    mocks.invoke.mockResolvedValue(bundle);
    render(<UpdateButton />);
    await waitFor(() => expect(checkState()).toBe('需手动更新'));
    expect(mocks.check).not.toHaveBeenCalled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  },
);

it.each([
  ['app', '应用程序'],
  ['deb', 'DEB'],
  ['rpm', 'RPM'],
  ['appimage', 'AppImage'],
  ['nsis', 'Windows'],
])(
  '%s 使用原生路由，由用户确认后下载、安装并按平台重启',
  async (bundle, hint) => {
    mocks.invoke.mockResolvedValue(bundle);
    const { user, update, view, start } = await openOffer();
    expect(mocks.invoke).toHaveBeenCalledWith('desktop_update_bundle');
    expect(mocks.check).toHaveBeenCalledWith({ timeout: 15_000 });
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog')).toHaveTextContent(hint);
    expect(screen.getByRole('dialog')).toHaveTextContent('本次更新说明');
    await user.click(screen.getByRole('button', { name: '稍后再说' }));
    expect(update.download).not.toHaveBeenCalled();
    expect(update.install).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '有可用更新' }));
    update.install.mockImplementation(async () => {
      expect(pendingWork()).toContain('正在安装应用更新');
    });
    await start();
    await waitFor(() => expect(update.install).toHaveBeenCalledOnce());
    expect(update.download).toHaveBeenCalledOnce();
    expect(update.download).toHaveBeenCalledBefore(update.install);
    if (bundle === 'nsis') {
      expect(checkState()).toBe('安装程序已启动');
      expect(mocks.relaunch).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledOnce());
      expect(update.install).toHaveBeenCalledBefore(mocks.relaunch);
    }
    expect(pendingWork()).toBe('');
    view.unmount();
    expect(update.close).toHaveBeenCalledOnce();
  },
);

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
  expect(mocks.check).toHaveBeenCalledTimes(2);
  expect(mocks.toast).not.toHaveBeenCalled();
});

it('长期运行时失败后 30 分钟重试，无更新时 6 小时复查，卸载后停止', async () => {
  vi.useFakeTimers();
  try {
    mocks.check
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(null);
    const view = render(<UpdateButton />);
    await act(async () => {
      await vi.waitFor(() => expect(checkState()).toBe('检查失败'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60_000);
    });
    await act(async () => {
      await vi.waitFor(() => expect(checkState()).toBe('已是最新版'));
    });
    expect(mocks.check).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(3));
    });
    view.unmount();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(mocks.check).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it('确认时有草稿，或下载时新增写单任务，均暂停安装，可继续使用验签后的包', async () => {
  const { user, update, start } = await openOffer();
  const saved = registerPendingWork('下单草稿');
  try {
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent('下单草稿');
    expect(update.download).not.toHaveBeenCalled();
  } finally {
    saved();
  }
  let done = () => {};
  update.download.mockImplementationOnce(async () => {
    done = registerPendingWork('正在处理金蝶单据');
  });
  try {
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent('暂不能安装');
    expect(update.install).not.toHaveBeenCalled();
    expect(mocks.relaunch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '稍后再说' }));
  } finally {
    done();
  }
  await user.click(screen.getByRole('button', { name: '继续安装更新' }));
  await user.click(screen.getByRole('button', { name: '继续安装' }));
  await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledOnce());
  expect(update.download).toHaveBeenCalledOnce();
});

it('下载进度完成仍要等验签结果，校验未通过绝不安装并允许重新下载', async () => {
  const { update, start } = await openOffer();
  let send!: (event: DownloadEvent) => void;
  let fail!: (error: Error) => void;
  update.download.mockImplementationOnce((onEvent) => {
    send = onEvent;
    return new Promise((_, reject) => {
      fail = reject;
    });
  });
  await start();
  act(() => {
    send({ event: 'Started', data: { contentLength: 500 } });
    send({ event: 'Progress', data: { chunkLength: 250 } });
  });
  expect(screen.getByRole('status')).toHaveTextContent('50%');
  act(() => send({ event: 'Finished' }));
  expect(screen.getByRole('status')).toHaveTextContent('校验');
  expect(screen.getByRole('button', { name: '更新中…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '稍后再说' })).toBeDisabled();
  await act(async () => fail(new Error('private signature details')));
  expect(screen.getByRole('alert')).toHaveTextContent('未安装更新');
  // 旧下载的进度消息可能晚于失败结果送达，不能再锁住重试按钮。
  act(() => send({ event: 'Progress', data: { chunkLength: 100 } }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '下载并更新' })).toBeEnabled();
  expect(exportDiagnostics('1.2.2', true, false)).not.toContain('private');
  expect(update.install).not.toHaveBeenCalled();
  expect(mocks.relaunch).not.toHaveBeenCalled();
  await start();
  await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledOnce());
  expect(update.download).toHaveBeenCalledTimes(2);
});

it('系统拒绝安装后可重试，重启失败只重试重启', async () => {
  mocks.invoke.mockResolvedValue('rpm');
  const { user, update, start } = await openOffer();
  update.install.mockRejectedValueOnce(new Error('private authorization'));
  mocks.relaunch.mockRejectedValueOnce(new Error('private restart'));
  await start();
  expect(await screen.findByRole('alert')).toHaveTextContent('安装权限');
  expect(pendingWork()).toBe('');
  expect(mocks.relaunch).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '继续安装' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('新版已安装');
  expect(checkState()).toBe('已安装，待重启');
  await user.click(screen.getByRole('button', { name: '立即重启' }));
  await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledTimes(2));
  expect(update.install).toHaveBeenCalledTimes(2);
  expect(update.download).toHaveBeenCalledOnce();
  expect(exportDiagnostics('1.2.2', true, false)).not.toContain('private');
});

it('安装期间新增工作，完成安装后等待处理工作再重新打开', async () => {
  const { user, update, start } = await openOffer();
  let done = () => {};
  update.install.mockImplementationOnce(async () => {
    done = registerPendingWork('后台写入');
  });
  try {
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent('暂不能重启');
    expect(mocks.relaunch).not.toHaveBeenCalled();
  } finally {
    done();
  }
  await user.click(screen.getByRole('button', { name: '立即重启' }));
  await waitFor(() => expect(mocks.relaunch).toHaveBeenCalledOnce());
  expect(update.install).toHaveBeenCalledOnce();
});

it('下载期间卸载页面，下载完成后释放资源且不会安装', async () => {
  const { update, start, view } = await openOffer();
  let finish!: () => void;
  update.download.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await start();
  view.unmount();
  expect(update.close).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(update.close).toHaveBeenCalledOnce();
  expect(update.install).not.toHaveBeenCalled();
  expect(mocks.relaunch).not.toHaveBeenCalled();
});
