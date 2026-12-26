import { afterEach, expect, it, vi } from 'vitest';
import { render as mountPlot, screen, waitFor } from '@testing-library/react';
import { ChartCanvas } from '@/features/analysis/ChartCanvas';
import { G2Plot } from '@/features/analysis/G2Plot';
import { defaultChartStyle } from '@/features/analysis/chartStyles';

const calls = {
  render: vi.fn(),
  destroy: vi.fn(),
  resize: vi.fn(),
};
vi.mock('@antv/g2', () => ({
  Chart: class {
    mount: HTMLElement;
    constructor({ container }: { container: HTMLElement }) {
      this.mount = container;
      this.mount.style.position = 'relative';
      this.mount.appendChild(document.createElement('canvas'));
    }
    on() {}
    options() {}
    render = calls.render;
    changeSize = calls.resize;
    destroy() {
      this.mount.replaceChildren();
      calls.destroy();
    }
  },
}));

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('快速切图时旧绘制不能清空新画布，连续调整尺寸复用同一个实例', async () => {
  let width = 520;
  let observer: () => void = () => {};
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      return this.style.position === 'relative' && !this.childElementCount
        ? 0
        : 280;
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
    () => width,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observer = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  let done!: () => void;
  calls.render
    .mockReturnValueOnce(
      new Promise<void>((resolve) => {
        done = resolve;
      }),
    )
    .mockResolvedValue(undefined);
  const props = {
    rows: [{ dimension: '甲', series: { '': 4 }, value: 4 }],
    split: false,
    dark: false,
    legend: '件',
    seed: 'test',
    look: defaultChartStyle,
  };
  const { rerender, unmount } = mountPlot(<G2Plot type="bar" {...props} />);
  await waitFor(() => expect(calls.render).toHaveBeenCalledTimes(1));
  const outer = screen.getByRole('img');
  const old = outer.querySelector('canvas');
  expect(old).toBeInTheDocument();
  expect(outer.style.position).toBe('');
  rerender(<G2Plot type="line" {...props} />);
  await waitFor(() =>
    expect(outer.parentElement).toHaveAttribute('data-chart-state', 'ready'),
  );
  expect(old).not.toBeInTheDocument();
  expect(calls.render).toHaveBeenCalledTimes(2);
  done();
  await waitFor(() => expect(calls.destroy).toHaveBeenCalledTimes(1));
  const current = outer.querySelector('canvas');
  expect(current).toBeInTheDocument();
  width = 610;
  observer();
  width = 620;
  observer();
  observer();
  await waitFor(() => expect(calls.resize).toHaveBeenCalledWith(620, 280));
  expect(calls.resize).toHaveBeenCalledTimes(1);
  expect(current).toBeInTheDocument();
  unmount();
  expect(calls.destroy).toHaveBeenCalledTimes(2);
});

it('筛选后从空数据恢复绘制，清空时释放画布和旧的交互回调', async () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const setup = vi.fn();
  const canvas = (empty: boolean) => (
    <ChartCanvas label="到货趋势" empty={empty} setup={setup} />
  );
  const { rerender, unmount } = mountPlot(canvas(true));
  expect(screen.getByText('暂无可绘图数据')).toBeVisible();
  expect(setup).not.toHaveBeenCalled();
  rerender(canvas(false));
  await waitFor(() => expect(setup).toHaveBeenCalledOnce());
  const isActive = setup.mock.calls[0][2];
  expect(isActive()).toBe(true);
  rerender(canvas(true));
  expect(isActive()).toBe(false);
  expect(calls.destroy).toHaveBeenCalledOnce();
  expect(screen.getByRole('img').querySelector('canvas')).toBeNull();
  rerender(canvas(false));
  await waitFor(() => expect(setup).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('img').querySelectorAll('canvas')).toHaveLength(1);
  unmount();
  expect(calls.destroy).toHaveBeenCalledTimes(2);
});
