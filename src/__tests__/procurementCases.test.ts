import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { privateNamespace, useKingdeeStore } from '@/store/useKingdeeStore';
import { createRecord } from '@/lib/persistedRecord';
import {
  saveAftersaleMonth,
  type AftersaleMonth,
} from '@/features/supplier/aftersaleData';
import {
  complaints,
  readComplaints,
  claimRow,
} from '@/features/procurement/claims';
import { draft, key } from '@/features/procurement/model';
import { replaceScene } from '@/features/procurement/drafts';
import { inspectDraft } from '@/features/procurement/risk';
import { priceTotals } from '@/features/procurement/pricing';
import {
  day,
  due,
  evidence,
  product,
  settings,
  used,
} from './procurementFixtures';

const loggedIn = (org = 28) => {
  useKingdeeStore.setState({
    serverUrl: 'https://orders.invalid/',
    acctName: '模拟月表',
    username: 'A',
  });
  useKingdeeStore.getState().setSession('fixture', 'A', org);
};
const month = (): AftersaleMonth => ({
  month: '2026-10',
  events: [
    {
      supplier: '演示厂家',
      quantity: 31,
      companyPay: 37,
      factoryPay: 88,
      category: '缺件',
      pending: true,
      description: '不能随采购草稿共享',
    },
  ],
});
const record = () => createRecord(privateNamespace('supplier-aftersale'));

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('禁止外部请求');
    }),
  );
  localStorage.clear();
  loggedIn();
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it('本机月表只供当前身份读取，采购草稿仅保留来源标记和显式录入的单号及原因', async () => {
  await saveAftersaleMonth(record(), month());
  const raw = record().get('months');
  const [v] = await readComplaints();
  expect(v).toMatchObject({
    month: '2026-10',
    position: 1,
    vendor: '演示厂家',
    qty: 31,
  });
  expect(v).not.toHaveProperty('description');
  expect(v).not.toHaveProperty('companyPay');
  const r = claimRow(v, '28', due, 'AF0001', '补发缺件');
  expect(r).toMatchObject({
    material: '',
    supplier: '',
    unit: '',
    qty: '',
    price: '',
    ref: 'AF0001',
    reason: '补发缺件',
  });
  expect(r.origin).toMatchObject({ kind: '售后', sheet: '2026-10', row: 1 });
  expect(JSON.stringify(r)).not.toMatch(/演示厂家|不能随采购草稿共享/);
  expect(record().get('months')).toBe(raw);
  loggedIn(29);
  expect(await readComplaints()).toEqual([]);
});
it('核验前月表更新、未决补发、重复补发与原始客诉数量区分处理', async () => {
  await saveAftersaleMonth(record(), month());
  const [v] = await readComplaints();
  const a = claimRow(v, '28', due, 'AF0001', '补发缺件');
  const d = draft('reship', [
    product({ reason: a.reason, ref: a.ref, origin: a.origin }),
  ]);
  expect(() => replaceScene(d, 'purchase')).toThrow('已绑定');
  const live = evidence('reship');
  live.claims = [v.group];
  const check = (pending?: boolean) =>
    inspectDraft(d, settings(), {
      day,
      org: '28',
      live,
      used: pending == null ? [] : [used({ source: v.group, pending })],
    });
  expect(check().blocked).toEqual([]);
  expect(check().confirm.some((i) => i.code === 'claimQty')).toBe(true);
  expect(check(true).blocked.some((i) => i.code === 'claimPending')).toBe(true);
  expect(check(false).confirm.some((i) => i.code === 'claimRepeat')).toBe(true);
  await saveAftersaleMonth(record(), month());
  live.claims = (await readComplaints()).map((v) => v.group);
  expect(check().blocked.some((i) => i.code === 'claimChanged')).toBe(true);
});
it('无原始月表版本、缺理由、缺售后编号或空交期时不生成补发明细', () => {
  const [m] = complaints([month()]);
  expect(() => claimRow(m, '28', due, 'NO', '理由')).toThrow();
  for (const v of [
    ['', 'NO', '理由'],
    [due, '', '理由'],
    [due, 'NO', '   '],
  ]) {
    expect(() =>
      claimRow({ ...m, group: 'valid' }, '28', v[0], v[1], v[2]),
    ).toThrow();
  }
});
it('同一币别的别名与金蝶原编码在预算中一起核对，不混入其他币种', () => {
  const s = settings();
  s.budgets = [
    {
      id: key(),
      currency: 'CNY',
      limit: 90,
      review: 95,
      supplier: '',
      department: '',
    },
  ];
  const rows = [
    product(),
    product({ currency: 'PRE001' }),
    product({ currency: 'USD' }),
  ];
  const result = priceTotals(rows, s);
  expect(result.checks[0]).toMatchObject({
    sum: 100,
    over: true,
    review: true,
  });
  s.budgets[0].currency = 'PRE001';
  expect(priceTotals(rows, s).checks[0]).toMatchObject({
    sum: 100,
    review: true,
  });
  expect(inspectDraft(draft('purchase', rows), s).review).toBe(true);
});
