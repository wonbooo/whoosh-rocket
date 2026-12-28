import { z } from 'zod';
import { useState } from 'react';
import {
  policySchema,
  quotaSchema,
  ordinary,
  kinds,
  actions,
  type MemberPolicy,
  type Limit,
} from '../../../team/policy.mjs';
import { useDecision } from '@/components/shared/useDecision';
import { sendTeam, type Team, roleName } from './client';
import { Card, Notice, Table } from '../office/Common';
import { useAction } from '../office/useAction';
import { batchLabels } from '../orders/types';
import { actionLabels } from '../orders/batches';
const reply = z.object({
  version: z.number().int(),
  day: z.string(),
  members: z.array(
    z.object({ member: z.string(), version: z.number(), policy: policySchema }),
  ),
  limits: z.array(quotaSchema),
  usage: z.array(
    z.object({
      id: z.string(),
      amount: z.number(),
      qty: z.string(),
      valid: z.boolean(),
    }),
  ),
});
type Config = z.infer<typeof reply>;
type Props = { d: Team; sync: () => Promise<void> };
const flags = [
  ['price', '查看团队订单价格'],
  ['editPrice', '手工调价'],
  ['export', '导出文件'],
  ['rules', '维护规则与下单设置'],
  ['restore', '恢复业务备份'],
  ['approve', '主管复核'],
] as const;
const amounts = [
  ['single', '单笔上限'],
  ['daily', '当日累计'],
  ['monthly', '当月累计'],
  ['approval', '主管复核上限'],
  ['reviewAbove', '达到此金额需主管复核'],
] as const;
const scopes = [
  ['departments', '部门'],
  ['suppliers', '供应商'],
  ['warehouses', '仓库'],
] as const;
const value = (data: FormData, k: string) => String(data.get(k) ?? '').trim();
function cents(data: FormData, k: string) {
  const v = value(data, k);
  if (!v) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0 || Number(v) > 9e12)
    throw Error('金额须大于零并且最多保留两位小数，不限时请留空');
  return Math.round(Number(v) * 100);
}
const show = (n: number | null) => (n === null ? '' : (n / 100).toFixed(2));
function field(name: string, title: string, v = '', placeholder = '') {
  return (
    <label key={name} className="wo-label">
      {title}
      <input
        className="wo-field"
        name={name}
        placeholder={placeholder}
        defaultValue={v}
      />
    </label>
  );
}
function parsePolicy(data: FormData) {
  const p = ordinary();
  for (const [k] of scopes)
    p[k] = [
      ...new Set(
        value(data, k)
          .split(/[,，;；\n]/)
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    ];
  for (const [k] of flags) p[k] = data.has(k);
  for (const [k] of amounts) p[k] = cents(data, k);
  p.kinds = kinds.filter((k) => data.has(k));
  p.actions = actions.filter((k) => data.has(k));
  p.currency = value(data, 'currency');
  if (!policySchema.safeParse(p).success)
    throw Error('请核对币别、金额和编码范围，每项最多 150 个编码');
  return p;
}
function Current({ p }: { p: MemberPolicy }) {
  return (
    <div className="wo-stack">
      <div className="wo-row">
        {scopes.map(([k, n]) => (
          <span key={k}>
            {n} · {p[k].join('、') || '不限'}
          </span>
        ))}
      </div>
      <p>
        单据 · {p.kinds.map((k) => batchLabels[k].form).join('、') || '不允许'}{' '}
        · 操作 · {p.actions.map((k) => actionLabels[k]).join('、') || '不允许'}
      </p>
      <p>
        附加限制 ·{' '}
        {flags
          .filter(([k]) => !p[k])
          .map(([, v]) => '禁止' + v)
          .join('，') || '未单独限制'}
      </p>
      <p>
        金额 ·{' '}
        {amounts
          .filter(([k]) => p[k])
          .map(([k, t]) => t + ' ' + show(p[k]) + ' ' + p.currency)
          .join('，') || '无个人上限'}
      </p>
    </div>
  );
}
const emptyLimit = (): Limit => ({
  id: crypto.randomUUID(),
  name: '',
  enabled: true,
  period: '月',
  currency: 'CNY',
  supplier: '',
  department: '',
  contract: '',
  cap: null,
  qty: null,
  unit: '',
});
export default function Permissions({ d, sync }: Props) {
  const [data, set] = useState<Config>(),
    [member, choose] = useState(''),
    [q, edit] = useState<Limit>();
  const job = useAction(),
    ask = useDecision();
  const read = async () => {
    const v = reply.parse(await sendTeam('policyList'));
    set(v);
    edit(undefined);
  };
  const list = d.members.filter((v) => v.enabled && v.role !== 'admin');
  const selected = list.find((v) => v.id === member) ?? list[0];
  const current = data?.members.find((v) => v.member === selected?.id);
  const p = current?.policy;
  const save = async (
    type: 'policySet' | 'quotaSet',
    input: Record<string, unknown>,
    name: string,
  ) => {
    const note = await ask.prompt(
      '修改会立即影响原团队所有设备。请记录原因和依据。',
      name,
      '',
    );
    if (!note?.trim()) return false;
    await sendTeam(type, { ...input, note: note.trim() });
    await read();
    await sync();
  };
  if (!d.access)
    return (
      <Notice tone="info">
        当前服务未提供细分权限，请先更新自建团队服务。
      </Notice>
    );
  return (
    <>
      {ask.dialog}
      <Card
        title="本组织团队权限"
        sub="成员范围控制团队共享的订单和受保护设备上的业务操作。金蝶自身的查询和写入权限由原账号决定。请在所有发单设备启用团队防重。"
        action={
          d.me.role === 'admin' && (
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() => job.run('读取权限', read)}
            >
              读取权限与额度
            </button>
          )
        }
      >
        <Current p={d.access.policy} />
        <Notice>{job.error}</Notice>
      </Card>
      {data && d.me.role === 'admin' && (
        <>
          <Card
            title="成员授权"
            sub="仅管理员可调整非管理员的附加限制，角色权限仍然有效。编码以逗号分隔，空白代表不再缩小范围。金额单位为元，按北京时间计算自然日和月。"
          >
            {selected ? (
              <select
                className="wo-field"
                aria-label="授权成员"
                value={selected.id}
                onChange={(e) => choose(e.target.value)}
              >
                {list.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {roleName[v.role]}
                  </option>
                ))}
              </select>
            ) : (
              <p>暂无可配置成员。</p>
            )}
            {p && current && (
              <form
                key={current.member + current.version}
                className="wo-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void job.run(
                    '设置权限',
                    () =>
                      save(
                        'policySet',
                        {
                          member: current.member,
                          version: current.version,
                          policy: parsePolicy(f),
                        },
                        '更新 ' + selected.name + ' 的授权',
                      ),
                    '成员权限已更新',
                  );
                }}
              >
                <div className="wo-filter">
                  {scopes.map(([k, n]) =>
                    field(k, n + '编码范围', p[k].join(','), '不限'),
                  )}
                </div>
                <div className="wo-row">
                  {kinds.map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        name={k}
                        defaultChecked={p.kinds.includes(k)}
                      />{' '}
                      {batchLabels[k].form}
                    </label>
                  ))}
                </div>
                <div className="wo-row">
                  {actions.map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        name={k}
                        defaultChecked={p.actions.includes(k)}
                      />{' '}
                      {actionLabels[k]}
                    </label>
                  ))}
                </div>
                <div className="wo-row">
                  {flags.map(([k, n]) => (
                    <label key={k}>
                      <input type="checkbox" name={k} defaultChecked={p[k]} />{' '}
                      {n}
                    </label>
                  ))}
                </div>
                <div className="wo-filter">
                  {field('currency', '授权币别', p.currency)}
                  {amounts.map(([k, t]) => field(k, t, show(p[k]), '不限'))}
                </div>
                <button
                  type="submit"
                  className="wo-btn primary"
                  disabled={!!job.busy}
                >
                  保存成员授权
                </button>
              </form>
            )}
          </Card>
          <Card
            title="共享预算与合同额度"
            sub={
              '统计至 ' +
              data.day +
              '。只统计启用额度登记后上报的创建记录。待核和处理中持续占用，明确失败才释放。多项规则同时匹配时分别校验。'
            }
            action={
              <button className="wo-btn" onClick={() => edit(emptyLimit())}>
                增加额度
              </button>
            }
          >
            <Table
              items={data.limits}
              columns={[
                '名称',
                '范围',
                '周期',
                '已占金额 / 上限',
                '已占数量 / 上限',
                '操作',
              ]}
              render={(v) => {
                const u = data.usage.find((t) => t.id === v.id);
                return [
                  v.name + (v.enabled ? '' : ' · 已停用'),
                  [v.department, v.supplier, v.contract]
                    .filter(Boolean)
                    .join(' · ') || '全组织',
                  v.period,
                  !u?.valid
                    ? '口径待核'
                    : v.cap
                      ? show(u.amount) + ' / ' + show(v.cap) + ' ' + v.currency
                      : '不限',
                  v.qty && u?.valid
                    ? Number(u.qty) + ' / ' + v.qty + ' ' + v.unit
                    : '—',
                  <button className="wo-btn sm" onClick={() => edit(v)}>
                    编辑
                  </button>,
                ];
              }}
            />
            {q && (
              <form
                className="wo-stack"
                key={q.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void job.run(
                    '保存共享额度',
                    () => {
                      const next = quotaSchema.safeParse({
                        ...q,
                        name: value(f, 'name'),
                        period: value(f, 'period'),
                        cap: cents(f, 'cap'),
                        qty: value(f, 'qty') || null,
                        currency: value(f, 'currency'),
                        unit: value(f, 'unit'),
                        supplier: value(f, 'supplier'),
                        department: value(f, 'department'),
                        contract: value(f, 'contract'),
                        enabled: f.has('enabled'),
                      });
                      if (!next.success)
                        throw Error(
                          '请核对额度名称、币别和金额或数量，数量上限须指定单位',
                        );
                      return save(
                        'quotaSet',
                        {
                          version: data.version,
                          limits: [
                            ...data.limits.filter((v) => v.id !== q.id),
                            next.data,
                          ],
                        },
                        '变更共享额度 · ' + next.data.name,
                      );
                    },
                    '共享额度已保存',
                  );
                }}
              >
                <div className="wo-filter">
                  {field('name', '名称', q.name)}
                  {field('department', '部门编码', q.department, '不限')}
                  {field('supplier', '供应商编码', q.supplier, '不限')}
                  {field('contract', '合同编号', q.contract, '不限')}
                  <label className="wo-label">
                    占用周期
                    <select
                      className="wo-field"
                      name="period"
                      defaultValue={q.period}
                    >
                      {['月', '季', '年', '累计'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="wo-filter">
                  {field('currency', '币别', q.currency)}
                  {field('cap', '金额上限', show(q.cap))}
                  {field('qty', '数量上限', q.qty ?? '')}
                  {field('unit', '单位编码', q.unit)}
                  <label>
                    <input
                      type="checkbox"
                      name="enabled"
                      defaultChecked={q.enabled}
                    />{' '}
                    启用
                  </label>
                </div>
                <div className="wo-row">
                  <button
                    type="button"
                    className="wo-btn"
                    onClick={() => edit(undefined)}
                  >
                    取消
                  </button>
                  <button
                    className="wo-btn primary"
                    disabled={!!job.busy}
                    type="submit"
                  >
                    保存额度
                  </button>
                </div>
              </form>
            )}
          </Card>
        </>
      )}
    </>
  );
}
