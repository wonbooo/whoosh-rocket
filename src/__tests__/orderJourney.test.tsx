import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from '@testing-library/react';
import * as XLSX from 'xlsx';
import { vi } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { kingdeeApi } from '@/apis/kingdee/api';
import { OrderWorkspace } from '@/features/orders/OrderWorkspace';
import { listBatches, writingOrders } from '@/features/orders/batches';
import type { OrderKind } from '@/features/orders/types';

vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: {
    saveBill: vi.fn(),
    viewBill: vi.fn(),
    submitBill: vi.fn(),
    workflowAudit: vi.fn(),
    pushBill: vi.fn(),
    queryBill: vi.fn(async () => ({
      truncated: false,
      rows: ['S', 'W', 'M1', 'M2'].map((k) => [k, 'C', 'A']),
    })),
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function file(kind: OrderKind, material: string, delayed?: Promise<void>) {
  const rows =
    kind === 'packaging'
      ? [
          ['基础信息', '', '', '明细信息'],
          [
            '供应商',
            '采购员',
            '货主',
            '物料编码',
            '收货仓库',
            '申请数量',
            '货主',
            '预计入库时间',
          ],
          ['S', 'P', 'H', material, 'W', 11, 'H', '2027-01-20'],
        ]
      : kind === 'subcontract'
        ? [
            [
              '物料名称',
              '物料编码',
              '数量',
              '计划完工时间',
              '供应商',
              '采购员',
              '仓库',
            ],
            ['样例', material, 11, '2027-01-20', 'S', 'P', 'W'],
          ]
        : [
            [
              '物料编码',
              '申请数量',
              '到货日期',
              '建议供应商',
              '采购员',
              '仓库',
            ],
            [material, 11, '2027-01-20', 'S', 'P', 'W'],
          ];
  if (material === 'errors') {
    rows.splice(1);
    for (let i = 0; i < 101; i++)
      rows.push(['M' + i, 0, '2027-01-20', 'S', 'P', 'W']);
  }
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(
    material === 'bad' ? [['错误模板']] : rows,
  );
  XLSX.utils.book_append_sheet(workbook, sheet, '申请单');
  const bytes = XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
  }) as ArrayBuffer;
  const result = new File([bytes], material + '.xlsx');
  Object.defineProperty(result, 'arrayBuffer', {
    value: async () => {
      await delayed;
      return bytes;
    },
  });
  return result;
}

const success = {
  IsSuccess: true,
  SuccessEntitys: [{ Number: 'K001', Id: 21 }],
};
const saved = { Result: { ResponseStatus: success } };
const view = (status: string) => ({
  Result: {
    ResponseStatus: { IsSuccess: true },
    Result: { Id: 21, BillNo: 'K001', DocumentStatus: status },
  },
});
const find = (text: string) => screen.findByText(text, {}, { timeout: 5000 });
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const upload = (file: File) =>
  fireEvent.change(screen.getByLabelText('上传 Excel 文件'), {
    target: { files: [file] },
  });
async function verify(kind: OrderKind) {
  upload(file(kind, 'M1'));
  await find('M1');
  fireEvent.click(screen.getByLabelText('全选所有明细'));
  click('核验金蝶资料');
  await screen.findByText(/金蝶基础资料已核验 3 项/);
  expect(screen.getByRole('button', { name: /创建 1 张/ })).toBeEnabled();
}
async function send() {
  click(/创建 1 张/);
  click('确认创建');
  await waitFor(() => expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1));
}
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useKingdeeStore.setState({
    acctName: 'A',
    username: 'buyer',
    serverUrl: 'https://example.invalid/',
  });
  useKingdeeStore.getState().setSession('S1', '采购员甲', 1);
  vi.mocked(kingdeeApi.saveBill).mockResolvedValue(saved);
  vi.mocked(kingdeeApi.submitBill).mockResolvedValue(saved);
  vi.mocked(kingdeeApi.viewBill).mockResolvedValue(view('A'));
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(writingOrders()).toBe(false));
  vi.restoreAllMocks();
});

