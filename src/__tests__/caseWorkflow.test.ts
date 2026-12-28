import { expect, it } from 'vitest';
import { emptyOffice } from '@/features/office/book';
import {
  makeCase,
  applyAlarms,
  transition,
  recordEvidence,
  lastEvent,
  saveCase,
  caseEvents,
} from '@/features/management/cases';
import type { Alarm } from '@/features/office/inbox';
const today = '2026-12-27',
  actor = '模拟负责人';
const a = { owner: '采购员甲', actor, due: today, note: '核对交期' };
const origin = {
  type: '跟单' as const,
  key: '123',
  title: '欠货',
  evidence: '10 件',
};
it('部分到货不能当作完成，消除后复核关闭，复发可重开', () => {
  const c = makeCase(origin, a);
  expect(caseEvents([c], today).list.length).toBe(1);
  expect(() => transition(c, a, '已关闭')).toThrow('提交复核');
  const partial = recordEvidence(
    c,
    { check: '仍有异常', remaining: 5, note: '还有 5 件' },
    actor,
  );
  expect(lastEvent(partial).state).toBe('处理中');
  const clear = recordEvidence(
    partial,
    { check: '已消除', remaining: 0, note: '已收齐' },
    actor,
  );
  expect(lastEvent(clear).state).toBe('待复核');
  const done = transition(clear, a, '已关闭');
  expect(caseEvents([done], today).list).toHaveLength(0);
  expect(
    lastEvent(
      recordEvidence(done, { check: '仍有异常', note: '又出现欠货' }, actor),
    ).state,
  ).toBe('已重开');
  expect(c.events.length).toBe(1);
});
it('无依据不自动关闭，人工确认必须留痕，重复及冲突被拒绝', () => {
  const b = emptyOffice(),
    c = makeCase(origin, a);
  saveCase(b, c);
  expect(() => saveCase(b, makeCase(origin, a))).toThrow('已有异常');
  const review = transition(c, a, '待复核');
  expect(() => transition(review, a, '已关闭')).toThrow('人工复核');
  expect(() =>
    transition(review, { ...a, note: '' }, '已关闭', undefined, true),
  ).toThrow('填写复核');
  saveCase(b, review, c);
  expect(() => saveCase(b, review, c)).toThrow('更新');
  expect(
    lastEvent(transition(review, a, '已关闭', undefined, true)).check,
  ).toBe('人工复核');
});
it('仅已开启的分派规则创建提醒，同一依据不重复，变化后重开', () => {
  const book = emptyOffice(),
    alert: Alarm = {
      id: '001',
      source: 'arrivals',
      kind: '欠货',
      title: '未到货',
      day: today,
      link: '/work/follow',
      detail: '订单待跟进',
      fingerprint: '10',
    };
  expect(applyAlarms(book, [alert], today)).toBe(0);
  book.autoCase = { days: 3, owner: actor, kinds: ['欠货'] };
  expect(applyAlarms(book, [alert], today)).toBe(1);
  expect(applyAlarms(book, [alert], today)).toBe(0);
  const c = book.cases![0];
  saveCase(
    book,
    transition(transition(c, a, '待复核'), a, '已关闭', undefined, true),
    c,
  );
  expect(applyAlarms(book, [{ ...alert, fingerprint: '20' }], today)).toBe(1);
  expect(lastEvent(book.cases![0]).state).toBe('已重开');
  expect(book.cases).toHaveLength(1);
});
