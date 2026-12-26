import { vi } from 'vitest';
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import * as queries from '@/features/analysis/query';
import { AnalysisPage } from '@/features/analysis/AnalysisPage';
import {
  readBoardExport,
  parseBoardExport,
  boardExport,
} from '@/features/analysis/normalize';
import {
  useAnalysisStore,
  afterWorkspaceWrite,
} from '@/features/analysis/store';
import {
  analysisNamespace,
  readWorkspace,
  WORKSPACE_KEY,
} from '@/features/analysis/storage';
import type { Dataset, Dashboard, Filter } from '@/features/analysis/types';
import { createRecord } from '@/lib/persistedRecord';
import { useKingdeeStore } from '@/store/useKingdeeStore';

const dataset: Dataset = {
  id: 'ds1',
  name: '采购金额',
  formId: 'PUR_PurchaseOrder',
  dimension: { field: 'FMaterialId', display: 'name' },
  measure: { field: 'FQty', display: 'value' },
  aggregation: 'sum',
  series: null,
  seriesCases: [],
  columns: [],
  filters: [],
  limit: 20,
  chartType: 'kpi',
  dashboardId: 'bd1',
};
const linked = { ...dataset, name: '第二来源', id: 'ds2' };
const board: Dashboard = {
  id: 'bd1',
  name: '对账测试看板',
  filters: [],
  widgets: [
    {
      id: 'w',
      title: '采购金额',
      datasetId: 'ds1',
      chartType: 'kpi',
      sources: [],
      layout: { x: 0, y: 0, w: 6, h: 8 },
    },
  ],
};
const result = (n: number) => ({
  rows: [{ dimension: '材料', value: n, series: {} }],
  detail: [],
  fetched: 1,
  skipped: 0,
  truncated: false,
  queryTruncated: false,
});

const seed = () =>
  useAnalysisStore.setState({
    datasets: [dataset, linked],
    dashboards: [board],
    savedTemplates: [],
    hiddenTemplateIds: [],
  });
