import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  BOARD_TEMPLATES,
  instantiateTemplate,
} from '@/features/analysis/templates';
import { AnalysisPage } from '@/features/analysis/AnalysisPage';
import { useAnalysisStore } from '@/features/analysis/store';
import {
  saveAnalysisSettings,
  saveAnalysisState,
} from '@/features/analysis/storage';

describe('board overview', () => {
  beforeEach(() => {
    useAnalysisStore.setState({
      datasets: [],
      dashboards: [],
      hiddenTemplateIds: [],
      savedTemplates: [],
    });
  });

  afterEach(() => {
    cleanup();
    const themeId = useAnalysisStore.getState().themeId ?? 'default';
    saveAnalysisSettings({ themeId, hiddenTemplateIds: [] });
    useAnalysisStore.setState({
      datasets: [],
      dashboards: [],
      hiddenTemplateIds: [],
      savedTemplates: [],
    });
    saveAnalysisState({ datasets: [], dashboards: [], savedTemplates: [] });
  });

  it('shows only dashboards and removes a template from the menu', async () => {
    const user = userEvent.setup();
    render(<AnalysisPage />);

    expect(
      screen.queryByRole('heading', { name: '数据集' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '自定义数据分析' }),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: '我的看板' })).toBeVisible();
    expect(screen.getByRole('button', { name: '新建看板' })).toBeEnabled();
    await user.click(screen.getByText('找不到以前的看板？'));
    expect(screen.getByText(/新建看板前查看「本机诊断/)).toBeVisible();
    expect(useAnalysisStore.getState().dashboards).toEqual([]);

    await user.click(screen.getByRole('combobox', { name: '从模板创建' }));

    expect(
      screen.queryByRole('option', { name: '从模板创建' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: '采购入库看板' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '隐藏 采购入库看板' }));

    expect(
      screen.getByText(
        '确定隐藏「采购入库看板」？可以随时恢复，已有看板不受影响。',
      ),
    ).toBeInTheDocument();
    expect(useAnalysisStore.getState().hiddenTemplateIds).toEqual([]);

    await user.click(screen.getByRole('button', { name: '确定' }));

    expect(
      screen.queryByRole('option', { name: '采购入库看板' }),
    ).not.toBeInTheDocument();
    expect(useAnalysisStore.getState().hiddenTemplateIds).toEqual([
      'purchase-inbound',
    ]);
    expect(
      screen.queryByRole('button', { name: '用采购入库看板创建看板' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '恢复内置模板' }));
    expect(
      screen.getByRole('button', { name: '用采购入库看板创建看板' }),
    ).toBeVisible();
    expect(useAnalysisStore.getState().dashboards).toEqual([]);
  });

  it('新建自定义看板时跳过已占用的默认名，不影响原有看板', async () => {
    const existing = { id: 'prior', name: '看板 2', filters: [], widgets: [] };
    useAnalysisStore.setState({ dashboards: [existing] });
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(screen.getByRole('button', { name: '新建看板' }));
    expect(screen.getByRole('textbox', { name: '看板名称' })).toHaveValue(
      '看板 3',
    );
    expect(useAnalysisStore.getState().dashboards).toEqual([
      existing,
      expect.objectContaining({ name: '看板 3', widgets: [] }),
    ]);
    expect(useAnalysisStore.getState().datasets).toEqual([]);
  });

  it('asks before deleting a dashboard', async () => {
    useAnalysisStore.setState({
      dashboards: [
        {
          id: 'board-1',
          name: '经营看板',
          filters: [],
          widgets: [],
        },
      ],
      datasets: [
        {
          id: 'ds-1',
          name: '采购分析',
          formId: 'PUR_PurchaseOrder',
          dimension: { field: 'FMaterialId', display: 'name' },
          series: null,
          seriesCases: [],
          measure: { field: '', display: 'value' },
          aggregation: 'count',
          columns: [],
          filters: [],
          limit: 20,
          chartType: 'bar',
          dashboardId: 'board-1',
        },
      ],
    });
    const user = userEvent.setup();
    render(<AnalysisPage />);

    await user.click(screen.getByRole('button', { name: '删除 经营看板' }));
    expect(
      screen.getByText(
        '确定删除看板「经营看板」？这块看板里的数据集也会删除。',
      ),
    ).toBeInTheDocument();
    expect(useAnalysisStore.getState().datasets).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '确定' }));

    expect(useAnalysisStore.getState().dashboards).toEqual([]);
    expect(useAnalysisStore.getState().datasets).toEqual([]);
  });

  it('exports a board and imports the file as a new board', async () => {
    const dataset = {
      id: 'ds-1',
      name: '采购分析',
      formId: 'PUR_PurchaseOrder',
      dimension: { field: 'FMaterialId', display: 'name' as const },
      series: null,
      seriesCases: [],
      measure: { field: '', display: 'value' as const },
      aggregation: 'count' as const,
      columns: [],
      filters: [],
      limit: 20,
      chartType: 'bar' as const,
      dashboardId: 'board-1',
    };
    useAnalysisStore.setState({
      dashboards: [
        {
          id: 'board-1',
          name: '经营看板',
          filters: [],
          widgets: [
            {
              id: 'w-1',
              title: '采购分析',
              datasetId: 'ds-1',
              chartType: 'bar',
              sources: [],
              layout: { x: 0, y: 0, w: 6, h: 8 },
            },
          ],
        },
      ],
      datasets: [dataset],
    });
    const downloads: { name: string; text: string }[] = [];
    const createObjectURL = URL.createObjectURL;
    const revokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:board';
    URL.revokeObjectURL = () => {};
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function clickDownload() {
      downloads.push({
        name: this.download,
        text: String(this.href),
      });
    };
    const user = userEvent.setup();
    render(<AnalysisPage />);

    await user.click(screen.getByRole('button', { name: '导出 经营看板' }));

    expect(downloads).toEqual([
      { name: '经营看板.whoosh-board.json', text: 'blob:board' },
    ]);
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    HTMLAnchorElement.prototype.click = click;

    const file = new File(
      [
        JSON.stringify({
          kind: 'whoosh-board',
          version: 1,
          name: '经营看板',
          filters: [],
          widgets: [
            {
              id: 'w-1',
              title: '采购分析',
              datasetId: 'ds-1',
              chartType: 'bar',
              sources: [],
              layout: { x: 0, y: 0, w: 6, h: 8 },
            },
          ],
          datasets: [{ ...dataset }],
        }),
      ],
      '经营看板.whoosh-board.json',
      { type: 'application/json' },
    );
    await user.upload(screen.getByLabelText('选择看板文件'), file);
    expect(
      await screen.findByRole('textbox', { name: '看板名称' }),
    ).toHaveValue('经营看板 2');
    expect(
      useAnalysisStore.getState().dashboards.map((item) => item.name),
    ).toEqual(['经营看板', '经营看板 2']);
  });

  it('asks for a unique dashboard name before creating from a template', async () => {
    useAnalysisStore.setState({
      dashboards: [
        {
          id: 'board-1',
          name: '采购入库看板',
          filters: [],
          widgets: [],
        },
      ],
    });
    const user = userEvent.setup();
    render(<AnalysisPage />);

    await user.click(screen.getByRole('combobox', { name: '从模板创建' }));
    await user.click(screen.getByRole('button', { name: '采购入库看板' }));

    const name = screen.getByRole('textbox', { name: '看板名称' });
    expect(name).toHaveValue('采购入库看板');
    expect(screen.getByText('看板名称已存在')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确定' })).toBeDisabled();

    await user.clear(name);
    await user.type(name, '本月入库');
    expect(screen.queryByText('看板名称已存在')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '确定' }));

    expect(
      useAnalysisStore.getState().dashboards.map((item) => item.name),
    ).toContain('本月入库');
  });

  it('旧版采购看板可另建新版，保留原始布局、名称和已修改的数据集', async () => {
    const old = instantiateTemplate(
      BOARD_TEMPLATES.find((t) => t.id === 'purchase-inbound')!,
      '我的历史看板',
    );
    const d = old.datasets[0];
    d.origin = { templateId: 'purchase-inbound' };
    d.aggregation = 'count';
    d.name = '自定义交期数';
    d.filters.push({ field: 'FBillNo', operator: 'contains', value: 'ZZ' });
    old.dashboard.widgets[0].layout.h = 9;
    old.dashboard.widgets[0].title = '自定义交期数';
    const before = structuredClone(old);
    const nameUsed = {
      ...old.dashboard,
      id: 'other',
      name: '我的历史看板 · 新版',
      widgets: [],
    };
    useAnalysisStore.setState({
      dashboards: [old.dashboard, nameUsed],
      datasets: old.datasets,
    });
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(screen.getByText('我的历史看板'));
    await user.click(screen.getByRole('button', { name: '从新版创建副本' }));
    expect(screen.queryByText(/旧版采购模板/)).not.toBeInTheDocument();
    const { dashboards, datasets } = useAnalysisStore.getState();
    expect(dashboards).toHaveLength(3);
    expect(dashboards.find((b) => b.id === old.dashboard.id)).toEqual(
      before.dashboard,
    );
    expect(datasets.filter((d) => d.dashboardId === old.dashboard.id)).toEqual(
      before.datasets,
    );
    const created = dashboards.find((b) => b.name === '我的历史看板 · 新版 2')!;
    expect(created.widgets).toHaveLength(14);
    const copies = datasets.filter((d) => d.dashboardId === created.id);
    expect(copies).toHaveLength(14);
    expect(
      copies.every(
        (d) =>
          d.origin?.version === 2 && !old.datasets.some((o) => o.id === d.id),
      ),
    ).toBe(true);
    expect(copies.filter((d) => d.aggregation === 'billCount')).toHaveLength(4);
    expect(screen.getByLabelText('逾期宽限')).toHaveValue('0');
    expect(screen.getByLabelText('逾期交期')).toHaveValue('all');
  });

  it('卡片可直接创建交期催办，运行时调整不改变已保存配置', async () => {
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(
      screen.getByRole('button', { name: '用采购交期催办创建看板' }),
    );
    await user.click(screen.getByRole('button', { name: '确定' }));
    const before = structuredClone(useAnalysisStore.getState().datasets);
    expect(before).toHaveLength(5);
    expect(screen.getByLabelText('逾期交期')).toHaveValue('last6Months');
    expect(screen.getByLabelText('逾期宽限')).toHaveValue('2');
    expect(screen.getByLabelText('组织范围')).toHaveValue('all');
    await user.selectOptions(screen.getByLabelText('逾期依据'), 'receive');
    await user.selectOptions(screen.getByLabelText('逾期宽限'), '0');
    await user.selectOptions(screen.getByLabelText('逾期交期'), 'all');
    expect(screen.getByLabelText('逾期依据')).toHaveValue('receive');
    expect(useAnalysisStore.getState().datasets).toEqual(before);
  });

  it('新建供应商模板后可展开和收起内置评价', async () => {
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(
      screen.getByRole('button', { name: '用供应商履约与质量创建看板' }),
    );
    await user.click(screen.getByRole('button', { name: '确定' }));
    expect(useAnalysisStore.getState().dashboards[0].review).toBe('supplier');
    await user.click(screen.getByRole('button', { name: /展开评价/ }));
    expect(
      await screen.findByRole(
        'heading',
        { name: '供应商履约与评价' },
        { timeout: 6500 },
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /收起评价/ }));
    expect(
      screen.queryByRole('heading', { name: '供应商履约与评价' }),
    ).not.toBeInTheDocument();
  }, 12000);
});
