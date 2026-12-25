import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as XLSX from 'xlsx';
import { vi } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';

vi.mock('@/features/orders/masterData', () => ({
  checkMasters: async () => ({ issues: [], unverified: [], checked: 3 }),
}));
vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: {
    viewBill: async () => ({
      Result: {
        ResponseStatus: { IsSuccess: true },
        Result: { BillNo: 'REQ001', Id: '11', DocumentStatus: 'A' },
      },
    }),
  },
}));
beforeEach(() => {
  localStorage.clear();
  useKingdeeStore.getState().setSession('session', 'tester', 100201);
});

import { OrderWorkspace } from '@/features/orders/OrderWorkspace';
import { placeAftersaleOrders } from '@/features/aftersale/requisition';

vi.mock('@/features/aftersale/requisition', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/aftersale/requisition')>();
  return {
    ...actual,
    placeAftersaleOrders: vi.fn(),
  };
});

function workbookFile(rows: unknown[][]): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
  const buffer = XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
  }) as Uint8Array;
  const bytes = new Uint8Array(buffer);
  const file = new File([bytes], 'aftersale.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  Object.defineProperty(file, 'arrayBuffer', {
    value: () =>
      Promise.resolve(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
      ),
  });
  return file;
}

describe('OrderWorkspace · 售后包材下单', () => {
  it('keeps submit and audit after ordering, without a push button', async () => {
    const user = userEvent.setup();
    vi.mocked(placeAftersaleOrders).mockResolvedValue({
      succeeded: [
        { supplier: 'CP00220', billNos: ['REQ001'], billIds: ['11'] },
      ],
      failed: [],
    });
    render(<OrderWorkspace kind="aftersale" />);

    const file = workbookFile([
      ['物料编码', '申请数量', '到货日期', '建议供应商', '采购员', '仓库'],
      ['BCDJS10063', 1000, '2026/08/26', 'CP00220', '23050514', 'CK338'],
    ]);
    fireEvent.change(screen.getByLabelText('上传 Excel 文件'), {
      target: { files: [file] },
    });
    const selectAll = await screen.findByRole('checkbox', {
      name: '全选所有明细',
    });
    await user.click(selectAll);
    expect(
      screen.getByRole('checkbox', { name: '选择 BCDJS10063' }),
    ).toBeChecked();
    await user.click(selectAll);
    expect(
      screen.getByRole('checkbox', { name: '选择 BCDJS10063' }),
    ).not.toBeChecked();
    await user.click(
      await screen.findByRole('checkbox', { name: '选择供应商 CP00220' }),
    );
    await user.click(screen.getByRole('button', { name: '核验金蝶资料' }));
    await screen.findByText(/金蝶基础资料已核验/);
    await user.click(screen.getByRole('button', { name: /创建 1 张/ }));
    await user.click(await screen.findByRole('button', { name: '确认创建' }));

    expect(await screen.findByText('REQ001')).toBeInTheDocument();
    const billScroller = screen.getByText('REQ001').closest('div');
    expect(billScroller?.className).toContain('min-h-[180px]');
    expect(billScroller?.className).toContain('overflow-y-auto');
    expect(screen.getByRole('button', { name: '提交' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '审核' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '下推' }),
    ).not.toBeInTheDocument();
  });
});
