import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { kingdeeApi } from '@/apis/kingdee/api';
import { SideNav } from '@/components/shared/SideNav';
import { AnalysisPage } from '@/features/analysis/AnalysisPage';
import {
  afterWorkspaceWrite,
  loadWorkspace,
  useAnalysisStore,
} from '@/features/analysis/store';
import { useKingdeeStore } from '@/store/useKingdeeStore';

afterEach(async () => {
  cleanup();
  await afterWorkspaceWrite();
  vi.restoreAllMocks();
  useKingdeeStore.getState().clearSession();
  localStorage.clear();
});

it('从数据分析新建销售看板，预览、保存并重载后仍能从我的看板打开', async () => {
  vi.spyOn(kingdeeApi, 'queryMetadata').mockResolvedValue({
    Result: {
      NeedReturnData: {
        Name: [{ Key: 2052, Value: '销售订单' }],
        Entrys: [
          {
            Key: 'FBillHead',
            Fields: [
              {
                Key: 'FID',
                Name: [{ Key: 2052, Value: '单据内码' }],
                FieldType: 56,
              },
            ],
          },
        ],
      },
    },
  });
  const query = vi.spyOn(kingdeeApi, 'queryBill').mockResolvedValue({
    rows: [[101], [101], [102]],
    rowCount: 3,
    truncated: false,
  });
  useKingdeeStore.setState({
    sessionId: 'demo',
    username: '分析员',
    orgId: 7,
    acctName: '销售演示',
  });

  const user = userEvent.setup();
  const click = (name: string | RegExp) =>
    user.click(screen.getByRole('button', { name }));
  render(
    <MemoryRouter>
      <SideNav />
      <Routes>
        <Route path="/" element={null} />
        <Route path="/analysis/board" element={<AnalysisPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const link = (name: string) =>
    within(screen.getByRole('navigation', { name })).getByRole('link', {
      name: '数据分析',
    });
  expect(link('移动端主导航')).toHaveAttribute('href', '/analysis/board');
  await user.click(link('主导航'));
  expect(screen.getByRole('region', { name: '系统内置模板' })).toBeVisible();
  await click('新建看板');
  await click('添加图表');
  await user.type(screen.getByLabelText('图表名称'), '销售订单张数');
  await user.click(screen.getByRole('radio', { name: '指标卡' }));
  await click('加入看板');
  expect(
    screen.queryByRole('navigation', { name: '配置步骤' }),
  ).not.toBeInTheDocument();
  await click(/选择表单和字段/);
  expect(
    screen.queryByRole('combobox', { name: '展示' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText('图表类型')).not.toBeInTheDocument();
  expect(screen.queryByText(/X 轴|Y 轴/)).not.toBeInTheDocument();
  await user.type(screen.getByPlaceholderText(/销售订单/), '销售订单');
  await click('销售订单（SAL_SaleOrder）');
  await click('下一步');
  await click('单据张数');
  await click('下一步');
  expect(query).not.toHaveBeenCalled();
  await click('预览');
  expect(await screen.findByText('2 张')).toBeVisible();
  expect(query).toHaveBeenCalledWith(
    expect.objectContaining({ formId: 'SAL_SaleOrder', fieldKeys: 'FID' }),
  );
  await click('保存数据集');
  expect(useAnalysisStore.getState().draft).not.toBeNull();
  await click('保存布局');
  cleanup();

  expect(await afterWorkspaceWrite()).toBe(true);
  loadWorkspace();
  render(<AnalysisPage />);
  const boards = within(screen.getByRole('region', { name: '我的看板' }));
  await user.click(boards.getByRole('button', { name: /^看板 1/ }));
  expect(await screen.findByText('2 张')).toBeVisible();
  expect(screen.getByText('命中 3 行 · 按单据去重')).toBeVisible();
  await click('配置数据集');
  expect(screen.getByLabelText('数据集名称')).toHaveValue('销售订单张数');
  await click('图中配置数据源');
  expect(screen.getByPlaceholderText(/销售订单/)).toHaveValue(
    '销售订单（SAL_SaleOrder）',
  );
});
