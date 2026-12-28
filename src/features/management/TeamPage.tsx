import { lazy, Suspense, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, Page, Notice, Table } from '../office/Common';
import { copyText, saveSheets } from '../office/files';
import { writingOrders } from '../orders/batches';
import {
  activity,
  teamScope,
  useTeam,
  connectTeam,
  disconnectTeam,
  refreshTeam,
  roleName,
  sendTeam,
  manages,
  type View,
  type Team,
} from '../team/client';
import { useProtection } from '../team/orderGuard';
import TeamProtection from '../team/TeamProtection';
import TeamTasks from '../team/TeamTasks';
import { useJob } from './useJob';
import { Field, Tabs } from './Kit';

const Permissions = lazy(() => import('../team/Permissions'));
const Sharing = lazy(() => import('../team/Sharing'));
const tabs = [
  '团队任务',
  '共享看板',
  '跨设备防重',
  '操作记录',
  '成员与权限',
] as const;
const intro =
  '团队服务由本单位自行部署。地址和令牌只在当前会话使用，切换账号将断开。此入口不会发送金蝶登录凭据。';
function Connection() {
  const { protection, error } = useProtection();
  const [address, edit] = useState<string>(),
    [token, enter] = useState(''),
    [scope, show] = useState('');
  const online = useKingdeeStore((s) => !!s.sessionId);
  const job = useJob();
  const endpoint = address ?? protection?.endpoint ?? 'http://127.0.0.1:9850';
  useEffect(() => {
    let ok = true;
    teamScope()
      .then((s) => {
        if (ok) show(s);
      })
      .catch(() => {
        if (ok) show('');
      });
    return () => {
      ok = false;
    };
  }, []);
  return (
    <Card title="连接团队服务" sub={intro}>
      <div className="wo-stack">
        {protection && (
          <Notice tone="info">
            本设备已为当前账号开启团队防重，恢复 {protection.team}{' '}
            的连接后才能发单。
          </Notice>
        )}
        <form
          className="wo-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void job.run(
              '连接',
              async () => {
                await connectTeam(endpoint, token);
                enter('');
              },
              '已连接团队服务',
            );
          }}
        >
          <div className="mg-fields">
            <Field name="服务根地址" value={endpoint} change={edit} />
            <label className="wo-label">
              个人团队令牌
              <input
                className="wo-field"
                autoComplete="off"
                type="password"
                placeholder="wr_ 开头的专用令牌"
                maxLength={80}
                value={token}
                onChange={(e) => enter(e.target.value)}
              />
            </label>
            <div>
              <button
                type="submit"
                disabled={!token || !scope || !!job.busy}
                className="wo-btn primary"
              >
                {job.busy ? '正在连接…' : '连接团队'}
              </button>
            </div>
          </div>
        </form>
        <Notice>{job.error || error}</Notice>
        <div className="mg-panel wo-stack">
          <strong className="text-sm">
            {online
              ? '当前账套与组织的范围标识'
              : '未登录 · 仅使用虚构演练范围'}
          </strong>
          <code className="select-all break-all text-xs">
            {scope || '暂时无法生成标识'}
          </code>
          <div className="wo-row">
            <button
              className="wo-btn sm"
              disabled={!scope || !!job.busy}
              onClick={() =>
                job.run('复制', () => copyText(scope), '已复制范围标识')
              }
            >
              复制范围标识
            </button>
            <span className="wo-sub">
              {online
                ? '标识由服务器、账套和组织生成。各成员需使用相同服务器地址。'
                : '演练令牌与业务团队隔离。演练服务中提交的内容也会保留，请勿录入真实数据。'}
            </span>
          </div>
        </div>
        <details className="mg-fold">
          <summary>首次配置与访问范围</summary>
          <div className="wo-stack text-sm">
            <p>
              由管理员在项目目录使用 Node.js 24
              开通用户并启动服务。生产使用时替换范围标识、团队名称和成员名称。令牌需私下分发。多设备连接需由管理员配置
              HTTPS 反向代理。
            </p>
            <code className="mg-evidence select-all">
              node team/cli.mjs add --team demo --scope{' '}
              {online ? scope : 'demo'} --name operator --role admin
            </code>
            <code className="mg-evidence select-all">
              node team/cli.mjs serve
            </code>
            <p>
              个人台账保留在本机。服务只接收主动提交的任务、共享配置、业务防重摘要及处理记录。关闭窗口进入后台时团队页停止轮询，断开不会撤销已提交的事项。
            </p>
          </div>
        </details>
      </div>
    </Card>
  );
}

