import { ScorecardPanel } from '@/features/supplier/ScorecardPanel';
import {
  cleanup,
  render,
  screen,
  within,
  fireEvent,
} from '@testing-library/react';

import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { loadInspectLines } from '@/features/supplier/load';
import { loadArrivalSources } from '@/features/supplier/loadTimeliness';
import { SupplierEvaluationPage } from '@/features/supplier/SupplierEvaluationPage';
import type { PurchaseLine } from '@/features/supplier/timeliness';
import { useKingdeeStore } from '@/store/useKingdeeStore';

vi.mock('@antv/g2', () => ({
  Chart: class {
    options() {}
    render() {
      return Promise.resolve();
    }
    destroy() {}
  },
}));

vi.mock('@/features/supplier/load', () => ({
  loadInspectLines: vi.fn(),
}));

vi.mock('@/features/supplier/loadTimeliness', () => ({
  loadArrivalSources: vi.fn(),
}));

function line(overrides: Partial<PurchaseLine> = {}): PurchaseLine {
  return {
    supplier: '甲供',
    billNo: 'PO-1',
    entryId: 'E1',
    materialNumber: 'M-1',
    materialName: '螺丝',
    orderQty: 10,
    deliveryDate: '2026-10-01',
    excluded: false,
    closed: false,
    amount: 200_000,
    orderDate: '2026-09-28',
    receivedQty: 10,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T04:00:00Z'));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.mocked(loadInspectLines).mockResolvedValue([
    {
      supplier: '甲供',
      materialNumber: 'M-1',
      materialName: '螺丝',
      month: '2026-10',
      qualifiedQty: 8,
      arrivalQty: 10,
      remark: '',
    },
    {
      supplier: '乙供',
      materialNumber: 'M-2',
      materialName: '垫片',
      month: '2026-10',
      qualifiedQty: 10,
      arrivalQty: 10,
      remark: '',
    },
  ]);
  vi.mocked(loadArrivalSources).mockResolvedValue({
    lines: [
      line(),
      line({
        supplier: '乙供',
        billNo: 'PO-2',
        entryId: 'E2',
        materialNumber: 'M-2',
        materialName: '垫片',
        amount: 50_000,
        orderDate: '2026-09-20',
      }),
    ],
    receive: [
      {
        entryId: 'E1',
        billNo: 'PO-1',
        materialNumber: 'M-1',
        date: '2026-10-01',
        qty: 10,
      },
      {
        entryId: 'E2',
        billNo: 'PO-2',
        materialNumber: 'M-2',
        date: '2026-10-08',
        qty: 10,
      },
    ],
    instock: [
      {
        entryId: 'E1',
        billNo: 'PO-1',
        materialNumber: 'M-1',
        date: '2026-10-01',
        qty: 10,
      },
      {
        entryId: 'E2',
        billNo: 'PO-2',
        materialNumber: 'M-2',
        date: '2026-10-08',
        qty: 10,
      },
    ],
  });
  useKingdeeStore.setState({
    serverUrl: '',
    acctName: '',
    username: '',
    password: '',
    sessionId: 'session-1',
    userName: '测试',
    orgId: null,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  useKingdeeStore.setState({
    serverUrl: '',
    acctName: '',
    username: '',
    password: '',
    sessionId: null,
    userName: null,
    orgId: null,
  });
  localStorage.removeItem('supplier-quadrant-layout');
  vi.unstubAllGlobals();
});

describe('supplier insight modules', () => {
  it('switches the quadrant axis, edits score weights, and opens the excel library', async () => {
    const user = userEvent.setup();
    const click = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<SupplierEvaluationPage />);
    const inspect = screen
      .getByRole('heading', { name: '到货检验分析' })
      .closest('section') as HTMLElement;
    await user.click(within(inspect).getByRole('button', { name: '过滤条件' }));
    expect(screen.getByPlaceholderText('搜索供应商')).toHaveValue('');
    expect(screen.getByLabelText('宽限天数')).toHaveValue(2);
    await user.keyboard('{Escape}');

    expect(
      await screen.findByRole('heading', { name: '供应商四象限矩阵' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/右上（规模大且及时）有甲供/),
    ).toBeInTheDocument();
    const matrix = screen
      .getByRole('heading', { name: '四象限矩阵' })
      .closest('section') as HTMLElement;
    expect(matrix.querySelector('.widget-drag')).not.toBeNull();
    expect(
      matrix.parentElement?.querySelector('.react-resizable-handle'),
    ).not.toBeNull();
    const chart = within(matrix).getByRole('img', { name: /及时率/ });
    expect(chart.className).toContain('flex-1');
    await user.click(within(matrix).getByRole('button', { name: '放大' }));
    expect(screen.getByRole('button', { name: '缩小' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '缩小' }));

    await user.click(screen.getByRole('button', { name: '合格率' }));
    expect(await screen.findByText(/规模大且合格/)).toBeInTheDocument();

    const scorecard = screen
      .getByRole('heading', { name: '供应商综合评分卡' })
      .closest('section') as HTMLElement;
    expect(within(scorecard).getByText('甲供')).toBeInTheDocument();
    expect(within(scorecard).getByText('试算 94.0')).toBeInTheDocument();
    expect(within(scorecard).getAllByText('—').length).toBeGreaterThan(0);
    const timelinessWeight = within(scorecard).getByRole('spinbutton', {
      name: '及时率权重',
    });
    await user.clear(timelinessWeight);
    await user.type(timelinessWeight, '100');
    for (const label of ['合格率权重', '规模权重', '敏捷权重']) {
      const input = within(scorecard).getByRole('spinbutton', { name: label });
      await user.clear(input);
      await user.type(input, '0');
    }
    expect(within(scorecard).getByText(/合计 100%/)).toBeInTheDocument();

    const risk = screen
      .getByRole('heading', { name: '供应商风险预警' })
      .closest('section') as HTMLElement;
    expect(within(risk).getByText('规则计算')).toBeInTheDocument();
    expect(within(risk).getByText(/甲供已检数量合格率/)).toBeInTheDocument();
    expect(within(risk).getByText(/当前不是桌面端/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '上传 Excel' }));
    const dialog = screen.getByRole('dialog', { name: '已上传的售后 Excel' });
    expect(
      within(dialog).getByText('还没有上传过 Excel。'),
    ).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
    await user.click(
      within(dialog).getByRole('button', { name: '选择文件上传' }),
    );
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });
});

