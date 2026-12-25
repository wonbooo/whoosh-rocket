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
import { NavigationGuard } from '@/components/shared/NavigationGuard';
import { registerPendingWork, usePendingWork } from '@/lib/usePendingWork';

const hooks = vi.hoisted(() => ({ listen: vi.fn(), stop: vi.fn() }));
vi.mock('@/apis/kingdee/transport', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: hooks.listen }),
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
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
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

it('原生关闭时拦截重复事件，取消保留草稿，确认才退出并释放监听', async () => {
  const { unmount } = guard();
  await waitFor(() => expect(hooks.listen).toHaveBeenCalledOnce());
  const close = hooks.listen.mock.calls[0][0] as (event: {
    preventDefault: () => void;
  }) => Promise<void>;
  const first = { preventDefault: vi.fn() };
  const second = { preventDefault: vi.fn() };
  let attempt!: Promise<void>;
  act(() => {
    attempt = close(first);
  });
  await close(second);
  expect(second.preventDefault).toHaveBeenCalledOnce();
  expect(await screen.findByRole('dialog')).toHaveTextContent('下单草稿');
  fireEvent.click(screen.getByText('取消'));
  await attempt;
  expect(first.preventDefault).toHaveBeenCalledOnce();

  const accepted = { preventDefault: vi.fn() };
  act(() => {
    attempt = close(accepted);
  });
  fireEvent.click(await screen.findByText('仍然退出'));
  await attempt;
  expect(accepted.preventDefault).not.toHaveBeenCalled();
  unmount();
  await waitFor(() => expect(hooks.stop).toHaveBeenCalledOnce());
});
