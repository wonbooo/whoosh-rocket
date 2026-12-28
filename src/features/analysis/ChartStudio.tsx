import { useLocation } from 'react-router-dom';
import { useOffice } from '../office/book';
import { takeScene, releaseScene } from '../management/labTransfer';
import { Tabs } from '../management/Kit';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileUp, FlaskConical, RotateCcw } from 'lucide-react';
import { Card, ExportView, GridPreview, Notice, Page } from '../office/Common';
import { useAction } from '../office/useAction';
import { saveSheets } from '../office/files';
import { chartName, chartExamples } from './chartGuide';
import { ChartView } from './ChartView';
import { ChartPicker } from './ChartPicker';
import { ChartSettings } from './ChartSettings';
import { boardPalette } from './chartPresentation';
import { useBoardTheme } from './themes';
import { defaultChartStyle, chartStyleSchema } from './chartStyles';
import { CHART_TYPES } from './chartSpec';
import {
  aggregateNames,
  initialMapping,
  recommendedMapping,
  studioData,
  studioExample,
  type StudioMapping,
} from './studioData';
import { fieldNeeds, fieldLabels } from './presentation';
import { numericDistribution } from './moreCharts';
import type { ChartType } from './types';
import { toast } from '@/hooks/use-toast';

const cacheKey = 'whoosh.chart-appearance.v1';
function readStyle() {
  try {
    const parsed = chartStyleSchema.safeParse(
      JSON.parse(localStorage.getItem(cacheKey) ?? 'null'),
    );
    if (parsed.success) return parsed.data;
  } catch {
    /* Profiles without persistent storage can still use this page. */
  }
  return { ...defaultChartStyle, palette: 'lake' as const };
}

