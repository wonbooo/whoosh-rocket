import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import { MAX_ROWS } from './model';
import type { ImportSheet } from './workbook';
async function read(file: File, signal: AbortSignal): Promise<ImportSheet[]> {
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES)
    throw new Error('文件为空或超过 16 MB');
  if (typeof Worker === 'undefined')
    return (await import('./workbook')).parseBook(bytes, file.name);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./book.worker.ts', import.meta.url), {
      type: 'module',
    });
    const timeout = setTimeout(() => fail('文件处理超时，请拆分后再试'), 45000);
    const abort = () => fail('读取已取消');
    function clear() {
      clearTimeout(timeout);
      worker.terminate();
      signal.removeEventListener('abort', abort);
    }
    function fail(msg: string) {
      clear();
      reject(new Error(msg));
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => fail('无法解析工作表，请检查文件');
    worker.onmessage = ({ data }) => {
      clear();
      if (data.error) reject(new Error(data.error));
      else resolve(data.sheets);
    };
    worker.postMessage({ name: file.name, bytes }, [bytes]);
  });
}
export async function readFiles(files: File[], signal: AbortSignal) {
  if (
    !files.length ||
    files.length > 12 ||
    files.some((f) => !/\.xlsx?$/i.test(f.name) || f.size > MAX_FILE_BYTES) ||
    files.reduce((n, f) => n + f.size, 0) > MAX_FILE_BYTES * 2
  )
    throw new Error('每批最多 12 个 .xls 或 .xlsx，单个上限 16 MB，合计 32 MB');
  const result: ImportSheet[] = [];
  let count = 0;
  for (const file of files) {
    signal.throwIfAborted();
    try {
      const sheets = await read(file, signal);
      count += sheets.reduce((n, s) => n + s.rows.length, 0);
      if (count > MAX_ROWS * 4) throw new Error('候选明细过多，请分批选择文件');
      result.push(...sheets);
    } catch (e) {
      signal.throwIfAborted();
      result.push({
        file: file.name,
        name: '',
        rows: [],
        selected: false,
        error: e instanceof Error ? e.message : '读取失败',
      });
    }
  }
  return result;
}
