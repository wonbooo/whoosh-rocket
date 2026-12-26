import { useRef, useState, useEffect } from 'react';
import { UploadBooks, ColumnSelect } from './ExcelTools';
import { useAction } from './useAction';
import { Card, Notice } from './Common';
import { SettingsFields } from '../insights/InsightBoard';
import {
  defaultSettings,
  subjects,
  catalog,
  type Subject,
} from '../insights/registry';
import { businessSections, sceneById } from '../scenarios/registry';
import { demoRun } from '../scenarios/demo';
import { sceneGrid } from '../scenarios/pivot';
import {
  dated,
  periods,
  scenarioSchema,
  scopeText,
  type ScenarioSettings,
} from '../scenarios/settings';
import { businessDay } from '@/lib/businessDate';
import { move } from '../insights/dates';
import { readGrid } from './pivotLive';
import type { Grid } from './workbooks';
import {
  calculations,
  type Pivot,
  type SourceSpec,
  type Value,
} from './pivotSchema';
type Side = 'left' | 'right';
export function Source({
  side,
  spec,
  change,
  grid,
  load,
}: {
  side: Side;
  spec: SourceSpec;
  change: (s: SourceSpec) => void;
  grid?: Grid;
  load: (v?: Grid) => void;
}) {
  const controller = useRef<AbortController | undefined>(undefined);
  const { run, error, busy, setError } = useAction();
  const [notes, set] = useState('');
  useEffect(() => () => controller.current?.abort(), []);
  const edit = (s: SourceSpec) => {
    controller.current?.abort();
    load();
    set('');
    setError('');
    change(s);
  };
  const scene =
    spec.kind === 'scenario' ? sceneById(spec.options.id) : undefined;
  const changeScene = (patch: Partial<ScenarioSettings>) => {
    if (spec.kind === 'scenario')
      edit({ kind: 'scenario', options: { ...spec.options, ...patch } });
  };
  return (
    <Card
      title={side === 'left' ? '主表' : '关联表'}
      sub={
        grid
          ? grid.title +
            ' · ' +
            grid.rows.length +
            ' 行 / ' +
            grid.headers.length +
            ' 列'
          : spec.kind === 'excel'
            ? '仅读取首个工作表，重新打开需要再选一次。'
            : '选择日期和组织后读取明细。'
      }
    >
      <div className="wo-row mb-2">
        <select
          className="wo-field"
          aria-label={(side === 'left' ? '主表' : '关联表') + '来源'}
          value={spec.kind === 'excel' ? 'excel' : spec.options.id}
          onChange={(e) =>
            edit(
              e.target.value === 'excel'
                ? { kind: 'excel' }
                : sceneById(e.target.value)
                  ? { kind: 'scenario', options: { id: e.target.value } }
                  : {
                      kind: 'live',
                      options: defaultSettings(e.target.value as Subject),
                    },
            )
          }
        >
          <option value="excel">本地 Excel</option>
          {subjects.map((id) => (
            <option value={id} key={id}>
              {catalog[id].name} · {catalog[id].source}
            </option>
          ))}
          {businessSections.map((group) => (
            <optgroup key={group.id} label={group.title}>
              {group.scenes.map((x) => (
                <option value={x.id} key={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {spec.kind === 'excel' ? (
          <UploadBooks multiple={false} number={1} accept={(g) => load(g[0])} />
        ) : (
          <button
            disabled={!!busy}
            className="wo-btn primary"
            onClick={() =>
              run('读取', async () => {
                load();
                set('');
                const c = new AbortController();
                controller.current = c;
                if (
                  spec.kind === 'scenario' &&
                  !scenarioSchema.safeParse(spec.options).success
                )
                  throw new Error('请核对业务日期范围，单次最多 366 天');
                const data = await readGrid(spec, c.signal);
                c.signal.throwIfAborted();
                load(data.grid);
                set(data.notes);
              })
            }
          >
            {busy ? '读取中…' : '读取明细'}
          </button>
        )}
      </div>
      {spec.kind === 'scenario' && scene && (
        <div className="wo-stack">
          <div className="wo-row">
            {dated(scene) && (
              <label className="wo-label">
                日期范围
                <select
                  className="wo-field"
                  value={spec.options.period ?? 'last30'}
                  onChange={(e) => {
                    const period = e.target.value as ScenarioSettings['period'];
                    const today = businessDay();
                    changeScene({
                      period,
                      start: period === 'custom' ? move(today, -29) : undefined,
                      end: period === 'custom' ? today : undefined,
                    });
                  }}
                >
                  {Object.entries(periods).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {dated(scene) && spec.options.period === 'custom' && (
              <>
                <input
                  type="date"
                  aria-label="开始日期"
                  className="wo-field"
                  value={spec.options.start ?? ''}
                  onChange={(e) => changeScene({ start: e.target.value })}
                />
                <input
                  type="date"
                  aria-label="结束日期"
                  className="wo-field"
                  value={spec.options.end ?? ''}
                  onChange={(e) => changeScene({ end: e.target.value })}
                />
              </>
            )}
            {scene.check?.calculated?.includes('天') && (
              <label className="wo-label">
                观察天数
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={spec.options.horizon ?? 30}
                  className="wo-field"
                  onChange={(e) =>
                    changeScene({ horizon: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <button
              className="wo-btn sm"
              aria-pressed={!!spec.options.only}
              onClick={() => changeScene({ only: !spec.options.only })}
            >
              只看关注
            </button>
            <button
              className="wo-btn sm"
              disabled={!!busy}
              onClick={() =>
                run('示例', () => {
                  load();
                  set('');
                  const parsed = scenarioSchema.safeParse(spec.options);
                  if (!parsed.success)
                    throw new Error(parsed.error.issues[0].message);
                  const result = sceneGrid(demoRun(parsed.data));
                  load(result.grid);
                  set(result.notes);
                })
              }
            >
              试用场景示例
            </button>
          </div>
          <p className="wo-sub">
            {scopeText(scene)} · {scene.purpose}
          </p>
        </div>
      )}
      {spec.kind === 'live' && (
        <SettingsFields
          value={spec.options}
          change={(options) => edit({ kind: 'live', options })}
        />
      )}
      <Notice>{error}</Notice>
      {notes && <p className="wo-sub mt-2">{notes}</p>}
    </Card>
  );
}
type Update = (patch: Partial<Pivot>) => void;
export function JoinKeys({
  a,
  b,
  o,
  edit,
}: {
  a: Grid;
  b: Grid;
  o: Pivot;
  edit: Update;
}) {
  const next = {
    left: a.headers[0],
    right: b.headers.find((h) => h === a.headers[0]) ?? b.headers[0],
  };
  return (
    <Card
      title="左关联"
      sub="主表行全部保留，右侧须能通过关联键唯一确定一行。跨组织请同时使用组织与编码。"
      action={
        <button
          disabled={o.keys.length >= 6}
          className="wo-btn"
          onClick={() => edit({ keys: [...o.keys, next] })}
        >
          ＋ 关联键
        </button>
      }
    >
      {o.keys.map((pair, n) => (
        <div key={n} className="wo-filter mb-2">
          {(['left', 'right'] as const).map((side) => (
            <ColumnSelect
              key={side}
              columns={side === 'left' ? a.headers : b.headers}
              value={pair[side]}
              label={
                side === 'left' ? '主表键 ' + (n + 1) : '关联键 ' + (n + 1)
              }
              change={(v) =>
                edit({
                  keys: o.keys.map((p, j) =>
                    j === n ? { ...p, [side]: v } : p,
                  ),
                })
              }
            />
          ))}
          <button
            className="wo-btn"
            onClick={() => edit({ keys: o.keys.filter((_, j) => j !== n) })}
          >
            删除
          </button>
        </div>
      ))}
    </Card>
  );
}
const ops = Object.keys(calculations) as Value['operation'][];
function MetricEditor({
  v,
  change,
  headers,
  remove,
}: {
  v: Value;
  change: (v: Value) => void;
  headers: string[];
  remove?: () => void;
}) {
  const calc = ['difference', 'rate', 'completion'].includes(v.operation);
  const update = (patch: Partial<Value>) => change({ ...v, ...patch });
  return (
    <div className="wo-filter wo-kpi">
      <label className="wo-label">
        指标名称
        <input
          maxLength={80}
          className="wo-field w-32"
          placeholder="自动命名"
          value={v.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <label className="wo-label">
        计算方式
        <select
          className="wo-field"
          value={v.operation}
          onChange={(e) => {
            const operation = e.target.value as Value['operation'];
            update({
              operation,
              field: v.field === '*' ? headers[0] : v.field,
              other: ['difference', 'rate'].includes(operation)
                ? (headers[1] ?? headers[0])
                : undefined,
              target: operation === 'completion' ? 100 : undefined,
            });
          }}
        >
          {ops.map((op) => (
            <option value={op} key={op}>
              {calculations[op]}
            </option>
          ))}
        </select>
      </label>
      {v.operation !== 'count' && (
        <ColumnSelect
          label={calc ? '实际值（求和）' : '数值字段'}
          columns={headers}
          value={v.field}
          change={(field) => update({ field })}
        />
      )}
      {calc && (
        <ColumnSelect
          label={
            v.operation === 'difference'
              ? '减去（求和）'
              : '目标 / 分母（求和）'
          }
          columns={headers}
          value={v.other ?? ''}
          empty={v.operation === 'completion' ? '固定目标' : undefined}
          change={(other) => update({ other: other || undefined })}
        />
      )}
      {v.operation === 'completion' && !v.other && (
        <label className="wo-label">
          固定目标
          <input
            type="number"
            className="wo-field w-28"
            value={v.target ?? ''}
            onChange={(e) =>
              update({
                target: e.target.value ? e.target.valueAsNumber : undefined,
              })
            }
          />
        </label>
      )}
      <label className="wo-label">
        阈值提醒
        <select
          className="wo-field"
          value={v.warning ?? ''}
          onChange={(e) =>
            update({
              warning: (e.target.value as Value['warning']) || undefined,
              threshold: e.target.value ? (v.threshold ?? 0) : undefined,
            })
          }
        >
          <option value="">关闭</option>
          <option value="below">低于</option>
          <option value="above">高于</option>
        </select>
      </label>
      {v.warning && (
        <label className="wo-label">
          阈值
          <input
            className="wo-field w-24"
            type="number"
            value={v.threshold ?? ''}
            onChange={(e) =>
              update({
                threshold: e.target.value ? e.target.valueAsNumber : undefined,
              })
            }
          />
        </label>
      )}
      {remove && (
        <button className="wo-btn" onClick={remove}>
          删除指标
        </button>
      )}
    </div>
  );
}
export function PivotControls({
  grid,
  o,
  edit,
}: {
  grid: Grid;
  o: Pivot;
  edit: Update;
}) {
  const { headers } = grid;
  const [drag, set] = useState('');
  const choices = headers.filter((c) => ![...o.rows, ...o.columns].includes(c));
  function add(axis: 'rows' | 'columns' | 'values', field: string) {
    if (!field || !headers.includes(field)) return;
    if (axis === 'values') {
      if (o.values.length < 6)
        edit({ values: [...o.values, { field, operation: 'sum', name: '' }] });
    } else if (
      choices.includes(field) &&
      o[axis].length < (axis === 'rows' ? 4 : 3)
    )
      edit({ [axis]: [...o[axis], field] });
  }
  return (
    <Card
      title="设计透视表"
      sub="拖动字段到行、列或指标区，也可使用下拉框。比率和完成率以百分数显示。"
    >
      <div className="wo-stack">
        <div className="wo-row max-h-32 overflow-auto">
          {headers.map((h) => (
            <span
              key={h}
              draggable
              className="wo-badge cursor-grab"
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', h);
                set(h);
              }}
              onDragEnd={() => set('')}
            >
              {h}
            </span>
          ))}
        </div>
        <div className="wo-grid">
          {(['rows', 'columns', 'values'] as const).map((axis) => (
            <div
              key={axis}
              className="wo-kpi"
              style={{ outline: drag ? '1px dashed var(--wo-mark)' : '' }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                add(axis, e.dataTransfer.getData('text/plain'));
                set('');
              }}
            >
              <ColumnSelect
                label={
                  axis === 'rows'
                    ? '行维度 · 最多 4 个'
                    : axis === 'columns'
                      ? '列维度 · 最多 3 个'
                      : '增加指标 · 最多 6 个'
                }
                empty="拖到这里或选择…"
                columns={axis === 'values' ? headers : choices}
                value=""
                change={(h) => add(axis, h)}
              />
              <div className="wo-row mt-2">
                {axis !== 'values' ? (
                  o[axis].map((field) => (
                    <button
                      className="wo-btn"
                      key={field}
                      onClick={() =>
                        edit({ [axis]: o[axis].filter((h) => h !== field) })
                      }
                    >
                      {field} ×
                    </button>
                  ))
                ) : (
                  <span className="wo-sub">已选 {o.values.length} 个指标</span>
                )}
              </div>
            </div>
          ))}
        </div>
        {o.values.map((v, n) => (
          <MetricEditor
            headers={headers}
            key={n}
            v={v}
            change={(val) =>
              edit({ values: o.values.map((p, i) => (i === n ? val : p)) })
            }
            remove={
              o.values.length > 1
                ? () => edit({ values: o.values.filter((_, i) => i !== n) })
                : undefined
            }
          />
        ))}
        <div className="wo-filter">
          <ColumnSelect
            columns={headers}
            value={o.filter?.field ?? ''}
            label="筛选字段"
            empty="不筛选"
            change={(field) =>
              edit({
                filter: field ? { field, exact: false, value: '' } : undefined,
              })
            }
          />
          {o.filter && (
            <>
              <input
                className="wo-field"
                placeholder="筛选内容"
                maxLength={200}
                value={o.filter.value}
                onChange={(e) =>
                  edit({ filter: { ...o.filter!, value: e.target.value } })
                }
              />
              <label className="wo-btn">
                <input
                  type="checkbox"
                  checked={o.filter.exact}
                  onChange={(e) =>
                    edit({ filter: { ...o.filter!, exact: e.target.checked } })
                  }
                />
                精确匹配
              </label>
            </>
          )}
          <ColumnSelect
            columns={[...o.rows, ...o.columns]}
            value={o.date ?? ''}
            label="按日期分组"
            empty="原始值"
            change={(date) =>
              edit({ date: date || undefined, grain: o.grain ?? 'month' })
            }
          />
          {o.date && (
            <select
              className="wo-field"
              aria-label="日期粒度"
              value={o.grain}
              onChange={(e) =>
                edit({ grain: e.target.value as Pivot['grain'] })
              }
            >
              <option value="day">日</option>
              <option value="month">月</option>
              <option value="quarter">季</option>
              <option value="year">年</option>
            </select>
          )}
          <label className="wo-btn">
            <input
              type="checkbox"
              checked={o.showTotals}
              onChange={(e) => edit({ showTotals: e.target.checked })}
            />
            显示合计
          </label>
        </div>
      </div>
    </Card>
  );
}
