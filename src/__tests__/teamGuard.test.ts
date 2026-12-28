import { webcrypto } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { kingdeeApi } from '@/apis/kingdee/api';
import { useErpAccess } from '@/apis/kingdee/access';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { createRecord } from '@/lib/persistedRecord';
import { inspectOrderSheet } from '@/features/orders/preflight';
import { freezeBatch, canRun } from '@/features/orders/batches';
import { executeBatch } from '@/features/orders/operations';
import {
  connectTeam,
  disconnectTeam,
  teamEndpoint,
  teamScope,
  sendTeam,
  useTeam,
} from '@/features/team/client';
import {
  operationFingerprint,
  orderGuard,
  setProtection,
} from '@/features/team/orderGuard';

vi.mock('@/apis/kingdee/api', () => ({
  kingdeeApi: { saveBill: vi.fn(), viewBill: vi.fn() },
}));
const endpoint = 'http://127.0.0.1:9850';
const key = 'wr_' + 'b'.repeat(64);
function order() {
  const input = inspectOrderSheet(
    'packaging',
    XLSX.utils.aoa_to_sheet([
      [
        '供应商',
        '采购员',
        '货主',
        '物料编码',
        '收货仓库',
        '申请数量',
        '货主',
        '预计入库时间',
        '保管者',
        '单位',
      ],
      ['MOCK-S101', 'KK', 'H', 'M1', 'W', 10, 'H', '2027-01-01', '', '件'],
      ['MOCK-S101', 'KK', 'H', 'M2', 'W', 20, 'H', '2027-01-01', '', '件'],
    ]),
  );
  return freezeBatch(input, new Set(input.lines.map((l) => l.id)));
}
const post = (b: ReturnType<typeof order>) =>
  executeBatch(b, 'create', [b.items[0].id], true);
