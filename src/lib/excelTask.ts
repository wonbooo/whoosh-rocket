import type { Sheet } from './excelLayout';
export function estimateSize(sheets: Sheet[]) {
  return sheets.reduce(
    (sum, s) =>
      sum +
      s.rows.length *
        Math.max(1, ...s.rows.slice(0, 24).map((row) => row.length)) *
        50,
    0,
  );
}
export async function excelTask(
  sheets: Sheet[],
  signal?: AbortSignal,
  progress?: (n: number) => void,
) {
  const encode = async () => {
    const { styledWorkbook } = await import('./styledWorkbook');
    signal?.throwIfAborted();
    return styledWorkbook(sheets, progress);
  };
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined' || estimateSize(sheets) < 256 * 1024)
    return encode();
  let worker: Worker;
  try {
    worker = new Worker(new URL('./excelExport.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return encode();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      stop();
      reject(Error('已取消生成表格'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) {
        progress?.(data.progress);
        return;
      }
      stop();
      if (data.error) reject(Error(data.error));
      else resolve(data.bytes);
    };
    worker.onerror = () => {
      stop();
      reject(Error('后台生成出错，请减小报表范围后重试'));
    };
    try {
      worker.postMessage(sheets);
    } catch (e) {
      stop();
      reject(e);
    }
  });
}
