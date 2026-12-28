import { describe, expect, it } from 'vitest';
import { planQuestion, parseSuggestion } from '@/features/office/questions';
import { rangeFor } from '@/features/insights/dates';
import { dueTicket, nextContact } from '@/features/office/follow';
import { taskEvents } from '@/features/office/inbox';
import type { Ticket } from '@/features/office/book';
import { flowScope, questionRange } from '@/features/scenarios/flowContext';
import { scenarios } from '@/features/scenarios/registry';
import { rankedMatches } from '@/features/office/searchIntents';
import { accountProtection } from '@/apis/kingdee/access';
const day = '2026-12-27';
describe('自然时间和查询范围', () => {
  it.each([
    ['本月采购额', '2026-12-01', '2026-12-27'],
    ['本月逾期应付款', '2026-12-01', '2026-12-26'],
    ['上季度采购额', '2026-07-01', '2026-09-30'],
    ['上个季度应付账款', '2026-07-01', '2026-09-30'],
    ['去年采购额', '2025-01-01', '2025-12-31'],
    ['去年第一季度采购额', '2025-01-01', '2025-03-31'],
    ['2026年10月采购额', '2026-10-01', '2026-10-31'],
    ['2024年2月应付', '2024-02-01', '2024-02-29'],
    ['2026/11采购额', '2026-11-01', '2026-11-30'],
    ['去年下半年采购额', '2025-07-01', '2025-12-31'],
    ['本月要付多少钱', '2026-12-01', '2026-12-31'],
    ['2026年7月1日到9月30日采购额', '2026-07-01', '2026-09-30'],
    ['“三月花园”本月采购额', '2026-12-01', '2026-12-27'],
  ])('%s', (q, from, to) => {
    const plan = planQuestion(q, day);
    expect(rangeFor(plan, day)).toEqual({ from, to });
    expect(questionRange(q, day, plan).range).toEqual({ from, to });
  });
  it('未提交问题时也能区分历史和待办', () => {
    expect(questionRange('本月采购金额', day).range?.to).toBe(day);
    expect(questionRange('本月要付多少钱', day).range?.to).toBe('2026-12-31');
  });
  it('跨年上季度及模型覆盖', () => {
    expect(
      rangeFor(planQuestion('上季度采购额', '2026-01-01'), '2026-01-01'),
    ).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(
      rangeFor(
        parseSuggestion('{"id":"spend","period":"half"}', '去年采购额', day),
        day,
      ),
    ).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });
  it.each([
    '本月和上月采购额',
    '2025年2月29日采购额',
    '上旬采购额',
    '去年库存',
    '13月采购额',
    '最近两百天采购额',
    '第五季度采购额',
  ])('拒绝含糊或无效条件 %s', (q) =>
    expect(() => planQuestion(q, day)).toThrow(),
  );
  it('场景继承未来区间，保留同一流程的有效条件', () => {
    expect(questionRange('未来7天采购分批交货', day).range).toEqual({
      from: day,
      to: '2027-01-02',
    });
    const first = scenarios.find((s) => s.name === '应收入库与实收偏差')!;
    const second = scenarios.find((s) => s.name === '入库未关联应付')!;
    const source = flowScope(first, 'test');
    source.save({ id: first.id, period: 'month' }, 'B1', {
      supplier: '本地示例',
    });
    const next = flowScope(second, 'test');
    expect(next.initial.period).toBe('month');
    expect(next.exact).toBe('B1');
    expect(next.values.supplier).toBe('本地示例');
    const other = flowScope(
      scenarios.find((s) => s.id === 'biz-purchase-tax')!,
      'test',
    );
    expect(other.notices.join()).toContain('日期字段');
    expect(other.exact).toBe('');
    next.clear();
    expect(flowScope(first, 'test').initial.period).toBeUndefined();
  });
});
it('首页与日历使用同一日期，今日和逾期均可找到', () => {
  const t = {
    ...{
      vendor: '',
      bill: '',
      item: '',
      org: '',
      entry: '',
      created: '',
      updated: '',
      logs: [],
    },
    id: '1',
    title: '催交',
    status: '待回复',
    promise: day,
    due: '2027-02-01',
    next: '',
  } as Ticket;
  expect(nextContact(t)).toBe(day);
  expect(dueTicket(t, day)).toBe(true);
  expect(taskEvents([t], day).list).toHaveLength(1);
  expect(dueTicket({ ...t, status: '已完成' }, day)).toBe(false);
  expect(dueTicket({ ...t, promise: '', due: '' }, day)).toBe(false);
});
it('精确功能、自然语言和业务编码按用途排序', () => {
  const rows = [
    ['模板中心', '/work/templates', '功能'],
    ['采购跟单', '/work/follow', '功能'],
    ['检验', '/work/insight/quality', '功能'],
  ];
  expect(rankedMatches(rows, '模板中心')[0][1]).toBe('/work/templates');
  expect(rankedMatches(rows, '催货')[0][1]).toBe('/work/follow');
  expect(rankedMatches(rows, '本月要付多少钱')[0][1]).toBe('/work/ask');
  expect(rankedMatches(rows, '供应商合格率')[0][1]).toBe(
    '/work/insight/quality',
  );
  expect(rankedMatches(rows, 'CG-123')[0][1]).toBe('/work/find');
});
it('只读默认偏好按地址和账套区分', async () => {
  const host = 'https://example.invalid/';
  expect(await accountProtection(host, 'A', true)).toBe(true);
  expect(await accountProtection(host, 'a')).toBe(true);
  expect(await accountProtection(host, 'B')).toBe(false);
  expect(await accountProtection('https://other.invalid/', 'A')).toBe(false);
  expect(await accountProtection(host, 'A', false)).toBe(false);
});
