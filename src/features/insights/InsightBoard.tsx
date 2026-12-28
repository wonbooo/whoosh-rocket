import { useEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext, Link } from 'react-router-dom';
import {
  Filter,
  ChevronDown,
  Copy,
  CalendarPlus,
  BarChart3,
} from 'lucide-react';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useDecision } from '@/components/shared/useDecision';
import { useAction } from '../office/useAction';
import {
  Card,
  ExportView,
  Notice,
  Table,
  SearchBox,
  PollControl,
} from '../office/Common';
import { useOffice, updateOffice, message } from '../office/book';
import { ShareButton } from '../office/ShareButton';
import { addTickets, drafts } from '../office/follow';
import { copyText, saveSheets } from '../office/files';
import {
  catalog,
  insightTitle,
  defaultSettings,
  periodNames,
  periods,
  type InsightSettings,
} from './registry';
import {
  group,
  fmt,
  itemLabel,
  vendorLabel,
  dimensionKey,
  dimensionLabel,
  match,
  order,
  label,
  type DataSet,
  type Line,
  type Column,
} from './lines';
import { analyze, type Point, type Plot } from './stats';
import { MappingPanel } from './MappingPanel';
import { StockEvidence } from './StockEvidence';
import { previousRange, rangeFor } from './dates';
import { readData, safetyKey } from './read';
import { PlotView } from './Plots';
import { sampleData } from './sample';
import { toast } from '@/hooks/use-toast';
import { detailSheet, analysisSheets } from './sheets';
function Chase({
  rows,
  demo,
  canTrack,
}: {
  rows: Line[];
  demo?: boolean;
  canTrack: boolean;
}) {
  const { run, busy, error } = useAction(),
    decision = useDecision();
  const list = useMemo(
    () => drafts(rows, canTrack ? '到货' : '完工'),
    [rows, canTrack],
  );
  const [selected, choose] = useState(''),
    [shown, show] = useState(false);
  const item = list.find((d) => d.id === selected) ?? list[0];
  const gen = useKingdeeStore((s) => s.generation);
  if (!item) return null;
  async function add() {
    if (
      !(await decision.confirm(
        '将当前筛选的 ' + rows.length + ' 条分录加入本机跟单，已有记录会跳过。',
        '添加采购跟单',
        '添加',
      ))
    )
      return;
    let count = 0;
    await updateOffice((d) => {
      count = addTickets(d, rows);
    }, gen);
    toast({
      title:
        '已增加 ' +
        count +
        ' 条跟单，跳过 ' +
        (rows.length - count) +
        ' 条已有记录',
    });
  }
  return (
    <div className="wo-hr" data-no-export="">
      {decision.dialog}
      <div className="wo-row">
        <button className="wo-btn primary" onClick={() => show(!shown)}>
          <Copy size={14} />
          {shown ? '收起草稿' : '生成跟单草稿'} · {list.length} 家
        </button>
        {!demo && canTrack && (
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() => run('加入跟单', add)}
          >
            <CalendarPlus size={14} />
            加入跟单 · {rows.length} 行
          </button>
        )}
        {shown && (
          <>
            <select
              className="wo-field"
              aria-label="跟单供应商"
              value={item.id}
              onChange={(e) => choose(e.target.value)}
            >
              {list.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} · {d.rows.length} 行
                </option>
              ))}
            </select>
            <button
              className="wo-btn"
              onClick={() =>
                run('复制', () => copyText(item.message), '已复制单家草稿')
              }
            >
              复制本家
            </button>
            {!demo && <ShareButton text={item.message} context={item.title} />}
            {!demo && (
              <button
                className="wo-btn"
                onClick={() =>
                  run('导出', () =>
                    saveSheets('跟单草稿', [
                      {
                        name: '分供应商草稿',
                        rows: [
                          ['供应商', '草稿'],
                          ...list.map((d) => [d.title, d.message]),
                        ],
                      },
                    ]),
                  )
                }
              >
                批量导出
              </button>
            )}
          </>
        )}
      </div>
      {shown && (
        <textarea
          className="wo-field mt-3"
          aria-label="草稿预览"
          readOnly
          rows={6}
          value={item.message}
        />
      )}
      <Notice>{error}</Notice>
    </div>
  );
}
function Detail({
  data,
  refresh,
  title,
}: {
  data: DataSet;
  refresh?: () => void;
  title: string;
}) {
  const { id, rows, demo } = data,
    decision = useDecision(),
    { run, error } = useAction();
  const router = useInRouterContext(),
    gen = useKingdeeStore((s) => s.generation);
  const [term, search] = useState('');
  const [evidenceGroup, inspect] = useState<string | null>(null);
  const sources = id === 'stock' ? data.stockSources : undefined;
  const items = useMemo(() => match(rows, term), [rows, term]);
  const columns = useMemo(
    () => order.filter((k) => rows.some((r) => r[k] != null && r[k] !== '')),
    [rows],
  );
  const scope = useKingdeeStore(connectionKey),
    org = useKingdeeStore((s) => s.orgId);
  const actions = router && !demo;
  const canBatch = id === 'batches' && actions;
  const flow =
    id === 'feeding'
      ? 'subcontract'
      : id === 'sales' || id === 'subcontract'
        ? id
        : ['arrivals', 'spend', 'prices', 'variance'].includes(id)
          ? 'purchase'
          : '';
  const cells = (r: Line, k: Column) => {
    const value = typeof r[k] === 'number' ? fmt(r[k], 6) : r[k];
    if (!actions || !value) return value;
    if (id === 'claims' && k === 'bill')
      return (
        <Link
          className="underline"
          to={'/aftersale?month=' + encodeURIComponent(r.date)}
        >
          {value}
        </Link>
      );
    if (r.org !== String(org)) return value;
    const go = (to: string, keyword: string, title: string) => (
      <Link
        className="underline"
        title={title}
        to={to}
        state={{ scope, keyword, exact: true }}
      >
        {value}
      </Link>
    );
    if (k === 'bill' && flow)
      return go('/work/trace/' + flow, r.bill, '追踪原单');
    if (k === 'item' && r.item)
      return go('/work/price', r.item, '查看历史价格');
    if (k === 'itemName' && r.item)
      return go('/work/material', r.item, '查看物料画像');
    if (k === 'vendor' && r.vendor && id !== 'sales' && id !== 'receivable')
      return go('/work/supplier', r.vendor, '查看供应商画像');
    return value;
  };
  const nextTask = (r: Line) =>
    [
      title,
      r.bill,
      r.vendor || r.vendorName ? vendorLabel(r) : '',
      r.item ? itemLabel(r) : '',
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 160);
  if (sources && evidenceGroup != null) {
    return (
      <StockEvidence
        key={data.at}
        groups={
          evidenceGroup ? items.filter((r) => r.id === evidenceGroup) : items
        }
        sources={sources}
        demo={demo}
        back={() => inspect(null)}
      />
    );
  }
  return (
    <Card
      title={
        id === 'stock'
          ? '库存分组明细 · ' + items.length + ' 组'
          : '原始明细 · ' + items.length + ' 行'
      }
      action={
        <div className="wo-row">
          {sources && (
            <button
              className="wo-btn sm"
              disabled={!items.length}
              onClick={() => inspect('')}
            >
              逐行核对
            </button>
          )}
          <SearchBox
            value={term}
            onChange={search}
            placeholder="在明细中查找"
          />
        </div>
      }
    >
      {decision.dialog}
      {actions && (
        <p className="wo-sub mb-2">
          可点击下划线字段核对原始来源。新建待办会先打开编辑页。
        </p>
      )}
      <Table
        key={term}
        items={items}
        columns={[
          ...(sources ? ['库存来源'] : []),
          ...(actions ? ['操作'] : []),
          ...columns.map((k) => label(id, k)),
        ]}
        render={(r) => [
          ...(sources
            ? [
                <button className="wo-btn sm" onClick={() => inspect(r.id)}>
                  查看 {sources.get(r.id)?.length ?? 0} 条
                </button>,
              ]
            : []),
          ...(actions
            ? [
                <div className="wo-row">
                  {canBatch ? (
                    <Link
                      className="underline"
                      to={'/batches/' + encodeURIComponent(r.fid)}
                    >
                      查看原批次
                    </Link>
                  ) : id === 'stock' ? (
                    <button
                      className="wo-btn sm"
                      onClick={() =>
                        run('配置', async () => {
                          const value = await decision.prompt(
                            '按当前组织、货主、仓库和物料单位单独设置，输入“默认”可取消覆盖。',
                            '安全量',
                            String(r.threshold ?? ''),
                          );
                          if (value == null) return;
                          if (
                            value !== '默认' &&
                            (!/^\d+(\.\d+)?$/.test(value) ||
                              !Number.isFinite(Number(value)))
                          )
                            throw new Error('请输入非负安全量');
                          await updateOffice((d) => {
                            if (value === '默认') delete d.safety[safetyKey(r)];
                            else d.safety[safetyKey(r)] = Number(value);
                          }, gen);
                          refresh?.();
                        })
                      }
                    >
                      设置安全量
                    </button>
                  ) : null}
                  <Link
                    className="wo-btn sm"
                    to="/work/todos"
                    state={{ scope, task: nextTask(r), due: r.due }}
                  >
                    建待办
                  </Link>
                </div>,
              ]
            : []),
          ...columns.map((k) => cells(r, k)),
        ]}
        onPage={
          demo
            ? undefined
            : (page) => (
                <>
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      run('导出', () =>
                        saveSheets('明细本页', [detailSheet(id, page, '本页')]),
                      )
                    }
                  >
                    本页 Excel
                  </button>
                  <button
                    className="wo-btn sm"
                    onClick={() =>
                      run('导出', () =>
                        saveSheets('筛选明细', [detailSheet(id, items)]),
                      )
                    }
                  >
                    筛选明细 Excel
                  </button>
                </>
              )
        }
      />
      <Notice>{error}</Notice>
      {(id === 'arrivals' || id === 'subcontract') && (
        <Chase
          rows={items.filter(
            (r) =>
              !!r.vendor &&
              r.balance != null &&
              r.balance > 0 &&
              r.stage !== '完工' &&
              r.status !== '数量待核对',
          )}
          demo={demo}
          canTrack={id === 'arrivals'}
        />
      )}
    </Card>
  );
}
export function Results({
  data,
  options,
  previous,
  refresh,
  compact = false,
  presentation = false,
}: {
  data: DataSet;
  options: InsightSettings;
  previous?: DataSet;
  refresh?: () => void;
  compact?: boolean;
  presentation?: boolean;
}) {
  const today = useBusinessDay(),
    view = useRef<HTMLDivElement>(null),
    { id } = data;
  const groups = useMemo(
    () => group(data.rows, (r) => dimensionKey(id, r)),
    [data.rows, id],
  );
  const [segment, switchSegment] = useState(''),
    [selection, set] = useState<{ plot: Plot; point: Point }[]>([]);
  const current = groups.has(segment) ? segment : groups.keys().next().value;
  const all = useMemo(
    () => (current ? groups.get(current)! : []),
    [groups, current],
  );
  const selected = selection.at(-1);
  const rows = selected?.point.rows ?? all;
  const base = useMemo(
    () => analyze({ ...data, rows: all }, options, today),
    [all, options, data, today],
  );
  const limited = useMemo(
    () => (rows === all ? base : analyze({ ...data, rows }, options, today)),
    [base, rows, all, options, data, today],
  );
  const compare = useMemo(() => {
    if (!previous || selected) return;
    const matching = previous.rows.filter(
      (r) => dimensionKey(id, r) === current,
    );
    if (!matching.length) return;
    return analyze({ ...previous, rows: matching }, options, today);
  }, [previous, selected, id, current, options, today]);
  const [expand, toggle] = useState(false);
  const display =
    compact && !expand ? limited.plots.slice(0, 2) : limited.plots;
  const title = insightTitle(options);
  if (!data.rows.length)
    return (
      <Card title={title}>
        {data.notes.map((t) => (
          <Notice tone="info" key={t}>
            {t}
          </Notice>
        ))}
        <p className="wo-empty">本次范围没有符合条件的记录。</p>
      </Card>
    );
  return (
    <div ref={view} className="wo-stack">
      <div className="wo-row spread">
        <div className="wo-row">
          <span className="wo-badge">
            {data.demo ? '虚构数据' : data.source}
          </span>
          <span className="wo-sub">
            {data.range.from} 至 {data.range.to} ·{' '}
            {new Date(data.at).toLocaleTimeString()}
          </span>
          <details>
            <summary className="wo-btn sm">
              {data.demo ? '示例口径' : data.notes.length ? '待核实' : '已读取'}{' '}
              · 指标依据
            </summary>
            <p className="wo-sub">
              {catalog[id].rule} · 来源 {catalog[id].source} · 本次{' '}
              {data.rows.length} 行，仅代表读取范围。{data.notes.join('、')}
            </p>
          </details>
          {groups.size > 1 ? (
            <select
              className="wo-field"
              aria-label="组织、币别或单位"
              value={current}
              onChange={(e) => {
                set([]);
                switchSegment(e.target.value);
              }}
            >
              {[...groups].map(([key, list]) => (
                <option key={key} value={key}>
                  {dimensionLabel(id, list[0])} · {list.length} 行
                </option>
              ))}
            </select>
          ) : (
            <span className="wo-sub">{dimensionLabel(id, all[0])}</span>
          )}
        </div>
        {!presentation && !data.demo && (
          <ExportView
            title={title}
            target={view}
            sheets={() => analysisSheets({ ...data, rows }, limited, options)}
          />
        )}
      </div>
      {groups.size > 1 && (
        <p className="wo-sub">
          共 {groups.size} 个独立分组，当前展示和导出仅限所选组织、币别及单位。
        </p>
      )}
      {previous && !selected && (
        <p className="wo-sub">
          比较期 {previous.range.from} 至 {previous.range.to} ·{' '}
          {compare ? '下方为较比较期的差额' : '该分组无可比数据'}{' '}
          {previous.notes.join(' · ')}
        </p>
      )}
      <div className="wo-kpis">
        {limited.metrics.map((m) => {
          const old = compare?.metrics.find(
            (n) => n.name === m.name && n.unit === m.unit,
          )?.value;
          const diff =
            m.value != null && old != null ? m.value - old : undefined;
          return (
            <div key={m.name} className="wo-kpi">
              <p className="wo-sub">{m.name}</p>
              <strong>{fmt(m.value, 2)}</strong> <small>{m.unit}</small>
              {m.hint && <p className="wo-sub">{m.hint}</p>}
              {diff != null && (
                <div className="wo-sub">
                  {diff > 0 ? '+' : ''}
                  {fmt(diff, 2)} {m.unit === '%' ? '个百分点' : m.unit}
                  {old && m.unit !== '%'
                    ? '（' + fmt((diff / Math.abs(old)) * 100, 1) + '%）'
                    : ''}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {selected && (
        <p className="wo-sub">
          当前指标依据选中的 {rows.length} 行重新计算，选中的图表保留原范围。
          {id === 'spend'
            ? '当前含税金额占选择前的 ' +
              fmt(
                ((limited.metrics[0].value ?? 0) * 100) /
                  (base.metrics[0].value || NaN),
                2,
              ) +
              '%。'
            : ''}
        </p>
      )}
      {limited.notes.length > 0 && (
        <Notice tone="info">{limited.notes.join(' · ')}</Notice>
      )}
      <div className="wo-row">
        <Filter size={14} />
        {!selected ? (
          <span className="wo-sub">选择图形查看相关明细，其他图表同步筛选</span>
        ) : (
          <>
            <button className="wo-btn sm" onClick={() => set([])}>
              全部
            </button>
            {selection.map(({ point }, i) => (
              <button
                key={i}
                className="wo-btn sm"
                onClick={() => set(selection.slice(0, i))}
              >
                {point.label.slice(0, 38)} ×
              </button>
            ))}
            {selected.point.detail && (
              <span className="wo-badge">{selected.point.detail}</span>
            )}
          </>
        )}
      </div>
      <div className="wo-plots">
        {display.map((plot, i) => {
          const prior = selection.find((n) => n.plot.name === plot.name);
          const shown = prior?.plot ?? plot;
          const wide = (p?: Plot) => p?.type === 'grid' || p?.type === 'days';
          const isolated =
            (!i || wide(display[i - 1])) &&
            (i === display.length - 1 || wide(display[i + 1]));
          return (
            <Card
              className={wide(plot) || isolated ? 'col-span-full' : ''}
              key={plot.name + i}
              title={plot.name}
              action={<span className="wo-sub">{plot.unit}</span>}
            >
              <PlotView
                plot={shown}
                selected={prior?.point}
                limit={options.limit}
                pick={(p) => {
                  const prev = prior
                    ? selection.slice(0, selection.indexOf(prior))
                    : selection;
                  set(
                    prior?.point === p
                      ? prev
                      : [...prev, { plot: shown, point: p }],
                  );
                }}
              />
            </Card>
          );
        })}
      </div>
      {compact && limited.plots.length > 2 && (
        <button className="wo-btn" onClick={() => toggle(!expand)}>
          {expand ? '收起' : '全部图表'}
          <ChevronDown size={14} />
        </button>
      )}
      {!presentation && (
        <Detail
          title={title}
          key={current + selection.map((s) => s.point.label).join()}
          data={{ ...data, rows }}
          refresh={refresh}
        />
      )}
    </div>
  );
}
export function Sample({ id }: { id: InsightSettings['id'] }) {
  const today = useBusinessDay(),
    sample = useMemo(() => sampleData(id, today), [id, today]);
  return (
    <div className="wo-demo">
      <Results key={id} data={sample} options={defaultSettings(id)} compact />
    </div>
  );
}
const thresholds = {
  prices: '涨价提示 %',
  returns: '复发次数',
  quality: '合格目标 %',
  spend: '单家占比 %',
  stock: '默认安全量',
};
export function SettingsFields({
  value,
  change,
}: {
  value: InsightSettings;
  change: (v: InsightSettings) => void;
}) {
  const id = value.id,
    { cadence } = catalog[id],
    future = cadence === 'future';
  const set = (v: Partial<InsightSettings>) => change({ ...value, ...v });
  const threshold = thresholds[id as keyof typeof thresholds];
  const local = id === 'claims' || id === 'batches';
  return (
    <div className="wo-filter">
      {!local && (
        <label className="wo-label">
          组织范围
          <select
            className="wo-field"
            value={value.scope ?? 'current'}
            onChange={(e) =>
              set({ scope: e.target.value as InsightSettings['scope'] })
            }
          >
            <option value="current">登录组织</option>
            <option value="all">权限内全部组织</option>
          </select>
        </label>
      )}
      {future ? (
        <>
          <label className="wo-label">
            时间范围
            <select
              className="wo-field"
              value={
                value.period === 'custom'
                  ? 'custom'
                  : value.basis === 'overdue'
                    ? 'overdue'
                    : value.offset === 1
                      ? 'tomorrow'
                      : String(value.days ?? 7)
              }
              onChange={(e) => {
                const v = e.target.value;
                set({
                  period: v === 'custom' ? 'custom' : undefined,
                  offset: v === 'tomorrow' ? 1 : 0,
                  days: ['tomorrow', 'custom', 'overdue'].includes(v)
                    ? 1
                    : Number(v),
                  basis: v === 'overdue' ? 'overdue' : 'pending',
                });
              }}
            >
              <option value="1">今天</option>
              <option value="tomorrow">明天</option>
              {Array.from(
                new Set([
                  7,
                  14,
                  30,
                  60,
                  90,
                  ...(value.days && value.days > 1 ? [value.days] : []),
                ]),
              )
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    未来 {n} 天
                  </option>
                ))}
              <option value="overdue">仅逾期</option>
              <option value="custom">自选日期</option>
            </select>
          </label>
          {value.period !== 'custom' &&
            value.basis !== 'overdue' &&
            value.offset !== 1 && (
              <label className="wo-btn">
                <input
                  type="checkbox"
                  checked={value.basis === 'all'}
                  onChange={(e) =>
                    set({ basis: e.target.checked ? 'all' : 'pending' })
                  }
                />
                包含历史逾期
              </label>
            )}
        </>
      ) : (
        cadence !== 'live' && (
          <label className="wo-label">
            统计范围
            <select
              className="wo-field"
              value={value.period ?? 'half'}
              onChange={(e) =>
                set({ period: e.target.value as InsightSettings['period'] })
              }
            >
              {periods
                .filter(
                  (p) => cadence !== 'month' || !['today', 'week'].includes(p),
                )
                .map((p) => (
                  <option key={p} value={p}>
                    {periodNames[p]}
                  </option>
                ))}
            </select>
          </label>
        )
      )}
      {value.period === 'custom' &&
        (['start', 'end'] as const).map((k) => (
          <label className="wo-label" key={k}>
            {k === 'start' ? '开始' : '截止'}
            <input
              className="wo-field"
              type="date"
              value={value[k] ?? ''}
              onChange={(e) => set({ [k]: e.target.value })}
            />
          </label>
        ))}
      {threshold && (
        <label className="wo-label">
          {threshold}
          <input
            className="wo-field"
            type="number"
            min={id === 'returns' ? 2 : 0}
            max={id === 'quality' || id === 'spend' ? 100 : undefined}
            step={id === 'returns' ? 1 : 'any'}
            value={value.threshold ?? ''}
            placeholder={id === 'stock' ? '按来源' : '默认'}
            onChange={(e) =>
              set({
                threshold:
                  e.target.value === '' ? undefined : e.target.valueAsNumber,
              })
            }
          />
        </label>
      )}
      {id === 'stock' && (
        <label className="wo-label">
          缺口计算
          <select
            className="wo-field"
            value={value.basis === 'book' ? 'book' : 'verified'}
            onChange={(e) =>
              set({ basis: e.target.value === 'book' ? 'book' : undefined })
            }
          >
            <option value="verified">核对通过的系统可用量</option>
            <option value="book">按账面减预留试算</option>
          </select>
        </label>
      )}
      {id === 'prices' && (
        <>
          <label className="wo-label">
            比较方式
            <select
              className="wo-field"
              value={value.basis === 'impact' ? 'impact' : 'change'}
              onChange={(e) =>
                set({
                  basis: e.target.value === 'impact' ? 'impact' : 'change',
                })
              }
            >
              <option value="change">按涨幅</option>
              <option value="impact">按价差贡献</option>
            </select>
          </label>
          <label className="wo-btn">
            <input
              type="checkbox"
              checked={!!value.strictlyAbove}
              onChange={(e) => set({ strictlyAbove: e.target.checked })}
            />
            不含阈值本身
          </label>
        </>
      )}
      {['arrivals', 'spend', 'prices', 'variance'].includes(id) && (
        <label className="wo-label">
          采购员
          <input
            className="wo-field"
            placeholder="姓名全称"
            value={value.buyer ?? ''}
            onChange={(e) => set({ buyer: e.target.value })}
          />
        </label>
      )}
      <SearchBox
        value={value.text ?? ''}
        onChange={(text) => set({ text })}
        placeholder="单号、供方、物料、状态"
      />
    </div>
  );
}
export function InsightBoard({
  initial,
  save,
  auto = 0,
  onLoad,
  locked = false,
}: {
  initial: InsightSettings;
  save?: (o: InsightSettings) => void;
  auto?: number;
  onLoad?: (d: DataSet) => void;
  locked?: boolean;
}) {
  const [draft, set] = useState(initial),
    [options, apply] = useState(initial),
    [attempt, retry] = useState(0);
  const [compare, choose] = useState(''),
    [value, update] = useState<{
      key: string;
      data?: DataSet;
      prev?: DataSet;
      error?: string;
    }>();
  const today = useBusinessDay(),
    scope = useKingdeeStore(connectionKey),
    online = useKingdeeStore((s) => !!s.sessionId),
    ready = useOffice((s) => s.ready);
  const callback = useRef(onLoad);
  callback.current = onLoad;
  const { id } = initial,
    info = catalog[id],
    key = JSON.stringify([scope, today, attempt, options, compare]);
  const current = value?.key === key ? value : undefined;
  const dirty = JSON.stringify(options) !== JSON.stringify(draft);
  const busy = online && ready && !current;
  const reload = () => retry((v) => v + 1);
  useEffect(() => {
    if (!online || !ready) return;
    const c = new AbortController();
    async function query() {
      const data = await readData(options, c.signal, { today });
      const prev = compare
        ? await readData(options, c.signal, {
            today,
            range: previousRange(rangeFor(options, today), compare === 'year'),
          })
        : undefined;
      if (!c.signal.aborted) {
        update({ key, data, prev });
        callback.current?.(data);
        void updateOffice((d) => {
          d.updated[id] = new Date().toISOString();
        }).catch(() => {});
      }
    }
    void query().catch((e) => {
      if (!c.signal.aborted) update({ key, error: message(e) });
    });
    return () => c.abort();
  }, [scope, today, key, options, compare, online, ready, id]);
  useEffect(() => {
    if (auto < 1 || busy) return;
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, auto * 1000);
    return () => clearInterval(timer);
  }, [auto, busy]);
  return (
    <div className="wo-stack">
      {!locked && (
        <Card
          title={insightTitle(options)}
          sub={info.rule}
          action={<BarChart3 size={20} className="text-[var(--metric)]" />}
        >
          <form
            className="wo-stack"
            onSubmit={(e) => {
              e.preventDefault();
              apply(draft);
              reload();
            }}
          >
            <SettingsFields value={draft} change={set} />
            <div className="wo-row">
              <button
                type="submit"
                className="wo-btn primary"
                disabled={!online || !ready}
              >
                应用筛选
              </button>
              {save && (
                <button
                  type="button"
                  className="wo-btn"
                  disabled={dirty || !current?.data}
                  onClick={() => save(options)}
                >
                  保存默认条件
                </button>
              )}
              <button
                type="button"
                className="wo-btn"
                onClick={() => set(defaultSettings(id))}
              >
                重置
              </button>
              {['past', 'month'].includes(info.cadence) && (
                <select
                  className="wo-field"
                  aria-label="比较时段"
                  value={compare}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">不比较</option>
                  <option value="prev">环比</option>
                  <option value="year">同比</option>
                </select>
              )}
              {dirty && <span className="wo-sub">条件尚未应用</span>}
            </div>
          </form>
        </Card>
      )}
      {!online ? (
        <Notice tone="info">
          请连接金蝶查看当前账号的数据，可在模板中心查看虚构示例。
        </Notice>
      ) : !ready ? (
        <Notice tone="info">正在读取本机配置…</Notice>
      ) : busy ? (
        <div className="wo-empty">正在核对来源与分录…</div>
      ) : current?.error ? (
        <>
          <Notice>{current.error}</Notice>
          <PollControl busy={false} onRefresh={reload} />
        </>
      ) : current?.data ? (
        <Results
          key={key}
          data={current.data}
          options={options}
          previous={current.prev}
          refresh={reload}
        />
      ) : null}
      {!locked && <MappingPanel id={id} onSaved={reload} />}
    </div>
  );
}
