import { describe, it, expect, vi } from 'vitest';
import {
  planQuestion,
  parseSuggestion,
  examples,
  insightsText,
  validatePlan,
} from '@/features/office/questions';
import {
  archive,
  reportRange,
  prepareReport,
  reportSheets,
  reportText,
  reportNames,
} from '@/features/office/reports';
import {
  defaultSettings,
  insightTitle,
  type Subject,
} from '@/features/insights/registry';
import { sampleData } from '@/features/insights/sample';
import { rangeFor } from '@/features/insights/dates';
import { analyze } from '@/features/insights/stats';
import { emptyOffice } from '@/features/office/book';
import {
  evaluate,
  marks,
  taskEvents,
  calendarText,
} from '@/features/office/inbox';
import { addTickets, changes } from '@/features/office/follow';
import {
  platforms,
  reviewMessage,
  sendMessage,
  type Outgoing,
} from '@/features/office/share';
import { useKingdeeStore } from '@/store/useKingdeeStore';
const day = '2026-12-26';
const range = (s: string) => rangeFor(planQuestion(s, day), day);
describe('只读问数', () => {
  it('所有示例均能在本地识别且限定当前组织', () => {
    const plans = examples.map((e) => planQuestion(e, day));
    expect(plans.map((p) => p.id)).toEqual([
      'arrivals',
      'arrivals',
      'spend',
      'prices',
      'returns',
      'quality',
      'claims',
      'batches',
      'stock',
      'sales',
      'subcontract',
      'payable',
      'packages',
      'requests',
      'receipts',
      'expiry',
      'receivable',
      'feeding',
    ]);
    expect(plans.every((p) => p.scope === 'current')).toBe(true);
    expect(plans[2].limit).toBe(5);
    expect(plans[3]).toMatchObject({ threshold: 8, strictlyAbove: true });
    expect(plans[4].threshold).toBe(3);
    expect(plans[5].threshold).toBe(95);
    expect(plans[7].text).toBe('失败');
    expect(plans[10].days).toBe(30);
  });
  it('自然日、月、周与过期交付不会混入未来日期', () => {
    expect(range(examples[0])).toEqual({
      from: '2026-12-27',
      to: '2026-12-27',
    });
    expect(insightTitle(planQuestion(examples[0], day))).toBe('明天到货日历');
    expect(range(examples[1]).to).toBe('2026-12-25');
    expect(range('下周应付款')).toEqual({
      from: '2026-12-28',
      to: '2027-01-03',
    });
    expect(range('过去三天销售交付')).toEqual({ from: '2026-12-24', to: day });
    expect(range('未来14天销售交付')).toEqual({ from: day, to: '2027-01-08' });
    expect(range('近三个月采购额')).toEqual({ from: '2026-10-01', to: day });
    expect(range('2026年8月4日到2026/8/9的采购额')).toEqual({
      from: '2026-08-04',
      to: '2026-08-09',
    });
    expect(range('本月逾期委外')).toEqual({
      from: '2026-12-01',
      to: '2026-12-25',
    });
    expect(planQuestion('“库存商行”前十名采购额', day)).toMatchObject({
      id: 'spend',
      text: '库存商行',
      limit: 10,
    });
  });
  it('不执行写操作，拒绝无法核算的范围和模型附加参数', () => {
    for (const q of [
      '删单采购额',
      '删除所有退料',
      '自动付款',
      '未定义问题',
      '最近 0 天的采购额',
      '未来三天采购额',
      '2026-03-10至2026-02-11到货',
    ])
      expect(() => planQuestion(q, day)).toThrow();
    for (const suggestion of [
      { scope: 'all' },
      { sql: 'query' },
      { buyer: '李' },
      { text: '未知的关键字' },
      { threshold: 101 },
      { limit: 0 },
    ])
      expect(() =>
        parseSuggestion(
          JSON.stringify({ id: 'spend', ...suggestion }),
          '采购额',
          day,
        ),
      ).toThrow();
    expect(
      parseSuggestion('{"id":"spend","text":"甲"}', '甲供应商采购额', day),
    ).toMatchObject({ scope: 'current', text: '甲' });
    expect(() =>
      validatePlan({ id: 'returns', threshold: 2.5 }, day),
    ).toThrow();
  });
  it('可核对文本保留名称，模型摘要不带单号、备注、账号及供应商信息', () => {
    const data = sampleData('spend', day);
    data.notes.push('含示例单号ABC');
    data.rows[0].remark = '敏感备注';
    const out = insightsText(data, planQuestion('前 5 名采购额', day), day);
    expect(out.text).toContain('云杉');
    expect(out.text).toContain('含示例单号ABC');
    expect(out.safe).toContain('采购含税额');
    expect(out.safe).not.toMatch(/云杉|S001|PO-|示例组织|ABC|敏感/);
  });
  it('涨幅严格大于和大于等于分开核算', () => {
    const data = sampleData('prices', day);
    const opts = { ...defaultSettings('prices'), threshold: 20 };
    expect(analyze(data, opts, day).metrics[0].value).toBe(1);
    expect(
      analyze(data, { ...opts, strictlyAbove: true }, day).metrics[0].value,
    ).toBe(0);
  });
  it('质量目标以供应商合计样本判断，低于目标的优先出现', () => {
    const data = sampleData('quality', day),
      o = { ...defaultSettings('quality'), threshold: 100 };
    const plot = analyze(data, o, day).plots.find(
      (p) => p.name === '供应商合格率',
    )!;
    expect(plot.points[0].warning).toBe(true);
    expect(insightsText(data, o, day).text).toContain('关注');
  });
});
describe('工作提醒', () => {
  it('相同分录只跟进一次，首次确认原交期不计为变化，完成后退出日历', () => {
    const book = emptyOffice(),
      line = sampleData('arrivals', day).rows[0];
    expect(addTickets(book, [line, line])).toBe(1);
    const t = book.tickets[0];
    t.next = day;
    for (const promise of [t.due, t.due, '2026-12-28', '2026-12-29'])
      t.logs.push({ promise, status: '已确认', body: '更新', at: t.created });
    expect(changes(t)).toBe(2);
    expect(t.due).toBe(day);
    expect(taskEvents(book.tickets, day).list).toHaveLength(1);
    t.status = '已完成';
    expect(taskEvents(book.tickets, day)).toEqual({ cal: [], list: [] });
  });
  it('到期事件跳到原交期，提醒稍后到期重新显示，业务变更使旧状态失效', () => {
    const book = emptyOffice(),
      data = sampleData('arrivals', day);
    data.rows[0].due = '2026-12-10';
    const { alerts, calendar } = evaluate(data, book.prefs, day);
    expect(calendar[0].link).toBe('/work/insight/arrivals?due=2026-12-10');
    expect(alerts[0]).toMatchObject({
      kind: '交期逾期',
      link: calendar[0].link,
    });
    const a = alerts[0];
    book.alarms[a.id] = {
      fingerprint: a.fingerprint,
      notified: '',
      until: '2026-12-26T01:00:00Z',
      state: '稍后',
    };
    expect(marks(a, book, Date.parse('2026-12-26T00:59:00Z'))).toBe('稍后');
    expect(marks(a, book, Date.parse('2026-12-26T01:00:00Z'))).toBe('新提醒');
    book.alarms[a.id].state = '完成';
    expect(marks(a, book)).toBe('完成');
    expect(marks({ ...a, fingerprint: 'different' }, book)).toBe('新提醒');
  });
  it.each([
    'prices',
    'spend',
    'quality',
    'returns',
    'sales',
    'subcontract',
    'payable',
    'batches',
    'stock',
  ] as Subject[])('%s 使用独立阈值产生可回看的事件', (id) => {
    const data = sampleData(id, day);
    const { alerts } = evaluate(
      data,
      { ...emptyOffice().prefs, days: 90, concentration: 20, quality: 100 },
      day,
    );
    expect(alerts.length).toBeGreaterThan(0);
    expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length);
  });
  it('ICS 对中文长行按字节折行并转义换行、标点，截止使用次日', () => {
    const text = calendarText(
      [
        {
          id: 'A',
          title: '材料'.repeat(40) + ',\nEND:VEVENT;',
          kind: '待办',
          day: '2024-02-29',
          link: '/',
        },
      ],
      new Date('2024-02-29T00:00:00Z'),
    );
    expect(
      text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75),
    ).toBe(true);
    expect(text).toContain('DTEND;VALUE=DATE:20240301');
    expect(text.replace(/\r\n /g, '')).toContain('\\,\\nEND:VEVENT\\;');
  });
});
describe('报表及本机归档', () => {
  it('按已结束的自然日、周、月生成，涵盖闰年和跨年', () => {
    expect(reportRange('日报', '2026-01-01', true)).toEqual({
      from: '2025-12-31',
      to: '2025-12-31',
    });
    expect(reportRange('周报', '2026-01-02', true)).toEqual({
      from: '2025-12-22',
      to: '2025-12-28',
    });
    expect(reportRange('月报', '2024-03-01', true)).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
  });
  it.each(reportNames)(
    '%s 真实评分需要原始凭证，其他报告支持离线核算与数据导出',
    async (name) => {
      const promise = prepareReport(
        { name, period: reportRange(name, day), demo: true, today: day },
        new AbortController().signal,
      );
      if (name === '供应商月度评价' || name === '到货及时率') {
        await expect(promise).rejects.toThrow('实际样本');
        return;
      }
      const r = await promise;
      expect(reportText(r)).toContain('虚构演示');
      expect(r.safe).not.toMatch(/云杉|海棠|S001|PO-|示例组织/);
      expect(reportSheets(r)[0].rows[0]).toEqual(['项目', '内容']);
      await expect(archive(r)).rejects.toThrow('不能归档');
    },
  );
  it('取消后不产生部分数据报告', async () => {
    const c = new AbortController();
    c.abort();
    await expect(
      prepareReport(
        { name: '周报', demo: true, period: reportRange('周报', day) },
        c.signal,
      ),
    ).rejects.toThrow();
  });
});
describe('群消息核对', () => {
  const sample: Outgoing = {
    platform: 'wecom',
    endpoint: platforms.wecom.prefix + 'abc123456',
    text: '消息',
    label: '样例群',
    secret: '',
  };
  it('只展示地址尾号，计数按 UTF-8', () => {
    const preview = reviewMessage(sample);
    expect(preview.bytes).toBe(6);
    expect(preview.address).toContain('3456');
    expect(JSON.stringify(preview)).not.toContain('abc12');
  });
  it('没有确认、切换账号、非桌面端均不调用网络', async () => {
    const gen = useKingdeeStore.getState().generation;
    const net = vi.spyOn(globalThis, 'fetch');
    try {
      await expect(sendMessage(sample, false, gen)).rejects.toThrow('核对');
      await expect(sendMessage(sample, true, gen + 1)).rejects.toThrow(
        '连接已变化',
      );
      await expect(sendMessage(sample, true, gen)).rejects.toThrow('桌面端');
      expect(net).not.toHaveBeenCalled();
    } finally {
      net.mockRestore();
    }
  });
  it('拒绝扩展参数、跨平台地址、超长文本与群体提醒', () => {
    for (const diff of [
      { label: '' },
      { secret: 'bad' },
      { endpoint: sample.endpoint + '&test=1' },
      { endpoint: platforms.ding.prefix + '123456789' },
      { text: '文'.repeat(667) },
      { text: '@所有人' },
      { text: '<at user_id="all">' },
    ])
      expect(() => reviewMessage({ ...sample, ...diff })).toThrow();
  });
});
