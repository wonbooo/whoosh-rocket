import { expect, it } from 'vitest';
import { shift, money, round } from '@/features/procurement/model';
import { rehearsal } from '@/features/supply/demo';
import { buildPlan, standard } from '@/features/supply/planning';
import { tracking } from '@/features/supply/business';
const day = '2026-12-28';
it.each(['取较大值', '独立叠加', '仅明确需求', '仅预测'] as const)(
  '区间试算与逐日收发存一致 · %s',
  (basis) => {
    const book = rehearsal(day);
    const stock = book.data.stock[0],
      order = book.data.orders[0],
      need = book.data.demand[0];
    book.data.stock = [stock];
    book.data.promises = [];
    for (let i = 0; i < 35; i++) {
      stock.lead = i % 9;
      stock.horizon = shift(day, 450);
      stock.free = i * 1.3;
      stock.rate = (i % 11) * 0.44;
      const days = 1 + ((i * 17) % 183);
      book.data.orders = [2, 2, 10, 48, 66, 200].map((offset, j) => ({
        ...order,
        bill: 'PO' + j,
        due: shift(day, offset),
        pending: (i + j + 1) * 0.75,
      }));
      book.data.demand = [-1, 0, 2, 43, 55, 55, 162].map((offset, j) => ({
        ...need,
        bill: 'NEED' + j,
        due: shift(day, offset),
        qty: (j + 1) * 0.33,
      }));
      const p = buildPlan(book, day, {
        ...standard,
        basis,
        days,
        delay: i % 4,
      })[0];
      let inbound = 0,
        explicit = 0,
        forecast = 0,
        first = '',
        atRisk = '',
        below = 0,
        gap = 0,
        worst = 0;
      const dates = [];
      for (let n = 1; n <= days + stock.lead + (i % 4); n++) {
        const date = shift(day, n);
        const received = book.data.orders
          .filter((t) => shift(t.due, i % 4) === date)
          .reduce((a, b) => a + b.pending, 0);
        const orders = book.data.demand
          .filter((t) => t.due === date || (n === 1 && t.due <= day))
          .reduce((a, b) => a + b.qty, 0);
        inbound = round(inbound + received);
        explicit = round(explicit + orders);
        const total = round(
          basis === '独立叠加'
            ? p.daily * n + explicit
            : basis === '仅预测'
              ? p.daily * n
              : basis === '仅明确需求'
                ? explicit
                : Math.max(explicit, p.daily * n),
        );
        const left = round(stock.free + inbound - total);
        if (left < 0) {
          first ||= date;
          below++;
        }
        if (left < p.safety) atRisk ||= date;
        gap = Math.max(gap, round(p.safety - left));
        worst = Math.max(worst, -left);
        dates.push({
          date,
          left,
          orders,
          received,
          need: round(total - forecast),
        });
        forecast = total;
      }
      expect(p).toMatchObject({
        first,
        atRisk,
        below,
        forecast,
        explicit,
        inbound,
        gap,
        worst,
      });
      expect(p.timeline).toEqual(dates);
      expect(p.amount).toBe(money(p.quantityFor('均衡') * p.price));
      for (const mode of ['成本优先', '交付优先'] as const)
        expect(p.quantityFor(mode)).toBe(
          buildPlan(book, day, {
            ...standard,
            basis,
            days,
            mode,
            delay: i % 4,
          })[0].qty,
        );
    }
  },
);
it('按业务日截取承诺与订单，待入库数量不能当作当日可调出库存', () => {
  const b = rehearsal(day);
  const p = b.data.promises[0];
  p.date = shift(day, 1);
  const order = b.data.orders[0],
    stock = b.data.stock[0];
  order.due = shift(day, 1);
  order.pending = 100;
  stock.rate = 0;
  stock.safety = 0;
  b.data.demand = [];
  b.data.usage = [];
  const plan = buildPlan(b, day, standard)[0];
  expect(tracking(b, day)[0].due).toBe(order.due);
  expect(plan.timeline[0].received).toBe(100);
  expect(plan.availableToMove).toBeLessThanOrEqual(stock.free);
  order.date = shift(day, 1);
  expect(buildPlan(b, day, standard)[0].inbound).toBe(0);
  expect(tracking(b, day)[0].active).toBe(false);
});
