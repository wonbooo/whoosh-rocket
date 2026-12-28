import { it, expect } from 'vitest';
import { rehearsal } from '@/features/supply/demo';
import { entry, parseData } from '@/features/supply/records';
import { lineAmount, calcPrice } from '@/features/procurement/amounts';
import { row } from '@/features/procurement/model';
import {
  metrics,
  buyers,
  attribute,
  answer,
  landedCost,
} from '@/features/supply/metrics';
import { bidding } from '@/features/supply/business';
const day = '2026-12-28';
it.each([
  [1, 10.075, 10.08],
  [2.5, 4.03, 10.08],
  [1, 1.005, 1.01],
  [1.1, 12.34567891, 13.58],
  [1000000, 1e-8, 0.01],
])('数量 %s 按 %s 与下单预检采用相同的逐行金额', (qty, price, amount) => {
  expect(lineAmount(qty, price)).toBe(amount);
  expect(lineAmount(qty, -price)).toBe(-amount);
  expect(
    calcPrice(
      row({
        qty: String(qty),
        price: price.toFixed(8),
        basis: '含税',
        tax: '13',
        currency: 'CNY',
      }),
    )?.amount,
  ).toBe(amount);
});
it('采购单、绩效、归因、询价和到仓成本按每行分位四舍五入且区分组织与币别', () => {
  const b = rehearsal(day),
    v = b.data.orders[0];
  const q = { org: v.org, currency: v.currency, month: day.slice(0, 7) };
  const po = { ...v, qty: 1, pending: 1, reference: 11.08, price: 10.075 };
  b.data.orders = [
    po,
    { ...po, bill: 'PO-2' },
    { ...po, bill: 'PO-3', currency: 'USD' },
    { ...po, bill: 'PO-4', org: '另一组织' },
    { ...po, bill: 'PO-5', status: '未审核' },
  ];
  const m = () => metrics(b, q).find((t) => t.name === '采购下单金额')!;
  expect(m()).toMatchObject({ amount: 20.16, status: '已读取' });
  expect(buyers(b, q, day)[0]).toMatchObject({
    amount: 20.16,
    saving: 2.02,
    lines: 2,
  });
  expect(attribute(b, q)[0]).toMatchObject({ to: 20.16, delta: 20.16 });
  expect(answer(b, q, '采购下单金额', day).text).toContain('20.16');
  expect(landedCost(1, 10.075, 0, true, 0, 0, 0, 0)?.gross).toBe(10.08);
  const bid = b.data.quotes[0];
  bid.price = 10.075;
  bid.min = 1;
  bid.pack = 1;
  bid.freight = 0;
  b.data.invitations[0].qty = 1;
  expect(bidding(b, day).rows[0].cost).toBe(10.08);
  const verify = entry(
    'standards',
    {
      ...q,
      metric: '采购下单金额',
      amount: 20.16,
      date: day,
      ref: '演练总表',
      reviewer: '另一人',
    },
    '测试员',
  );
  b.data.standards.push(verify);
  expect(m().status).toBe('已核实');
  verify.amount = 20.15;
  expect(m().status).toBe('数据异常');
  po.at = '2030-01-02T12:00:01.000Z';
  expect(m().status).toBe('待核实');
});
it('入库与退货冲回使用相同基准，缺失基准不展示为零', () => {
  const b = rehearsal(day),
    v = b.data.ledger[0];
  const q = { org: v.org, currency: v.currency, month: day.slice(0, 7) };
  const receipt = { ...v, qty: 1, price: 10.075, amount: 10.08, tax: 1.16 };
  b.data.ledger = [receipt, { ...receipt, doc: 'RT1', kind: '退货' }];
  const m = () => metrics(b, q).find((t) => t.name === '实际采购节省')!;
  expect(m().amount).toBe(0);
  b.data.orders[1].reference = undefined;
  expect(m().amount).toBeUndefined();
  expect(m().status).toBe('数据不完整');
  expect(() => parseData('ledger', { ...receipt, amount: '1.001' })).toThrow(
    '两位',
  );
  expect(() =>
    parseData('orders', { ...b.data.orders[0], price: '99999999999.12345678' }),
  ).toThrow('精度');
  expect(parseData('orders', { ...b.data.orders[0], price: 1e-8 }).price).toBe(
    1e-8,
  );
});
