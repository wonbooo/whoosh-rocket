import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import type { Grid } from './gridFile';
export type { Grid } from './gridFile';
type Options = {
  training?: boolean;
  signal?: AbortSignal;
  progress?: (current: number, total: number) => void;
};
function createParser() {
  if (typeof Worker === 'undefined') return;
  try {
    return new Worker(new URL('./grid.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return;
  }
}
// One worker per batch. Send only one file at a time and release its ArrayBuffer immediately.
async function parse(
  worker: Worker | undefined,
  f: File,
  signal?: AbortSignal,
): Promise<Grid> {
  const bytes = await f.arrayBuffer();
  signal?.throwIfAborted();
  if (!worker) {
    const { asGrid } = await import('./gridFile');
    signal?.throwIfAborted();
    return asGrid(f.name, bytes);
  }
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
    };
    const fail = (msg: string) => {
      finish();
      reject(Error(msg));
    };
    const abort = () => fail('已取消读取');
    const timer = setTimeout(() => fail('工作表解析超时，请拆分后重试'), 45000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = () => fail('后台读取失败，请检查文件后重试');
    worker.onmessageerror = () => fail('无法读取工作表，请尝试分批导入');
    worker.onmessage = ({
      data,
    }: MessageEvent<{ grid?: Grid; error?: string }>) => {
      if (!data.grid) return fail(data.error || '工作表解析失败');
      finish();
      resolve(data.grid);
    };
    try {
      worker.postMessage({ name: f.name, bytes }, [bytes]);
    } catch (e) {
      finish();
      reject(e);
    }
  });
}
export async function readBooks(
  files: File[],
  { training = false, signal, progress }: Options = {},
) {
  if (!files.length || files.length > 30) throw new Error('请选择 1–30 份表格');
  if (
    files.some(
      (f) => !f.size || f.size > MAX_FILE_BYTES || !/[.]xlsx?$/i.test(f.name),
    )
  )
    throw new Error('仅支持非空 .xls 和 .xlsx，每份最多 16 MB');
  if (files.reduce((n, f) => n + f.size, 0) > 64 * 1024 * 1024)
    throw new Error('本次上传合计请控制在 64 MB 内');
  const result: Grid[] = [];
  let cells = 0;
  signal?.throwIfAborted();
  const worker = createParser();
  try {
    for (const f of files) {
      try {
        signal?.throwIfAborted();
        progress?.(result.length + 1, files.length);
        signal?.throwIfAborted();
        const grid = await parse(worker, f, signal);
        signal?.throwIfAborted();
        if (!training && (grid.demo || grid.title.startsWith('演练·')))
          throw Error(
            '演练文件不可导入正式资料，请在供应与履约的演练模式中打开',
          );
        cells += grid.rows.length * grid.headers.length;
        if (cells > 2000000)
          throw new Error('多表合计超过 200 万个单元格，请分批操作');
        result.push(grid);
      } catch (e) {
        signal?.throwIfAborted();
        throw new Error(
          f.name + ' · ' + (e instanceof Error ? e.message : '工作簿读取失败'),
        );
      }
    }
    return result;
  } finally {
    worker?.terminate();
  }
}
