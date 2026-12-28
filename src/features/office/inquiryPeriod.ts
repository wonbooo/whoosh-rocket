import { addMonths, iso, move, rangeFor, type Range } from '../insights/dates';
import {
  catalog,
  type InsightSettings,
  type Subject,
} from '../insights/registry';

const rules: [RegExp, Subject][] = [
  [/应收|收款计划|回款/, 'receivable'],
  [/效期|保质期|批次.*到期|临期|过期库存/, 'expiry'],
  [/包材.*入库|包材申请/, 'packages'],
  [/采购申请|请购|申请.*转单/, 'requests'],
  [/收料通知|实收.*入库|收料滞留/, 'receipts'],
  [/(委外|外协|加工商).*领料|领料.*(进度|委外)/, 'feeding'],
  [/应付|未核销|付款计划|要付|该付|需付|待付/, 'payable'],
  [/委外|外协|加工商/, 'subcontract'],
  [/销售|客户交付|待发货|发货缺口/, 'sales'],
  [/低库存|在库|库存|补货|可用量/, 'stock'],
  [/批次|分单|下单失败|操作耗时/, 'batches'],
  [/售后|客诉|赔付|索赔/, 'claims'],
  [/退料|采购退货|退货复发/, 'returns'],
  [/涨价|价格|价差|降价|成本变化|涨幅/, 'prices'],
  [/入库差|收料.*入库|待入库|入库.*收料/, 'variance'],
  [/来料|合格|检验|质量|不良/, 'quality'],
  [/支出|采购额|采购金额|集中度|单一供方|采购占比|花了|花费/, 'spend'],
  [/到货|交期|待收|逾期|催货|催单|收料|送货|到期没到|到期未到/, 'arrivals'],
];
export function questionSubject(raw: string) {
  const q = raw.replace(/\s+/g, '').replace(/[“"「][^”"」]+[”"」]/g, '');
  return rules.find(([regex]) => regex.test(q))?.[1];
}

export function integer(input: string) {
  const digits = '零一二三四五六七八九';
  if (/^\d+$/.test(input)) return Number(input);
  if (input === '两') return 2;
  if (!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(input))
    return input.length === 1 ? digits.indexOf(input) : -1;
  const [t, u] = input.split('十');
  return (t ? digits.indexOf(t) : 1) * 10 + (u ? digits.indexOf(u) : 0);
}
const invalid =
  '时间范围未识别或有多种含义，请写完整起止日期，或手动选择统计范围';
type Period = Range & {
  period?: InsightSettings['period'];
  ahead?: number;
  offset?: number;
};
function duration(from: string, n: number): Period {
  return { from, to: move(addMonths(from, n), -1) };
}
function parseYear(token: string | undefined, year: number) {
  return token
    ? ((
        {
          去年: year - 1,
          上年: year - 1,
          前年: year - 2,
          明年: year + 1,
          今年: year,
          本年: year,
        } as Record<string, number>
      )[token] ?? Number(token.replace('年', '')))
    : year;
}
// Keep date parsing independent of model and user-provided supplier names.
export function inquiryPeriod(
  raw: string,
  today: string,
  future: boolean,
): Period | undefined {
  let q = raw.replace(/[“"「][^”"」]+[”"」]/g, '').replace(/\s+/g, '');
  const year = Number(today.slice(0, 4)),
    month = today.slice(0, 7) + '-01';
  const week = rangeFor({ id: 'spend', period: 'week' }, today).from;
  const quarter = rangeFor({ id: 'spend', period: 'quarter' }, today).from;
  const ranges: Period[] = [];
  const add = (p: Period) => {
    ranges.push(p);
    return ' ';
  };
  const relative = (n: number) => ({
    from: move(today, n),
    to: move(today, n),
  });
  const current = (from: string, to: string, period: Period['period']) =>
    future ? { from, to } : { from, to: today, period };
  const absolute = (y: number, m: string, d: string) =>
    iso([y, integer(m), integer(d)].join('-'));
  q = q.replace(
    /((?:19|20)\d{2}年|去年|今年|本年|上年|前年|明年)?(\d{1,2})月(\d{1,2})[日号]?(?!\d)|((?:19|20)\d{2})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/g,
    (_whole, y, m, d, yy, mm, dd) => {
      const resolvedYear = y
        ? parseYear(y, year)
        : yy
          ? Number(yy)
          : Number(ranges.at(-1)?.from.slice(0, 4) ?? year);
      const from = absolute(resolvedYear, m ?? mm, d ?? dd);
      return add({ from, to: from });
    },
  );
  q = q.replace(
    /(?:最近|近|过去|未来|接下来)([\d零一二三四五六七八九十两]+)([天日]|个?月|个?季度|周|年)/g,
    (full, n: string, unit: string) => {
      const k = integer(n),
        ahead = /未来|接下来/.test(full);
      if (k < 1) throw new Error(invalid);
      if (unit === '天' || unit === '日' || unit === '周') {
        const days = k * (unit === '周' ? 7 : 1);
        if (days > 365) throw new Error('天数请设置为 1 至 365');
        return add(
          ahead
            ? { from: today, to: move(today, days - 1), ahead: days }
            : { from: move(today, 1 - days), to: today },
        );
      }
      const months = k * (unit.endsWith('季度') ? 3 : unit === '年' ? 12 : 1);
      if (months > 36) throw new Error('月数请设置为 1 至 36');
      const from = unit.endsWith('季度')
        ? quarter
        : unit === '年'
          ? year + '-01-01'
          : month;
      return add(
        ahead
          ? duration(from, months)
          : {
              from: addMonths(
                from,
                (unit.endsWith('季度') ? 3 : unit === '年' ? 12 : 1) - months,
              ),
              to: today,
            },
      );
    },
  );
  q = q.replace(/(?:最近|近|过去)半年(?:来)?/g, () =>
    add({ from: addMonths(month, -5), to: today }),
  );
  q = q.replace(
    /((?:19|20)\d\d年|今年|本年|去年|上年|前年|明年)?(?:第?([一二三四1-4])季度|[Qq]([1-4])|([上下])半年|([\d一二三四五六七八九十]{1,2})月(?![份]?\d))/g,
    (_full, y, qn, en, half, m) => {
      const n = half
        ? half === '上'
          ? 1
          : 7
        : m
          ? integer(m)
          : integer(qn ?? en) * 3 - 2;
      return add(
        duration(
          absolute(parseYear(y, year), String(n), '1'),
          half ? 6 : m ? 1 : 3,
        ),
      );
    },
  );
  q = q.replace(/((?:19|20)\d\d)[-/](\d{1,2})(?![-/\d])/g, (_full, y, m) =>
    add(duration(absolute(Number(y), m, '1'), 1)),
  );
  q = q.replace(
    /上上季度|上个?季度?|下个?季度?|本季度?|这(?:个)?季度?|上上月|上个?月|下个?月|本月|这个月|上周|下周|本周|这周|昨天|昨日|前天|今天|今日|明天|明日|后天|今年|本年|去年|上年|前年|明年|(?:19|20)\d{2}年/g,
    (s) => {
      if (s.includes('季'))
        return add(
          /^[本这]/.test(s)
            ? current(quarter, duration(quarter, 3).to, 'quarter')
            : duration(
                addMonths(
                  quarter,
                  s.startsWith('上上') ? -6 : s.startsWith('上') ? -3 : 3,
                ),
                3,
              ),
        );
      if (s.endsWith('月'))
        return add(
          /^[本这]/.test(s)
            ? current(month, duration(month, 1).to, 'month')
            : duration(
                addMonths(
                  month,
                  s.startsWith('上上') ? -2 : s.startsWith('上') ? -1 : 1,
                ),
                1,
              ),
        );
      if (s.endsWith('周'))
        return add(
          /^[本这]/.test(s)
            ? current(week, move(week, 6), 'week')
            : {
                from: move(week, s === '上周' ? -7 : 7),
                to: move(week, s === '上周' ? -1 : 13),
              },
        );
      if (s.endsWith('年'))
        return add(
          /^[本今]/.test(s)
            ? current(year + '-01-01', year + '-12-31', 'year')
            : duration(parseYear(s, year) + '-01-01', 12),
        );
      const offset = s.startsWith('昨')
        ? -1
        : s === '前天'
          ? -2
          : s === '后天'
            ? 2
            : s.startsWith('明')
              ? 1
              : 0;
      return add({
        ...relative(offset),
        ...(future && offset >= 0
          ? { ahead: 1, offset }
          : offset === 0
            ? { period: 'today' as const }
            : {}),
      });
    },
  );
  if (
    /(?:\d|[一二三四五六七八九十])(?:年|个?月|日|号|季度|天|周)|[本上下这半每]年|季度|[本上下]个?星期|(?:近|未来|过去|最近|接下来).{0,5}(?:月|天|周|年)|年初|年底|月初|月底|年末|月末|[Qq]\d|(?:19|20)\d{2}[-/年]|至今|以来|同期|上旬|中旬|下旬/.test(
      q,
    )
  )
    throw new Error(invalid);
  if (ranges.length === 0) return;
  if (ranges.length === 2 && / (?:至|到|[-~～—]) /.test(q)) {
    const [{ from }, { to }] = ranges;
    if (from > to) throw new Error('请核对日期先后顺序');
    return { from, to };
  }
  if (
    ranges.length !== 1 ||
    / (?:至|到(?!(?:货|期|账|仓|店)))|(?:至|从) $| (?:之前|之后|以前|以后)/.test(
      q,
    )
  )
    throw new Error(invalid);
  return ranges[0];
}

export function withQuestionPeriod(
  options: InsightSettings,
  question: string,
  today: string,
): InsightSettings {
  const future = catalog[options.id].cadence === 'future';
  const p = inquiryPeriod(question, today, future);
  const o = { ...options };
  if (p) {
    if (
      catalog[o.id].cadence === 'live' &&
      (p.from !== today || p.to !== today)
    )
      throw new Error('该主题只提供当前库存快照，请改用业务流水查询历史期间');
    if (!future && (p.ahead || p.from > today))
      throw new Error('该主题使用历史记录，不能预测未来数据');
    delete o.start;
    delete o.end;
    delete o.period;
    delete o.offset;
    if (future) o.basis = 'pending';
    if (p.ahead) Object.assign(o, { days: p.ahead, offset: p.offset ?? 0 });
    else if (p.period) o.period = p.period;
    else Object.assign(o, { period: 'custom', start: p.from, end: p.to });
  }
  if (
    future &&
    /逾期|已超期|已过期|过期库存|到期没到|到期未到/.test(
      question.replace(/[“"「][^”"」]+[”"」]/g, ''),
    )
  ) {
    if (p && p.from >= today) throw new Error('逾期需早于今天，请更改查询范围');
    if (o.period === 'custom' && o.end && o.end >= today)
      o.end = move(today, -1);
    else if (o.period !== 'custom') o.basis = 'overdue';
  }
  return o;
}
