import RoleHome from '../management/RoleHome';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  ArrowRight,
  CalendarCheck,
  Sparkles,
  RefreshCw,
  HandCoins,
  Bell,
  PackageSearch,
  Layers3,
} from 'lucide-react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useAnalysisStore } from '../analysis/store';
import { useOffice } from './book';
import { dueTicket } from './follow';
import { useEvents } from './useEvents';
import { marks, refreshInbox } from './inbox';
import { Card, Notice } from './Common';
export default function HomeSummary({ pending }: { pending: number }) {
  const day = useBusinessDay(),
    online = useKingdeeStore((s) => !!s.sessionId);
  const { book, error } = useOffice(),
    { alerts, calendar, at, localOnly, busy, errors } = useEvents();
  const boards = useAnalysisStore((s) => s.dashboards);
  const pinned = useMemo(() => {
    const lookup = new Map(boards.map((board) => [board.id, board]));
    const result: typeof boards = [];
    for (const id of new Set([...book.favorites, ...book.recent])) {
      const board = lookup.get(id);
      if (board) result.push(board);
      if (result.length === 8) break;
    }
    return result;
  }, [book.favorites, book.recent, boards]);
  const current = !!at && !localOnly && !errors.length;
  const due = calendar.filter((e) => e.day === day);
  const fresh = alerts.filter((a) => marks(a, book) === '新提醒');
  const todo = book.tickets.filter((t) => dueTicket(t, day));
  const stats = [
    [
      '今日应到',
      current ? due.filter((e) => e.kind === '计划到货').length : '—',
      '行',
      '/work/insight/arrivals?due=' + day,
    ],
    ['待跟进', todo.length, '项', '/work/todos?view=due'],
    ['待核实批次组', online ? pending : '—', '组', '/batches?review=1'],
    ['未读预警', online ? fresh.length : '—', '条', '/work/alerts'],
  ] as const;
  return (
    <div className="wo-stack">
      <div className="wo-row spread">
        <div className="wo-row">
          <span className="wo-badge">
            <CalendarCheck size={14} />
            {day}
          </span>
          <span className="wo-sub">
            {!online
              ? '可离线预检、对账与查看模板'
              : !at
                ? '尚未扫描业务来源'
                : (localOnly ? '仅本机 · ' : '上次扫描 · ') +
                  new Date(at).toLocaleTimeString()}
          </span>
          {!!errors.length && (
            <Link className="wo-warn underline text-xs" to="/work/alerts">
              {errors.length} 项来源需核对
            </Link>
          )}
        </div>
        <Link className="wo-btn sm" to="/work/scenes">
          <Layers3 size={13} />
          业务场景总览
        </Link>
        {online && (
          <button
            className="wo-btn sm"
            disabled={busy}
            onClick={() => void refreshInbox()}
          >
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
            {busy ? '扫描中…' : '扫描待办与风险'}
          </button>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="wo-kpis">
        {stats.map(([name, v, u, to]) => (
          <Link
            key={name}
            to={to}
            className="wo-kpi !bg-[var(--wo-panel)] hover:!border-[var(--wo-mark)]"
          >
            <div className="wo-row spread wo-sub">
              {name}
              <ArrowUpRight size={14} />
            </div>
            <strong>{v}</strong> <small>{u}</small>
          </Link>
        ))}
      </div>
      <RoleHome day={day} />
      <div className="wo-pair">
        <Card
          title="今日日程"
          sub={
            online ? '计划到货、委外和下次跟进' : '连接后显示本机日程和业务计划'
          }
          action={
            <Link to="/work/calendar" className="wo-btn link sm">
              日历
              <ArrowRight size={13} />
            </Link>
          }
        >
          {due.slice(0, 4).map((e) => (
            <Link className="wo-nav-link" to={e.link} key={e.id}>
              <span className="wo-badge">{e.kind}</span>
              <span className="truncate">{e.title}</span>
            </Link>
          ))}
          {!due.length && (
            <div className="wo-selectable">
              <p className="wo-sub">
                {current
                  ? '今天没有已登记的日程。'
                  : '可以先登记跟进时间，或连接后扫描业务来源。'}
              </p>
              <Link className="wo-btn link sm mt-1" to="/work/todos">
                安排待办
                <ArrowRight size={12} />
              </Link>
            </div>
          )}
        </Card>
        <Card
          title={fresh.length ? '优先关注' : '常用工具'}
          action={
            <Link className="wo-btn link sm" to="/work/alerts">
              <Bell size={14} />
              预警中心
            </Link>
          }
        >
          {fresh.slice(0, 4).map((a) => (
            <Link className="wo-nav-link" to={a.link} key={a.id}>
              <span className="wo-warn">{a.kind}</span>
              <span className="truncate">{a.title}</span>
            </Link>
          ))}
          {!fresh.length && (
            <div className="grid grid-cols-2 gap-2">
              {[
                { name: '询价比价', path: 'quotes', icon: HandCoins },
                { name: '物料画像', path: 'material', icon: PackageSearch },
                { name: '模板中心', path: 'templates', icon: Layers3 },
                { name: '智能问数', path: 'ask', icon: Sparkles },
              ].map(({ name, path, icon: Icon }) => (
                <Link
                  to={'/work/' + path}
                  className="wo-btn !justify-start"
                  key={path}
                >
                  <Icon size={15} className="text-[var(--wo-mark)]" />
                  {name}
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
      {!!pinned.length && (
        <div className="wo-row">
          <span className="wo-sub">收藏与最近看板</span>
          {pinned.map((b) => (
            <Link
              key={b.id}
              className="wo-btn"
              to={'/analysis/board?board=' + encodeURIComponent(b.id)}
            >
              {b.name}
              <ArrowUpRight size={13} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
