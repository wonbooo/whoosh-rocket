import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Walkthrough from '@/features/guide/Walkthrough';
import { navigation } from '@/features/office/routes';
import { pageGuide, routesWithHelp } from '@/features/guide/topics';
import { ChartView } from '@/features/analysis/ChartView';
import { ChartPicker } from '@/features/analysis/ChartPicker';
import { ChartSettings } from '@/features/analysis/ChartSettings';
import { findTheme } from '@/features/analysis/themes';
import {
  studioData,
  studioExample,
  initialMapping,
} from '@/features/analysis/studioData';
import { SheetSwitch } from '@/features/sheets/SheetSwitch';
import {
  pivotColumnWidth,
  pivotText,
  sheetConfig,
} from '@/features/sheets/sheetModel';

describe('页面使用引导与图表选择', () => {
  it('每个导航入口有专用内容，路径携带的批次号不会变成指导文字', () => {
    for (const link of navigation) {
      expect(routesWithHelp).toContain(link.to);
      const topic = pageGuide(link.to);
      expect(topic.title).toBe(link.label);
      expect(topic.steps.length).toBeGreaterThanOrEqual(2);
      for (const [title, body] of topic.steps) {
        expect(title.trim()).toBeTruthy();
        expect(body.trim()).toBeTruthy();
      }
    }
    expect(pageGuide('/batches/private-number')).toEqual(pageGuide('/batches'));
    expect(pageGuide('/work/trace/private-number')).toEqual(
      pageGuide('/work/trace'),
    );
    expect(pageGuide('/orders').steps.flat().join('')).toContain('写入');
  });
  it('方向键按步骤前后切换，输入框和模态对话框保留键盘操作', () => {
    const close = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <input aria-label="试填字段" />
        <Walkthrough path="/work/charts" close={close} />
      </MemoryRouter>,
    );
    const guide = screen.getByLabelText('分步引导');
    expect(guide).toHaveTextContent('带入业务数据');
    expect(guide).toHaveTextContent('双轴对比');
    expect(guide).toHaveTextContent('第 1 / 5 步');
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(guide).toHaveTextContent('选一个业务问题');
    expect(guide).toHaveTextContent('第 2 / 5 步');
    fireEvent.keyDown(screen.getByLabelText('试填字段'), { key: 'ArrowRight' });
    expect(guide).toHaveTextContent('第 2 / 5 步');
    fireEvent.keyDown(screen.getByRole('button', { name: '上一步' }), {
      key: 'ArrowLeft',
    });
    expect(guide).toHaveTextContent('第 1 / 5 步');
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    container.append(modal);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    modal.remove();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
  });
  it('可以从常用入口搜索完整图形列表，再按用途筛选', () => {
    const choose = vi.fn();
    render(
      <ChartPicker type="bar" theme={findTheme('paper')} choose={choose} />,
    );
    const search = screen.getByRole('textbox', { name: '搜索图表' });
    fireEvent.change(search, { target: { value: '桑基' } });
    fireEvent.click(screen.getByRole('radio', { name: '桑基图' }));
    expect(choose).toHaveBeenCalledWith('sankey');
    fireEvent.click(screen.getByRole('button', { name: /更多图表/ }));
    fireEvent.click(screen.getByRole('button', { name: '分布' }));
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: '累计分布图' })).toBeVisible();
    fireEvent.change(search, { target: { value: '无此图形' } });
    fireEvent.click(screen.getByRole('button', { name: '查看全部' }));
    expect(screen.getAllByRole('radio')).toHaveLength(54);
  });
  it('切换画笔保留配色，不显示不适用的开关', () => {
    const choose = vi.fn();
    render(
      <ChartSettings
        theme={findTheme('paper')}
        choose={choose}
        type="pie"
        look={{ palette: 'ink', finish: 'hatch' }}
      />,
    );
    expect(screen.queryByLabelText('网格线')).toBeNull();
    expect(screen.queryByLabelText('入场动画')).toBeNull();
    expect(screen.getByLabelText('数据标签')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '手绘' }));
    expect(choose).toHaveBeenCalledWith({ palette: 'ink', finish: 'sketch' });
  });
  it('跨分类重复的单据用柱状图对比，指标卡保留去重总数', () => {
    const { dataset, result } = studioData(
      studioExample,
      'pie',
      initialMapping(studioExample),
    );
    const data = {
      ...result,
      billTotal: 3,
      matched: 5,
      rows: [
        { dimension: '甲', series: { '': 3 }, value: 3 },
        { dimension: '乙', series: { '': 2 }, value: 2 },
      ],
    };
    const { rerender } = render(
      <ChartView dataset={dataset} result={data} chartType="pie" />,
    );
    expect(screen.getByText(/当前分组不能相加/)).toBeVisible();
    expect(screen.getByRole('img', { name: /柱状图/ })).toBeInTheDocument();
    rerender(<ChartView dataset={dataset} result={data} chartType="kpi" />);
    expect(screen.getByText('3 张')).toBeVisible();
  });
});
describe('S2 数据与降级显示', () => {
  it('普通明细序号跨页，重名和特殊表头不会覆盖单元格', () => {
    const config = sheetConfig({
      headers: ['物料', '物料', '__proto__', 'a.b', '标记', '缺失'],
      offset: 1500,
      rows: [['01', '02', '03', 0, false, null]],
    });
    expect(config.data).toEqual([
      {
        rowId: 1501,
        col0: '01',
        col1: '02',
        col2: '03',
        col3: 0,
        col4: '否',
        col5: '—',
      },
    ]);
    expect(config.fields.columns).toEqual([
      'rowId',
      'col0',
      'col1',
      'col2',
      'col3',
      'col4',
      'col5',
    ]);
  });
  it('透视表保留每个已计算单元格与行列索引，不重新累计百分比或同名合计行', () => {
    const config = sheetConfig({
      headers: ['维度', '到货率', '到货率'],
      rows: [
        ['合计', '20%', 0],
        ['合计', '37%', undefined],
      ],
      pivot: true,
    });
    expect(config.data).toEqual([
      { rowId: '0', colId: '1', metric: '20%' },
      { rowId: '0', colId: '2', metric: 0 },
      { rowId: '1', colId: '1', metric: '37%' },
      { rowId: '1', colId: '2', metric: '—' },
    ]);
    expect(config.fields.values).toEqual(['metric']);
  });
  it('预算使用率与普通表格保持同样的显示精度，保留原始比率、预警和缺失值', () => {
    const headers = ['供应商', '2026-09 · 预算使用率 (%)'];
    const ratio = (24900 / 25200) * 100;
    const config = sheetConfig({
      headers,
      rows: [['合计', ratio]],
      pivot: true,
    });
    expect(config.data).toEqual([{ rowId: '0', colId: '1', metric: ratio }]);
    const format = config.meta?.find(
      (meta) => meta.field === 'metric',
    )?.formatter;
    expect(format).toBe(pivotText);
    expect(format?.(ratio)).toBe('98.8095');
    expect(format?.('⚑ 102.381')).toBe('⚑ 102.381');
    expect(format?.('—')).toBe('—');
    expect(format?.(0)).toBe('0');
    expect(pivotColumnWidth(headers)).toBeGreaterThan(170);
    expect(pivotColumnWidth(['行', '数量'])).toBe(136);
    expect(pivotColumnWidth(['行', '很长的指标'.repeat(100)])).toBe(300);
  });
  it('S2 模式不创建隐藏的普通表格节点，用户仍可随时切换', () => {
    const plain = vi.fn(() => <table aria-label="替代明细表" />);
    render(
      <SheetSwitch
        model={{ headers: ['材料'], rows: [['虚构物料']] }}
        initial="s2"
      >
        {plain}
      </SheetSwitch>,
    );
    expect(plain).not.toHaveBeenCalled();
    expect(
      screen.getByRole('region', { name: 'S2 明细表' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '普通表格' }));
    expect(
      screen.getByRole('table', { name: '替代明细表' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'S2 明细表' })).toBeNull();
  });
});
