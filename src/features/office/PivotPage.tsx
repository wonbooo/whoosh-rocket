import { scenePivot } from '../scenarios/pivot';
import { sceneById } from '../scenarios/registry';
import { scenarioSchema } from '../scenarios/settings';
import { SheetSwitch } from '../sheets/SheetSwitch';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import type { Dashboard } from '../analysis/types';
import { usePendingWork } from '@/lib/usePendingWork';
import { fmt } from '../insights/lines';
import { saveBoard } from './saveBoard';
import { message } from './book';
import { useAction } from './useAction';
import { Page, Card, Table, Notice, ExportView } from './Common';
import type { Grid } from './workbooks';
import { saveSheets } from './files';
import { buildPivot, readGrid } from './pivotLive';
import { Source, PivotControls, JoinKeys } from './PivotControls';
import { blankPivot, type Pivot } from './pivotSchema';
import { makePivot, type PivotCell } from './pivot';
type Matrix = ReturnType<typeof makePivot>;
function PivotChart({
  o,
  matrix,
  pick,
}: {
  o: Pivot;
  matrix: Matrix;
  pick: (c: PivotCell, label: string) => void;
}) {
  const [n, choose] = useState(0);
  const i = n >= matrix.headers.length - 1 ? 0 : n;
  const rows = matrix.results
    .filter((p) => !p.total || !o.rows.length)
    .slice(0, 60);
  const values = rows.map((p) => p.cells[i].value);
  const v = o.values[i % o.values.length],
    goal = v.warning ? v.threshold : undefined;
  const bounds = values.filter((v): v is number => v != null),
    max = Math.max(...bounds, goal ?? 0, 0),
    min = Math.min(...bounds, goal ?? 0, 0);
  const y = (a: number) => 164 - ((a - min) / (max - min || 1)) * 150;
  const w = Math.max(560, rows.length * 82),
    width = w / rows.length;
  const x = (n: number) => width * (n + 0.5);
  return (
    <>
      <div className="wo-row spread mb-2">
        <select
          className="wo-field"
          aria-label="绘图指标"
          value={i}
          onChange={(e) => choose(+e.target.value)}
        >
          {matrix.headers.slice(1).map((h, j) => (
            <option value={j} key={j}>
              {h}
            </option>
          ))}
        </select>
        <span className="wo-sub">
          {matrix.results.length > 60 ? '展示前 60 项 · ' : ''}
          {goal != null ? '阈值 ' + goal + ' · ' : ''}点击图形核对明细
        </span>
      </div>
      <div className="overflow-x-auto">
        <svg
          className="w-full"
          style={{ minWidth: w, height: 230 }}
          viewBox={'0 0 ' + w + ' 213'}
          preserveAspectRatio="none"
          aria-label="指标分布"
        >
          <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="var(--wo-line)" />
          {goal != null && (
            <line
              x1={0}
              x2={w}
              y1={y(goal)}
              y2={y(goal)}
              stroke="var(--wo-danger)"
              strokeDasharray="6 4"
            />
          )}
          {rows.map((p, n) => {
            const c = p.cells[i],
              a = c.value,
              prior = values[n - 1];
            const color = c.alert ? 'var(--wo-danger)' : 'var(--wo-mark)',
              open = () => pick(c, p.label + ' / ' + matrix.headers[i + 1]);
            return (
              <g
                key={p.id}
                tabIndex={c.items.length ? 0 : -1}
                role="button"
                className="cursor-pointer"
                aria-label={p.label + ' ' + fmt(a)}
                onClick={open}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') open();
                }}
              >
                <title>{p.label + ' · ' + (c.note ?? fmt(a))}</title>
                {a != null &&
                  (o.chart === 'line' ? (
                    <>
                      {prior != null && (
                        <line
                          x1={x(n - 1)}
                          y1={y(prior)}
                          x2={x(n)}
                          y2={y(a)}
                          stroke="var(--wo-mark)"
                          strokeWidth="2"
                        />
                      )}
                      <circle cx={x(n)} cy={y(a)} fill={color} r={5} />
                    </>
                  ) : (
                    <rect
                      x={x(n) - 17}
                      y={Math.min(y(0), y(a))}
                      width={34}
                      height={Math.max(1, Math.abs(y(a) - y(0)))}
                      fill={color}
                      rx={4}
                    />
                  ))}
                <text
                  x={x(n)}
                  y={a == null ? 156 : y(a) + (a < 0 ? 15 : -6)}
                  fontSize="11"
                  fill="currentColor"
                  textAnchor="middle"
                >
                  {fmt(a, 2)}
                </text>
                <text
                  x={x(n)}
                  y="201"
                  fontSize="11"
                  fill="currentColor"
                  textAnchor="middle"
                >
                  {p.label.length > 8 ? p.label.slice(0, 7) + '…' : p.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}
export function PivotDisplay({
  grid,
  o,
  matrix,
  title,
  edit,
}: {
  grid: Grid;
  o: Pivot;
  matrix: Matrix;
  title: string;
  edit?: (p: Partial<Pivot>) => void;
}) {
  const [focus, set] = useState<{
    c: PivotCell;
    label: string;
    matrix: Matrix;
  }>();
  const active = focus?.matrix === matrix ? focus : undefined;
  const area = useRef<HTMLDivElement>(null),
    { error, run } = useAction();
  const pick = (c: PivotCell, label: string) => {
    if (!c.items.length) return;
    set({ c, label, matrix });
    requestAnimationFrame(() =>
      area.current
        ?.querySelector('.wo-focus')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };
  const model = useMemo(
    () => ({
      pivot: true,
      headers: matrix.headers,
      rows: matrix.results.map((p) => [
        p.label,
        ...p.cells.map((c) =>
          c.alert || c.note
            ? (c.alert ? '⚑ ' : '') +
              (c.value == null ? '—' : fmt(c.value, 4)) +
              (c.note ? ' · ' + c.note : '')
            : c.value,
        ),
      ]),
    }),
    [matrix],
  );
  const peaks = matrix.headers
    .slice(1)
    .map((_, i) =>
      matrix.results.reduce(
        (m, p) =>
          p.total && o.rows.length
            ? m
            : Math.max(m, Math.abs(p.cells[i].value ?? 0)),
        0,
      ),
    );
  const alerts = matrix.results.reduce(
    (n, p) => n + p.cells.filter((c) => c.alert).length,
    0,
  );
  const sheet = (items: Grid['rows'], name: string) => ({
    name,
    rows: [grid.headers, ...items],
  });
  return (
    <section className="wo-stack" ref={area} data-guide="pivot-display">
      <Card
        title={title}
        sub={
          matrix.rows.length +
          ' 条明细 · ' +
          alerts +
          ' 个阈值提醒 · 点击单元格查看来源'
        }
        action={
          <ExportView
            title={title}
            target={area}
            sheets={() => [
              { name: '透视表', rows: matrix.table },
              sheet(matrix.rows, '筛选明细'),
              ...(active ? [sheet(active.c.items, '选中明细')] : []),
            ]}
          />
        }
      >
        {edit && (
          <div data-no-export="" className="wo-row mb-3">
            {(
              [
                ['bars', '柱状'],
                ['line', '趋势'],
                ['heat', '热力'],
                ['table', '表格'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className="wo-btn"
                aria-pressed={o.chart === k}
                onClick={() => edit({ chart: k })}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {['bars', 'line'].includes(o.chart) && (
          <PivotChart matrix={matrix} o={o} pick={pick} />
        )}
        <SheetSwitch
          model={model}
          onPick={(row, col) => {
            const p = matrix.results[row];
            if (p?.cells[col - 1])
              pick(p.cells[col - 1], p.label + ' / ' + matrix.headers[col]);
          }}
        >
          <Table
            items={matrix.results}
            columns={matrix.headers}
            size={22}
            render={(p) => [
              <b>{p.label}</b>,
              ...p.cells.map((c, i) => (
                <button
                  disabled={!c.items.length}
                  title={c.note ?? '查看 ' + c.items.length + ' 条明细'}
                  style={{
                    color: c.alert ? 'var(--wo-danger)' : undefined,
                    background:
                      active?.c === c
                        ? 'var(--wo-faint)'
                        : o.chart === 'heat' && peaks[i]
                          ? 'color-mix(in srgb,var(--wo-mark) ' +
                            Math.min(
                              46,
                              (46 * Math.abs(c.value ?? 0)) / peaks[i],
                            ) +
                            '%, transparent)'
                          : undefined,
                  }}
                  className="block w-full rounded p-1 text-right hover:underline"
                  onClick={() =>
                    pick(c, p.label + ' / ' + matrix.headers[i + 1])
                  }
                >
                  {c.alert ? '⚑ ' : ''}
                  {c.value == null && c.note ? '— ' + c.note : fmt(c.value, 4)}
                  {c.value != null && c.note ? ' *' : ''}
                </button>
              )),
            ]}
          />
        </SheetSwitch>
        <p className="wo-sub mt-2">
          * 数值聚合忽略空白。跨组织、币别或单位的非可比合计显示原因。Excel
          自定义列请先核对口径。
        </p>
      </Card>
      {active && (
        <Card
          className="wo-focus"
          title={active.label + ' · ' + active.c.items.length + ' 条来源'}
          action={
            <button className="wo-btn" onClick={() => set(undefined)}>
              收起
            </button>
          }
        >
          <Table
            items={active.c.items}
            columns={grid.headers}
            render={(r) => r}
            onPage={(items) => (
              <button
                className="wo-btn"
                onClick={() =>
                  run('导出', () =>
                    saveSheets(title + '-本页', [sheet(items, '本页')]),
                  )
                }
              >
                本页 Excel
              </button>
            )}
          />
          <Notice>{error}</Notice>
        </Card>
      )}
    </section>
  );
}
const sample: Grid = {
  title: '虚构采购数据',
  headers: ['供应商', '月份', '物料', '实际金额', '计划金额', '币别'],
  rows: [
    ['清溪', '2026-09', '纸箱', 4300, 4200, 'CNY'],
    ['青禾', '2026-09', '内托', 3900, 4200, 'CNY'],
    ['晴川', '2026-09', '条码贴', 3200, 3400, 'CNY'],
    ['清溪', '2026-10', '纸箱', 4800, 5100, 'CNY'],
    ['青禾', '2026-10', '内托', 4500, 4200, 'CNY'],
    ['晴川', '2026-10', '条码贴', 4200, 4100, 'CNY'],
  ],
};
const initial: Pivot = {
  ...blankPivot(),
  rows: ['供应商'],
  columns: ['月份'],
  values: [
    {
      field: '实际金额',
      other: '计划金额',
      operation: 'completion',
      name: '预算使用率',
      threshold: 100,
      warning: 'above',
    },
  ],
};
export default function PivotPage({
  dashboard,
  scene,
  requested,
}: {
  dashboard?: Dashboard;
  scene?: string | null;
  requested?: unknown;
}) {
  const focus = sceneById(scene);
  const [o, set] = useState(() => {
      if (dashboard?.pivot) return dashboard.pivot;
      if (!focus) return blankPivot();
      const opts = scenarioSchema.safeParse(requested);
      return scenePivot(
        opts.success && opts.data.id === focus.id
          ? opts.data
          : { id: focus.id },
      );
    }),
    [a, left] = useState<Grid>(),
    [b, right] = useState<Grid>();
  const [name, rename] = useState(
      dashboard?.name ?? (focus ? focus.name + '透视表' : '我的数据透视表'),
    ),
    [saved, store] = useState(''),
    [baseline, remember] = useState(JSON.stringify(o));
  const [minimized, hide] = useState(false);
  const online = useKingdeeStore((s) => !!s.sessionId);
  const { run, error, busy } = useAction();
  const edit = (patch: Partial<Pivot>) => {
    set((prev) => ({ ...prev, ...patch }));
    store('');
  };
  usePendingWork('透视表配置', baseline !== JSON.stringify(o) && a !== sample);
  const merged = useMemo(() => {
    if (!a) return;
    try {
      return { ...buildPivot(o, a, b), error: '' };
    } catch (e) {
      return { error: message(e), grid: undefined, joined: undefined };
    }
  }, [a, b, o]);
  const content = useMemo(() => {
    if (!merged?.grid) return;
    try {
      return {
        matrix: makePivot(merged.grid, o, merged.joined?.repeated),
        error: '',
      };
    } catch (e) {
      return { error: message(e) };
    }
  }, [merged, o]);
  const [notice, warn] = useState('');
  const allLive =
    dashboard?.pivot?.left.kind === 'live' &&
    dashboard.pivot.right?.kind !== 'scenario' &&
    dashboard.pivot.right?.kind !== 'excel';
  useEffect(() => {
    if (!dashboard?.pivot || !allLive) return;
    const ctl = new AbortController(),
      p = dashboard.pivot;
    void (async () => {
      const l = await readGrid(p.left, ctl.signal);
      const r = p.right ? await readGrid(p.right, ctl.signal) : undefined;
      if (!ctl.signal.aborted) {
        left(l.grid);
        right(r?.grid);
        warn([l.notes, r?.notes].filter(Boolean).join(' · '));
        hide(true);
      }
    })().catch((e) => {
      if (!ctl.signal.aborted) warn(message(e));
    });
    return () => ctl.abort();
  }, [dashboard?.pivot, allLive]);
  const grid = merged?.grid;
  const view = (
    <div
      className="wo-stack"
      data-help-screen={
        !a && !dashboard && o.left.kind !== 'scenario'
          ? 'pivot-start'
          : grid && content?.matrix
            ? 'pivot-result'
            : 'pivot-fields'
      }
      data-help-detail={minimized ? 'minimized' : 'full'}
    >
      <div className="wo-row spread">
        <div className="wo-row">
          {!dashboard && (
            <input
              aria-label="看板名称"
              className="wo-field"
              maxLength={80}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          )}
          <button
            className="wo-btn primary"
            disabled={!content?.matrix || !!busy}
            onClick={() =>
              run(
                '保存',
                async () => {
                  const id = await saveBoard(
                    dashboard?.name ?? name,
                    { pivot: o },
                    dashboard,
                  );
                  store(id);
                  remember(JSON.stringify(o));
                },
                online ? '看板配置已保存' : '已在当前离线会话中保存配置',
              )
            }
          >
            {dashboard ? '更新透视配置' : '保存为看板'}
          </button>
          {saved && !dashboard && (
            <Link
              className="wo-btn"
              to={'/analysis/board?board=' + encodeURIComponent(saved)}
            >
              打开看板
            </Link>
          )}
        </div>
        <div className="wo-row">
          {!a && !dashboard && o.left.kind !== 'scenario' && (
            <button
              className="wo-btn"
              onClick={() => {
                left(sample);
                right(undefined);
                set(initial);
                remember(JSON.stringify(initial));
              }}
            >
              试用虚构数据
            </button>
          )}
          {a && (
            <button className="wo-btn" onClick={() => hide(!minimized)}>
              {minimized ? '展开配置' : '收起配置'}
            </button>
          )}
          <button
            className="wo-btn"
            onClick={() => {
              set(blankPivot());
              left(undefined);
              right(undefined);
              store('');
              warn('');
              hide(false);
            }}
          >
            清空编辑区
          </button>
        </div>
      </div>
      <Notice>{error}</Notice>
      <Notice tone="info">{notice}</Notice>
      {grid?.demo && (
        <Notice tone="info">
          当前使用虚构场景数据，仅用于试算。看板只保存配置，不保存示例行。
        </Notice>
      )}
      {a === sample && (
        <Notice tone="info">
          当前使用虚构采购数据。只保存配置，不会将示例当成实际数据。
        </Notice>
      )}
      {(!minimized || !grid || !content?.matrix) && (
        <>
          <div className="wo-grid" data-guide="pivot-source">
            <Source
              side="left"
              grid={a}
              spec={o.left}
              load={left}
              change={(v) => {
                if (
                  v.kind === 'scenario' &&
                  !o.right &&
                  (o.left.kind !== 'scenario' ||
                    o.left.options.id !== v.options.id)
                )
                  edit(scenePivot(v.options));
                else if (
                  v.kind !== 'scenario' &&
                  o.left.kind === 'scenario' &&
                  !o.right
                )
                  edit({ ...blankPivot(), left: v });
                else edit({ left: v });
              }}
            />
            {o.right && (
              <Source
                side="right"
                grid={b}
                spec={o.right}
                load={right}
                change={(v) => edit({ right: v })}
              />
            )}
          </div>
          <div className="wo-row">
            <label className="wo-btn">
              <input
                type="checkbox"
                checked={!!o.right}
                onChange={(e) => {
                  right(undefined);
                  edit({
                    right: e.target.checked ? { kind: 'excel' } : undefined,
                    keys: [],
                  });
                }}
              />
              关联第二张表
            </label>
            {grid && (
              <button
                className="wo-btn"
                onClick={() =>
                  edit({
                    ...blankPivot(),
                    left: o.left,
                    right: o.right,
                    keys: o.keys,
                  })
                }
              >
                重置行列和指标
              </button>
            )}
          </div>
          {o.right && a && b && <JoinKeys a={a} b={b} o={o} edit={edit} />}
          {grid && (
            <div className="wo-stack" data-guide="pivot-controls">
              <PivotControls grid={grid} o={o} edit={edit} />
            </div>
          )}
        </>
      )}
      {merged?.joined && (
        <Notice tone="info">
          主表未匹配 {merged.joined.unmatched} 行 · 关联表未使用{' '}
          {merged.joined.unused} 行 ·{' '}
          {merged.joined.repeated
            ? '多对一关联，关联表数值限制重复汇总'
            : '已通过唯一性检查'}
        </Notice>
      )}
      <Notice>{merged?.error || content?.error}</Notice>
      {grid && content?.matrix && (
        <PivotDisplay
          title={(grid.demo ? '虚构示例 · ' : '') + (dashboard?.name ?? name)}
          o={o}
          edit={edit}
          grid={grid}
          matrix={content.matrix}
        />
      )}
    </div>
  );
  return dashboard ? (
    view
  ) : (
    <Page
      title="数据透视表"
      sub="用金蝶明细、本机记录或 Excel 做多表分析。看板只保存配置，不保存工作簿和原始数据。"
    >
      {view}
    </Page>
  );
}
