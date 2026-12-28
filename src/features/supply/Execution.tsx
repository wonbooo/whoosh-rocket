import { useState } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { Field, Metrics } from '../management/Kit';
import { DataPane } from './DataPane';
import type { Desk } from './context';
import { impact, tracking, performanceRate } from './business';
import { journal } from './records';
import type { Entry } from './catalog';
import { shift } from '../procurement/model';
import { copyText } from '../office/files';
const pct = (x?: number) => (x == null ? '无样本' : x.toFixed(1) + '%');
export function Execution({ c }: { c: Desk }) {
  const [q, filter] = useState(''),
    [id, select] = useState(''),
    [risk, only] = useState(false);
  const rows = tracking(c.book, c.day).filter(
    (t) =>
      (!risk || t.risk) &&
      [t.v.bill, t.v.supplier, t.v.item, t.v.buyer].join(' ').includes(q),
  );
  const v = rows.find((x) => x.v.id === id) ?? rows[0];
  return (
    <>
      <Metrics
        items={[
          ['当前分录', rows.length],
          [
            '原始交期准时率',
            pct(performanceRate(rows, (r) => r.original)),
            '已到齐且有原交期',
          ],
          [
            '承诺兑现率',
            pct(performanceRate(rows, (r) => r.agreed)),
            '已到齐且有承诺记录',
          ],
          ['待跟进', rows.filter((t) => t.risk).length],
        ]}
      />
      <div className="wo-row">
        <Field name="采购单、物料、供方或采购员" value={q} change={filter} />
        <label>
          <input
            type="checkbox"
            checked={risk}
            onChange={(e) => only(e.target.checked)}
          />{' '}
          仅看风险
        </label>
        <button
          className="wo-btn"
          onClick={() =>
            c.output('供应交付跟踪', [
              {
                name: '交期承诺',
                rows: [
                  [
                    '订单号',
                    '行号',
                    '物料',
                    '供应商',
                    '原交期',
                    '最近系统交期',
                    '首次承诺',
                    '最新承诺',
                    '修改次数',
                    '实际到齐日',
                    '风险',
                  ],
                  ...rows.map((r) => [
                    r.v.bill,
                    r.v.line,
                    r.v.item,
                    r.v.supplier,
                    r.v.due,
                    r.v.systemDue,
                    r.first?.due,
                    r.latest?.due,
                    Math.max(0, r.revisions.length - 1),
                    r.v.arrived,
                    r.risk,
                  ]),
                ],
              },
            ])
          }
        >
          导出交付表
        </button>
      </div>
      <Card
        title="承诺和实际交期"
        sub="原交期按首次导入保留。最新承诺优先，无承诺时依次取最近系统交期、原交期。请用原始合同核对首次导入日期。"
      >
        <Table
          items={rows}
          columns={[
            '详情',
            '订单号 / 分录',
            '供应商',
            '物料',
            '未入库量',
            '原交期',
            '最近系统交期',
            '首次承诺',
            '最新承诺',
            '承诺次数',
            '最新偏移天数',
            '实际到齐',
            '风险',
          ]}
          render={(r) => [
            <button
              className="wo-btn sm"
              aria-pressed={r === v}
              onClick={() => select(r.v.id)}
            >
              追踪
            </button>,
            r.v.bill + ' / ' + r.v.line,
            r.v.supplier,
            r.v.item,
            r.v.pending,
            r.v.due,
            r.v.systemDue,
            r.first?.due,
            r.latest?.due,
            r.revisions.length,
            r.difference,
            r.v.arrived,
            r.risk,
          ]}
        />
        {v && (
          <>
            <div className="wo-row">
              <strong>
                {v.v.bill} / {v.v.line} · {v.v.item}
              </strong>
              <button
                className="wo-btn sm"
                disabled={!v.active}
                onClick={() =>
                  c.job.run(
                    '复制催交',
                    () =>
                      copyText(
                        v.v.supplier +
                          '，请确认订单 ' +
                          v.v.bill +
                          ' 第 ' +
                          v.v.line +
                          ' 行 ' +
                          v.v.item +
                          ' 剩余 ' +
                          v.v.pending +
                          v.v.unit +
                          ' 的交付计划。原交期 ' +
                          v.v.due +
                          '，最新约定 ' +
                          v.due +
                          '。请反馈到货日期及变化原因。',
                      ),
                    '已复制催交内容',
                  )
                }
              >
                复制催交内容
              </button>
              <button
                className="wo-btn sm"
                disabled={!v.active}
                onClick={() =>
                  c.job.run(
                    '交期记录',
                    async () => {
                      const due = await c.ask.prompt(
                        '请填写供应商书面承诺的到货日期 YYYY-MM-DD',
                        '记录新承诺',
                        v.due,
                      );
                      if (!due) return false;
                      const reason = await c.ask.prompt(
                        '记录供应商联系人、延期原因和依据',
                        '承诺依据',
                      );
                      if (!reason?.trim()) return false;
                      const { entry } = await import('./records');
                      await c.save(
                        (b) =>
                          b.data.promises.push(
                            entry(
                              'promises',
                              {
                                org: v.v.org,
                                bill: v.v.bill,
                                line: v.v.line,
                                date: c.day,
                                revision: (v.latest?.revision ?? 0) + 1,
                                due,
                                reason,
                                operator: c.actor,
                              },
                              c.actor,
                            ),
                          ),
                        v.v.bill + ' 新增承诺',
                      );
                    },
                    '已记录承诺',
                  )
                }
              >
                新增承诺
              </button>
              <button
                className="wo-btn sm"
                disabled={!v.risk}
                onClick={() =>
                  c.job.run(
                    '登记整改',
                    async () => {
                      const who = await c.ask.prompt(
                        '本机创建供应商整改记录，填写负责人',
                        '升级处理',
                        c.actor,
                      );
                      if (!who) return false;
                      const { entry } = await import('./records');
                      await c.save(
                        (b) =>
                          b.data.remedy.push(
                            entry(
                              'remedy',
                              {
                                ref:
                                  '交付-' + v.v.id + '-' + v.revisions.length,
                                supplier: v.v.supplier,
                                item: v.v.item,
                                risk: v.risk + ' · ' + v.v.bill,
                                assignee: who,
                                due: shift(c.day, 1),
                                state: '待处理',
                              },
                              c.actor,
                            ),
                          ),
                        v.v.bill + ' 交付风险升级',
                      );
                    },
                    '已进入供应商整改台账',
                  )
                }
              >
                登记整改
              </button>
            </div>
            <Table
              items={v.revisions}
              columns={['序次', '登记日', '承诺交期', '依据', '经办人']}
              render={(x) => [x.revision, x.date, x.due, x.reason, x.operator]}
            />
            <Table
              items={v.affected}
              columns={['可能受影响的需求', '单号', '数量', '期限', '优先级']}
              empty="没有发现同仓同货主的更早需求"
              render={(x) => [x.kind, x.bill, x.qty, x.due, x.priority]}
            />
          </>
        )}
      </Card>
      <Changes c={c} />
      <DataPane c={c} topic="orders" />
      <DataPane c={c} topic="promises" />
      <DataPane c={c} topic="demand" />
    </>
  );
}
function Changes({ c }: { c: Desk }) {
  const [key, set] = useState('');
  const list = c.data.changes;
  const current = list.find((v) => v.id === key) ?? list[0];
  return (
    <Card
      title="采购变更跟踪"
      sub="原单需已导入采购执行表。分批填写 YYYY-MM-DD=数量,YYYY-MM-DD=数量。此处只登记外部审批与执行凭证，保留原单。"
    >
      <DataPane c={c} topic="changes" />
      <Table
        items={list}
        columns={[
          '查看',
          '申请编号',
          '订单号',
          '分录',
          '变更类型',
          '原因',
          '申请人',
        ]}
        render={(v) => [
          <button
            className="wo-btn sm"
            aria-pressed={current === v}
            onClick={() => set(v.id)}
          >
            评估
          </button>,
          v.ref,
          v.bill,
          v.line,
          v.kind,
          v.reason,
          v.applicant,
        ]}
      />
      {current && <Change key={current.id} c={c} x={current} />}
    </Card>
  );
}
function Change({ c, x }: { c: Desk; x: Entry<'changes'> }) {
  let result: ReturnType<typeof impact>;
  try {
    result = impact(c.book, x);
  } catch (e) {
    return <Notice>{(e as Error).message}</Notice>;
  }
  const { p, issues, diff, risk, changes } = result;
  const prior = c.book.events.filter(
    (e) => e.kind === '采购变更' && e.ref === x.ref,
  );
  const binding = x.id + '|' + x.at + '|' + p.id + '|' + p.at;
  const record = prior.find((e) => e.binding === binding),
    status = record?.status;
  const action = (label: string) =>
    c.job.run(
      '记录变更',
      async () => {
        const author = await c.ask.prompt(
          '填写外部核准人或执行人，保留审批编号和凭证。',
          '核对人',
        );
        if (!author) return false;
        if (label === '通过' && author.trim() === x.applicant.trim())
          throw Error('申请人不可自批');
        const memo = await c.ask.prompt(
          '请填写外部单据编号与核实结果。原单不会被修改。',
          label + '依据',
        );
        if (!memo?.trim()) return false;
        await c.save(
          (b) => {
            journal(
              b,
              c.actor,
              '采购变更',
              x.ref,
              x.kind + ' · ' + p.bill + ' ' + p.line,
              changes + ' · ' + author + ' · ' + memo,
              label,
              { amount: diff, currency: p.currency, binding },
            );
          },
          x.ref + ' ' + label,
        );
      },
      '已记录核对结果',
    );
  return (
    <section className="sp-highlight">
      <h3>
        {x.ref} · {status || '待核对'}
      </h3>
      <p>数量、含税价、交期、供应商 · {changes}</p>
      <p>
        差额 {diff} {p.currency} · 入库 {p.stocked} · 未入库 {p.pending} · 合同{' '}
        {p.contract || '待核实'}
      </p>
      <Notice tone="info">{risk.join('、')}</Notice>
      <Notice>{issues.join('、')}</Notice>
      <div className="wo-row">
        <button
          className="wo-btn"
          onClick={() =>
            c.output('变更复核 ' + x.ref, [
              {
                name: '变更评估',
                rows: [
                  [
                    '申请编号',
                    '原单',
                    '分录',
                    '变更前后',
                    '差额',
                    '币别',
                    '依据',
                    '影响',
                    '状态',
                  ],
                  [
                    x.ref,
                    p.bill,
                    p.line,
                    changes,
                    diff,
                    p.currency,
                    x.reason,
                    [...issues, ...risk].join('、'),
                    status || '待核',
                  ],
                ],
              },
            ])
          }
        >
          导出变更复核单
        </button>
        {(!status || status === '退回') && (
          <button
            className="wo-btn"
            disabled={!!issues.length}
            onClick={() => action('通过')}
          >
            登记审批通过
          </button>
        )}
        {status !== '执行已核' && (
          <button className="wo-btn" onClick={() => action('退回')}>
            登记退回
          </button>
        )}
        {status === '通过' && (
          <button className="wo-btn primary" onClick={() => action('执行已核')}>
            登记执行结果
          </button>
        )}
      </div>
      <Table
        items={prior}
        columns={['时间', '经办', '状态', '依据']}
        render={(e) => [e.at, e.by, e.status, e.memo]}
      />
    </section>
  );
}
