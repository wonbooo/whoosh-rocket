import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { transferScene, type LabTransfer } from '../management/labTransfer';
import { Link, useInRouterContext, useNavigate } from 'react-router-dom';
import { matchesValues, type Constraints } from './flowContext';
import { CaseLink } from '../management/Kit';
import DocumentReview from './DocumentReview';
import { relatedScenes } from './related';
import {
  CalendarPlus,
  ScanSearch,
  ChevronLeft,
  ChevronRight,
  FilterX,
  ShieldCheck,
  FlaskConical,
} from 'lucide-react';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, ExportView, SearchBox, Table } from '../office/Common';
import { SheetSwitch } from '../sheets/SheetSwitch';
import { G2Plot } from '../analysis/G2Plot';
import { useBoardTheme } from '../analysis/themes';
import { boardPalette } from '../analysis/chartPresentation';
import {
  defaultChartStyle,
  styledPalette,
  type ChartStyle,
} from '../analysis/chartStyles';
import { ChartSettings, TableSettings } from '../analysis/ChartSettings';
import { aggregate, display, type Summary } from './aggregate';
import type { Scenario } from './definition';
import type { Run } from './run';
import {
  charts,
  dimensions,
  labelOf,
  measures,
  grainOf,
  scopeText,
  type ScenarioSettings,
} from './settings';
import {
  originStatus,
  notesFor,
  scenarioSheets,
  gridOf,
  rangeText,
} from './output';
import { sources } from './sources';
import type { ScenarioRow } from './rows';
import './scenes.css';

