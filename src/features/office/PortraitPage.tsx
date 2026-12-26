import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { addMonths, iso, type Range } from '../insights/dates';
import { catalog, defaultSettings, type Subject } from '../insights/registry';
import {
  type DataSet,
  type Line,
  key,
  group,
  fmt,
  sum,
  itemLabel,
  vendorLabel,
  distinct,
  bills,
} from '../insights/lines';
import { readData } from '../insights/read';
import { detailSheet } from '../insights/sheets';
import { Results } from '../insights/InsightBoard';
import { PlotView } from '../insights/Plots';
import type { Point } from '../insights/stats';
import { useAction } from './useAction';
import { Card, Page, Notice, ExportView, Table } from './Common';
import { useLookup } from './useLookup';
import { supplierScores } from './supplierMetrics';
const names = {
  supplier: '供应商画像',
  material: '物料画像',
  price: '历史价格',
};
type Mode = keyof typeof names;
const byPrice = (r: Line) => key(r.org, r.item, r.spec, r.unit, r.currency);
const weighted = (rows: Line[]) =>
  sum(rows, (r) => r.amount!) / sum(rows, (r) => r.qty!);
function PriceHistory({ data }: { data: DataSet }) {
  const { link } = useLookup(),
    ref = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => group(data.rows, byPrice), [data]);
  const [id, set] = useState(''),
    [vendor, supplier] = useState(''),
    [point, pick] = useState<Point>();
  const current = groups.has(id) ? id : groups.keys().next().value;
  const all = current ? groups.get(current)! : [];
  const vendors = group(all, (r) => r.vendor ?? '');
  const rows = vendors.get(vendor) ?? all;
  const points = useMemo(
    () =>
      [...group(rows, (r) => r.date.slice(0, 7))]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([label, items]) => ({
          label,
          rows: items,
          value: weighted(items),
          detail: bills(items) + ' 单',
        })),
    [rows],
  );
  const selected = point?.rows ?? rows,
    sorted = selected.slice().sort((a, b) => b.date.localeCompare(a.date));
  if (!all.length)
    return <Notice tone="info">所选时间内没有可用的成交价格。</Notice>;
  const recent = sorted.filter((r) => r.date === sorted[0]?.date);
  const prices = sorted.map((r) => r.price!);
  const stats = [
    ['最近成交日加权价', weighted(recent)],
    ['所选范围加权价', weighted(selected)],
    ['最低单价', prices.reduce((m, v) => Math.min(m, v), Infinity)],
    ['最高单价', prices.reduce((m, v) => Math.max(m, v), -Infinity)],
  ];
  const ranks = [...group(sorted, (r) => r.vendor ?? '')]
    .map(([, items]) => ({
      r: items[0],
      price: weighted(items),
      qty: sum(items, (r) => r.qty!),
      bills: bills(items),
    }))
    .sort((a, b) => a.price - b.price);
  return (
    <section className="wo-stack" ref={ref}>
      <Card
        title="含税采购单价"
        sub={
          '同组织、物料、规格、单位和币别。合计含税金额 ÷ 采购数量。最近成交日 ' +
          recent[0].date
        }
        action={
          <ExportView
            title={'历史价格-' + all[0].item}
            target={ref}
            sheets={() => [
              {
                name: '价格摘要',
                rows: [['范围', itemLabel(all[0]), all[0].currency], ...stats],
              },
              detailSheet('prices', sorted),
            ]}
          />
        }
      >
        <div className="wo-row mb-3">
          <select
            className="wo-field"
            aria-label="物料口径"
            value={current}
            onChange={(e) => {
              set(e.target.value);
              supplier('');
              pick(undefined);
            }}
          >
            {[...groups].map(([k, v]) => (
              <option key={k} value={k}>
                {itemLabel(v[0])} / {v[0].currency} · {v.length} 行
              </option>
            ))}
          </select>
          <select
            className="wo-field"
            aria-label="供应商筛选"
            value={vendor}
            onChange={(e) => {
              supplier(e.target.value);
              pick(undefined);
            }}
          >
            <option value="">全部供应商</option>
            {[...vendors].map(([k, v]) => (
              <option value={k} key={k}>
                {vendorLabel(v[0])}
              </option>
            ))}
          </select>
          {point && (
            <button className="wo-btn" onClick={() => pick(undefined)}>
              {point.label} ×
            </button>
          )}
        </div>
        <div className="wo-kpis">
          {stats.map(([label, value]) => (
            <div className="wo-kpi" key={label}>
              <div className="wo-sub">{label}</div>
              <strong>{fmt(Number(value), 6)}</strong>{' '}
              <small>{all[0].currency}</small>
            </div>
          ))}
        </div>
        <PlotView
          plot={{
            type: 'line',
            name: '逐月含税加权均价',
            points,
            unit: all[0].currency ?? '',
          }}
          selected={point}
          pick={(v) => pick(v === point ? undefined : v)}
        />
      </Card>
      <Card title="供方对比">
        <Table
          items={ranks}
          columns={[
            '供应商',
            '成交单数',
            '采购量',
            '单位',
            '含税加权均价',
            '最近成交',
          ]}
          render={(v) => [
            <Link
              className="underline"
              to="/work/supplier"
              state={link(v.r.vendor!)}
            >
              {vendorLabel(v.r)}
            </Link>,
            v.bills,
            fmt(v.qty),
            v.r.unit,
            fmt(v.price, 6),
            v.r.date,
          ]}
        />
      </Card>
      <Card title="采购分录" sub="点击单号进入追踪">
        <Table
          items={sorted}
          columns={[
            '订单',
            '日期',
            '物料',
            '规格',
            '供应商',
            '数量',
            '含税单价',
            '含税金额',
            '币别',
            '采购员',
          ]}
          render={(r) => [
            <Link
              className="underline"
              state={link(r.bill)}
              to="/work/trace/purchase"
            >
              {r.bill}
            </Link>,
            r.date,
            r.itemName,
            r.spec,
            vendorLabel(r),
            fmt(r.qty),
            fmt(r.price, 6),
            fmt(r.amount, 2),
            r.currency,
            r.buyer,
          ]}
        />
      </Card>
    </section>
  );
}
type History = { rows: Line[]; range: Range; at: number; notes: string[] };
function Summary({
  data,
  mode,
  range,
}: {
  data: Line[];
  mode: Mode;
  range: Range;
}) {
  const { link, start } = useLookup(),
    r = data[0],
    supplier = mode === 'supplier';
  const [more, load] = useState<DataSet>(),
    [score, rate] = useState<Awaited<ReturnType<typeof supplierScores>>>();
  const { run, busy, error } = useAction();
  const item = supplier ? r.vendor! : r.item!,
    label = supplier ? vendorLabel(r) : itemLabel(r);
  const analysis = score?.byCode.get(item);
  const actions: Subject[] = [
    'arrivals',
    'variance',
    'returns',
    'quality',
    ...(!supplier ? ['stock' as const] : []),
  ];
  const perCurrency = [...group(data, (v) => v.currency!)].map(
    ([currency, lines]) => [
      currency,
      fmt(
        sum(lines, (v) => v.amount!),
        2,
      ),
    ],
  );
  const partners = [...group(data, (v) => (supplier ? v.item! : v.vendor!))]
    .map(([code, items]) => ({ code, items, r: items[0] }))
    .sort((a, b) => b.items.length - a.items.length);
  return (
    <>
      <Card
        title={label}
        sub={range.from + ' 至 ' + range.to + ' · 采购订单 · 组织 ' + r.org}
        action={
          <Link
            to={supplier ? '/analysis/supplier' : '/work/price'}
            state={link(item)}
            className="wo-btn"
          >
            {supplier ? '查看供应商评价' : '查看历史价格'}
          </Link>
        }
      >
        <div className="wo-kpis">
          {[
            ['采购单', bills(data)],
            [supplier ? '采购物料' : '供应商', partners.length],
            ['采购分录', data.length],
            ...perCurrency.map(([c, v]) => ['含税金额 · ' + c, v]),
          ].map(([n, v]) => (
            <div key={n} className="wo-kpi">
              <p className="wo-sub">{n}</p>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="wo-row mt-4">
          {supplier && (
            <button
              className="wo-btn"
              disabled={!!busy}
              onClick={() =>
                run('履约', async () => {
                  rate(await supplierScores(start()));
                })
              }
            >
              近半年履约评价
            </button>
          )}
          {actions.map((id) => (
            <button
              key={id}
              aria-pressed={more?.id === id}
              className="wo-btn"
              disabled={!!busy}
              onClick={() =>
                run(id, async () => {
                  load(undefined);
                  const o = defaultSettings(id);
                  if (id === 'arrivals') {
                    o.basis = 'all';
                    o.days = 30;
                  }
                  load(
                    await readData(o, start(), {
                      range:
                        id === 'arrivals' || id === 'stock' ? undefined : range,
                      lookup: {
                        by: supplier ? 'vendor' : 'item',
                        value: item,
                        exact: true,
                      },
                    }),
                  );
                })
              }
            >
              {id === 'arrivals' ? '逾期与未来 30 天待收' : catalog[id].name}
            </button>
          ))}
          {busy && <span className="wo-sub">读取中…</span>}
        </div>
        <Notice>{error}</Notice>
        {score && (
          <>
            <Notice tone="info">{score.notices.join(' · ')}</Notice>
            {analysis ? (
              <div className="wo-kpis mt-3">
                {[
                  [
                    '入库及时率',
                    analysis.timeliness == null
                      ? '—'
                      : fmt(100 * analysis.timeliness, 2) + '%',
                  ],
                  [
                    '检验合格率',
                    analysis.quality == null
                      ? '—'
                      : fmt(100 * analysis.quality, 2) + '%',
                  ],
                  ['交货天数', fmt(analysis.deliveryDays, 1)],
                  [
                    '参考评级',
                    analysis.rating ?? analysis.withheld.join(' · '),
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="wo-kpi">
                    <p className="wo-sub">{k}</p>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <Notice tone="info">当前编码没有唯一、可匹配的评分记录。</Notice>
            )}
          </>
        )}
      </Card>
      {more && (
        <>
          <h2 className="wo-h2">
            {more.id === 'arrivals'
              ? '逾期与未来 30 天待收'
              : catalog[more.id].name}
          </h2>
          <Results
            key={more.at}
            data={more}
            options={
              more.id === 'arrivals'
                ? { id: 'arrivals', basis: 'all', days: 30 }
                : defaultSettings(more.id)
            }
          />
        </>
      )}
      <Card title={supplier ? '采购物料分布' : '合作供应商'}>
        <Table
          items={partners}
          columns={[
            supplier ? '物料' : '供应商',
            '订单',
            '分录',
            '最近采购',
            '采购员',
          ]}
          render={(v) => [
            <Link
              className="underline"
              state={link(v.code)}
              to={supplier ? '/work/material' : '/work/supplier'}
            >
              {supplier
                ? [v.r.itemName, v.r.item].join(' · ')
                : vendorLabel(v.r)}
            </Link>,
            bills(v.items),
            v.items.length,
            v.r.date,
            distinct(v.items, (l) => l.buyer),
          ]}
        />
      </Card>
    </>
  );
}
export default function PortraitPage({ tool }: { tool: string }) {
  const mode = tool as Mode,
    supplier = mode === 'supplier',
    today = useBusinessDay();
  const [range, set] = useState({
      from: addMonths(today.slice(0, 7) + '-01', -5),
      to: today,
    }),
    [code, pick] = useState('');
  const { query, change, exact, start } = useLookup(),
    { run, busy, error } = useAction();
  const [result, put] = useState<History>();
  const list = useMemo(
    () =>
      group(result?.rows ?? [], (r) => (supplier ? r.vendor : r.item) ?? ''),
    [result, supplier],
  );
  const current = list.has(code) ? code : list.keys().next().value;
  const rows = current ? list.get(current) : undefined;
  return (
    <Page
      title={names[mode]}
      sub="使用当前组织已审核、未作废的采购订单。按编码区分同名记录。"
      action={
        <Link to="/work/find" className="wo-btn">
          基础资料检索
        </Link>
      }
    >
      <Card>
        <form
          className="wo-filter"
          onSubmit={(e) => {
            e.preventDefault();
            void run('查询', async () => {
              put(undefined);
              pick('');
              if (iso(range.from) > iso(range.to))
                throw new Error('起始日期须早于或等于截止日期');
              const data = await readData(
                defaultSettings(mode === 'price' ? 'prices' : 'spend'),
                start(),
                {
                  range,
                  lookup: {
                    by: supplier ? 'vendor' : 'item',
                    value: query,
                    exact,
                  },
                },
              );
              put({
                ...data,
                rows: data.rows
                  .slice()
                  .sort((a, b) => b.date.localeCompare(a.date)),
              });
            });
          }}
        >
          <label className="wo-label flex-1">
            {supplier ? '供应商' : '物料'}
            {exact ? '编码 · 精确匹配' : '编码或名称'}
            <input
              type="search"
              className="wo-field"
              value={query}
              maxLength={100}
              disabled={!!busy}
              onChange={(e) => {
                change(e.target.value);
                put(undefined);
              }}
            />
          </label>
          {(['from', 'to'] as const).map((k) => (
            <label key={k} className="wo-label">
              {k === 'from' ? '下单开始日' : '截止日'}
              <input
                type="date"
                className="wo-field"
                disabled={!!busy}
                value={range[k]}
                onChange={(e) => {
                  set({ ...range, [k]: e.target.value });
                  put(undefined);
                }}
              />
            </label>
          ))}
          <button className="wo-btn primary" disabled={!!busy || !query.trim()}>
            {busy ? '正在读取…' : '查询'}
          </button>
        </form>
        <Notice>{error}</Notice>
      </Card>
      {result && (
        <>
          <Notice tone="info">{result.notes.join(' · ')}</Notice>
          {list.size > 1 && (
            <select
              value={current}
              className="wo-field"
              aria-label="选择查询结果"
              onChange={(e) => pick(e.target.value)}
            >
              {[...list].map(([k, v]) => (
                <option key={k} value={k}>
                  {supplier ? vendorLabel(v[0]) : itemLabel(v[0])} · {v.length}{' '}
                  行
                </option>
              ))}
            </select>
          )}
          {rows ? (
            <div className="wo-stack" key={current + ':' + result.at}>
              {mode !== 'price' && (
                <Summary data={rows} mode={mode} range={result.range} />
              )}
              {mode === 'price' || !supplier ? (
                <PriceHistory
                  data={{
                    ...result,
                    source: '采购订单',
                    id: 'prices',
                    rows: rows
                      .filter((r) => r.qty! > 0 && r.amount! > 0)
                      .map((r) => ({ ...r, price: r.amount! / r.qty! })),
                  }}
                />
              ) : (
                <Results
                  data={{ ...result, rows, source: '采购订单', id: 'spend' }}
                  options={defaultSettings('spend')}
                />
              )}
            </div>
          ) : (
            <Card>
              <p className="wo-empty">当前组织和日期内没有匹配的采购记录。</p>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
