import { it, expect } from 'vitest';
import {
  day,
  due,
  product,
  settings,
  order,
  evidence,
  offer,
  used,
} from './procurementFixtures';
import {
  draft,
  shift,
  type Settings,
  type Row,
} from '@/features/procurement/model';
import { splitRow, editRow } from '@/features/procurement/drafts';
import { inspectDraft } from '@/features/procurement/risk';
import { stockBalance } from '@/features/procurement/evidence';
import { applyOffer, vendorOffers } from '@/features/procurement/pricing';
import { newVendorEvent } from '@/features/management/vendors';
import { registerRelease } from '@/features/procurement/limits';
import { poRow } from '@/features/procurement/sources';

it.each(['purchase', 'restock', 'shipment'] as const)(
  '拆分 %s 持续核对原始上限、单位和占用',
  (scene) => {
    const a = product({ qty: '100', available: '100' });
    const [first, last] = splitRow(a, [
      { qty: '40', supplier: a.supplier, due },
      { qty: '60', supplier: a.supplier, due: shift(due, 1) },
    ]);
    const ctx = { day, org: '28', live: evidence(scene) };
    const check = (other: Row = last) =>
      inspectDraft(draft(scene, [first, other]), settings(), ctx).blocked.map(
        (v) => v.code,
      );
    expect(check()).toEqual([]);
    expect(check(editRow(last, { qty: '80', available: '200' }))).toContain(
      'splitExceeded',
    );
    expect(check(editRow(last, { unit: '箱' }))).toContain('splitIdentity');
    const second = draft(scene, [last]);
    const pool = {
      demand: [],
      drafts: [{ draft: second, versions: [], archived: false }],
    };
    const res = inspectDraft(draft(scene, [first]), settings(), {
      ...ctx,
      pool,
    });
    expect(res.splits.get(a.id)).toMatchObject({
      reserved: 60,
      current: 40,
      remaining: 0,
    });
    expect(
      inspectDraft(draft(scene, [editRow(first, { qty: '41' })]), settings(), {
        ...ctx,
        pool,
      }).blocked.map((v) => v.code),
    ).toContain('splitExceeded');
  },
);
it('替代报价生效后不复活旧价，并隔离有歧义的同时报价', () => {
  const v = {
    vendor: 'S01',
    name: '测试供方',
    item: 'M01',
    spec: '白',
    qty: 1,
    unit: 'PCS',
    currency: 'CNY',
    lead: 4,
    until: shift(day, 25),
  };
  const old = newVendorEvent(shift(day, -10), '业务员', {
    ...v,
    kind: '报价',
    ref: 'Q1',
    price: 5,
  });
  const next = newVendorEvent(shift(day, -5), '业务员', {
    ...v,
    kind: '价格调整',
    ref: 'Q2',
    reference: 'Q1',
    price: 6,
    details: '原料成本上涨',
  });
  expect(vendorOffers([old, next], day).map((x) => x.ref)).toEqual(['Q2']);
  expect(vendorOffers([old, { ...next, until: shift(day, -1) }], day)).toEqual(
    [],
  );
  expect(
    vendorOffers(
      [old, next, { ...next, id: 'x', ref: 'Q3', price: 8 }],
      day,
    ).every((o) => !o.approved),
  ).toBe(true);
  const r = editRow(applyOffer(product(), vendorOffers([old], day)[0], day), {
    tax: '13',
  });
  const c = inspectDraft(draft('purchase', [r]), settings(), {
    day,
    org: '28',
    live: { ...evidence(), offers: vendorOffers([old, next], day) },
  });
  expect(c.blocked.map((i) => i.code)).toContain('offer');
});
it('币别归一覆盖复购、价格选择和合并涨价提示', () => {
  const s = settings(),
    p = order(),
    live = evidence();
  live.history = [{ ...p, currency: 'CNY' }];
  live.offers = [
    offer({
      source: '历史成交',
      ref: p.ref,
      minimum: 0,
      from: p.date,
      until: '',
      price: p.gross,
      freight: 0,
    }),
  ];
  for (const currency of ['CNY', 'PRE001']) {
    const r = product({ price: '6', currency });
    const c = inspectDraft(draft('purchase', [r]), s, { day, org: '28', live });
    expect(c.facts.get(r.id)?.prices.latest).toBe(5);
    expect(c.confirm.filter((v) => v.code === 'highPrice')).toHaveLength(1);
  }
  expect(
    inspectDraft(draft('purchase', [poRow(p, 'purchase', due, 0)]), s, {
      day,
      org: '28',
      live,
    }).blocked,
  ).toEqual([]);
});
it('在途不跨货主与收货组织，查询失败不填零', () => {
  const stock = [
    evidence().stock[0],
    { ...evidence().stock[0], id: '62', owner: 'ORG2' },
  ];
  for (const owner of ['ORG1', 'ORG2']) {
    const r = product({ owner });
    const c = stockBalance(r, stock, [order()], '28', day);
    expect(c.transit).toBeUndefined();
    expect(c.expected).toBeUndefined();
    expect(
      stockBalance(
        r,
        stock,
        [
          order({ owner: 'ORG1', receiveOrg: '28' }),
          order({ owner, receiveOrg: '29' }),
        ],
        '28',
        day,
      ).transit,
    ).toBe(owner === 'ORG1' ? 8 : 0);
  }
  const r = product(),
    live = evidence();
  live.missing = ['采购在途与历史未能完整查询，不能视为已通过'];
  const stats = inspectDraft(draft('purchase', [r]), settings(), {
    day,
    org: '28',
    live,
  }).facts.get(r.id)?.stock;
  expect(stats?.expected).toBeUndefined();
  expect(stats?.message).toContain('未取全');
});
it('按业务期间累计，合同不跨草稿超量，不重复占用，核实后才能释放', () => {
  const s: Settings = settings(),
    o = offer({ capacity: 100, ceiling: 400 });
  s.offers = [o];
  s.budgets = [
    {
      id: '1',
      department: 'D01',
      supplier: 'S01',
      currency: 'PRE001',
      limit: 400,
      period: '月',
      strict: true,
    },
  ];
  const [first, second] = [0, 1].map((i) =>
    applyOffer(product({ qty: '60', due: shift(due, i) }), o, day),
  );
  const a = draft('contract', [first]),
    b = draft('contract', [second]);
  const previous = used({ id: first.id, detail: first, qty: 60, draft: a.id });
  const inspect = (use = true) =>
    inspectDraft(b, s, {
      day,
      org: '28',
      live: evidence('contract'),
      used: use ? [previous] : [],
      pool: {
        drafts: [{ draft: a, archived: false, versions: [] }],
        demand: [],
      },
    });
  expect(inspect(false).blocked.map((i) => i.code)).toEqual(
    expect.arrayContaining(['capacity', 'budget']),
  );
  expect(inspect().totals.checks[0]).toMatchObject({
    sum: 496,
    parts: { 草稿: 0, 已登记: 248 },
  });
  const release = {
    batch: previous.batch,
    item: previous.item,
    id: previous.id,
    qty: 60,
    kind: '已退货' as const,
    reason: '退料单 RET',
    actor: '经办',
    at: day,
  };
  expect(() =>
    registerRelease(s, { ...previous, pending: true }, release),
  ).toThrow();
  registerRelease(s, previous, release);
  expect(inspect().blocked).toEqual([]);
  expect(() => registerRelease(s, previous, release)).toThrow();
});