function Segments({
  groups,
  metric,
  category,
  select,
  chart,
  look = defaultChartStyle,
}: {
  look?: ChartStyle;
  groups: Summary['groups'];
  metric: Summary['metric'];
  category?: string;
  select: (n: string) => void;
  chart: NonNullable<ScenarioSettings['chart']>;
}) {
  const theme = useBoardTheme();
  const palette = useMemo(
    () => styledPalette(boardPalette(theme), look, theme.dark),
    [look, theme],
  );
  const [index, page] = useState(0);
  const size = 8,
    pages = Math.ceil(groups.length / size),
    current = Math.max(0, Math.min(index, pages - 1));
  const set = useMemo(
    () => groups.slice(current * size, current * size + size),
    [groups, current],
  );
  const points = useMemo(
    () =>
      set.flatMap((g) =>
        g.value == null
          ? []
          : [{ dimension: g.name, value: g.value, series: { '': g.value } }],
      ),
    [set],
  );
  const max = Math.max(...points.map((p) => Math.abs(p.value)), 1e-12);
  if (!groups.length)
    return <p className="wo-empty">当前筛选没有记录，请调整筛选或日期范围。</p>;
  return (
    <div className="sc-chart">
      <div className="sc-plot">
        {points.length ? (
          <G2Plot
            rows={points}
            type={chart}
            split={false}
            dark={theme.dark}
            palette={palette}
            look={look}
            legend={metric.label}
            seed="scene"
            onPoint={select}
          />
        ) : (
          <div className="wo-empty">
            这些记录缺少可统计的指标值，请查看来源明细。
          </div>
        )}
      </div>
      <div className="sc-ranking">
        {set.map((g) => (
          <button
            type="button"
            className="sc-rank"
            key={g.name}
            title={
              g.name + ' · ' + g.rows + ' 行 · 关注 ' + g.attention + ' 行'
            }
            onClick={() => select(g.name)}
            aria-pressed={category === g.name}
          >
            <span>{g.name}</span>
            <b>{display(g.value, metric)}</b>
            <i
              aria-hidden="true"
              style={{
                width:
                  Math.min(100, (Math.abs(g.value ?? 0) / max) * 100) + '%',
              }}
            />
          </button>
        ))}
        {pages > 1 && (
          <div className="wo-row spread mt-1" data-no-export="">
            <span className="wo-sub">
              {current * size + 1}–{current * size + set.length} /{' '}
              {groups.length} 组
            </span>
            <div className="wo-row">
              <button
                className="wo-btn sm"
                aria-label="上一组"
                disabled={!current}
                onClick={() => page(current - 1)}
              >
                <ChevronLeft size={14} />
              </button>
              <button
                className="wo-btn sm"
                aria-label="下一组"
                disabled={current + 1 === pages}
                onClick={() => page(current + 1)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
export function SourceRows({
  scene,
  rows,
  run,
  initial,
}: {
  scene: Scenario;
  rows: ScenarioRow[];
  run: Run;
  initial?: ScenarioSettings['table'];
}) {
  const [row, choose] = useState<ScenarioRow>();
  const alternatives = useMemo(
    () => new Map(scene.sources.map((id) => [id, relatedScenes(scene, id)])),
    [scene],
  );
  const { demo } = run;
  const model = useMemo(() => gridOf(scene, rows), [scene, rows]);
  const scope = useKingdeeStore(connectionKey);
  const canFollow = useInRouterContext() && !demo;
  return (
    <>
      {row && (
        <DocumentReview
          selection={{ run, row }}
          targets={alternatives.get(row.source)!}
          close={() => choose(undefined)}
        />
      )}
      <SheetSwitch model={model} initial={initial}>
        <Table
          items={rows}
          columns={[...(canFollow ? ['本机待办'] : []), ...model.headers]}
          identify={(r) => r.key}
          size={12}
          render={(r, i) => {
            const related = alternatives.get(r.source);
            const label =
              sources[r.source].mode === 'master' ? '同档核对' : '同单核对';
            const status = String(r.values.status);
            const due = scene.check?.due ? r.values[scene.check.due] : null;
            const task = [
              scene.name,
              r.values.bill,
              r.values.entry ? '行 ' + r.values.entry : '',
              scene.check ? status : '',
            ]
              .filter(Boolean)
              .join(' · ');
            return [
              ...(canFollow
                ? [
                    <span key="todo" className="wo-row">
                      {r.attention && (
                        <CaseLink
                          origin={{
                            type: '场景',
                            key: JSON.stringify([scene.id, r.source, r.key]),
                            title: task.slice(0, 600),
                            scene: scene.id,
                            day: String(r.values.date ?? ''),
                            source: r.source,
                            bill: String(r.values.bill),
                            org: run.org,
                            entry: String(r.values.entry ?? ''),
                            evidence: status,
                            demo: run.demo,
                          }}
                        />
                      )}
                      <Link
                        className="wo-btn sm"
                        to="/work/todos"
                        state={{ scope, task, due }}
                        title="打开本机待办草稿，确认后才保存"
                      >
                        <CalendarPlus size={13} />
                        跟进
                      </Link>
                    </span>,
                  ]
                : []),
              ...model.rows[i].map((v, j) =>
                j === 0 && related?.length ? (
                  <button
                    type="button"
                    key={j}
                    className="sc-bill"
                    onClick={() => choose(r)}
                    aria-label={label + ' ' + v}
                    title={label + ' · ' + related.length + ' 个场景'}
                  >
                    <ScanSearch size={14} />
                    {v}
                  </button>
                ) : model.headers[j] === '核对结果' ? (
                  <span
                    key={j}
                    className={'sc-state ' + (r.attention ? 'is-alert' : '')}
                  >
                    {v}
                  </span>
                ) : typeof v === 'number' ? (
                  <span key={j} title={String(v)}>
                    {display(v)}
                  </span>
                ) : (
                  v
                ),
              ),
            ];
          }}
        />
      </SheetSwitch>
    </>
  );
}
type Props = {
  scene: Scenario;
  run: Run;
  view: ScenarioSettings;
  onView?: (v: Partial<ScenarioSettings>) => void;
  compact?: boolean;
  filters?: Constraints;
};
function InStudio({
  selection,
  disabled,
}: {
  selection: LabTransfer;
  disabled: boolean;
}) {
  const navigate = useNavigate();
  return (
    <button
      className="wo-btn sm"
      data-no-export=""
      disabled={disabled}
      onClick={() =>
        navigate('/work/charts', { state: { lab: transferScene(selection) } })
      }
    >
      到图表实验室
    </button>
  );
}
export function SceneResults({
  scene,
  run,
  view,
  onView,
  filters,
  compact = false,
}: Props) {
  const theme = useBoardTheme();
  const routed = useInRouterContext();
  const [q, setQ] = useState(''),
    [partition, setPartition] = useState<string>(),
    [source, setSource] = useState(''),
    [category, setCategory] = useState<string>();
  const search = useDeferredValue(q);
  const anchor = useRef<HTMLElement>(null);
  const group = view.group ?? scene.group,
    chart = view.chart ?? (group === 'month' ? 'line' : 'bar-horizontal'),
    measure = view.measure ?? 'metric';
  const selected = useMemo(
    () =>
      filters && Object.values(filters).some(Boolean)
        ? run.rows.filter((row) => matchesValues(row, filters))
        : run.rows,
    [run, filters],
  );
  const o = useMemo(
    () => ({
      group,
      measure,
      only: view.only,
      partition,
      source,
      search,
      filters,
    }),
    [group, measure, view.only, partition, source, search, filters],
  );
  const base = useMemo(
    () => aggregate(scene, selected, o),
    [scene, selected, o],
  );
  const sum = useMemo(() => {
    if (!category || !base.groups.some((g) => g.name === category)) return base;
    return {
      ...base,
      category,
      details: base.visible.filter(
        (row) => String(row.values[group] ?? '（未填）') === category,
      ),
    };
  }, [base, category, group]);
  const { stats, metric } = sum;
  const hasMore = sum.partitions.length > 1;
  const filter = () => setCategory(undefined);
  const change = (patch: Partial<ScenarioSettings>) => {
    filter();
    if (patch.measure) setPartition(undefined);
    onView?.(patch);
  };
  const select = (n: string) =>
    setCategory((current) => (current === n ? undefined : n));
  const scope = run.demo ? '虚构示例' : '当前组织 ' + run.org;
  const title = scene.name + (run.demo ? '（虚构示例）' : '');
  const { perSource } = run;
  const status = originStatus(scene, run, source);
  const perLine =
    !scene.header && scene.sources.some((id) => sources[id].entry);
  const object = [
    'item',
    'supplier',
    'customer',
    'shop',
    'warehouse',
    'subject',
    'group',
    'purpose',
    'category',
    'form',
  ].find((k) => k !== group && scene.columns.includes(k) && fieldKey(k));
  function fieldKey(k: string) {
    return !scene.sources.some(
      (id) => sources[id].fields[k]?.kind === 'number',
    );
  }
  const uniques = useMemo(
    () =>
      object
        ? new Set(sum.visible.map((r) => r.values[object]).filter(Boolean)).size
        : 0,
    [object, sum.visible],
  );
  const ratio = stats.rows
    ? display(Math.round((stats.attention * 1000) / stats.rows) / 10) + '%'
    : '—';
  const second =
    perLine && metric.kind !== 'documents'
      ? ['单据或档案', display(stats.docs)]
      : ['分组数', display(sum.groups.length)];
  const third =
    measure === 'attention' ||
    (metric.kind !== 'rows' && (perLine || metric.kind !== 'documents'))
      ? ['明细行', display(stats.rows)]
      : object
        ? [labelOf(scene, object) + '数', display(uniques)]
        : ['关注占比', ratio];
  const fourth =
    measure === 'attention'
      ? ['关注占比', ratio]
      : ['需关注', display(stats.attention)];

  return (
    <Card
      anchor={anchor}
      className="sc-results"
      title={scene.name}
      sub={
        <span className="wo-row">
          <span className={'sc-source ' + (run.demo ? 'is-demo' : '')}>
            {run.demo ? <FlaskConical size={13} /> : <ShieldCheck size={13} />}
            {scope}
          </span>
          {rangeText(scene, run)} · {grainOf(scene)} · {scopeText(scene)}
          {run.exact ? ' · 精确匹配 ' + run.exact : ''}
        </span>
      }
      action={
        !compact && (
          <div className="wo-row">
            {routed && (
              <InStudio
                selection={{
                  run,
                  view,
                  options: {
                    ...o,
                    partition: sum.unit,
                    category: sum.category,
                  },
                }}
                disabled={!sum.details.length || search !== q}
              />
            )}
            <ExportView
              title={title}
              target={anchor}
              sheets={() => scenarioSheets(scene, run, sum, o)}
            />
          </div>
        )
      }
    >
      <div className="sc-context wo-sub">{scene.purpose}</div>
      {!compact && (
        <div className="sc-toggles wo-row" data-no-export="">
          <SearchBox
            value={q}
            onChange={(v) => {
              setQ(v);
              filter();
            }}
            placeholder="搜索查询结果"
          />
          {perSource.length > 1 && (
            <select
              className="wo-field"
              aria-label="筛选来源"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                filter();
              }}
            >
              <option value="">全部来源</option>
              {perSource.map((x) => (
                <option key={x.source} value={x.source}>
                  {sources[x.source].label} · {x.count}
                </option>
              ))}
            </select>
          )}
          <button
            className="wo-btn"
            aria-pressed={!!view.only}
            onClick={() => change({ only: !view.only })}
          >
            只看关注
          </button>
          {(q || source || view.only || category || partition) && (
            <button
              className="wo-btn link"
              onClick={() => {
                setQ('');
                setSource('');
                setPartition(undefined);
                change({ only: false });
              }}
            >
              <FilterX size={14} />
              清除筛选
            </button>
          )}
        </div>
      )}
      {(!compact || hasMore) && (
        <div className="wo-row mb-3">
          {!compact && (
            <>
              <label className="sc-option">
                按
                <select
                  className="wo-field"
                  aria-label="分组字段"
                  value={group}
                  onChange={(e) => change({ group: e.target.value })}
                >
                  {dimensions(scene).map((k) => (
                    <option key={k} value={k}>
                      {labelOf(scene, k)}
                    </option>
                  ))}
                </select>
                分组
              </label>
              <select
                className="wo-field"
                aria-label="统计指标"
                value={measure}
                onChange={(e) =>
                  change({
                    measure: e.target.value as ScenarioSettings['measure'],
                  })
                }
              >
                {Object.entries(measures).map(([k, n]) =>
                  k !== 'metric' && scene.metric.kind === k ? null : (
                    <option key={k} value={k}>
                      {k === 'metric' ? scene.metric.label : n}
                    </option>
                  ),
                )}
              </select>
              <select
                className="wo-field"
                aria-label="场景图表"
                value={chart}
                onChange={(e) =>
                  onView?.({
                    chart: e.target.value as ScenarioSettings['chart'],
                  })
                }
              >
                {Object.entries(charts).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </>
          )}
          {hasMore && (
            <label className="sc-option">
              分开统计
              <select
                className="wo-field"
                aria-label="计量口径"
                value={sum.unit}
                onChange={(e) => {
                  setCategory(undefined);
                  setPartition(e.target.value);
                }}
              >
                {sum.partitions.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} · {p.count} 行
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <details className="wo-sub">
        <summary>
          {run.demo
            ? '虚构示例'
            : status.hold
              ? '数据不完整'
              : run.omitted || status.note
                ? '待核实'
                : '已读取'}{' '}
          · 指标依据和范围
        </summary>
        {scope} · {run.day} · {metric.label} · {notesFor(scene)} · 来源{' '}
        {run.rows.length} 行。请按同一组织、期间和状态与独立标准报表核对。
      </details>
      {status.note && (
        <p className="sc-warn">
          {status.note}{' '}
          {!compact && perSource.length > 1 && !source
            ? '可选择单一来源继续查看。'
            : ''}
        </p>
      )}
      <div className="sc-kpis">
        <div>
          <span>
            {metric.label}
            {sum.unit ? ' · ' + sum.unit : ''}
          </span>
          <strong>{status.hold ? '—' : display(stats.value, metric)}</strong>
        </div>
        <div>
          <span>{second[0]}</span>
          <strong>{second[1]}</strong>
        </div>
        <div>
          <span>{third[0]}</span>
          <strong>{third[1]}</strong>
        </div>
        <div data-attention={!!stats.attention}>
          <span>{fourth[0]}</span>
          <strong>{fourth[1]}</strong>
        </div>
      </div>
      {hasMore && (
        <p className="wo-sub">
          匹配 {sum.matches} 行，当前仅统计「{sum.unit}」的 {stats.rows}{' '}
          行。切换计量口径可查看其他分组。
        </p>
      )}
      {!!stats.skipped && (
        <p className="sc-warn">
          {stats.skipped}{' '}
          行缺少有效数值、正分母或计量口径。指标计算已排除这些行，明细保留。
        </p>
      )}
      <div className="wo-row spread mt-3">
        <div className="font-semibold">
          {labelOf(scene, group)} · {metric.label}
        </div>
        <span className="wo-sub">
          {metric.kind === 'rate'
            ? '按合计计算，单位为 %'
            : metric.kind === 'documents'
              ? '按单头去重，跨组单数不可相加'
              : ''}
          {!compact && ' 点击图形或分组查看对应明细'}
        </span>
      </div>
      {!compact && (
        <details className="sc-style" data-no-export="">
          <summary>图表样式与默认表格</summary>
          <div className="sc-style-fields">
            <ChartSettings
              type={chart}
              theme={theme}
              look={view.style}
              choose={(style) => onView?.({ style })}
            />
            <TableSettings
              value={view.table}
              choose={(table) => onView?.({ table })}
            />
          </div>
        </details>
      )}
      {!status.hold && (
        <Segments
          look={view.style}
          key={JSON.stringify([
            group,
            measure,
            view.only,
            search,
            sum.unit,
            source,
          ])}
          groups={sum.groups}
          metric={metric}
          chart={chart}
          category={sum.category}
          select={select}
        />
      )}
      {sum.category && (
        <div className="wo-row">
          <span className="wo-badge">
            {labelOf(scene, group)} · {sum.category} · {sum.details.length} 行
          </span>
          <button className="wo-btn sm" onClick={() => setCategory(undefined)}>
            取消分组筛选
          </button>
        </div>
      )}
      {!compact && (
        <>
          <details className="sc-method">
            <summary>
              核对口径与来源 · {perSource.length} 张表
              {run.omitted ? ' · 未计入 ' + run.omitted + ' 行' : ''}
            </summary>
            <p>
              基准日 {run.day} · 观察期 {run.options.horizon ?? 30} 天 ·
              默认指标为{scene.metric.label}。{notesFor(scene)}
            </p>
            {perSource.map((x) => (
              <p key={x.source}>
                {sources[x.source].label} · {sources[x.source].form} ·{' '}
                {sources[x.source].dateLabel ?? '当前快照'} · 筛选前 {x.count}{' '}
                行{x.omitted ? '，无子项或已作废 ' + x.omitted + ' 行' : ''}
              </p>
            ))}
            <p>
              关注标记用于人工核对。Excel
              含当前计量口径的分组统计和所选明细，图片与 PDF 只导出当前画面。
            </p>
          </details>
          <div className="wo-row spread mt-4 mb-2">
            <div className="font-semibold">
              来源明细 · {sum.details.length} 行
            </div>
            <span className="wo-sub">
              {run.demo
                ? '示例数据，不写入待办'
                : '普通表格支持创建本机待办草稿'}
              {scene.sources.some((id) => relatedScenes(scene, id).length > 0)
                ? ' · 点高亮的单号或编码查看其他核对场景'
                : ''}
            </span>
          </div>
          <SourceRows
            initial={view.table}
            key={JSON.stringify([sum.category, search, o, view.table])}
            rows={sum.details}
            scene={scene}
            run={run}
          />
        </>
      )}
    </Card>
  );
}
