import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import GuidePage from '@/features/guide/GuidePage';
import HomeWelcome from '@/features/guide/HomeWelcome';
import Walkthrough from '@/features/guide/Walkthrough';
import { GuideEntry } from '@/features/guide/GuideEntry';
import {
  lessons,
  markStep,
  progressKey,
  readProgress,
  hideWelcome,
} from '@/features/guide/course';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});
function Destination() {
  const { pathname, state } = useLocation();
  return (
    <p>
      {pathname} {String(state?.startGuide)} {state?.orderEntry}
    </p>
  );
}
const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const visit = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<HomeWelcome />} />
        <Route path="/work/guide/:id?" element={<GuidePage />} />
        <Route path="*" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );

describe('入门体验', () => {
  it('没有连接即可练习，下次从通过的步骤继续，不记录输入或调用服务', async () => {
    const network = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected request'));
    vi.mocked(invoke).mockClear();
    visit('/');
    fireEvent.click(link('开始练习 · 3 分钟'));
    const amount = await screen.findByLabelText('现在能用');
    expect(screen.getByRole('button', { name: /填草稿/ })).toBeDisabled();
    fireEvent.change(amount, { target: { value: '12' } });
    fireEvent.click(button('核对可用量'));
    expect(screen.getByRole('alert')).toHaveTextContent('12 个里有 4 个');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(readProgress().steps).toEqual({});
    fireEvent.click(button('看看怎么做'));
    expect(screen.getByRole('status')).toHaveTextContent('12');
    fireEvent.change(amount, { target: { value: '８' } });
    fireEvent.submit(amount.closest('form')!);
    expect(amount).toBeDisabled();
    expect(screen.getByText('这一步完成了')).toBeInTheDocument();
    fireEvent.click(button('下一步 · 算缺口'));
    fireEvent.change(screen.getByLabelText('这次采购'), {
      target: { value: '999999' },
    });
    fireEvent.click(link('暂停并回工作台'));
    expect(JSON.parse(localStorage.getItem(progressKey)!)).toEqual({
      recent: 'order',
      steps: { order: 1 },
    });
    fireEvent.click(link('继续练习'));
    expect(await screen.findByLabelText('这次采购')).toHaveValue('');
    expect(network).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
  it('完成课程后要手动选择去实际页面，复习不抹去已通过的记录', async () => {
    const l = lessons[1];
    markStep(l, 1);
    markStep(l, 2);
    visit('/work/guide/excel');
    fireEvent.change(await screen.findByLabelText('第 2 行 · 杯盖数量'), {
      target: { value: '6' },
    });
    fireEvent.submit(
      screen.getByLabelText('第 2 行 · 杯盖数量').closest('form')!,
    );
    fireEvent.click(button('查看本课小结'));
    expect(screen.getByText(/练习数据不会带过去/)).toBeInTheDocument();
    fireEvent.click(button('再练一次'));
    expect(readProgress().steps.excel).toBe(3);
    fireEvent.click(link('暂停并回工作台'));
    expect(link('开始下一课')).toBeInTheDocument();
  });
  it('首页提示能恢复，清空练习必须确认且不影响其他记录', () => {
    hideWelcome(true);
    markStep(lessons[0], 1);
    localStorage.setItem('keep', 'preserve');
    visit('/work/guide');
    fireEvent.click(button('恢复首页新手提示'));
    expect(button('收起首页新手提示')).toBeInTheDocument();
    fireEvent.click(button('重置学习进度'));
    fireEvent.click(button('取消'));
    expect(readProgress().steps.order).toBe(1);
    fireEvent.click(button('重置学习进度'));
    fireEvent.click(button('确认清空练习进度'));
    expect(readProgress().steps).toEqual({});
    expect(localStorage.getItem('keep')).toBe('preserve');
    expect(screen.queryByRole('button', { name: '重置学习进度' })).toBeNull();
  });
  it('其他窗口的进度可见，损坏的进度不阻断首页', () => {
    visit('/');
    act(() => {
      localStorage.setItem(
        progressKey,
        JSON.stringify({ steps: { chart: 2 }, recent: 'chart' }),
      );
      window.dispatchEvent(new StorageEvent('storage', { key: progressKey }));
    });
    expect(link('继续练习')).toHaveAttribute('href', '/work/guide/chart');
    act(() => {
      localStorage.setItem(progressKey, 'bad');
      window.dispatchEvent(new StorageEvent('storage', { key: progressKey }));
    });
    expect(link('开始练习 · 3 分钟')).toBeInTheDocument();
  });
  it('从实际问题进入，搜索其他任务后只打开正确的录入方式，不自动导入', () => {
    visit('/work/guide/problems?help=download');
    expect(
      screen.getByText('下载了模板，文件去哪了？').closest('details'),
    ).toHaveAttribute('open');
    const q = screen.getByRole('textbox');
    fireEvent.change(q, { target: { value: '不存在的内容 88756' } });
    expect(screen.getByText('没找到对应的内容')).toBeInTheDocument();
    fireEvent.change(q, { target: { value: '回执是什么意思' } });
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(
      '名词解释',
    );
    fireEvent.change(q, { target: { value: '怎么下单' } });
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(
      '模拟练习',
    );
    fireEvent.click(link('按任务找功能'));
    fireEvent.click(button('需要连接'));
    expect(screen.queryByText('我有一份 Excel 要下单')).toBeNull();
    fireEvent.click(button('全部'));
    const card = screen.getByText('我有一份 Excel 要下单').closest('article')!;
    expect(
      within(card).getByRole('link', { name: '先模拟练习' }),
    ).toHaveAttribute('href', '/work/guide/excel');
    fireEvent.click(within(card).getByRole('link', { name: '打开并看引导' }));
    expect(screen.getByText('/orders true excel')).toBeInTheDocument();
  });
  it('其他窗口重置时同步退回可练习的第一题', async () => {
    markStep(lessons[0], 1);
    visit('/work/guide/order');
    expect(await screen.findByLabelText('这次采购')).toBeInTheDocument();
    act(() => {
      localStorage.setItem(progressKey, JSON.stringify({ steps: {} }));
      window.dispatchEvent(new StorageEvent('storage', { key: progressKey }));
    });
    expect(await screen.findByLabelText('现在能用')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /填草稿/ })).toBeDisabled();
  });
  it('使用指南只接受固定帮助主题，用户路径不插入搜索文字', () => {
    visit('/work/guide/terms?help=private-sample-number');
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.queryByText(/private-sample-number/)).toBeNull();
  });
});

