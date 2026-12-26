import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Network from '@/features/operations/NetworkView';
import { demoBook } from '@/features/operations/demo';
import { tradeDefaults, tradeSettings } from '@/features/operations/trade';

it('展开和退出大图不重新创建图谱，保留当前选中节点和缩放', () => {
  const data = demoBook('network', '2026-12-27');
  render(<Network data={data} options={tradeDefaults} />);
  const target = screen.getByRole('region', {
    name: '采购关联网络',
  }) as HTMLDialogElement;
  const ui = within(target);
  const enlarge = ui.getByRole('button', { name: '大图' });
  const before = ui.getAllByRole('button', { name: /^聚焦供应商 / });
  expect(before.length).toBeGreaterThan(1);
  fireEvent.keyDown(before[0], { key: 'Enter' });
  expect(ui.getAllByRole('button', { name: /^聚焦供应商 / })).toHaveLength(1);
  fireEvent.click(ui.getByRole('button', { name: '放大图谱' }));
  const canvas = ui.getByRole('group', { name: /供应商、物料/ });
  expect(canvas.style.width).toBe('115%');
  // jsdom 不模拟浏览器的顶层窗口，单独替换这个元素的方法。
  target.showModal = vi.fn(() => {
    expect(target.open).toBe(false);
    target.open = true;
  });
  target.close = vi.fn(() => {
    target.open = false;
  });
  fireEvent.click(enlarge);
  expect(ui.getByRole('button', { name: '退出大图' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(target.showModal).toHaveBeenCalledTimes(1);
  fireEvent(target, new Event('cancel', { cancelable: true }));
  expect(target.close).toHaveBeenCalledTimes(1);
  expect(target.open).toBe(true);
  expect(ui.getByRole('button', { name: '大图' })).toBe(enlarge);
  expect(ui.getByRole('group', { name: /供应商、物料/ })).toBe(canvas);
  expect(ui.getByRole('button', { name: '取消聚焦' })).toBeVisible();
  fireEvent.click(ui.getByRole('button', { name: '取消聚焦' }));
  expect(ui.getAllByRole('button', { name: /^聚焦供应商 / })).toHaveLength(
    before.length,
  );
});
it('图谱导出记录实际诊断阈值，比价报表仅附上使用的参数', () => {
  const o = {
    ...tradeDefaults,
    period: 7,
    change: 11,
    quality: 97.5,
    returns: 4,
    grace: 2,
  };
  const scope = Object.fromEntries(tradeSettings('2026-12-27', o));
  expect(scope).toMatchObject({
    本期: '2026-12-21 至 2026-12-27',
    '价格偏离阈值 %': 11,
    '合格率下限 %': 97.5,
    退料次数: 4,
    逾期宽限天: 2,
  });
  expect(tradeSettings('2026-12-27', o, true)).toHaveLength(3);
});
