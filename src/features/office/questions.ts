import {
  insightSchema,
  insightTitle,
  catalog,
  defaultSettings,
  subjects,
  type Subject,
  type InsightSettings,
} from '../insights/registry';
import { analyze } from '../insights/stats';
import {
  group,
  dimensionKey,
  dimensionLabel,
  fmt,
  type DataSet,
} from '../insights/lines';
import { rangeFor, addMonths, move, iso } from '../insights/dates';
export const examples = [
  '明天哪些供应商需要到货？',
  '采购逾期还没收料的有哪些？',
  '本月前 5 家供应商采购额是多少？',
  '近半年涨价超过 8% 的物料',
  '本季度哪些物料退料超过 2 次？',
  '本月来料合格率低于 95% 的供应商',
  '本月售后未结和赔付情况',
  '最近 30 天哪些批次失败了？',
  '库存低于安全量的物料',
  '未来 7 天销售交付缺口',
  '未来 30 天委外完工计划',
  '本周到期的应付款',
  '未来 7 天包材申请待入库',
  '哪些采购申请还没转单',
  '本月收料通知待入库',
  '未来 30 天哪些批次到期',
  '本月到期的应收款',
  '委外领料进度',
];
const rules: [RegExp, Subject][] = [
  [/应收|收款计划|回款/, 'receivable'],
  [/效期|保质期|批次.*到期|临期|过期库存/, 'expiry'],
  [/包材.*入库|包材申请/, 'packages'],
  [/采购申请|请购|申请.*转单/, 'requests'],
  [/收料通知|实收.*入库|收料滞留/, 'receipts'],
  [/(委外|外协|加工商).*领料|领料.*(进度|委外)/, 'feeding'],
  [/应付|未核销|付款计划/, 'payable'],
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
  [/到货|交期|待收|逾期|催货|催单|收料|送货/, 'arrivals'],
];
function integer(input: string) {
  const digits = '零一二三四五六七八九';
  if (/^\d+$/.test(input)) return Number(input);
  if (input === '两') return 2;
  if (input.includes('十')) {
    const [t, u] = input.split('十');
    return (t ? digits.indexOf(t) : 1) * 10 + (u ? digits.indexOf(u) : 0);
  }
  return digits.indexOf(input);
}
export function validatePlan(o: InsightSettings, today: string) {
  const parsed = insightSchema.parse(o);
  if (
    parsed.id === 'returns' &&
    parsed.threshold != null &&
    (!Number.isInteger(parsed.threshold) || parsed.threshold < 2)
  )
    throw new Error('退料复发阈值至少为 2 张单据');
  if (
    ['spend', 'quality'].includes(parsed.id) &&
    parsed.threshold != null &&
    parsed.threshold > 100
  )
    throw new Error('百分比请填写 0 至 100');
  const range = rangeFor(parsed, today);
  if (
    parsed.period === 'custom' &&
    Number(new Date(range.to)) - Number(new Date(range.from)) >
      3 * 366 * 86400000
  )
    throw new Error('自选日期请限制在三年内');
  return parsed;
}
export function planQuestion(raw: string, today: string) {
  const q = raw.trim().replace(/\s+/g, '');
  if (
    !q ||
    q.length > 320 ||
    /删除|删单|提交|审核单|执行脚本|创建订单|自动付款|更新表|撤销|\b(?:insert|delete|drop|update|sql)\b/i.test(
      q,
    )
  )
    throw new Error('仅支持只读问数，试试下方示例或手动选择分析主题');
  const subject = rules.find(([regex]) =>
    regex.test(q.replace(/[“"「][^”"」]+[”"」]/g, '')),
  )?.[1];
  if (!subject)
    throw new Error('暂时无法判断要查询的数据，请选择分析主题或参考下方示例');
  const o = defaultSettings(subject),
    future = catalog[subject].cadence === 'future';
  const days = q.match(
    /(?:近|最近|过去|未来|接下来)([\d零一二三四五六七八九十两]+)[天日]/,
  );
  const months = q.match(/(?:近|最近|过去)([\d一二三四五六七八九十两]+)个?月/);
  const month = today.slice(0, 7) + '-01',
    week = rangeFor({ id: 'spend', period: 'week' }, today).from;
  const between = (start: string, end: string) =>
    Object.assign(o, { period: 'custom', start, end });
  const dates = [
    ...q.matchAll(/(20\d\d)[年/-](\d{1,2})[月/-](\d{1,2})日?/g),
  ].map(([, y, m, d]) => iso([y, m, d].join('-')));
  if (subject !== 'stock') {
    if (dates.length) between(dates[0], dates[1] ?? dates[0]);
    else if (days) {
      const n = integer(days[1]);
      if (n < 1 || n > 365) throw new Error('天数请设置为 1 至 365');
      if (/未来|接下来/.test(days[0])) {
        if (!future) throw new Error('该主题使用历史记录，不能预测未来数据');
        o.days = n;
        o.basis = 'pending';
      } else between(move(today, 1 - n), today);
    } else if (months) {
      const n = integer(months[1]);
      if (n < 1 || n > 36) throw new Error('月数请设置为 1 至 36');
      between(addMonths(month, 1 - n), today);
    } else if (/明天|明日/.test(q)) {
      if (future) Object.assign(o, { days: 1, basis: 'pending', offset: 1 });
      else between(move(today, 1), move(today, 1));
    } else if (/昨天|昨日/.test(q)) between(move(today, -1), move(today, -1));
    else if (/今天|今日/.test(q)) {
      if (future) Object.assign(o, { days: 1, basis: 'pending' });
      else o.period = 'today';
    } else if (/下周/.test(q)) between(move(week, 7), move(week, 13));
    else if (/上周/.test(q)) between(move(week, -7), move(week, -1));
    else if (/近半年|近半年来|过去半年/.test(q))
      between(addMonths(month, -5), today);
    else if (/上个?月/.test(q)) between(addMonths(month, -1), move(month, -1));
    else if (/下个?月/.test(q))
      between(addMonths(month, 1), move(addMonths(month, 2), -1));
    else if (/本周|这周/.test(q)) {
      if (future) between(week, move(week, 6));
      else o.period = 'week';
    } else if (/本月|这个月/.test(q)) {
      if (future) between(month, move(addMonths(month, 1), -1));
      else o.period = 'month';
    } else if (/本季/.test(q)) {
      const start = rangeFor({ id: 'spend', period: 'quarter' }, today).from;
      if (future) between(start, move(addMonths(start, 3), -1));
      else o.period = 'quarter';
    } else if (/今年|本年/.test(q)) {
      if (future)
        between(today.slice(0, 4) + '-01-01', today.slice(0, 4) + '-12-31');
      else o.period = 'year';
    }
    if (future && /逾期|已超期|已过期|过期库存/.test(q)) {
      if (o.period === 'custom' && o.end && o.end >= today)
        o.end = move(today, -1);
      else if (o.period !== 'custom') o.basis = 'overdue';
    }
  }
  const percent = q.match(/(\d+(?:\.\d+)?)[%％]/);
  if (percent && ['prices', 'quality', 'spend'].includes(subject))
    o.threshold = Number(percent[1]);
  if (
    subject === 'prices' &&
    percent &&
    /超过|大于|高于|>/.test(q) &&
    !/>=|≥/.test(q)
  )
    o.strictlyAbove = true;
  if (subject === 'batches' && /失败/.test(q) && !/核实/.test(q))
    o.text = '失败';
  if (subject === 'returns') {
    const n = q.match(
      /(超过|至少|大于|达到|≥)?([\d一二三四五六七八九十两]+)[次张]/,
    );
    if (n) o.threshold = integer(n[2]) + (/超过|大于/.test(n[1]) ? 1 : 0);
  }
  if (subject === 'prices' && /影响|贡献|价差/.test(q)) o.basis = 'impact';
  const top = q.match(/(?:前|top)([\d一二三四五六七八九十两]+)/i);
  if (top) o.limit = integer(top[1]);
  const text = raw.match(/[“"「]([^”"」]{1,100})[”"」]/)?.[1];
  if (text) o.text = text.trim();
  return validatePlan(o, today);
}
const modelSchema = insightSchema.omit({ scope: true }).strict();
export function questionPrompt(question: string, today: string) {
  return {
    system:
      '你是只读查询意图分类器。只输出一个 JSON 对象，不执行命令，不提供 SQL 或代码。id 必须来自下面的主题清单。可选 period 为 today/week/month/quarter/half/year/custom，custom 必须有 start,end 两个 YYYY-MM-DD。未来任务天数用 days（1 至 365），offset 为起始偏移天数，basis 可为 pending（不含逾期）、overdue（仅逾期）、all（含逾期）或 impact（价差贡献）。百分比阈值 threshold 填百分数，提醒次数填整数，limit 为 1 至 100。text 和 buyer 只能引用原问题的字面关键词。无法分类返回 {}。' +
      subjects.map((id) => id + '=' + catalog[id].name).join('，'),
    user: '今天 ' + today + '\n问题 ' + question.trim(),
  };
}
export function parseSuggestion(raw: string, question: string, today: string) {
  let result;
  try {
    result = modelSchema.parse(
      JSON.parse(
        raw
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, ''),
      ),
    );
  } catch {
    throw new Error('模型未返回可用的只读计划，可修改问题或使用本地识别');
  }
  if ([result.text, result.buyer].some((v) => v && !question.includes(v)))
    throw new Error('模型建议包含问题之外的筛选值，已拒绝');
  return validatePlan(
    { ...defaultSettings(result.id), ...result, scope: 'current' },
    today,
  );
}
export function insightsText(data: DataSet, o: InsightSettings, day: string) {
  const parts: string[] = [],
    safe: string[] = [];
  for (const lines of group(data.rows, (r) =>
    dimensionKey(data.id, r),
  ).values()) {
    const stats = analyze({ ...data, rows: lines }, o, day);
    const names = stats.metrics.map(
      (m) =>
        m.name +
        ' ' +
        fmt(m.value, 2) +
        ' ' +
        m.unit +
        (m.hint ? '（' + m.hint + '）' : ''),
    );
    const brief = stats.metrics.map(
      (m) =>
        m.name +
        ' ' +
        fmt(m.value, 2) +
        ' ' +
        (/^[A-Z]{3}$|^(张|行|家|项|个|元|组|%|次)$/.test(m.unit)
          ? m.unit
          : '来源单位') +
        (m.hint ? '（' + m.hint + '）' : ''),
    );
    const primary: Partial<Record<Subject, string>> = {
      quality: '供应商合格率',
      claims: '待跟进厂家',
      batches: '失败环节',
    };
    const focus = primary[data.id];
    const ranking =
      stats.plots.find((p) => p.name === focus) ??
      stats.plots.find((p) => p.type === 'bar' || p.type === 'grid');
    const highlighted = stats.plots.flatMap((p) =>
      p.points
        .filter((m) => m.warning)
        .map((m) => p.name + ' · ' + m.label + ' ' + fmt(m.value, 2) + p.unit),
    );
    const candidates = ranking?.points.filter((p) => p.value != null);
    const top = candidates
      ?.slice(0, Math.min(100, o.limit ?? 5))
      .map(
        (p) =>
          p.label +
          ' ' +
          fmt(p.value, 2) +
          ' ' +
          ranking!.unit +
          (p.detail ? '（' + p.detail + '）' : ''),
      )
      .join('、');
    parts.push(
      [
        dimensionLabel(data.id, lines[0]) + '　' + names.join('，'),
        top ? ranking?.name + '　' + top : '',
        ...highlighted.slice(0, o.limit ?? 5).map((t) => '关注　' + t),
      ]
        .filter(Boolean)
        .join('\n'),
    );
    if (highlighted.length > (o.limit ?? 5))
      parts.push(
        '关注条件共命中 ' + highlighted.length + ' 组，完整内容见图表和导出。',
      );
    safe.push(
      '分组 ' +
        (safe.length + 1) +
        '　' +
        brief.join('，') +
        '。达到关注条件的分组数 ' +
        highlighted.length,
    );
  }
  const head = [insightTitle(o), data.range.from + ' 至 ' + data.range.to].join(
    '　',
  );
  return {
    text: [
      head,
      ...(parts.length ? parts : ['没有符合条件的记录']),
      ...data.notes,
    ].join('\n'),
    safe: [head, ...safe.slice(0, 12)].join('\n'),
  };
}
export const summarySystem =
  '你是采购报表助手。请基于给定的已核算指标撰写简短中文摘要，标注可核查的异常和下一步核对方向。不得推测缺失信息、原因或供应商身份，不额外计算或修改数字，不发出业务指令。';
