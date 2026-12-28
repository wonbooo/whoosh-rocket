import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
  useLocation,
} from 'react-router-dom';
import { vi } from 'vitest';
import { transferableAbortController } from 'node:util';
import { ExitButton, ExitGuard } from '@/components/shared/ExitGuard';
import { NavigationGuard } from '@/components/shared/NavigationGuard';
import { registerPendingWork, usePendingWork } from '@/lib/usePendingWork';
import { noteUpdate } from '@/store/useDiagnostics';

const hooks = vi.hoisted(() => ({
  listen: vi.fn(),
  stop: vi.fn(),
  destroy: vi.fn(),
}));
vi.mock('@/apis/kingdee/transport', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ listen: hooks.listen, destroy: hooks.destroy }),
}));

function Draft() {
  const { search } = useLocation();
  const drafting = search === '?kind=packaging';
  usePendingWork('下单草稿', drafting);
  if (!drafting) return <Link to="/home">打开工作台</Link>;
  return <Link to="/orders?kind=subcontract">切换单据</Link>;
}

// jsdom 的 AbortSignal 无法传给 React Router 使用的 Node 原生 Request。
beforeEach(() => {
  vi.stubGlobal('AbortController', transferableAbortController().constructor);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function guard() {
  hooks.listen.mockReset().mockResolvedValue(hooks.stop);
  hooks.stop.mockClear();
  hooks.destroy.mockReset();
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <ExitGuard />
            <ExitButton />
            <NavigationGuard />
            <Outlet />
          </>
        ),
        children: [
          { path: 'orders', element: <Draft /> },
          { path: 'home', element: <h1>采购工作台</h1> },
        ],
      },
    ],
    { initialEntries: ['/orders?kind=packaging'] },
  );
  const rendered = render(<RouterProvider router={router} />);
  return { router, ...rendered };
}

it('安装期间收到退出请求时会保留主窗口', async () => {
  guard();
  noteUpdate('正在安装');
  try {
    fireEvent.click(screen.getByRole('button', { name: '彻底退出' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(hooks.destroy).not.toHaveBeenCalled();
  } finally {
    noteUpdate('未检查');
  }
});

it('有下单草稿时保护刷新，切换页面可以先取消再明确放弃', async () => {
  const { router } = guard();
  const refresh = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(refresh);
  expect(refresh.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByText('切换单据'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('下单草稿');
  fireEvent.click(screen.getByText('留在此页'));
  expect(router.state.location.pathname).toBe('/orders');
  expect(router.state.location.search).toBe('?kind=packaging');
  fireEvent.click(screen.getByText('切换单据'));
  fireEvent.click(await screen.findByText('仍然离开'));
  await screen.findByText('打开工作台');
  expect(router.state.location.search).toBe('?kind=subcontract');
  const fresh = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(fresh);
  expect(fresh.defaultPrevented).toBe(false);
  let release!: () => void;
  act(() => {
    release = registerPendingWork('正在保存看板');
  });
  try {
    fireEvent.click(screen.getByText('打开工作台'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('正在保存看板');
    fireEvent.click(screen.getByText('留在此页'));
    expect(router.state.location.pathname).toBe('/orders');
  } finally {
    act(() => release());
  }
  act(() => {
    release = registerPendingWork('正在处理金蝶单据');
  });
  try {
    fireEvent.click(screen.getByText('打开工作台'));
    expect(await screen.findByRole('heading')).toHaveTextContent('采购工作台');
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally {
    act(() => release());
  }
});

it('只订阅彻底退出事件，取消保留工作，重复点击托盘只需一次确认', async () => {
  const { unmount } = guard();
  await waitFor(() =>
    expect(hooks.listen).toHaveBeenCalledWith(
      'whoosh-exit-requested',
      expect.any(Function),
    ),
  );
  const exit = hooks.listen.mock.calls[0][1] as () => Promise<void>;
  let attempt!: Promise<void>;
  act(() => {
    attempt = exit();
    void exit();
  });
  expect(await screen.findByRole('dialog')).toHaveTextContent('下单草稿');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.click(screen.getByText('取消'));
  await attempt;
  expect(hooks.destroy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '彻底退出' }));
  fireEvent.click(await screen.findByText('仍然退出'));
  await waitFor(() => expect(hooks.destroy).toHaveBeenCalledOnce());
  unmount();
  await waitFor(() => expect(hooks.stop).toHaveBeenCalledOnce());
});

it('退出确认期间出现新的写单任务会阻止销毁窗口', async () => {
  guard();
  fireEvent.click(screen.getByRole('button', { name: '彻底退出' }));
  let dispose!: () => void;
  act(() => {
    dispose = registerPendingWork('正在处理金蝶单据');
  });
  try {
    fireEvent.click(await screen.findByText('仍然退出'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(hooks.destroy).not.toHaveBeenCalled();
  } finally {
    act(() => dispose());
  }
});

it('无需授权或路由也能从托盘退出', async () => {
  hooks.listen.mockReset().mockResolvedValue(hooks.stop);
  hooks.destroy.mockReset();
  render(<ExitGuard />);
  await waitFor(() => expect(hooks.listen).toHaveBeenCalledOnce());
  act(() => {
    void hooks.listen.mock.calls[0][1]();
  });
  expect(await screen.findByRole('dialog')).toHaveTextContent('最小化到任务栏');
  fireEvent.click(screen.getByText('彻底退出'));
  await waitFor(() => expect(hooks.destroy).toHaveBeenCalledOnce());
});
