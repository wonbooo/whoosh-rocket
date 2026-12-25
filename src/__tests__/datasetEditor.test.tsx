import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatasetEditor } from '@/features/analysis/AnalysisPage';
import { findTheme } from '@/features/analysis/themes';
import type { FieldCatalog } from '@/features/analysis/catalog';
import { beginCatalogLoad, runQuery } from '@/features/analysis/query';
import { useAnalysisStore } from '@/features/analysis/store';
import { saveAnalysisState } from '@/features/analysis/storage';
import type { Dataset } from '@/features/analysis/types';
import { useKingdeeStore } from '@/store/useKingdeeStore';

vi.mock('@/features/analysis/query', () => ({
  beginCatalogLoad: vi.fn(),
  runQuery: vi.fn(),
  runMerged: vi.fn(),
  searchLookup: vi.fn(),
}));

const catalog: FieldCatalog = {
  formId: 'PUR_PurchaseOrder',
  formName: '采购订单',
  fields: [
    {
      key: 'FSupplierId',
      name: '供应商',
      entity: '',
      kind: 'lookup',
      lookupFormId: 'BD_Supplier',
      options: [],
    },
    {
      key: 'FMaterialId',
      name: '物料',
      entity: '',
      kind: 'lookup',
      lookupFormId: 'BD_MATERIAL',
      options: [],
    },
    {
      key: 'FQty',
      name: '数量',
      entity: '',
      kind: 'number',
      lookupFormId: null,
      options: [],
    },
    {
      key: 'FDate',
      name: '日期',
      entity: '',
      kind: 'date',
      lookupFormId: null,
      options: [],
    },
  ],
};

function dataset(patch: Partial<Dataset> = {}): Dataset {
  return {
    id: 'ds-1',
    name: '采购分析',
    formId: 'PUR_PurchaseOrder',
    dimension: { field: 'FSupplierId', display: 'name' },
    series: { field: 'FMaterialId', display: 'number' },
    seriesCases: [],
    measure: { field: 'FQty', display: 'value' },
    aggregation: 'sum',
    columns: [],
    filters: [],
    limit: 20,
    chartType: 'bar',
    ...patch,
  };
}

async function openEditor(detail = false) {
  if (detail)
    useAnalysisStore.setState({
      datasets: [dataset({ columns: [{ field: '', display: 'value' }] })],
    });
  const user = userEvent.setup();
  const initial = useAnalysisStore.getState().datasets[0];
  if (!initial) {
    throw new Error('缺少数据集');
  }
  render(
    <DatasetEditor
      dataset={initial}
      theme={findTheme('default')}
      onCancel={() => undefined}
      onSave={(next) => {
        useAnalysisStore.getState().saveDataset(next);
      }}
    />,
  );
  return user;
}

