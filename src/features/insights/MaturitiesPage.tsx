import { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, ChevronRight, Square } from 'lucide-react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import {
  Card,
  ExportView,
  Notice,
  Page,
  SearchBox,
  Table,
} from '../office/Common';
import { useOffice } from '../office/book';
import { useAction } from '../office/useAction';
import { move } from './dates';
import { fmt, vendorLabel } from './lines';
import {
  intervals,
  loadMaturities,
  maturitySheets,
  planTotal,
  sideTitle,
  type Granularity,
  type Maturities,
  type PlanGroup,
} from './maturities';

const periodNames = { day: '按日', week: '按周', month: '按月' };
function Comparison({ data, active }: { data: Maturities; active: PlanGroup }) {
  const [grain, setGrain] = useState<Granularity>('day'),
    [focus, select] = useState(''),
    [text, search] = useState(''),
    [issue, filter] = useState(false);
  const target = useRef<HTMLDivElement>(null),
    details = useRef<HTMLElement>(null);
  const periods = useMemo(
    () => intervals(active, data, grain),
    [active, data, grain],
  );
  const inPeriod = useMemo(
    () => active.lines.filter((r) => r.due >= data.range.from),
    [active, data],
  );
  const summary = useMemo(() => planTotal(inPeriod), [inPeriod]);
  const selected = periods.find((s) => s.label === focus);
  const high = periods.reduce(
    (max, r) => Math.max(max, r.income, r.expense),
    0,
  );
  const source = selected?.rows ?? active.lines;
  const detail = useMemo(() => {
    const q = text.trim().toLowerCase();
    return source.filter(
      (r) =>
        (!issue || r.issue) &&
        [vendorLabel(r), r.bill, r.entry, r.due, sideTitle[r.side]].some((v) =>
          v.toLowerCase().includes(q),
        ),
    );
  }, [source, issue, text]);
  const heading =
    (data.demo ? '虚构演示 · ' : '') +
    '收付对照 · ' +
    active.currency +
    ' · ' +
    data.range.from +
    ' 至 ' +
    data.range.to;
  function drill(label: string) {
    select(label);
    filter(false);
    search('');
  }
  const issues = active.lines.filter((r) => r.issue).length;
  return (
    <div className="wo-stack" ref={target}>
      <Card
        title={heading}
        sub={
          '结算组织 ' +
          active.org +
          ' · 业务日 ' +
          data.today +
          ' · ' +
          new Date(data.at).toLocaleTimeString() +
          ' 查询。Excel 导出当前组织与币别的全部期间和分期明细。'
        }
        action={
          <ExportView
            title={heading}
            target={target}
            sheets={() => maturitySheets(active, data, grain)}
          />
        }
      >
        <div className="wo-kpis">
          {[
            ['期间应收', fmt(summary.income, 6)],
            ['期间应付', fmt(summary.expense, 6)],
            ['计划差额', fmt(summary.delta, 6)],
            ['期间分期', inPeriod.length + ' 行'],
          ].map(([name, value]) => (
            <div className="wo-kpi" key={name}>
              <p className="wo-sub">{name}</p>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        {data.arrears && (
          <p className="wo-sub mt-3">
            历史逾期在下表单列，上方数字仅汇总所选期间。
          </p>
        )}
        {issues > 0 && (
          <Notice tone="info">
            {issues}{' '}
            行无法核对分期金额。应收和应付仍显示来源未核销额，受影响的时间段暂停计算差额。
          </Notice>
        )}
        <div className="wo-row spread my-4">
          <div className="wo-row">
            {(Object.keys(periodNames) as Granularity[]).map((k) => (
              <button
                className="wo-btn sm"
                aria-pressed={grain === k}
                key={k}
                onClick={() => {
                  setGrain(k);
                  drill('');
                }}
              >
                {periodNames[k]}
              </button>
            ))}
          </div>
          <span className="wo-sub">
            上条应收 · 下条应付 · 仅显示有分期的时段
          </span>
        </div>
        <Table
          key={grain}
          items={periods}
          columns={[
            '到期日',
            '金额对照',
            '应收',
            '应付',
            '差额',
            '核对',
            '分期明细',
          ]}
          size={10}
          render={(row) => [
            <strong>{row.label}</strong>,
            <div className="wo-cash-bars" aria-hidden="true">
              <i style={{ width: (100 * row.income) / high + '%' }} />
              <i style={{ width: (100 * row.expense) / high + '%' }} />
            </div>,
            fmt(row.income, 6),
            fmt(row.expense, 6),
            <span
              style={{
                color:
                  (row.delta ?? 0) < 0 ? 'var(--wo-danger)' : 'var(--wo-mark)',
              }}
            >
              {fmt(row.delta, 6)}
            </span>,
            row.issues ? row.issues + ' 行待核对' : '相符',
            <button
              className="wo-btn sm"
              aria-pressed={focus === row.label}
              aria-label={'查看 ' + row.label + ' 的分期明细'}
              onClick={() => {
                drill(focus === row.label ? '' : row.label);
                requestAnimationFrame(() => {
                  details.current?.focus({ preventScroll: true });
                  details.current?.scrollIntoView?.({ block: 'start' });
                });
              }}
            >
              {row.rows.length} 行<ChevronRight size={13} />
            </button>,
          ]}
        />
      </Card>
      <Card
        anchor={details}
        title={
          '分期明细 · ' +
          (selected?.label || '全部日期') +
          ' · ' +
          detail.length +
          ' 行'
        }
        sub="按分期到期日归组，表头日期仅供核对。分期应收或应付减已核销，对照来源的未核销余额。"
        action={
          <div className="wo-row">
            <SearchBox
              value={text}
              onChange={search}
              placeholder="搜单号、单位、应收或应付"
            />
            <label className="wo-btn sm">
              <input
                type="checkbox"
                checked={issue}
                onChange={(e) => filter(e.target.checked)}
              />
              仅看待核对
            </label>
            {(focus || text || issue) && (
              <button className="wo-btn sm" onClick={() => drill('')}>
                清除筛选
              </button>
            )}
          </div>
        }
      >
        <Table
          key={[grain, focus, issue, text].join('/')}
          items={detail}
          columns={[
            '方向',
            '分期到期',
            '表头到期',
            '往来单位',
            '单据编号',
            '分期金额',
            '已核销',
            '未核销',
            '核对结果',
            '分录内码',
          ]}
          render={(r) => [
            sideTitle[r.side],
            r.due,
            <span
              className={
                r.billDue && r.billDue !== r.due ? 'font-semibold' : ''
              }
            >
              {r.billDue || '—'}
            </span>,
            vendorLabel(r),
            r.bill,
            fmt(r.scheduled, 6),
            fmt(r.settled, 6),
            fmt(r.amount, 6),
            r.issue || '相符',
            r.entry,
          ]}
        />
      </Card>
    </div>
  );
}

export default function MaturitiesPage() {
  const today = useBusinessDay();
  const ready = useOffice((s) => s.ready);
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const [from, start] = useState(today),
    [to, end] = useState(move(today, 29)),
    [arrears, include] = useState(false);
  const [data, set] = useState<Maturities>(),
    [chosen, choose] = useState('');
  const ctl = useRef<AbortController | undefined>(undefined),
    { busy, run, error, setError } = useAction();
  useEffect(() => () => ctl.current?.abort(), []);
  function reset() {
    set(undefined);
    choose('');
    setError('');
  }
  function load(demo: boolean) {
    return run('查询', async () => {
      const c = new AbortController();
      ctl.current = c;
      reset();
      try {
        const result = await loadMaturities(
          { from, to },
          today,
          from === today && arrears,
          demo,
          c.signal,
        );
        if (!c.signal.aborted) set(result);
      } catch (e) {
        if (!c.signal.aborted) throw e;
      } finally {
        ctl.current = undefined;
      }
    });
  }
  const active = data?.groups.find((g) => g.id === chosen) ?? data?.groups[0];
  return (
    <Page
      title="收付对照"
      sub="按结算组织、币别和分期到期日并排查看应收与应付。只读取两边的正数未核销金额。"
      action={
        <div className="wo-row">
          <Link className="wo-btn" to="/work/insight/receivable">
            应收日历
          </Link>
          <Link className="wo-btn" to="/work/insight/payable">
            应付日历
          </Link>
        </div>
      }
    >
      <Card
        title="到期范围"
        sub="计划差额为应收减应付，不含资金余额、负项、未入账款项和到账时间差。任何一边查询失败都会停止对照。"
      >
        <fieldset disabled={!!busy} className="wo-stack">
          <div className="wo-row">
            {[7, 30, 90].map((d) => (
              <button
                className="wo-btn sm"
                key={d}
                aria-pressed={from === today && to === move(today, d - 1)}
                onClick={() => {
                  reset();
                  start(today);
                  end(move(today, d - 1));
                }}
              >
                未来 {d} 天
              </button>
            ))}
            <label className="wo-btn sm">
              <input
                disabled={from !== today}
                type="checkbox"
                checked={from === today && arrears}
                onChange={(e) => {
                  reset();
                  include(e.target.checked);
                }}
              />
              单列历史逾期
            </label>
          </div>
          <div className="wo-row">
            <label className="wo-label">
              起始日期
              <input
                className="wo-field"
                type="date"
                value={from}
                onChange={(e) => {
                  reset();
                  start(e.target.value);
                  include(false);
                }}
              />
            </label>
            <label className="wo-label">
              结束日期
              <input
                className="wo-field"
                type="date"
                value={to}
                onChange={(e) => {
                  reset();
                  end(e.target.value);
                }}
              />
            </label>
            <button
              className="wo-btn primary"
              disabled={!online || !ready}
              onClick={() => load(false)}
            >
              <CalendarRange size={16} />
              只读查询收付计划
            </button>
            <button className="wo-btn" onClick={() => load(true)}>
              查看虚构示例
            </button>
          </div>
        </fieldset>
        {!!busy && (
          <button className="wo-btn mt-3" onClick={() => ctl.current?.abort()}>
            <Square size={14} />
            停止查询
          </button>
        )}
        <Notice>{error}</Notice>
      </Card>
      {data && (
        <>
          {data.demo && (
            <Notice tone="info">
              虚构演示 · 未查询金蝶。切换币别可以查看不同的分期示例。
            </Notice>
          )}
          {data.today !== today && (
            <Notice tone="info">业务日已经切换，请重新选择期间后查询。</Notice>
          )}
          {data.warnings.map((s, i) => (
            <Notice key={i} tone="info">
              {s}
            </Notice>
          ))}
          {active ? (
            <>
              <div className="wo-row">
                {data.groups.map((g) => (
                  <button
                    className="wo-btn"
                    key={g.id}
                    aria-pressed={g.id === active.id}
                    onClick={() => choose(g.id)}
                  >
                    {g.org} · {g.currency}
                  </button>
                ))}
              </div>
              <Comparison key={active.id} data={data} active={active} />
            </>
          ) : (
            <Notice tone="info">所选范围内没有正的未核销分期。</Notice>
          )}
        </>
      )}
    </Page>
  );
}
