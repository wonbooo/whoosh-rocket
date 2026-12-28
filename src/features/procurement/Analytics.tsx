import { useCallback, useMemo, useRef, useState } from 'react';
import { businessDay } from '@/lib/businessDate';
import { Card, Notice, Table } from '../office/Common';
import { saveSheets } from '../office/files';
import { Metrics, Pick } from '../management/Kit';
import { SheetSwitch } from '../sheets/SheetSwitch';
import { G2Plot } from '../analysis/G2Plot';
import { ChartCanvas, type ChartSetup } from '../analysis/ChartCanvas';
import { defaultChartStyle } from '../analysis/chartStyles';
import { useBoardTheme } from '../analysis/themes';
import { chartTheme } from '../analysis/chartTheme';
import { batchLabels, type BatchKind } from '../orders/types';
import { shift } from './model';
import {
  statistics,
  periods,
  plots,
  seriesOf,
  groupLines,
  type Summary,
  type Period,
  type Plot,
  type Line,
} from './statistics';
import type { Center } from './useCenter';
const ratio = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) + '%' : '—';
function Gantt({ rows, dark }: { rows: Line[]; dark: boolean }) {
  const data = useMemo(
    () =>
      rows
        .filter((v) => v.due >= v.day)
        .slice(0, 20)
        .map((v, i) => ({
          key: i + 1 + ' · ' + v.bill + ' / ' + v.material,
          start: Date.parse(v.day + 'T00:00:00Z'),
          end: Date.parse(shift(v.due, 1) + 'T00:00:00Z'),
          supplier: v.supplier,
          business: v.day,
          delivery: v.due,
        })),
    [rows],
  );
  const setup = useCallback<ChartSetup>(
    (chart) => {
      const first = Math.min(...data.map((v) => v.start)),
        last = Math.max(...data.map((v) => v.end));
      const days = (last - first) / 86400000;
      const label = (v: number) =>
        new Date(Number(v)).toISOString().slice(5, 10);
      const ticks = Array.from(
        { length: Math.min(7, days) + 1 },
        (_, i) => first + Math.floor((i * days) / Math.min(7, days)) * 86400000,
      );
      chart.options({
        type: 'interval',
        theme: chartTheme(dark),
        data,
        coordinate: { transform: [{ type: 'transpose' }] },
        encode: { x: 'key', y: ['end', 'start'], color: 'supplier' },
        scale: {
          y: {
            type: 'linear',
            domain: [first, last],
            nice: false,
            tickMethod: () => ticks,
          },
        },
        axis: {
          x: { title: false },
          y: { title: false, labelFormatter: label },
        },
        tooltip: {
          title: 'key',
          items: [
            { field: 'business', name: '下单日' },
            { field: 'delivery', name: '交货日' },
            { field: 'supplier', name: '供应商' },
          ],
        },
        animate: false,
      });
    },
    [data, dark],
  );
  return data.length ? (
    <ChartCanvas setup={setup} label="交期甘特图" fillHeight />
  ) : (
    <Notice tone="info">尚无可显示的交期。</Notice>
  );
}
export default function Analytics({ c }: { c: Center }) {
  const [kind, pick] = useState<BatchKind>('purchase');
  const [period, span] = useState<Period>('日');
  const [plot, draw] = useState<Plot>('供应商分布');
  const [currency, unit] = useState('');
  const [from, start] = useState(shift(businessDay(), -89)),
    [to, end] = useState(businessDay());
  const { dark } = useBoardTheme();
  const data = useMemo(
    () =>
      statistics(
        c.history.batches.filter(
          (b) =>
            b.kind === kind && b.documentDate >= from && b.documentDate <= to,
        ),
        period,
      ),
    [c.history.batches, kind, period, from, to],
  );
  const [selected, select] = useState<Summary>();
  const source = useRef<HTMLElement>(null);
  const drill =
    selected && data.summary.includes(selected) ? selected : undefined;
  function showSources(index: number) {
    const g = data.summary[index];
    if (!g) return;
    select(g);
    requestAnimationFrame(() => {
      source.current?.focus({ preventScroll: true });
      source.current?.scrollIntoView({ block: 'nearest' });
    });
  }
  const currencies = [
    ...new Set(
      data.lines.flatMap((l) => (l.saved != null ? [l.currency] : [])),
    ),
  ];
  const active = currencies.includes(currency) ? currency : currencies[0];
  const values = useMemo(
    () => seriesOf(data.lines, plot, active),
    [data, plot, active],
  );
  const headers = [
    '期间',
    '采购员',
    '单位',
    '币别',
    '数量',
    '单据数',
    '供应商数',
    '含税货款',
    '未计价行数',
    '可比行数',
    '较前次节省额',
  ];
  const rows = data.summary.map((v) => [
    v.period,
    v.buyer,
    v.unit,
    v.currency,
    v.qty,
    v.bills.size,
    v.suppliers.size,
    kind === 'purchase' ? v.amount : null,
    v.unpriced,
    v.comparable,
    v.comparable ? v.saved : null,
  ]);
  const detail = [
    '单据编号',
    '分录',
    '业务日',
    '交货日期',
    '采购员',
    '供应商编码',
    '物料编码',
    '状态',
    '数量',
    '单位',
    '币别',
    '含税金额',
    '较前次节省额',
  ];
  const details = (lines: Line[]) =>
    lines.map((r) => [
      r.bill,
      r.entry,
      r.day,
      r.due,
      r.buyer,
      r.supplier,
      r.material,
      r.status,
      r.qty,
      r.unit,
      r.currency,
      r.amount,
      r.saved,
    ]);
  const cells = details(data.lines);
  const filtered = drill ? details(groupLines(data.lines, drill)) : cells;
  const performance = [
    '采购员',
    '核实单据',
    '核实行数',
    '尝试创建',
    '曾失败或待核',
    '重试',
    '平均接口耗时（毫秒）',
  ];
  const buyerRows = data.buyers.map((v) => [
    v.buyer,
    v.count,
    v.lines,
    v.tried,
    v.failed,
    v.retried,
    v.ms,
  ]);
  return (
    <>
      <Card
        title="下单统计"
        sub="按本机业务日与单据类型统计。已回读的单据才计入数量。跨采购员或单位的同一张单据可能在多个分组出现，分组单数不能相加。"
        action={
          <button
            className="wo-btn"
            disabled={!data.groups.length}
            onClick={() =>
              c.job.run('导出', () =>
                saveSheets('下单统计 · ' + batchLabels[kind].title, [
                  { name: '采购汇总', rows: [headers, ...rows] },
                  { name: '采购员', rows: [performance, ...buyerRows] },
                  { name: '明细', rows: [detail, ...cells] },
                ]),
              )
            }
          >
            导出统计
          </button>
        }
      >
        <div className="wo-filter">
          <label className="wo-label">
            单据类型
            <select
              className="wo-field"
              value={kind}
              onChange={(e) => pick(e.target.value as BatchKind)}
            >
              {Object.entries(batchLabels).map(([v, t]) => (
                <option key={v} value={v}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <Pick name="期间" items={periods} value={period} change={span} />
          <label className="wo-label">
            开始日
            <input
              className="wo-field"
              type="date"
              value={from}
              max={to}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label className="wo-label">
            结束日
            <input
              className="wo-field"
              type="date"
              value={to}
              min={from}
              onChange={(e) => end(e.target.value)}
            />
          </label>
        </div>
      </Card>
      <Metrics
        items={[
          ['已核单据', data.verified, data.lines.length + ' 行'],
          ['供应商', data.suppliers],
          [
            '曾失败或待核',
            ratio(data.failed, data.tried),
            data.failed + ' / ' + data.tried + ' 组',
          ],
          [
            '曾重试',
            ratio(data.retried, data.tried),
            data.retried + ' / ' + data.tried + ' 组',
          ],
        ]}
      />
      <Card
        title="采购结构"
        sub="分布、流向与热力图按已核实的明细行数绘制。甘特图展示前 20 条有效交期，区间包含交货日。节省额按上次同口径含税成交价与本次单价的差额乘数量计算，不含运费。"
        action={
          <div className="wo-row">
            <Pick name="图表" value={plot} change={draw} items={plots} />
            {plot === '节省瀑布' && currencies.length > 0 && (
              <Pick
                name="币别"
                items={currencies}
                value={active}
                change={unit}
              />
            )}
          </div>
        }
      >
        {values.length > 0 ? (
          <div className="oc-plot">
            {plot === '交期甘特' ? (
              <Gantt rows={data.lines} dark={dark} />
            ) : (
              <G2Plot
                rows={values}
                type={
                  plot === '采购流向'
                    ? 'sankey'
                    : plot === '采购热力'
                      ? 'heatmap'
                      : plot === '节省瀑布'
                        ? 'waterfall'
                        : 'treemap'
                }
                split={plot === '采购流向' || plot === '采购热力'}
                dark={dark}
                seed={plot}
                legend={plot === '节省瀑布' ? active : '行数'}
                look={defaultChartStyle}
              />
            )}
          </div>
        ) : (
          <Notice tone="info">
            {plot === '节省瀑布'
              ? '暂无同口径可比成交价。'
              : '当前范围没有已核实的采购明细。'}
          </Notice>
        )}
      </Card>
      <Card
        title="按期间与采购员汇总"
        sub="数量按单位分列。仅采购订单计入已回读的含税单价 × 采购数量，申请估价、暂估和运费不计入。"
      >
        <SheetSwitch
          model={{ headers, rows, pivot: true }}
          onPick={showSources}
        >
          <Table
            columns={[...headers, '来源']}
            items={rows}
            render={(v, i) => [
              ...v,
              <button className="wo-btn sm" onClick={() => showSources(i)}>
                查看明细
              </button>,
            ]}
          />
        </SheetSwitch>
      </Card>
      <Card
        title="采购员处理情况"
        sub="失败与重试按尝试过创建的分组统计。耗时仅含有起止记录的接口处理，按组平均。"
      >
        <Table columns={performance} items={buyerRows} render={(v) => v} />
      </Card>
      <Card
        anchor={source}
        title="已核实明细"
        sub={
          drill
            ? [
                drill.period,
                drill.buyer,
                drill.unit,
                drill.currency,
                filtered.length + ' 行',
              ].join(' · ')
            : '选择汇总表中的查看明细，或点击 S2 透视表中的任意结果，可按期间、采购员、单位和币别追溯。'
        }
        action={
          drill && (
            <div className="wo-row">
              <button
                className="wo-btn sm"
                onClick={() =>
                  c.job.run('导出明细', () =>
                    saveSheets(
                      '采购明细 · ' + drill.period + ' · ' + drill.buyer,
                      [{ name: '已核实明细', rows: [detail, ...filtered] }],
                    ),
                  )
                }
              >
                导出当前明细
              </button>
              <button className="wo-btn sm" onClick={() => select(undefined)}>
                显示全部
              </button>
            </div>
          )
        }
      >
        <SheetSwitch model={{ headers: detail, rows: filtered }}>
          <Table
            key={
              drill
                ? JSON.stringify([
                    drill.period,
                    drill.buyer,
                    drill.unit,
                    drill.currency,
                  ])
                : 'all'
            }
            columns={detail}
            items={filtered}
            render={(v) => v}
          />
        </SheetSwitch>
      </Card>
    </>
  );
}
