import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AnalysisPage } from '@/features/analysis/AnalysisPage';
import { useAnalysisStore } from '@/features/analysis/store';
import { saveAnalysisState } from '@/features/analysis/storage';
import type { Dashboard, Dataset } from '@/features/analysis/types';

function dataset(): Dataset {
  return {
    id: 'ds-1',
    name: '采购分析',
    formId: 'PUR_PurchaseOrder',
    dimension: { field: 'FSupplierId', display: 'name' },
    series: null,
    seriesCases: [],
    measure: { field: 'FQty', display: 'value' },
    aggregation: 'sum',
    columns: [],
    filters: [],
    limit: 20,
    chartType: 'bar',
  };
}

function dashboard(): Dashboard {
  return {
    id: 'board-1',
    name: '经营看板',
    filters: [],
    widgets: [
      {
        id: 'widget-1',
        title: '旧标题',
        datasetId: 'ds-1',
        chartType: 'bar',
        sources: [],
        layout: { x: 0, y: 0, w: 6, h: 8 },
      },
    ],
  };
}

describe('dashboard panels', () => {
  beforeEach(() => {
    useAnalysisStore.setState({
      draft: null,
      draftId: null,
      undoStack: [],
      datasets: [dataset()],
      dashboards: [dashboard()],
      hiddenTemplateIds: [],
    });
  });

  afterEach(() => {
    cleanup();
    useAnalysisStore.getState().discard();
    useAnalysisStore.setState({
      datasets: [],
      dashboards: [],
      hiddenTemplateIds: [],
      savedTemplates: [],
    });
    saveAnalysisState({ datasets: [], dashboards: [], savedTemplates: [] });
  });

  async function openBoard() {
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(screen.getByRole('button', { name: /^经营看板/ }));
    return user;
  }

  it('rejects a dashboard name that another board already uses', async () => {
    useAnalysisStore.setState({
      dashboards: [
        dashboard(),
        {
          id: 'board-2',
          name: '已有看板',
          filters: [],
          widgets: [],
        },
      ],
    });
    const user = await openBoard();
    await user.click(screen.getByRole('button', { name: '编辑布局' }));
    const name = screen.getByRole('textbox', { name: '看板名称' });

    await user.clear(name);
    await user.type(name, '已有看板');
    expect(screen.getByText('看板名称已存在')).toBeInTheDocument();
    await user.tab();
    expect(useAnalysisStore.getState().dashboards[0]?.name).toBe('经营看板');

    await user.clear(name);
    await user.type(name, '新看板');
    await user.tab();
    expect(useAnalysisStore.getState().dashboards[0]?.name).toBe('新看板');
  });

  it('opens the dataset editor from the panel settings icon', async () => {
    const user = await openBoard();

    await user.click(screen.getByRole('button', { name: '配置数据集' }));

    expect(screen.getByLabelText('数据集名称')).toBeInTheDocument();
    expect(screen.getByLabelText('数据集名称')).toHaveValue('采购分析');
  });

  it('进入和退出配置页后保留临时筛选，不替换看板默认值', async () => {
    const filters = [
      { field: 'FBillNo', operator: 'eq' as const, value: '默认' },
    ];
    useAnalysisStore.setState({ dashboards: [{ ...dashboard(), filters }] });
    const user = await openBoard();
    const value = screen.getByLabelText('值');
    await user.clear(value);
    await user.type(value, '临时');
    await user.click(screen.getByRole('button', { name: '应用筛选' }));
    await user.click(screen.getByRole('button', { name: '配置数据集' }));
    expect(
      screen.getByText(/预览会沿用当前看板的筛选范围/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回看板' }));
    expect(screen.getByLabelText('值')).toHaveValue('临时');
    expect(useAnalysisStore.getState().dashboards[0].filters).toEqual(filters);
  });

  it('places a panel where the pointer rests after adding a chart', async () => {
    const user = await openBoard();
    const add = screen.getByRole('button', { name: '添加图表' });
    await user.pointer([
      { keys: '[MouseLeft>]', target: add },
      { coords: { x: 80, y: 120 } },
      { keys: '[/MouseLeft]' },
    ]);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(useAnalysisStore.getState().dashboards[0].widgets).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '加入看板' }));
    expect(
      useAnalysisStore.getState().datasets.map((item) => item.name),
    ).toContain('未命名图表');
    expect(useAnalysisStore.getState().dashboards[0]?.widgets).toHaveLength(2);
    expect(await screen.findByText('未命名图表')).toBeInTheDocument();
  });

  it('添加明细表后先留在看板，点击空卡片进入离线选列，清空列后仍可调序和合计', async () => {
    const user = await openBoard();
    const click = (name: string | RegExp) =>
      user.click(screen.getByRole('button', { name }));
    await click('添加图表');
    await user.click(screen.getByRole('radio', { name: '明细表' }));
    expect(screen.queryByText('图表类型')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('明细表名称'), '销售一览');
    await click('加入看板');
    expect(screen.queryByRole('navigation', { name: '配置步骤' })).toBeNull();
    await click('配置明细表，选择表单和字段');
    expect(screen.queryByText('展示方式')).toBeNull();
    expect(screen.queryByText('图表类型')).toBeNull();
    await click('销售订单');
    expect(screen.getByText(/当前为离线示例字段/)).toBeInTheDocument();
    await click('下一步');
    expect(screen.queryByRole('button', { name: /FreeLLM/ })).toBeNull();
    await click('移除第 1 列');
    await click('下一步');
    expect(screen.getByRole('alert')).toHaveTextContent('至少选择一列');
    await click('销售数量');
    await user.click(screen.getByRole('checkbox', { name: '求和 FQty' }));
    await click('客户');
    await click('上移第 2 列');
    expect(screen.getByRole('combobox', { name: '第 1 列' })).toHaveValue(
      '客户（FCustId）',
    );
    expect(screen.getByRole('checkbox', { name: '求和 FQty' })).toBeChecked();
    await click('下一步');
    await click('预览');
    expect(screen.getByRole('alert')).toHaveTextContent('请先连接金蝶');
    await click('保存数据集');
    expect(
      useAnalysisStore.getState().datasets.find((d) => d.name === '销售一览'),
    ).toMatchObject({
      formId: 'SAL_SaleOrder',
      aggregation: 'count',
      columns: [
        { field: 'FCustId', display: 'name' },
        { field: 'FQty', display: 'value', sum: true },
      ],
    });
    await click('保存布局');
    expect(useAnalysisStore.getState().draft).toBeNull();
  });

  it('展开选择热力图再收起，保留选中的样式与继续展开的入口', async () => {
    const user = await openBoard();
    const click = (name: string | RegExp) =>
      user.click(screen.getByRole('button', { name }));
    await click('添加图表');
    await click(/更多图表/);
    await user.click(screen.getByRole('radio', { name: '热力图' }));
    await click('收起更多图表');
    expect(screen.getByRole('radio', { name: '热力图' })).toBeChecked();
    await click(/更多图表/);
    expect(screen.getByRole('radio', { name: '热力图' })).toBeChecked();
    await click('加入看板');
    expect(screen.queryByRole('navigation', { name: '配置步骤' })).toBeNull();
    await click('配置热力图，选择表单和字段');
    expect(screen.getByRole('button', { name: /第 4 步，颜色/ })).toBeVisible();
  });

  it('asks before removing a panel and then deletes its dataset', async () => {
    const user = await openBoard();

    expect(screen.getByRole('button', { name: '移除' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '编辑布局' }));
    await user.click(screen.getByRole('button', { name: '移除' }));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      '确定移除「采购分析」',
    );
    expect(useAnalysisStore.getState().datasets).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '确定' }));

    expect(useAnalysisStore.getState().datasets).toEqual([]);
    expect(useAnalysisStore.getState().dashboards[0]?.widgets).toEqual([]);
  });

  it.each(['{Enter}', ' ', 'click'])(
    '添加图表支持 %s 和撤销',
    async (action) => {
      useAnalysisStore.setState({
        datasets: [],
        dashboards: [{ ...dashboard(), widgets: [] }],
      });
      const user = await openBoard();
      const add = screen.getByRole('button', { name: '添加图表' });
      if (action === 'click') await user.click(add);
      else {
        add.focus();
        await user.keyboard(action);
      }
      await user.click(screen.getByRole('button', { name: '加入看板' }));
      expect(useAnalysisStore.getState().dashboards[0].widgets).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: '保存布局' }));
      expect(screen.getByRole('alert')).toHaveTextContent('表单');
      await user.click(screen.getByRole('button', { name: '撤销' }));
      expect(useAnalysisStore.getState().datasets).toHaveLength(0);
      await user.click(screen.getByRole('button', { name: '放弃修改' }));
      expect(useAnalysisStore.getState().draft).toBeNull();
    },
  );
  it('saves the board as a template and rejects a duplicate name', async () => {
    const user = await openBoard();

    await user.click(screen.getByRole('button', { name: '保存为模板' }));
    expect(screen.getByRole('textbox', { name: '模板名称' })).toHaveValue(
      '经营看板',
    );
    await user.click(screen.getByRole('button', { name: '确定' }));

    expect(
      useAnalysisStore.getState().savedTemplates.map((item) => item.name),
    ).toEqual(['经营看板']);

    await user.click(screen.getByRole('button', { name: '保存为模板' }));
    expect(screen.getByText('模板名称已存在')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确定' })).toBeDisabled();
  });
});
