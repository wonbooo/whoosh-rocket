import BusinessBrief from '../scenarios/BusinessBrief';
import { useMemo, useState } from 'react';
import { ShareButton } from './ShareButton';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Bell, CalendarDays } from 'lucide-react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { addMonths, move } from '../insights/dates';
import { useAction } from './useAction';
import { Card, Notice, Page, SearchBox, Table, PollControl } from './Common';
import { useOffice, editOffice, type Office, updateOffice } from './book';
import {
  marks,
  refreshInbox,
  stopInbox,
  useInbox,
  calendarText,
  type Alarm,
} from './inbox';
import { textFile, saveSheets } from './files';
import { useEvents } from './useEvents';
import { useMinute } from './useMinute';
export function SyncStatus() {
  const { busy, errors, at, localOnly, notice } = useInbox();
  return (
    <div className="wo-stack">
      <div className="wo-row spread">
        <span className="wo-sub">
          {at
            ? (localOnly ? '仅本机 · ' : '最近扫描 · ') +
              new Date(at).toLocaleString()
            : '未扫描金蝶来源'}{' '}
          · 手动扫描含历史待交和近 6
          个月采购、退料、检验、售后，本机批次按本年。
        </span>
        <div className="wo-row">
          {busy && (
            <button className="wo-btn" onClick={stopInbox}>
              取消扫描
            </button>
          )}
          <PollControl busy={busy} onRefresh={() => void refreshInbox()} />
        </div>
      </div>
      {errors.length > 0 && (
        <details className="wo-sub">
          <summary className="wo-warn">
            有 {errors.length} 项需核对，当前结果不完整
          </summary>
          {errors.map((s, i) => (
            <div key={i}>{s}</div>
          ))}
        </details>
      )}
      <Notice>{notice}</Notice>
    </div>
  );
}
function Preferences() {
  const prefs = useOffice((s) => s.book.prefs),
    [draft, set] = useState(prefs),
    { run, busy, error } = useAction();
  const fields = {
    days: '提前预警天数',
    grace: '宽限天数',
    price: '涨价 %',
    quality: '合格目标 %',
    repeats: '复发单数',
    concentration: '集中度 %',
    claimsDays: '客诉未结天数',
    refreshMinutes: '自动扫描间隔（分钟，0 关闭）',
  };
  return (
    <details className="wo-card">
      <summary>预警规则与通知渠道</summary>
      <form
        className="wo-stack mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            '保存',
            async () => {
              if (draft.refreshMinutes > 0 && draft.refreshMinutes < 5)
                throw new Error('自动扫描最短间隔为 5 分钟');
              await updateOffice((d) => {
                d.prefs = draft;
              });
            },
            '预警规则已保存，下次扫描生效',
          );
        }}
      >
        <div className="wo-filter">
          {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
            <label key={k} className="wo-label">
              {fields[k]}
              <input
                className="wo-field"
                type="number"
                required
                min={0}
                value={Number.isFinite(draft[k]) ? draft[k] : ''}
                step={
                  ['price', 'quality', 'concentration'].includes(k) ? 'any' : 1
                }
                onChange={(e) => set({ ...draft, [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
        <div className="wo-row">
          {(
            [
              ['onStart', '登录后扫描金蝶'],
              ['desktop', '系统桌面通知'],
              ['pet', '桌宠气泡'],
              ['speech', '桌宠语音'],
            ] as const
          ).map(([key, name]) => (
            <label className="wo-btn" key={key}>
              <input
                type="checkbox"
                disabled={
                  (key === 'speech' && !draft.pet) ||
                  (key !== 'onStart' && !isTauriRuntime())
                }
                checked={draft[key]}
                onChange={(e) => set({ ...draft, [key]: e.target.checked })}
              />
              {name}
            </label>
          ))}
        </div>
        <p className="wo-sub">
          自动扫描只在主窗口可见时运行。系统与桌宠仅提示新增数量，桌宠语音还需开启桌宠的语音和待办朗读。客诉没有准确登记日时不推算超期。
        </p>
        <Notice>{error}</Notice>
        <button className="wo-btn primary self-start" disabled={!!busy}>
          保存规则
        </button>
      </form>
    </details>
  );
}
import { CaseLink } from '../management/Kit';
import { alarmOrigin } from '../management/cases';
export default function AlertsPage() {
  const today = useBusinessDay(),
    now = useMinute(),
    { alerts } = useEvents(),
    book = useOffice((s) => s.book);
  const [term, search] = useState(''),
    [state, filter] = useState('新提醒'),
    [kind, choose] = useState('');
  const { error, run } = useAction();
  const items = alerts.filter(
    (a) =>
      (!kind || kind === a.kind) &&
      (state === '全部' || marks(a, book, now) === state) &&
      (a.title + a.detail).toLowerCase().includes(term.toLowerCase()),
  );
  const change = (a: Alarm, state: Office['alarms'][string]['state']) =>
    editOffice((d) => {
      d.alarms[a.id] = {
        state,
        fingerprint: a.fingerprint,
        notified: state === '新提醒' ? '' : new Date().toISOString(),
        until:
          state === '稍后' ? new Date(Date.now() + 3600000).toISOString() : '',
      };
    });
  return (
    <Page
      title="预警中心"
      sub={
        '业务日 ' + today + ' · 同一事件按来源与状态合并，提醒时间按本机时钟。'
      }
      action={
        <Link to="/work/calendar" className="wo-btn">
          <CalendarDays size={15} />
          工作日历
        </Link>
      }
    >
      <Card>
        <SyncStatus />
      </Card>
      <BusinessBrief mode="alerts" />
      <Preferences />
      <Card
        title={items.length + ' 条提醒'}
        action={
          <button
            className="wo-btn"
            onClick={() =>
              run('导出', () =>
                saveSheets('预警清单', [
                  {
                    name: '预警',
                    rows: [
                      ['日期', '类型', '事项', '详情', '状态'],
                      ...items.map((a) => [
                        a.day,
                        a.kind,
                        a.title,
                        a.detail,
                        marks(a, book),
                      ]),
                    ],
                  },
                ]),
              )
            }
          >
            导出 Excel
          </button>
        }
      >
        <div className="wo-row mb-3">
          <select
            className="wo-field"
            aria-label="提醒类型"
            value={kind}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">所有类型</option>
            {Array.from(new Set(alerts.map((a) => a.kind))).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <SearchBox value={term} onChange={search} placeholder="筛选提醒" />
          {['新提醒', '稍后', '已读', '忽略', '完成', '全部'].map((s) => (
            <button
              className="wo-btn sm"
              aria-pressed={s === state}
              onClick={() => filter(s)}
              key={s}
            >
              {s}
            </button>
          ))}
        </div>
        <Notice>{error}</Notice>
        <Table
          items={items}
          columns={['日期', '事项', '详情', '状态', '操作']}
          render={(a) => [
            a.day,
            <Link className="underline" to={a.link}>
              {a.kind} · {a.title}
            </Link>,
            a.detail,
            marks(a, book),
            <div className="wo-row">
              {!a.id.startsWith('case-') && (
                <CaseLink origin={alarmOrigin(a)} />
              )}
              <ShareButton
                title="转发"
                context={a.kind}
                text={[a.day + ' · ' + a.kind, a.title, a.detail].join('\n')}
              />
              {(['已读', '稍后', '忽略', '完成', '新提醒'] as const).map(
                (v) =>
                  v !== marks(a, book) && (
                    <button
                      className="wo-btn sm"
                      key={v}
                      onClick={() => change(a, v)}
                    >
                      {v === '稍后'
                        ? '1 小时后'
                        : v === '新提醒'
                          ? '重新提醒'
                          : v}
                    </button>
                  ),
              )}
            </div>,
          ]}
        />
      </Card>
    </Page>
  );
}
export function CalendarPage() {
  const today = useBusinessDay(),
    events = useEvents(),
    [date, choose] = useState(today),
    [kind, set] = useState('');
  const start = date.slice(0, 7) + '-01',
    first = move(start, -((new Date(start).getUTCDay() + 6) % 7));
  const all = events.calendar.filter((e) => !kind || kind === e.kind),
    month = all.filter((e) => e.day.startsWith(start.slice(0, 7)));
  const days = useMemo(() => {
    const m = new Map<string, typeof all>();
    for (const e of all) {
      if (!m.has(e.day)) m.set(e.day, []);
      m.get(e.day)!.push(e);
    }
    return m;
  }, [all]);
  return (
    <Page
      title="工作日历"
      sub="按日期汇总采购交期、计划完工、个人待办和跟单，导出后可在支持 ICS 的日历中导入。"
      action={
        <Link className="wo-btn" to="/work/alerts">
          <Bell size={14} />
          预警中心
        </Link>
      }
    >
      <Card>
        <SyncStatus />
      </Card>
      <BusinessBrief key={start} mode="calendar" month={start} />
      <Card
        title={start.slice(0, 7) + ' · ' + month.length + ' 项'}
        action={
          <div className="wo-row">
            <select
              aria-label="日程类型"
              className="wo-field"
              value={kind}
              onChange={(e) => set(e.target.value)}
            >
              <option value="">全部日程</option>
              {Array.from(new Set(events.calendar.map((e) => e.kind))).map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
            <button
              className="wo-btn"
              aria-label="上个月"
              onClick={() => choose(addMonths(date, -1))}
            >
              <ChevronLeft size={14} />
            </button>
            <button className="wo-btn" onClick={() => choose(today)}>
              今天
            </button>
            <button
              className="wo-btn"
              aria-label="下个月"
              onClick={() => choose(addMonths(date, 1))}
            >
              <ChevronRight size={14} />
            </button>
            <button
              className="wo-btn primary"
              disabled={!month.length}
              onClick={() =>
                textFile(
                  '工作日历-' + start.slice(0, 7) + '.ics',
                  calendarText(month),
                  'text/calendar',
                )
              }
            >
              导出本月 ICS
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-7 gap-1.5">
          {[...'一二三四五六日'].map((d) => (
            <div key={d} className="wo-sub text-center">
              周{d}
            </div>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const day = move(first, i),
              v = days.get(day);
            return (
              <button
                key={day}
                className={
                  'wo-btn !min-h-16 flex-col ' +
                  (day.slice(0, 7) !== date.slice(0, 7) ? 'opacity-50' : '')
                }
                aria-label={day}
                aria-pressed={day === date}
                onClick={() => choose(day)}
              >
                <span>{day === today ? '今天' : Number(day.slice(8))}</span>
                {v && <span className="wo-badge">{v.length} 项</span>}
              </button>
            );
          })}
        </div>
      </Card>
      <Card
        title={date}
        action={
          <Link className="wo-btn" to="/work/todos">
            管理待办
          </Link>
        }
      >
        <Table
          columns={['类别', '事项']}
          items={days.get(date) ?? []}
          render={(e) => [
            e.kind,
            <Link to={e.link} className="underline">
              {e.title}
            </Link>,
          ]}
        />
      </Card>
    </Page>
  );
}
