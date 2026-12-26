import { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { type Dashboard, type Dataset, type Widget } from '../analysis/types';
import { useBoardTheme } from '../analysis/themes';
import { useAnalysisStore } from '../analysis/store';
import { ALL_TEMPLATES, instantiateTemplate } from '../analysis/templates';
import { runQuery, runMerged, type QueryChartResult } from '../analysis/query';
import {
  defaultBoardScope,
  scopedDataset,
  withBoardFilters,
} from '../analysis/boardScope';
import { ChartView } from '../analysis/ChartView';
import { boardPalette, columnHeaders } from '../analysis/chartPresentation';
import { SupplierReview } from '../analysis/SupplierReview';
import { SearchBox } from './Common';
import { SceneResults } from '../scenarios/SceneResults';
import { readScenario } from '../scenarios/run';
import { demoRun } from '../scenarios/demo';
import { sceneById, searchable } from '../scenarios/registry';
import { sampleData } from '../insights/sample';
import { Results } from '../insights/InsightBoard';
import { readData } from '../insights/read';
import { readPivot } from './pivotLive';
import { PivotDisplay } from './PivotPage';
import { useAction } from './useAction';
import { Card, Page, Notice, PollControl } from './Common';
import { message, useOffice, updateOffice, toggle, type Office } from './book';
import { marks } from './inbox';
import { useEvents } from './useEvents';
type Settings = NonNullable<Office['screen']>;
type Slide = {
  id: string;
  dashboard: Dashboard;
  datasets: Dataset[];
  demo: boolean;
};
type WidgetData = {
  dataset: Dataset;
  result: QueryChartResult;
  widget: Widget;
};
async function getSlide(s: Slide, day: string, signal: AbortSignal) {
  const { dashboard, datasets, demo } = s;
  const scenario = dashboard.scenario
    ? demo
      ? demoRun(dashboard.scenario, day)
      : await readScenario(dashboard.scenario, signal)
    : undefined;
  const info = dashboard.insight;
  const summary = info
    ? demo
      ? sampleData(info.id, day)
      : await readData(info, signal)
    : undefined;
  const pivot = dashboard.pivot
    ? await readPivot(dashboard.pivot, signal)
    : undefined;
  const config = defaultBoardScope(datasets);
  const widgets: WidgetData[] = [];
  const items = dashboard.widgets
    .slice()
    .sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  for (const widget of items) {
    signal.throwIfAborted();
    const [dataset, ...sources] = [widget.datasetId, ...widget.sources].map(
      (id) => {
        const d = datasets.find((d) => d.id === id);
        if (!d || !d.formId) throw new Error('请先配置图表 ' + widget.title);
        return withBoardFilters(
          scopedDataset(d, config, day),
          dashboard.filters,
        );
      },
    );
    const result = sources.length
      ? await runMerged(
          [dataset, ...sources].map((v) => ({ dataset: v, legend: v.name })),
          undefined,
          signal,
        )
      : await runQuery(dataset, { signal });
    if (result.problem || (result.queryTruncated && !dataset.columns.length))
      throw new Error(widget.title + ' · ' + (result.problem || '数据不完整'));
    widgets.push({ widget, dataset, result });
  }
  signal.throwIfAborted();
  return { summary, widgets, at: Date.now(), pivot, scenario };
}
function Viewer({
  slide,
  settings,
  step,
  pause,
  paused,
  count,
  index,
  close,
  hide,
}: {
  slide: Slide;
  settings: Settings;
  step: (n: number) => void;
  pause: () => void;
  paused: boolean;
  count: number;
  index: number;
  close: () => void;
  hide: boolean;
}) {
  const [seq, refresh] = useState(0),
    [busy, wait] = useState(true),
    [error, fail] = useState('');
  const [state, load] = useState<Awaited<ReturnType<typeof getSlide>>>();
  const day = useBusinessDay(),
    theme = useBoardTheme();
  const palette = useMemo(() => boardPalette(theme), [theme]);
  const events = useEvents(),
    book = useOffice((s) => s.book);
  const alarms = events.alerts.filter((a) => marks(a, book) === '新提醒');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hide) return;
    let timer: ReturnType<typeof setTimeout>;
    const ctl = new AbortController();
    const read = async () => {
      wait(true);
      try {
        const next = await getSlide(slide, day, ctl.signal);
        if (!ctl.signal.aborted) {
          load(next);
          fail('');
        }
      } catch (e) {
        if (!ctl.signal.aborted) fail(message(e));
      } finally {
        if (!ctl.signal.aborted) {
          wait(false);
          if (settings.minutes)
            timer = setTimeout(read, settings.minutes * 60000);
        }
      }
    };
    void read();
    return () => {
      ctl.abort();
      clearTimeout(timer);
    };
  }, [hide, seq, slide, day, settings.minutes]);
  const settled = !!state || !!error;
  useEffect(() => {
    if (!settled || hide || paused || count < 2) return;
    const timer = window.setTimeout(() => step(1), settings.seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [settled, hide, paused, count, step, settings.seconds]);
  useEffect(() => {
    if (!state || hide || paused) return;
    const box = ref.current;
    const to = box ? Math.max(0, box.scrollHeight - box.clientHeight) : 0;
    const start = Date.now(),
      duration = settings.seconds * 1000;
    const t =
      to && box
        ? window.setInterval(() => {
            const progress = (Date.now() - start) / duration;
            box.scrollTop =
              to *
              Math.max(
                0,
                Math.min(
                  1,
                  ((count === 1 ? progress % 1 : progress) - 0.15) / 0.7,
                ),
              );
          }, 80)
        : undefined;
    return () => window.clearInterval(t);
  }, [state, hide, paused, count, settings.seconds]);
  const { dashboard: d } = slide;
  return (
    <section className="wo-screen wo-stack">
      <div className="wo-row spread wo-screen-bar">
        <div>
          <span className="wo-sub">
            {index + 1} / {count} {slide.demo ? '演示 · 虚构数据' : '实时看板'}{' '}
            {state
              ? '上次成功 ' + new Date(state.at).toLocaleString()
              : '尚未刷新成功'}
          </span>
          <h1 className="wo-title">{d.name}</h1>
        </div>
        <div className="wo-row">
          {settings.alerts && !slide.demo && (
            <span className={alarms.length ? 'wo-warn' : 'wo-badge'}>
              预警中心 · {alarms.length} 条新提醒
              {events.localOnly ? '（本机）' : ''}
            </span>
          )}
          <PollControl busy={busy} onRefresh={() => refresh((v) => v + 1)} />
          {count > 1 && (
            <button
              aria-label="上一屏"
              className="wo-btn"
              onClick={() => step(-1)}
            >
              <ChevronLeft size={16} />
            </button>
          )}
          <button className="wo-btn" onClick={pause}>
            {paused ? (
              <>
                <Play size={14} />
                继续
              </>
            ) : (
              <>
                <Pause size={14} />
                {count > 1 ? '暂停轮播' : '暂停滚动'}
              </>
            )}
          </button>
          {count > 1 && (
            <button
              aria-label="下一屏"
              className="wo-btn"
              onClick={() => step(1)}
            >
              <ChevronRight size={16} />
            </button>
          )}
          <button className="wo-btn" onClick={close}>
            <X size={15} />
            退出大屏
          </button>
        </div>
      </div>
      <Notice>{error && error + (state ? ' · 保留上次完整结果' : '')}</Notice>
      <div
        ref={ref}
        className="wo-stack min-h-0 overflow-auto wo-scroll flex-1"
      >
        {!state && busy && <p className="wo-empty">正在读取本屏的全部数据…</p>}
        {state && (
          <>
            {state.scenario && d.scenario && (
              <SceneResults
                key={state.at}
                scene={sceneById(d.scenario.id)!}
                run={state.scenario}
                view={d.scenario}
                compact
              />
            )}
            {state.summary && d.insight && (
              <Results
                key={state.at}
                presentation
                data={state.summary}
                options={d.insight}
              />
            )}
            {state.pivot && d.pivot && (
              <>
                <p className="wo-sub">{state.pivot.notes}</p>
                <PivotDisplay
                  title={d.name}
                  grid={state.pivot.grid}
                  o={d.pivot}
                  matrix={state.pivot.matrix}
                />
              </>
            )}
            {d.review && <SupplierReview theme={theme} />}
            <div className="wo-screen-grid">
              {state.widgets.map(({ widget: w, dataset, result }) => (
                <section
                  className="wo-card flex flex-col"
                  key={w.id}
                  style={{
                    gridColumn: 'span ' + Math.max(3, Math.min(12, w.layout.w)),
                    height: dataset.columns.length
                      ? 450
                      : w.chartType === 'kpi'
                        ? 195
                        : 345,
                  }}
                >
                  <h2 className="pb-3">
                    {w.title}
                    {dataset.columns.length && result.queryTruncated
                      ? ' · 前 20 行'
                      : ''}
                  </h2>
                  <div className="min-h-0 flex-1">
                    <ChartView
                      dataset={dataset}
                      chartType={w.chartType}
                      result={result}
                      palette={palette}
                      dark={theme.dark}
                      headers={columnHeaders(null, dataset)}
                    />
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
const defaults: Settings = {
  ids: ['builtin-arrivals', 'builtin-spend', 'builtin-quality'],
  seconds: 30,
  minutes: 5,
  alerts: true,
};
function Configure() {
  const dashboards = useAnalysisStore((s) => s.dashboards),
    datasets = useAnalysisStore((s) => s.datasets);
  const pref = useOffice((s) => s.book.screen),
    [opts, change] = useState(pref ?? defaults);
  const [search, find] = useState(''),
    [selectedOnly, filter] = useState(false);
  const [hidden, set] = useState(document.hidden),
    [playlist, start] = useState<Slide[]>([]),
    [i, choose] = useState(0),
    [paused, pause] = useState(false);
  const { run, busy, error } = useAction();
  const online = useKingdeeStore((s) => !!s.sessionId);
  const slides = useMemo<Slide[]>(
    () => [
      ...dashboards.map((d) => ({
        id: d.id,
        dashboard: d,
        datasets: datasets.filter((x) =>
          d.widgets.some((w) => [w.datasetId, ...w.sources].includes(x.id)),
        ),
        demo: false,
      })),
      ...ALL_TEMPLATES.map((t) => ({
        ...instantiateTemplate(t),
        id: 'builtin-' + t.id,
        demo: false,
      })),
    ],
    [dashboards, datasets],
  );
  const selected = opts.ids.flatMap((id) => slides.filter((s) => s.id === id));
  const demo = selected
    .filter(
      (s) =>
        (s.dashboard.insight || s.dashboard.scenario) &&
        s.id.startsWith('builtin-'),
    )
    .map((s) => ({ ...s, demo: true }));
  const active = playlist.length > 0;
  const move = useCallback(
    (n: number) =>
      choose((index) => (index + n + playlist.length) % playlist.length),
    [playlist.length],
  );
  function stop() {
    start([]);
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
  }
  function show(items: Slide[]) {
    if (!items.length) return;
    choose(0);
    pause(false);
    start(items);
    if (document.fullscreenEnabled)
      void document.documentElement.requestFullscreen().catch(() => {});
  }
  useEffect(() => {
    if (!active) return;
    document.documentElement.classList.add('wo-present');
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop();
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        pause((v) => !v);
      }
    };
    const visibility = () => set(document.hidden);
    const changed = () => {
      if (!document.fullscreenElement) start([]);
    };
    document.addEventListener('keydown', keys);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.documentElement.classList.remove('wo-present');
      document.removeEventListener('keydown', keys);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('fullscreenchange', changed);
    };
  }, [active, move]);
  if (active)
    return (
      <Viewer
        key={playlist[i].id}
        slide={playlist[i]}
        hide={hidden}
        settings={opts}
        step={move}
        paused={paused}
        pause={() => pause(!paused)}
        close={stop}
        count={playlist.length}
        index={i}
      />
    );
  return (
    <Page
      title="数据大屏"
      sub="选择看板依次轮播。窗口隐藏后暂停轮播与刷新，返回时重新查询。Esc 退出，方向键切换。"
      action={
        <button
          disabled={!online || !selected.length}
          className="wo-btn primary"
          onClick={() => show(selected)}
        >
          <Maximize2 size={15} />
          全屏播放
        </button>
      }
    >
      <Card
        title="轮播设置"
        sub="有多个看板时按勾选顺序播放，每次进入一屏会重新读取。单屏停留时按刷新间隔更新。"
      >
        <div className="wo-filter">
          {(
            [
              ['seconds', '每屏停留（秒）', [10, 15, 30, 60, 120, 300]],
              ['minutes', '单屏刷新（分钟）', [0, 1, 3, 5, 10, 15, 30, 60]],
            ] as const
          ).map(([key, label, values]) => (
            <label key={key} className="wo-label">
              {label}
              <select
                className="wo-field"
                value={opts[key]}
                onChange={(e) => change({ ...opts, [key]: +e.target.value })}
              >
                {values.map((n) => (
                  <option key={n} value={n}>
                    {n || '关闭'}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="wo-btn">
            <input
              type="checkbox"
              checked={opts.alerts}
              onChange={(e) => change({ ...opts, alerts: e.target.checked })}
            />
            显示预警数
          </label>
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() =>
              run(
                '保存',
                () =>
                  updateOffice((b) => {
                    b.screen = opts;
                  }),
                '已保存轮播设置',
              )
            }
          >
            保存设置
          </button>
          <button
            className="wo-btn"
            disabled={!demo.length}
            onClick={() => show(demo)}
          >
            演示已选业务模板 · 虚构数据
          </button>
        </div>
        <Notice>{error}</Notice>
      </Card>
      <Card
        title={'已选 ' + selected.length + ' 块看板'}
        sub="需要现场上传 Excel 的透视表无法自动刷新，请在透视表页面打开。演示模式只播放勾选的内置业务分析和场景示例。"
        action={
          <div className="wo-row">
            <SearchBox
              placeholder="看板、场景或表单"
              value={search}
              onChange={find}
            />
            <button
              className="wo-btn"
              aria-pressed={selectedOnly}
              onClick={() => filter(!selectedOnly)}
            >
              只看已选
            </button>
            <button
              className="wo-btn"
              onClick={() => change({ ...opts, ids: [] })}
            >
              清空选择
            </button>
          </div>
        }
      >
        <div className="wo-grid">
          {slides
            .filter((s) => {
              if (selectedOnly && !opts.ids.includes(s.id)) return false;
              const text = search.trim().toLowerCase();
              if (!text || s.dashboard.name.toLowerCase().includes(text))
                return true;
              const spec = sceneById(s.dashboard.scenario?.id);
              return spec && searchable(spec).includes(text);
            })
            .map((s) => {
              const d = s.dashboard,
                local =
                  d.pivot &&
                  (d.pivot.left.kind === 'excel' ||
                    d.pivot.right?.kind === 'excel'),
                empty =
                  !d.widgets.length &&
                  !d.insight &&
                  !d.scenario &&
                  !d.review &&
                  !d.pivot;
              return (
                <label key={s.id} className="wo-kpi wo-row cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!!local || empty}
                    checked={opts.ids.includes(s.id)}
                    onChange={() =>
                      change({
                        ...opts,
                        ids: toggle(opts.ids.slice().reverse(), s.id).reverse(),
                      })
                    }
                  />
                  <span className="flex-1">
                    {d.name}{' '}
                    <small className="wo-sub">
                      {local
                        ? '需选文件'
                        : empty
                          ? '空看板'
                          : s.id.startsWith('builtin-')
                            ? '内置'
                            : '我的'}
                    </small>
                  </span>
                  {opts.ids.includes(s.id) && (
                    <span className="wo-badge">{selected.indexOf(s) + 1}</span>
                  )}
                </label>
              );
            })}
        </div>
      </Card>
    </Page>
  );
}
export default function ScreenPage() {
  const ready = useOffice((s) => s.ready);
  return ready ? <Configure /> : <p className="wo-empty">正在加载大屏设置…</p>;
}
