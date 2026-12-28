import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import { ChartCanvas, type ChartSetup } from '../analysis/ChartCanvas';
import { ChartView } from '../analysis/ChartView';
import { chartTheme } from '../analysis/chartTheme';
import { chartName } from '../analysis/chartGuide';
import { boardPalette } from '../analysis/chartPresentation';
import { styledPalette } from '../analysis/chartStyles';
import { useBoardTheme } from '../analysis/themes';
import { Table, Notice, Card, ExportView } from '../office/Common';
import { display, groupOf } from '../scenarios/aggregate';
import { SourceRows } from '../scenarios/SceneResults';
import { rangeText } from '../scenarios/output';
import { labelOf, dimensions } from '../scenarios/settings';
import {
  inGroup,
  labSheets,
  compareSlices,
  plotGrid,
  typeOf,
  type LabSlice,
} from './lab';
import type { LabConfig } from './labRecord';
import { Metrics } from './Kit';

type Select = (name: string, series?: string) => void;
type Pairs = ReturnType<typeof compareSlices>;
function Dual({
  pairs,
  c,
  a,
  b,
  select,
}: {
  pairs: Pairs;
  c: LabConfig;
  a: LabSlice;
  b: LabSlice;
  select: Select;
}) {
  const theme = useBoardTheme();
  const palette = useMemo(
    () =>
      styledPalette(boardPalette(theme), c.style, theme.dark) ??
      boardPalette(theme),
    [theme, c.style],
  );
  const data = useMemo(() => pairs.pairs.slice(0, c.limit), [pairs, c.limit]);
  const pick = useRef(select);
  useEffect(() => {
    pick.current = select;
  }, [select]);
  const setup = useCallback<ChartSetup>(
    (chart, small, active) => {
      chart.on(
        'element:click',
        (e: { data?: { data?: { name?: string } } }) => {
          const n = e.data?.data?.name;
          if (n && active()) pick.current(n);
        },
      );
      chart.options({
        type: 'view',
        data,
        animate: false,
        theme: chartTheme(theme.dark),
        scale: { x: { domain: data.map((p) => p.name) } },
        axis: {
          x: { title: false, labelAutoRotate: true, labelAutoHide: true },
        },
        children: [
          {
            type: 'interval',
            encode: { x: 'name', y: 'left' },
            scale: { y: { independent: true, zero: true, nice: true } },
            axis: {
              y: {
                title: small ? false : a.label,
                position: 'left',
                titleFill: palette.colors[0],
              },
            },
            style: { fill: palette.colors[0], fillOpacity: 0.78, maxWidth: 52 },
            tooltip: { items: [{ field: 'left', name: a.label }] },
          },
          {
            type: 'line',
            encode: { x: 'name', y: 'right' },
            scale: { y: { independent: true, zero: true, nice: true } },
            axis: {
              y: {
                title: small ? false : b.label,
                position: 'right',
                titleFill: palette.colors[1],
                grid: false,
              },
            },
            style: {
              stroke: palette.colors[1],
              lineWidth: 3,
              connectNulls: false,
            },
            tooltip: { items: [{ field: 'right', name: b.label }] },
          },
          {
            type: 'point',
            encode: { x: 'name', y: 'right' },
            scale: { y: { independent: true, zero: true, nice: true } },
            axis: { y: false },
            style: {
              fill: palette.colors[1],
              stroke: palette.colors[1],
              r: 3.5,
            },
            tooltip: false,
          },
        ],
      });
    },
    [a.label, b.label, data, palette, theme.dark],
  );
  const matched = data.filter((p) => p.left != null && p.right != null);
  return (
    <>
      <div className="wo-row text-sm">
        <strong style={{ color: palette.colors[0] }}>
          左轴柱形 · {a.label}
        </strong>
        <strong style={{ color: palette.colors[1] }}>
          右轴折线 · {b.label}
        </strong>
      </div>
      {matched.length ? (
        <div className="mg-plot">
          <ChartCanvas fillHeight setup={setup} label="双轴对比图" />
        </div>
      ) : (
        <Notice tone="info">
          当前显示范围没有双方同时有值的组。可切换公共维度、筛选或扩大范围。
        </Notice>
      )}
    </>
  );
}
function SliceChart({
  s,
  c,
  compare = false,
  external = false,
  selected,
  select,
}: {
  s: LabSlice;
  c: LabConfig;
  compare?: boolean;
  external?: boolean;
  selected?: string;
  select?: Select;
}) {
  const theme = useBoardTheme(),
    palette = useMemo(() => boardPalette(theme), [theme]);
  const narrowed = !!selected && compare;
  const dim =
    narrowed && c.drill && dimensions(s.scene).includes(c.drill)
      ? c.drill
      : c.group;
  const chart = typeOf(compare ? c.otherChart : c.chart);
  const series = compare ? '' : c.series;
  const model = useMemo(
    () =>
      plotGrid(
        s,
        dim,
        chart,
        c.limit,
        series,
        narrowed
          ? s.rows.filter((r) => inGroup(r, c.group, selected, external))
          : undefined,
      ),
    [s, dim, chart, c.limit, series, narrowed, c.group, selected, external],
  );
  const dataset = useMemo(
    () => ({ ...model.dataset, chartStyle: c.style }),
    [model, c.style],
  );
  return (
    <div className="min-w-0">
      <strong className="text-sm">
        {s.scene.name} · {s.label}
      </strong>
      <div className="wo-sub">
        {labelOf(s.scene, dim)} · {chartName(chart)}{' '}
        {model.shape === 'single'
          ? ' · 全部筛选行汇总'
          : ' · 展示 ' + model.groups.length + ' / ' + model.total + ' 组'}{' '}
        {model.missing ? ' · ' + model.missing + ' 组无有效值' : ''}
      </div>
      {model.shape === 'distribution' && (
        <div className="wo-sub">分布图的样本取当前所示各组的指标值。</div>
      )}
      <div className="mg-plot">
        <ChartView
          result={model.result}
          chartType={chart}
          dataset={dataset}
          palette={palette}
          dark={theme.dark}
          onPoint={
            model.shape === 'distribution' || model.shape === 'single'
              ? undefined
              : select
          }
        />
      </div>
    </div>
  );
}
export default function LinkedPlot({
  a,
  b,
  c,
  title,
}: {
  a: LabSlice;
  b?: LabSlice;
  c: LabConfig;
  title: string;
}) {
  const [chosen, pick] = useState({ name: '', series: '' });
  const anchor = useRef<HTMLElement>(null);
  const pairs = useMemo(
    () => (b ? compareSlices(a, b, c.group) : undefined),
    [a, b, c.group],
  );
  const { stats, metric, groups } = a.summary;
  const series = c.mode === '双轴对比' ? '' : chosen.series;
  const chosenName = groups.some((g) => g.name === chosen.name)
    ? chosen.name
    : '';
  const rows = useMemo(
    () =>
      a.rows.filter(
        (r) =>
          (!chosenName || groupOf(r, c.group) === chosenName) &&
          (!series || groupOf(r, c.series) === series),
      ),
    [a, chosenName, c.group, c.series, series],
  );
  const secondary = useMemo(
    () =>
      b?.rows.filter((r) =>
        inGroup(r, c.group, chosenName, a.scene.id !== b.scene.id),
      ),
    [a.scene.id, b, chosenName, c.group],
  );
  const select: Select = (name, field = '') => {
    if (!groups.some((g) => g.name === name)) return;
    const series =
      c.series &&
      a.rows.some(
        (r) => groupOf(r, c.group) === name && groupOf(r, c.series) === field,
      )
        ? field
        : '';
    pick((current) =>
      current.name === name && current.series === series
        ? { name: '', series: '' }
        : { name, series },
    );
  };
  const heading = title.trim() || a.scene.name + ' · ' + a.label;
  return (
    <>
      <Card
        title={heading}
        anchor={anchor}
        sub={
          (a.run.demo ? '虚构示例' : '组织 ' + a.run.org) +
          ' · ' +
          rangeText(a.scene, a.run) +
          ' · ' +
          labelOf(a.scene, c.group) +
          '分组'
        }
        action={
          <div data-guide="exports">
            <ExportView
              title={heading}
              target={anchor}
              sheets={() => labSheets(c, a, b, chosenName, series)}
            />
          </div>
        }
      >
        <div className="wo-stack">
          <Metrics
            items={[
              [a.label, display(stats.value, metric)],
              ['记录 / 单据', stats.rows + ' / ' + stats.docs],
              ['关注', stats.attention],
              ['未参与计算', stats.skipped],
            ]}
          />
          {b && pairs && (
            <Notice tone="info">
              {b.scene.name +
                ' · ' +
                b.label +
                ' · ' +
                rangeText(b.scene, b.run)}
              。按 {labelOf(a.scene, c.group)} 完整文本匹配，仅主图{' '}
              {pairs.unmatchedLeft} 组，仅对照 {pairs.unmatchedRight}{' '}
              组。双方分别统计，同名不代表单据关联。
            </Notice>
          )}
          {c.mode === '双轴对比' && pairs && b ? (
            <Dual c={c} pairs={pairs} a={a} b={b} select={select} />
          ) : (
            <div className={b ? 'mg-comparison' : ''}>
              <SliceChart s={a} c={c} select={select} />
              {b && (
                <SliceChart
                  s={b}
                  c={c}
                  compare
                  external={a.scene.id !== b.scene.id}
                  selected={chosenName}
                  select={chosenName ? undefined : select}
                />
              )}
            </div>
          )}
          <div className="wo-row spread">
            <span className="wo-sub">
              {chosenName
                ? '当前下钻 · ' + chosenName + (series ? ' / ' + series : '')
                : '点击分类、柱形或表格分组查看对应原单。Excel 保留全量分组与当前下钻明细。'}
            </span>
            {chosenName && (
              <button
                className="wo-btn sm"
                onClick={() => pick({ name: '', series: '' })}
              >
                清除下钻
              </button>
            )}
          </div>
          <details className="mg-fold">
            <summary>分组核对 · {groups.length} 组</summary>
            <Table
              columns={[
                labelOf(a.scene, c.group),
                a.label,
                '记录',
                '单据',
                '关注',
                ...(b ? ['对照 · ' + b.label] : []),
              ]}
              items={groups}
              render={(g, i) => [
                <button
                  className="mg-jump"
                  aria-pressed={chosenName === g.name}
                  onClick={() => select(g.name)}
                >
                  {g.name}
                </button>,
                display(g.value, metric),
                g.rows,
                g.docs,
                g.attention,
                ...(pairs
                  ? [display(pairs.pairs[i].right, b?.summary.metric)]
                  : []),
              ]}
            />
            {pairs && pairs.unmatchedRight > 0 && (
              <Table
                columns={['仅对照场景有值', '指标']}
                items={pairs.onlyRight}
                render={(x) => [x.name, display(x.value, b?.summary.metric)]}
              />
            )}
          </details>
        </div>
      </Card>
      <Card title={'原始明细 · ' + rows.length + ' 行'} sub={a.scene.purpose}>
        <SourceRows
          key={JSON.stringify(chosen)}
          scene={a.scene}
          run={a.run}
          rows={rows}
        />
      </Card>
      {b && secondary && (
        <Card
          title={'对照明细 · ' + secondary.length + ' 行'}
          sub={b.scene.purpose}
        >
          <SourceRows
            key={JSON.stringify(chosen)}
            scene={b.scene}
            run={b.run}
            rows={secondary}
          />
        </Card>
      )}
    </>
  );
}