const sceneModes = ['示例与 Excel', '业务场景'] as const;
const SceneStudio = lazy(() => import('../management/SceneStudio'));
export default function ChartStudio() {
  const loc = useLocation();
  const id = String(loc.state?.lab ?? '');
  const [transfer] = useState(() => takeScene(id));
  const initial = useOffice((s) =>
    s.book.labTemplates?.find((v) => v.name === loc.state?.template),
  );
  const [mode, choose] = useState<(typeof sceneModes)[number]>(
    id || initial || new URLSearchParams(loc.search).get('mode') === 'scene'
      ? sceneModes[1]
      : sceneModes[0],
  );
  useEffect(() => {
    releaseScene(id);
  }, [id]);
  const business = mode === sceneModes[1];
  const [openedScene, openScene] = useState(business);
  const [grid, load] = useState(studioExample);
  const [type, setType] = useState<ChartType>('line-points');
  const [mapping, map] = useState<StudioMapping>(() =>
    recommendedMapping('line-points', initialMapping(studioExample)),
  );
  const [look, style] = useState(readStyle);
  const [showData, expand] = useState(false);
  const [picked, inspect] = useState('');
  const [title, rename] = useState('');
  const importer = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const { error, run, busy, setError } = useAction();
  const theme = useBoardTheme();
  const palette = useMemo(() => boardPalette(theme), [theme]);
  const { dataset, result } = useMemo(
    () => studioData(grid, type, mapping),
    [grid, type, mapping],
  );
  const payload = useMemo(
    () => ({ ...dataset, chartStyle: look }),
    [dataset, look],
  );
  const demo = grid === studioExample;
  const needs = fieldNeeds('chart', type),
    labels = fieldLabels(type);
  const distribution = numericDistribution(type);
  const sample = type === 'boxplot';
  const automatic = distribution || sample;
  const split = !!dataset.series;
  const handleType = (choice: ChartType) => {
    setType(choice);
    inspect('');
    if (demo) map(recommendedMapping(choice, mapping));
  };
  const source = useMemo(
    () => (showData ? [grid.headers, ...grid.rows] : []),
    [grid, showData],
  );
  const change = (patch: Partial<StudioMapping>) => {
    inspect('');
    map((m) => ({ ...m, ...patch }));
  };
  function selectField(id: 'x' | 'series' | 'y', name: string) {
    return (
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
        {name}
        <select
          className="wo-field w-full min-w-0"
          value={mapping[id]}
          onChange={(e) => change({ [id]: Number(e.target.value) })}
        >
          {grid.headers.map((h, i) => (
            <option key={i} value={i}>
              {h}
            </option>
          ))}
          {mapping[id] < 0 && <option value={-1}>请选择</option>}
        </select>
      </label>
    );
  }
  const heading =
    title.trim() ||
    chartName(type) +
      ' · ' +
      (dataset.aggregation === 'count' && !distribution
        ? '行数'
        : (grid.headers[mapping.y] ?? '请选择字段'));
  const remember = () => {
    try {
      localStorage.setItem(cacheKey, JSON.stringify(look));
      toast({
        title: '已记住实验室样式',
        description: '仅保留样式，不保存导入的数据。',
      });
    } catch {
      toast({ title: '本机无法保存偏好', variant: 'destructive' });
    }
  };
  const open = (file: File) =>
    run('读取文件', async () => {
      const { readBooks } = await import('../office/workbooks');
      const [input] = await readBooks([file]);
      if (!input.rows.length) throw new Error('表头下方至少需要一行数据。');
      load(input);
      map(initialMapping(input));
      expand(false);
      inspect('');
      rename('');
      toast({
        title: '已读取首张工作表',
        description: input.title + ' · ' + input.rows.length + ' 行',
      });
    });
  return (
    <Page
      title="图表实验室"
      offlineHint={false}
      sub={
        CHART_TYPES.length +
        ' 种图表 · 可分析本机 Excel 或账套业务场景，点选分类查看明细。'
      }
      action={
        !business && (
          <div className="wo-row">
            <button
              type="button"
              className="wo-btn"
              disabled={!!busy}
              onClick={() =>
                run('生成模板', () =>
                  saveSheets('图表实验室示例', [
                    {
                      name: '采购示例',
                      columns: [
                        { format: 'text' },
                        { format: 'text' },
                        { format: 'text' },
                      ],
                      rows: [studioExample.headers, ...studioExample.rows],
                    },
                  ]),
                )
              }
            >
              <Download size={15} />
              下载示例
            </button>
            <input
              ref={importer}
              type="file"
              hidden
              aria-label="导入绘图数据"
              accept=".xlsx,.xls"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void open(file);
              }}
            />
            <button
              type="button"
              className="wo-btn primary"
              disabled={!!busy}
              onClick={() => importer.current?.click()}
            >
              <FileUp size={15} />
              {busy || '导入 Excel'}
            </button>
          </div>
        )
      }
    >
      <div
        data-guide="studio-source"
        data-help-screen={business ? 'business' : 'studio'}
      >
        <Tabs
          items={sceneModes}
          value={mode}
          onChange={(value) => {
            choose(value);
            if (value === sceneModes[1]) openScene(true);
          }}
          label="实验室数据来源"
        />
      </div>
      {openedScene && (
        <div hidden={!business}>
          <Suspense fallback={<p>正在打开业务图表…</p>}>
            <SceneStudio
              transfer={transfer}
              initial={initial}
              expired={!!id && !transfer}
            />
          </Suspense>
        </div>
      )}
      {!business && (
        <>
          <Notice>{error}</Notice>
          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(17rem,0.7fr)_minmax(0,1.55fr)] xl:grid-cols-[22rem_minmax(0,1fr)]">
            <div className="min-w-0 lg:sticky lg:top-20" data-guide="picker">
              <Card>
                <ChartPicker
                  type={type}
                  theme={theme}
                  choose={handleType}
                  studio
                />
              </Card>
            </div>
            <div className="wo-stack min-w-0">
              <Card>
                <div className="wo-row spread mb-2" data-guide="exports">
                  <div className="wo-row min-w-0 text-xs">
                    <FlaskConical className="shrink-0 text-primary" size={17} />
                    <strong className="max-w-[18rem] truncate">
                      {grid.title}
                    </strong>{' '}
                    {grid.rows.length} 行
                    {!demo && (
                      <button
                        className="wo-btn sm"
                        disabled={!!busy}
                        type="button"
                        onClick={() => {
                          load(studioExample);
                          map(
                            recommendedMapping(
                              type,
                              initialMapping(studioExample),
                            ),
                          );
                          setError('');
                          inspect('');
                          rename('');
                          expand(false);
                        }}
                      >
                        <RotateCcw size={13} />
                        恢复示例
                      </button>
                    )}
                  </div>
                  {!result.problem && (
                    <ExportView
                      title={heading}
                      target={viewport}
                      sheets={() => {
                        const data = sample
                          ? (result.samples ?? [])
                          : result.rows;
                        const values = data.flatMap((r) =>
                          split
                            ? Object.entries(r.series).map(([series, n]) => [
                                r.dimension,
                                series,
                                n,
                              ])
                            : [[r.dimension, r.value]],
                        );
                        return [
                          {
                            name: sample ? '逐行样本' : '绘图基础值',
                            rows: [
                              [
                                dataset.dimension.field || '分类',
                                ...(split ? [dataset.series!.field] : []),
                                distribution ? '频数' : dataset.measure.field,
                              ],
                              ...values,
                            ],
                          },
                          {
                            name: '源数据',
                            rows: [grid.headers, ...grid.rows],
                          },
                        ];
                      }}
                    />
                  )}
                </div>
                <div ref={viewport} className="min-w-0 p-2">
                  <div className="mb-1 text-base font-semibold">{heading}</div>
                  <p className="wo-sub mb-2">
                    {demo ? '虚构示例 · ' : ''}
                    {chartExamples[type]}
                  </p>
                  <div className="h-[clamp(15rem,39vh,29rem)] min-w-0">
                    <ChartView
                      dataset={payload}
                      chartType={type}
                      result={result}
                      palette={palette}
                      dark={theme.dark}
                      onPoint={(dimension, series) => {
                        const row = result.rows.find(
                          (r) => r.dimension === dimension,
                        );
                        const value = series ? row?.series[series] : row?.value;
                        inspect(
                          row && value != null
                            ? [
                                row.dimension,
                                series,
                                value.toLocaleString('zh-CN', {
                                  maximumFractionDigits: 6,
                                }),
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : '',
                        );
                      }}
                    />
                  </div>
                </div>
                {picked && (
                  <p
                    role="status"
                    className="mb-2 text-sm font-medium text-primary"
                  >
                    基础值 · {picked}
                  </p>
                )}
                <div
                  data-guide="mapping"
                  className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] items-end gap-2 border-t pt-3"
                >
                  {needs.dimension &&
                    !distribution &&
                    selectField(
                      'x',
                      labels.dimension === 'X 轴' ? '分类' : labels.dimension,
                    )}
                  {!automatic && (
                    <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
                      统计方式
                      <select
                        className="wo-field w-full min-w-0"
                        value={mapping.aggregation}
                        onChange={(e) =>
                          change({
                            aggregation: e.target
                              .value as StudioMapping['aggregation'],
                          })
                        }
                      >
                        {Object.entries(aggregateNames).map(([value, name]) => (
                          <option key={value} value={value}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {(automatic || mapping.aggregation !== 'count') &&
                    selectField(
                      'y',
                      distribution
                        ? '分布字段'
                        : sample
                          ? '样本数值'
                          : labels.measure === 'Y 轴'
                            ? '数值'
                            : labels.measure,
                    )}
                  {needs.series && !needs.seriesRequired && (
                    <label className="inline-flex h-9 items-center gap-1.5 text-xs">
                      <input
                        className="accent-[var(--metric)]"
                        type="checkbox"
                        checked={mapping.split}
                        onChange={(e) => change({ split: e.target.checked })}
                      />
                      拆分系列
                    </label>
                  )}
                  {split && selectField('series', labels.series)}
                </div>
                <p className="wo-sub mt-2">
                  {demo
                    ? '切换图形后自动匹配示例列。'
                    : '仅分析当前文件的第一张表，数据随页面关闭清除。请先统一计量单位和币种。'}
                  分类按首次出现的顺序显示，漏斗、金字塔及帕累托按数值排序。
                </p>
              </Card>
              <Card
                title="样式与标题"
                action={
                  <button className="wo-btn sm" onClick={remember}>
                    记住样式
                  </button>
                }
              >
                <input
                  className="wo-field mb-3 w-full"
                  placeholder={heading}
                  aria-label="自定义图表标题"
                  value={title}
                  maxLength={80}
                  onChange={(e) => rename(e.target.value)}
                />
                <ChartSettings
                  type={type}
                  theme={theme}
                  look={look}
                  choose={style}
                />
              </Card>
              <Card
                title="源数据"
                action={
                  <button
                    type="button"
                    className="wo-btn sm"
                    onClick={() => expand(!showData)}
                    aria-expanded={showData}
                  >
                    {showData ? '收起明细' : '查看明细和 S2 表格'}
                  </button>
                }
              >
                {showData && <GridPreview data={source} />}
              </Card>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
