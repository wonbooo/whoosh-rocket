import { Link } from 'react-router-dom';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { useState, useMemo } from 'react';
import { CircleDashed, CircleCheck, TriangleAlert } from 'lucide-react';
import { Card, Notice, Table } from '../office/Common';
import type { Sheet } from '../office/files';
import { fmt } from '../insights/lines';
import { type Book, ref } from './model';
import { Mark, Report, Pick, Stats, Task } from './Shared';
import { purchaseChain, type Procurement, type LinkRow } from './chain';
import { message } from '../office/book';
const columns = [
  '环节',
  '单据编号',
  '内码',
  '分录',
  '日期',
  '物料',
  '数量',
  '单位',
  '金额',
  '币别',
  '来源环节',
  '来源单据',
  '来源内码',
  '来源分录',
  '状态',
  '是否计入',
  '核对说明',
];
const line = ({ r, parent, counted, problem }: LinkRow) => [
  r.stage,
  r.bill,
  r.fid,
  r.entry,
  r.date,
  r.item,
  r.qty,
  r.unit,
  r.amount,
  r.currency,
  r.parent,
  parent?.bill,
  r.parentFid,
  r.parentEntry,
  r.status,
  counted ? '是' : '否',
  problem,
];
const reconcileCols = [
  '应付单号',
  '应付分录',
  '到期日',
  '币别',
  '应付',
  '关联付款',
  '未核销余额',
  '差额',
  '付款单号 / 分录',
  '结论',
];
const paidCells = (v: Procurement['reconciliation'][number]) => [
  v.r.bill,
  v.r.entry,
  v.r.due,
  v.r.currency,
  v.r.amount,
  v.paid,
  v.r.balance,
  v.difference,
  v.linked.map((p) => p.bill + ' / ' + p.entry).join('、'),
  v.message,
];
const levels = (report: Procurement) =>
  report.list.map((s) => [
    s.name,
    s.state,
    s.lines.length,
    s.active.length,
    s.buckets.map((x) => fmt(x.value, 6) + ' ' + x.unit).join('、'),
  ]);
