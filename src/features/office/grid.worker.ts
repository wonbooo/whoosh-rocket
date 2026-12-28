import { asGrid } from './gridFile';
self.onmessage = ({
  data,
}: MessageEvent<{ name: string; bytes: ArrayBuffer }>) => {
  try {
    self.postMessage({ grid: asGrid(data.name, data.bytes) });
  } catch (err) {
    self.postMessage({
      error: err instanceof Error ? err.message : '工作簿读取失败',
    });
  }
};
