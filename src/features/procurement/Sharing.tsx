import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTeam, roleName } from '../team/client';
import { Card, Notice, Table } from '../office/Common';
import { fields, scenarios } from './model';
import {
  approvalFor,
  decideShare,
  importShare,
  listShares,
  openShare,
  reviewBody,
  shareColumns,
  shareDraft,
  shareValues,
  statuses,
  categories,
  type Info,
  type Shares,
} from './collaboration';
import { mutate } from './workspace';
import { groupingName } from './drafts';
import type { Center } from './useCenter';

export default function Sharing({ c }: { c: Center }) {
  const team = useTeam((s) => s.data);
  return (
    <>
      {!team ? (
        <Card guide="order-sharing" title="团队审批与共享">
          <Notice tone="info">
            连接当前账套对应的团队后，可指派草稿、共享常用清单及规则，或向主管提交下单复核。主管复核不会代替金蝶提交和审核。
          </Notice>
          <div className="wo-row mt-3">
            <Link to="/work/team" className="wo-btn primary">
              连接团队
            </Link>
            <button className="wo-btn" onClick={() => c.show('prepare')}>
              返回草稿
            </button>
          </div>
        </Card>
      ) : team.me.role === 'viewer' ? (
        <Notice tone="info">
          当前成员只有查看权限，不能读取共享采购明细或办理复核。
        </Notice>
      ) : (
        <Connected c={c} team={team} key={team.space + team.me.id} />
      )}
    </>
  );
}
function Connected({
  c,
  team,
}: {
  c: Center;
  team: NonNullable<ReturnType<typeof useTeam.getState>['data']>;
}) {
  const [category, kind] = useState<Info['category']>('review'),
    [owner, choose] = useState('');
  const [page, show] = useState<Shares>();
  const [detail, view] = useState<Awaited<ReturnType<typeof openShare>>>();
  const { job, d, audit, check } = c;
  const info = detail?.info;
  const manager = ['admin', 'manager'].includes(team.me.role),
    me = team.me.id;
  const review = category === 'review',
    shared = ['list', 'rule'].includes(category);
  const candidates = team.members.filter(
    (v) =>
      v.enabled &&
      v.role !== 'viewer' &&
      v.id !== me &&
      (!review || ['admin', 'manager'].includes(v.role)),
  );
  const read = async (n = 0) => show(await listShares(n));
  const submit = async () => {
    if (
      review &&
      (!audit ||
        check.blocked.length ||
        (check.confirm.length && !d.comment.trim()) ||
        !c.online)
    )
      throw new Error('请先完成在线核验，排除全部阻止项并填写必要的复核说明');
    const receiver = shared ? me : owner;
    if (!receiver || (!shared && !candidates.some((v) => v.id === receiver)))
      throw new Error('请指定可办理的成员');
    const body = reviewBody(d, category, check);
    if (
      !(await c.ask.confirm(
        [
          '团队 ' +
            team.me.team +
            ' · ' +
            (shared
              ? '可办理采购的成员'
              : candidates.find((v) => v.id === receiver)?.name +
                ' 与团队主管'),
          d.title +
            ' · ' +
            body.rows.length +
            ' 行 · ' +
            groupingName(body.grouping),
          category === 'rule'
            ? '共享本次分组维度与行数上限。'
            : '将发送所列业务明细，包含物料、价格、供方、来源单号、责任人、备注和复核说明。请确认允许在此团队内分享，文件原件及登录凭据不会上传。',
          '本次仅登记团队记录，不向金蝶写入。',
        ].join('\n'),
        categories[category] + '？',
        '确认发送',
      ))
    )
      return false;
    const saved = await shareDraft(
      d,
      category,
      receiver,
      review ? audit?.fingerprint : undefined,
      check,
    );
    await mutate((w) => {
      w.events.unshift({
        actor: c.actor,
        at: new Date().toISOString(),
        description: categories[category],
        row: saved.id,
        field: '版本',
        before: '',
        after: String(d.rev),
      });
    });
    await read();
  };
  const decide = async (v: Info, k: 'approved' | 'returned' | 'withdrawn') => {
    const note = await c.ask.prompt(
      '该意见会保存在团队操作记录中。',
      statuses[k] + ' · 处理意见',
    );
    if (!note) return;
    await decideShare(v, k, note);
    view(undefined);
    await read(page?.page);
  };
  const who = (id: string) =>
    team.members.find((v) => v.id === id)?.name || '已停用成员';
  const cols = detail ? shareColumns(detail.body.rows) : [];
  return (
    <>
      <Card
        guide="order-sharing"
        title={
          team.me.team +
          ' · ' +
          team.me.name +
          '（' +
          roleName[team.me.role] +
          '）'
        }
        sub="原始明细仅在主动分享时发送。团队复核不可自批，绑定草稿、核验口径及业务日。修改后须重新申请。"
      >
        <div className="wo-filter">
          <label className="wo-label">
            操作
            <select
              className="wo-field"
              value={category}
              onChange={(e) => {
                kind(e.target.value as Info['category']);
                choose('');
              }}
            >
              {Object.entries(categories)
                .filter(([k]) => manager || !['list', 'rule'].includes(k))
                .map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
            </select>
          </label>
          {!shared && (
            <label className="wo-label">
              {review ? '复核主管' : '接收成员'}
              <select
                value={owner}
                className="wo-field"
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">请指定</option>
                {candidates.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {roleName[v.role]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="wo-btn primary"
            disabled={
              !c.online ||
              (review && !audit) ||
              (category !== 'rule' && !d.rows.length)
            }
            onClick={() => job.run('发送', submit, '已发送到当前团队')}
          >
            {categories[category]}
          </button>
          <button
            className="wo-btn"
            onClick={() => c.jumpTo(d.rows.length ? 4 : 0)}
          >
            核对当前草稿
          </button>
        </div>
        <p className="wo-sub mt-2">
          当前草稿 · {d.title} · {d.rows.length} 行 · {groupingName(d.grouping)}{' '}
          {review && !audit ? '· 需先在线预检' : ''}
        </p>
      </Card>
      <Card
        title="复核与共享记录"
        action={
          <button
            className="wo-btn"
            onClick={() => job.run('刷新团队', () => read())}
          >
            刷新团队记录
          </button>
        }
      >
        {page ? (
          <>
            <Table
              items={page.rows}
              columns={[
                '名称',
                '类型',
                '申请人',
                '接收人',
                '状态',
                '意见',
                '更新',
                '操作',
              ]}
              render={(v) => [
                v.title,
                categories[v.category],
                who(v.author),
                ['rule', 'list'].includes(v.category) ? '团队' : who(v.owner),
                statuses[v.status],
                v.note,
                new Date(v.at).toLocaleString(),
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    job.run('读取', async () => view(await openShare(v.id)))
                  }
                >
                  核对内容
                </button>,
              ]}
            />
            <div className="wo-row">
              <button
                className="wo-btn sm"
                disabled={!page.page}
                onClick={() => job.run('翻页', () => read(page.page - 1))}
              >
                上一批
              </button>
              {page.count} 条
              <button
                className="wo-btn sm"
                disabled={(page.page + 1) * page.pageSize >= page.count}
                onClick={() => job.run('翻页', () => read(page.page + 1))}
              >
                下一批
              </button>
            </div>
          </>
        ) : (
          <p className="wo-sub">
            点击刷新团队记录查看当前权限下的申请、指派和共享清单。
          </p>
        )}
      </Card>
      {detail && info && (
        <Card
          title={info.title + ' · ' + statuses[info.status]}
          sub={
            scenarios[detail.body.scene][0] +
            ' · ' +
            groupingName(detail.body.grouping)
          }
        >
          <div className="oc-stack">
            <div className="oc-hint">
              {detail.body.comment || '无补充说明'}
              <br />
              复核意见 · {info.note || '暂无'}
            </div>
            <ol className="oc-issues">
              {detail.body.summary.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ol>
            {!!cols.length && (
              <Table
                columns={cols.map((k) => fields[k])}
                items={detail.body.rows}
                render={(v) => shareValues(v, cols)}
              />
            )}
            <div className="wo-row">
              {manager &&
                info.owner === me &&
                info.author !== me &&
                info.status === 'pending' && (
                  <>
                    <button
                      className="wo-btn primary"
                      onClick={() =>
                        job.run('通过', () => decide(info, 'approved'))
                      }
                    >
                      复核通过
                    </button>
                    <button
                      className="wo-btn"
                      onClick={() =>
                        job.run('退回', () => decide(info, 'returned'))
                      }
                    >
                      退回修改
                    </button>
                  </>
                )}
              {info.author === me && info.status === 'approved' && (
                <button
                  className="wo-btn primary"
                  onClick={() =>
                    job.run('关联复核', () => {
                      if (!audit || info.fingerprint !== audit.fingerprint)
                        throw new Error(
                          '请打开原草稿并重新核验。版本、范围或核验依据变化后需重新申请。',
                        );
                      c.setApproval(approvalFor(info));
                      c.jumpTo(4);
                    })
                  }
                >
                  用于当前草稿
                </button>
              )}
              {info.status === 'shared' && (
                <button
                  className="wo-btn"
                  onClick={() =>
                    job.run(
                      '导入',
                      async () => {
                        const fresh = await openShare(info.id);
                        if (
                          fresh.info.version !== info.version ||
                          fresh.info.status !== 'shared'
                        )
                          throw new Error('共享内容已经更新，请重新核对');
                        const d = importShare(info.title, fresh.body);
                        if (info.category === 'draft') await c.open(d);
                        else
                          await mutate((w) => {
                            if (info.category === 'rule')
                              w.settings.presets.push({
                                name: info.title,
                                grouping: d.grouping,
                              });
                            else w.lists.unshift(d);
                          }, '导入团队资料 ' + info.title);
                      },
                      '已导入本机',
                    )
                  }
                >
                  导入本机
                </button>
              )}
              {(manager || info.author === me) && info.status !== 'claimed' && (
                <button
                  className="wo-btn danger"
                  onClick={() =>
                    job.run('撤回', () => decide(info, 'withdrawn'))
                  }
                >
                  撤回
                </button>
              )}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
