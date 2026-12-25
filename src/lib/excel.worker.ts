import { inspectOrder } from '@/features/orders/preflight';
import { parseAftersaleQualityWorkbook } from '@/features/supplier/aftersaleQuality';
import type { ImportRequest } from './importExcel';

self.onmessage = ({ data }: MessageEvent<ImportRequest>) => {
  try {
    const result =
      data.kind === 'quality'
        ? parseAftersaleQualityWorkbook(data.bytes)
        : inspectOrder(data.kind, data.bytes, data.filename, data.digest);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : '读取 Excel 失败',
    });
  }
};
