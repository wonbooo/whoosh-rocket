import { businessDay } from '@/lib/businessDate';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { rangeFor, move, addMonths, iso, type Range } from '../insights/dates';
import { catalog, defaultSettings, type Subject } from '../insights/registry';
import {
  group,
  dimensionKey,
  dimensionLabel,
  order,
  label,
  fmt,
  type DataSet,
} from '../insights/lines';
import { analyze, type Stats } from '../insights/stats';
import { readData } from '../insights/read';
import { sampleData } from '../insights/sample';
import { supplierScores } from './supplierMetrics';
import { message, updateOffice, useOffice, type Office } from './book';
import type { Sheet } from './files';
import { insightsText } from './questions';
import { cyclesForLeaders, type Action } from '../management/briefing';
export const cycles = ['日报', '周报', '月报', ...cyclesForLeaders] as const;
export const reportNames = [
  ...cycles,
  '供应商月度评价',
  '采购成本变化',
  '到货及时率',
  '售后质量及赔付',
  '委外进度',
  '包材与申请进度',
  '收料滞留',
  '批次效期',
  '应收应付到期',
] as const;
export type ReportName = (typeof reportNames)[number];
export type Cycle = (typeof cycles)[number];
const sources: Record<ReportName, Subject[]> = {
  经营日报: [],
  经营周报: [],
  经营月报: [],
  日报: ['spend', 'arrivals', 'quality', 'batches'],
  周报: ['spend', 'arrivals', 'variance', 'quality', 'returns', 'batches'],
  月报: ['spend', 'arrivals', 'quality', 'returns', 'claims', 'batches'],
  供应商月度评价: [],
  采购成本变化: ['spend', 'prices'],
  到货及时率: [],
  售后质量及赔付: ['quality', 'returns', 'claims'],
  委外进度: ['subcontract', 'feeding'],
  包材与申请进度: ['packages', 'requests'],
  收料滞留: ['receipts'],
  批次效期: ['expiry'],
  应收应付到期: ['receivable', 'payable'],
};
export const contents: Record<ReportName, string> = {
  经营日报: '昨日对照与去年同期，追踪供需、质量、现金与今日待办',
  经营周报: '本周、上周同天数与前 52 周对照，列出库存、逾期与建议',
  经营月报: '采购与订货、质检与退料的同比环比，另列实时库存、资金与处置进展',
  日报: '当日采购、到期仍待收料、检验、下单批次',
  周报: '本周采购、待收、收料入库差异、检验、退料、批次',
  月报: '月度支出与集中度、待收、来料质量、退料复发、售后赔付和批次',
  供应商月度评价: '复用供应商评价的及时率、质量、规模、敏捷性和样本限制',
  采购成本变化: '当月支出和同品相对前五个月加权基价的价差贡献',
  到货及时率: '按订单交期月份、入库或收料凭证日期、宽限天数核算成熟分录',
  售后质量及赔付: '检验质量、采购退料、已导入售后月表的赔付和未结情况',
  委外进度: '按计划完工日核对委外进度、待入库分录和领料状态',
  包材与申请进度:
    '按预计入库日和申请到货日，核对未入库的包材申请与采购申请转单状况',
  收料滞留: '按收料日期列出实收大于入库的未关闭行，核对滞留时长及退拒情况',
  批次效期: '按有效期至核对当前仍有正库存的批次，未维护效期的不纳入',
  应收应付到期: '按计划分期到期日分列正的应收、应付未核销余额，不跨币别抵销',
};
export function reportRange(
  name: ReportName,
  day: string,
  closed = false,
): Range {
  iso(day);
  if (name === '日报' || name === '经营日报') {
    const d = closed ? move(day, -1) : day;
    return { from: d, to: d };
  }
  if (name === '周报' || name === '经营周报') {
    const from = rangeFor({ id: 'spend', period: 'week' }, day).from;
    return closed
      ? { from: move(from, -7), to: move(from, -1) }
      : { from, to: day };
  }
  const m = day.slice(0, 7) + '-01';
  return closed
    ? { from: addMonths(m, -1), to: move(m, -1) }
    : { from: m, to: day };
}
export type Block = {
  title: string;
  rule: string;
  statement: string;
  actions?: Action[];
  stats?: Stats;
  sheet?: Sheet;
  traces?: Sheet;
};
export type Report = {
  title: string;
  period: Range;
  at: string;
  blocks: Block[];
  warnings: string[];
  safe: string;
  demo: boolean;
  unavailable: string[];
};
export function reportText(r: Report) {
  return [
    r.title,
    '生成于 ' + new Date(r.at).toLocaleString(),
    ...r.blocks.flatMap((b) => [b.title, b.statement, b.rule]),
    ...r.warnings.map((n) => '待核对　' + n),
  ].join('\n');
}
export function reportSheets(r: Report, summary = ''): Sheet[] {
  return [
    {
      name: '报告',
      rows: [
        ['项目', '内容'],
        ['标题', r.title],
        ['生成时间', r.at],
        ...r.blocks.flatMap((b) => [
          [b.title, b.statement],
          ['统计口径', b.rule],
        ]),
        ...r.warnings.map((n) => ['待核对', n]),
        ...(summary ? [['模型建议 · 待核实', summary]] : []),
      ],
    },
    {
      name: '指标',
      rows: [
        ['分组', '指标', '数值', '单位'],
        ...r.blocks.flatMap(
          (b) =>
            b.stats?.metrics.map((m) => [b.title, m.name, m.value, m.unit]) ??
            [],
        ),
      ],
    },
    ...r.blocks.flatMap((b, i) =>
      [b.sheet, b.traces].flatMap((v) =>
        v ? [{ ...v, name: i + 1 + '-' + v.name }] : [],
      ),
    ),
  ];
}
const rate = (n: number | null) =>
  n == null ? null : Number((n * 100).toFixed(3));
