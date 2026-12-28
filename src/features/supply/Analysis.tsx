import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Table, Notice } from '../office/Common';
import { Field, Pick, Metrics, Tabs } from '../management/Kit';
import { DataPane } from './DataPane';
import {
  attribute,
  metrics,
  prior,
  balanceImpact,
  buyers,
  landedCost,
  answer,
  type Scope,
} from './metrics';
import { by, sum } from './planning';
import { money } from '../procurement/model';
import { entry, sheet } from './records';
import type { Desk } from './context';
import type { Sheet } from '../office/files';
const tabs = [
  '指标与问数',
  '采购归因',
  '采购员绩效',
  '成本试算',
  '跨账套对比',
] as const;
type Tab = (typeof tabs)[number];
export function Analysis({ c }: { c: Desk }) {
  const [tab, goto] = useState<Tab>('指标与问数');
  const scopes = [
    ...c.data.orders,
    ...c.data.ledger,
    ...c.data.balances,
    ...c.data.standards,
  ];
  const [month, period] = useState(c.day.slice(0, 7)),
    [org, company] = useState(''),
    [currency, unit] = useState('');
  const orgs = [
    ...new Set([...scopes.map((v) => v.org), c.org].filter(Boolean)),
  ];
  const orgId = org || orgs[0] || '';
  const currencies = [
    ...new Set([
      ...scopes.filter((v) => v.org === orgId).map((v) => v.currency),
      ...c.data.accounts.map((v) => v.currency),
    ]),
  ];
  const q = { month, org: orgId, currency: currency || currencies[0] || 'CNY' };
  return (
    <>
      <Tabs items={tabs} label="经营分析" value={tab} onChange={goto} />
      {tab !== '成本试算' && (
        <div className="wo-row">
          <Field
            name="自然月"
            type="month"
            value={q.month}
            change={(v) => v && period(v)}
          />
          {tab !== '跨账套对比' && (
            <Pick
              name="组织"
              items={orgs}
              value={q.org}
              change={(v) => {
                company(v);
                unit('');
              }}
            />
          )}
          <Pick
            name="币别"
            items={currencies}
            value={q.currency}
            change={unit}
          />
          <Link to="/work/accuracy" className="wo-btn">
            逐行报表核对
          </Link>
        </div>
      )}
      {tab === '指标与问数' && <Dictionary c={c} q={q} />}
      {tab === '采购归因' && <Attribution c={c} q={q} />}
      {tab === '采购员绩效' && <Buyers c={c} q={q} />}
      {tab === '成本试算' && <Costs c={c} />}
      {tab === '跨账套对比' && <Accounts c={c} q={q} />}
    </>
  );
}
type Props = { c: Desk; q: Scope };
function Dictionary({ c, q }: Props) {
  const report = useMemo(() => metrics(c.book, q), [c.book, q]);
  const [name, focus] = useState(''),
    [question, ask] = useState(''),
    [query, set] = useState('');
  const selected = report.find((t) => t.name === name) ?? report[0];
  const reply = query ? answer(c.book, q, query, c.day) : undefined;
  const askNow = (text: string) => {
    ask(text);
    set(text);
    const metric = answer(c.book, q, text, c.day).metric;
    if (metric) focus(metric.name);
  };
  const formula: Sheet = {
    name: '指标与核对范围',
    rows: [
      [
        '指标',
        '月份',
        '组织',
        '币别',
        '金额',
        '状态',
        '计算依据',
        '来源',
        '字段',
        '独立报表',
        '核对人',
        '核对日',
        '限制',
      ],
      ...report.map((v) => [
        v.name,
        q.month,
        q.org,
        q.currency,
        v.amount,
        v.status,
        v.formula,
        v.source,
        v.fields,
        v.verification?.ref,
        v.verification?.reviewer,
        v.verification?.date,
        v.reason,
      ]),
    ],
  };
  const proof: Sheet = {
    name: selected.name,
    rows: [
      [
        '日期',
        '凭证或单号',
        '分录',
        '物料',
        '数量',
        '单位',
        '单价或基准',
        '贡献金额',
        '来源',
        '采集时间',
      ],
      ...selected.proof.map((p) => [
        p.date,
        p.ref,
        p.line,
        p.item,
        p.qty,
        p.unit,
        p.price,
        p.amount,
        p.origin,
        p.at,
      ]),
    ],
  };
  return (
    <>
      <Card
        title="按当前资料问数"
        sub="本地按指标词和本期数据计算，不外发内容。涉及金额仅计算已选择的组织与币别。"
      >
        <form
          className="wo-row"
          onSubmit={(e) => {
            e.preventDefault();
            askNow(question);
          }}
        >
          <input
            className="wo-field"
            style={{ flex: 1, minWidth: 200 }}
            value={question}
            aria-label="输入经营问题"
            placeholder="本月实际采购节省是多少？"
            onChange={(e) => ask(e.target.value)}
          />
          <button className="wo-btn primary">计算</button>
        </form>
        <div className="wo-row">
          {[
            '实际采购节省',
            '未交采购金额',
            '采购额变化原因',
            '谁的采购金额最高',
            '哪些订单逾期',
          ].map((v) => (
            <button key={v} className="wo-btn sm" onClick={() => askNow(v)}>
              {v}
            </button>
          ))}
        </div>
        {reply && (
          <div className="sp-highlight">
            <h3>{reply.title}</h3>
            <p>{reply.text}</p>
          </div>
        )}
      </Card>
      <Card
        title="指标字典与可信度"
        sub="已核实指本机合计与用户提供的独立报表金额相符，仅适用于所选区间和口径。无来源时保留待核；明细发生变化后需重新核对。金额按业务日所属月，禁止跨币别合并。"
        action={
          <button
            className="wo-btn"
            onClick={() =>
              c.output(q.month + ' ' + selected.name + '依据', [formula, proof])
            }
          >
            导出字典和选中依据
          </button>
        }
      >
        <Table
          items={report}
          columns={[
            '指标',
            '金额',
            '状态',
            '记录数',
            '独立标准金额',
            '差额',
            '定义',
          ]}
          render={(v) => [
            <button
              className="wo-btn sm"
              aria-pressed={selected === v}
              onClick={() => focus(v.name)}
            >
              {v.name}
            </button>,
            v.amount,
            v.status,
            v.proof.length,
            v.verification?.amount,
            v.verification && v.amount != null
              ? money(v.amount - v.verification.amount)
              : '—',
            v.formula,
          ]}
        />
        <div className="sp-highlight">
          <h3>
            {selected.name} · {selected.status}
          </h3>
          <p>
            {selected.source} · {selected.fields}
          </p>
          <p>{selected.formula}</p>
          <Notice>{selected.reason}</Notice>
          {selected.verification && (
            <p>
              独立依据 {selected.verification.ref} ·{' '}
              {selected.verification.reviewer} · {selected.verification.date}
            </p>
          )}
        </div>
        <Table
          columns={proof.rows[0].map(String)}
          items={proof.rows.slice(1)}
          render={(v) => v}
        />
      </Card>
      <DataPane c={c} topic="standards" />
      <DataPane c={c} topic="orders" />
      <DataPane c={c} topic="ledger" />
    </>
  );
}
function Attribution({ c, q }: Props) {
  const values = attribute(c.book, q);
  const [id, detail] = useState(0);
  const cols = [
    '物料',
    '规格',
    '单位',
    '上期',
    '本期',
    '变化',
    '数量',
    '价格',
    '供方结构',
    '新增',
    '减少',
  ];
  const render = (v: (typeof values)[number]) => [
    v.item,
    v.spec,
    v.unit,
    v.from,
    v.to,
    v.delta,
    v.quantity,
    v.price,
    v.mix,
    v.added,
    v.removed,
  ];
  const focus = values[id] ?? values[0],
    balances = balanceImpact(c.book, q);
  const pieces = [
    ['数量', 'quantity'],
    ['价格', 'price'],
    ['供方结构', 'mix'],
    ['新增', 'added'],
    ['减少', 'removed'],
  ] as const;
  const data = pieces.map(([label, k]) => ({
      label,
      value: money(sum(values, (v) => v[k])),
    })),
    maximum = Math.max(1, ...data.map((x) => Math.abs(x.value)));
  return (
    <>
      <Card
        title={prior(q).month + ' → ' + q.month + ' 采购金额变化'}
        action={
          <button
            className="wo-btn"
            onClick={() =>
              c.output('采购归因 ' + q.month, [
                { name: '采购归因', rows: [cols, ...values.map(render)] },
              ])
            }
          >
            导出归因表
          </button>
        }
        sub="数量按上期物料均价计算，价格按同供方上期均价计算。供方结构含供方替换和舍入差额。新增、减少按当前载入范围判定，需先确认两个期间均完整。"
      >
        {(!values.some((v) => v.a.length) ||
          !values.some((v) => v.d.length)) && (
          <Notice>
            缺少可比期间的订单，请补齐来源，暂不据此判断实际增长。
          </Notice>
        )}
        <strong>
          净变化 {money(sum(values, (v) => v.delta))} {q.currency}
        </strong>
        <div className="sp-bars">
          {data.map((v) => (
            <div key={v.label}>
              <span>{v.label}</span>
              <div>
                <i
                  style={{
                    width: (Math.abs(v.value) / maximum) * 50 + '%',
                    left:
                      v.value < 0 ? 50 + (v.value / maximum) * 50 + '%' : '50%',
                    background: v.value < 0 ? '#ca7341' : 'var(--wo-mark)',
                  }}
                />
              </div>
              <b>{v.value}</b>
            </div>
          ))}
        </div>
        <Table
          items={values}
          columns={['追溯', ...cols]}
          render={(v, i) => [
            <button className="wo-btn sm" onClick={() => detail(i)}>
              查看
            </button>,
            ...render(v),
          ]}
        />
        {focus && (
          <details open>
            <summary>{focus.item} · 贡献分录</summary>
            <Table
              items={[...focus.a, ...focus.d]}
              columns={[
                '业务日',
                '单号',
                '分录',
                '供方',
                '单价',
                '数量',
                '金额',
              ]}
              render={(v) => [
                v.date,
                v.bill,
                v.line,
                v.supplier,
                v.price,
                v.qty,
                money(v.price * v.qty),
              ]}
            />
          </details>
        )}
      </Card>
      <Card
        title="库存、毛利、缺货与往来余额变动"
        sub="相同组织、项目、往来单位或物料、计量单位和币别逐项比较。上期或本期缺行时不推定为零。"
      >
        <Table
          items={balances}
          columns={[
            '类别',
            '对象',
            '单位',
            '数量变化',
            '上期金额',
            '本期金额',
            '金额变化',
            '来源行',
          ]}
          render={(v) => [
            v.category,
            v.subject,
            v.unit,
            v.qty,
            v.a?.amount,
            v.d?.amount,
            v.amount,
            [v.a?.ref, v.d?.ref].filter(Boolean).join(' / '),
          ]}
        />
      </Card>
      <DataPane c={c} topic="balances" />
    </>
  );
}
function Buyers({ c, q }: Props) {
  const rows = buyers(c.book, q, c.day);
  const header = [
    '采购员',
    '分录',
    '订单金额',
    '计划达成 %',
    '预计节省',
    '节省目标',
    '原交期准时率 %',
    '目标 %',
    '风险数',
    '整改完成率 %',
  ];
  const render = (v: (typeof rows)[number]) => [
    v.buyer,
    v.lines,
    v.amount,
    v.ratio,
    v.saving,
    v.target?.saving,
    v.timeliness,
    v.target?.rate,
    v.late,
    v.completed,
  ];
  return (
    <>
      <Card
        title="采购员执行"
        sub="达成率按采购金额与目标金额对比，订单按下单月份，整改按到期月份。缺失目标或可比价的结果留空。"
        action={
          <button
            className="wo-btn"
            onClick={() =>
              c.output('采购执行 ' + q.month, [
                { name: '个人指标', rows: [header, ...rows.map(render)] },
              ])
            }
          >
            导出绩效
          </button>
        }
      >
        <Table items={rows} columns={header} render={render} />
      </Card>
      <DataPane c={c} topic="targets" />
      <DataPane c={c} topic="remedy" />
    </>
  );
}
function Costs({ c }: { c: Desk }) {
  const [v, set] = useState({
      qty: 100,
      price: 5,
      tax: 13,
      freight: 0,
      packing: 0,
      rebate: 0,
      loss: 0,
    }),
    [included, choose] = useState(true),
    [currency, curr] = useState('CNY');
  const result = landedCost(
    v.qty,
    v.price,
    v.tax,
    included,
    v.freight,
    v.packing,
    v.rebate,
    v.loss,
  );
  return (
    <Card
      title="采购到仓成本"
      sub="计入含税货款、整单运费和包装费，扣减返利，再按损耗后的可用数量分摊。"
    >
      <div className="wo-filter">
        <Field name="币别" value={currency} change={curr} />
        <label>
          <input
            type="checkbox"
            checked={included}
            onChange={(e) => choose(e.target.checked)}
          />{' '}
          单价含税
        </label>
        {(Object.keys(v) as (keyof typeof v)[]).map((k, i) => (
          <Field
            key={k}
            type="number"
            min={0}
            name={
              ['数量', '单价', '税率 %', '运费', '包装费', '返利', '损耗率 %'][
                i
              ]
            }
            value={v[k]}
            change={(n) => set({ ...v, [k]: +n })}
          />
        ))}
      </div>
      {result && currency ? (
        <>
          <Metrics
            items={[
              ['含税货款', result.gross, currency],
              ['税额', result.tax],
              ['到仓总额', result.landed],
              ['可用数量', result.usable],
              ['到仓单价', result.cost, currency],
            ]}
          />
          <button
            className="wo-btn"
            onClick={() =>
              c.output('到仓成本模拟', [
                {
                  name: '成本试算',
                  rows: [
                    [
                      '数量',
                      '单价',
                      '口径',
                      '税率 %',
                      '运费',
                      '包装费',
                      '返利',
                      '损耗 %',
                      '币别',
                      '到仓金额',
                      '可用数量',
                      '到仓单价',
                    ],
                    [
                      v.qty,
                      v.price,
                      included ? '含税' : '未税',
                      v.tax,
                      v.freight,
                      v.packing,
                      v.rebate,
                      v.loss,
                      currency,
                      result.landed,
                      result.usable,
                      result.cost,
                    ],
                  ],
                },
              ])
            }
          >
            导出试算
          </button>
        </>
      ) : (
        <Notice>请核对币别、正数量和单价、税率、损耗及返利。</Notice>
      )}
    </Card>
  );
}
function Accounts({ c, q }: Props) {
  const groups = by(
    c.data.accounts.filter(
      (v) =>
        v.currency === q.currency &&
        [q.month, prior(q).month].includes(v.month),
    ),
    (v) => JSON.stringify([v.account, v.org]),
  );
  const records = [...groups.values()].flatMap((g) =>
    g.filter((t) => t.month === q.month),
  );
  return (
    <>
      <Card
        title="跨账套只读快照"
        sub="只载入获授权的汇总值和依据，不共享登录凭据或切换金蝶连接。按账套别名、组织、月份、币别去重。总额没有抵销内部交易。"
      >
        <div className="wo-row">
          <button
            className="wo-btn"
            disabled={!c.online || c.demo || !q.org}
            onClick={() =>
              c.job.run('登记授权汇总', async () => {
                const m = metrics(c.book, q);
                const spend = m[0].amount,
                  net = m[3].amount,
                  paid = m[6].amount;
                if (spend == null || net == null || paid == null)
                  throw Error(
                    '需先补齐采购、净入库与实付明细，亦可按模板导入完整汇总',
                  );
                const account = await c.ask.prompt(
                  '请填写当前授权账套的别名',
                  '账套别名',
                );
                if (!account) return false;
                const ref = await c.ask.prompt(
                  '请核对当前组织数据范围并填写授权和报表依据',
                  '授权依据',
                );
                if (!ref) return false;
                const sales = await c.ask.prompt(
                  '输入已核实的本月销售金额',
                  '销售金额',
                );
                if (!sales) return false;
                const inventory = await c.ask.prompt(
                  '输入已核实的月末库存金额',
                  '库存金额',
                );
                if (!inventory) return false;
                await c.save(
                  (b) =>
                    b.data.accounts.push(
                      entry(
                        'accounts',
                        {
                          ...q,
                          account,
                          spend,
                          net,
                          paid,
                          ref,
                          sales,
                          inventory,
                          date: c.day,
                        },
                        c.actor,
                      ),
                    ),
                  '登记获授权快照',
                );
              })
            }
          >
            登记本账套汇总
          </button>
          <button
            className="wo-btn"
            onClick={() =>
              c.output(q.month + ' 账套快照', [
                sheet('accounts', records, false),
              ])
            }
          >
            导出本期快照
          </button>
        </div>
        <Metrics
          items={[
            ['已选组织', records.length],
            [
              '采购金额',
              records.length ? sum(records, (t) => t.spend) : '—',
              q.currency,
            ],
            ['净入库', records.length ? sum(records, (t) => t.net) : '—'],
            ['实付', records.length ? sum(records, (t) => t.paid) : '—'],
          ]}
        />
        <Table
          items={records}
          columns={[
            '账套',
            '组织',
            '采购额',
            '较上月',
            '净入库',
            '销售',
            '库存',
            '实付',
            '依据',
          ]}
          render={(v) => {
            const p = groups
              .get(JSON.stringify([v.account, v.org]))
              ?.find((t) => t.month !== q.month);
            return [
              v.account,
              v.org,
              v.spend,
              p ? money(v.spend - p.spend) : '—',
              v.net,
              v.sales,
              v.inventory,
              v.paid,
              v.ref,
            ];
          }}
        />
      </Card>
      <DataPane c={c} topic="accounts" />
    </>
  );
}
