import { useMemo, useState } from 'react';
import { Card, Notice, Table } from '../office/Common';
import { Pick, Field } from '../management/Kit';
import { actions, operators, facts, type Rule } from './records';
import {
  validateRule,
  trial,
  acknowledge,
  watchChanges,
  missingBaselines,
} from './rules';
import type { Desk } from './context';
import { DataPane } from './DataPane';
import { loadTriggers } from './triggers';
import { shift } from '../procurement/model';
const preset = (day: string): Rule => ({
  id: crypto.randomUUID(),
  version: 1,
  title: '大额采购涨价复核',
  priority: 10,
  user: '',
  org: '',
  enabled: true,
  start: day,
  end: shift(day, 365),
  action: '主管复核',
  mode: '同时满足',
  conditions: [
    { field: '采购单价', op: '大于', relative: '30天均价', value: 1.1 },
    { field: '采购金额', op: '大于', relative: '固定值', value: 10000 },
  ],
});
export function Rules({ c }: { c: Desk }) {
  const [r, set] = useState(() => preset(c.day)),
    [sample, show] = useState<ReturnType<typeof trial>>(),
    [history, view] =
      useState<Awaited<ReturnType<typeof loadTriggers>>['rows']>();
  const edit = (patch: Partial<Rule>) => {
    set({ ...r, ...patch });
    show(undefined);
  };
  const condition = (i: number, patch: Partial<Rule['conditions'][number]>) =>
    edit({
      conditions: r.conditions.map((v, j) =>
        i === j ? { ...v, ...patch } : v,
      ),
    });
  const old = c.book.rules.find((v) => v.id === r.id);
  return (
    <>
      <Card
        title={old ? '编辑规则 · 版本 ' + old.version : '新增采购规则'}
        sub="规则用于下单中心在线预检，数字小的先执行，命中多项保留全部限制。金额按当前行含税货款、结算币别判断。强制复核的依据不完整时暂停创建。"
      >
        <div className="wo-filter">
          <Field
            name="规则名称"
            value={r.title}
            change={(title) => edit({ title })}
          />
          <Field
            name="优先级"
            type="number"
            value={r.priority}
            change={(v) => edit({ priority: +v })}
          />
          <Field
            name="生效日期"
            type="date"
            value={r.start}
            change={(start) => edit({ start })}
          />
          <Field
            name="失效日期"
            type="date"
            value={r.end}
            change={(end) => edit({ end })}
          />
          <Field
            name="限定组织"
            value={r.org}
            change={(org) => edit({ org })}
          />
          <Field
            name="限定经办人"
            value={r.user}
            change={(user) => edit({ user })}
          />
          <Pick
            name="条件组合"
            value={r.mode}
            items={['同时满足', '满足任一']}
            change={(mode) => edit({ mode })}
          />
          <Pick
            name="执行动作"
            items={actions}
            value={r.action}
            change={(action) => edit({ action })}
          />
        </div>
        {r.conditions.map((v, i) => (
          <div key={i} className="wo-row">
            <Pick
              name={'条件 ' + (i + 1)}
              items={facts}
              value={v.field}
              change={(field) => condition(i, { field })}
            />
            <Pick
              name="比较"
              items={operators}
              value={v.op}
              change={(op) => condition(i, { op })}
            />
            <Pick
              name="基准"
              items={['固定值', ...facts]}
              value={v.relative}
              change={(relative) => condition(i, { relative })}
            />
            <Field
              type="number"
              name={v.relative === '固定值' ? '数值' : '乘数'}
              value={v.value}
              change={(n) => condition(i, { value: +n })}
            />
            <button
              className="wo-btn sm"
              disabled={r.conditions.length === 1}
              onClick={() =>
                edit({ conditions: r.conditions.filter((_, j) => i !== j) })
              }
            >
              移除条件
            </button>
          </div>
        ))}
        <div className="wo-row">
          <button
            className="wo-btn"
            disabled={r.conditions.length >= 15}
            onClick={() =>
              edit({
                conditions: [
                  ...r.conditions,
                  {
                    field: '库存可用量',
                    op: '小于',
                    relative: '安全库存',
                    value: 1,
                  },
                ],
              })
            }
          >
            添加条件
          </button>
          <button
            className="wo-btn"
            onClick={() =>
              c.job.run('历史试运行', () =>
                show(trial(c.book, { ...r, enabled: true }, c.actor)),
              )
            }
          >
            历史试运行
          </button>
          <label>
            <input
              type="checkbox"
              checked={r.enabled}
              onChange={(e) => edit({ enabled: e.target.checked })}
            />
            启用
          </label>
          <button
            className="wo-btn primary"
            onClick={() =>
              c.job.run(
                '保存规则',
                async () => {
                  validateRule(r);
                  if (
                    r.enabled &&
                    r.action === '创建待办' &&
                    !(await c.ask.confirm(
                      '在线预检命中时会在本机按明细创建待办，同一规则版本和草稿行只创建一次。',
                      '启用待办规则？',
                      '启用',
                    ))
                  )
                    return false;
                  await c.save((b) => {
                    if (old) b.priorRules.unshift(old);
                    b.rules = [
                      { ...r, version: (old?.version ?? 0) + 1 },
                      ...b.rules.filter((v) => v.id !== r.id),
                    ];
                    b.priorRules = b.priorRules.slice(0, 1000);
                  }, '保存规则 ' + r.title);
                  set(preset(c.day));
                  show(undefined);
                },
                '已保存规则版本',
              )
            }
          >
            {old ? '保存新版本' : '保存规则'}
          </button>
          <button
            className="wo-btn"
            onClick={() => {
              set(preset(c.day));
              show(undefined);
            }}
          >
            新建
          </button>
        </div>
        {sample && (
          <>
            <Notice tone="info">
              历史试运行仅使用当时可用的采购分录，均价取此前 29
              天，不执行动作。历史库存等无依据的值留空。覆盖 {sample.length}{' '}
              行，命中 {sample.filter((v) => v.hit).length} 行，待核{' '}
              {sample.filter((v) => v.hit == null).length} 行。
            </Notice>
            <Table
              items={sample}
              columns={['单号', '日期', '结果', '依据']}
              render={(v) => [
                v.v.bill,
                v.v.date,
                v.hit == null ? '待核' : v.hit ? '命中' : '未命中',
                v.detail,
              ]}
            />
          </>
        )}
      </Card>
      <Card title="规则版本与执行日志">
        <Table
          items={[...c.book.rules, ...c.book.priorRules]}
          columns={['规则', '版本', '执行', '动作', '生效期', '操作']}
          render={(v) => [
            v.title,
            v.version,
            c.book.rules.includes(v)
              ? v.enabled
                ? '启用'
                : '已停用'
              : '历史版本',
            v.action,
            v.start + ' — ' + v.end,
            <button
              className="wo-btn"
              onClick={() => {
                set(v);
                show(undefined);
              }}
            >
              载入编辑
            </button>,
          ]}
        />
        <button
          className="wo-btn"
          disabled={c.demo || !c.online}
          onClick={() =>
            c.job.run('读取记录', async () => view((await loadTriggers()).rows))
          }
        >
          查看本机预检日志
        </button>
        {history && (
          <Table
            items={history}
            columns={[
              '时间',
              '经办人',
              '规则',
              '版本',
              '动作',
              '草稿',
              '行数',
              '样本',
            ]}
            render={(v) => [
              v.at,
              v.actor,
              v.title,
              v.version,
              v.action,
              v.draft,
              v.hits,
              v.details,
            ]}
          />
        )}
      </Card>
      <DataPane c={c} topic="orders" />
    </>
  );
}
export function Watch({ c }: { c: Desk }) {
  const values = useMemo(() => watchChanges(c.book, c.day), [c.book, c.day]);
  const found = new Set(values.map((v) => v.id));
  const unknown = c.data.watch.filter((t) => !found.has(t.id));
  const missing = useMemo(
    () => missingBaselines(c.book, values),
    [c.book, values],
  );
  return (
    <>
      <Card
        title="变动订阅"
        sub="按本机业务资料与上次确认的记录比较。刷新或导入资料后查看，缺少最新来源不会用零覆盖基线。库存按可用量，采购价格按组织、供方、规格、单位和币别区分。报价为本工作区共享，组织表示关注方，按起订量分档，仅看最新有效轮次。"
      >
        <DataPane c={c} topic="watch" opened={!c.data.watch.length} />
        <Notice tone="info">
          本次有 {values.filter((v) => v.hit).length} 项变动，
          {values.filter((v) => v.before == null).length} 项首次读取。
        </Notice>
        <Notice>
          {[
            unknown.length
              ? '未取得有效来源 · ' + unknown.map((v) => v.key).join('、')
              : '',
            missing.length
              ? missing.length +
                ' 项已确认的明细本次未取得，保留上次的值，不计入变化量'
              : '',
          ]
            .filter(Boolean)
            .join('。')}
        </Notice>
        <Table
          items={values}
          columns={['关注内容', '上次确认', '当前值', '变化量', '状态']}
          render={(v) => [
            v.label,
            v.before,
            v.value,
            v.direction,
            v.hit ? '达到阈值' : v.before == null ? '未建基线' : '未触发',
          ]}
        />
        <button
          className="wo-btn primary"
          disabled={!values.length}
          onClick={() =>
            c.job.run(
              '确认变化',
              () =>
                c.save((b) => acknowledge(b, c.actor, c.day), '确认订阅变化'),
              '已更新比较基线',
            )
          }
        >
          确认本次变化并更新基线
        </button>
      </Card>
      <Card title="订阅历史">
        <Table
          items={c.book.events.filter((e) => e.kind === '变动订阅')}
          columns={['时间', '经办人', '关注项', '变化']}
          render={(e) => [e.at, e.by, e.title, e.memo]}
        />
      </Card>
    </>
  );
}
