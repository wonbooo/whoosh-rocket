import { styledWorkbook } from './styledWorkbook';
import type { Sheet } from './excelLayout';
self.onmessage = (event: MessageEvent<Sheet[]>) => {
  try {
    const bytes = styledWorkbook(event.data, (p) =>
      self.postMessage({ progress: p }),
    );
    self.postMessage({ bytes }, { transfer: [bytes] });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : 'Excel 文件生成失败',
    });
  }
};