describe('dataset field display', () => {
  beforeEach(() => {
    vi.mocked(beginCatalogLoad).mockReset();
    vi.mocked(beginCatalogLoad).mockReturnValue({
      cached: catalog,
      fresh: new Promise(() => {}),
    });
    useKingdeeStore.setState({
      sessionId: 'session',
      serverUrl: 'http://kingdee.example',
      acctName: 'demo',
    });
    useAnalysisStore.setState({
      datasets: [dataset()],
      dashboards: [],
    });
  });

  afterEach(() => {
    cleanup();
    useAnalysisStore.setState({ datasets: [], dashboards: [] });
    saveAnalysisState({ datasets: [], dashboards: [] });
  });

  it('更换数据源前确认，取消保留原字段，确认后清除旧字段和筛选，保存前不改变看板', async () => {
    const previous = dataset({
      filters: [{ field: 'FQty', operator: 'gt', value: '0' }],
    });
    useAnalysisStore.setState({ datasets: [previous] });
    const sales = {
      ...catalog,
      formId: 'SAL_SaleOrder',
      formName: '销售订单',
      fields: catalog.fields.filter((f) => f.key !== 'FSupplierId'),
    };
    vi.mocked(beginCatalogLoad).mockImplementation((_, id) => ({
      cached: id === sales.formId ? sales : catalog,
      fresh: new Promise(() => {}),
    }));
    const user = await openEditor();
    const click = (name: string | RegExp) =>
      user.click(screen.getByRole('button', { name }));
    const change = async () => {
      await user.click(screen.getByRole('combobox', { name: '表单' }));
      await click('销售订单（SAL_SaleOrder）');
      expect(screen.getByRole('dialog')).toHaveTextContent('更换表单会清除');
    };
    await click('图中配置数据源');
    await change();
    await click('取消');
    expect(screen.getByRole('combobox', { name: '表单' })).toHaveValue(
      '采购订单（PUR_PurchaseOrder）',
    );
    expect(screen.getByText('X 轴 · 供应商')).toBeVisible();
    expect(screen.getByText(/已设置 2 项/)).toBeInTheDocument();
    expect(beginCatalogLoad).toHaveBeenCalledTimes(1);
    await change();
    await click('更换表单');
    await click('下一步');
    expect(screen.getByRole('combobox', { name: 'X 轴' })).toHaveValue('');
    expect(screen.queryByText('供应商')).not.toBeInTheDocument();
    expect(screen.queryByText(/已设置/)).not.toBeInTheDocument();
    await click('物料');
    await click('下一步');
    expect(screen.getByRole('combobox', { name: 'Y 轴' })).toHaveValue('');
    await click('数量');
    await click('下一步');
    expect(useAnalysisStore.getState().datasets[0]).toEqual(previous);
    await click('保存数据集');
    expect(useAnalysisStore.getState().datasets[0]).toMatchObject({
      formId: sales.formId,
      dimension: { field: 'FMaterialId' },
      series: null,
      seriesCases: [],
      filters: [],
      measure: { field: 'FQty' },
    });
  });

  it('示意图不查询业务行，预览中改字段会取消请求，旧结果不能覆盖新选择', async () => {
    vi.mocked(runQuery)
      .mockReset()
      .mockReturnValueOnce(new Promise(() => {}));
    const user = await openEditor();
    const click = (name: string) =>
      user.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('region', { name: '配置示意图' })).toBeVisible();
    expect(runQuery).not.toHaveBeenCalled();
    await click('预览');
    const signal = vi.mocked(runQuery).mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    expect(screen.getByRole('region', { name: '数据预览' })).toBeVisible();
    await click('上一步');
    expect(signal?.aborted).toBe(true);
    expect(screen.getByRole('region', { name: '配置示意图' })).toBeVisible();
    await click('单据张数');
    expect(screen.queryByRole('combobox', { name: 'Y 轴' })).toBeNull();
    expect(runQuery).toHaveBeenCalledTimes(1);
  });

  it('预览附加本次看板筛选和组织，保存只写入图表自己的条件', async () => {
    const original = dataset({
      filters: [{ field: 'FQty', operator: 'gt', value: '5' }],
    });
    vi.mocked(runQuery).mockReset().mockResolvedValueOnce({
      rows: [],
      detail: [],
      fetched: 0,
      queryTruncated: false,
      truncated: false,
      skipped: 0,
    });
    const save = vi.fn();
    const user = userEvent.setup();
    const filters = [
      { field: 'FBillNo', operator: 'eq' as const, value: 'DEMO' },
    ];
    render(
      <DatasetEditor
        dataset={original}
        theme={findTheme('default')}
        boardScope={{
          organization: { role: 'purchase', id: 81 },
          basis: 'instock',
          grace: 0,
          period: 'all',
        }}
        boardFilters={filters}
        onCancel={() => {}}
        onSave={save}
      />,
    );
    expect(
      screen.getByText(/预览会沿用当前看板的筛选范围/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '预览' }));
    expect(vi.mocked(runQuery).mock.calls[0][0].filters).toEqual([
      ...original.filters,
      { field: 'FPurchaseOrgId', operator: 'eq', value: '81' },
      ...filters,
    ]);
    await user.click(screen.getByRole('button', { name: '保存数据集' }));
    expect(save.mock.calls[0][0].filters).toEqual([
      { field: 'FQty', operator: 'gt', value: '5' },
    ]);
    expect(filters).toHaveLength(1);
  });

  it('hides the axis display picker and still stores name or number automatically', async () => {
    const user = await openEditor();
    await user.click(screen.getByRole('button', { name: '图中配置X 轴' }));
    const axis = screen.getByRole('combobox', { name: 'X 轴' });

    await user.click(axis);
    expect(
      await screen.findByRole('option', { name: '物料（FMaterialId）' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: 'X 轴按月' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'X 轴显示' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: '图例（可选）显示' }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: '物料（FMaterialId）' }),
    );
    await user.click(screen.getByRole('button', { name: /第 .* 步，确认/ }));
    await user.click(screen.getByRole('button', { name: '保存数据集' }));

    const saved = useAnalysisStore.getState().datasets[0];
    expect(saved?.dimension).toEqual({ field: 'FMaterialId', display: 'name' });
    expect(saved?.series).toEqual({ field: 'FMaterialId', display: 'number' });
    expect(saved?.measure).toEqual({ field: 'FQty', display: 'value' });
  });

  it('字段下拉支持键盘选择，同一输入框无需先移开焦点就能重选', async () => {
    const user = await openEditor();
    await user.click(screen.getByRole('button', { name: '图中配置X 轴' }));
    const axis = screen.getByRole('combobox', { name: 'X 轴' });
    await user.click(axis);
    expect(axis).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}');
    const selected = screen.getByRole('option', {
      name: '物料（FMaterialId）',
    });
    expect(axis).toHaveAttribute('aria-activedescendant', selected.id);
    await user.keyboard('{Enter}');
    expect(axis).toHaveValue('物料（FMaterialId）');
    expect(axis).toHaveAttribute('aria-expanded', 'false');
    await user.click(axis);
    expect(screen.getByRole('listbox')).toBeVisible();
    await user.tab();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('offers month grouping only after a date field is selected', async () => {
    const user = await openEditor();
    expect(
      screen.queryByRole('checkbox', { name: 'X 轴是否按月分组' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '图中配置X 轴' }));
    const axis = screen.getByRole('combobox', { name: 'X 轴' });
    await user.click(axis);
    await user.click(
      await screen.findByRole('button', { name: '日期（FDate）' }),
    );

    const monthGroup = screen.getByRole('checkbox', {
      name: 'X 轴是否按月分组',
    });
    expect(monthGroup).not.toBeChecked();
    await user.click(monthGroup);
    await user.click(screen.getByRole('button', { name: /第 .* 步，确认/ }));
    await user.click(screen.getByRole('button', { name: '保存数据集' }));

    expect(useAnalysisStore.getState().datasets[0]?.dimension).toEqual({
      field: 'FDate',
      display: 'value',
      groupByMonth: true,
    });
  });

  it('offers only numeric fields for a sum measure', async () => {
    const user = await openEditor();
    await user.click(screen.getByRole('button', { name: '图中配置Y 轴' }));
    const measure = screen.getByRole('combobox', { name: 'Y 轴' });
    if (!measure) {
      throw new Error('找不到度量字段');
    }

    await user.click(measure);

    expect(
      await screen.findByRole('option', { name: '数量（FQty）' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('option', { name: '供应商（FSupplierId）' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('option', { name: '物料（FMaterialId）' }),
    ).not.toBeInTheDocument();
  });

  it('lists every field for a sum measure when the catalog has no numbers', async () => {
    vi.mocked(beginCatalogLoad).mockReturnValue({
      cached: {
        ...catalog,
        fields: catalog.fields.filter((field) => field.kind !== 'number'),
      },
      fresh: new Promise(() => {}),
    });
    const user = await openEditor();
    await user.click(screen.getByRole('button', { name: '图中配置Y 轴' }));
    const measure = screen.getByRole('combobox', { name: 'Y 轴' });
    if (!measure) {
      throw new Error('找不到度量字段');
    }

    await user.click(measure);

    expect(
      await screen.findByRole('option', { name: '供应商（FSupplierId）' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: '物料（FMaterialId）' }),
    ).toBeInTheDocument();
  });

  it('hides the column display picker and stores the name for a lookup column', async () => {
    const user = await openEditor(true);
    expect(
      screen.queryByRole('combobox', { name: '展示' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('图表类型')).not.toBeInTheDocument();

    expect(
      screen.queryByRole('combobox', { name: '列显示' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByPlaceholderText('列字段'));
    await user.click(
      await screen.findByRole('button', { name: '供应商（FSupplierId）' }),
    );
    await user.click(screen.getByRole('button', { name: /第 .* 步，确认/ }));
    await user.click(screen.getByRole('button', { name: '保存数据集' }));

    expect(useAnalysisStore.getState().datasets[0]?.columns).toEqual([
      { field: 'FSupplierId', display: 'name' },
    ]);
  });

  it('saves a detail column marked for summing', async () => {
    const user = await openEditor(true);
    expect(
      screen.queryByRole('combobox', { name: '展示' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('图表类型')).not.toBeInTheDocument();
    await user.click(screen.getByPlaceholderText('列字段'));
    await user.click(
      await screen.findByRole('button', { name: '数量（FQty）' }),
    );
    await user.click(screen.getByRole('checkbox', { name: '求和 FQty' }));
    await user.click(screen.getByRole('button', { name: /第 .* 步，确认/ }));
    await user.click(screen.getByRole('button', { name: '保存数据集' }));

    expect(useAnalysisStore.getState().datasets[0]?.columns).toEqual([
      { field: 'FQty', display: 'value', sum: true },
    ]);
  });

  it('aborts an unfinished preview when its query definition changes', async () => {
    vi.mocked(runQuery)
      .mockReset()
      .mockReturnValue(new Promise(() => {}));
    const user = await openEditor();
    await user.click(screen.getByRole('button', { name: '预览' }));
    const signal = vi.mocked(runQuery).mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    await user.type(screen.getByDisplayValue('采购分析'), '变更');
    expect(signal?.aborted).toBe(true);
  });

  it('pages a detail preview instead of asking for a row cap', async () => {
    vi.mocked(runQuery).mockReset();
    vi.mocked(runQuery).mockResolvedValue({
      rows: [],
      detail: [{ cells: ['甲供应商'] }],
      skipped: 0,
      truncated: false,
      fetched: 50,
      queryTruncated: true,
    });
    const user = await openEditor(true);
    expect(
      screen.queryByRole('combobox', { name: '展示' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('图表类型')).not.toBeInTheDocument();
    expect(screen.queryByText('显示行数上限')).not.toBeInTheDocument();

    await user.click(screen.getByPlaceholderText('列字段'));
    await user.click(
      await screen.findByRole('button', { name: '供应商（FSupplierId）' }),
    );
    await user.click(screen.getByRole('button', { name: '下一步' }));
    await user.click(screen.getByRole('button', { name: '预览' }));

    expect(await screen.findByRole('cell', { name: '1' })).toBeInTheDocument();
    expect(runQuery).toHaveBeenCalledWith(expect.anything(), {
      page: 0,
      signal: expect.any(AbortSignal),
    });

    await user.click(screen.getByRole('button', { name: '下一页' }));

    expect(await screen.findByRole('cell', { name: '21' })).toBeInTheDocument();
    expect(runQuery).toHaveBeenLastCalledWith(expect.anything(), {
      page: 1,
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByRole('button', { name: '上一页' })).toBeEnabled();
  });
});