describe.each<OrderKind>(['packaging', 'aftersale', 'subcontract'])(
  '%s 导入到回单',
  (kind) => {
    it('U1 换表立即冻结，失败只能显式恢复且重选、重验', async () => {
      render(<OrderWorkspace kind={kind} />);
      await verify(kind);
      const delay = deferred<void>();
      upload(file(kind, 'bad', delay.promise));
      expect(screen.queryByText('M1')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /创建/ }),
      ).not.toBeInTheDocument();
      await act(async () => delay.resolve());
      expect(await screen.findByRole('alert')).toHaveTextContent(/表头缺少/);
      expect(
        screen.queryByRole('button', { name: /创建/ }),
      ).not.toBeInTheDocument();
      click('恢复草稿 M1.xlsx');
      expect(screen.getByLabelText('全选所有明细')).not.toBeChecked();
      expect(screen.getByRole('button', { name: /创建 0 张/ })).toBeDisabled();
      expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
    });
    it('U2 慢文件最后返回也不能取代新文件', async () => {
      render(<OrderWorkspace kind={kind} />);
      const delay = deferred<void>();
      upload(file(kind, 'M1', delay.promise));
      upload(file(kind, 'M2'));
      await find('M2');
      await act(async () => delay.resolve());
      expect(screen.getByText('M2')).toBeVisible();
      expect(screen.queryByText('M1')).not.toBeInTheDocument();
    });
    it('U3 写单中途离开再进入下单页，回单只进入原批次', async () => {
      const delay = deferred<typeof saved>();
      vi.mocked(kingdeeApi.saveBill).mockReturnValueOnce(delay.promise);
      const first = render(<OrderWorkspace kind={kind} />);
      await verify(kind);
      await send();
      expect(listBatches()[0].items[0].status).toBe('sending');
      first.unmount();
      render(<OrderWorkspace kind={kind} />);
      upload(file(kind, 'M2'));
      await find('M2');
      await act(async () => delay.resolve(saved));
      await waitFor(() =>
        expect(listBatches()[0].items[0].verified).toBe(true),
      );
      expect(listBatches()[0].items[0].bills[0].billNo).toBe('K001');
      expect(screen.queryByText('K001')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: '提交' }),
      ).not.toBeInTheDocument();
      expect(screen.getByText('M2')).toBeVisible();
    });
    it('U4 原单核准后才能提交，已提交禁止再提交，仅委外显示下推', async () => {
      render(<OrderWorkspace kind={kind} />);
      await verify(kind);
      await send();
      const checkbox = await screen.findByLabelText('选择单据 K001');
      await waitFor(() => expect(checkbox).toBeEnabled());
      fireEvent.click(checkbox);
      expect(screen.getByRole('button', { name: '审核' })).toBeDisabled();
      if (kind === 'subcontract')
        expect(screen.getByRole('button', { name: '下推' })).toBeDisabled();
      else expect(screen.queryByRole('button', { name: '下推' })).toBeNull();
      vi.mocked(kingdeeApi.viewBill)
        .mockResolvedValueOnce(view('A'))
        .mockResolvedValueOnce(view('B'));
      click('提交');
      click('确认');
      await find('已提交');
      await waitFor(() => expect(checkbox).toBeEnabled());
      fireEvent.click(checkbox);
      expect(screen.getByRole('button', { name: '提交' })).toBeDisabled();
      expect(screen.getByRole('button', { name: '审核' })).toBeEnabled();
      expect(kingdeeApi.submitBill).toHaveBeenCalledTimes(1);
      expect(kingdeeApi.workflowAudit).not.toHaveBeenCalled();
    });
  },
);

it('only transfers an offline file into the first login, with no selection, and clears it on account change', async () => {
  useKingdeeStore.getState().clearSession();
  render(<OrderWorkspace kind="packaging" />);
  upload(file('packaging', 'M1'));
  await find('M1');
  fireEvent.click(screen.getByLabelText('全选所有明细'));
  expect(screen.getByRole('button', { name: '核验金蝶资料' })).toBeDisabled();
  await act(async () =>
    useKingdeeStore.getState().setSession('S1', '采购员甲', 1),
  );
  click('恢复草稿 M1.xlsx');
  expect(screen.getByLabelText('全选所有明细')).not.toBeChecked();
  await act(async () => {
    useKingdeeStore.setState({ acctName: 'B' });
    useKingdeeStore.getState().setSession('S2', '采购员乙', 2);
  });
  expect(screen.queryByText('M1')).toBeNull();
  expect(screen.queryByRole('button', { name: /恢复草稿/ })).toBeNull();
  expect(kingdeeApi.queryBill).not.toHaveBeenCalled();
});
it('does not send or discard the preview if durable registration fails', async () => {
  render(<OrderWorkspace kind="aftersale" />);
  await verify('aftersale');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('空间不足');
  });
  click(/创建 1 张/);
  click('确认创建');
  expect(await screen.findByRole('alert')).toHaveTextContent('空间不足');
  expect(screen.getByText('M1')).toBeInTheDocument();
  expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
});

it('makes every error accessible past the first hundred source rows', async () => {
  render(<OrderWorkspace kind="aftersale" />);
  upload(file('aftersale', 'errors'));
  await find('异常 101 行');
  click('下一页异常');
  click('下一页异常');
  expect(screen.getByText(/第 102 行/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '下一页异常' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '核验金蝶资料' })).toBeDisabled();
});
