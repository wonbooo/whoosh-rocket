import { inspectDraft, type Inspection } from './risk';
import type { Draft } from './model';
export function offload(d: Draft) {
  return d.rows.length >= 400 && typeof Worker !== 'undefined';
}
export async function inspectAsync(
  args: Parameters<typeof inspectDraft>,
  signal?: AbortSignal,
): Promise<Inspection> {
  signal?.throwIfAborted();
  const [d, s, context] = args;
  if (!offload(d)) return inspectDraft(...args);
  const light = (draft: Draft) => ({ ...draft, edits: [] });
  const pool = context?.pool;
  const ctx = pool
    ? {
        ...context,
        pool: {
          demand: pool.demand,
          drafts: pool.drafts.map((v) => ({
            ...v,
            draft: light(v.draft),
            versions: [],
          })),
        },
      }
    : context;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./inspect.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return inspectDraft(...args);
  }
  return new Promise<Inspection>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => {
      stop();
      reject(Error('已取消预检'));
    };
    const timer = setTimeout(() => {
      stop();
      reject(Error('预检计算超时，请拆分大批次'));
    }, 60000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => {
      stop();
      reject(Error('后台预检失败，请重试'));
    };
    try {
      worker.postMessage([light(d), s, ctx]);
    } catch (e) {
      stop();
      reject(e);
    }
  });
}
