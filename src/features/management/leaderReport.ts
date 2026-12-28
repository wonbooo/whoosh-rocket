import { move, distance, type Range } from '../insights/dates';
import { sampleData } from '../insights/sample';
import { fmt, group, key, sum, type Line } from '../insights/lines';
import { readData } from '../insights/read';
import { defaultSettings } from '../insights/registry';
import { discrepancy } from '../insights/controls';
import { demoRun } from '../scenarios/demo';
import { readScenario } from '../scenarios/run';
import { type ScenarioSettings } from '../scenarios/settings';
import { message, useOffice } from '../office/book';
import type { Block, Report } from '../office/reports';
import { inventoryReport, planDefaults } from '../operations/inventory';
import { tradeDefaults } from '../operations/trade';
import { demoBook } from '../operations/demo';
import { liveBook } from '../operations/live';
import { lastEvent, overDue } from './cases';
import {
  metrics,
  periodBlocks,
  snapshotBlock,
  seriesLabels,
  windows,
  snapshots,
  type Cadence,
  type Metric,
  type Snapshot,
  type Sample,
  type Action,
} from './briefing';

async function periodData(
  id: Metric,
  window: Range,
  day: string,
  index: number,
  demo: boolean,
  signal: AbortSignal,
): Promise<Sample> {
  if (id === 'orders') {
    const options: ScenarioSettings = {
      id: 'biz-sales-book',
      period: 'custom',
      start: window.from,
      end: window.to,
    };
    const data = demo
      ? demoRun(options, day)
      : await readScenario(options, signal, undefined, undefined, false, true);
    const rows = data.rows.map(({ key: id, values: v }): Line => ({
      id,
      org: String(v.org),
      bill: String(v.bill),
      fid: String(v.fid),
      entry: String(v.entry),
      date: String(v.date),
      vendorName: String(v.customer ?? ''),
      item: String(v.item ?? ''),
      unit: String(v.unit ?? ''),
      qty: typeof v.qty === 'number' ? v.qty : undefined,
      amount: typeof v.amount === 'number' ? v.amount : undefined,
      currency: String(v.currency ?? ''),
    }));
    return {
      window,
      rows,
      notes: data.omitted ? [data.omitted + ' 个空分录未计入'] : [],
    };
  }
  if (!demo) {
    const data = await readData(defaultSettings(id), signal, {
      range: window,
      today: day,
      verifyEnd: true,
    });
    return { window, rows: data.rows, notes: data.notes };
  }
  const rows = sampleData(id, window.to).rows.map((r, i) => {
    const date = move(window.from, i % (1 + distance(window.to, window.from)));
    if (id === 'spend')
      return { ...r, date, amount: r.amount! * [1, 0.8, 1.25][index] };
    if (id === 'quality')
      return { ...r, date, good: r.good! + index, bad: r.bad! - index };
    return { ...r, date };
  });
  return { window, rows, notes: [] };
}
export async function leaderReport(
  name: Cadence,
  title: string,
  period: Range,
  day: string,
  demo: boolean,
  signal: AbortSignal,
  progress?: (s: string) => void,
): Promise<Report> {
  const blocks: Block[] = [],
    safe: string[] = [],
    actions: Action[] = [],
    warnings: string[] = [],
    unavailable: string[] = [];
  const ranges = windows(name, period);
  const check = () => signal.throwIfAborted();
  const fail = (key: string, e: unknown) => {
    check();
    unavailable.push(key);
    warnings.push(key + ' · ' + message(e));
  };
  let sources = 0;
  for (const id of Object.keys(metrics) as Metric[]) {
    const samples: Sample[] = [];
    for (const [i, r] of ranges.entries()) {
      check();
      const key = metrics[id] + ' · ' + seriesLabels[i];
      progress?.(key);
      try {
        const sample = await periodData(id, r, day, i, demo, signal);
        check();
        samples.push(sample);
        sources++;
        warnings.push(...sample.notes.map((n) => key + ' · ' + n));
      } catch (e) {
        fail(key, e);
        samples.push({ error: message(e), window: r, notes: [] });
      }
    }
    blocks.push(...periodBlocks(id, samples, actions, safe, unavailable));
  }
  const to = move(day, 6);
  for (const id of Object.keys(snapshots) as Snapshot[]) {
    check();
    progress?.(snapshots[id]);
    try {
      const data = demo
        ? sampleData(id, day)
        : await readData(defaultSettings(id), signal, {
            today: day,
            verifyEnd: true,
            range: { from: '1900-01-01', to },
          });
      check();
      warnings.push(...data.notes.map((n) => snapshots[id] + ' · ' + n));
      const rows = demo
        ? data.rows.filter((r) => r.due && r.due <= to)
        : data.rows;
      if (rows.some((r) => discrepancy(id, r)))
        throw new Error('余额与原始分期或数量不符，暂停汇总');
      const block = snapshotBlock(id, rows, day, to, actions);
      blocks.push(block);
      sources++;
      safe.push(block.title + ' · ' + block.statement);
    } catch (e) {
      fail(snapshots[id], e);
      blocks.push({
        title: snapshots[id],
        statement: '来源不可用，见报告顶部说明。',
        rule: '未计入本次计算。',
      });
    }
  }
  check();
  progress?.('库存核对与库龄');
  try {
    const stock = demo
      ? demoBook('aging', day)
      : await liveBook('aging', day, '', tradeDefaults, signal, true);
    check();
    const report = inventoryReport(stock, planDefaults);
    const list = report.byItem;
    const issues = list.filter((v) => v.pts.some((t) => t.issue));
    const held = list.filter((v) => v.idle != null && v.idle > 0);
    const unknown = list.filter((v) => v.idle == null);
    warnings.push(...stock.notes, ...report.notes);
    if (unknown.length)
      warnings.push(
        '库龄未核全 ' +
          unknown.length +
          ' 组，请补齐库存参数与收发流水。呆滞金额只列已核分组。',
      );
    if (!stock.tables.policy || !stock.tables.moves)
      warnings.push('未取得完整库存参数和收发流水，库存快照无法推算历史库龄。');
    if (issues.length)
      actions.push({
        risk: issues.length + ' 组库存可用量待核',
        step: '逐行核对预留、冻结、质检及其他限制',
        role: '仓库人员',
        route: '/work/accuracy?scene=biz-stock-check',
        weight: 1,
      });
    if (held.length)
      actions.push({
        risk: held.length + ' 组库存存在呆滞',
        step: '复核最后出库日期与库存成本，安排消化计划',
        role: '仓库人员',
        route: '/work/aging',
        weight: 3,
      });
    const frozen = Array.from(
      group(
        held.filter((v) => v.idleValue != null && v.policy?.currency),
        (v) => key(v.r.org, v.policy?.currency),
      ).values(),
      (g) =>
        fmt(
          sum(g, (v) => v.idleValue!),
          2,
        ) +
        ' ' +
        g[0].policy?.currency,
    );
    const statement =
      '快照 ' +
      day +
      ' 共 ' +
      list.length +
      ' 组，可用量待核 ' +
      issues.length +
      ' 组，已核库龄 ' +
      (list.length - unknown.length) +
      ' 组' +
      (unknown.length < list.length
        ? '，含呆滞 ' + held.length + ' 组'
        : '，呆滞待核') +
      (frozen.length ? '。已计价呆滞占用 ' + frozen.join('、') : '');
    blocks.push({
      title: '库存与呆滞 · 当前快照',
      rule: '按组织、货主、仓库、物料、规格及单位核对。仅余额可核的先进先出库存层参与 90 天呆滞判定。',
      statement,
      sheet: {
        name: '库存',
        rows: [
          [
            '组织',
            '仓库',
            '货主',
            '物料',
            '规格',
            '单位',
            '数量',
            '可用量',
            '呆滞量',
            '估算占用',
            '币别',
            '核对说明',
          ],
          ...list.map((v) => [
            v.r.org,
            v.r.warehouse,
            v.r.owner,
            v.r.item,
            v.r.spec,
            v.r.unit,
            v.qty,
            v.plan.free,
            v.idle,
            v.idleValue,
            v.policy?.currency,
            v.issue || v.pts.find((t) => t.issue)?.issue,
          ]),
        ],
      },
    });
    safe.push(statement);
    sources++;
  } catch (e) {
    fail('库存', e);
  }
  check();
  if (!sources) throw new Error('没有成功读取任何经营来源，请核对连接及权限。');
  if (!demo) {
    const pending = (useOffice.getState().book.cases ?? []).filter(
      (c) => lastEvent(c).state !== '已关闭' && !c.demo,
    );
    const overdue = pending.filter((c) => overDue(c, day));
    if (overdue.length)
      actions.push({
        risk: overdue.length + ' 项异常已逾期',
        step: '核对责任人、承诺与关闭证据',
        role: '采购主管',
        route: '/work/cases',
        weight: 1,
      });
    blocks.push({
      title: '异常处置 · 本机',
      rule: '按当前登录身份和组织，统计生成时尚未关闭的异常。',
      statement:
        '待处理 ' + pending.length + ' 项，逾期 ' + overdue.length + ' 项。',
      sheet: {
        name: '异常跟进',
        rows: [
          ['事项', '来源', '状态', '负责人', '截止日', '承诺日'],
          ...pending.map((v) => [
            v.title,
            v.type,
            lastEvent(v).state,
            lastEvent(v).owner,
            lastEvent(v).due,
            lastEvent(v).promise,
          ]),
        ],
      },
    });
  }
  const missing = Array.from(new Set(unavailable));
  if (missing.length)
    actions.push({
      risk: missing.length + ' 个分组或来源未核全',
      step: '先核对授权、日期与来源差异，再据此决策',
      role: '数据管理员',
      route: '/work/accuracy',
      weight: 0,
    });
  actions.sort((a, b) => a.weight - b.weight);
  const summary = actions.length
    ? '建议跟进 ' +
      actions.length +
      ' 项。' +
      actions
        .slice(0, 3)
        .map((a) => a.risk + '，' + a.step)
        .join('。')
    : '本次已读取的范围未触发跟进规则。';
  blocks.unshift({
    title: '经营摘要与建议',
    statement: summary,
    rule: '提示条件包括单家占比至少 50%、采购额增长超过 10%、订货额下降超过 10%、合格率低于 95% 或下降超过 3 个百分点。周同比采用前 52 周，余额为生成时快照。',
    actions,
    sheet: {
      name: '行动建议',
      rows: [
        ['事项', '建议处理', '建议岗位', '参考单据'],
        ...actions.map((a) => [a.risk, a.step, a.role, a.bill]),
      ],
    },
  });
  return {
    title,
    period,
    blocks,
    at: new Date().toISOString(),
    warnings,
    demo,
    unavailable: missing,
    safe: [title, ...safe, '建议跟进 ' + actions.length + ' 项']
      .join('\n')
      .slice(0, 10000),
  };
}
