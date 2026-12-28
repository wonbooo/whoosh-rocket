import { expect, it } from 'vitest';
import { rehearsal } from '@/features/supply/demo';
import { entry, parseBook, type Rule } from '@/features/supply/records';
import {
  acknowledge,
  missingBaselines,
  watchChanges,
  trial,
} from '@/features/supply/rules';
const day = '2026-12-28';
const actor = '测试员';
function sample(topic: string) {
  const b = rehearsal(day);
  const { org, item, bill } = b.data.orders[0];
  b.data.watch.push(
    entry(
      'watch',
      { topic, org, key: topic === '订单状态' ? bill : item, threshold: 0.1 },
      actor,
    ),
  );
  return b;
}
it('报价只取最新轮已核报价，单个供方未核或过期时保留上次的比较值', () => {
  const b = sample('报价');
  const first = b.data.quotes[0];
  first.price = 10;
  acknowledge(b, actor, day);
  const newer = {
    ...first,
    id: 'next',
    round: first.round + 1,
    price: 10.1,
    approved: '待核',
  };
  b.data.quotes.push(newer);
  const partial = watchChanges(b, day);
  expect(partial).toHaveLength(2);
  expect(missingBaselines(b, partial)).toMatchObject([{ value: '10' }]);
  acknowledge(b, actor, day);
  expect(b.baselines).toHaveLength(3);
  newer.approved = '已核';
  const changes = watchChanges(b, day).filter((r) => r.hit);
  expect(changes).toMatchObject([
    { before: '10', value: '10.1', direction: '0.1' },
  ]);
  expect(changes[0].label).toContain(first.spec);
  expect(changes[0].label).toContain('起订 10');
  acknowledge(b, actor, day);
  expect(parseBook(b).events[0].kind).toBe('变动订阅');
  expect(watchChanges(b, day).some((r) => r.hit)).toBeFalsy();
  newer.until = '2026-12-27';
  expect(watchChanges(b, day)).toHaveLength(2);
  expect(missingBaselines(b, watchChanges(b, day))[0].value).toBe('10.1');
});
it('库存分组织、仓库、货主与单位，缺一仓的记录不会抵消另一仓真实的零值', () => {
  const b = sample('物料库存'),
    s = b.data.stock[0];
  b.data.stock.push(
    { ...s, id: 'org', org: '其他组织' },
    { ...s, id: 'owner', owner: '另一个货主' },
    { ...s, id: 'unit', unit: '箱' },
  );
  acknowledge(b, actor, day);
  expect(b.baselines).toHaveLength(4);
  s.free = 0;
  b.data.stock[1].date = '2026-12-27';
  const rows = watchChanges(b, day);
  expect(rows).toHaveLength(3);
  expect(rows.filter((t) => t.hit)).toMatchObject([
    { value: '0', direction: '-40' },
  ]);
  expect(missingBaselines(b, rows)).toMatchObject([{ value: '252' }]);
  acknowledge(b, actor, day);
  expect(b.baselines.some((t) => t.value === '252')).toBe(true);
});
it('订阅采购价格排除未来日期和已取消、未审核或其他组织的采购', () => {
  const b = sample('采购价格'),
    o = b.data.orders[0];
  for (const [i, detail] of [
    { date: '2027-01-01' },
    { date: day, status: '已取消' },
    { date: day, status: '未审核' },
    { date: day, org: '其他组织' },
  ].entries())
    b.data.orders.push({
      ...o,
      id: String(i),
      bill: 'P-' + i,
      price: 99,
      ...detail,
    });
  expect(watchChanges(b, day)).toMatchObject([{ value: '7' }]);
  acknowledge(b, actor, day);
  o.price = 7.0999;
  expect(watchChanges(b, day)[0].hit).toBe(false);
  o.price = 6.9;
  expect(watchChanges(b, day)[0]).toMatchObject({
    hit: true,
    direction: '-0.1',
  });
});
it('采购单即使状态不变也会追踪剩余数量，其他组织的同名单据不混入', () => {
  const b = sample('订单状态'),
    o = b.data.orders[0];
  b.data.orders.push({ ...o, id: 'org', org: '其他组织' });
  acknowledge(b, actor, day);
  o.pending = 0;
  expect(watchChanges(b, day)).toMatchObject([
    { hit: true, value: '执行中 · 剩余 0', direction: '' },
  ]);
});
it('历史规则试运行按行四舍五入到分且不把当天的采购混入历史均价', () => {
  const b = sample('订单状态'),
    o = b.data.orders[0];
  b.data.orders = [
    { ...o, qty: 1, price: 10.075 },
    { ...o, qty: 2, price: 14, line: '20', id: 'other' },
  ];
  const rule: Rule = {
    id: 'r',
    title: '核实',
    enabled: true,
    priority: 0,
    version: 1,
    org: o.org,
    user: actor,
    start: '2026-12-01',
    end: day,
    mode: '同时满足',
    action: '提醒',
    conditions: [
      { field: '采购金额', op: '等于', relative: '固定值', value: 10.08 },
    ],
  };
  expect(trial(b, rule, actor).map((r) => r.hit)).toEqual([true, false]);
  rule.conditions = [
    { field: '采购单价', op: '大于', relative: '30天均价', value: 1 },
  ];
  expect(trial(b, rule, actor).map((r) => r.hit)).toEqual([
    undefined,
    undefined,
  ]);
  expect(trial(b, rule, '其他人')).toEqual([]);
});
