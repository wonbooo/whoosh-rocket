import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useDecision } from '@/components/shared/useDecision';
import { Card, Notice } from '../office/Common';
import { message, updateOffice, useOffice } from '../office/book';
import { scenarios } from '../scenarios/registry';
import {
  dated,
  dimensions,
  labelOf,
  periods,
  measures,
} from '../scenarios/settings';
import { commonFilters } from '../scenarios/flowContext';
import { sources } from '../scenarios/sources';
import { readScenario, type Run } from '../scenarios/run';
import { demoRun } from '../scenarios/demo';
import { originStatus } from '../scenarios/output';
import { scenarioPath } from '../scenarios/sections';
import { ChartPicker } from '../analysis/ChartPicker';
import { ChartSettings } from '../analysis/ChartSettings';
import { CHART_TYPES } from '../analysis/chartSpec';
import { chartName } from '../analysis/chartGuide';
import { useBoardTheme } from '../analysis/themes';
import { fieldNeeds } from '../analysis/presentation';
import type { ChartType } from '../analysis/types';
import { Field, Pick, Tabs } from './Kit';
import { useJob } from './useJob';
import { modes, type LabConfig, type LabRecord } from './labRecord';
import {
  defaultLab,
  sliceScene,
  usable,
  settings,
  validateLab,
  eligibleScenes,
  recommend,
  typeOf,
  compareSlices,
} from './lab';
import type { LabTransfer } from './labTransfer';
import LinkedPlot from './LinkedPlot';

