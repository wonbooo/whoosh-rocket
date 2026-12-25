import {
  act,
  renderHook,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { vi } from 'vitest';
import { BatchDetails } from '@/features/orders/BatchDetails';
import { MemoryRouter } from 'react-router-dom';
import { BatchList } from '@/features/orders/BatchList';
import { PreviewTable } from '@/features/orders/PreviewTable';
import type { BatchItem, OrderBatch } from '@/features/orders/batches';
import { executeBatch } from '@/features/orders/operations';
import { useBusinessDay } from '@/lib/useBusinessDay';

vi.mock('@/features/orders/operations', () => ({
  executeBatch: vi.fn(async () => {}),
}));
vi.mock('@/features/orders/masterData', () => ({
  checkMasters: vi.fn(async () => ({ issues: [], unverified: [] })),
}));
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
function fixture(): OrderBatch {
  const items = Array.from({ length: 51 }, (_, i): BatchItem => {
    const supplier = 'S' + i;
    const pending = i === 2 || i === 4 || i === 5;
    return {
      id: 'group' + i,
      lines: [
        {
          id: 'line' + i,
          supplier,
          sourceRow: i + 2,
          qty: i + 1,
          unit: '件',
          purchaser: 'P',
          materialNumber: 'M' + i,
          warehouse: 'A',
          arrivalDate: '2027/01/01',
        },
      ],
      stage: pending ? 'new' : i === 1 || i === 50 ? 'created' : 'submitted',
      status: i === 2 ? 'unknown' : pending ? 'ready' : 'done',
      action: 'create',
      bills: pending
        ? []
        : [
            {
              key: 'k' + i,
              billNo: 'B' + i,
              billId: String(100 + i),
              supplier,
            },
          ],
      verified: !pending && i !== 3,
      message: '',
      attempts: [],
    };
  });
  return {
    id: 'A',
    scope: 'user',
    operator: '甲',
    kind: 'aftersale',
    createdAt: new Date().toISOString(),
    documentDate: '2026-01-01',
    filename: '导入.xlsx',
    sheet: '采购',
    sourceRows: 51,
    digest: '',
    excluded: [],
    corrections: [],
    items,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
});

it('only selects eligible receipts across pages, and cancel never submits', async () => {
  const batch = fixture();
  render(<BatchDetails batch={batch} />);
  click('选中全部可提交的 2 张');
  expect(screen.getByLabelText('选择单据 B1')).toBeChecked();
  expect(screen.getByLabelText('选择单据 B3')).toBeDisabled();
  expect(screen.getByRole('button', { name: '审核' })).toBeDisabled();
  click('下一页分组');
  expect(screen.getByLabelText('选择单据 B50')).toBeChecked();
  click('提交');
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/B1 ·/)).toHaveTextContent('B50 ·');
  fireEvent.click(dialog.getByRole('button', { name: '取消' }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: '选中全部可提交的 2 张' }),
    ).toBeEnabled(),
  );
  expect(executeBatch).not.toHaveBeenCalled();
  click('选中全部可提交的 2 张');
  click('提交');
  fireEvent.click(await screen.findByRole('button', { name: '确认' }));
  await waitFor(() =>
    expect(executeBatch).toHaveBeenCalledWith(batch, 'submit', [
      'group1',
      'group50',
    ]),
  );
});
it('continuing never replays an unknown or successfully created group', async () => {
  const batch = fixture();
  render(<BatchDetails batch={batch} />);
  click('继续创建未发送的 2 组');
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/仅创建选定的/)).toHaveTextContent('11件');
  fireEvent.click(dialog.getByRole('button', { name: '确认' }));
  await waitFor(() =>
    expect(executeBatch).toHaveBeenCalledWith(batch, 'create', [
      'group4',
      'group5',
    ]),
  );
});
it('a single business day timer updates all widgets on focus and stops after the last widget closes', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-31T15:59:59.000Z'));
    const count = vi.getTimerCount();
    const first = renderHook(useBusinessDay);
    const second = renderHook(useBusinessDay);
    expect(vi.getTimerCount()).toBe(count + 1);
    expect(first.result.current).toBe('2026-12-31');
    vi.setSystemTime(new Date('2026-12-31T16:00:01.000Z'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(first.result.current).toBe('2027-01-01');
    expect(second.result.current).toBe('2027-01-01');
    first.unmount();
    expect(vi.getTimerCount()).toBe(count + 1);
    second.unmount();
    expect(vi.getTimerCount()).toBe(count);
  } finally {
    vi.useRealTimers();
  }
});

it('搜索定位到第二页的原单，下一处待处理回到首个异常，不改变勾选', () => {
  const batch = fixture();
  const { unmount } = render(
    <MemoryRouter>
      <BatchList batches={[batch]} needle="b50" />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link')).toHaveAttribute(
    'href',
    '/batches/A?group=51',
  );
  unmount();
  render(<BatchDetails batch={batch} focusGroup={50} />);
  const checkbox = screen.getByLabelText('选择单据 B50');
  expect(checkbox.closest('tr')).toHaveFocus();
  fireEvent.click(checkbox);
  click('下一处待处理');
  expect(screen.getByLabelText('选择单据 group2').closest('tr')).toHaveFocus();
  click('下一页分组');
  expect(screen.getByLabelText('选择单据 B50')).toBeChecked();
  expect(executeBatch).not.toHaveBeenCalled();
});

it('同货主同料的分组和明细提供不同的键盘操作名称', () => {
  const rows = fixture()
    .items.slice(0, 2)
    .map((item) => ({
      ...item.lines[0],
      owner: 'H',
      keeper: '',
      expectInDate: '2027/01/10',
      materialNumber: 'M',
    }));
  const change = vi.fn();
  render(<PreviewTable lines={rows} selected={new Set()} onChange={change} />);
  fireEvent.click(
    screen.getByLabelText(/选择货主 H · 供应商 S1 · 采购员 P 的全部明细/),
  );
  expect(change).toHaveBeenCalledWith(new Set(['line1']));
  fireEvent.click(screen.getByLabelText('选择 M · 第 2 行'));
  expect(change).toHaveBeenLastCalledWith(new Set(['line0']));
});
