import type { OrderKind, OrderImport } from '@/features/orders/types';
import type { AftersaleUpload } from '@/features/supplier/aftersaleQuality';
import { MAX_FILE_BYTES } from './excelLimits';

export interface ImportRequest {
  kind: OrderKind | 'quality';
  filename: string;
  digest: string;
  bytes: ArrayBuffer;
}
function read(file: File, signal: AbortSignal): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    reader.onloadend = () => signal.removeEventListener('abort', abort);
    reader.onabort = () => reject(new Error('已取消读取'));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    signal.addEventListener('abort', abort, { once: true });
    reader.readAsArrayBuffer(file);
  });
}
export function importExcel(
  kind: 'quality',
  file: File,
  signal: AbortSignal,
): Promise<AftersaleUpload>;
export function importExcel(
  kind: OrderKind,
  file: File,
  signal: AbortSignal,
): Promise<OrderImport>;
export async function importExcel(
  kind: ImportRequest['kind'],
  file: File,
  signal: AbortSignal,
): Promise<AftersaleUpload | OrderImport> {
  signal.throwIfAborted();
  if (!/\.xlsx?$/i.test(file.name))
    throw new Error('请选择 .xls 或 .xlsx 文件');
  if (file.size > MAX_FILE_BYTES)
    throw new Error('文件超过 16 MB，请拆分后上传。');
  const bytes = await read(file, signal);
  signal.throwIfAborted();
  if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES)
    throw new Error('文件为空或超过 16 MB');
  let digest = '';
  if (kind !== 'quality' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    digest = Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  }
  signal.throwIfAborted();
  if (typeof Worker === 'undefined') {
    if (kind === 'quality')
      return (
        await import('@/features/supplier/aftersaleQuality')
      ).parseAftersaleQualityWorkbook(bytes);
    return (await import('@/features/orders/preflight')).inspectOrder(
      kind,
      bytes,
      file.name,
      digest,
    );
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./excel.worker.ts', import.meta.url), {
      type: 'module',
    });
    const timeout = setTimeout(
      () => fail('工作表读取超时，请拆分后重试'),
      45000,
    );
    function close() {
      clearTimeout(timeout);
      worker.terminate();
      signal.removeEventListener('abort', abort);
    }
    function fail(reason: string) {
      close();
      reject(new Error(reason));
    }
    function abort() {
      fail('已取消读取');
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => fail('无法读取工作表，请检查格式和文件大小');
    worker.onmessage = ({ data }) => {
      if (data.error) fail(data.error);
      else {
        close();
        resolve(data.result);
      }
    };
    worker.postMessage(
      { kind, filename: file.name, bytes, digest } satisfies ImportRequest,
      [bytes],
    );
  });
}
