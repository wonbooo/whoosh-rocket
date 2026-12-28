import type { Sheet } from '../office/files';
import { sources } from './sources';
import {
  dated,
  detailKeys,
  grainOf,
  labelOf,
  sceneRange,
  scopeText,
} from './settings';
import type { Scenario } from './definition';
import type { ScenarioRow } from './rows';
import type { Run } from './run';
import type { SliceOptions, Summary } from './aggregate';

export function originStatus(scene: Scenario, run: Run, source = '') {
  const requested = scene.sources.filter((id) => !source || source === id);
  const absent = requested.filter(
    (id) => !run.perSource.some((x) => x.source === id),
  );
  const empty = requested.filter((id) =>
    run.perSource.some((x) => x.source === id && !x.count),
  );
  const labels = (ids: typeof requested) =>
    ids.map((id) => sources[id].label).join('、');
  const note =
    !requested.length || absent.length
      ? '来源未核实 · ' + (labels(absent) || source)
      : empty.length === requested.length
        ? '当前范围未取到记录，请核对日期、条件和访问权限。'
        : empty.length
          ? '来源缺行 · ' +
            labels(empty) +
            '。已保留其他来源的明细，合并结果暂不计算。'
          : '';
  return { note, hold: !!note };
}
export function rangeText(scene: Scenario, run: Run) {
  if (run.single) return '同一来源记录 · 不限日期';
  if (!dated(scene)) return '当前快照';
  const r = sceneRange(run.options, run.day);
  return r.from + ' 至 ' + r.to;
}
export function gridOf(scene: Scenario, rows: ScenarioRow[]) {
  const keys = detailKeys(scene);
  return {
    headers: keys.map((k) => labelOf(scene, k)),
    rows: rows.map((row) => keys.map((k) => row.values[k] ?? null)),
  };
}
export function notesFor(scene: Scenario) {
  const m = scene.metric;
  if (m.kind === 'rate')
    return (
      labelOf(scene, m.field!) +
      '合计 ÷ ' +
      labelOf(scene, m.denominator!) +
      '合计 × 100%。只统计分子有值且分母为正的行。'
    );
  if (m.kind === 'documents')
    return '按来源、组织和单头主键去重。一张单据可能分布在多个组，分组单数不能直接相加。';
  if (m.kind === 'sum')
    return (
      labelOf(scene, m.field!) +
      '按' +
      (scene.sources.includes('voucher')
        ? '账簿和本位币'
        : m.unit === 'currency'
          ? '币别'
          : '单位') +
      '分别汇总。缺失或无效值不按零处理。'
    );
  return '按符合条件的来源行数统计。';
}
export function scenarioSheets(
  scene: Scenario,
  run: Run,
  sum: Summary,
  o: SliceOptions,
): Sheet[] {
  const model = gridOf(scene, sum.details);
  const status = originStatus(scene, run, o.source);
  const origin = run.perSource.find((x) => x.source === o.source);
  const title = run.demo ? '虚构示例' : '当前组织';
  const unit = sum.unit || '不区分';
  const field = sum.metric.label + (sum.metric.kind === 'rate' ? '（%）' : '');
  return [
    {
      name: '口径说明',
      headerRow: null,
      rows: [
        ['业务场景', scene.name],
        ['数据来源', title],
        ['组织', run.org],
        ['核对基准日', run.day],
        ['取数范围', rangeText(scene, run)],
        ['读取口径', scopeText(scene) + ' · ' + grainOf(scene)],
        ['业务说明', scene.purpose],
        ['默认指标', scene.metric.label],
        ['计算方式', notesFor(scene)],
        [
          '观察天数',
          scene.check?.calculated?.includes('天')
            ? (run.options.horizon ?? 30)
            : '不适用',
        ],
        ['精确单号或编码', run.exact || '不限'],
        ['筛选内容', o.search || '不限'],
        ['来源筛选', origin ? sources[origin.source].label : '全部'],
        ['仅看关注', o.only ? '是' : '否'],
        ['分组', labelOf(scene, o.group)],
        ['指标', field],
        ['计量口径', unit],
        ['明细分组', sum.category || '全部'],
        ['所选口径总计', status.hold ? null : sum.stats.value],
        ['未参与指标的行数', sum.stats.skipped],
        ['符合分组统计的行数', sum.stats.rows],
        ['明细行数', sum.details.length],
        ['来源表单', '筛选前读取行数', '无子项或已作废'],
        ...run.perSource.map((x) => [
          sources[x.source].label,
          x.count,
          x.omitted,
        ]),
        ['来源情况', status.note || '所选来源均有记录'],
        [
          '数据状态',
          run.demo
            ? '虚构示例'
            : status.hold
              ? '数据不完整'
              : run.omitted || status.note
                ? '待核实'
                : '已读取，尚需独立标准核对',
        ],
        ...Object.entries(o.filters ?? {})
          .filter(([, v]) => v)
          .map(([k, v]) => [labelOf(scene, k) + '包含', v]),
      ],
    },
    {
      name: title + '分组统计',
      columns:
        sum.metric.kind === 'rate' ? [{}, { format: 'points' }] : undefined,
      rows: [
        [
          labelOf(scene, o.group),
          field,
          '计量口径',
          '单据或档案数',
          '总行数',
          '关注行数',
          '未参与指标',
        ],
        ...sum.groups.map((g) => [
          g.name,
          status.hold ? null : g.value,
          unit,
          g.docs,
          g.rows,
          g.attention,
          g.skipped,
        ]),
      ],
    },
    { name: title + '来源明细', rows: [model.headers, ...model.rows] },
  ];
}
