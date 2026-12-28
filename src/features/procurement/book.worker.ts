import { parseBook } from './workbook';
self.onmessage = ({ data }: { data: { bytes: ArrayBuffer; name: string } }) => {
  try {
    self.postMessage({ sheets: parseBook(data.bytes, data.name) });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : '读取工作簿失败',
    });
  }
};