describe('就地帮助', () => {
  it('分步提示随录入模式和业务阶段变化，只高亮，保留未提交内容', async () => {
    const rect = new DOMRect(250, 240, 110, 35);
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([
      rect,
    ] as unknown as DOMRectList);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      rect,
    );
    const action = vi.fn(),
      close = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <main data-testid="root">
          <section data-help-screen="order-0" data-help-detail="manual">
            <input
              data-guide="order-scene"
              aria-label="草稿名称"
              defaultValue="本机输入"
            />
            <div data-guide="order-modes" />
            <button data-guide="order-template" onClick={action}>
              下载模板与示例
            </button>
            <select data-guide="risk-level" aria-label="风险筛选" />
          </section>
        </main>
        <Walkthrough path="/orders" close={close} />
      </MemoryRouter>,
    );
    const stage = screen.getByTestId('root').querySelector('section')!;
    const input = screen.getByLabelText('草稿名称');
    expect(input).toHaveClass('wo-guide-focus');
    fireEvent.click(button('下一步'));
    expect(input).not.toHaveClass('wo-guide-focus');
    stage.dataset.helpDetail = 'excel';
    await screen.findByText('先保存当前场景的模板');
    expect(button('下载模板与示例')).toHaveClass('wo-guide-focus');
    fireEvent.click(button('定位'));
    fireEvent.click(button('查名词'));
    expect(button('下载模板与示例')).not.toHaveClass('wo-guide-focus');
    const search = screen.getByRole('textbox', { name: /搜名词/ });
    fireEvent.change(search, { target: { value: '什么是回执' } });
    fireEvent.keyDown(search, { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { name: '回执' })).toBeInTheDocument();
    expect(input).toHaveValue('本机输入');
    fireEvent.click(button('遇到问题'));
    fireEvent.click(button('断网'));
    expect(screen.getByText('不要重复点创建或另建相同的批次。')).toBeVisible();
    fireEvent.click(button('跟着做'));
    fireEvent.click(button('收起引导'));
    expect(document.querySelector('.wo-guide-focus')).toBeNull();
    stage.dataset.helpScreen = 'order-2';
    await waitFor(() => expect(button('继续引导')).toBeInTheDocument());
    fireEvent.click(button('继续引导'));
    expect(await screen.findByText('先看红色的阻止项')).toBeInTheDocument();
    expect(screen.getByLabelText('风险筛选')).toHaveClass('wo-guide-focus');
    expect(action).not.toHaveBeenCalled();
    unmount();
    expect(input).not.toHaveClass('wo-guide-focus');
  });
  it('F1、主动打开、最小化和退出，输入框和弹窗保留按键', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <GuideEntry />
        <main>
          <input aria-label="编辑中" />
        </main>
      </MemoryRouter>,
    );
    const toggle = () => fireEvent.keyDown(window, { key: 'F1' });
    toggle();
    await screen.findByLabelText('分步引导');
    fireEvent.click(button('收起引导'));
    act(() => {
      window.dispatchEvent(new Event('whoosh-guide-open'));
    });
    expect(button('跟着做')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('编辑中'), { key: 'Escape' });
    expect(button('本页引导')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(button('本页引导')).toHaveAttribute('aria-expanded', 'false');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    container.append(dialog);
    toggle();
    expect(screen.queryByLabelText('分步引导')).toBeNull();
    dialog.remove();
    toggle();
    await screen.findByLabelText('分步引导');
    toggle();
    expect(screen.queryByLabelText('分步引导')).toBeNull();
  });
});
