import { useState } from 'react';
import {
  fmt,
  group,
  itemLabel,
  materialKey,
  supplierKey,
  vendorLabel,
} from './lines';
import type { Point, Plot } from './stats';
export function PlotView({
  plot,
  selected,
  pick,
  limit = 12,
}: {
  plot: Plot;
  selected?: Point;
  pick: (p: Point) => void;
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  const { type, unit, points } = plot;
  if (!points.length)
    return <div className="wo-empty">该范围内没有符合条件的分组</div>;
  const show =
    type === 'days' || type === 'line'
      ? points.slice(0, all ? 500 : 62)
      : all
        ? points.slice(0, 500)
        : points.slice(0, limit);
  let min = 0,
    max = 0;
  for (const p of show) {
    if (p.value != null) {
      min = Math.min(p.value, min);
      max = Math.max(p.value, max);
    }
  }
  const factor = 100 / (max - min || 1),
    zero = -min * factor;
  const title = (p: Point) =>
    p.label +
    ' · ' +
    fmt(p.value) +
    ' ' +
    unit +
    (p.detail ? ' · ' + p.detail : '');
  const choose = (p: Point) => ({
    title: title(p),
    'aria-pressed': p === selected,
    disabled: !p.rows.length,
    onClick: () => pick(p),
  });
  const axis = (p: Point) => 100 - ((p.value ?? 0) - min) * factor;
  return (
    <>
      {type === 'grid' ? (
        <Heat points={points} selected={selected} pick={pick} />
      ) : type === 'days' ? (
        <div className="wo-days">
          {show.map((p) => (
            <button
              {...choose(p)}
              key={p.label}
              className={'wo-day ' + (p.warning ? 'wo-warn' : '')}
            >
              <span>{fmt(p.value, 2)}</span>
              <i
                style={{
                  height: Math.max(2, ((p.value ?? 0) / Math.max(1, max)) * 95),
                  background: p.warning ? 'var(--wo-danger)' : undefined,
                }}
              />
              <span>{p.label.slice(5)}</span>
              {p.detail && <small className="wo-sub">{p.detail}</small>}
            </button>
          ))}
        </div>
      ) : type === 'line' ? (
        <div className="overflow-auto">
          <div style={{ minWidth: Math.max(260, show.length * 74) }}>
            <svg
              role="img"
              aria-label={plot.name}
              width="100%"
              height="98"
              viewBox={'0 -8 ' + show.length * 80 + ' 116'}
              preserveAspectRatio="none"
            >
              {[0, 25, 50, 75, 100].map((y) => (
                <line
                  key={y}
                  x1="0"
                  x2="100%"
                  y1={y}
                  y2={y}
                  stroke="var(--wo-line)"
                  strokeDasharray="3 4"
                />
              ))}
              {show.map((p, i) =>
                p.value == null ? null : (
                  <g key={p.label}>
                    {i > 0 && show[i - 1].value != null && (
                      <line
                        x1={i * 80 - 40}
                        y1={axis(show[i - 1])}
                        x2={i * 80 + 40}
                        y2={axis(p)}
                        stroke="var(--wo-mark)"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={i * 80 + 40}
                      cy={axis(p)}
                      r={p === selected ? 7 : 4}
                      fill="var(--wo-mark)"
                      style={{ cursor: 'pointer' }}
                      onClick={() => pick(p)}
                    >
                      <title>{title(p)}</title>
                    </circle>
                  </g>
                ),
              )}
            </svg>
            <div className="flex">
              {show.map((p) => (
                <button
                  {...choose(p)}
                  key={p.label}
                  className="wo-btn sm flex-1 flex-col !gap-0 !border-none !bg-transparent"
                >
                  <span>{fmt(p.value, 2)}</span>
                  <span className="wo-sub">{p.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="wo-plot">
          {show.map((p, i) => (
            <button {...choose(p)} key={i} className="wo-rank">
              <span>{p.label}</span>
              <span className="rail">
                <i
                  style={{
                    width: Math.abs(p.value ?? 0) * factor + '%',
                    left: zero + Math.min(0, p.value ?? 0) * factor + '%',
                    background: p.warning
                      ? 'var(--wo-danger)'
                      : (p.value ?? 0) < 0
                        ? 'var(--buzz-cyan)'
                        : undefined,
                  }}
                />
              </span>
              <strong className={p.warning ? 'wo-warn' : ''}>
                {fmt(p.value, 2)}
                {unit === '%' ? '%' : ''}
              </strong>
            </button>
          ))}
        </div>
      )}
      {type !== 'grid' &&
        points.length > (type === 'days' || type === 'line' ? 62 : limit) && (
          <button className="wo-btn link sm mt-2" onClick={() => setAll(!all)}>
            {all ? '收起' : '展开排行'} · 共 {points.length} 组
            {points.length > 500 ? '，显示前 500 组，完整结果可导出' : ''}
          </button>
        )}
    </>
  );
}
function Heat({
  points,
  pick,
  selected,
}: {
  points: Point[];
  selected?: Point;
  pick: (p: Point) => void;
}) {
  const groups = [...group(points, (p) => supplierKey(p.rows[0])).values()];
  const materials = [
    ...group(points, (p) => materialKey(p.rows[0])).values(),
  ].map((p) => p[0].rows[0]);
  const [page, setPage] = useState(0);
  const n = Math.min(page, Math.ceil(materials.length / 15) - 1),
    cols = materials.slice(n * 15, (n + 1) * 15);
  const [filter, change] = useState('');
  const filtered = groups.filter((g) =>
    vendorLabel(g[0].rows[0]).includes(filter),
  );
  return (
    <>
      <div className="wo-row mb-2">
        <input
          className="wo-field"
          value={filter}
          placeholder="筛选供应商"
          onChange={(e) => change(e.target.value)}
        />
        {materials.length > 15 && (
          <>
            <button
              className="wo-btn sm"
              disabled={!n}
              onClick={() => setPage(n - 1)}
            >
              上一组
            </button>
            <button
              className="wo-btn sm"
              disabled={(n + 1) * 15 >= materials.length}
              onClick={() => setPage(n + 1)}
            >
              下一组
            </button>
          </>
        )}
      </div>
      <div className="wo-table">
        <table>
          <thead>
            <tr>
              <th>供应商 / 物料</th>
              {cols.map((r) => (
                <th key={materialKey(r)}>{itemLabel(r)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 150).map((g) => {
              const r = g[0].rows[0],
                cells = new Map(g.map((p) => [materialKey(p.rows[0]), p]));
              return (
                <tr key={supplierKey(r)}>
                  <td>{vendorLabel(r)}</td>
                  {cols.map((m) => {
                    const p = cells.get(materialKey(m));
                    return (
                      <td key={materialKey(m)}>
                        {p ? (
                          <button
                            title={p.label}
                            className={
                              'wo-btn sm w-full ' + (p.warning ? 'danger' : '')
                            }
                            aria-pressed={p === selected}
                            style={{
                              background: p.warning
                                ? 'rgba(215,106,71,' +
                                  Math.min(0.45, 0.08 * (p.value ?? 1)) +
                                  ')'
                                : undefined,
                            }}
                            onClick={() => pick(p)}
                          >
                            {p.value} 张
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="wo-sub">
        {materials.length} 项物料 · {filtered.length} 家供应商
        {filtered.length > 150 ? '，显示前 150 家，可按供应商筛选' : ''}
      </p>
    </>
  );
}
