import { useState } from 'react';
import { fields, type Field } from './model';
import type { Center } from './useCenter';
import type { Sheet } from './useGrid';
import { box, applyGrid, matches, plainLayout } from './grid';

type Props = {
  c: Center;
  s: Sheet;
  show: (p: number) => void;
  move: (i: number, j: number) => void;
};
export default function GridToolbar({ c, s, show, move }: Props) {
  const { keys, entries, layout, boxes, panel, stats, filterKey } = s;
  const [word, find] = useState(''),
    [value, set] = useState(''),
    [scope, limit] = useState<Field | ''>(''),
    [partial, part] = useState(false);
  const [pos, position] = useState(0);
  const column = keys.includes(filterKey) ? filterKey : keys[0];
  const list =
    panel === 'search' && (!partial || boxes.length)
      ? matches(
          entries,
          keys,
          word,
          scope || undefined,
          partial ? boxes : undefined,
        )
      : [];
  const index = pos % list.length;
  const found = list[index];
  const jump = (p: number) => {
    const t = list[p];
    if (!t) return;
    position(p);
    move(t.i, t.j);
  };
  const change = (all: boolean) =>
    c.job.run('替换', async () => {
      if (!found) return;
      const targets = (all ? list : [found]).map((t) => box(t.i, t.j));
      const rows = applyGrid(
        c.d.rows,
        entries,
        keys,
        targets,
        'replace',
        word,
        value,
      );
      const changed = rows.filter((r, i) => r !== c.d.rows[i]).length;
      if (!changed) return;
      if (
        all &&
        !(await c.ask.confirm(
          '将修改 ' +
            changed +
            ' 行、' +
            targets.length +
            ' 个匹配单元格。更换供应商、单位或物料可能清除关联价格。',
          '确认全部替换？',
          '替换',
        ))
      )
        return;
      s.run(rows, '查找替换');
      position(0);
    });
  const filters = Object.keys(s.filters).filter((t) =>
    s.filters[t as Field]?.trim(),
  );
  return (
    <div className="oc-stack oc-grid-tools">
      <div className="wo-row spread">
        <div className="wo-row">
          {(
            [
              ['columns', '列布局'],
              ['filter', '分列筛选'],
              ['search', '查找替换'],
            ] as const
          ).map(([key, label]) => (
            <button
              className="wo-btn sm"
              key={key}
              aria-pressed={panel === key}
              onClick={() => s.view(panel === key ? '' : key)}
            >
              {label}
            </button>
          ))}
          <button
            className="wo-btn sm"
            disabled={!boxes.some((b) => b.bottom > b.top)}
            onClick={() => s.command('down')}
          >
            向下填充
          </button>
          <label>
            <input
              type="checkbox"
              checked={s.same}
              onChange={(e) => s.highlight(e.target.checked)}
            />{' '}
            同物料高亮
          </label>
          {!!(filters.length || s.sort.length) && (
            <button className="wo-btn sm" onClick={() => s.clear()}>
              重置 {filters.length} 项列筛选和 {s.sort.length} 项排序
            </button>
          )}
        </div>
        <span className="wo-sub" role="status">
          {stats.cells ? (
            <>
              选中 {boxes.length} 区 · {stats.cells} 格{' '}
              {stats.count > 0 && (
                <>
                  {' '}
                  · 数值 {stats.count} · 合计 {stats.sum} · 平均 {stats.avg} ·
                  最小 {stats.min} · 最大 {stats.max}
                </>
              )}
            </>
          ) : (
            '拖选区域，按 Ctrl / ⌘ 加选，Shift 扩选。单击列头排序，Shift 叠加排序。'
          )}
        </span>
      </div>
      {panel === 'columns' && (
        <div className="oc-hint">
          <div className="wo-row">
            <label>
              冻结前{' '}
              <input
                className="wo-field"
                type="number"
                min={0}
                max={6}
                value={layout.freeze}
                onChange={(e) =>
                  s.change({
                    freeze: Math.max(
                      0,
                      Math.min(6, Math.floor(+e.target.value)),
                    ),
                  })
                }
              />{' '}
              列
            </label>
            <button
              className="wo-btn sm"
              onClick={() => s.change(plainLayout())}
            >
              恢复默认布局
            </button>
            <button className="wo-btn primary sm" onClick={s.save}>
              保存本场景布局
            </button>
            <span className="wo-sub">
              拖动表头换序，拖动右缘调宽。隐藏列仍参与预检。
            </span>
          </div>
          <div className="oc-grid-cols">
            {s.ordered.map((k, j) => (
              <div key={k} className="wo-row">
                <label>
                  <input
                    type="checkbox"
                    checked={!layout.hidden.includes(k)}
                    disabled={
                      keys.length === 1 &&
                      keys[0] === k &&
                      !layout.hidden.includes(k)
                    }
                    onChange={(e) =>
                      s.change({
                        hidden: e.target.checked
                          ? layout.hidden.filter((f) => f !== k)
                          : [...layout.hidden, k],
                      })
                    }
                  />{' '}
                  {fields[k]}
                </label>
                <button
                  className="wo-btn sm"
                  aria-label={fields[k] + '前移'}
                  disabled={!j}
                  onClick={() => s.exchange(k, s.ordered[j - 1])}
                >
                  ←
                </button>
                <button
                  className="wo-btn sm"
                  aria-label={fields[k] + '后移'}
                  disabled={j === s.ordered.length - 1}
                  onClick={() => s.exchange(k, s.ordered[j + 1])}
                >
                  →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {panel === 'filter' && (
        <div className="wo-row">
          <select
            aria-label="筛选字段"
            className="wo-field"
            value={column}
            onChange={(e) => s.target(e.target.value as Field)}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {fields[k]}
              </option>
            ))}
          </select>
          <input
            className="wo-field"
            aria-label="列筛选值"
            value={s.filters[column] ?? ''}
            onChange={(e) => {
              s.filter({ ...s.filters, [column]: e.target.value });
              show(0);
            }}
            placeholder="包含关键词、=精确值或空白"
          />
          {filters.map((f) => (
            <button
              className="wo-btn sm"
              key={f}
              onClick={() => s.filter({ ...s.filters, [f]: '' })}
            >
              {fields[f as Field]} · {s.filters[f as Field]} ×
            </button>
          ))}
        </div>
      )}
      {panel === 'search' && (
        <div className="oc-hint">
          <div className="wo-row">
            <select
              aria-label="查找列"
              className="wo-field"
              value={scope}
              onChange={(e) => {
                limit(e.target.value as Field | '');
                position(0);
              }}
            >
              <option value="">显示列</option>
              {keys.map((k) => (
                <option key={k} value={k}>
                  {fields[k]}
                </option>
              ))}
            </select>
            <input
              autoFocus
              aria-label="查找内容"
              className="wo-field"
              value={word}
              onChange={(e) => {
                find(e.target.value);
                position(0);
              }}
              placeholder="区分大小写，按原文匹配"
              maxLength={256}
            />
            <input
              aria-label="替换为"
              className="wo-field"
              value={value}
              onChange={(e) => set(e.target.value)}
              placeholder="替换为"
              maxLength={256}
            />
            <label>
              <input
                type="checkbox"
                checked={partial}
                onChange={(e) => part(e.target.checked)}
              />{' '}
              仅选区
            </label>
            <button
              className="wo-btn sm"
              disabled={!found}
              onClick={() => jump((index + list.length - 1) % list.length)}
            >
              上一处
            </button>
            <button
              className="wo-btn sm"
              disabled={!found}
              onClick={() => jump((index + 1) % list.length)}
            >
              下一处
            </button>
            <button
              className="wo-btn sm"
              disabled={!found}
              onClick={() => change(false)}
            >
              替换这一处
            </button>
            <button
              className="wo-btn sm"
              disabled={!found}
              onClick={() => change(true)}
            >
              全部替换 ({list.length})
            </button>
          </div>
          {found && (
            <button className="wo-sub" onClick={() => jump(index)}>
              定位第 {entries[found.i].i + 1} 行 · {fields[keys[found.j]]} ·{' '}
              {found.old} → {found.old.split(word).join(value).slice(0, 256)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