beforeEach(() => {
  vi.spyOn(queries, 'beginCatalogLoad').mockReturnValue({
    cached: null,
    fresh: Promise.resolve({
      formId: dataset.formId,
      formName: '采购订单',
      fields: [],
    }),
  });
  vi.spyOn(queries, 'runQuery').mockResolvedValue(result(9876));
  vi.spyOn(queries, 'runMerged').mockResolvedValue(result(9876));
  useKingdeeStore.setState({
    acctName: '甲',
    sessionId: 'demo',
    orgId: 3,
    username: '采购',
  });
  seed();
});
afterEach(async () => {
  cleanup();
  await afterWorkspaceWrite();
  vi.restoreAllMocks();
  useKingdeeStore.getState().clearSession();
  localStorage.clear();
});
async function open() {
  render(<AnalysisPage />);
  fireEvent.click(screen.getByText(board.name));
  await screen.findByText('9,876');
}
it('主动断开即清空私有看板和金额，查询失败也不会跨账号回填', async () => {
  await open();
  act(() => useKingdeeStore.getState().clearSession());
  expect(screen.queryByText('9,876')).toBeNull();
  expect(screen.queryByText(board.name)).toBeNull();
  const calls = vi.mocked(queries.beginCatalogLoad).mock.calls.length;
  act(() => seed());
  fireEvent.click(screen.getByText(board.name));
  expect(queries.beginCatalogLoad).toHaveBeenCalledTimes(calls);
  expect(queries.runQuery).toHaveBeenCalledTimes(1);
  vi.mocked(queries.runQuery).mockRejectedValueOnce(new Error('乙数据源错误'));
  act(() => {
    useKingdeeStore.setState({ acctName: '乙' });
    useKingdeeStore.getState().setSession('b', '乙', 5);
    seed();
  });
  fireEvent.click(screen.getByText(board.name));
  expect(await screen.findByRole('alert')).toHaveTextContent('乙数据源错误');
  expect(screen.queryByText('9,876')).toBeNull();
});
it('仅更换图表样式时不丢失查询结果，也不再次访问数据源', async () => {
  await open();
  expect(queries.runQuery).toHaveBeenCalledTimes(1);
  await act(async () =>
    useAnalysisStore
      .getState()
      .saveDataset({
        ...dataset,
        chartStyle: { palette: 'ink', finish: 'classic', grid: false },
      }),
  );
  expect(screen.getByText('9,876')).toBeInTheDocument();
  expect(queries.runQuery).toHaveBeenCalledTimes(1);
});
it('保存不完整的布局时直接引导回对应数据集，保留未保存草稿', async () => {
  useAnalysisStore.setState({ datasets: [{ ...dataset, formId: '' }] });
  render(<AnalysisPage />);
  fireEvent.click(screen.getByText(board.name));
  fireEvent.click(screen.getByRole('button', { name: '编辑布局' }));
  fireEvent.click(screen.getByRole('button', { name: '保存布局' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('「采购金额」');
  expect(alert).toHaveTextContent('请先选择表单');
  expect(alert).not.toHaveTextContent('datasets.');
  fireEvent.click(screen.getByRole('button', { name: '继续配置' }));
  expect(await screen.findByLabelText('数据集名称')).toHaveValue(dataset.name);
  expect(useAnalysisStore.getState().draftId).toBe(board.id);
  expect(queries.runQuery).not.toHaveBeenCalled();
});
it('只改变次来源也会重查，主来源数据不会沿用', async () => {
  useAnalysisStore.setState({
    dashboards: [
      { ...board, widgets: [{ ...board.widgets[0], sources: [linked.id] }] },
    ],
  });
  await open();
  vi.mocked(queries.runMerged).mockResolvedValueOnce(result(1234));
  await act(async () =>
    useAnalysisStore.getState().saveDataset({
      ...linked,
      measure: { field: 'FAmount', display: 'value' },
    }),
  );
  expect(queries.runMerged).toHaveBeenCalledTimes(2);
  expect(await screen.findByText('1,234')).toBeInTheDocument();
  expect(screen.queryByText('9,876')).toBeNull();
});
it('失败不显示旧条件金额，可以原条件重试', async () => {
  await open();
  vi.mocked(queries.runQuery).mockRejectedValueOnce(new Error('筛选失败'));
  const filters: Filter[] = [
    { field: 'FMaterialId', operator: 'eq', value: 'M02' },
  ];
  await act(async () =>
    useAnalysisStore.getState().saveDashboard({ ...board, filters }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('筛选失败');
  expect(screen.queryByText('9,876')).toBeNull();
  vi.mocked(queries.runQuery).mockResolvedValueOnce(result(1234));
  fireEvent.click(screen.getByText('重试查询'));
  expect(await screen.findByText('1,234')).toBeInTheDocument();
  expect(vi.mocked(queries.runQuery).mock.calls.at(-1)?.[0].filters).toEqual(
    filters,
  );
});
it('筛选只在应用后查询，个人条件不改变默认值', async () => {
  await open();
  fireEvent.click(screen.getByText('添加条件'));
  const field = screen.getByPlaceholderText('字段');
  fireEvent.change(field, { target: { value: 'FBillNo' } });
  fireEvent.blur(field);
  fireEvent.change(screen.getByLabelText('值'), { target: { value: 'PO-X' } });
  expect(queries.runQuery).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('应用筛选'));
  await waitFor(() => expect(queries.runQuery).toHaveBeenCalledTimes(2));
  expect(useAnalysisStore.getState().dashboards[0].filters).toEqual([]);
});
it('丢弃草稿不写入，顺序保存可恢复，切换后重新载入原身份', async () => {
  const store = useAnalysisStore.getState();
  store.startDraft(board.id);
  store.saveDashboard({ ...board, name: '草稿' });
  expect(createRecord(analysisNamespace()).get(WORKSPACE_KEY)).toBeNull();
  store.discard();
  expect(useAnalysisStore.getState().dashboards[0].name).toBe(board.name);
  store.saveDashboard({ ...board, name: '版本一' });
  store.saveDashboard({ ...board, name: '版本二' });
  expect(await afterWorkspaceWrite()).toBe(true);
  expect(readWorkspace().dashboards[0].name).toBe('版本二');
  expect(
    readWorkspace(createRecord(analysisNamespace()), true).dashboards[0].name,
  ).toBe('版本一');
  store.restore();
  await afterWorkspaceWrite();
  expect(readWorkspace().dashboards[0].name).toBe('版本一');
  useKingdeeStore.setState({ acctName: '乙' });
  expect(useAnalysisStore.getState().dashboards).toEqual([]);
  useKingdeeStore.setState({ acctName: '甲' });
  expect(useAnalysisStore.getState().dashboards[0].name).toBe('版本一');
});
it('写失败保留已提交快照，恢复可用后可以手动重试', async () => {
  const store = useAnalysisStore.getState();
  store.saveDashboard({ ...board, name: '成功版' });
  await afterWorkspaceWrite();
  const mock = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementationOnce(() => {
      throw new Error('模拟空间不足');
    });
  store.saveDashboard({ ...board, name: '待重试' });
  expect(await afterWorkspaceWrite()).toBe(false);
  expect(readWorkspace().dashboards[0].name).toBe('成功版');
  expect(useAnalysisStore.getState().status).toBe('failed');
  mock.mockRestore();
  store.retry();
  await afterWorkspaceWrite();
  expect(readWorkspace().dashboards[0].name).toBe('待重试');
});
it('结构、引用和版本校验失败保留字段路径', () => {
  const valid = boardExport(board, [dataset]);
  expect(() =>
    readBoardExport(JSON.stringify({ ...valid, datasets: [{}] })),
  ).toThrow('datasets.0');
  expect(() =>
    readBoardExport(JSON.stringify({ ...valid, datasets: [] })),
  ).toThrow('widgets.0');
  expect(() =>
    readBoardExport(JSON.stringify({ ...valid, datasets: [dataset, dataset] })),
  ).toThrow('datasets.1');
  expect(
    parseBoardExport(JSON.stringify({ ...valid, version: 99 })),
  ).toBeNull();
  expect(
    parseBoardExport(
      JSON.stringify({
        ...valid,
        widgets: [
          { ...board.widgets[0], layout: { x: 11, w: 20, h: 2, y: 0 } },
        ],
      }),
    ),
  ).toBeNull();
});
