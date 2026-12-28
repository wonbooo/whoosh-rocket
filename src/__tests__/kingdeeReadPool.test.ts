import { vi, it, expect, afterEach } from 'vitest';
import {
  pooledRead,
  readSnapshot,
  resetReads,
  freshReads,
  cancelReadQueue,
} from '@/apis/kingdee/readPool';
afterEach(() => {
  resetReads();
  vi.useRealTimers();
});
const params = [{ FormId: 'PUR_PurchaseOrder', FilterString: 'sensitive' }];
it('相同在途查询可独立取消，后续读取不会复用业务行，诊断不留筛选条件', async () => {
  const a = new AbortController(),
    b = new AbortController();
  const run = vi.fn(async () => [{ qty: 1 }]);
  const one = pooledRead('BillQuery', params, a.signal, run);
  const two = pooledRead('BillQuery', params, b.signal, run);
  a.abort();
  await expect(one).rejects.toMatchObject({ name: 'AbortError' });
  expect(await two).toEqual([{ qty: 1 }]);
  expect(run).toHaveBeenCalledTimes(1);
  await pooledRead('BillQuery', params, b.signal, run);
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(readSnapshot())).not.toContain('sensitive');
});
it('最多四个并发，取消已排队请求不发送，预检不会复用其他请求或被批量取消', async () => {
  const ctl = new AbortController();
  const run = vi.fn(async () => ['OK']);
  const requests = Array.from({ length: 6 }, (_, i) =>
    pooledRead('ExecuteBillQuery', [{ id: i }], ctl.signal, run),
  );
  const urgent = freshReads(new AbortController().signal);
  const pre = pooledRead('ExecuteBillQuery', [{ id: 1 }], urgent, run, urgent);
  expect(run).toHaveBeenCalledTimes(4);
  cancelReadQueue();
  expect(
    (await Promise.allSettled(requests)).every((r) => r.status === 'rejected'),
  ).toBe(true);
  expect(await pre).toEqual(['OK']);
  expect(run).toHaveBeenCalledTimes(5);
});
it('只短暂缓存有效字段元数据，隔离对象修改并绕过核验任务', async () => {
  const signal = new AbortController().signal,
    other = freshReads(new AbortController().signal);
  const run = vi.fn(async () => ({ Fields: [{ Key: 'FID' }] }));
  const first = await pooledRead<Awaited<ReturnType<typeof run>>>(
    'QueryBusinessInfo',
    params,
    signal,
    run,
  );
  first.Fields[0].Key = 'x';
  expect(await pooledRead('QueryBusinessInfo', params, signal, run)).toEqual({
    Fields: [{ Key: 'FID' }],
  });
  expect(run).toHaveBeenCalledTimes(1);
  await pooledRead('QueryBusinessInfo', params, other, run, other);
  expect(run).toHaveBeenCalledTimes(2);
  resetReads();
  await pooledRead('QueryBusinessInfo', params, signal, run);
  expect(run).toHaveBeenCalledTimes(3);
});
it('仅普通只读网关瞬断重试一次，写请求、拒绝和断线均不重放', async () => {
  vi.useFakeTimers();
  const signal = new AbortController().signal;
  const run = vi
    .fn()
    .mockRejectedValueOnce(Error('金蝶接口 HTTP 503'))
    .mockResolvedValueOnce([]);
  const result = pooledRead('BillQuery', params, signal, run);
  await vi.advanceTimersByTimeAsync(350);
  await result;
  expect(run).toHaveBeenCalledTimes(2);
  for (const [method, cause] of [
    ['Save', 'HTTP 503'],
    ['BillQuery', '账号无权限'],
    ['ExecuteBillQuery', '会话失效'],
  ]) {
    const task = vi.fn().mockRejectedValue(Error(cause));
    await expect(pooledRead(method, params, signal, task)).rejects.toThrow(
      cause,
    );
    expect(task).toHaveBeenCalledTimes(1);
  }
});