const outcome = {
  Result: {
    ResponseStatus: {
      IsSuccess: true,
      SuccessEntitys: [{ Number: 'SIM-2', Id: 1 }],
    },
  },
};
const login = (user = 'buyer', org = 1) => {
  useKingdeeStore.setState({
    acctName: 'sample',
    username: user,
    serverUrl: 'https://books.example/',
  });
  useKingdeeStore.getState().setSession('private-test-id', user, org);
};
type Mode = 'ok' | 'reject' | 'uncertain' | 'broken' | 'viewer';
function mock(mode: Mode = 'ok') {
  const calls: Array<Record<string, string>> = [];
  const space = crypto.randomUUID(),
    id = crypto.randomUUID();
  const send = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe(endpoint + '/api/team/v1');
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
    });
    const p = JSON.parse(String(init.body));
    calls.push(p);
    const result = (data: unknown, ok = true) =>
      Response.json(ok ? { ok, data } : { ok, error: data }, {
        status: ok ? 200 : 409,
      });
    if (p.operation === 'state')
      return result({
        space,
        me: {
          id,
          team: '模拟团队',
          role: mode === 'viewer' ? 'viewer' : 'member',
          name: 'operator',
        },
        members: [],
        revision: 1,
        tasks: [],
        summary: [],
        boards: [],
        locks: [],
        page: 0,
        count: 0,
        pageSize: 100,
        lockCount: 0,
        lockPage: 0,
      });
    expect(p.space).toBe(space);
    if (p.operation === 'reserve') {
      if (mode === 'reject') return result('重复申请', false);
      if (mode === 'uncertain')
        return result({ attempt: crypto.randomUUID(), status: 'held' });
      return result({ attempt: p.attempt, status: 'held' });
    }
    if (p.operation === 'finish' && mode !== 'broken')
      return result({ status: p.status, attempt: p.attempt });
    throw new Error('模拟连接中断');
  });
  vi.stubGlobal('fetch', send);
  return { calls, space };
}
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  localStorage.clear();
  vi.resetAllMocks();
  useErpAccess.setState({ locked: false, busy: false, error: '' });
  login();
});
afterEach(() => {
  disconnectTeam();
  useErpAccess.setState({ locked: false, busy: false, error: '' });
  vi.unstubAllGlobals();
});
describe('团队防重与本机发单的顺序', () => {
  it('不同用户共享团队组织范围，保护选择按身份隔离，断开后不会自动取消保护', async () => {
    const { space } = mock();
    const initial = await teamScope();
    await connectTeam(endpoint, key);
    await setProtection(true);
    expect((await orderGuard())?.space).toBe(space);
    expect(JSON.stringify(localStorage)).not.toContain(key);
    login('coworker');
    expect(useTeam.getState().data).toBeUndefined();
    await expect(sendTeam('state')).rejects.toThrow('连接');
    expect(await teamScope()).toBe(initial);
    expect(await orderGuard()).toBeUndefined();
    login('buyer', 2);
    expect(await teamScope()).not.toBe(initial);
    login();
    await expect(post(order())).rejects.toThrow('原团队');
    expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
    await connectTeam(endpoint, key);
    await setProtection(false);
    expect(await orderGuard()).toBeUndefined();
  });
  it('服务迁移或团队名称变化不自动覆盖原防重设置', async () => {
    mock();
    await connectTeam(endpoint, key);
    await setProtection(true);
    const data = useTeam.getState().data!;
    useTeam.setState({ endpoint: 'https://new.example' });
    await expect(setProtection(false)).rejects.toThrow('原团队');
    useTeam.setState({
      endpoint,
      data: { ...data, me: { ...data.me, team: '另一团队' } },
    });
    await expect(setProtection(true)).rejects.toThrow('原团队');
    expect(await orderGuard()).toMatchObject({ endpoint, team: '模拟团队' });
    expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  });
  it('业务摘要忽略行顺序和本地编号，数量、交期、原单与动作各自独立', async () => {
    const a = order(),
      b = order();
    const first = a.items[0],
      second = b.items[0];
    expect(first.lines).toHaveLength(2);
    second.lines.reverse();
    const hash = await operationFingerprint(a, first, 'create');
    expect(await operationFingerprint(b, second, 'create')).toBe(hash);
    second.lines[0].qty++;
    expect(await operationFingerprint(b, second, 'create')).not.toBe(hash);
    second.lines[0].qty--;
    Object.assign(second.lines[0], { expectInDate: '2027-02-16' });
    expect(await operationFingerprint(b, second, 'create')).not.toBe(hash);
    await expect(operationFingerprint(a, first, 'submit')).rejects.toThrow(
      '原单号',
    );
    first.bills = [
      { key: '1', supplier: 'Mock', billId: '1', billNo: 'SIM-1' },
    ];
    const current = await operationFingerprint(a, first, 'submit');
    expect(await operationFingerprint(a, first, 'audit')).not.toBe(current);
    first.bills[0].billNo = 'SIM-2';
    expect(await operationFingerprint(a, first, 'submit')).not.toBe(current);
  });
  it.each(['reject', 'uncertain'] as const)(
    '占用被拒绝或编号不匹配时应用不会发单 %s',
    async (mode) => {
      const { calls } = mock(mode);
      await connectTeam(endpoint, key);
      await setProtection(true);
      const result = await post(order());
      expect(result.items[0].status).toBe('failed');
      expect(result.items[0].message).toContain('未向金蝶发送');
      expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
      expect(calls.map((r) => r.operation)).toEqual(['state', 'reserve']);
    },
  );
  it.each(['ok', 'unknown', 'broken', 'failed'] as const)(
    '金蝶模拟回执 %s，只有明确失败才登记失败',
    async (mode) => {
      const { calls } = mock(mode === 'broken' ? 'broken' : 'ok');
      await connectTeam(endpoint, key);
      await setProtection(true);
      if (mode === 'unknown')
        vi.mocked(kingdeeApi.saveBill).mockRejectedValue(new Error('模拟超时'));
      else
        vi.mocked(kingdeeApi.saveBill).mockResolvedValue(
          mode === 'failed'
            ? {
                ResponseStatus: {
                  IsSuccess: false,
                  Errors: [{ Message: '模拟校验拒绝' }],
                },
              }
            : outcome,
        );
      const result = await post(order());
      const item = result.items[0];
      const status = mode === 'unknown' || mode === 'failed' ? mode : 'done';
      expect(item.status).toBe(status);
      expect(calls.map((r) => r.operation)).toEqual([
        'state',
        'reserve',
        'finish',
      ]);
      expect(calls[2]).toMatchObject({
        attempt: item.attempts[0].id,
        fingerprint: calls[1].fingerprint,
        status,
      });
      expect(calls[1].fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(calls)).not.toMatch(
        /MOCK-S101|SIM-2|private-test-id|books\.example|buyer|wr_/,
      );
      expect(kingdeeApi.saveBill).toHaveBeenCalledTimes(1);
      if (mode === 'broken') expect(item.message).toContain('团队回执待核');
      if (status !== 'failed')
        expect(canRun(result.kind, item, 'create')).toBe(false);
    },
  );
  it('只读锁优先，团队设置损坏时不允许发单', async () => {
    const { calls } = mock();
    await connectTeam(endpoint, key);
    await setProtection(true);
    useErpAccess.setState({ locked: true });
    await expect(post(order())).rejects.toThrow('只读');
    useErpAccess.setState({ locked: false });
    createRecord(privateNamespace('procurement-office')).set(
      'team-order-protection-v1',
      '{}',
    );
    await expect(post(order())).rejects.toThrow('防重配置无效');
    expect(calls).toHaveLength(1);
    expect(kingdeeApi.saveBill).not.toHaveBeenCalled();
  });
  it('仅接受专用凭证和符合限制的服务地址，只读成员不能启用防重', async () => {
    for (const v of [
      'http://mock.example',
      'http://127.0.0.1',
      'https://u:p@local.example/',
      'https://local.example/path',
      'https://local.example?x',
      'https://local.example/#a',
      'file:///test',
    ])
      expect(() => teamEndpoint(v)).toThrow('HTTPS');
    expect(teamEndpoint('https://secure.example/')).toBe(
      'https://secure.example',
    );
    const { calls } = mock('viewer');
    await expect(connectTeam(endpoint, 'invalid')).rejects.toThrow('专用令牌');
    expect(calls).toHaveLength(0);
    await connectTeam(endpoint, key);
    await expect(setProtection(true)).rejects.toThrow('团队成员');
  });
});
