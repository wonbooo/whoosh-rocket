import { useState } from 'react';
import { Card, Table, Notice } from '../office/Common';
import { Field, Pick, Metrics } from '../management/Kit';
import { DataPane } from './DataPane';
import { ratings, risks, dimensions } from './suppliers';
import { daysBetween, by, sum } from './planning';
import { reconcile, sign } from './business';
import { entry, journal, sheet } from './records';
import { money, shift } from '../procurement/model';
import type { Desk } from './context';
export function Suppliers({ c }: { c: Desk }) {
  const [month, select] = useState(c.day.slice(0, 7)),
    [year, annual] = useState(false),
    [weights, change] = useState(c.book.weights);
  const current = year ? month.slice(0, 4) : month;
  const prev = year
    ? String(+current - 1)
    : shift(month + '-01', -1).slice(0, 7);
  const rows = ratings(c.book, current, c.day),
    prior = ratings(c.book, prev, c.day),
    warnings = risks(c.book, c.day);
  const headers = [
    '供应商',
    '分级',
    '综合分',
    '样本权重 %',
    '上期',
    '排名变化与原因',
    ...dimensions,
  ];
  const values = (v: (typeof rows)[number], index: number) => {
    const before = prior.find((p) => p.supplier === v.supplier);
    const reason = before
      ? v.values
          .map((n, i) =>
            n != null && before.values[i] != null && n < before.values[i]!
              ? dimensions[i] + ' -' + money(before.values[i]! - n)
              : '',
          )
          .filter(Boolean)
          .join('、')
      : '';
    return [
      v.supplier,
      v.level,
      v.score,
      v.coverage,
      before?.score,
      before
        ? '排名变化 ' + (prior.indexOf(before) - index) + ' ' + reason
        : '本期新增',
      ...v.values.map((n) => (n == null ? '无样本' : money(n))),
    ];
  };
  return (
    <>
      <Metrics
        items={[
          ['参评供方', rows.length],
          ['A级供方', rows.filter((v) => v.level === 'A').length],
          ['D级需复查', rows.filter((v) => v.level === 'D').length],
          ['当前风险', warnings.length],
        ]}
      />
      <Card
        title="供方排名与改善"
        sub="按采购业务日期归期。质量按合计合格数除检验数，价格按同单位、同规格、同币别最低成交价占比，交付按原始交期，稳定性看承诺是否推迟。缺项按有样本权重重新计算。"
      >
        <div className="wo-row">
          <Field
            name="月份"
            type="month"
            value={month}
            change={(v) => {
              if (v) select(v);
            }}
          />
          <label>
            <input
              type="checkbox"
              checked={year}
              onChange={(e) => annual(e.target.checked)}
            />{' '}
            年度排名
          </label>
          <button
            className="wo-btn"
            onClick={() =>
              c.output(current + '供应商绩效', [
                { name: '绩效评价', rows: [headers, ...rows.map(values)] },
                {
                  name: '风险明细',
                  rows: [
                    ['供应商', '物料', '类别', '原因', '建议', '来源'],
                    ...warnings.map((v) => [
                      v.supplier,
                      v.item,
                      v.code,
                      v.reason,
                      v.next,
                      v.ref,
                    ]),
                  ],
                },
                sheet('remedy', c.data.remedy, false),
              ])
            }
          >
            导出绩效报告
          </button>
        </div>
        <details>
          <summary>调整权重和分级标准说明</summary>
          <p className="wo-sub">
            A级 ≥90，B级 ≥80，C级 ≥65，D级低于
            65。缺乏样本不评级。建议结合样本覆盖率判断。
          </p>
          <div className="wo-filter">
            {dimensions.map((k, i) => (
              <Field
                key={k}
                name={k + ' %'}
                min={0}
                max={100}
                type="number"
                value={weights[i]}
                change={(v) =>
                  change(weights.map((w, j) => (i === j ? Number(v) : w)))
                }
              />
            ))}
            <button
              className="wo-btn"
              disabled={sum(weights, (n) => n) !== 100}
              onClick={() =>
                c.job.run(
                  '更新评分',
                  () =>
                    c.save((b) => {
                      b.weights = weights;
                    }, '调整供方权重'),
                  '评分已重算',
                )
              }
            >
              保存权重
            </button>
          </div>
        </details>
        <Table columns={headers} items={rows} render={values} />
      </Card>
      <Card
        title="供应风险清单"
        sub="按已载入资料识别当前交期、质量、资质、单一来源、报价、集中度和资金风险。"
      >
        <Table
          items={warnings}
          columns={['供应商', '物料', '风险', '原因', '建议', '关联', '操作']}
          render={(v) => [
            v.supplier,
            v.item,
            v.code,
            v.reason,
            v.next,
            v.ref,
            <button
              className="wo-btn sm"
              onClick={() =>
                c.job.run(
                  '创建整改',
                  async () => {
                    const who = await c.ask.prompt(
                      '请填写责任人',
                      '创建整改任务',
                      c.actor,
                    );
                    if (!who) return false;
                    await c.save((b) => {
                      b.data.remedy.push(
                        entry(
                          'remedy',
                          {
                            ref: crypto.randomUUID(),
                            supplier: v.supplier,
                            item: v.item,
                            risk: v.code + ' · ' + v.reason,
                            assignee: who,
                            due: shift(c.day, 7),
                            state: '待处理',
                            note: v.next,
                            before: rows.find((r) => r.supplier === v.supplier)
                              ?.score,
                          },
                          c.actor,
                        ),
                      );
                    }, '新建供应风险整改');
                  },
                  '已创建整改任务',
                )
              }
            >
              登记整改
            </button>,
          ]}
        />
      </Card>
      <DataPane c={c} topic="performance" />
      <DataPane c={c} topic="remedy" />
      <DataPane c={c} topic="orders" />
    </>
  );
}
export function Statements({ c }: { c: Desk }) {
  const [month, choose] = useState(c.day.slice(0, 7)),
    [vendor, change] = useState(''),
    [tolerance, adjust] = useState(0.01),
    [all, show] = useState(false);
  const companies = [
    ...new Set([...c.data.ledger, ...c.data.statement].map((t) => t.supplier)),
  ].sort();
  const rows = reconcile(c.book, month, vendor, tolerance),
    errors = rows.filter((t) => t.issues.length),
    open = c.data.cases.filter(
      (v) =>
        v.month <= month &&
        v.state !== '已完成' &&
        (!vendor || v.supplier === vendor),
    );
  const header = [
    '供应商',
    '类型',
    '凭证',
    '分录',
    '订单',
    '物料',
    '我方金额',
    '供方金额',
    '差异',
    '币别',
    '核对结果',
  ];
  const values = (r: (typeof rows)[number]) => [
    r.v.supplier,
    r.v.kind,
    r.v.doc,
    r.v.entry,
    r.v.bill,
    r.v.item,
    r.ours,
    r.theirs,
    r.delta,
    r.v.currency,
    r.issues.join('、') || '相符',
  ];
  const ledger = c.data.ledger.filter(
    (v) => v.date.startsWith(month) && (!vendor || v.supplier === vendor),
  );
  const scope = month + ' ' + vendor;
  return (
    <>
      <DataPane c={c} topic="ledger" />
      <DataPane c={c} topic="statement" />
      <Card
        title="供应商月度对账"
        sub="按组织、供方、凭证和分录逐笔匹配。退货、折让、扣款、红票等使用正数登记，由系统扣减。数量和单价独立精确比较。"
      >
        <div className="wo-row">
          <Field
            name="月份"
            value={month}
            type="month"
            change={(v) => v && choose(v)}
          />
          <Pick
            name="供应商"
            value={vendor}
            items={['', ...companies]}
            change={change}
          />
          <Field
            name="金额容差"
            min={0}
            type="number"
            value={tolerance}
            change={(v) => adjust(Math.max(0, Number(v)))}
          />
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => show(e.target.checked)}
            />{' '}
            显示相符行
          </label>
          <button
            className="wo-btn"
            disabled={!vendor || !ledger.length}
            onClick={() =>
              c.output(scope + ' 月度对账单', [sheet('statement', ledger)])
            }
          >
            导出供方回填表
          </button>
          <button
            className="wo-btn"
            onClick={() =>
              c.output(scope + ' 对账结果', [
                { name: '逐行核对', rows: [header, ...rows.map(values)] },
                sheet('cases', open, false),
              ])
            }
          >
            导出差异明细
          </button>
          <button
            className="wo-btn primary"
            disabled={
              !vendor || !rows.length || !!errors.length || !!open.length
            }
            onClick={() =>
              c.job.run(
                '确认对账',
                async () => {
                  const memo = await c.ask.prompt(
                    '登记双方确认依据或文件编号',
                    '确认 ' + scope,
                  );
                  if (!memo?.trim()) return false;
                  await c.save((b) => {
                    journal(
                      b,
                      c.actor,
                      '月度对账',
                      scope,
                      rows.length + ' 条已核对',
                      memo,
                      '已确认',
                    );
                  }, '登记对账确认 ' + scope);
                },
                '已记录本次确认',
              )
            }
          >
            对账确认
          </button>
        </div>
        <Metrics
          items={[
            ['分录组', rows.length],
            ['存在差异', errors.length],
            ['跨期未解决', open.filter((x) => x.month < month).length],
            [
              '处理逾期',
              open.filter((x) => daysBetween(c.day, x.due) > 0).length,
            ],
          ]}
        />
        {!vendor && (
          <Notice tone="info">
            选择一家供应商后可导出该供方的回填表或登记确认。
          </Notice>
        )}
        <Table
          items={[
            ...by(ledger, (t) =>
              JSON.stringify([t.org, t.currency, t.supplier, t.kind]),
            ).values(),
          ]}
          columns={['组织', '供应商', '币别', '业务类型', '净额', '税额']}
          render={(g) => [
            g[0].org,
            g[0].supplier,
            g[0].currency,
            g[0].kind,
            money(sum(g, (t) => sign(t.kind) * t.amount)),
            money(sum(g, (t) => sign(t.kind) * t.tax)),
          ]}
        />
        <Table
          items={all ? rows : errors}
          columns={[...header, '跟进']}
          render={(r) => [
            ...values(r),
            !!r.issues.length && (
              <button
                className="wo-btn sm"
                onClick={() =>
                  c.job.run(
                    '转入差异处理',
                    () =>
                      c.save(
                        (b) =>
                          b.data.cases.push(
                            entry(
                              'cases',
                              {
                                ref: month + '-' + r.v.id,
                                month,
                                supplier: r.v.supplier,
                                doc: r.v.doc,
                                difference: r.issues.join('、'),
                                assignee: c.actor,
                                due: shift(c.day, 5),
                                state: '待处理',
                              },
                              c.actor,
                            ),
                          ),
                        '登记对账差异 ' + r.v.doc,
                      ),
                    '已登记待处理差异',
                  )
                }
              >
                跟进
              </button>
            ),
          ]}
        />
        <details>
          <summary>当前和历史未结差异 · {open.length}</summary>
          <Table
            items={open}
            columns={[
              '月份',
              '供应商',
              '凭证',
              '差异',
              '责任人',
              '期限',
              '状态',
            ]}
            render={(v) => [
              v.month,
              v.supplier,
              v.doc,
              v.difference,
              v.assignee,
              v.due,
              v.state,
            ]}
          />
        </details>
      </Card>
      <DataPane c={c} topic="cases" />
    </>
  );
}
