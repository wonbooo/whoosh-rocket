import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Card, Notice, SearchBox, Table } from '../office/Common';
import { saveSheets } from '../office/files';
import { useAction } from '../office/useAction';
import { fmt, itemLabel, type DataSet, type Line } from './lines';
import {
  stockCells,
  stockColumns,
  stockEvidence,
  stockNote,
  stockSheet,
} from './inventory';

export function StockEvidence({
  groups,
  sources,
  demo,
  back,
}: {
  groups: Line[];
  sources: NonNullable<DataSet['stockSources']>;
  demo?: boolean;
  back: () => void;
}) {
  const [state, setState] = useState(''),
    [only, setOnly] = useState(false),
    [query, search] = useState('');
  const action = useAction();
  const anchor = useRef<HTMLElement>(null);
  useEffect(() => {
    anchor.current?.focus({ preventScroll: true });
    anchor.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const evidence = useMemo(
    () => stockEvidence(groups, sources),
    [groups, sources],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (
      evidence?.lines.filter(
        (r) =>
          (!state || state === r.state) &&
          (!only || r.issue) &&
          (!q ||
            [
              r.source.fid,
              r.source.item,
              r.source.itemName,
              r.source.warehouse,
              r.source.owner,
            ].some((s) => s?.toLowerCase().includes(q))),
      ) ?? []
    );
  }, [evidence, state, only, query]);
  return (
    <Card
      anchor={anchor}
      title="库存来源逐行核对"
      sub={
        groups.length === 1
          ? [itemLabel(groups[0]), groups[0].warehouse, groups[0].owner]
              .filter(Boolean)
              .join(' · ')
          : '当前筛选的 ' + groups.length + ' 个库存分组'
      }
      action={
        <button className="wo-btn" onClick={back}>
          <ArrowLeft size={14} />
          返回库存分组
        </button>
      }
    >
      {!evidence || !groups.length ? (
        <Notice>未找到该组完整的库存来源，请返回刷新。</Notice>
      ) : (
        <div className="wo-stack">
          <div className="wo-row">
            <select
              className="wo-field"
              aria-label="筛选库存状态"
              value={state}
              onChange={(e) => setState(e.target.value)}
            >
              <option value="">全部状态 · {evidence.lines.length} 行</option>
              {evidence.states.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} · {s.total} 行 · {s.issues} 待核对
                </option>
              ))}
            </select>
            <button
              className="wo-btn"
              aria-pressed={only}
              onClick={() => setOnly(!only)}
            >
              只看待核对 ·{' '}
              {state
                ? evidence.states.find((s) => s.name === state)?.issues
                : evidence.issues}
            </button>
            <SearchBox
              value={query}
              onChange={search}
              placeholder="查库存标识、物料、仓库或货主"
            />
            {(state || query || only) && (
              <button
                className="wo-btn sm"
                onClick={() => {
                  setState('');
                  setOnly(false);
                  search('');
                }}
              >
                清除筛选
              </button>
            )}
          </div>
          <p className="wo-sub">
            {stockNote} 绝对差额不超过 0.0000001 视为一致。
          </p>
          <div className="wo-row spread">
            <strong>
              当前 {filtered.length} 行 · 待核对{' '}
              {filtered.filter((r) => r.issue).length} 行
            </strong>
            {!demo && (
              <button
                className="wo-btn sm"
                disabled={!!action.busy || !filtered.length}
                onClick={() =>
                  action.run('导出', () =>
                    saveSheets('库存来源核对', [stockSheet(filtered)]),
                  )
                }
              >
                导出当前来源 Excel
              </button>
            )}
          </div>
          <Notice>{action.error}</Notice>
          <Table
            key={JSON.stringify([state, only, query])}
            items={filtered}
            columns={stockColumns}
            render={(r) =>
              stockCells(r).map((value, i) => {
                if (i === 0 && r.issue)
                  return (
                    <strong title={r.issue}>
                      {r.delta == null ? '字段不全' : '可用量有差异'}
                    </strong>
                  );
                if (typeof value !== 'number') return value;
                const text = fmt(value, 8);
                return i === 6 && r.issue ? (
                  <strong>
                    {value > 0 ? '+' : ''}
                    {text}
                  </strong>
                ) : (
                  text
                );
              })
            }
          />
        </div>
      )}
    </Card>
  );
}