it('尚无到期订单仍可切换象限查看已检数量合格率', async () => {
  vi.mocked(loadArrivalSources).mockResolvedValueOnce({
    lines: [line({ deliveryDate: '2026-12-30', currency: 'CNY' })],
    receive: [],
    instock: [],
  });
  render(<SupplierEvaluationPage />);
  expect(
    await screen.findByText(/当前范围没有同时具备已到期及时率/),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '合格率' }));
  expect(
    await screen.findByRole('img', {
      name: /已检数量合格率、采购含税额（万 CNY）/,
    }),
  ).toBeInTheDocument();
});

it('评分追溯按分批数量复核已到期分母，同时展示本期进度', async () => {
  const a = line({ unit: 'BOX' });
  const b = line({
    unit: 'BOX',
    billNo: 'PO-3',
    entryId: 'E3',
    deliveryDate: '2026-12-30',
  });
  const receipt = {
    unit: 'BOX',
    billNo: 'PO-1',
    entryId: 'E1',
    materialNumber: 'M-1',
    date: '2026-10-01',
    qty: 8,
  };
  vi.mocked(loadArrivalSources).mockResolvedValueOnce({
    lines: [a, b],
    receive: [],
    instock: [receipt, { ...receipt, date: '2026-10-10', qty: 2 }],
  });
  render(<SupplierEvaluationPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: '追溯到货分录 甲供' }),
  );
  const trace = screen.getByRole('dialog', { name: '甲供 · 到货分录追溯' });
  expect(trace).toHaveTextContent('已到期履约率 80.00% · 准时 8 / 应交 10');
  expect(trace).toHaveTextContent(
    '本期准时进度 40.00% · 准时 8 / 应交 20 · 未到期承诺 10',
  );
  expect(within(trace).getAllByText('已到期')).toHaveLength(2);
  expect(within(trace).getByText('未到期')).toBeInTheDocument();
});
it('筛选不改变比较基准和其他来源，点击指标显示原单', async () => {
  render(<SupplierEvaluationPage />);
  const scorecard = within(
    screen
      .getByRole('heading', { name: '供应商综合评分卡' })
      .closest('section')!,
  );
  const before = (await scorecard.findByText('乙供')).closest(
    'tr',
  )!.textContent;
  const inspect = screen
    .getByRole('heading', { name: '到货检验分析' })
    .closest('section')!;
  fireEvent.click(within(inspect).getByRole('button', { name: '过滤条件' }));
  fireEvent.change(screen.getByPlaceholderText('搜索供应商'), {
    target: { value: '乙供' },
  });
  fireEvent.keyDown(screen.getByPlaceholderText('搜索供应商'), {
    key: 'Enter',
  });
  expect(scorecard.queryByText('甲供')).not.toBeInTheDocument();
  expect(scorecard.getByText('乙供').closest('tr')!.textContent).toBe(before);
  fireEvent.click(scorecard.getByRole('button', { name: '追溯到货分录 乙供' }));
  const dialog = screen.getByRole('dialog', { name: '乙供 · 到货分录追溯' });
  expect(dialog).toHaveTextContent('PO-2 / E2');
  expect(dialog).toHaveTextContent('分录内码');
});

it('评分卡标签和等比例试算一致，恢复默认才重新出等级', () => {
  render(
    <ScorecardPanel
      ready
      loading={false}
      portraits={[
        {
          supplier: '同权重',
          category: null,
          orderSamples: 3,
          inspectionSamples: 3,
          timeliness: 0.8,
          quality: 0.8,
          purchaseAmount: null,
          instockAmount: 500,
          previousInstockAmount: null,
          purchaseOrderCount: 1,
          instockOrderCount: 3,
          deliveryDays: 3,
          overdueLines: 0,
          overdueQty: 0,
          overdueAmount: null,
          monthTimeliness: [],
          priceChange: null,
        },
      ]}
    />,
  );
  expect(screen.getByText('A 优秀')).toBeInTheDocument();
  for (const [name, value] of [
    ['及时率权重', '60'],
    ['合格率权重', '60'],
    ['规模权重', '50'],
    ['敏捷权重', '30'],
  ]) {
    fireEvent.change(screen.getByRole('spinbutton', { name }), {
      target: { value },
    });
  }
  expect(screen.getByText('试算 88.0')).toBeInTheDocument();
  expect(screen.getByText('个人试算')).toBeInTheDocument();
  expect(screen.queryByText('A 优秀')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
  expect(screen.getByText('A 优秀')).toBeInTheDocument();
});
