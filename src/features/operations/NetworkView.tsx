import { useState, useMemo, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Card, SearchBox, Table } from '../office/Common';
import { match, fmt, vendorLabel } from '../insights/lines';
import { move } from '../insights/dates';
import { type Book, type Row } from './model';
import { Mark, Pick, Report, Stats, Dimension, TraceLink } from './Shared';
import {
  diagnose,
  tradeSettings,
  relationGraph,
  supplierId,
  totalsByCurrency,
  type Node,
  type TradeOptions,
} from './trade';
import { graphPages, layoutGraph } from './graph';
import { tableSheet } from './workbook';

const colors = { 供应商: '#34cfb6', 物料: '#a79afb', 订单: '#6fb5fb' };
type Selection = { name: string; ids: Set<string> };
const has = (sel: Selection | null, rows: Row[]) =>
  !sel || rows.some((r) => sel.ids.has(r.id));
function select(name: string, rows: Row[]): Selection {
  return { name, ids: new Set(rows.map((r) => r.id)) };
}
function activate(e: KeyboardEvent<SVGGElement>, fn: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
}
function short(s: string, limit: number) {
  let length = 0;
  for (const [i, c] of Array.from(s).entries()) {
    length += c.charCodeAt(0) > 255 ? 2 : 1;
    if (length > limit) return Array.from(s).slice(0, i).join('') + '…';
  }
  return s;
}
function SvgGraph({
  all,
  page,
  risks,
  focus,
  zoom,
}: {
  all: ReturnType<typeof relationGraph>;
  page: Row[];
  risks: Map<string, string[]>;
  focus: (s: Selection) => void;
  zoom: number;
}) {
  const { H, height, width, pos, paths, cols, xs } = useMemo(
    () => layoutGraph(page),
    [page],
  );
  const [hover, setHover] = useState<Selection | null>(null);
  const group = (node: Node) => all.nodes.get(node.id)!;
  const active = (node: Node) =>
    focus(select(node.kind + ' · ' + node.name, group(node).rows));
  return (
    <div className="op-graph">
      <svg
        viewBox={'0 0 920 ' + H}
        role="group"
        aria-label="供应商、物料与采购订单的分录关系"
        style={{ width: zoom + '%', minWidth: 7.7 * zoom + 'px' }}
      >
        {cols.map((column, i) => (
          <g key={i}>
            <rect
              x={xs[i] - 6}
              y={7}
              width={width + 12}
              height={H - 16}
              rx="13"
              fill="#95b7ec"
              fillOpacity=".035"
            />
            <text
              x={xs[i] + 9}
              y="32"
              fill="#b8cfeb"
              fontSize="13"
              fontWeight="500"
            >
              {['供应商', '物料', '采购订单'][i]} · {column.length}
            </text>
          </g>
        ))}
        {paths.map(({ edge, d }) => {
          const record = all.edges.get(edge.id)!;
          const a = all.nodes.get(edge.from)!,
            b = all.nodes.get(edge.to)!;
          const label =
            a.name + ' → ' + b.name + ' · ' + record.rows.length + ' 条分录';
          const hits = has(hover, edge.rows);
          const go = () => focus(select(label, record.rows));
          return (
            <g
              key={edge.id}
              role="button"
              tabIndex={0}
              aria-label={label}
              onClick={go}
              onKeyDown={(e) => activate(e, go)}
              onMouseEnter={() => setHover(select(label, edge.rows))}
              onMouseLeave={() => setHover(null)}
            >
              <title>{label}</title>
              <path
                d={d}
                fill="none"
                stroke={colors[a.kind]}
                strokeWidth={Math.min(
                  10,
                  1.4 + Math.log2(edge.rows.length + 1) * 1.55,
                )}
                strokeOpacity={hover ? (hits ? 0.95 : 0.07) : 0.49}
              />
              <path d={d} fill="none" stroke="transparent" strokeWidth="13" />
            </g>
          );
        })}
        {Array.from(pos.values()).map(({ x, y, node }) => {
          const full = group(node),
            c = colors[node.kind],
            r = node.rows[0],
            issues =
              node.kind === '供应商' ? risks.get(supplierId(r)) : undefined;
          const overview =
            node.kind === '供应商'
              ? r.vendorName || r.vendor
              : node.kind === '物料'
                ? r.itemName || r.item
                : r.bill;
          const subtitle =
            (node.kind === '供应商'
              ? r.vendor
              : node.kind === '物料'
                ? r.item + ' · ' + r.unit
                : r.date) +
            '  /  ' +
            fmt(full.rows.length) +
            ' 行';
          return (
            <g
              key={node.id}
              transform={'translate(' + x + ',' + y + ')'}
              role="button"
              tabIndex={0}
              aria-label={'聚焦' + node.kind + ' ' + node.name}
              onMouseEnter={() => setHover(select(node.name, node.rows))}
              onMouseLeave={() => setHover(null)}
              onKeyDown={(e) => activate(e, () => active(node))}
              onClick={() => active(node)}
              opacity={has(hover, node.rows) ? 1 : 0.3}
            >
              <title>
                {node.name +
                  ' · ' +
                  full.rows.length +
                  ' 条分录' +
                  (issues?.length ? ' · ' + issues.join('、') : '')}
              </title>
              <rect
                width={width}
                height={height}
                fill="#182e47"
                stroke={c}
                strokeOpacity={hover && has(hover, node.rows) ? 1 : 0.32}
                rx="9"
              />
              <rect
                x="9"
                y="10"
                width="3"
                height={height - 20}
                fill={c}
                rx="2"
              />
              <text x="21" y="19" fontSize="13" fontWeight="600" fill="#f1f7ff">
                {short(overview ?? node.name, 24)}
              </text>
              <text x="21" y="35" fontSize="11" fill="#b6cadf">
                {short(subtitle, 32)}
              </text>
              {issues?.length ? (
                <circle cx={width - 17} cy={height / 2} r="4" fill="#ffad72" />
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
export default function NetworkView({
  data,
  options: o,
}: {
  data: Book;
  options: TradeOptions;
}) {
  const [q, search] = useState(''),
    [risk, changeRisk] = useState(''),
    [focus, setFocus] = useState<Selection | null>(null),
    [page, turn] = useState(0),
    [zoom, size] = useState(100);
  const from = move(data.day, 1 - o.period);
  const vendors = useMemo(() => diagnose(data, o), [data, o]);
  const risks = useMemo(
    () => new Map<string, string[]>(vendors.map((s) => [s.id, s.types])),
    [vendors],
  );
  const source = useMemo(
    () =>
      (data.tables.orders ?? [])
        .filter((r) => r.date >= from && r.date <= data.day)
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            a.vendor!.localeCompare(b.vendor!) ||
            a.bill.localeCompare(b.bill),
        ),
    [data, from],
  );
  const rows = useMemo(
    () =>
      match(source, q).filter(
        (r) =>
          (!risk || risks.get(supplierId(r))?.includes(risk)) &&
          (!focus || focus.ids.has(r.id)),
      ),
    [q, risk, focus, source, risks],
  );
  const graph = useMemo(() => relationGraph(rows), [rows]);
  const nodes = [...graph.nodes.values()],
    edges = [...graph.edges.values()];
  const pages = useMemo(() => graphPages(rows), [rows]);
  const i = Math.min(page, Math.max(0, pages.length - 1));
  const scope = (s: Selection | null) => {
    setFocus(s);
    turn(0);
  };
  const clear = () => {
    scope(null);
    search('');
    changeRisk('');
    size(100);
  };
  const totals = totalsByCurrency(rows);
  const settings = [
    ...tradeSettings(data.day, o),
    ['供应商风险', risk || '全部'],
    ['检索', q],
    ['当前焦点', focus?.name || '全部'],
    [
      '范围',
      '每条分录分别产生供应商到物料、物料到订单的关联。连线之间不累加金额。',
    ],
  ];
  return (
    <Report
      data={data}
      title="采购关联网络"
      visual
      settings={settings}
      sheets={() => [
        {
          name: '节点',
          rows: [
            ['类型', '名称', '直接相邻节点', '交易分录数'],
            ...nodes.map((n) => [
              n.kind,
              n.name,
              n.neighbors.size,
              n.rows.length,
            ]),
          ],
        },
        {
          name: '关联',
          rows: [
            ['来源类型', '来源', '去向类型', '去向', '币别', '金额', '分录数'],
            ...edges.flatMap((e) =>
              totalsByCurrency(e.rows).map((t) => [
                graph.nodes.get(e.from)?.kind,
                graph.nodes.get(e.from)?.name,
                graph.nodes.get(e.to)?.kind,
                graph.nodes.get(e.to)?.name,
                t.currency,
                t.value,
                e.rows.filter((r) => r.currency === t.currency).length,
              ]),
            ),
          ],
        },
        tableSheet('orders', rows),
      ]}
    >
      <Stats
        items={[
          ['供应商', nodes.filter((t) => t.kind === '供应商').length],
          ['物料品规', nodes.filter((t) => t.kind === '物料').length],
          ['采购订单', nodes.filter((t) => t.kind === '订单').length],
          ['关联分录', rows.length],
        ]}
      />
      <Card className="op-map-card">
        <h2 className="sr-only">交易路径</h2>
        <div className="wo-row spread mb-3" data-no-export="">
          <div className="wo-row">
            <SearchBox
              value={q}
              onChange={(v) => {
                search(v);
                scope(null);
              }}
              placeholder="搜索供应商、物料或订单"
            />
            <Pick
              all="供应商风险不限"
              choices={['交期', '质量', '退料', '价格']}
              value={risk}
              onChange={(v) => {
                changeRisk(v);
                scope(null);
              }}
            />
            <button className="wo-btn" onClick={clear}>
              <RotateCcw size={14} />
              重置图谱
            </button>
          </div>
          <div className="wo-row">
            <button
              className="wo-btn"
              aria-label="缩小图谱"
              disabled={zoom <= 70}
              onClick={() => size((z) => z - 15)}
            >
              <ZoomOut size={15} />
            </button>
            {zoom}%
            <button
              className="wo-btn"
              aria-label="放大图谱"
              disabled={zoom >= 175}
              onClick={() => size((z) => z + 15)}
            >
              <ZoomIn size={15} />
            </button>
          </div>
        </div>
        <div className="wo-sub mb-2">
          {from} 至 {data.day} · 选择节点或连线聚焦，橙点表示供应商本期有异常。
        </div>
        {focus && (
          <div className="op-explain">
            <strong>{focus.name}</strong>
            <button className="wo-btn sm" onClick={() => scope(null)}>
              取消聚焦
            </button>
          </div>
        )}
        {pages[i] ? (
          <SvgGraph
            key={JSON.stringify([i, q, risk, focus?.name])}
            all={graph}
            page={pages[i]}
            risks={risks}
            focus={scope}
            zoom={zoom}
          />
        ) : (
          <p className="wo-empty">本期没有符合条件的交易。</p>
        )}
        <div className="wo-row spread mt-3">
          <span className="wo-sub">
            本图 {pages[i]?.length ?? 0} 行 / 共 {rows.length} 行 ·
            节点行数按全部筛选结果统计，连线按本图分录绘制
          </span>
          {pages.length > 1 && (
            <div className="wo-row">
              <button
                aria-label="上一幅图"
                className="wo-btn"
                disabled={!i}
                onClick={() => turn(i - 1)}
              >
                <ArrowLeft size={15} />
              </button>
              {i + 1} / {pages.length}
              <button
                aria-label="下一幅图"
                className="wo-btn"
                disabled={i >= pages.length - 1}
                onClick={() => turn(i + 1)}
              >
                <ArrowRight size={15} />
              </button>
            </div>
          )}
        </div>
        <div className="op-amounts">
          {totals.map((t) => (
            <span key={t.currency}>
              含税采购 · {t.currency} {fmt(t.value, 2)}
            </span>
          ))}
        </div>
      </Card>
      <Card
        title="关联成交"
        sub="同一物料可能由多家供应商供货。聚焦后只保留实际发生的交易，供应商风险不直接归因给某一张订单。"
      >
        <Table
          key={JSON.stringify([q, risk, focus?.name])}
          items={rows}
          columns={[
            '供应商',
            '供应商风险',
            '物料',
            '订单 / 分录',
            '日期',
            '数量',
            '含税单价',
            '含税金额',
            '追溯',
          ]}
          size={8}
          render={(r) => [
            vendorLabel(r),
            <Mark bad={!!risks.get(supplierId(r))?.length}>
              {risks.get(supplierId(r))?.join('、') || '未触发'}
            </Mark>,
            <Dimension r={r} />,
            r.bill + ' / ' + r.entry,
            r.date,
            fmt(r.qty, 6),
            fmt(r.price, 8),
            fmt(r.amount, 6) + ' ' + r.currency,
            <TraceLink data={data} bill={r.bill} />,
          ]}
        />
      </Card>
    </Report>
  );
}
