import { useState, useEffect, useMemo, useRef } from 'react';
import {
  FilePlus2,
  Undo2,
  Redo2,
  Plus,
  Trash2,
  Copy,
  Split,
  Search,
  PackagePlus,
  ClipboardList,
  X,
} from 'lucide-react';
import { RangePager } from '@/components/shared/RangePager';
import { Card } from '../office/Common';
import { mandatory } from './export';
import { fieldGuide } from './fieldGuide';
import { Inputs } from './Prepare';
import { bulkEdit, editRow, periodic, poolRows, splitRow } from './drafts';
import {
  fields,
  fieldKeys,
  formatOrigin,
  key,
  options,
  row,
  visibleFields,
  type Field,
  type Row,
} from './model';
import { dateFields } from './text';
import GridToolbar from './GridToolbar';
import { Scanner } from './Scanner';
import { useGrid } from './useGrid';
import { contains, box } from './grid';
import type { Center } from './useCenter';
import { mutate } from './workspace';
import Match from './Match';
import Assist from './Assist';
const groups = {
  常用: [
    'material',
    'name',
    'qty',
    'unit',
    'due',
    'supplier',
    'warehouse',
    'destination',
    'buyer',
    'owner',
    'keeper',
    'price',
    'tax',
    'currency',
    'reason',
    'ref',
    'entry',
    'available',
  ],
  价格: [
    'material',
    'supplier',
    'qty',
    'unit',
    'price',
    'basis',
    'tax',
    'currency',
    'freight',
    'priceSource',
    'priceRef',
    'from',
    'until',
    'priceNote',
    'spec',
  ],
  组织与资料: [
    'material',
    'name',
    'spec',
    'group',
    'supplierItem',
    'org',
    'buyer',
    'department',
    'supplier',
    'warehouse',
    'destination',
    'owner',
    'ownerType',
    'keeper',
    'keeperType',
  ],
  需求与来源: [
    'material',
    'qty',
    'unit',
    'due',
    'priority',
    'assignee',
    'reason',
    'ref',
    'entry',
    'deadline',
    'available',
    'usage',
    'safety',
    'lead',
    'minimum',
    'pack',
    'originalQty',
    'originalPrice',
    'originalDate',
    'remark',
  ],
  完整明细: fieldKeys,
} as const;
const size = 20;
function SplitPanel({ c, r, done }: { c: Center; r: Row; done: () => void }) {
  const [parts, set] = useState([
    { qty: r.qty, due: r.due, supplier: r.supplier },
    { qty: '', due: r.due, supplier: r.supplier },
  ]);
  return (
    <Card
      title={'分配 ' + r.material + ' · 原数量 ' + r.qty + ' ' + r.unit}
      sub="可拆给多家供应商或按交期分批。更换供应商会清空该批价格和运费，分配总量必须与原数量相等。"
      action={
        <button className="wo-btn" onClick={done}>
          取消
        </button>
      }
    >
      <div className="oc-stack">
        {parts.map((p, i) => (
          <div className="wo-filter" key={i}>
            {(['supplier', 'due', 'qty'] as const).map((k) => (
              <label className="wo-label" key={k}>
                {fields[k]} · 第 {i + 1} 批
                <input
                  maxLength={128}
                  className="wo-field"
                  type={k === 'due' ? 'date' : 'text'}
                  value={p[k]}
                  onChange={(e) =>
                    set(
                      parts.map((t, j) =>
                        j === i ? { ...t, [k]: e.target.value } : t,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <button
              disabled={parts.length < 3}
              className="wo-btn"
              onClick={() => set(parts.filter((v) => v !== p))}
            >
              移除
            </button>
          </div>
        ))}
        <div className="wo-row">
          <button
            className="wo-btn"
            disabled={parts.length >= 100}
            onClick={() =>
              set([...parts, { qty: '', supplier: r.supplier, due: r.due }])
            }
          >
            增加一批
          </button>
          合计 {parts.reduce((n, v) => n + (Number(v.qty) || 0), 0)} {r.unit}
          <button
            className="wo-btn primary"
            onClick={() =>
              c.job.run('分配', () => {
                const values = splitRow(r, parts);
                c.edit(
                  {
                    rows: c.d.rows.flatMap((v) =>
                      v.id === r.id ? values : [v],
                    ),
                  },
                  '拆分数量与交期',
                );
                done();
              })
            }
          >
            确认拆分
          </button>
        </div>
      </div>
    </Card>
  );
}
export default function Editor({ c }: { c: Center }) {
  const { d, selected, select, job, check, edit } = c;
  const cols = useMemo(() => visibleFields(d.scenario), [d.scenario]);
  const required = [
    ...mandatory(d.scenario),
    ...(c.w.settings.entryRules?.[d.scenario]?.required ?? []),
  ];
  const [group, view] = useState<keyof typeof groups>('常用');
  const columns =
    group === '完整明细'
      ? cols
      : (groups[group] as readonly Field[]).filter((v) => cols.includes(v));
  const [filter, query] = useState(''),
    [bad, only] = useState(false),
    [page, show] = useState(0);
  const [tool, open] = useState<
    'match' | 'assist' | 'add' | 'split' | 'fill' | 'period' | 'scan' | ''
  >('');
  const [fill, setField] = useState<Field>('due'),
    [value, set] = useState(''),
    [blank, empty] = useState(false);
  const [focus, cell] = useState<{ id: string; field: Field }>({
    id: d.rows[0]?.id ?? '',
    field: 'material',
  });
  const [editing, begin] = useState<{
    id: string;
    field: Field;
    value: string;
  }>();
  const grid = useRef<HTMLDivElement>(null);
  const active = d.rows.find((r) => r.id === focus.id) ?? d.rows[0];
  const problemMap = bad ? check.byRow : undefined;
  const list = useMemo(
    () =>
      d.rows
        .map((r, i) => ({ r, i }))
        .filter(
          ({ r }) =>
            (!problemMap || problemMap.has(r.id)) &&
            (!filter ||
              [
                r.material,
                r.name,
                r.supplier,
                r.warehouse,
                r.spec,
                r.buyer,
                r.ref,
              ]
                .join(' ')
                .toLowerCase()
                .includes(filter.toLowerCase())),
        ),
    [d.rows, problemMap, filter],
  );
  const s = useGrid(c, columns, list, show);
  const { keys, entries } = s;
  const guideField = keys.includes(focus.field) ? focus.field : keys[0];
  const clearView = useRef(s.clear);
  useEffect(() => {
    clearView.current = s.clear;
  });
  const dragging = useRef<Field | undefined>(undefined);
  const chosen = d.rows.filter((r) => selected.has(r.id));
  const visible = Math.max(
    0,
    Math.min(page, Math.ceil(entries.length / size) - 1),
  );
  const pageRows = entries.slice(visible * size, visible * size + size);
  const jump = c.jump;
  const handled = useRef<Center['jump']>(undefined);
  useEffect(() => {
    if (!jump || jump === handled.current) return;
    handled.current = jump;
    const i = d.rows.findIndex((r) => r.id === jump.id);
    if (i < 0) return;
    const field = jump.field || 'material';
    clearView.current(field);
    if (!(groups['常用'] as readonly Field[]).includes(field)) view('完整明细');
    else view('常用');
    only(false);
    query('');
    show(Math.floor(i / size));
    cell({ id: jump.id, field });
  }, [jump, d.rows]);
  useEffect(() => {
    const el = grid.current?.querySelector<HTMLElement>('[data-current=true]');
    if (el && focus.id)
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [focus, visible, group]);
  const update = (values: Row[], label: string) =>
    edit({ rows: values }, label);
  const start = (r: Row, f: Field) => {
    begin({ id: r.id, field: f, value: r[f] });
    cell({ id: r.id, field: f });
  };
  const finish = (r: Row, f: Field, v: string) => {
    begin(undefined);
    if (v.trim() === r[f] && !r.issues[f]) return;
    update(
      d.rows.map((t) => (t.id === r.id ? editRow(t, { [f]: v.trim() }) : t)),
      '编辑' + fields[f],
    );
  };
  function move(i: number, j: number, choose = false) {
    const t = entries[i];
    if (!t || !keys[j]) return;
    if (choose) s.mark([box(i, j)]);
    show(Math.floor(i / size));
    cell({ id: t.r.id, field: keys[j] });
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLElement>('[data-current=true]')?.focus(),
    );
  }
  function toggle(r: Row, selectRow: boolean) {
    const items = new Set(selected);
    if (selectRow) items.add(r.id);
    else items.delete(r.id);
    select(items);
  }
  const trigger = (v: typeof tool) => open(v === tool ? '' : v);
  const selectAll =
    entries.length > 0 && entries.every((t) => selected.has(t.r.id));
  const rowAction = (f: Field) => {
    setField(f);
    set('');
    open('fill');
  };
  const add = () =>
    c.append(
      [
        row(
          { org: c.org, priority: d.scenario === 'urgent' ? '紧急' : '普通' },
          '手工',
          d.rows.length + 1,
        ),
      ],
      '新增明细',
    );
  return (
    <div className="oc-stack">
      <Card
        title="编辑明细"
        sub="双击或按 Enter 编辑，方向键移动。粘贴区域从当前单元格展开。复选框只影响批量操作，预检包括草稿中的所有行。"
        action={
          <div className="wo-row">
            <button
              className="wo-btn sm"
              onClick={c.undo}
              disabled={!c.canUndo}
            >
              <Undo2 size={14} />
              撤销
            </button>
            <button
              className="wo-btn sm"
              onClick={c.redo}
              disabled={!c.canRedo}
            >
              <Redo2 size={14} />
              重做
            </button>
            <button className="wo-btn sm" onClick={add}>
              <Plus size={14} />
              加一行
            </button>
            <button
              className="wo-btn sm"
              aria-pressed={tool === 'add'}
              onClick={() => trigger('add')}
            >
              <FilePlus2 size={14} />
              追加导入
            </button>
            <button
              className="wo-btn sm"
              aria-pressed={tool === 'scan'}
              onClick={() => trigger('scan')}
            >
              扫码录入
            </button>
          </div>
        }
      >
        <div className="oc-stack">
          {tool === 'scan' && <Scanner c={c} />}
          {tool === 'add' && <Inputs c={c} compact />}
          {check.splits.size > 0 && (
            <details open={check.splits.size <= 4}>
              <summary>拆分进度 · {check.splits.size} 项原始需求</summary>
              {[...check.splits.values()].map((v) => (
                <div className="wo-row" key={v.id}>
                  <b>
                    {v.material} · 原需求 {v.original} {v.unit}
                  </b>
                  <span>
                    本次 {v.current} · 其他草稿 {v.reserved} · 已登记{' '}
                    {v.committed} · 待核 {v.pending}
                  </span>
                  <strong>
                    {v.remaining < 0
                      ? '超量 ' + -v.remaining
                      : '剩余 ' + v.remaining}
                  </strong>
                </div>
              ))}
            </details>
          )}
          <div className="wo-row spread">
            <div className="wo-row">
              <select
                className="wo-field"
                aria-label="显示列"
                value={group}
                onChange={(e) => view(e.target.value as keyof typeof groups)}
              >
                {Object.keys(groups).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <input
                className="wo-field"
                type="search"
                placeholder="搜索编码、供应商、仓库…"
                aria-label="筛选明细"
                value={filter}
                onChange={(e) => {
                  query(e.target.value);
                  show(0);
                }}
              />
              <label data-guide="only-errors">
                <input
                  type="checkbox"
                  checked={bad}
                  onChange={(e) => {
                    only(e.target.checked);
                    show(0);
                  }}
                />{' '}
                仅看问题
              </label>
            </div>
            <span className="wo-row wo-sub oc-legend">
              <i className="bad" />
              阻止
              <i className="warn" />
              确认
              <i className="edited" />
              已修改
              <i className="ok" />
              已核验
            </span>
          </div>
          <div className="wo-row oc-tools">
            <span>已选 {chosen.length} 行</span>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              onClick={() => rowAction(focus.field)}
            >
              批量填写
            </button>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              aria-pressed={tool === 'assist'}
              onClick={() => trigger('assist')}
            >
              批量匹配
            </button>
            <button
              className="wo-btn sm"
              disabled={!active}
              aria-pressed={tool === 'match'}
              onClick={() => trigger('match')}
            >
              <Search size={14} />
              匹配资料与价格
            </button>
            <button
              className="wo-btn sm"
              disabled={!active}
              onClick={() => trigger('split')}
            >
              <Split size={14} />
              拆分当前行
            </button>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              onClick={() => trigger('period')}
            >
              按周期展开
            </button>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              onClick={() =>
                job.run('复制', () =>
                  c.append(
                    chosen.map((r) => ({ ...r, id: key() })),
                    '复制明细',
                  ),
                )
              }
            >
              <Copy size={14} />
              复制
            </button>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              onClick={() =>
                job.run(
                  '加入需求池',
                  async () => {
                    await mutate(
                      (w) => {
                        w.demand.push(
                          ...poolRows(chosen, d.scenario, w.demand),
                        );
                      },
                      '加入需求池 ' + chosen.length + ' 行',
                    );
                    select(new Set());
                    c.show('demand');
                  },
                  '已加入需求池',
                )
              }
            >
              <PackagePlus size={14} />
              加入需求池
            </button>
            <button
              className="wo-btn sm"
              disabled={!chosen.length}
              onClick={() =>
                job.run(
                  '存为常用',
                  async () => {
                    const title = await c.ask.prompt(
                      '保存选中明细、单价和参考来源，复用时会重新核验。',
                      '清单名称',
                      d.title,
                    );
                    if (!title) return false;
                    await mutate((w) => {
                      w.lists.unshift({
                        ...d,
                        id: key(),
                        title,
                        rows: chosen,
                        edits: [],
                      });
                    }, '保存常用清单 ' + title);
                  },
                  '已保存为常用清单',
                )
              }
            >
              <ClipboardList size={14} />
              存为常用
            </button>
            <button
              className="wo-btn sm danger"
              disabled={!chosen.length}
              onClick={async () => {
                if (
                  await c.ask.confirm(
                    '将从当前草稿删除勾选的 ' +
                      chosen.length +
                      ' 行，已登记批次不受影响。',
                    '删除选中明细？',
                    '删除',
                  )
                ) {
                  update(
                    d.rows.filter((v) => !selected.has(v.id)),
                    '删除明细',
                  );
                  select(new Set());
                }
              }}
            >
              <Trash2 size={14} />
              删除
            </button>
          </div>
          {tool === 'fill' && (
            <div className="wo-filter oc-hint">
              <label className="wo-label">
                填写列
                <select
                  className="wo-field"
                  value={fill}
                  onChange={(e) => rowAction(e.target.value as Field)}
                >
                  {cols.map((k) => (
                    <option value={k} key={k}>
                      {fields[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wo-label">
                统一填写
                {options[fill] ? (
                  <select
                    className="wo-field"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                  >
                    {['', ...options[fill]!].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="wo-field"
                    value={value}
                    maxLength={256}
                    type={dateFields.includes(fill) ? 'date' : 'text'}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={blank}
                  onChange={() => empty(!blank)}
                />{' '}
                只填空白
              </label>
              <button
                className="wo-btn primary"
                disabled={!chosen.length}
                onClick={() =>
                  job.run('填写', async () => {
                    if (
                      !value &&
                      !(await c.ask.confirm(
                        '将清空已选明细的' + fields[fill] + '。',
                      ))
                    )
                      return;
                    update(
                      bulkEdit(
                        d.rows,
                        selected,
                        { [fill]: value.trim() },
                        blank,
                      ),
                      '批量填写' + fields[fill],
                    );
                    open('');
                  })
                }
              >
                应用到 {chosen.length} 行
              </button>
              <button className="wo-btn" onClick={() => open('')}>
                取消
              </button>
            </div>
          )}
          {tool === 'period' && (
            <div className="wo-filter oc-hint">
              {(['period', 'count'] as const).map((k) => (
                <label key={k} className="wo-label">
                  {k === 'period' ? '每隔天数' : '期数（含首期）'}
                  <input
                    className="wo-field"
                    type="number"
                    min={1}
                    max={k === 'period' ? 365 : 52}
                    value={d[k]}
                    onChange={(e) =>
                      edit(
                        {
                          [k]: Math.max(
                            1,
                            Math.min(
                              k === 'period' ? 365 : 52,
                              Math.floor(Number(e.target.value)),
                            ),
                          ),
                        },
                        '调整采购周期',
                      )
                    }
                  />
                </label>
              ))}
              <button
                className="wo-btn"
                onClick={() =>
                  job.run('按周期展开', () => {
                    const generated = periodic(chosen, d.count, d.period);
                    update(
                      [
                        ...d.rows.filter((v) => !selected.has(v.id)),
                        ...generated,
                      ],
                      '按周期展开',
                    );
                    open('');
                  })
                }
              >
                生成 {chosen.length * d.count} 行
              </button>
            </div>
          )}
          {tool === 'assist' && (
            <Assist
              key={d.rev + '-' + chosen.map((v) => v.id).join('/')}
              c={c}
              chosen={chosen}
              done={() => open('')}
            />
          )}
          {active && tool === 'match' && (
            <Match key={active.id} r={active} c={c} done={() => open('')} />
          )}
          {active && tool === 'split' && (
            <SplitPanel
              key={active.id}
              r={active}
              c={c}
              done={() => open('')}
            />
          )}
          <GridToolbar c={c} s={s} show={show} move={move} />
          {active && guideField && (
            <details open className="oc-cell-help">
              <summary>
                {fields[guideField]}怎么填
                {required.includes(guideField) ? ' · 必填' : ''}
              </summary>
              <span id="oc-cell-tip">{fieldGuide[guideField]}</span>
            </details>
          )}
          <div className="oc-scroll" ref={grid} data-guide="grid">
            <table className="oc-grid" aria-label="下单明细">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="选择全部筛选明细"
                      checked={selectAll}
                      onChange={(e) => {
                        const items = new Set(selected);
                        for (const { r } of entries) {
                          if (e.target.checked) items.add(r.id);
                          else items.delete(r.id);
                        }
                        select(items);
                      }}
                    />
                  </th>
                  <th>行</th>
                  {keys.map((k, j) => {
                    const priority = s.sort.findIndex((t) => t.key === k);
                    return (
                      <th
                        key={k}
                        style={s.styles[j]}
                        data-frozen={j < s.layout.freeze}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragging.current) s.exchange(dragging.current, k);
                          dragging.current = undefined;
                        }}
                      >
                        <button
                          className="oc-sort"
                          draggable
                          onDragStart={(e) => {
                            dragging.current = k;
                            e.dataTransfer.setData('text/plain', fields[k]);
                          }}
                          onDragEnd={() => {
                            dragging.current = undefined;
                          }}
                          onClick={(e) => s.head(k, e.shiftKey)}
                          title={
                            fields[k] +
                            ' · ' +
                            fieldGuide[k] +
                            '\n' +
                            '单击切换排序，按 Shift 叠加，拖动换序'
                          }
                        >
                          {required.includes(k) && <sup>*</sup>}
                          {fields[k]}
                          {priority >= 0 &&
                            (s.sort[priority].desc ? ' ↓' : ' ↑') +
                              (priority + 1)}
                          {s.filters[k]?.trim() ? ' •' : ''}
                        </button>
                        <span
                          className="oc-size"
                          title="拖动调宽，双击适应内容"
                          onMouseDown={(e) => s.startSize(e, k)}
                          onDoubleClick={() =>
                            s.change({
                              sizes: {
                                ...s.layout.sizes,
                                [k]: Math.min(
                                  460,
                                  Math.max(
                                    106,
                                    fields[k].length * 16 + 38,
                                    ...entries
                                      .slice(0, 200)
                                      .map((t) => t.r[k].length * 14 + 22),
                                  ),
                                ),
                              },
                            })
                          }
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pageRows.map(({ r, i }, index) => (
                  <tr
                    key={r.id}
                    data-focus={active === r}
                    data-same={
                      s.same &&
                      !!active?.material &&
                      active.material === r.material
                    }
                  >
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'选择第 ' + (i + 1) + ' 行'}
                        checked={selected.has(r.id)}
                        onChange={(e) => toggle(r, e.target.checked)}
                      />
                    </td>
                    <td>
                      <button
                        title={formatOrigin(r.origin)}
                        onClick={() => cell({ id: r.id, field: 'material' })}
                      >
                        {i + 1}
                      </button>
                    </td>
                    {keys.map((k, j) => {
                      const problems =
                        check.byRow.get(r.id)?.filter((v) => v.field === k) ??
                        [];
                      const state = problems.some((p) => p.level === '阻止')
                        ? 'bad'
                        : problems.some((p) => p.level === '确认')
                          ? 'warn'
                          : r.edited.includes(k)
                            ? 'edited'
                            : c.audit && r[k] && !problems.length
                              ? 'ok'
                              : '';
                      const y = visible * size + index;
                      const chosenCell = s.boxes.some((b) => contains(b, y, j));
                      const current = focus.id === r.id && focus.field === k;
                      const label = '第 ' + (i + 1) + ' 行' + fields[k];
                      const props = {
                        'aria-label': label,
                        'aria-describedby': current ? 'oc-cell-tip' : undefined,
                        value: editing?.value ?? '',
                        autoFocus: true,
                        onBlur: (
                          e: React.FocusEvent<
                            HTMLInputElement | HTMLSelectElement
                          >,
                        ) => finish(r, k, e.target.value),
                        onChange: (
                          e: React.ChangeEvent<
                            HTMLInputElement | HTMLSelectElement
                          >,
                        ) =>
                          begin({ id: r.id, field: k, value: e.target.value }),
                      };
                      return (
                        <td
                          key={k}
                          className={state}
                          style={s.styles[j]}
                          data-frozen={j < s.layout.freeze}
                          data-range={chosenCell}
                          data-sweep={!!s.sweep && contains(s.sweep, y, j)}
                          onMouseDown={(e) => {
                            if (!editing) s.down(e, y, j);
                          }}
                          onMouseEnter={() => s.enter(y, j)}
                          onCopy={(e) => {
                            if (!editing) s.copy(e, y, j);
                          }}
                          title={
                            problems.map((p) => p.message).join(' / ') || r[k]
                          }
                          onPaste={(e) => {
                            const text = e.clipboardData.getData('text/plain');
                            if (editing && !/[\t\n]/.test(text)) return;
                            e.preventDefault();
                            begin(undefined);
                            s.paste(text, y, j);
                          }}
                          onKeyDown={(e) => {
                            const next = visible * size + index;
                            if (!editing && s.shortcuts(e, y, j)) return;
                            if (e.key === 'Escape') {
                              begin(undefined);
                              return;
                            }
                            if (editing) {
                              if (e.key === 'Enter' || e.key === 'Tab') {
                                e.preventDefault();
                                finish(r, k, editing.value);
                                move(
                                  next + (e.key === 'Enter' ? 1 : 0),
                                  j +
                                    (e.key === 'Tab'
                                      ? e.shiftKey
                                        ? -1
                                        : 1
                                      : 0),
                                );
                              }
                              return;
                            }
                            if (e.key === 'Enter' || e.key === 'F2') {
                              e.preventDefault();
                              start(r, k);
                            }
                            if (e.key.startsWith('Arrow')) {
                              e.preventDefault();
                              move(
                                next +
                                  Number(e.key === 'ArrowDown') -
                                  Number(e.key === 'ArrowUp'),
                                j +
                                  Number(e.key === 'ArrowRight') -
                                  Number(e.key === 'ArrowLeft'),
                                true,
                              );
                            }
                          }}
                        >
                          {editing?.id === r.id && editing.field === k ? (
                            options[k] ? (
                              <select {...props}>
                                {['', ...options[k]!].map((v) => (
                                  <option key={v}>{v}</option>
                                ))}
                              </select>
                            ) : (
                              <input
                                {...props}
                                maxLength={256}
                                type={dateFields.includes(k) ? 'date' : 'text'}
                              />
                            )
                          ) : (
                            <button
                              data-current={current}
                              className="oc-cell"
                              aria-label={label}
                              aria-describedby={
                                current ? 'oc-cell-tip' : undefined
                              }
                              onFocus={() => cell({ id: r.id, field: k })}
                              onClick={() => cell({ id: r.id, field: k })}
                              onDoubleClick={() => start(r, k)}
                            >
                              {r[k] || ' '}
                            </button>
                          )}
                          {!editing && current && (
                            <span
                              className="oc-drag"
                              title="向下拖动填充，双击填充至末行"
                              onMouseDown={(e) => s.handle(e, y, j)}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                s.command('down', [
                                  box(y, j, entries.length - 1, j),
                                ]);
                              }}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!entries.length && (
              <p className="wo-sub p-4">暂无明细，请添加或调整筛选条件。</p>
            )}
          </div>
          <RangePager
            count={entries.length}
            page={visible}
            size={size}
            label="明细"
            onPage={show}
          />
          {active && (
            <div className="oc-hint">
              <div className="wo-row spread">
                <b>
                  {active.material || '当前行'} · {formatOrigin(active.origin)}
                </b>
                <div className="wo-row">
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      start(
                        active,
                        keys.includes(focus.field) ? focus.field : 'material',
                      )
                    }
                  >
                    编辑当前格
                  </button>
                  {tool && (
                    <button aria-label="收起工具" onClick={() => open('')}>
                      <X size={15} />
                    </button>
                  )}
                </div>
              </div>
              <div className="wo-row">
                {check.byRow.get(active.id)?.map((p, i) => (
                  <button
                    className={
                      p.level === '阻止'
                        ? 'oc-red'
                        : p.level === '确认'
                          ? 'oc-orange'
                          : 'wo-sub'
                    }
                    key={i}
                    onClick={() =>
                      p.field !== '单据' && c.locate(active.id, p.field)
                    }
                  >
                    {p.message}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="wo-row spread">
            <span className="wo-sub">
              输入后自动保存。
              {c.audit ? '已核对当前版本。' : '修改明细后需重新核验。'}
            </span>
            <div className="wo-row">
              <button className="wo-btn" onClick={() => c.jumpTo(2)}>
                查看离线预检
              </button>
              <button
                className="wo-btn primary"
                disabled={!d.rows.length || !c.online}
                onClick={c.verify}
              >
                核验金蝶资料与风险
              </button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
