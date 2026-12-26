import { Blob as NativeBlob } from 'node:buffer';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/toaster';
import { IssueLicenseDialog } from '@/features/license/IssueLicenseDialog';
import { downloadOrderTemplate } from '@/features/orders/templates';
import { saveFile } from '@/lib/saveFile';

const { invoke, desktop } = vi.hoisted(() => ({
  invoke: vi.fn(),
  desktop: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@/apis/kingdee/transport', () => ({ isTauriRuntime: desktop }));
vi.mock('@/features/license/api', () => ({
  issueLicense: async () => 'test-license-only',
}));

describe('保存提示', () => {
  beforeEach(() => {
    invoke.mockReset();
    desktop.mockReturnValue(true);
    vi.stubGlobal('Blob', NativeBlob);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(['aftersale', 'subcontract', 'packaging'] as const)(
    '桌面模板 %s 等待原生写入，显示用户改过的路径',
    async (kind) => {
      render(<Toaster />);
      invoke.mockResolvedValue('D:/files/改名.xlsx');
      await act(async () => {
        expect(await downloadOrderTemplate(kind)).toBe(true);
      });
      expect(invoke).toHaveBeenCalledWith(
        'save_export',
        expect.any(Uint8Array),
      );
      expect(screen.getByText('文件已保存')).toBeInTheDocument();
      expect(screen.getByText('D:/files/改名.xlsx')).toBeInTheDocument();
    },
  );

  it('取消、失败、切换账套都不会显示保存成功', async () => {
    render(<Toaster />);
    invoke.mockResolvedValueOnce(null).mockRejectedValueOnce('文件被占用');
    await act(async () => {
      expect(await saveFile('a.lic', new Blob(['1']))).toBe(false);
    });
    expect(screen.getByText('已取消保存')).toBeInTheDocument();
    await act(async () => {
      expect(await saveFile('a.lic', new Blob(['1']))).toBe(false);
    });
    expect(screen.getByText('文件被占用')).toBeInTheDocument();
    await act(async () => {
      await saveFile('a.lic', new Blob(['1']), () => {
        throw Error('已断开连接');
      });
    });
    expect(screen.getByText('已断开连接')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('文件已保存')).toBeNull();
  });

  it('在授权弹窗中另存为时禁用重复点击，成功后显示文件名', async () => {
    const user = userEvent.setup();
    let done!: (path: string) => void;
    invoke.mockReturnValue(
      new Promise<string>((resolve) => {
        done = resolve;
      }),
    );
    render(
      <>
        <IssueLicenseDialog open onOpenChange={() => {}} />
        <Toaster />
      </>,
    );
    await user.type(screen.getByLabelText('签发口令'), 'example');
    await user.type(screen.getByLabelText('对方机器码'), 'DEMO');
    await user.click(screen.getByRole('button', { name: '生成' }));
    await user.click(
      await screen.findByRole('button', { name: '另存为 .lic' }),
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: '正在保存…' })).toBeDisabled();
    await act(async () => {
      done('/demo/whoosh.lic');
    });
    expect(screen.getByText('/demo/whoosh.lic')).toBeVisible();
    expect(screen.getByRole('button', { name: '另存为 .lic' })).toBeEnabled();
  });

  it('浏览器仅提示已发起，下载后释放临时地址', async () => {
    desktop.mockReturnValue(false);
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:demo';
        static revokeObjectURL = revoke;
      },
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    render(<Toaster />);
    vi.useFakeTimers();
    await act(async () => {
      await downloadOrderTemplate('packaging');
    });
    expect(click).toHaveBeenCalledOnce();
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.getByText('已发起下载')).toBeVisible();
    expect(
      screen.getByText(/模板.xlsx · 请在浏览器下载列表中查看/),
    ).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(31000);
    });
    expect(revoke).toHaveBeenCalledWith('blob:demo');
  });
});
