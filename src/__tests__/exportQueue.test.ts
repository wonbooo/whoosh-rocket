import { Blob as NativeBlob } from 'node:buffer';
import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import {
  exportHistory,
  clearExports,
  cancelExport,
  retryExport,
} from '@/lib/exportQueue';
import { saveFile } from '@/lib/saveFile';
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@/apis/kingdee/transport', () => ({ isTauriRuntime: () => true }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
beforeEach(() => {
  vi.stubGlobal('Blob', NativeBlob);
  invoke.mockReset();
});
afterEach(() => {
  clearExports();
  vi.unstubAllGlobals();
});
it('串行打开保存窗口，取消排队后不再读取数据', async () => {
  let finish!: (s: string) => void;
  invoke.mockImplementation(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
  );
  const running = saveFile('a.xlsx', new Blob(['1']));
  const fn = vi.fn(async () => new Blob(['2']));
  const queued = saveFile('b.xlsx', fn);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  const [b, a] = exportHistory();
  expect(a.state).toBe('等待保存');
  expect(b.state).toBe('排队中');
  cancelExport(b.id);
  expect(await queued).toBe(false);
  finish('C:/新目录/修改.xlsx');
  expect(await running).toBe(true);
  expect(exportHistory()[1]).toMatchObject({
    state: '已保存',
    path: 'C:/新目录/修改.xlsx',
    percent: 100,
  });
  expect(fn).not.toHaveBeenCalled();
});
it('生成中可取消，旧任务即使返回也不触发写文件', async () => {
  let finish!: (s: Blob) => void;
  const working = saveFile('a.xlsx', async (_, report) => {
    report(45);
    return new Promise<Blob>((resolve) => {
      finish = resolve;
    });
  });
  await vi.waitFor(() => expect(exportHistory()[0].percent).toBe(45));
  cancelExport(exportHistory()[0].id);
  finish(new Blob(['3']));
  expect(await working).toBe(false);
  expect(invoke).not.toHaveBeenCalled();
  expect(exportHistory()[0].state).toBe('已取消');
});
it('失败保留原因并可重试一次，敏感文件不保留重试副本', async () => {
  invoke
    .mockRejectedValueOnce('被占用')
    .mockResolvedValueOnce('a.xlsx')
    .mockRejectedValueOnce('拒绝访问');
  expect(await saveFile('a.xlsx', new Blob(['1']))).toBe(false);
  const task = exportHistory()[0];
  expect(task).toMatchObject({ retry: true, reason: '被占用' });
  expect(await retryExport(task.id)).toBe(true);
  expect(await retryExport(task.id)).toBe(false);
  await saveFile('a.wrbackup', new Blob(['1']));
  expect(exportHistory()[0].retry).toBe(false);
});
it('切换连接清理界面、旧会话的等待任务和重试能力', async () => {
  let finish!: (s: string) => void;
  invoke.mockImplementation(
    () =>
      new Promise<string>((r) => {
        finish = r;
      }),
  );
  const first = saveFile('a.xlsx', new Blob(['1'])),
    second = saveFile('b.xlsx', new Blob(['2']));
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  useKingdeeStore.setState((s) => ({ generation: s.generation + 1 }));
  finish('a.xlsx');
  expect(await first).toBe(false);
  expect(await second).toBe(false);
  expect(exportHistory()).toEqual([]);
  expect(invoke).toHaveBeenCalledTimes(1);
});