type Options<T extends string> = {
  name: string;
  value: T;
  change: (v: T) => void;
  items: Array<readonly [T, string]>;
};
function List<T extends string>({ name, value, change, items }: Options<T>) {
  return (
    <label className="wo-label">
      {name}
      <select
        aria-label={name}
        className="wo-field"
        value={value}
        onChange={(e) => change(e.target.value as T)}
      >
        {items.map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}
const index = Object.entries(measures) as [keyof typeof measures, string][];
const otherKinds: ChartType[] = [
  'bar',
  'bar-horizontal',
  'line-points',
  'point',
  'lollipop',
  'area',
  'kpi',
];
const periodsList = Object.entries(periods) as [keyof typeof periods, string][];
export default function SceneStudio({
  transfer,
  initial,
  expired,
}: {
  transfer?: LabTransfer;
  initial?: LabRecord;
  expired?: boolean;
}) {
  const online = useKingdeeStore((s) => !!s.sessionId);
  const day = useBusinessDay(),
    job = useJob(),
    theme = useBoardTheme();
  const records = useOffice((s) => s.book.labTemplates);
  const decision = useDecision();
  const [config, set] = useState<LabConfig>(() => {
    if (initial) {
      try {
        return validateLab(initial.config);
      } catch {
        return defaultLab(usable(''));
      }
    }
    return defaultLab(usable(transfer?.run.options.id ?? ''), transfer);
  });
  const c = useDeferredValue(config);
  const [title, rename] = useState(initial?.name ?? ''),
    [data, load] = useState<Run | undefined>(transfer?.run),
    [peer, compare] = useState<Run>(),
    [term, search] = useState(''),
    [opened, focus] = useState(initial?.name ?? '');
  const [version, refresh] = useState(0);
  const s = usable(config.id),
    t = usable(config.other);
  const dims = dimensions(s);
  const a = useMemo(
    () => (data && data.options.id === c.id ? sliceScene(c, data) : undefined),
    [c, data],
  );
  const second = c.id === c.other ? data : peer;
  const pair = useMemo(() => {
    if (!a || c.mode === '单图' || !second || second.options.id !== c.other)
      return {};
    try {
      const b = sliceScene(c, second, true, a.summary);
      compareSlices(a, b, c.group);
      return { b };
    } catch (e) {
      return { error: message(e) };
    }
  }, [a, c, second]);
  const b = pair.b;
  const needsPeer = config.mode !== '单图' && config.id !== config.other;
  const type = typeOf(config.chart);
  const needs = fieldNeeds('chart', type);
  const reset = () => {
    load(undefined);
    compare(undefined);
    refresh((n) => n + 1);
  };
  const patch = (p: Partial<LabConfig>, fresh = false) => {
    if (fresh) reset();
    set((old) => ({ ...old, ...p }));
  };
  function from(id: string) {
    set(defaultLab(usable(id)));
    reset();
    search('');
    rename('');
    focus('');
    job.setError('');
  }
  const result = useMemo(
    () =>
      scenarios.filter(
        (s) =>
          s.id === config.id ||
          (s.name + ' ' + s.purpose + ' ' + s.id)
            .toLowerCase()
            .includes(term.trim().toLowerCase()),
      ),
    [term, config.id],
  );
  function reviseDim(group: string) {
    const drill =
      dimensions(s).find(
        (k) =>
          k !== group &&
          [
            'supplier',
            'item',
            'customer',
            'warehouse',
            'status',
            'bill',
          ].includes(k),
      ) ?? '';
    patch({
      group,
      series: '',
      category: '',
      drill,
      other: s.id,
      otherUnit: '',
      otherMeasure: 'rows',
    });
    compare(undefined);
  }
  function choose(chart: ChartType) {
    const rule = fieldNeeds('chart', chart);
    const fallback = dims.find((d) => d !== config.group && d !== 'bill');
    patch({
      chart,
      series: rule.series
        ? config.series || (rule.seriesRequired ? (fallback ?? '') : '')
        : '',
    });
  }
  function run(demo: boolean) {
    return job.start(
      demo ? '演练' : '查询',
      async (signal, progress, guard) => {
        const plan = validateLab(config);
        if (demo && plan.exact) throw new Error('请先清空精确单号后查看示例');
        if (needsPeer && plan.exact)
          throw new Error(
            '精确单号不能自动套用到其他场景，请清空单号或选择同场景',
          );
        const query = (id: string) =>
          demo
            ? demoRun(settings(plan, id), day)
            : readScenario(
                settings(plan, id),
                signal,
                progress,
                plan.exact || undefined,
                false,
                true,
              );
        reset();
        const first = await query(plan.id);
        guard();
        const other = needsPeer ? await query(plan.other) : undefined;
        guard();
        load(first);
        compare(other);
      },
    );
  }
  const stable = () =>
    validateLab({
      ...config,
      partition: a?.summary.unit ?? config.partition,
      otherUnit: b?.summary.unit ?? config.otherUnit,
    });
  const saved = (name: string) => records?.find((r) => r.name === name);
  async function save() {
    const name = title.trim();
    if (!name || name.length > 80)
      throw new Error('请填写不超过 80 个字的模板名称');
    const record = { name, config: stable() };
    if (
      saved(name) &&
      !(await decision.confirm(name, '覆盖已有个人模板？', '覆盖'))
    )
      return false;
    await updateOffice((d) => {
      d.labTemplates = [
        record,
        ...(d.labTemplates ?? []).filter((x) => x.name !== name),
      ];
    });
    focus(name);
  }
  async function remove() {
    if (
      !opened ||
      !(await decision.confirm(opened, '删除此个人模板？', '删除'))
    )
      return false;
    await updateOffice((d) => {
      d.labTemplates = d.labTemplates?.filter((v) => v.name !== opened);
    });
    focus('');
  }
  function restore(name: string) {
    const item = saved(name);
    if (!item) {
      focus('');
      return;
    }
    void job.run('载入', () => {
      set(validateLab(item.config));
      reset();
      search('');
      rename(name);
      focus(name);
    });
  }
  function units(second: boolean) {
    const slice = second ? b : a;
    if (!slice?.summary.metric.unit) return null;
    const v = second ? config.otherUnit : config.partition;
    const all = Array.from(
      new Set([...(v ? [v] : []), ...slice.partitions.map((p) => p.name)]),
    );
    return (
      <Pick
        name={second ? '对照口径' : '计量口径'}
        value={v || slice.summary.unit}
        items={all}
        change={(unit) =>
          patch(
            second ? { otherUnit: unit } : { partition: unit, category: '' },
          )
        }
      />
    );
  }
  const certain = a && c === config;
  const held = a && originStatus(a.scene, a.run, c.source).note;
  const waiting =
    b && originStatus(b.scene, b.run, c.other === c.id ? c.source : '').note;
  const ready = certain && !held && !waiting && (c.mode === '单图' || b);
  const context = JSON.stringify([
    config.id,
    config.group,
    config.measure,
    config.series,
    config.other,
    config.partition,
    config.otherUnit,
    config.chart,
    config.mode,
    config.category,
    config.source,
    config.only,
    config.query,
    config.filters,
    version,
  ]);
  return (
    <div className="wo-stack">
      {decision.dialog}
      <Card
        title="业务场景"
        sub="当前组织内按业务口径计算。更换来源、单号或期间后请重新查询。已存模板仅保存字段、条件和样式。"
        action={
          <Link to={scenarioPath(s)} className="wo-btn sm">
            打开原场景
          </Link>
        }
      >
        <fieldset className="wo-stack min-w-0" disabled={!!job.busy}>
          {expired && !data && (
            <Notice tone="info">
              之前的临时结果已清除，请重新选择来源和查询条件。
            </Notice>
          )}
          <div className="mg-fields" data-guide="picker">
            <Field
              name="查找场景"
              value={term}
              change={search}
              hint="输入业务名或关键词"
            />
            <List
              name={'业务场景 · ' + result.length}
              value={s.id}
              items={result.map((v) => [v.id, v.name] as const)}
              change={from}
            />
            {dated(s) && (
              <List
                name={labelOf(s, 'date')}
                value={config.period}
                items={periodsList}
                change={(v) =>
                  patch(
                    {
                      period: v,
                      start: v === 'custom' ? day : undefined,
                      end: v === 'custom' ? day : undefined,
                    },
                    true,
                  )
                }
              />
            )}
            {dated(s) && config.period === 'custom' && (
              <>
                <Field
                  name="开始"
                  type="date"
                  value={config.start ?? ''}
                  change={(start) => patch({ start }, true)}
                />
                <Field
                  name="截止"
                  type="date"
                  value={config.end ?? ''}
                  change={(end) => patch({ end }, true)}
                />
              </>
            )}
            <Field
              name="精确单号或编码"
              value={config.exact}
              change={(exact) => patch({ exact }, true)}
            />
            {s.check?.due && (
              <Field
                type="number"
                min={1}
                max={365}
                name="预警天数"
                value={config.horizon ?? 7}
                change={(v) => patch({ horizon: +v }, true)}
              />
            )}
          </div>
          <div className="wo-row" data-guide="studio-preview">
            <button className="wo-btn" onClick={() => run(true)}>
              查看虚构示例
            </button>
            <button
              className="wo-btn primary"
              disabled={!online}
              onClick={() => run(false)}
            >
              {needsPeer ? '读取两组金蝶数据' : '读取金蝶'}
            </button>
            <button className="wo-btn" onClick={() => from(s.id)}>
              重置配置
            </button>
            <span className="wo-sub">{s.purpose}</span>
          </div>
          <div className="mg-fields" data-guide="mapping">
            <List
              name="主分组"
              value={config.group}
              change={reviseDim}
              items={dims.map((k) => [k, labelOf(s, k)] as const)}
            />
            <List
              name="主指标"
              value={config.measure}
              change={(v) => patch({ measure: v, partition: '', category: '' })}
              items={index}
            />
            {units(false)}
            <Field
              name="筛选当前结果"
              value={config.query}
              change={(query) => patch({ query, category: '' })}
              hint="文本或单号"
            />
            {s.sources.length > 1 && (
              <List
                name="来源表单"
                value={config.source}
                items={[
                  ['', '全部'],
                  ...s.sources.map((v) => [v, sources[v].label] as const),
                ]}
                change={(source) => patch({ source, category: '' })}
              />
            )}
            {a && (
              <List
                name="保留指定类别"
                value={config.category}
                change={(category) => patch({ category })}
                items={[
                  ['', '全部类别'],
                  ...Array.from(
                    new Set([
                      ...(config.category ? [config.category] : []),
                      ...a.categories.slice(0, 250).map((v) => v.name),
                    ]),
                  ).map((v) => [v, v] as const),
                ]}
              />
            )}
            <Field
              name="图中最多显示组数"
              value={config.limit}
              type="number"
              min={1}
              max={200}
              step={1}
              change={(v) =>
                patch({ limit: Math.max(1, Math.min(200, Math.floor(+v))) })
              }
            />
          </div>
          <div className="wo-row">
            <label className="wo-row text-sm">
              <input
                type="checkbox"
                checked={config.only}
                onChange={(e) =>
                  patch({ only: e.target.checked, category: '' })
                }
              />
              仅需关注
            </label>
            {commonFilters
              .filter((k) => s.columns.includes(k))
              .map((k) => (
                <Field
                  key={k}
                  name={labelOf(s, k)}
                  value={config.filters[k] ?? ''}
                  change={(v) =>
                    patch({
                      filters: { ...config.filters, [k]: v },
                      category: '',
                    })
                  }
                />
              ))}
          </div>
          <Tabs
            items={modes}
            value={config.mode}
            onChange={(mode) =>
              patch({ mode, series: mode === '双轴对比' ? '' : config.series })
            }
            label="业务图表模式"
          />
          {config.mode !== '单图' && (
            <>
              <div className="mg-fields">
                <List
                  name="对照场景"
                  value={config.other}
                  change={(other) => {
                    compare(undefined);
                    patch({
                      other,
                      otherUnit: '',
                      otherMeasure: 'metric',
                      drill: '',
                    });
                  }}
                  items={eligibleScenes(s, config.group).map(
                    (v) => [v.id, v.name] as const,
                  )}
                />
                <List
                  name="对照指标"
                  value={config.otherMeasure}
                  change={(otherMeasure) =>
                    patch({ otherMeasure, otherUnit: '' })
                  }
                  items={index}
                />
                {units(true)}
                {config.mode === '双图联动' && (
                  <>
                    <List
                      name="对照图形"
                      value={config.otherChart}
                      items={otherKinds.map((v) => [v, chartName(v)] as const)}
                      change={(otherChart) => patch({ otherChart })}
                    />
                    <List
                      name="选中主图后按此细分"
                      value={config.drill}
                      items={[
                        ['', '保留原分组'],
                        ...dimensions(t)
                          .filter((k) => k !== config.group)
                          .map((v) => [v, labelOf(t, v)] as const),
                      ]}
                      change={(drill) => patch({ drill })}
                    />
                  </>
                )}
              </div>
              <Notice tone="info">
                {needsPeer
                  ? '跨场景按相同维度完整文本匹配，日期含义分别为 ' +
                    labelOf(s, 'date') +
                    ' 与 ' +
                    labelOf(t, 'date') +
                    '。只沿用双方均有的供应商、物料、客户、仓库及所选类别。请重新读取两组结果。'
                  : '同一场景的对照计数沿用主图的计量范围。比较两项业务指标时可分别选单位和币别。'}
              </Notice>
            </>
          )}
          <details className="mg-fold" open={!!opened || !!initial}>
            <summary>个人模板 · {records?.length ?? 0} 份</summary>
            <div className="mg-fields">
              <List
                name="载入配置"
                value={opened}
                change={restore}
                items={[
                  ['', '选择已存模板'],
                  ...(records ?? []).map((r) => [r.name, r.name] as const),
                ]}
              />
              <Field
                name="模板名与图表标题"
                value={title}
                change={rename}
                hint="输入后保存到个人模板"
              />
              <div className="wo-row">
                <button
                  className="wo-btn"
                  disabled={!ready || data?.single}
                  onClick={() =>
                    job.run(
                      '保存模板',
                      save,
                      online ? '已保存图表模板' : '已临时保存，刷新后清除',
                    )
                  }
                >
                  保存个人模板
                </button>
                {opened && (
                  <button
                    className="wo-btn sm"
                    onClick={() => job.run('删除模板', remove, '已删除')}
                  >
                    删除
                  </button>
                )}
              </div>
            </div>
          </details>
        </fieldset>
        {job.progress && (
          <button className="wo-btn" onClick={job.stop}>
            {job.progress} · 停止
          </button>
        )}
        <Notice>{job.error || pair.error}</Notice>
        {(held || waiting) && (
          <Notice tone="info">
            {held ? '主图 · ' + held : '对照 · ' + waiting}{' '}
            请核对范围或切换来源后再绘图。
          </Notice>
        )}
      </Card>
      {a && (
        <>
          <Card
            title="图形与样式"
            sub="推荐按分组类型、组数、非负值和可加性计算。双轴使用独立刻度，空值保留缺口。"
          >
            <div className="wo-stack">
              {config.mode !== '双轴对比' && (
                <>
                  <div className="wo-row">
                    <strong className="text-sm">适合当前数据</strong>
                    {recommend(a.summary, c.group).map((v) => (
                      <button
                        className="wo-btn sm"
                        aria-pressed={v === type}
                        key={v}
                        onClick={() => choose(v)}
                      >
                        {chartName(v)}
                      </button>
                    ))}
                    <List
                      name={'全部 ' + CHART_TYPES.length + ' 种图形'}
                      value={type}
                      change={choose}
                      items={CHART_TYPES.map(
                        (v) => [v.value, v.label] as const,
                      )}
                    />
                    {needs.series && (
                      <List
                        name={
                          needs.seriesRequired ? '第二维度（必选）' : '拆分系列'
                        }
                        value={config.series}
                        items={[
                          ['', '不拆分'],
                          ...dims
                            .filter((v) => v !== config.group)
                            .map((v) => [v, labelOf(s, v)] as const),
                        ]}
                        change={(series) => patch({ series })}
                      />
                    )}
                  </div>
                  <details className="mg-fold">
                    <summary>浏览图形示意与用途</summary>
                    <ChartPicker
                      type={type}
                      theme={theme}
                      choose={choose}
                      studio
                    />
                  </details>
                </>
              )}
              <details className="mg-fold">
                <summary data-guide="look">
                  {config.mode === '双轴对比'
                    ? '双轴配色'
                    : '图表风格、手绘与纹理'}
                </summary>
                <ChartSettings
                  paletteOnly={config.mode === '双轴对比'}
                  type={type}
                  theme={theme}
                  look={config.style}
                  choose={(style) => patch({ style })}
                />
              </details>
            </div>
          </Card>
          {ready && (
            <LinkedPlot key={context} a={a} b={b} c={c} title={title} />
          )}
        </>
      )}
    </div>
  );
}
