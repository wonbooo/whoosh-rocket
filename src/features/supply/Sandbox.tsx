import { useState } from 'react';
import { Card, Notice, Table } from '../office/Common';
import { Field, Pick } from '../management/Kit';
import { lineAmount } from '../procurement/amounts';
import { buildPlan, standard, planDraft } from './planning';
import { activeBids, allocate, assignedRows } from './allocation';
import { journal } from './records';
import { entry } from './records';
import type { Desk } from './context';
import { skuKey } from './catalog';
import { shift } from '../procurement/model';
const phases = [
  '计划',
  '预检',
  '审批',
  '发送',
  '待核实',
  '到货',
  '对账',
  '完成',
] as const;
export default function Sandbox({ c }: { c: Desk }) {
  const [qty, change] = useState(270),
    [approved, decide] = useState('通过'),
    [result, reply] = useState('回执不明'),
    [verified, confirm] = useState('已创建');
  if (!c.demo)
    return (
      <Card title="业务演练">
        <p>
          加载虚构资料，练习拆分、审批、断网核单和供应商对账。退出演练回到本机资料。
        </p>
        <button className="wo-btn primary" onClick={() => c.switchDemo()}>
          开启独立演练
        </button>
      </Card>
    );
  const log = c.book.events.filter((t) => t.kind === '演练步骤');
  const phase = phases.find((t) => t === log[0]?.status) ?? '计划';
  const p = buildPlan(c.book, c.day, standard).find(
    (t) => !t.problems.length && t.qty > 0,
  );
  const bids = p
    ? activeBids(c.book, c.day).filter(
        (v) => skuKey(p.r) === skuKey(v) && p.r.currency === v.currency,
      )
    : [];
  const plan = p ? allocate(bids, p.qty, c.day, p.due, '总价最低') : undefined;
  const next = () =>
    c.job.run('模拟', async () => {
      let to: (typeof phases)[number] =
          phases[Math.min(phases.length - 1, phases.indexOf(phase) + 1)],
        note = '';
      if (phase === '计划') {
        if (!p || !plan || plan.short)
          throw Error('当前演练缺少可分配的资料，请重置演练');
        change(p.qty);
        note =
          '建议 ' +
          p.qty +
          p.r.unit +
          '，分配 ' +
          plan.parts.map((v) => v.bid.supplier + ' ' + v.qty).join('、');
      }
      if (phase === '预检') {
        if (!p || !plan || qty !== p.qty)
          throw Error('模拟预检已拦截。合计必须等于原始需求 ' + p?.qty);
        const rows = assignedRows(planDraft(p, c.day), plan.parts, c.day);
        note = rows.length + ' 行已通过数量及价格匹配';
      }
      if (phase === '审批') {
        note = '主管 ' + approved;
        if (approved === '退回') to = '预检';
      }
      if (phase === '发送') {
        note = result;
        to =
          result === '成功'
            ? '到货'
            : result === '明确失败'
              ? '预检'
              : '待核实';
      }
      if (phase === '待核实') {
        note = '模拟查原单 · ' + verified;
        to = verified === '已创建' ? '到货' : '预检';
      }
      if (phase === '到货') note = '模拟入库完成，核实实际到货量及原始交期';
      if (phase === '对账') note = '已完成复核，可在月度对账查看示例单价差异';
      await c.save((b) => {
        if (
          (phase === '发送' || phase === '待核实') &&
          to === '到货' &&
          p &&
          plan
        )
          for (const part of plan.parts) {
            const v = part.bid;
            b.data.orders.push(
              entry(
                'orders',
                {
                  ...p.r,
                  ...v,
                  date: c.day,
                  qty: part.qty,
                  org: p.r.org,
                  bill: '练习-' + v.id.slice(0, 8),
                  line: '1',
                  buyer: c.actor,
                  due: part.eta,
                  stocked: 0,
                  returned: 0,
                  pending: part.qty,
                  status: '执行中',
                },
                c.actor,
                '演练',
              ),
            );
          }
        if (phase === '到货')
          for (const t of b.data.orders.filter(
            (t) => t.origin === '演练' && t.bill.startsWith('练习-'),
          )) {
            t.arrived = shift(c.day, 0);
            t.stocked = t.qty;
            t.pending = 0;
            t.status = '已完成';
            b.data.ledger.push(
              entry(
                'ledger',
                {
                  ...t,
                  doc: '入库-' + t.bill,
                  entry: '1',
                  kind: '入库',
                  tax: 0,
                  amount: lineAmount(t.qty, t.price),
                },
                c.actor,
                '演练',
              ),
            );
          }
        journal(b, c.actor, '演练步骤', '练习采购', phase, note, to);
      }, '模拟 ' + phase);
    });
  return (
    <>
      <Notice tone="info">
        完全本地模拟。无金蝶请求，不会产生真实采购订单。所有步骤只修改演练副本。
      </Notice>
      <Card
        title={'第 ' + (phases.indexOf(phase) + 1) + ' 步 · ' + phase}
        sub={phases.join(' → ')}
      >
        {p && (
          <p>
            {p.r.item} · {p.r.warehouse} · 缺口 {p.gap} · 按包装取整 {p.qty} ·
            推荐含运 {plan?.amount} {p.r.currency}
          </p>
        )}
        {phase === '预检' && (
          <Field
            name="尝试输入超出需求的数量"
            value={qty}
            type="number"
            change={(v) => change(+v)}
          />
        )}
        {phase === '审批' && (
          <Pick
            name="模拟主管决定"
            value={approved}
            change={decide}
            items={['通过', '退回']}
          />
        )}
        {phase === '发送' && (
          <Pick
            name="模拟回执"
            value={result}
            change={reply}
            items={['成功', '回执不明', '明确失败']}
          />
        )}
        {phase === '待核实' && (
          <>
            <Notice>
              回执不明时不能直接重试。先查原单，再根据实际情况记录核对结论。
            </Notice>
            <Pick
              name="模拟核实结果"
              value={verified}
              change={confirm}
              items={['已创建', '核实未生效']}
            />
          </>
        )}
        <button
          className="wo-btn primary"
          disabled={phase === '完成'}
          data-guide="practice-step"
          data-help-detail={phase}
          onClick={next}
        >
          {phase === '完成'
            ? '演练完成'
            : phase === '待核实'
              ? '核对模拟原单'
              : '执行本步演练'}
        </button>
        <Table
          items={log}
          columns={['阶段', '结果', '进入步骤']}
          render={(t) => [t.title, t.memo, t.status]}
        />
      </Card>
    </>
  );
}
