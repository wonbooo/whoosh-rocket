import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { currentState, useTeam } from '@/features/team/client';
import {
  checkMember,
  reservationFacts,
  requireCapability,
} from '@/features/team/orderPolicy';
import { reviewBody } from '@/features/procurement/collaboration';
import { inspectDraft } from '@/features/procurement/risk';
import { draft, emptyWorkspace } from '@/features/procurement/model';
import { freezeOrder, checkedSnapshot } from '@/features/procurement/gate';
import { ordinary, factSchema } from '../../team/policy.mjs';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { product, evidence, makeDraft, settings } from './procurementFixtures';
const user = () => {
  const id = crypto.randomUUID();
  return currentState.parse({
    revision: 1,
    space: crypto.randomUUID(),
    me: { id, name: '模拟采购员', role: 'member', team: '模拟团队' },
    access: {
      member: id,
      version: 1,
      quotaVersion: 1,
      policy: ordinary(),
      needs: true,
    },
    members: [],
    tasks: [],
    boards: [],
    locks: [],
    summary: [],
    page: 1,
    pageSize: 10,
    count: 0,
    lockPage: 1,
    lockCount: 0,
  });
};
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  useKingdeeStore.getState().setSession('test-session', 'test', 28);
  useTeam.setState({ data: user() });
});
afterEach(() => {
  useKingdeeStore.getState().clearSession();
  vi.unstubAllGlobals();
});
it('下单预检、复核表与用量登记统一使用本地币别，拆行运费只占用一次', async () => {
  const state = useTeam.getState().data!,
    p = state.access!.policy;
  p.reviewAbove = 10400;
  const rows = [
    product({ freightId: 'test', freight: '4' }),
    product({ freightId: 'test', freight: '4', currency: 'PRE001' }),
  ];
  const d = draft('purchase', rows, '模拟报价');
  d.comment = '仅测试同一笔运费跨两行分摊，已复核拆分明细';
  const w = { ...emptyWorkspace(), settings: settings() };
  const snapshot = await checkedSnapshot(d, w, evidence(), []);
  const check = snapshot.check;
  expect(check.review).toBe(true);
  const shared = reviewBody(d, 'review', check);
  expect(shared.rows.map((r) => r.currency)).toEqual(['CNY', 'CNY']);
  expect(shared.fees).toEqual(['1', '1']);
  const batch = freezeOrder(snapshot, w.settings, true, {
    space: state.space,
    id: crypto.randomUUID(),
    author: state.me.id,
    fingerprint: snapshot.fingerprint,
  });
  const list = (
    await Promise.all(
      batch.items.map((item) => reservationFacts(state.space, batch, item)),
    )
  ).flat();
  expect(list.length).toBe(2);
  expect(list.map((v) => factSchema.parse(v).currency)).toEqual(['CNY', 'CNY']);
  expect(list.reduce((sum, v) => sum + v.amount!, 0)).toBe(10400);
  expect(JSON.stringify(list)).not.toContain('茶杯');
  expect(JSON.stringify(list)).not.toContain('S01');
});
it('团队授权同时匹配部门、供应商与仓库，价格、修改和导出分别校验', async () => {
  const state = useTeam.getState().data!,
    p = state.access!.policy,
    d = makeDraft(),
    check = inspectDraft(d, settings());
  p.departments = ['D01'];
  p.suppliers = ['s01'];
  p.warehouses = ['w01'];
  expect(checkMember(d, check)?.version).toBe(1);
  p.warehouses = ['W02'];
  expect(() => checkMember(d, check)).toThrow('范围');
  p.warehouses = [];
  p.price = false;
  expect(() => checkMember(d, check)).toThrow('查看');
  p.price = true;
  p.editPrice = false;
  expect(() => checkMember(d, check)).toThrow('改价');
  p.export = false;
  await expect(requireCapability('export')).rejects.toThrow('权限');
});
