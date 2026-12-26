import { afterEach, describe, expect, it, vi } from 'vitest';
import capture from 'html2canvas';
import { snapshot, canvasPdf } from '@/features/office/files';
import { saveFile } from '@/lib/saveFile';

vi.mock('html2canvas', () => ({ default: vi.fn() }));
vi.mock('@/lib/saveFile', () => ({ saveFile: vi.fn(async () => true) }));

describe('混色主题导出', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });
  it('转换导出副本的图标描边和页面底色，原画面保持不变', async () => {
    const target = document.createElement('section');
    target.innerHTML = '<svg><path /></svg>';
    const clone = target.cloneNode(true) as HTMLElement;
    const path = clone.querySelector('path')!;
    const frame = document.implementation.createHTMLDocument();
    frame.body.append(clone);
    const pixels = vi.fn(() => ({
      data: new Uint8ClampedArray([19, 54, 91, 255]),
    }));
    vi.spyOn(frame, 'createElement').mockImplementation((tag) => {
      const node = document.createElement(tag);
      if (node instanceof HTMLCanvasElement)
        Object.defineProperty(node, 'getContext', {
          value: () => ({
            clearRect() {},
            fillRect() {},
            getImageData: pixels,
          }),
        });
      return node;
    });
    Object.defineProperty(frame, 'defaultView', {
      value: {
        getComputedStyle: (node: Element) => ({
          getPropertyValue: (key: string) =>
            (node === path && key === '-webkit-text-stroke-color') ||
            (node === frame.body && key === 'background-color')
              ? 'color(srgb .075 .212 .357)'
              : '',
        }),
      },
    });
    vi.mocked(capture).mockImplementationOnce(async (_, options) => {
      options?.onclone?.(frame, clone);
      const canvas = document.createElement('canvas');
      canvas.toBlob = (done) => done(new Blob(['test']));
      return canvas;
    });
    expect(await snapshot('图表示例', target, 'png')).toBe(true);
    expect(saveFile).toHaveBeenCalledOnce();
    expect(
      path.style
        .getPropertyValue('-webkit-text-stroke-color')
        .replaceAll(' ', ''),
    ).toMatch(/^rgba?\(19,54,91(,1)?\)$/);
    expect(frame.body.style.backgroundColor.replaceAll(' ', '')).toMatch(
      /^rgba?\(19,54,91(,1)?\)$/,
    );
    expect(pixels).toHaveBeenCalledTimes(1);
    expect(target.querySelector('path')?.hasAttribute('style')).toBe(false);
  });
  it.each([
    [800, 1],
    [875, 1],
    [900, 2],
    [1600, 2],
    [1700, 3],
  ])(
    'PDF 处理 %i 像素画面，保留全部内容且避免短尾页',
    async (height, pages) => {
      const view = document.createElement('canvas');
      view.width = 551;
      view.height = height;
      const segments: number[] = [];
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        function (this: HTMLCanvasElement) {
          const h = this.height;
          return {
            drawImage: (_img: HTMLCanvasElement, _x: number, y: number) => {
              expect(Math.abs(y)).toBe(segments.reduce((n, v) => n + v, 0));
              segments.push(h);
            },
          } as unknown as CanvasRenderingContext2D;
        },
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
        (done) => done(new Blob(['jpeg'])),
      );
      const pdf = await canvasPdf(view);
      expect(pdf.type).toBe('application/pdf');
      expect(segments.length).toBe(pages);
      expect(segments.reduce((n, v) => n + v, 0)).toBe(height);
    },
  );
  it.each(['loading', 'failed'])(
    '图表尚未正确绘制时拦截 %s 状态的 PDF',
    async (state) => {
      const target = document.createElement('div');
      target.innerHTML = '<div data-chart-state="' + state + '"></div>';
      await expect(snapshot('示例', target, 'pdf')).rejects.toThrow('图表');
      expect(capture).not.toHaveBeenCalled();
      expect(saveFile).not.toHaveBeenCalled();
    },
  );
});
