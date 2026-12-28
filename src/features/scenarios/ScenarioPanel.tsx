import { useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  FlaskConical,
  Play,
  Save,
  Square,
  LoaderCircle,
  TableProperties,
} from 'lucide-react';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { useDecision } from '@/components/shared/useDecision';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { Notice } from '../office/Common';
import { useAction } from '../office/useAction';
import { saveBoard } from '../office/saveBoard';
import { editOffice, useOffice } from '../office/book';
import type { Dashboard } from '../analysis/types';
import { sceneById } from './registry';
import { sources } from './sources';
import {
  dated,
  periods,
  scenarioSchema,
  sceneRange,
  type ScenarioSettings,
} from './settings';
import { demoRun } from './demo';
import { readScenario, type Run } from './run';
import { SceneResults } from './SceneResults';
import type { FlowScope } from './flowContext';
import { labelOf } from './settings';
import { move } from '../insights/dates';

type Props = {
  flowScope?: FlowScope;
  initial: ScenarioSettings;
  dashboard?: Dashboard;
};
export default function ScenarioPanel(props: Props) {
  const scope = useKingdeeStore(connectionKey);
  return <Panel {...props} key={scope + '-' + props.initial.id} />;
}
function Panel({ initial, dashboard, flowScope }: Props) {
  const today = useBusinessDay();
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const inRouter = useInRouterContext();
  const scene = sceneById(initial.id)!;
  const [options, change] = useState(initial),
    [exact, setExact] = useState(flowScope?.exact ?? ''),
    [filters, setFilters] = useState(flowScope?.values ?? {}),
    [inherited, setInherited] = useState(true),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [saved, setSaved] = useState('');
  const [run, result] = useState<Run | undefined>(() =>
    online ? undefined : demoRun(initial, today),
  );
  const [revision, bump] = useState(0);
  const request = useRef<AbortController | null>(null);
  const save = useAction(),
    decision = useDecision();
  const ready = useOffice((s) => s.ready);
  const hasDate = dated(scene);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    flowScope?.save(options, exact, filters);
  }, [flowScope, options, exact, filters]);
  function revise(patch: Partial<ScenarioSettings>) {
    change((old) => ({ ...old, ...patch }));
    setError('');
    setSaved('');
    save.setError('');
  }
  function refresh(patch: Partial<ScenarioSettings>) {
    const next = { ...options, ...patch };
    const valid = scenarioSchema.safeParse(next);
    revise(patch);
    result(run?.demo && valid.success ? demoRun(valid.data, today) : undefined);
    bump((r) => r + 1);
  }
  function stop() {
    request.current?.abort();
    request.current = null;
    setBusy('');
  }
  async function load(demo: boolean) {
    const parsed = scenarioSchema.safeParse(options);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    stop();
    result(undefined);
    setError('');
    const c = new AbortController();
    request.current = c;
    try {
      if (demo) setExact('');
      const data = demo
        ? demoRun(parsed.data, today)
        : await readScenario(
            parsed.data,
            c.signal,
            setBusy,
            exact,
            false,
            true,
          );
      if (c.signal.aborted) return;
      result(data);
      bump((n) => n + 1);
      if (!demo && useOffice.getState().ready)
        editOffice((d) => {
          d.updated[scene.id] = new Date().toISOString();
        });
    } catch (e) {
      if (!c.signal.aborted)
        setError(e instanceof Error ? e.message : '无法完成读取');
    } finally {
      if (request.current === c) stop();
    }
  }
  async function store() {
    const parsed = scenarioSchema.safeParse(options);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const name =
      dashboard?.name ??
      (await decision.prompt(
        '仅保存范围、分组、图表和关注筛选。查询结果、单号、搜索词和当前选中的币别或单位不会写入。',
        '看板名称',
        scene.name,
      ));
    if (name == null) return false;
    const id = await saveBoard(name, { scenario: parsed.data }, dashboard);
    setSaved(id);
    return true;
  }
  const period = options.period ?? 'last30';
  const parsed = scenarioSchema.safeParse(options);
  const range =
    parsed.success && hasDate ? sceneRange(options, today) : undefined;
  return (
    <div className="sc-panel wo-stack">
      {decision.dialog}
      <section
        className="sc-controls"
        data-guide="scene-query"
        data-no-export=""
      >
        <div className="wo-row spread mb-2">
          <div className="wo-sub">
            {scene.sources.map((id) => sources[id].label).join('、')} ·{' '}
            {hasDate
              ? scene.sources.length === 1
                ? sources[scene.sources[0]].dateLabel
                : '单据日期'
              : '按当前快照核对'}
            {range && period !== 'custom'
              ? ' ' + range.from + ' 至 ' + range.to
              : ''}
          </div>
          <div className="wo-row">
            {inRouter && (
              <Link
                to={'/work/pivot?scene=' + scene.id}
                state={{
                  scenario: parsed.success ? parsed.data : { id: scene.id },
                }}
                className="wo-btn sm link"
              >
                <TableProperties size={14} />
                转到透视表
              </Link>
            )}
            <button
              className="wo-btn sm"
              disabled={!!save.busy || !!busy || !ready}
              onClick={() =>
                save.run(
                  '保存看板',
                  store,
                  dashboard ? '场景设置已保存' : '已创建场景看板',
                )
              }
            >
              <Save size={14} />
              {dashboard ? '保存场景设置' : '另存为看板'}
            </button>
          </div>
        </div>
        {inherited && !!flowScope?.notices.length && (
          <Notice tone="info">
            {flowScope.notices.join(' ')}{' '}
            <button
              className="underline"
              onClick={() => {
                flowScope.clear();
                setFilters({});
                setExact('');
                setInherited(false);
                refresh({ period: 'last30', start: undefined, end: undefined });
              }}
              disabled={!!busy}
            >
              恢复默认范围
            </button>
          </Notice>
        )}
        <div className="wo-actions">
          <div className="wo-row sc-date">
            {hasDate && (
              <label className="wo-label">
                查询范围
                <select
                  className="wo-field"
                  value={period}
                  disabled={!!busy}
                  onChange={(e) => {
                    const next = e.target.value as ScenarioSettings['period'];
                    refresh({
                      period: next,
                      start:
                        next === 'custom'
                          ? (range?.from ?? move(today, -29))
                          : undefined,
                      end: next === 'custom' ? (range?.to ?? today) : undefined,
                    });
                  }}
                >
                  {Object.entries(periods).map(([k, t]) => (
                    <option value={k} key={k}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasDate && period === 'custom' && (
              <>
                <label className="wo-label">
                  开始日期
                  <input
                    className="wo-field"
                    disabled={!!busy}
                    type="date"
                    value={options.start ?? ''}
                    onChange={(e) => refresh({ start: e.target.value })}
                  />
                </label>
                <label className="wo-label">
                  结束日期
                  <input
                    className="wo-field"
                    disabled={!!busy}
                    type="date"
                    value={options.end ?? ''}
                    onChange={(e) => refresh({ end: e.target.value })}
                  />
                </label>
              </>
            )}
            {scene.check?.calculated?.includes('天') && (
              <label className="wo-label">
                观察天数
                <input
                  type="number"
                  min="1"
                  max="365"
                  className="wo-field"
                  disabled={!!busy}
                  value={options.horizon ?? 30}
                  onChange={(e) => refresh({ horizon: Number(e.target.value) })}
                />
              </label>
            )}
            {online && (
              <label className="wo-label">
                精确单号或编码
                <input
                  className="wo-field"
                  placeholder="选填，可缩小范围"
                  value={exact}
                  maxLength={96}
                  disabled={!!busy}
                  onChange={(e) => {
                    setExact(e.target.value);
                    setError('');
                    result(undefined);
                  }}
                />
              </label>
            )}
          </div>
          <div className="wo-row">
            {busy ? (
              <>
                <LoaderCircle className="animate-spin" size={14} />
                <span className="wo-sub" role="status">
                  {busy}
                </span>
                <button className="wo-btn" onClick={stop}>
                  <Square size={12} />
                  取消查询
                </button>
              </>
            ) : (
              <>
                <button className="wo-btn" onClick={() => load(true)}>
                  <FlaskConical size={14} />
                  查看示例
                </button>
                <button
                  disabled={!online}
                  onClick={() => load(false)}
                  className="wo-btn primary"
                  title={
                    online
                      ? '仅读取当前组织的单据'
                      : '连接金蝶并选择组织后可查询'
                  }
                >
                  <Play size={14} />
                  {run && !run.demo ? '重新查询' : '查询当前组织'}
                </button>
              </>
            )}
          </div>
        </div>
        {!parsed.success && <Notice>{parsed.error.issues[0].message}</Notice>}
        {!!flowScope?.supported.length && (
          <details
            className="mt-3"
            open={Object.values(flowScope.values).some(Boolean) || undefined}
          >
            <summary className="wo-sub cursor-pointer">
              按业务字段筛选结果 · 流程中沿用相同字段
              {Object.values(filters).some(Boolean) ? ' · 筛选中' : ''}
            </summary>
            <div className="wo-row mt-2">
              {flowScope.supported.map((k) => (
                <label className="wo-label" key={k}>
                  {labelOf(scene, k)}
                  <input
                    className="wo-field"
                    maxLength={96}
                    value={filters[k] ?? ''}
                    placeholder="包含"
                    onChange={(e) =>
                      setFilters({ ...filters, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
              <button
                className="wo-btn sm"
                onClick={() =>
                  setFilters(
                    Object.fromEntries(flowScope.supported.map((k) => [k, ''])),
                  )
                }
              >
                清空字段
              </button>
            </div>
          </details>
        )}
        <Notice>{error || save.error}</Notice>
        {saved && (
          <Notice tone="ok">
            {dashboard ? '场景设置已保存' : '已创建看板'}
            {!online ? ' · 离线看板为临时记录' : ''}{' '}
            {!dashboard && inRouter && (
              <Link
                className="underline"
                to={'/analysis/board?board=' + encodeURIComponent(saved)}
              >
                打开看板
              </Link>
            )}
          </Notice>
        )}
        {run && !run.demo && run.day !== today && (
          <Notice tone="info">
            当前结果为 {run.day} 查询的快照，请重新查询以更新到期状态。
          </Notice>
        )}
      </section>
      {run ? (
        <SceneResults
          key={revision}
          scene={scene}
          run={run}
          view={options}
          onView={revise}
          filters={filters}
        />
      ) : (
        !busy &&
        !error && (
          <section className="wo-card">
            <h2>{scene.name}</h2>
            <p className="wo-sub">{scene.purpose}</p>
            <p className="wo-sub">
              {online
                ? '选择范围后点击「查询当前组织」。尚未读取业务记录。'
                : '可先查看虚构示例。'}
            </p>
          </section>
        )
      )}
      {inRouter && (
        <div className="wo-row wo-sub">
          只读查询 · 不更改金蝶单据
          <Link className="underline" to="/work/scenes?tab=coverage">
            检查表单与权限
          </Link>
          <Link className="underline" to={'/work/accuracy?scene=' + scene.id}>
            与标准报表核对
          </Link>
          <Link className="underline" to="/work/templates">
            更多模板
          </Link>
          {online && (
            <Link className="underline" to="/work/todos">
              查看本机待办
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
