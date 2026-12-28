import { useState, useMemo } from 'react';
import { useDecision } from '@/components/shared/useDecision';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { Card, Notice, Table, SearchBox } from '../office/Common';
import { useOffice } from '../office/book';
import { Field, Metrics } from '../management/Kit';
import { nextContact } from '../office/follow';
import { lastEvent } from '../management/cases';
import { useJob } from '../management/useJob';
import {
  manages,
  sendTeam,
  teamDigest,
  stateName,
  type Team,
  type SharedTask,
  type View,
} from './client';
const filters = {
  all: '全部',
  mine: '我负责',
  open: '未完成',
  review: '待复核',
  done: '已完成',
};
export function Pager({
  page,
  count,
  step,
  move,
}: {
  page: number;
  count: number;
  step: number;
  move: (page: number) => void;
}) {
  if (count <= step) return null;
  return (
    <div className="wo-row">
      <button
        className="wo-btn sm"
        onClick={() => move(page - 1)}
        disabled={page <= 0}
      >
        上一批
      </button>
      <span className="wo-sub">
        第 {page + 1} / {Math.ceil(count / step)} 批
      </span>
      <button
        className="wo-btn sm"
        disabled={(page + 1) * step >= count}
        onClick={() => move(page + 1)}
      >
        下一批
      </button>
    </div>
  );
}
export function TaskStats({ d }: { d: Team }) {
  const count = (status: string) =>
    d.summary.find((v) => v.status === status)?.n ?? 0;
  const n = d.summary.reduce((s, v) => s + v.n, 0);
  const progress = d.summary.reduce((s, v) => s + v.completed, 0);
  return (
    <Metrics
      items={[
        ['任务总数', n],
        ['待处理 / 处理中', count('open') + ' / ' + count('active')],
        ['待复核 / 已完成', count('review') + ' / ' + count('done')],
        [
          '平均填报进度',
          n ? Math.round(progress / n) + '%' : '—',
          '已提交复核按 100% 计',
        ],
      ]}
    />
  );
}
function Editor({
  d,
  edit,
  end,
  sync,
}: {
  d: Team;
  edit: Partial<SharedTask>;
  end: () => void;
  sync: () => Promise<void>;
}) {
  const day = useBusinessDay(),
    job = useJob(),
    decision = useDecision();
  const [v, update] = useState<SharedTask>(() => ({
    id: crypto.randomUUID(),
    title: '',
    owner: d.me.id,
    due: day,
    status: 'open',
    progress: 0,
    source: null,
    version: 0,
    at: '',
    ...edit,
    note: edit.version ? '' : (edit.note ?? ''),
  }));
  const patch = (p: Partial<SharedTask>) =>
    update((prev) => ({ ...prev, ...p }));
  const saved = !!v.version,
    locked = saved && !manages(d);
  const options: SharedTask['status'][] = !saved
    ? ['open']
    : edit.status === 'open'
      ? ['open', 'active', 'review']
      : edit.status === 'review'
        ? manages(d)
          ? ['review', 'done', 'active']
          : ['review']
        : edit.status === 'done'
          ? ['active']
          : ['active', 'review'];
  const [stage, choose] = useState(
    options.includes(v.status) ? v.status : options[0],
  );
  const progress =
    stage === 'review' || stage === 'done'
      ? 100
      : stage === 'open'
        ? 0
        : Math.min(99, v.progress);
  const submit = () =>
    job.run(
      '提交',
      async () => {
        if (!v.title.trim() || !v.note.trim() || !v.due || !v.owner)
          throw new Error('请填写标题、负责人、到期日和本次处理依据');
        if (!Number.isInteger(progress) || progress < 0)
          throw new Error('进度需为非负整数');
        const owner = d.members.find((p) => p.id === v.owner);
        if (!owner || !owner.enabled) throw new Error('请重新指定负责人');
        if (
          !(await decision.confirm(
            [
              v.title,
              owner.name +
                ' · ' +
                v.due +
                ' · ' +
                stateName[stage] +
                ' ' +
                progress +
                '%',
              v.note,
              '会将以上内容提交给当前团队，确认其中没有密码及不应共享的明细。',
            ].join('\n'),
            '提交至 ' + d.me.team + ' ？',
            '提交',
          ))
        )
          return false;
        const source = saved
          ? v.source
          : v.source
            ? await teamDigest(v.source)
            : null;
        await sendTeam('task', {
          id: v.id,
          version: v.version,
          title: v.title.trim(),
          owner: v.owner,
          due: v.due,
          progress,
          status: stage,
          note: v.note,
          ...(source ? { source } : {}),
        });
        end();
        await sync();
      },
      '团队任务已更新',
    );
  return (
    <Card
      title={saved ? '处理团队任务 · v' + v.version : '分派新任务'}
      sub="只同步填写的内容。团队复核不会替代金蝶原单核验，也不会修改个人事项。"
      action={
        <button className="wo-btn sm" disabled={!!job.busy} onClick={end}>
          取消
        </button>
      }
    >
      {decision.dialog}
      <fieldset className="wo-stack" disabled={!!job.busy}>
        {saved && (
          <div className="mg-panel text-sm">上次记录 · {edit.note}</div>
        )}
        <div className="mg-fields">
          <Field
            name="事项"
            value={v.title}
            change={(title) => patch({ title })}
            disabled={locked}
          />
          <label className="wo-label">
            负责人
            <select
              className="wo-field"
              disabled={!manages(d)}
              value={v.owner}
              onChange={(e) => patch({ owner: e.target.value })}
            >
              {d.members
                .filter((m) => m.enabled && m.role !== 'viewer')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <Field
            name="截止日"
            type="date"
            value={v.due}
            change={(due) => patch({ due })}
            disabled={locked}
          />
          <label className="wo-label">
            处理状态
            <select
              className="wo-field"
              value={stage}
              onChange={(e) => choose(e.target.value as SharedTask['status'])}
            >
              {options.map((p) => (
                <option value={p} key={p}>
                  {edit.status === 'done' ? '重新打开' : stateName[p]}
                </option>
              ))}
            </select>
          </label>
          <Field
            name="进度 %"
            type="number"
            min={0}
            max={99}
            step={1}
            disabled={stage !== 'active'}
            value={progress}
            change={(x) => patch({ progress: Number(x) })}
          />
        </div>
        <label className="wo-label">
          本次说明、处理依据或复核意见
          <textarea
            className="wo-field"
            rows={3}
            maxLength={1000}
            value={v.note}
            onChange={(e) => patch({ note: e.target.value })}
          />
        </label>
        <Notice>{job.error}</Notice>
        <div className="wo-row">
          <button className="wo-btn primary" onClick={submit}>
            {saved ? '确认本次处理' : '确认分派'}
          </button>
        </div>
      </fieldset>
    </Card>
  );
}
export default function TeamTasks({
  d,
  view,
  change,
  sync,
  history,
}: {
  d: Team;
  view: View;
  change: (v: View) => void;
  sync: () => Promise<void>;
  history: (id: string) => void;
}) {
  const day = useBusinessDay();
  const [draft, edit] = useState<Partial<SharedTask>>(),
    [term, search] = useState(''),
    [local, select] = useState('');
  const book = useOffice((s) => s.book);
  const options = useMemo(
    () => [
      ...(book.cases ?? [])
        .filter((c) => !c.demo && lastEvent(c).state !== '已关闭')
        .map((c) => ({
          source: 'case-' + c.type + '-' + c.key,
          title: c.title,
          due: lastEvent(c).due,
          label: '异常',
        })),
      ...book.tickets
        .filter((t) => t.status !== '已完成')
        .map((t) => ({
          source: 'ticket-' + t.id,
          title: t.title,
          due: nextContact(t),
          label: t.bill ? '跟单' : '待办',
        })),
    ],
    [book],
  );
  const item = options[+local - 1];
  const name = (id: string) => d.members.find((v) => v.id === id)?.name;
  const visible = d.tasks.filter((t) =>
    [t.title, t.note, name(t.owner), stateName[t.status]]
      .join(' ')
      .toLowerCase()
      .includes(term.toLowerCase().trim()),
  );
  return (
    <>
      <TaskStats d={d} />
      {!draft && d.me.role !== 'viewer' && (
        <div className="wo-row">
          <button className="wo-btn primary" onClick={() => edit({})}>
            创建团队任务
          </button>
          {!!options.length && (
            <>
              <select
                aria-label="本机事项"
                className="wo-field max-w-full"
                value={local}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">选择本机未结束事项</option>
                {options.map((t, i) => (
                  <option key={i} value={i + 1}>
                    {t.label} · {t.title.slice(0, 60)}
                  </option>
                ))}
              </select>
              <button
                className="wo-btn"
                disabled={!item}
                onClick={() =>
                  item &&
                  edit({
                    title: item.title.slice(0, 256),
                    source: item.source,
                    due: item.due || day,
                  })
                }
              >
                拟分派事项
              </button>
            </>
          )}
        </div>
      )}
      {draft && (
        <Editor
          d={d}
          edit={draft}
          sync={sync}
          end={() => {
            edit(undefined);
            select('');
          }}
        />
      )}
      <Card
        title={manages(d) && view.view !== 'mine' ? '团队事项' : '我负责的事项'}
        sub="先按状态筛选，再搜索当前批次。未完成的任务按到期日排序。主管和管理员可以改派、复核及重开。"
        action={
          <SearchBox
            value={term}
            onChange={search}
            placeholder="搜索当前批次"
          />
        }
      >
        <div className="wo-stack">
          <div className="wo-row">
            {(Object.keys(filters) as (keyof typeof filters)[])
              .filter((v) => manages(d) || v !== 'mine')
              .map((v) => (
                <button
                  className="wo-btn sm"
                  key={v}
                  disabled={!!draft}
                  aria-pressed={v === (view.view ?? 'all')}
                  onClick={() => change({ view: v, page: 0 })}
                >
                  {filters[v]}
                </button>
              ))}
          </div>
          <Table
            items={visible}
            columns={[
              '事项',
              '负责人',
              '到期',
              '状态',
              '进度',
              '最近处理',
              '版本',
              '操作',
            ]}
            render={(t) => [
              t.title,
              name(t.owner),
              t.status !== 'done' && t.due < day ? '已逾期 · ' + t.due : t.due,
              stateName[t.status],
              <span>{t.progress}%</span>,
              t.note,
              t.version,
              <div className="wo-row">
                {d.me.role !== 'viewer' &&
                  (t.status !== 'done' || manages(d)) && (
                    <button
                      className="wo-btn sm"
                      disabled={!!draft}
                      onClick={() => edit(t)}
                    >
                      {t.status === 'review' && manages(d) ? '复核' : '处理'}
                    </button>
                  )}
                <button
                  className="wo-btn sm"
                  disabled={!!draft}
                  onClick={() => history(t.id)}
                >
                  历史
                </button>
              </div>,
            ]}
          />
          <Pager
            page={d.page}
            step={d.pageSize}
            count={d.count}
            move={(page) => change({ page })}
          />
        </div>
      </Card>
    </>
  );
}
