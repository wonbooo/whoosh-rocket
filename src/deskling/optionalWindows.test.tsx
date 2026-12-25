import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryApp } from './history/HistoryApp';
import { ModelOptions } from './settings/ModelOptions';
import { rebaseDraft } from './settings/rebase';
import { DEFAULT_SETTINGS } from './settings/types';
import { SetupApp } from './setup/SetupApp';

const { invoke, handlers, open } = vi.hoisted(() => ({
  invoke:
    vi.fn<
      (command: string, args?: Record<string, unknown>) => Promise<unknown>
    >(),
  handlers: new Map<string, (e: { payload: unknown }) => void>(),
  open: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ hide: vi.fn() }),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handle: (e: { payload: unknown }) => void) => {
    handlers.set(name, handle);
    return () => handlers.delete(name);
  },
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open }));
vi.mock('./ui/chat/memes', () => ({
  loadMemes: async () => [],
  parseMeme: (text: string) => ({ text }),
}));

const bootstrap = {
  running: false,
  ready: false,
  petReady: false,
  items: [{ id: 'pets', label: '宠物图像', ready: false, required: false }],
};
const setup = async (command: string) => {
  if (command === 'pet_mode') return { pets: true };
  if (command === 'bootstrap_status' || command === 'bootstrap_import')
    return bootstrap;
  if (command === 'bootstrap_preview')
    return { digest: '0123456789', matched: false, size: 1048576 };
  throw new Error(command);
};
beforeEach(() => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  invoke.mockReset();
  open.mockResolvedValue('local.zip');
});
afterEach(() => {
  cleanup();
  handlers.clear();
  vi.unstubAllGlobals();
});

describe('按需加载的桌面窗口', () => {
  it('旧离线包展示校验值，取消时不导入，再次确认后仅导入所选组件', async () => {
    invoke.mockImplementation(setup);
    render(<SetupApp />);
    await screen.findByRole('button', { name: '下载' });
    const choose = () =>
      fireEvent.click(screen.getByRole('button', { name: '导入资源包' }));
    choose();
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/未找到同名/)).toHaveTextContent('0123456789');
    fireEvent.click(dialog.getByRole('button', { name: '取消' }));
    await screen.findByRole('button', { name: '导入资源包' });
    expect(invoke).not.toHaveBeenCalledWith(
      'bootstrap_import',
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: '视频导入工具' }));
    choose();
    fireEvent.click(
      await screen.findByRole('button', { name: '信任来源并导入' }),
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('bootstrap_import', {
        path: 'local.zip',
        digest: '0123456789',
        selection: { pets: true, ai: false, video: true },
      }),
    );
    await screen.findByRole('button', { name: '导入资源包' });
  });
  it('预览未完成时取消，后到结果不会再弹确认框', async () => {
    let done!: (value: unknown) => void;
    const result = new Promise((resolve) => {
      done = resolve;
    });
    invoke.mockImplementation(async (command) =>
      command === 'bootstrap_preview'
        ? result
        : command === 'bootstrap_cancel'
          ? undefined
          : setup(command),
    );
    render(<SetupApp />);
    await screen.findByRole('button', { name: '下载' });
    fireEvent.click(screen.getByRole('button', { name: '导入资源包' }));
    fireEvent.click(await screen.findByRole('button', { name: '取消' }));
    await act(async () => done(await setup('bootstrap_preview')));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith(
      'bootstrap_import',
      expect.anything(),
    );
    expect(screen.getByRole('button', { name: '导入资源包' })).toBeEnabled();
  });
  it('新聊天对象先到，旧窗口初始化返回不会显示其他对象记录', async () => {
    let finish!: (value: unknown) => void;
    const late = new Promise((resolve) => {
      finish = resolve;
    });
    invoke.mockImplementation(async (command, args) => {
      if (command === 'history_selection') return late;
      if (command === 'ai_history')
        return [{ role: 'user', content: String(args?.pack) + ' 记录', ts: 1 }];
      throw new Error(command);
    });
    render(<HistoryApp />);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('history_selection'),
    );
    act(() =>
      handlers.get('history-pack')?.({
        payload: { revision: 2, pack: 'two', name: '第二只' },
      }),
    );
    await screen.findByText('two 记录');
    await act(async () => finish({ revision: 1, pack: 'one' }));
    expect(invoke).not.toHaveBeenCalledWith('ai_history', { pack: 'one' });
    fireEvent.click(screen.getByRole('button', { name: '清空该宠物' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/第二只/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: '取消' }));
    expect(invoke).not.toHaveBeenCalledWith(
      'ai_clear_history',
      expect.anything(),
    );
  });
  it('更改地址会清空旧 Key，保存失败不会向未保存的地址执行测试', async () => {
    invoke.mockImplementation(async (command) => {
      if (command === 'ai_get_settings')
        return {
          model: 'a',
          base_url: 'https://one.example/v1',
          temperature: 0.7,
        };
      if (command === 'ai_has_key') return false;
      if (command === 'ai_set_settings') throw new Error('磁盘只读');
      throw new Error(command);
    });
    render(<ModelOptions />);
    await screen.findByText(/旧版未绑定/);
    const key = screen.getByLabelText('API Key');
    fireEvent.change(key, { target: { value: 'temp' } });
    fireEvent.change(screen.getByLabelText('Base URL'), {
      target: { value: 'https://two.example/v1' },
    });
    expect(key).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: '保存并测试连接' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/two.example/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: '保存地址' }));
    await screen.findByText(/磁盘只读/);
    expect(invoke.mock.calls.map(([cmd]) => cmd)).toEqual([
      'ai_get_settings',
      'ai_has_key',
      'ai_set_settings',
    ]);
  });
  it('两个窗口修改不同字段时合并，修改同一字段时保留草稿并提示冲突', () => {
    const original = DEFAULT_SETTINGS;
    const draft = { ...original, voice: { ...original.voice, volume: 0.3 } };
    const incoming = {
      ...original,
      voice: { ...original.voice, rate: 10 },
      updatedAt: 19,
    };
    const next = rebaseDraft(original, draft, incoming);
    expect(next.conflict).toBe(false);
    expect(next.merged.voice).toMatchObject({ rate: 10, volume: 0.3 });
    expect(next.merged.updatedAt).toBe(19);
    const collision = rebaseDraft(original, draft, {
      ...incoming,
      voice: { ...incoming.voice, volume: 0.4 },
    });
    expect(collision.conflict).toBe(true);
    expect(collision.merged.voice).toMatchObject({ rate: 10, volume: 0.3 });
  });
});
