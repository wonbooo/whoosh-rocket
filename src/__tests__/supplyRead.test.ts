import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { readPurchases, readStock } from '@/features/procurement/read';
import { currentWorkspace } from '@/features/procurement/workspace';
import { emptyWorkspace, shift } from '@/features/procurement/model';
import { collectOrders, collectStock } from '@/features/supply/connect';
import { metrics } from '@/features/supply/metrics';
import { tracking } from '@/features/supply/business';
import { blank, entry } from '@/features/supply/records';
import { rehearsal } from '@/features/supply/demo';
import type { Desk } from '@/features/supply/context';
import { day, due, order, settings } from './procurementFixtures';
vi.mock('@/features/procurement/read', async (original) => ({
  ...(await original<typeof import('@/features/procurement/read')>()),
  readPurchases: vi.fn(),
  readStock: vi.fn(),
}));
vi.mock('@/features/procurement/workspace', () => ({
  currentWorkspace: vi.fn(),
}));
const source = order({
  owner: 'OWNER',
  receiveOrg: '28',
  date: day,
  amount: 49.81,
});
const context = () =>
  ({
    online: true,
    org: '28',
    demo: false,
    day,
    actor: '模拟采购员',
    data: blank().data,
  }) as Desk;
const signal = new AbortController().signal;
beforeEach(() => {
  useKingdeeStore.getState().setSession('test-session', '模拟采购员', 28);
  vi.mocked(currentWorkspace).mockResolvedValue({
    ...emptyWorkspace(),
    settings: settings(),
  });
  vi.mocked(readPurchases).mockResolvedValue([source]);
});
afterEach(() => {
  vi.resetAllMocks();
  useKingdeeStore.getState().clearSession();
});
it('只核对指定采购单号，同时保留原交期、最新系统交期和原分录金额', async () => {
  const c = context();
  const [first] = await collectOrders(c, [source.ref], signal);
  expect(first).toMatchObject({
    currency: 'CNY',
    org: '28',
    warehouse: 'W01',
    billAmount: 49.81,
    systemDue: due,
    due,
  });
  c.data.orders.push(first);
  const newDue = shift(due, 4);
  vi.mocked(readPurchases).mockResolvedValueOnce([{ ...source, due: newDue }]);
  const next = await collectOrders(c, [source.ref], signal);
  expect(next[0]).toMatchObject({ id: first.id, due, systemDue: newDue });
  expect(first.systemDue).toBe(due);
  const b = { ...blank(), data: { ...c.data, orders: next } };
  expect(tracking(b, day)[0]).toMatchObject({
    due: newDue,
    difference: 4,
    risk: '已延期',
  });
  const results = metrics(b, {
    month: day.slice(0, 7),
    org: '28',
    currency: 'CNY',
  });
  expect(results.find((v) => v.name === '原单分录价税合计')?.amount).toBe(
    49.81,
  );
  expect(results.find((v) => v.name === '采购下单金额')?.amount).toBe(50);
});
it('缺少分录、跨货主与计价单位不同均不覆盖原资料，演练不会触发接口', async () => {
  const c = context();
  const read = () => collectOrders(c, [source.ref], signal);
  c.demo = true;
  await expect(read()).rejects.toThrow();
  expect(readPurchases).not.toHaveBeenCalled();
  c.demo = false;
  const [before] = await read();
  c.data.orders = [before, { ...before, line: 'missing', id: 'missing' }];
  await expect(read()).rejects.toThrow('未返回');
  c.data.orders = [before];
  for (const patch of [
    { owner: 'B' },
    { priceUnit: 'BOX' },
    { receiveOrg: '30' },
    { org: '123' },
    { ref: 'PO-OTHER' },
  ]) {
    vi.mocked(readPurchases).mockResolvedValueOnce([{ ...source, ...patch }]);
    await expect(read()).rejects.toThrow();
  }
  expect(c.data.orders).toEqual([before]);
});
it('只读核对库存必须同组织、同仓、同货主且对应唯一，成功后须重新确认在途覆盖期', async () => {
  const c = context(),
    v = entry('stock', { ...rehearsal(day).data.stock[0], org: '28' }, '模拟');
  c.data.stock = [v];
  const row = {
    id: '100',
    unit: v.unit,
    org: v.org,
    owner: v.owner,
    warehouse: v.warehouse,
    material: v.item,
    spec: v.spec,
    qty: 50,
    locked: 10,
    available: 40,
    state: v.state,
  };
  const read = () => collectStock(c, [v.item], signal);
  for (const set of [
    [],
    [row, row],
    [{ ...row, owner: 'B' }],
    [{ ...row, org: '21' }],
  ]) {
    vi.mocked(readStock).mockResolvedValueOnce(set);
    await expect(read()).rejects.toThrow();
  }
  vi.mocked(readStock).mockResolvedValueOnce([row]);
  expect((await read())[0]).toMatchObject({
    id: v.id,
    qty: 50,
    horizon: '',
    free: 40,
    locked: 10,
  });
  expect(v.horizon).toBeTruthy();
});
