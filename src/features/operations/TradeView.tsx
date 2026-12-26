import { useMemo, useState, useRef, type RefObject } from 'react';
import { Card, Notice, SearchBox, Table } from '../office/Common';
import type { Cell, Sheet } from '../office/files';
import { fmt, match, vendorLabel } from '../insights/lines';
import { move } from '../insights/dates';
import { type Book, type TableId, tradingId } from './model';
import { type Operation } from './catalog';
import { tableSheet } from './workbook';
import {
  Dimension,
  Evidence,
  Mark,
  Open,
  Parameters,
  Pick,
  Report,
  Stats,
  Task,
  TraceLink,
} from './Shared';
import { pointLabel } from './inventory';
import {
  diagnose,
  tradeSettings,
  priceTests,
  type PriceTest,
  type TradeOptions,
  type Risk,
  supplierId,
} from './trade';
const cash = (v?: number) => fmt(v, 8);
const percent = (v?: number) =>
  v == null ? '—' : (v > 0 ? '+' : '') + fmt(v, 3) + '%';
const historyHeader = [
  '供应商编码',
  '供应商名称',
  '单据',
  '分录',
  '日期',
  '物料',
  '单位',
  '币别',
  '数量',
  '含税金额',
  '实际单价',
  '比较类型',
  '基准价',
  '单价差',
  '偏离百分数',
  '相对基准金额差',
  '异常',
  '说明',
];
function priceSheets(data: Book, rows: PriceTest[]): Sheet[] {
  const keys = new Set(rows.map((p) => tradingId(p.r)));
  const result: Sheet = {
    name: '逐项比价',
    rows: [
      historyHeader,
      ...rows.flatMap(({ r, actual, tests }) =>
        tests.map((t) => [
          r.vendor,
          r.vendorName,
          r.bill,
          r.entry,
          r.date,
          pointLabel(r),
          r.unit,
          r.currency,
          r.qty,
          r.amount,
          actual,
          t.kind,
          t.reference,
          t.delta,
          t.pct,
          t.impact,
          t.reference == null ? '无结论' : t.flag ? '是' : '否',
          t.explanation,
        ]),
      ),
    ],
  };
  return [
    result,
    tableSheet(
      'orders',
      data.tables.orders?.filter((r) => keys.has(tradingId(r))),
    ),
    ...(data.tables.offers
      ? [
          tableSheet(
            'offers',
            data.tables.offers.filter((r) => keys.has(tradingId(r))),
          ),
        ]
      : []),
  ];
}
function PriceProof({ price: p, data }: { price: PriceTest; data: Book }) {
  const [which, pick] = useState(p.flags[0]?.kind ?? '历史');
  const basis = p.tests.find((t) => t.kind === which) ?? p.tests[0];
  const proof = basis.evidence();
  return (
    <Card
      title={p.r.bill + ' / ' + p.r.entry + ' · ' + pointLabel(p.r)}
      sub={
        vendorLabel(p.r) +
        ' · ' +
        p.r.date +
        ' · ' +
        p.r.currency +
        ' / ' +
        p.r.unit
      }
      action={
        <div className="wo-row">
          <TraceLink data={data} bill={p.r.bill} />
          <Task
            data={data}
            title={
              '复核采购价格 ' +
              p.r.bill +
              ' / ' +
              p.r.entry +
              ' ' +
              pointLabel(p.r)
            }
          />
        </div>
      }
    >
      <p className="op-explain">
        含税金额 {cash(p.r.amount)} ÷ 采购数量 {cash(p.r.qty)} = 实际含税单价{' '}
        {cash(p.actual)}
      </p>
      <Table
        items={p.tests}
        columns={['基准', '基准价', '单价差', '偏离', '金额差', '判定', '依据']}
        render={(t) => [
          <Open active={t === basis} onClick={() => pick(t.kind)}>
            {t.kind}
          </Open>,
          cash(t.reference),
          cash(t.delta),
          <strong className={t.flag ? 'op-danger' : ''}>
            {percent(t.pct)}
          </strong>,
          cash(t.impact),
          <Mark bad={t.flag}>
            {t.reference == null ? '待核对' : t.flag ? '偏离' : '范围内'}
          </Mark>,
          t.explanation,
        ]}
      />
      <p className="wo-sub mt-3">
        金额差 = 当前成交金额 − 基准价 ×
        采购数量。各基准独立对照，请勿将同一笔分录的金额差重复相加。
      </p>
      <Evidence
        key={basis.kind}
        table={basis.kind === '历史' ? 'orders' : 'offers'}
        title={basis.kind + '依据'}
        rows={proof}
        empty={basis.explanation}
      />
    </Card>
  );
}
function focus(area: RefObject<HTMLDivElement | null>) {
  requestAnimationFrame(() =>
    area.current?.scrollIntoView({ block: 'nearest' }),
  );
}
function Prices({
  data,
  o,
  settings,
}: {
  data: Book;
  o: TradeOptions;
  settings: Cell[][];
}) {
  const [q, search] = useState(''),
    [vendor, choose] = useState(''),
    [id, select] = useState(''),
    [filter, pick] = useState('');
  const detail = useRef<HTMLDivElement>(null);
  const all = useMemo(() => priceTests(data, o), [data, o]);
  const found = new Set(
    match(
      all.map((p) => p.r),
      q,
    ),
  );
  const scope = all.filter(
    (p) => found.has(p.r) && (!vendor || vendor === vendorLabel(p.r)),
  );
  const rows = scope.filter(
    (p) =>
      !filter ||
      p.status === filter ||
      p.flags.some((t) => t.kind + '偏离' === filter) ||
      (filter === '基准冲突' &&
        p.tests.some((t) => t.explanation.includes('同档多价'))),
  );
  const current = rows.find((p) => p.r.id === id) ?? rows[0];
  return (
    <Report
      title="采购价格对照"
      data={data}
      settings={[
        ...settings,
        ['供应商', vendor || '全部'],
        ['检索', q],
        ['类型', filter || '全部'],
        [
          '政策',
          '同一组织、供应商、物料、规格、单位和币别。基准逐项比较，不累加金额差。',
        ],
      ]}
      sheets={() => priceSheets(data, rows)}
    >
      <Stats
        items={[
          ['本期成交分录', scope.length],
          ['存在偏离', scope.filter((p) => p.flags.length).length, true],
          [
            '有有效报价或合同',
            scope.filter((p) =>
              p.tests.slice(1).some((t) => t.reference != null),
            ).length,
          ],
          [
            '无可用基准',
            scope.filter((p) => p.tests.every((t) => t.reference == null))
              .length,
          ],
        ]}
      />
      <Card
        title="成交价偏离"
        sub={
          '同组织、供应商、物料、规格、单位及币别。历史基准为成交日前 ' +
          o.previous +
          ' 天的总含税金额除以总数量，偏离达到 ' +
          o.change +
          '% 时提示。'
        }
      >
        <div className="wo-row mb-3" data-no-export="">
          <SearchBox
            value={q}
            onChange={search}
            placeholder="物料、单号或供应商"
          />
          <Pick
            all="全部供应商"
            choices={all.map((p) => vendorLabel(p.r))}
            value={vendor}
            onChange={choose}
          />
          <Pick
            all="全部判定"
            choices={[
              '偏离',
              '历史偏离',
              '报价偏离',
              '合同偏离',
              '基准冲突',
              '范围内',
              '无可比价',
            ]}
            value={filter}
            onChange={pick}
          />
        </div>
        <Table
          key={JSON.stringify([q, filter, vendor])}
          items={rows}
          size={8}
          columns={[
            '成交单据 / 分录',
            '供应商',
            '物料',
            '含税单价',
            '历史偏离',
            '报价偏离',
            '合同偏离',
            '判定',
          ]}
          render={(p) => [
            <Open
              active={current === p}
              onClick={() => {
                select(p.r.id);
                focus(detail);
              }}
            >
              {p.r.bill} / {p.r.entry}
            </Open>,
            vendorLabel(p.r),
            <Dimension r={p.r} />,
            cash(p.actual) + ' ' + p.r.currency,
            ...p.tests.map((t) => (
              <span className={t.flag ? 'op-danger' : ''} title={t.explanation}>
                {percent(t.pct)}
              </span>
            )),
            <Mark
              bad={!!p.flags.length || p.status === '基准冲突'}
              ok={p.status === '范围内'}
            >
              {p.status}
            </Mark>,
          ]}
          empty="本期未匹配成交分录，请调整范围或检索条件。"
        />
        <p className="wo-sub mt-3">
          报价和合同取交易当日有效、达到起订量的最近生效档，再取最高适用起订量。同档多价留待核实。未提供的基准显示为横线。
        </p>
      </Card>
      {current && (
        <div ref={detail}>
          <PriceProof price={current} key={current.r.id} data={data} />
        </div>
      )}
    </Report>
  );
}
const categories: Risk['type'][] = ['交期', '质量', '退料', '价格'];
const origin: Record<Risk['type'], TableId> = {
  交期: 'delays',
  质量: 'inspections',
  退料: 'refunds',
  价格: 'orders',
};
type Supplier = ReturnType<typeof diagnose>[number];
function riskSheets(list: Supplier[], data: Book): Sheet[] {
  const ids = new Set(list.map((r) => r.id));
  const reports: Sheet[] = [
    {
      name: '供应商概览',
      rows: [
        [
          '供应商编码',
          '供应商名称',
          '异常维度',
          '异常条数',
          '超期分录',
          '有检验的品规',
          '可比价分录',
          '覆盖情况',
        ],
        ...list.map((r) => [
          r.r.vendor,
          r.r.vendorName,
          r.types.join('、'),
          r.risks.length,
          data.tables.delays ? r.late : undefined,
          data.tables.inspections ? r.qualityCoverage : undefined,
          data.tables.orders ? r.comparable : undefined,
          r.partial ? '部分数据' : '已提供各类主表',
        ]),
      ],
    },
    {
      name: '异常依据',
      rows: [
        ['供应商', '类型', '对象', '说明', '建议', '来源单号', '分录', '日期'],
        ...list.flatMap((r) =>
          r.risks.flatMap((x) =>
            x.evidence.map((v) => [
              r.name,
              x.type,
              x.subject,
              x.note,
              x.action,
              v.bill,
              v.entry,
              v.date,
            ]),
          ),
        ),
      ],
    },
  ];
  for (const t of [
    'orders',
    'delays',
    'refunds',
    'inspections',
    'offers',
  ] as const)
    if (data.tables[t])
      reports.push(
        tableSheet(
          t,
          data.tables[t].filter((r) => ids.has(supplierId(r))),
        ),
      );
  return reports;
}
function RiskDetails({
  data,
  r,
  o,
  filter,
}: {
  data: Book;
  r: Supplier;
  o: TradeOptions;
  filter: string;
}) {
  const [index, select] = useState(0);
  const risks = r.risks.filter(
    (x) => !categories.includes(filter as Risk['type']) || x.type === filter,
  );
  const selected = risks[index] ?? risks[0];
  const prices = useMemo(
    () =>
      selected?.type === '价格'
        ? priceTests(
            {
              ...data,
              tables: {
                orders: data.tables.orders?.filter(
                  (row) => supplierId(row) === r.id,
                ),
                offers: data.tables.offers?.filter(
                  (row) => supplierId(row) === r.id,
                ),
              },
            },
            o,
          )
        : [],
    [data, r.id, o, selected?.type],
  );
  const order = prices.find((p) => p.r.id === selected?.evidence[0]?.id);
  return (
    <Card
      title={r.name}
      action={
        selected && (
          <Task
            data={data}
            title={r.name + ' · ' + selected.action + ' ' + selected.subject}
          />
        )
      }
    >
      <div className="wo-stack">
        <Table
          items={risks}
          size={6}
          columns={['维度', '对象', '触发原因', '建议动作']}
          render={(x, i) => [
            <Open active={selected === x} onClick={() => select(i)}>
              {x.type}
            </Open>,
            x.subject,
            x.note,
            x.action,
          ]}
          empty="当前数据未触发规则，请同时核实各维度的覆盖范围。"
        />
        {selected &&
          (order ? (
            <PriceProof price={order} key={order.r.id} data={data} />
          ) : (
            <Evidence
              key={selected.type + index}
              table={origin[selected.type]}
              rows={selected.evidence}
              title={selected.type + '依据 · ' + selected.subject}
            />
          ))}
      </div>
    </Card>
  );
}
function Risks({
  data,
  o,
  settings,
}: {
  data: Book;
  o: TradeOptions;
  settings: Cell[][];
}) {
  const [q, search] = useState(''),
    [filter, pick] = useState(''),
    [id, select] = useState('');
  const area = useRef<HTMLDivElement>(null);
  const all = useMemo(() => diagnose(data, o), [data, o]);
  const hits = new Set(
    match(
      all.map((v) => v.r),
      q,
    ).map(supplierId),
  );
  const list = all.filter(
    (r) =>
      hits.has(r.id) &&
      (!filter ||
        (filter === '有异常'
          ? r.risks.length
          : filter === '未触发'
            ? !r.risks.length
            : r.types.some((t) => t === filter))),
  );
  const current = list.find((r) => r.id === id) ?? list[0];
  const flags = categories.map(
    (t) => list.filter((r) => r.types.includes(t)).length,
  );
  return (
    <Report
      data={data}
      title="供应商诊断"
      settings={[
        ...settings,
        ['检索', q],
        ['维度筛选', filter || '全部'],
        ['汇总范围', '符合筛选的供应商，保留其各项风险和来源记录。'],
      ]}
      sheets={() => riskSheets(list, data)}
    >
      <Stats
        items={categories.map((v, i) => [
          v + '异常供应商',
          data.tables[origin[v]] ? flags[i] : '未接入',
          flags[i] > 0,
        ])}
      />
      {all[0]?.partial && (
        <Notice tone="info">
          缺少部分来源。未接入的维度不参与判断，未触发规则不能代表供应商整体表现正常。
        </Notice>
      )}
      <Card
        title="供应商列表"
        sub="优先展示异常维度多的供应商。数字为触发规则的条数，点击供应商查看原始分录。"
      >
        <div className="wo-row mb-3" data-no-export="">
          <SearchBox
            value={q}
            onChange={search}
            placeholder="供应商名称或编码"
          />
          <Pick
            all="全部维度"
            choices={['有异常', ...categories, '未触发']}
            value={filter}
            onChange={pick}
          />
        </div>
        <Table
          key={JSON.stringify([q, filter])}
          size={8}
          items={list}
          columns={[
            '供应商',
            '状态',
            ...categories,
            '有检验的品规',
            '可比价分录',
          ]}
          render={(r) => [
            <Open
              active={r === current}
              onClick={() => {
                select(r.id);
                focus(area);
              }}
            >
              {r.name}
            </Open>,
            <Mark bad={!!r.types.length}>
              {r.types.length
                ? r.types.length + ' 项异常'
                : r.partial
                  ? '覆盖不足'
                  : '未触发'}
            </Mark>,
            ...categories.map((t) =>
              data.tables[origin[t]] ? (
                <span
                  className={r.types.includes(t) ? 'op-count bad' : 'op-count'}
                >
                  {r.risks.filter((r) => r.type === t).length}
                </span>
              ) : (
                '—'
              ),
            ),
            data.tables.inspections ? r.qualityCoverage : '—',
            data.tables.orders ? r.comparable : undefined,
          ]}
        />
        <div className="wo-sub mt-3">
          超期超过 {o.grace} 天的待交采购按单据去重。合格率低于 {o.quality}%
          或较上期下降至少 {o.drop} 个百分点、同品退料达到 {o.returns}{' '}
          张单、价格偏离达到 {o.change}% 时提示。
        </div>
      </Card>
      {current && (
        <div ref={area}>
          <RiskDetails
            key={JSON.stringify([current.id, filter, o])}
            data={data}
            r={current}
            o={o}
            filter={filter}
          />
        </div>
      )}
    </Report>
  );
}
export default function TradeView({
  data,
  op,
  options: o,
  apply,
}: {
  data: Book;
  op: Operation;
  options: TradeOptions;
  apply: (v: TradeOptions) => void;
}) {
  const from = move(data.day, 1 - o.period);
  const prices = op === 'deviations';
  const settings = tradeSettings(data.day, o, prices);
  return (
    <div className="wo-stack">
      <Parameters
        values={o}
        apply={apply}
        inputs={[
          ...(data.source === '金蝶'
            ? []
            : [
                ['period' as const, '本期天数', 1, 366] as const,
                ['previous' as const, '历史比价天数', 1, 730] as const,
              ]
          ).map((v) => [...v] as [keyof TradeOptions, string, number, number]),
          ['change', '价格偏离 %', 0, 10000, 0.01],
          ...(!prices
            ? ([
                ['quality', '合格率下限 %', 0, 100, 0.01],
                ['drop', '下降百分点', 0, 100, 0.01],
                ['returns', '退料单数', 1, 999],
                ['grace', '逾期宽限天', 0, 365],
              ] as [keyof TradeOptions, string, number, number, number?][])
            : []),
        ]}
        description="调整阈值只会重算当前已载入的数据。金蝶查询如需调整本期和历史区间，请在上方修改后重新查询。"
      />
      <div className="wo-sub">
        本期 {from} 至 {data.day} · 历史比价 {o.previous} 天
        {!prices ? ' · 质量对比上一个等长周期 · 交期按未交付清单判断' : ''}
      </div>
      {prices ? (
        <Prices data={data} settings={settings} o={o} />
      ) : (
        <Risks data={data} settings={settings} o={o} />
      )}
    </div>
  );
}