function exportChain(report: Procurement): Sheet[] {
  return [
    {
      name: '环节汇总',
      rows: [
        ['环节', '状态', '关联分录数', '有效分录数', '分单位或币别汇总'],
        ...levels(report),
      ],
    },
    { name: '追溯明细', rows: [columns, ...report.connected.map(line)] },
    {
      name: '应付与付款',
      rows: [reconcileCols, ...report.reconciliation.map(paidCells)],
    },
    {
      name: '未匹配来源',
      rows: [
        columns,
        ...report.missing.map((r) =>
          line({ r, counted: false, problem: '来源关联不全，无法确认归属' }),
        ),
      ],
    },
  ];
}
function amount(v: string | number | undefined) {
  return typeof v === 'number' ? fmt(v, 6) : v || '—';
}
function Trail({
  report,
  bill,
  data,
}: {
  report: Procurement;
  bill: string;
  data: Book;
}) {
  const scope = useKingdeeStore(connectionKey);
  const { list, connected, reconciliation, missing } = report;
  const [selected, choose] = useState(1);
  const current = list[selected],
    alerts = connected.filter((l) => l.problem);
  const levelsMatched = list.filter((l) => l.active.length).length;
  const financeAlerts = reconciliation.filter(
    (v) => v.message !== '金额勾稽一致',
  );
  return (
    <Report
      title={'采购全链路 · ' + bill}
      data={data}
      action={
        <div className="wo-row">
          <Link
            to="/work/matching"
            state={data.source === '金蝶' ? { scope, bill } : undefined}
            className="wo-btn sm"
          >
            采购全流程对账
          </Link>
          <Task data={data} title={'复核采购链路 ' + bill} />
        </div>
      }
      sheets={() => exportChain(report)}
      settings={[
        ['采购订单', bill],
        ['订单分录', list[1].lines.map((l) => l.r.entry).join('、')],
        [
          '关联规则',
          '同组织、来源环节、来源单据及分录内码。金额分币别，退料单列。',
        ],
      ]}
    >
      <Stats
        items={[
          ['有关联有效行的环节', levelsMatched + ' / 7'],
          ['关联分录', connected.length],
          ['分录待核对', alerts.length, !!alerts.length],
          [
            '应付待核对',
            list[5].active.length ? financeAlerts.length : '—',
            !!financeAlerts.length,
          ],
        ]}
      />
      <Card
        title="业务环节"
        sub="点选环节检查明细。汇总只计已审核且通过关联核对的行。退料单独列出，实际来源以每行的上游分录为准。"
      >
        <div className="op-steps">
          {list.map((s, i) => {
            const Icon =
              s.state === '已关联'
                ? CircleCheck
                : s.state === '待核对'
                  ? TriangleAlert
                  : CircleDashed;
            return (
              <button
                key={s.name}
                aria-pressed={i === selected}
                className={
                  'op-step ' +
                  (s.state === '待核对' ? 'bad' : s.active.length ? 'ok' : '')
                }
                onClick={() => choose(i)}
              >
                <span>
                  <Icon size={17} /> {s.name}
                </span>
                <b>
                  {s.buckets.slice(0, 3).map((x) => (
                    <span key={x.unit}>
                      {fmt(x.value, 6)} {x.unit}
                    </span>
                  ))}
                  {s.buckets.length > 3
                    ? '另 ' + (s.buckets.length - 3) + ' 项'
                    : s.buckets.length
                      ? ''
                      : '—'}
                </b>
                <small>
                  {s.state} · {s.lines.length} 行
                </small>
              </button>
            );
          })}
        </div>
        <h3 className="op-h3">
          {current.name} · {current.active.length} 条计入汇总
        </h3>
        <Table
          key={current.name}
          columns={[
            '单据编号 / 分录',
            '日期',
            '物料',
            '数量 / 金额',
            '来源环节',
            '来源单据 / 分录',
            '状态',
            '计入汇总',
            '核对提示',
          ]}
          items={current.lines}
          render={({ r, parent, counted, problem }) => [
            r.bill + ' / ' + r.entry,
            r.date,
            r.item,
            fmt(r.qty ?? r.amount, 6) + ' ' + (r.unit ?? r.currency),
            r.parent,
            parent
              ? parent.bill + ' / ' + parent.entry
              : r.parentEntry
                ? '未匹配 / ' + r.parentEntry
                : undefined,
            r.status,
            <Mark bad={!counted} ok={counted}>
              {counted ? '是' : '否'}
            </Mark>,
            problem,
          ]}
          empty={
            current.state === '未接入'
              ? '尚未接入该环节，可配置字段映射或导入关联分录。'
              : current.state === '待核对'
                ? '未能核实该环节，请查看上方查询提示。'
                : '未找到直接关联的分录。不能据此断定业务未发生。'
          }
        />
        {alerts.length > 0 && (
          <details className="op-params mt-3">
            <summary>待核对分录 · {alerts.length}</summary>
            <Table
              items={alerts}
              columns={columns}
              render={(l) => line(l).map(amount)}
            />
          </details>
        )}
      </Card>
      <Card
        title="应付与付款核销"
        sub="差额为应付金额减去未核销余额和已关联的付款分摊。未关联的付款不抵扣，预付、冲销或非付款核销请回到原单核实。"
      >
        <Table
          items={reconciliation}
          columns={reconcileCols}
          render={(v) =>
            paidCells(v).map((c, i) =>
              i === 9 ? (
                <Mark
                  bad={v.message !== '金额勾稽一致'}
                  ok={v.message === '金额勾稽一致'}
                >
                  {c}
                </Mark>
              ) : (
                amount(c)
              ),
            )
          }
          empty={
            !list[5].provided
              ? '未接入应付分录，不能判断是否结清。'
              : '当前没有可核对的有效应付分录。'
          }
        />
      </Card>
      <Card>
        <details>
          <summary>全部关联依据 · {connected.length} 条</summary>
          <Table
            items={connected}
            columns={columns}
            render={(l) => line(l).map(amount)}
            identify={(l) => ref(l.r)}
          />
        </details>
        {!!missing.length && (
          <details className="mt-3">
            <summary>来源不明 · {missing.length} 条未分配到订单</summary>
            <div className="wo-sub">
              以下是本次输入中无法找到来源的分录，可能属于其他订单，均未计入。
            </div>
            <Table
              columns={columns}
              items={missing}
              render={(r) =>
                line({ r, counted: false, problem: '来源缺失' }).map(amount)
              }
            />
          </details>
        )}
      </Card>
    </Report>
  );
}
export default function ChainView({ data }: { data: Book }) {
  const orders = (data.tables.steps ?? []).filter(
    (r) => r.stage === '采购订单',
  );
  const bills = Array.from(new Set(orders.map((r) => r.bill)));
  const [bill, pick] = useState(bills[0] ?? ''),
    [entry, select] = useState('');
  const result = useMemo(() => {
    try {
      return { report: purchaseChain(data, bill, entry) };
    } catch (e) {
      return { error: message(e) };
    }
  }, [data, bill, entry]);
  return (
    <div className="wo-stack">
      <div className="wo-row">
        <label>
          订单{' '}
          <select
            className="wo-field"
            aria-label="采购订单"
            value={bill}
            onChange={(e) => {
              pick(e.target.value);
              select('');
            }}
          >
            {bills.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <Pick
          all="全部订单分录"
          choices={orders.filter((r) => r.bill === bill).map((r) => r.entry)}
          value={entry}
          onChange={select}
        />
      </div>
      {result.report ? (
        <Trail
          key={JSON.stringify([bill, entry])}
          data={data}
          bill={bill}
          report={result.report}
        />
      ) : (
        <Notice>{result.error}</Notice>
      )}
    </div>
  );
}