async function supplierBlock(
  name: ReportName,
  range: Range,
  signal: AbortSignal,
  source: 'instock' | 'receive',
  grace: number,
) {
  const month = range.from.slice(0, 7);
  const { scores, notices } = await supplierScores(
    signal,
    month,
    source,
    grace,
  );
  const title = month + ' · ' + name;
  const rule =
    (source === 'instock' ? '入库日期' : '收料日期') +
    '为实际到达日，按交期月份核算，宽限 ' +
    grace +
    ' 天。及时率只纳入成熟分录，口径不一致或样本不足的供应商不定级。';
  const lineCount = scores.reduce(
    (n, s) => n + (s.portrait.matureSamples ?? 0),
    0,
  );
  const unmatched = scores.reduce((n, s) => n + (s.portrait.unmatched ?? 0), 0);
  if (unmatched)
    notices.push('存在 ' + unmatched + ' 项未匹配或冲突的凭证，需复核分录');
  const valid = scores.filter((s) => s.timeliness != null),
    classified = scores.filter((s) => !!s.rating);
  const statement =
    '涉及 ' +
    scores.length +
    ' 家供应商，成熟分录 ' +
    lineCount +
    ' 行，可核算及时率 ' +
    valid.length +
    ' 家，正式评级 ' +
    classified.length +
    ' 家。';
  const laggers = valid
    .slice()
    .sort((a, b) => a.timeliness! - b.timeliness!)
    .filter((s) => s.timeliness! < 1)
    .slice(0, 4)
    .map((s) => s.supplier + ' ' + fmt(s.timeliness! * 100, 2) + '%');
  const sheet: Sheet = {
    name: '供应商',
    rows: [
      [
        '供应商',
        '成熟分录',
        '及时率 %',
        '检验样本',
        '合格率 %',
        '采购单数',
        '采购额',
        '采购币别',
        '入库额',
        '入库币别',
        '交货天数',
        '逾期行',
        '评分',
        '评级',
        '暂不评级原因',
      ],
      ...scores.map((s) => [
        s.supplier,
        s.portrait.matureSamples,
        rate(s.timeliness),
        s.portrait.inspectionSamples,
        rate(s.quality),
        s.portrait.purchaseOrderCount,
        s.portrait.purchaseAmount,
        s.portrait.purchaseCurrency,
        s.instockAmount,
        s.portrait.currency,
        s.deliveryDays,
        s.portrait.overdueLines,
        s.score,
        s.rating,
        s.withheld.join('、'),
      ]),
    ],
  };
  const traces: Sheet = {
    name: '履约凭证',
    rows: [
      [
        '供应商',
        '订单',
        '分录',
        '物料',
        '计划日',
        '实际日',
        '凭证',
        '凭证分录',
        '匹配方式',
        '及时量',
        '迟到量',
        '未到量',
        '单位',
        '已成熟',
      ],
      ...scores.flatMap((s) =>
        (s.portrait.traces ?? []).map((t) => [
          s.supplier,
          t.billNo,
          t.entryId,
          t.materialNumber,
          t.deliveryDate,
          t.actualDate,
          t.receiptNo,
          t.receiptEntry,
          t.match,
          t.onTimeQty,
          t.lateQty,
          t.undeliveredQty,
          t.unit,
          t.mature ? '是' : '否',
        ]),
      ),
    ],
  };
  return {
    notices,
    safe: statement,
    block: {
      title,
      rule,
      statement:
        statement +
        (laggers.length ? '\n及时率关注项　' + laggers.join('、') : ''),
      sheet,
      traces,
    },
  };
}
interface ReportOptions {
  name: ReportName;
  period: Range;
  today?: string;
  demo?: boolean;
  progress?: (s: string) => void;
  grace?: number;
  source?: 'instock' | 'receive';
}
export async function prepareReport(
  opts: ReportOptions,
  signal: AbortSignal,
): Promise<Report> {
  const { name, period, demo = false, today = businessDay() } = opts;
  if (iso(period.from) > iso(period.to)) throw new Error('请核对报告日期');
  const title =
    (demo ? '虚构演示 · ' : '') +
    name +
    ' · ' +
    period.from +
    ' 至 ' +
    period.to;
  const cadence = cyclesForLeaders.find((v) => v === name);
  if (cadence) {
    const { leaderReport } = await import('../management/leaderReport');
    return leaderReport(
      cadence,
      title,
      period,
      today,
      demo,
      signal,
      opts.progress,
    );
  }
  const blocks: Block[] = [],
    warnings: string[] = [],
    safe: string[] = [],
    unavailable: string[] = [];
  if (!sources[name].length) {
    if (demo) throw new Error('供应商评分需要实际样本与凭证，请连接金蝶');
    const scored = await supplierBlock(
      name,
      period,
      signal,
      opts.source ?? 'instock',
      opts.grace ?? 2,
    );
    blocks.push(scored.block);
    safe.push(scored.safe);
    warnings.push(...scored.notices);
  }
  for (const id of sources[name]) {
    signal.throwIfAborted();
    const range =
      id === 'prices'
        ? { from: addMonths(period.from, -5), to: period.to }
        : period;
    const options = defaultSettings(id);
    if (id === 'prices') options.basis = 'impact';
    const descriptor = id === 'arrivals' ? '交期内仍待收料' : catalog[id].name;
    let data: DataSet;
    try {
      if (demo) {
        const sample = sampleData(id, period.to);
        data = {
          ...sample,
          range,
          rows: sample.rows.filter((r) => {
            const d = (catalog[id].cadence === 'future' ? r.due : r.date) ?? '';
            return id === 'claims'
              ? d === range.from.slice(0, 7)
              : d >= range.from && d <= range.to;
          }),
        };
      } else data = await readData(options, signal, { range, today });
    } catch (e) {
      signal.throwIfAborted();
      unavailable.push(descriptor);
      warnings.push(descriptor + ' · ' + message(e));
      continue;
    }
    signal.throwIfAborted();
    if (
      id === 'prices' &&
      !data.rows.some((r) => r.date.startsWith(period.from.slice(0, 7)))
    )
      data = {
        ...data,
        rows: [],
        notes: [...data.notes, '本月无可比金额，不用其他月份替代'],
      };
    const rule =
      data.source +
      ' · ' +
      range.from +
      ' 至 ' +
      range.to +
      '。' +
      catalog[id].rule +
      (['arrivals', 'subcontract'].includes(id)
        ? '数量为生成时的当前剩余量。'
        : '');
    warnings.push(...data.notes.map((n) => descriptor + ' · ' + n));
    if (!data.rows.length) {
      blocks.push({
        title: descriptor,
        rule,
        statement: '来源未返回符合条件的记录。',
      });
      continue;
    }
    for (const rows of group(data.rows, (r) => dimensionKey(id, r)).values()) {
      const section = { ...data, rows, notes: [] };
      const stats = analyze(section, options, today);
      const info = insightsText(section, options, today);
      const keys = order.filter((k) => rows.some((r) => r[k] != null));
      const sheet = {
        name: descriptor,
        rows: [
          keys.map((k) => label(id, k)),
          ...rows.map((r) => keys.map((k) => r[k])),
        ],
      };
      blocks.push({
        title: descriptor + ' · ' + dimensionLabel(id, rows[0]),
        statement: info.text.split('\n').slice(1).join('\n'),
        rule,
        stats,
        sheet,
      });
      safe.push(info.safe);
    }
  }
  if (!blocks.length)
    throw new Error('没有可用的完整来源。' + warnings.join(' · '));
  return {
    title,
    period,
    blocks,
    warnings,
    unavailable,
    safe: [title, ...safe].join('\n').slice(0, 10000),
    demo,
    at: new Date().toISOString(),
  };
}
export async function archive(
  r: Report,
  auto = false,
  generation = useKingdeeStore.getState().generation,
) {
  if (r.demo) throw new Error('虚构示例不能归档');
  if (auto && r.unavailable.length)
    throw new Error('缺少来源，已暂停自动归档。' + r.unavailable.join('、'));
  const text = reportText(r);
  if (text.length > 64000) throw new Error('报告过长，请缩小范围或导出 Excel');
  await updateOffice((d) => {
    if (auto && d.reports.some((x) => x.title === r.title)) return;
    d.reports = [
      { title: r.title, text, at: r.at },
      ...d.reports.filter((v) => v.title !== r.title),
    ].slice(0, 120);
  }, generation);
}
export async function runReports(
  schedule: Office['schedule'],
  signal: AbortSignal,
  day = businessDay(),
) {
  const generation = useKingdeeStore.getState().generation;
  for (const name of schedule) {
    signal.throwIfAborted();
    const period = reportRange(name, day, true);
    const title = name + ' · ' + period.from + ' 至 ' + period.to;
    if (useOffice.getState().book.reports.some((v) => v.title === title))
      continue;
    try {
      const report = await prepareReport({ name, period, today: day }, signal);
      signal.throwIfAborted();
      if (!useOffice.getState().book.schedule.includes(name)) continue;
      await archive(report, true, generation);
      await updateOffice((b) => {
        delete b.updated['report-error-' + name];
      }, generation);
    } catch (e) {
      if (signal.aborted) return;
      await updateOffice((b) => {
        b.updated['report-error-' + name] = message(e).slice(0, 40);
      }, generation);
    }
  }
}
