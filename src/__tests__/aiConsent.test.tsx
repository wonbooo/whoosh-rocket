import { invoke } from '@tauri-apps/api/core';
import {
  render,
  renderHook,
  screen,
  waitFor,
  fireEvent,
  act,
  cleanup,
} from '@testing-library/react';
import { vi } from 'vitest';
import { RiskPanel } from '@/features/supplier/RiskPanel';
import { useAiConsent } from '@/features/supplier/useAiConsent';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { buildPortraits } from '@/features/supplier/portrait';

const destination = 'https://service.example · 模型 test';
const enabled = vi.fn();
const answer = vi.fn();
function panel() {
  return (
    <RiskPanel
      loading={false}
      ready
      portraits={buildPortraits({
        inspect: [
          {
            supplier: '匿名样本',
            materialName: '纸箱',
            materialNumber: 'M',
            month: '2026-09',
            arrivalQty: 100,
            qualifiedQty: 65,
            remark: '不发送',
          },
        ],
        lines: [],
        receipts: [],
        instock: [],
        today: '2026-09-25',
        graceDays: 0,
        months: ['2026-09'],
      })}
    />
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  useKingdeeStore.setState({
    acctName: crypto.randomUUID(),
    username: 'demo',
    serverUrl: 'https://erp.example/',
  });
  useKingdeeStore.getState().setSession('S', '测试', 1);
  enabled.mockReturnValue(destination);
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case 'db_list':
        return [['enabled', enabled()]];
      case 'db_put':
      case 'freelm_cancel':
        return;
      case 'freelm_destination':
        return destination;
      case 'freelm_complete':
        return answer(args);
      default:
        throw Error(cmd);
    }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('需重新同意变化的模型服务，重开与切换账号不共享授权', async () => {
  enabled.mockReturnValue('https://other.example · 模型 A');
  const hook = renderHook(useAiConsent);
  await waitFor(() => expect(hook.result.current.error).toContain('重新确认'));
  expect(hook.result.current.active).toBe(false);
  await act(() => hook.result.current.set(true));
  expect(invoke).toHaveBeenCalledWith(
    'db_put',
    expect.objectContaining({ key: 'enabled', value: destination }),
  );
  expect(hook.result.current.active).toBe(true);
  hook.unmount();
  const next = renderHook(useAiConsent);
  await waitFor(() => expect(next.result.current.active).toBe(true));
  act(() => {
    useKingdeeStore.setState({ acctName: 'B' });
  });
  await waitFor(() => expect(next.result.current.error).toContain('重新确认'));
  expect(next.result.current.active).toBe(false);
  expect(answer).not.toHaveBeenCalled();
});
it('只按点击选择标题，无效回答可重试，重新渲染和服务停用不会再次发送', async () => {
  answer.mockResolvedValueOnce('invalid').mockResolvedValueOnce(
    JSON.stringify({
      items: [
        {
          id: 'quality',
          title: '核实来料质量',
          detail: '{{facts}}',
          action: '',
        },
      ],
    }),
  );
  const view = render(panel());
  const permission = renderHook(useAiConsent);
  const open = await screen.findByText(/查看将发送/);
  fireEvent.click(open);
  expect(answer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('让 AI 选择标题'));
  fireEvent.click(await screen.findByText('重试选择标题'));
  await screen.findByText('AI 选题');
  expect(answer.mock.calls[0][0].user).not.toMatch(/匿名样本|65|不发送/);
  view.rerender(panel());
  expect(screen.getByText('AI 选题')).toBeVisible();
  await act(() => permission.result.current.set(false));
  expect(screen.queryByText('AI 选题')).toBeNull();
  await act(() => permission.result.current.set(true));
  expect(answer).toHaveBeenCalledTimes(2);
});
it('取消请求会通知对应的桌面操作，迟到标题不生效', async () => {
  let finish!: (text: string) => void;
  answer.mockImplementationOnce(
    () =>
      new Promise<string>((done) => {
        finish = done;
      }),
  );
  render(panel());
  fireEvent.click(await screen.findByText(/查看将发送/));
  fireEvent.click(screen.getByText('让 AI 选择标题'));
  fireEvent.click(await screen.findByText('取消请求'));
  expect(invoke).toHaveBeenCalledWith('freelm_cancel', {
    rid: answer.mock.calls[0][0].rid,
  });
  await act(async () =>
    finish(
      JSON.stringify({
        items: [
          {
            id: 'quality',
            title: '核实来料质量',
            detail: '{{facts}}',
            action: '',
          },
        ],
      }),
    ),
  );
  expect(screen.queryByText('AI 选题')).toBeNull();
});
