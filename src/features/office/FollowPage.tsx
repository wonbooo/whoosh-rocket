import { useMemo, useState, useRef, useEffect } from 'react';
import { CaseLink } from '../management/Kit';
import { ticketOrigin } from '../management/cases';
import { ShareButton } from './ShareButton';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { CalendarPlus, Plus, CheckCheck } from 'lucide-react';
import { useDecision } from '@/components/shared/useDecision';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { group } from '../insights/lines';
import { verifyReceipts } from './receipts';
import { useAction } from './useAction';
import { Card, Notice, Page, SearchBox, Table } from './Common';
import { type Ticket, useOffice, updateOffice } from './book';
import { changes, nextContact, dueTicket } from './follow';
import { calendarText, taskEvents } from './inbox';
import { saveSheets, textFile } from './files';
export default function FollowPage({ todo = false }: { todo?: boolean }) {
  const location = useLocation();
  const combined =
    todo && new URLSearchParams(location.search).get('view') === 'due';
  return (
    <Tasks
      key={String(combined) + '-' + String(todo)}
      combined={combined}
      todo={todo}
    />
  );
}
function Tasks({ todo, combined }: { todo: boolean; combined: boolean }) {
  const online = useKingdeeStore((s) => !!s.sessionId);
  const today = useBusinessDay(),
    gen = useKingdeeStore((s) => s.generation);
  const { book, ready } = useOffice(),
    decision = useDecision();
  const { run, busy, error, setError } = useAction();
  const lookup = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => lookup.current?.abort(), []);
  const [needle, search] = useState(''),
    [state, filter] = useState(combined ? '今天及逾期' : '进行中');
  const { state: routeState } = useLocation(),
    navType = useNavigationType(),
    scope = useKingdeeStore(connectionKey);
  function newTask(title = '', date = today): Ticket {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      title,
      vendor: '',
      bill: '',
      entry: '',
      item: '',
      org: '',
      due: date,
      promise: '',
      status: '待联系',
      next: date < today ? today : date,
      created: now,
      updated: now,
      logs: [],
    };
  }
  const [edit, setEdit] = useState<Ticket | undefined>(() => {
      if (
        todo &&
        navType === 'PUSH' &&
        routeState?.scope === scope &&
        typeof routeState.task === 'string'
      )
        return newTask(
          routeState.task.slice(0, 160),
          /^\d{4}-\d{2}-\d{2}$/.test(routeState.due) ? routeState.due : today,
        );
    }),
    [note, changeNote] = useState(''),
    [verified, check] = useState(new Set<string>());
  const subset = useMemo(
    () => book.tickets.filter((t) => combined || (todo ? !t.bill : !!t.bill)),
    [book.tickets, todo, combined],
  );
  const list = subset
    .filter(
      (t) =>
        (state === '全部' ||
          (state === '进行中'
            ? t.status !== '已完成'
            : state === '今天及逾期'
              ? dueTicket(t, today)
              : t.status === state)) &&
        [t.title, t.vendor, t.bill, ...t.logs.map((l) => l.body)]
          .join(' ')
          .toLowerCase()
          .includes(needle.toLowerCase()),
    )
    .sort((a, b) =>
      (nextContact(a) || '9999').localeCompare(nextContact(b) || '9999'),
    );
  const byVendor = todo
    ? []
    : [...group(subset, (t) => t.vendor).entries()]
        .map(
          ([name, g]) => [name, g.reduce((n, t) => n + changes(t), 0)] as const,
        )
        .sort((a, b) => b[1] - a[1]);
  function open(t?: Ticket) {
    setEdit(t ?? newTask());
    changeNote('');
    setError('');
  }
  async function submit() {
    if (!edit || !edit.title.trim()) throw new Error('请填写事项名称');
    const at = new Date().toISOString();
    await updateOffice((d) => {
      const old = d.tickets.find((t) => t.id === edit.id);
      if (old && old.updated !== edit.updated)
        throw new Error('记录已更新，请重新打开');
      const log = {
        at,
        body: note.trim(),
        promise: edit.promise,
        status: edit.status,
      };
      const ticket = { ...edit, updated: at, logs: [...edit.logs, log] };
      d.tickets = [ticket, ...d.tickets.filter((t) => t.id !== ticket.id)];
    }, gen);
    setEdit(undefined);
  }
  return (
    <Page
      title={combined ? '待跟进' : todo ? '待办事项' : '采购跟单'}
      sub={
        combined
          ? '合并个人待办和采购跟单，按下次跟进、承诺日、原到期日的顺序确定日期。'
          : todo
            ? '安排个人事务和到期提醒，可导入日历。'
            : '保留原始交期，单独记录承诺、沟通历史和下次联系时间。'
      }
      action={
        todo ? (
          <button
            className="wo-btn primary"
            disabled={!ready}
            onClick={() => open()}
          >
            <Plus size={15} />
            新增待办
          </button>
        ) : (
          <Link className="wo-btn primary" to="/work/insight/arrivals">
            <Plus size={15} />
            从到货日历添加
          </Link>
        )
      }
    >
      {decision.dialog}
      <Card
        title={
          (combined ? '待办与跟单' : todo ? '个人事项' : '跟单记录') +
          ' · ' +
          list.length
        }
        action={
          <div className="wo-row">
            <SearchBox
              value={needle}
              onChange={search}
              placeholder={todo ? '搜索事项' : '单号、物料、供应商或沟通记录'}
            />
            <select
              className="wo-field"
              value={state}
              aria-label="任务状态"
              onChange={(e) => filter(e.target.value)}
            >
              {[
                '进行中',
                '今天及逾期',
                '全部',
                ...(todo ? [] : ['待联系', '待回复', '已确认', '已延期']),
                '已完成',
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
        }
      >
        <Table
          items={list}
          empty={
            combined
              ? '当前没有符合条件的跟进事项。'
              : todo
                ? '暂无待办，点击上方新增。'
                : '暂无匹配项。打开到货日历，可按日期或供应商选择分录后加入跟单。'
          }
          columns={[
            '事项',
            ...(todo ? [] : ['供应商', '原交期', '最新承诺', '变更']),
            '下次跟进',
            '状态',
            '最近记录',
            '操作',
          ]}
          render={(t) => [
            combined ? (
              <span>
                <span className="wo-badge">
                  {t.bill ? '采购跟单' : '个人待办'}
                </span>{' '}
                {t.title}
              </span>
            ) : (
              t.title
            ),
            ...(todo ? [] : [t.vendor, t.due, t.promise || '—', changes(t)]),
            <span className={dueTicket(t, today) ? 'wo-warn' : ''}>
              {nextContact(t) || '—'}
            </span>,
            verified.has(t.id) && t.status !== '已完成'
              ? '已无待收量 · 请确认'
              : !t.bill && t.status !== '已完成'
                ? '待办'
                : t.status,
            t.logs.at(-1)?.body.slice(0, 40) || '—',
            <div className="wo-row">
              <button className="wo-btn sm" onClick={() => open(t)}>
                记录 / 编辑
              </button>
              <CaseLink origin={ticketOrigin(t)} />
            </div>,
          ]}
        />
        <div className="wo-row mt-4">
          {!todo && (
            <button
              className="wo-btn"
              disabled={!!busy || !list.length}
              onClick={() =>
                run(
                  '回读',
                  async () => {
                    const c = new AbortController();
                    lookup.current = c;
                    check(new Set());
                    const verified = await verifyReceipts(list, c.signal);
                    c.signal.throwIfAborted();
                    check(verified);
                  },
                  '已核对原单余额，零余额项已标出',
                )
              }
            >
              <CheckCheck size={15} />
              {busy === '回读' ? '核对中…' : '回读原单余额'}
            </button>
          )}
          <button
            className="wo-btn"
            disabled={!list.length}
            onClick={() =>
              textFile(
                '待跟进事项.ics',
                calendarText(taskEvents(list, today).cal),
                'text/calendar',
              )
            }
          >
            <CalendarPlus size={15} />
            导出日历
          </button>
          <button
            className="wo-btn"
            disabled={!list.length}
            onClick={() =>
              run('导出', () =>
                saveSheets('跟进记录', [
                  {
                    name: '跟进记录',
                    rows: [
                      [
                        '事项',
                        '供应商',
                        '原交期',
                        '最新承诺',
                        '变更次数',
                        '下次跟进',
                        '状态',
                      ],
                      ...list.map((t) => [
                        t.title,
                        t.vendor,
                        t.due,
                        t.promise,
                        changes(t),
                        t.next,
                        t.status,
                      ]),
                    ],
                  },
                  {
                    name: '沟通历史',
                    rows: [
                      ['事项', '日期', '状态', '承诺日期', '备注'],
                      ...list.flatMap((t) =>
                        t.logs.map((l) => [
                          t.title,
                          l.at,
                          l.status,
                          l.promise,
                          l.body,
                        ]),
                      ),
                    ],
                  },
                ]),
              )
            }
          >
            导出 Excel
          </button>
        </div>
        {!edit && <Notice>{error}</Notice>}
      </Card>
      {!!byVendor.length && (
        <Card
          title="供应商承诺变更"
          sub="按记录的承诺日期变化次数统计，初次与原交期一致不计。"
        >
          <div className="wo-row">
            {byVendor.slice(0, 16).map(([name, n]) => (
              <button
                key={name}
                className="wo-btn"
                onClick={() => {
                  search(name);
                  filter('全部');
                }}
              >
                {name} · {n} 次
              </button>
            ))}
          </div>
        </Card>
      )}
      <Dialog
        open={!!edit}
        onOpenChange={(v) => {
          if (!v && !busy) setEdit(undefined);
        }}
      >
        <DialogContent className="max-h-[88dvh] overflow-auto">
          {edit && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {!edit.bill ? '编辑待办' : '跟进记录'}
                </DialogTitle>
                <DialogDescription>
                  {!edit.bill
                    ? online
                      ? '保存到本机，按当前账号区分。'
                      : '离线临时记录，刷新页面、连接或退出后清除。'
                    : edit.vendor +
                      ' · ' +
                      edit.title +
                      ' · 原交期 ' +
                      edit.due}
                </DialogDescription>
              </DialogHeader>
              {!edit.bill && (
                <label className="wo-label">
                  事项名称
                  <input
                    className="wo-field"
                    value={edit.title}
                    maxLength={160}
                    onChange={(e) =>
                      setEdit({ ...edit, title: e.target.value })
                    }
                  />
                </label>
              )}
              <div className="wo-row">
                {!!edit.bill && (
                  <label className="wo-label">
                    最新承诺日期
                    <input
                      className="wo-field"
                      type="date"
                      value={edit.promise}
                      onChange={(e) =>
                        setEdit({ ...edit, promise: e.target.value })
                      }
                    />
                  </label>
                )}
                <label className="wo-label">
                  下次跟进
                  <input
                    className="wo-field"
                    type="date"
                    value={edit.next}
                    onChange={(e) => setEdit({ ...edit, next: e.target.value })}
                  />
                </label>
                <label className="wo-label">
                  状态
                  <select
                    className="wo-field"
                    value={edit.status}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        status: e.target.value as Ticket['status'],
                      })
                    }
                  >
                    {(!edit.bill
                      ? ['待联系', '已完成']
                      : ['待联系', '待回复', '已确认', '已延期', '已完成']
                    ).map((s) => (
                      <option key={s} value={s}>
                        {!edit.bill && s === '待联系' ? '待办' : s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="wo-label">
                本次备注
                <textarea
                  className="wo-field"
                  maxLength={1000}
                  rows={3}
                  value={note}
                  onChange={(e) => changeNote(e.target.value)}
                />
              </label>
              <Notice>{error}</Notice>
              <div className="wo-row spread">
                {book.tickets.some((t) => t.id === edit.id) && (
                  <button
                    className="wo-btn danger"
                    disabled={!!busy}
                    onClick={() =>
                      run('移除', async () => {
                        if (
                          await decision.confirm('移除本机记录和全部沟通历史？')
                        ) {
                          await updateOffice((d) => {
                            d.tickets = d.tickets.filter(
                              (t) => t.id !== edit.id,
                            );
                          }, gen);
                          setEdit(undefined);
                        }
                      })
                    }
                  >
                    移除
                  </button>
                )}
                <ShareButton
                  text={[
                    edit.title,
                    edit.bill,
                    edit.vendor,
                    edit.promise && '承诺日期 ' + edit.promise,
                    edit.next && '跟进日期 ' + edit.next,
                    note,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                  context={!edit.bill ? '待办' : '采购跟进'}
                />
                <button
                  className="wo-btn primary"
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      '保存',
                      submit,
                      !online
                        ? '已临时保存，刷新、连接或退出后清除'
                        : !edit.bill
                          ? '已保存待办'
                          : '已保存跟进记录',
                    )
                  }
                >
                  保存
                </button>
              </div>
              {edit.logs
                .slice()
                .reverse()
                .map((l, i) => (
                  <div key={i} className="border-t pt-2 text-sm">
                    <p className="wo-sub">
                      {new Date(l.at).toLocaleString()} · {l.status} {l.promise}
                    </p>
                    {l.body}
                  </div>
                ))}
            </>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
