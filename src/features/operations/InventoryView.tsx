import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { offerDraft, quickRestock } from '../procurement/sources';
import { Card, Notice, SearchBox, Table } from '../office/Common';
import type { Cell, Sheet } from '../office/files';
import { fmt, group, match, sum } from '../insights/lines';
import { type Operation, operations } from './catalog';
import { type Book, round } from './model';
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
} from './Shared';
import {
  inventoryReport,
  type PlanOptions,
  type InventoryGroup,
  type Inventory,
  type StockPoint,
  pointLabel,
} from './inventory';
import Planning from '../management/PlanningPanel';
import { tableSheet } from './workbook';

const n = (x?: number) => fmt(x, 6);
const detailHeaders = [
  '物料',
  '基本单位',
  '仓库',
  '货主',
  '状态',
  '库存标识',
  '批号',
  '基本库存',
  '预留',
  '账面减预留',
  '来源可用量',
  '差额',
  '独立冻结',
  '独立待检',
  '其他独立限制',
  '限制后差额',
  '核对结果',
];
const stockCells = ({ r, loc, book, delta, residual, status }: StockPoint) => [
  pointLabel(r),
  r.unit,
  r.warehouse,
  r.owner,
  r.stockState,
  r.fid,
  r.lot,
  r.qty,
  r.reserved,
  book,
  r.available,
  delta,
  loc?.frozen,
  loc?.testing,
  loc?.other,
  residual,
  status,
];
const detailSheet = (pts: StockPoint[]): Sheet => ({
  name: '库存逐行核对',
  rows: [detailHeaders, ...pts.map(stockCells)],
});
function StockProof({ pts }: { pts: StockPoint[] }) {
  return (
    <Table
      items={pts}
      size={6}
      columns={detailHeaders.slice(4)}
      render={(p) =>
        stockCells(p)
          .slice(4)
          .map((c) => (typeof c === 'number' ? n(c) : c))
      }
    />
  );
}
function StockSummary({ data, point: v }: { data: Book; point: StockPoint }) {
  const { r } = v;
  return (
    <Card
      title={pointLabel(r)}
      sub={[r.org, r.warehouse, r.owner, r.stockState, r.fid, r.lot]
        .filter(Boolean)
        .join(' / ')}
      action={
        <Task
          data={data}
          title={
            '核实库存可用量 ' + r.item + ' / ' + r.warehouse + ' / ' + r.fid
          }
        />
      }
    >
      <div className="op-calc">
        {[
          '基本库存',
          '− 预留',
          '− 来源可用量',
          '= 差额',
          '− 独立冻结',
          '− 独立待检',
          '− 其他限制',
          '= 限制后差额',
        ].map((v1, i) => (
          <div key={i}>
            <small>{v1}</small>
            <strong>
              {n(
                [
                  r.qty,
                  r.reserved,
                  r.available,
                  v.delta,
                  v.loc?.frozen,
                  v.loc?.testing,
                  v.loc?.other,
                  v.residual,
                ][i],
              )}
            </strong>
          </div>
        ))}
      </div>
      <div className="op-explain">
        <Mark bad={!!v.issue} ok={!v.issue}>
          {v.status}
        </Mark>
        <span>
          {r.unit} ·{' '}
          {v.held == null
            ? '独立限制信息不全，无法解释全部差额。'
            : v.residual != null && Math.abs(v.residual) > 1e-7
              ? '仍有差额，请核实锁库、库存状态、单位及预留重叠。'
              : v.issue
                ? '数值吻合仍需确认独立性。此行不进入自动补货。'
                : '同一快照下数量相符。'}
        </span>
      </div>
    </Card>
  );
}
const scroll = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: 'nearest' });
};
function Availability({ data, report }: { data: Book; report: Inventory }) {
  const [q, search] = useState(''),
    [wh, setWh] = useState(''),
    [state, selectState] = useState(''),
    [filter, setFilter] = useState(''),
    [id, setId] = useState('');
  const proof = useRef<HTMLDivElement>(null);
  const chosen = useMemo(
    () =>
      new Set(
        match(
          report.details.map((p) => ({ ...p.r, remark: p.r.fid })),
          q,
        ).map((r) => r.id),
      ),
    [q, report],
  );
  const all = report.details.filter(
    (p) =>
      chosen.has(p.r.id) &&
      (!wh || p.r.warehouse === wh) &&
      (!state || p.r.stockState === state),
  );
  const rows = all
    .filter(
      (p) => !filter || (filter === '待核对' ? !!p.issue : p.status === filter),
    )
    .sort(
      (a, b) =>
        Number(!!b.issue) - Number(!!a.issue) ||
        Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0),
    );
  const selected = rows.find((p) => p.r.id === id) ?? rows[0];
  const missing = all.filter((p) => p.held == null).length;
  const groups = Array.from(group(rows, (r) => r.r.unit!).entries());
  const summary = groups.map(([unit, lines]) => [
    unit,
    lines.length,
    lines.filter((p) => p.issue).length,
    round(sum(lines, (p) => Math.max(p.delta ?? 0, 0))),
    round(sum(lines, (p) => Math.max(-(p.delta ?? 0), 0))),
  ]);
  const headers = [
    '基本单位',
    '库存行',
    '待核对',
    '来源偏低合计',
    '来源偏高合计',
  ];
  return (
    <Report
      title="可用量差异核对"
      data={data}
      settings={[
        ['仓库', wh || '全部'],
        ['检索', q],
        ['库存状态', state || '全部'],
        ['核对结果', filter || '全部'],
      ]}
      sheets={() => [
        detailSheet(rows),
        { name: '按单位汇总', rows: [headers, ...summary] },
      ]}
    >
      <Stats
        items={[
          ['库存行', fmt(all.length)],
          ['需要核对', all.filter((s) => s.issue).length, true],
          [
            '与独立限制吻合',
            all.filter((s) => s.status.startsWith('与独立')).length,
          ],
          ['限制信息不全', missing],
        ]}
      />
      <Card
        title="逐行核对"
        sub="差额为基本库存减预留，再减来源可用量。正负差额分开统计，避免互相抵消。"
      >
        <div className="wo-row mb-3" data-no-export="">
          <SearchBox
            value={q}
            onChange={search}
            placeholder="物料、货主、批号或库存标识"
          />
          <Pick
            all="全部仓库"
            choices={report.details.map((p) => p.r.warehouse)}
            onChange={setWh}
            value={wh}
          />
          <Pick
            all="所有库存状态"
            choices={report.details.map((p) => p.r.stockState)}
            onChange={selectState}
            value={state}
          />
          <Pick
            all="所有核对结果"
            choices={['待核对', ...report.details.map((p) => p.status)]}
            onChange={setFilter}
            value={filter}
          />
        </div>
        <Table
          key={JSON.stringify([q, wh, state, filter])}
          items={rows}
          size={8}
          columns={[
            '物料 / 基本单位',
            '仓库 · 库存状态',
            '库存标识',
            '库存',
            '预留',
            '来源可用量',
            '差额',
            '限制后差额',
            '核对结果',
          ]}
          render={(p) => [
            <Dimension r={p.r} />,
            p.r.warehouse + ' · ' + p.r.stockState,
            <Open
              active={selected === p}
              onClick={() => {
                setId(p.r.id);
                requestAnimationFrame(() => scroll(proof.current));
              }}
            >
              {p.r.fid}
            </Open>,
            n(p.r.qty),
            n(p.r.reserved),
            n(p.r.available),
            <b className={p.issue ? 'op-danger' : ''}>{n(p.delta)}</b>,
            n(p.residual),
            <Mark bad={!!p.issue} ok={!p.issue}>
              {p.status}
            </Mark>,
          ]}
        />
        {!!summary.length && (
          <div className="op-amounts">
            {summary.slice(0, 8).map(([u, , , low, high]) => (
              <span key={u}>
                {u} · 来源偏低 {fmt(Number(low), 6)} / 偏高{' '}
                {fmt(Number(high), 6)}
              </span>
            ))}
            {summary.length > 8 && '更多单位见 Excel'}
          </div>
        )}
      </Card>
      {selected && (
        <div ref={proof}>
          <StockSummary point={selected} data={data} />
        </div>
      )}
    </Report>
  );
}
const baseColumns = ['物料', '仓库', '货主', '基本单位', '库存'];
const planCols = [
  '日均消耗',
  '安全量',
  '采购天',
  '复核天',
  '周期内在途',
  '核实可用',
  '目标量',
  '缺口',
  '起订量',
  '包装倍数',
  '建议量',
  '预计首次缺货',
  '状态',
  '待核对原因',
];
const agingCols = [
  '期初',
  '最后出库',
  '最后消耗',
  '最大已知库龄',
  '呆滞数量',
  '呆滞占用',
  '币别',
  '状态',
  '待核对原因',
];
function ageStatus(g: InventoryGroup) {
  return g.issue
    ? '待核对'
    : g.idleUnknown
      ? '资料不足'
      : g.idle
        ? '存在呆滞'
        : !g.qty
          ? '无结存'
          : '未见呆滞';
}
function oldest(g: InventoryGroup) {
  return g.flow?.layers.reduce<number | undefined>(
    (a, l) => (l.days == null ? a : Math.max(a ?? 0, l.days)),
    undefined,
  );
}
function groupExport(
  rows: InventoryGroup[],
  plan: boolean,
  data: Book,
): Sheet[] {
  const main: Sheet = {
    name: plan ? '补货测算' : '库龄与呆滞',
    rows: [
      [...baseColumns, ...(plan ? planCols : agingCols)],
      ...rows.map((g) => {
        const p = g.plan;
        return [
          pointLabel(g.r),
          g.r.warehouse,
          g.r.owner,
          g.r.unit,
          g.qty,
          ...(plan
            ? [
                p.daily,
                p.safety,
                p.lead,
                p.cycle,
                p.inbound,
                p.free,
                p.target,
                p.gap,
                p.minimum,
                p.pack,
                p.suggestion,
                p.firstRisk,
                p.status,
                p.issues.join(' / '),
              ]
            : [
                g.policy?.opening,
                g.flow?.lastOut,
                g.flow?.lastUse,
                oldest(g),
                g.idle,
                g.idleValue,
                g.policy?.currency,
                ageStatus(g),
                g.issue || (g.idleUnknown ? '期初日期或覆盖天数不足' : ''),
              ]),
        ];
      }),
    ],
  };
  const sheets = [main, detailSheet(rows.flatMap((g) => g.pts))];
  if (!plan)
    sheets.push({
      name: '先进先出剩余层',
      rows: [
        [
          ...baseColumns.slice(0, 4),
          '入库来源',
          '入库日',
          '剩余量',
          '库龄天',
          '分段',
          '单位成本',
          '占用金额',
          '币别',
          '是否呆滞',
        ],
        ...rows.flatMap(
          (g) =>
            g.flow?.layers.map((l) => [
              pointLabel(g.r),
              g.r.warehouse,
              g.r.owner,
              g.r.unit,
              l.ref,
              l.date,
              l.qty,
              l.days,
              l.bucket,
              g.policy?.cost,
              l.value,
              g.policy?.currency,
              l.idle ? '是' : g.idleUnknown ? '待核对' : '否',
            ]) ?? [],
        ),
      ],
    });
  if (data.tables.policy)
    sheets.push(
      tableSheet(
        'policy',
        rows.flatMap((g) => (g.policy ? [g.policy] : [])),
      ),
    );
  if (data.tables.moves)
    sheets.push(
      tableSheet(
        'moves',
        rows.flatMap((g) => g.transactions ?? []),
      ),
    );
  if (data.tables.incoming && plan)
    sheets.push(
      tableSheet(
        'incoming',
        rows.flatMap((g) => g.incoming ?? []),
      ),
    );
  return sheets;
}
function ItemDetail({
  data,
  g,
  plan,
  o,
}: {
  data: Book;
  g: InventoryGroup;
  plan: boolean;
  o: PlanOptions;
}) {
  const { r, flow: f, policy: p, plan: a } = g;
  return (
    <Card
      title={pointLabel(r)}
      sub={[r.warehouse, r.owner, r.unit].join(' / ')}
      action={
        <Task
          data={data}
          title={[
            plan ? '复核补货' : '核对呆滞库存',
            r.warehouse,
            r.itemName || r.item,
          ].join(' · ')}
          due={plan ? a.firstRisk : undefined}
        />
      }
    >
      <div className="wo-stack">
        {plan ? (
          <>
            <div className="op-calc">
              {[
                ['日均消耗', n(a.daily)],
                ['× 覆盖天数', a.lead + ' + ' + a.cycle],
                ['+ 安全量', n(a.safety)],
                ['− 可用', n(a.free)],
                ['− 在途', n(a.inbound)],
                ['= 缺口', n(a.gap)],
                ['起订 / 包装', n(a.minimum) + ' / ' + n(a.pack)],
                ['建议补货', n(a.suggestion)],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <Notice>{a.issues.join(' · ')}</Notice>
            <p className="wo-sub">
              消耗窗口 {f?.start ?? '未核对'} 至 {data.day}，已核消耗{' '}
              {n(f?.consumed)}。在途按次日起至 {a.to}{' '}
              的预计到货日计入，到货日先收货再消耗。
              {a.firstRisk
                ? '按当前速度预计 ' + a.firstRisk + ' 首次出现缺货。'
                : ''}
              测算不生成采购单。
            </p>
          </>
        ) : (
          <>
            <Notice>
              {g.issue ||
                (g.idleUnknown
                  ? '期初日期未知或覆盖天数不足，未判定整组呆滞量。'
                  : '')}
            </Notice>
            <div className="wo-sub">
              剩余层按入库先后扣减。连续 {o.slow}{' '}
              天未出库且库龄达到阈值的部分计入呆滞。占用金额采用库存参数的单位成本估算，缺少成本时留空。
            </div>
            {f && (
              <Table
                items={f.layers}
                columns={[
                  '来源',
                  '入库日',
                  '库龄天',
                  '分段',
                  '剩余数量',
                  '单位成本',
                  '占用金额',
                  '判断',
                ]}
                render={(l) => [
                  l.ref,
                  l.date,
                  n(l.days),
                  l.bucket,
                  n(l.qty),
                  n(p?.cost),
                  l.value == null ? '—' : n(l.value) + ' ' + p?.currency,
                  l.idle ? (
                    <Mark bad>呆滞</Mark>
                  ) : g.idleUnknown ? (
                    '资料不足'
                  ) : (
                    '未达阈值'
                  ),
                ]}
                size={7}
                empty="本期无剩余库存层"
              />
            )}
          </>
        )}
        <div className="op-explain">
          <Mark ok={!!f} bad={!f}>
            {f ? '结存核对一致' : '结存待核对'}
          </Mark>
          <span>
            期初 {n(p?.opening)} · 流水 {p?.date || '—'} 至 {p?.through || '—'}{' '}
            · 结存 {n(f?.balance)} / 快照 {n(g.qty)} · 最后出库{' '}
            {f?.lastOut ?? '窗口内未见'}{' '}
          </span>
        </div>
        <details open>
          <summary>库存依据 · {g.pts.length} 行</summary>
          <StockProof pts={g.pts} />
        </details>
        <Evidence
          table="moves"
          rows={f?.ordered ?? g.transactions}
          title="收发流水"
          empty="该组未匹配收发流水"
        />
        {plan && (
          <Evidence
            table="incoming"
            rows={g.incoming}
            empty="该组未匹配在途采购"
          />
        )}
        <details>
          <summary>查看原始库存参数</summary>
          <Evidence table="policy" rows={p ? [p] : undefined} />
        </details>
      </div>
    </Card>
  );
}

function AgingSummary({ rows }: { rows: InventoryGroup[] }) {
  const layers = rows.flatMap(
    (g) =>
      g.flow?.layers.map((l) => ({ ...l, currency: g.policy?.currency })) ?? [],
  );
  const bands = [
    '0–29 天',
    '30–59 天',
    '60–89 天',
    '90–179 天',
    '180 天及以上',
    '期初日期未知',
  ];
  const grouped = group(layers, (l) => l.bucket);
  const totals = Array.from(
    group(
      layers.filter((l) => l.currency && l.value != null),
      (l) => l.currency!,
    ),
  );
  return (
    <Card
      title="库龄分布"
      sub="横条表示通过结存核对的剩余库存层数，金额按币别分列，仅计有成本的层。"
    >
      <div className="op-bands">
        {bands.map((b, i) => {
          const count = grouped.get(b)?.length ?? 0;
          return (
            <div key={b}>
              <span>{b}</span>
              <div>
                <i
                  style={{
                    width: (100 * count) / Math.max(1, layers.length) + '%',
                    background: i >= 4 ? 'var(--wo-danger)' : 'var(--wo-mark)',
                  }}
                />
              </div>
              <b>{count}</b>
            </div>
          );
        })}
      </div>
      <div className="op-amounts">
        {totals.map(([c, l]) => (
          <span key={c}>
            {c} · 总占用{' '}
            {fmt(
              sum(l, (v) => v.value!),
              2,
            )}{' '}
            / 确认呆滞{' '}
            {fmt(
              sum(l, (v) => (v.idle ? v.value! : 0)),
              2,
            )}
          </span>
        ))}
        <span>无成本 {layers.filter((l) => l.value == null).length} 层</span>
      </div>
    </Card>
  );
}

export default function InventoryView({
  data,
  op,
  options: o,
  apply,
}: {
  data: Book;
  op: Operation;
  options: PlanOptions;
  apply: (v: PlanOptions) => void;
}) {
  const navigate = useNavigate();
  const [chosen, choose] = useState<Set<string>>(new Set());
  const [error, warn] = useState('');
  const [q, search] = useState(''),
    [wh, warehouse] = useState(''),
    [filter, setFilter] = useState(''),
    [id, detail] = useState('');
  const report = useMemo(() => inventoryReport(data, o), [data, o]);
  const proof = useRef<HTMLDivElement>(null);
  const plan = op === 'replenishment';
  const status = (g: InventoryGroup) => (plan ? g.plan.status : ageStatus(g));
  const list = report.byItem,
    choice = new Set(
      match(
        list.map((g) => g.r),
        q,
      ),
    );
  const groups = list.filter(
    (g) => choice.has(g.r) && (!wh || wh === g.r.warehouse),
  );
  const rows = groups
    .filter((g) => !filter || status(g) === filter)
    .sort((a, b) =>
      plan
        ? Number(!!b.plan.firstRisk) - Number(!!a.plan.firstRisk) ||
          Number(!!b.plan.suggestion) - Number(!!a.plan.suggestion)
        : Number(!!b.idle) - Number(!!a.idle) ||
          (oldest(b) ?? 0) - (oldest(a) ?? 0),
    );
  const selected = rows.find((g) => g.id === id) ?? rows[0];
  const handoff = plan && data.source !== '示例';
  const candidates = rows.filter(
    (g) => !!g.plan.suggestion && !g.plan.issues.length,
  );
  const picked = candidates.filter((v) => chosen.has(v.id));
  const params: Cell[][] = plan
    ? [
        ['消耗天数', o.history],
        ['默认采购周期', o.lead],
        ['默认复核周期', o.cycle],
        ['默认安全库存', o.safety],
      ]
    : [['呆滞阈值天', o.slow]];
  return (
    <>
      {report.notes.map((note) => (
        <Notice key={note} tone="info">
          {note}
        </Notice>
      ))}
      {op === 'availability' ? (
        <Availability report={report} data={data} />
      ) : (
        <Report
          title={operations[op][0]}
          data={data}
          settings={[
            ...params,
            ['检索', q],
            ['仓库', wh || '全部'],
            ['状态', filter || '全部'],
            ...report.notes.map((s) => ['提示', s]),
          ]}
          sheets={() => groupExport(rows, plan, data)}
        >
          <Parameters
            values={o}
            apply={(next) => {
              if (next.lead + next.cycle < 1 || next.lead + next.cycle > 730) {
                warn('采购与复核周期合计需在 1–730 天内。当前结果仍按原参数。');
                return;
              }
              apply(next);
              warn('');
              setFilter('');
            }}
            inputs={
              plan
                ? [
                    ['history', '消耗天数', 1, 730],
                    ['lead', '默认采购周期天', 0, 730],
                    ['cycle', '默认复核周期天', 0, 730],
                    ['safety', '默认安全量', 0, 1e12, 0.000001, true],
                  ]
                : [['slow', '呆滞阈值天', 1, 3650]]
            }
            description={
              plan
                ? '物料参数优先使用库存参数表。未提供时采用此处的默认值，安全量留空会检查库存来源。'
                : '阈值以快照日回溯，覆盖不足或期初日期不明的层单独提示。'
            }
          />
          <Notice>{error}</Notice>
          <Stats
            items={
              plan
                ? [
                    ['物料库存组', groups.length],
                    [
                      '建议补货',
                      groups.filter((g) => g.plan.suggestion).length,
                    ],
                    [
                      '周期内缺货风险',
                      groups.filter((g) => g.plan.firstRisk).length,
                      true,
                    ],
                    [
                      '暂停测算',
                      groups.filter((g) => g.plan.issues.length).length,
                    ],
                  ]
                : [
                    ['物料库存组', groups.length],
                    ['通过结存核对', groups.filter((g) => g.flow).length],
                    ['存在呆滞', groups.filter((g) => g.idle).length, true],
                    [
                      '待核对或资料不足',
                      groups.filter((g) => !g.flow || g.idleUnknown).length,
                    ],
                  ]
            }
          />
          {!plan && <AgingSummary rows={rows} />}
          <Card
            title={plan ? '补货清单' : '库存分组'}
            sub={
              plan
                ? '近 ' +
                  o.history +
                  ' 天消耗 ÷ 天数 ×（采购 + 复核周期）+ 安全量 − 核实可用量 − 周期内在途。缺口取非负值，再按起订量与包装倍数向上取整。'
                : '按组织、货主、仓库、物料、规格和基本单位分组。当前呆滞阈值为 ' +
                  o.slow +
                  ' 天。'
            }
          >
            <div className="wo-row mb-3" data-no-export="">
              <SearchBox
                value={q}
                onChange={search}
                placeholder="搜索物料、规格或货主"
              />
              <Pick
                all="全部仓库"
                value={wh}
                onChange={warehouse}
                choices={list.map((g) => g.r.warehouse)}
              />
              <Pick
                all="全部状态"
                value={filter}
                onChange={setFilter}
                choices={list.map(status)}
              />
              {handoff && (
                <>
                  <button
                    className="wo-btn sm"
                    disabled={!candidates.length}
                    onClick={() => choose(new Set(candidates.map((g) => g.id)))}
                  >
                    全选已核建议
                  </button>
                  <button
                    className="wo-btn sm primary"
                    disabled={!picked.length}
                    onClick={() => {
                      try {
                        navigate(offerDraft(quickRestock(data, picked)));
                      } catch (e) {
                        warn((e as Error).message);
                      }
                    }}
                  >
                    所选 {picked.length} 组转草稿
                  </button>
                </>
              )}
            </div>
            <Table
              key={JSON.stringify([q, wh, filter])}
              items={rows}
              size={8}
              columns={[
                ...(handoff ? ['转草稿'] : []),
                '物料 / 基本单位',
                '仓库 / 货主',
                '库存',
                ...(plan
                  ? ['日均消耗', '核实可用', '在途', '建议量', '预计缺货日']
                  : ['最后出库', '最大已知库龄', '呆滞量', '呆滞占用']),
                '判断',
                '追溯',
              ]}
              render={(g) => [
                ...(handoff
                  ? [
                      <input
                        type="checkbox"
                        key={g.id}
                        aria-label={
                          '选择补货 ' + g.r.item + ' ' + g.r.warehouse
                        }
                        disabled={!g.plan.suggestion || !!g.plan.issues.length}
                        checked={chosen.has(g.id)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(g.id);
                          else next.delete(g.id);
                          choose(next);
                        }}
                      />,
                    ]
                  : []),
                <Dimension r={g.r} />,
                g.r.warehouse + ' / ' + g.r.owner,
                n(g.qty),
                ...(plan
                  ? [
                      n(g.plan.daily),
                      n(g.plan.free),
                      n(g.plan.inbound),
                      <strong>{n(g.plan.suggestion)}</strong>,
                      g.plan.firstRisk,
                    ]
                  : [
                      g.flow?.lastOut,
                      oldest(g) == null ? '—' : oldest(g) + ' 天',
                      n(g.idle),
                      g.idleValue != null
                        ? n(g.idleValue) + ' ' + g.policy?.currency
                        : '—',
                    ]),
                <Mark
                  bad={plan ? !!g.plan.firstRisk : !!g.idle}
                  ok={
                    plan
                      ? !!g.plan.suggestion && !g.plan.firstRisk
                      : ageStatus(g) === '未见呆滞'
                  }
                >
                  {status(g)}
                </Mark>,
                <Open
                  active={g === selected}
                  onClick={() => {
                    detail(g.id);
                    requestAnimationFrame(() => scroll(proof.current));
                  }}
                />,
              ]}
            />
          </Card>
          {selected && (
            <div ref={proof} className="wo-stack">
              <ItemDetail
                key={selected.id}
                data={data}
                g={selected}
                plan={plan}
                o={o}
              />
              {plan && (
                <Planning
                  key={data.time + selected.id}
                  data={data}
                  g={selected}
                />
              )}
            </div>
          )}
        </Report>
      )}
    </>
  );
}