type Activity = ReturnType<typeof activity.parse>['events'];
function History({
  d,
  subject,
  reset,
}: {
  d: Team;
  subject: string;
  reset: () => void;
}) {
  const job = useJob(),
    { setError } = job,
    [events, set] = useState<Activity>([]),
    [more, next] = useState(false);
  useEffect(() => {
    let current = true;
    void sendTeam('history', { subject })
      .then((reply) => {
        if (current) {
          const data = activity.parse(reply);
          set(data.events);
          next(data.events.length === 100);
        }
      })
      .catch(() => {
        if (current) setError('记录读取失败，请检查连接后重试');
      });
    return () => {
      current = false;
    };
  }, [subject, d.revision, setError]);
  async function load() {
    const value = activity.parse(
      await sendTeam('history', { before: events.at(-1)?.seq, subject }),
    );
    set([...events, ...value.events]);
    next(value.events.length === 100);
  }
  const headers = ['序号', '发生时间', '成员', '动作', '关联标识', '说明'];
  return (
    <Card
      title={subject ? '事项历史' : '操作记录'}
      sub={
        (manages(d)
          ? '管理员和主管可核对团队记录。'
          : '成员只能读取本人操作和本人负责的任务历史。') + '每次最多 100 条。'
      }
      action={
        <div className="wo-row">
          {subject && (
            <button className="wo-btn sm" onClick={reset}>
              全部记录
            </button>
          )}
          <button
            className="wo-btn sm"
            disabled={!!job.busy || !events.length}
            onClick={() =>
              job.run('导出', () =>
                saveSheets('团队操作记录', [
                  {
                    name: '已加载记录',
                    rows: [
                      headers,
                      ...events.map((v) => [
                        v.seq,
                        v.at,
                        v.name,
                        v.action,
                        v.subject,
                        v.note,
                      ]),
                    ],
                  },
                ]),
              )
            }
          >
            导出已加载记录
          </button>
        </div>
      }
    >
      <Notice>{job.error}</Notice>
      <Table
        items={events}
        columns={headers}
        render={(v) => [
          v.seq,
          new Date(v.at).toLocaleString(),
          v.name,
          v.action,
          <span className="select-all">{v.subject}</span>,
          v.note,
        ]}
      />
      {more && (
        <button
          className="wo-btn sm"
          disabled={!!job.busy}
          onClick={() => job.run('继续', load)}
        >
          加载更早记录
        </button>
      )}
    </Card>
  );
}
function Connected({ d }: { d: Team }) {
  const [tab, set] = useState<(typeof tabs)[number]>(tabs[0]),
    [subject, focus] = useState(''),
    [view, choose] = useState<View>({}),
    [auto, toggle] = useState(true);
  const job = useJob(),
    { at, message, endpoint } = useTeam();
  useEffect(() => {
    let running = false;
    async function tick() {
      if (!auto || running || document.hidden || job.busy) return;
      running = true;
      try {
        await refreshTeam(view, true);
      } catch {
        /* 上次同步时间仍然可见 */
      } finally {
        running = false;
      }
    }
    const timer = setInterval(() => void tick(), 30000);
    return () => clearInterval(timer);
  }, [view, auto, job.busy]);
  const reload = () => refreshTeam(view);
  const change = (v: View) =>
    job.run('刷新', async () => {
      const next = { ...view, ...v };
      await refreshTeam(next);
      choose(next);
    });
  function history(id: string) {
    focus(id);
    set('操作记录');
  }
  return (
    <>
      <Card
        title={d.me.team + ' · ' + d.me.name + ' · ' + roleName[d.me.role]}
        sub={
          endpoint + ' · 上次同步 ' + (at ? new Date(at).toLocaleString() : '—')
        }
        action={
          <div className="wo-row">
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() => job.run('刷新', reload)}
            >
              刷新
            </button>
            <button
              className="wo-btn"
              onClick={() => {
                if (writingOrders()) {
                  job.setError('请先完成当前单据处理');
                  return;
                }
                disconnectTeam();
              }}
            >
              断开
            </button>
          </div>
        }
      >
        <div className="wo-row spread">
          <Tabs
            items={tabs}
            value={tab}
            onChange={(v) => {
              set(v);
              focus('');
            }}
            label="团队协作区域"
          />
          <label className="wo-row text-sm">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => toggle(e.target.checked)}
            />
            本页可见时每 30 秒同步
          </label>
        </div>
        <Notice>{job.error || message}</Notice>
      </Card>
      {tab === tabs[0] && (
        <TeamTasks
          d={d}
          view={view}
          change={change}
          sync={reload}
          history={history}
        />
      )}
      {tab === tabs[1] && (
        <Suspense fallback={<p>正在读取本机配置…</p>}>
          <Sharing d={d} sync={reload} />
        </Suspense>
      )}
      {tab === tabs[2] && (
        <TeamProtection
          d={d}
          sync={reload}
          page={(lockPage) => change({ lockPage })}
          history={history}
        />
      )}
      {tab === tabs[3] && (
        <History
          key={subject}
          subject={subject}
          d={d}
          reset={() => focus('')}
        />
      )}
      {tab === tabs[4] && <Permissions d={d} sync={reload} />}
      {tab === tabs[4] && (
        <Card
          title="成员与权限"
          sub="由服务管理员在本机管理令牌。团队角色仅控制团队服务，金蝶权限由登录身份决定。"
        >
          <p className="wo-sub mb-2">
            只读成员可查看共享配置。成员可维护自己的任务和登记防重。主管可分派、复核、查看全部进度和发布配置。管理员还可核实中断或结果不明的防重记录。
          </p>
          <Table
            columns={['成员', '角色', '当前授权', '标识']}
            items={d.members}
            render={(m) => [
              m.name,
              roleName[m.role],
              m.enabled ? '可用' : '已停用',
              m.id,
            ]}
          />
        </Card>
      )}
    </>
  );
}
export default function TeamPage() {
  const data = useTeam((s) => s.data);
  return (
    <Page
      title="团队协作"
      sub="跨设备处理任务、复核进度、共享看板与防止重复发单。"
      action={
        <Link className="wo-btn" to="/work/cases">
          本机异常
        </Link>
      }
    >
      {data ? <Connected d={data} /> : <Connection />}
    </Page>
  );
}
