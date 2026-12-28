import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Notice, Table } from '../office/Common';
import { Field, Metrics, Pick } from '../management/Kit';
import { money, round, row } from '../procurement/model';
import { DataPane } from './DataPane';
import type { Desk } from './context';
import { lineAmount } from '../procurement/amounts';
import {
  buildPlan,
  verifySimulation,
  standard,
  by,
  transfers,
  substitutes,
  planDraft,
  sum,
  daysBetween,
  type Plan,
} from './planning';
import { meta, type Simulation } from './records';
import { stockKey } from './catalog';
import Distribute from './Distribute';
const Chart = lazy(() => import('./PlanChart'));
const controls = [
  ['days', '计划天数', 365],
  ['cover', '最低保障天数', 365],
  ['lead', '手定周期（0 按物料）', 365],
  ['holiday', '停工天数', 365],
  ['season', '季节系数 %', 1000],
  ['growth', '销量变化 %', 1000],
  ['price', '成本变化 %', 1000],
  ['safety', '安全量系数 %', 500],
  ['delay', '在途延期天数', 365],
  ['cost', '每次订货费用', 1e8],
  ['holding', '年持有成本率 %', 100],
] as const;
const modes = ['均衡', '成本优先', '交付优先'] as const;
const identity = (p: Plan) =>
  [p.r.item, p.r.spec, p.r.warehouse, p.r.owner].join(' / ');
export function Planning({
  c,
  warehouse = false,
}: {
  c: Desk;
  warehouse?: boolean;
}) {
  const [options, edit] = useState(standard),
    [o, set] = useState(standard),
    [selected, pick] = useState(''),
    [name, title] = useState('滚动计划 ' + c.day),
    [version, choose] = useState(''),
    [filter, find] = useState(''),
    [only, change] = useState(false);
  const plans = useMemo(() => buildPlan(c.book, c.day, o), [c.book, c.day, o]);
  const valid = plans.filter((p) => !p.problems.length),
    gaps = valid.filter((p) => p.qty > 0);
  const rows = plans.filter(
    (p) =>
      (!only || p.qty > 0) &&
      [identity(p), p.r.group, p.r.name, p.r.org].join(' ').includes(filter),
  );
  const p = rows.find((v) => v.key === selected) ?? rows[0];
  const evaluate = (options: Simulation) => {
    try {
      verifySimulation(options);
      set(options);
      edit(options);
      c.job.setError('');
    } catch (e) {
      c.job.setError((e as Error).message);
    }
  };
  const compare = useMemo(
    () =>
      modes.map((mode) => {
        const variants = plans
          .filter((p) => !p.problems.length)
          .map((p) => {
            const qty = p.quantityFor(mode);
            return {
              currency: p.r.currency,
              qty,
              amount: lineAmount(qty, p.price),
              urgent: qty > 0 && p.due < p.earliest,
            };
          });
        return {
          mode,
          urgent: variants.filter((p) => p.urgent).length,
          amounts: [...by(variants, (p) => p.currency)]
            .map(([k, v]) => money(sum(v, (r) => r.amount)) + ' ' + k)
            .join(' / '),
          lines: variants.filter((p) => p.qty > 0).length,
        };
      }),
    [plans],
  );
  const old =
    c.book.versions.find((v) => v.id === version) ?? c.book.versions[0];
  const snapshot = new Map(old?.lines.map((l) => [l.key, l]));
  const isScenario = !!(
    o.growth ||
    o.price ||
    o.delay ||
    o.exclude ||
    o.safety !== 100
  );
  const sheet = {
    name: '采购计划',
    rows: [
      [
        '组织',
        '货主',
        '仓库',
        '物料编码',
        '规格',
        '单位',
        '安全量',
        '预计消耗',
        '可用',
        '已核在途',
        '建议数量',
        '原始缺口',
        '币别',
        '预算金额',
        '建议交期',
        '风险',
        '来源',
      ],
      ...rows.map((v) => [
        v.r.org,
        v.r.owner,
        v.r.warehouse,
        v.r.item,
        v.r.spec,
        v.r.unit,
        v.safety,
        v.forecast,
        v.available,
        v.problems.length ? null : v.inbound,
        v.problems.length ? null : v.qty,
        v.problems.length ? null : v.gap,
        v.r.currency,
        v.problems.length ? null : v.amount,
        v.due,
        v.problems.join('、') || (v.urgent ? '存在缺口' : '已试算'),
        v.r.origin,
      ]),
    ],
  };
  return (
    <>
      <div className="wo-row">
        <Link to="/work/supply/data" className="wo-btn">
          维护资料
        </Link>
        <span className="wo-sub">
          按组织、货主、仓库、物料、规格和单位分组。试算不会变更库存。有效在途和各批次库存请核对至计划结束日。
        </span>
      </div>
      <Metrics
        items={[
          ['库存分组', plans.length],
          ['需采购', gaps.length, '仅资料齐全的分组'],
          ['交期紧张', gaps.filter((p) => p.urgent).length],
          ['暂停试算', plans.length - valid.length],
        ]}
      />
      <Card
        title={warehouse ? '调拨与替代试算' : '滚动采购计划'}
        action={
          <button
            className="wo-btn"
            disabled={!rows.length}
            onClick={() => c.output(name, [sheet])}
          >
            导出当前计划
          </button>
        }
      >
        <div className="wo-row">
          {([1, 7, 30] as const).map((n, i) => (
            <button
              key={n}
              className="wo-btn"
              aria-pressed={o.days === n}
              onClick={() => evaluate({ ...options, days: n })}
            >
              {['日计划', '周计划', '30 天计划'][i]}
            </button>
          ))}
          <Pick
            name="采购策略"
            items={modes}
            value={options.mode}
            change={(mode) => edit({ ...options, mode })}
          />
          <Pick
            name="订单与预测"
            items={['取较大值', '独立叠加', '仅明确需求', '仅预测']}
            value={options.basis}
            change={(basis) => edit({ ...options, basis })}
          />
          <Pick
            name="消耗天数"
            items={['7', '30', '90']}
            value={String(options.window)}
            change={(v) => edit({ ...options, window: +v })}
          />
          <Pick
            name="服务水平 %"
            items={['90', '95', '98', '99']}
            value={String(options.service)}
            change={(v) => edit({ ...options, service: +v })}
          />
          <button className="wo-btn primary" onClick={() => evaluate(options)}>
            重新计算
          </button>
        </div>
        <details className="sp-detail">
          <summary>
            调整模拟参数 · 涨价、延期、供应中断、销量、安全量与资金
          </summary>
          <div className="wo-filter">
            {controls.map(([k, label, max]) => (
              <Field
                key={k}
                type="number"
                name={label}
                min={k === 'price' || k === 'growth' ? -100 : 0}
                max={max}
                value={options[k]}
                change={(v) => edit({ ...options, [k]: Number(v) })}
              />
            ))}
            <Field
              name="模拟停供供应商"
              value={options.exclude}
              change={(exclude) => edit({ ...options, exclude })}
            />
          </div>
          <button className="wo-btn" onClick={() => evaluate(standard)}>
            恢复默认参数
          </button>
          <p className="wo-sub">
            按覆盖期内最大累计缺口取整。预测使用已核日耗或移动均值和近期趋势，剔除异常日。安全量综合需求与交付波动、历史延误、保障量和维护下限。经济批量仅在有实际缺口时参与成本方案。
          </p>
        </details>
        {options !== o && (
          <Notice tone="info">有参数尚未应用，表格保持上次结果。</Notice>
        )}
        {isScenario && (
          <Notice tone="info">
            正在模拟假设变化。可保存版本进行比较，恢复实际参数后再转草稿。
          </Notice>
        )}
        <Table
          items={compare}
          columns={[
            '方案',
            '拟采购项数',
            '交期风险',
            '预计货款（按币别）',
            '操作',
          ]}
          render={(v) => [
            v.mode,
            v.lines,
            v.urgent,
            v.amounts || '待核',
            <button
              className="wo-btn sm"
              onClick={() => evaluate({ ...o, mode: v.mode })}
            >
              使用参数
            </button>,
          ]}
        />
        <div className="wo-row">
          <Field name="查找物料或仓库" value={filter} change={find} />
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => change(e.target.checked)}
            />{' '}
            仅看缺口
          </label>
          <Field name="版本名称" value={name} change={title} />
          <button
            className="wo-btn"
            disabled={!valid.length || !name.trim()}
            onClick={() =>
              c.job.run(
                '保存版本',
                () =>
                  c.save((b) => {
                    b.versions.unshift({
                      ...meta(c.actor),
                      day: c.day,
                      name,
                      options: o,
                      lines: valid.map((v) => v.line),
                    });
                  }, '保存计划版本 ' + name),
                '计划已保存',
              )
            }
          >
            保存完整版本
          </button>
          <button
            className="wo-btn primary"
            disabled={!gaps.length || c.demo || isScenario || options !== o}
            onClick={() =>
              c.handoff(
                'restock',
                gaps.map((t) => planDraft(t, c.day)),
                name,
              )
            }
          >
            全部有效需求转草稿 · {gaps.length}
          </button>
        </div>
        <Table
          items={rows}
          columns={[
            '查看',
            '组织 / 货主',
            '物料 / 仓库',
            '单位',
            '可用',
            '在途',
            '预测与订单',
            '安全量',
            '缺口',
            '建议量',
            '较选中版本',
            '预计货款',
            '最早风险',
            '核对',
          ]}
          render={(v) => {
            const ok = !v.problems.length,
              prior = snapshot.get(v.key);
            return [
              <button
                className="wo-btn sm"
                aria-pressed={p === v}
                onClick={() => pick(v.key)}
              >
                详情
              </button>,
              v.r.org + ' / ' + v.r.owner,
              v.r.item + ' / ' + v.r.warehouse,
              v.r.unit,
              v.available,
              ok ? v.inbound : '待核',
              ok ? v.forecast : '待核',
              ok ? v.safety : '待核',
              ok ? v.gap : '—',
              ok ? v.qty : '—',
              ok && prior ? round(v.qty - prior.qty) : '—',
              ok ? v.amount + ' ' + v.r.currency : '—',
              v.atRisk || '—',
              v.problems.join(' · ') || (v.urgent ? '及早催交' : '可试算'),
            ];
          }}
        />
      </Card>
      {p && (
        <PlanDetail
          key={p.key + JSON.stringify(o)}
          c={c}
          p={p}
          plans={plans}
          simulation={isScenario || options !== o}
          exclude={o.exclude}
        />
      )}
      {old && (
        <Card
          title="版本对比与执行率"
          sub="执行量按版本保存业务日起相同库存分组的有效订单及入库统计。无逐单计划编号时仅供范围对照。"
        >
          <div className="wo-row">
            <select
              className="wo-field"
              aria-label="历史版本"
              value={old.id}
              onChange={(e) => choose(e.target.value)}
            >
              {c.book.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.at.slice(0, 16)}
                </option>
              ))}
            </select>
            <button className="wo-btn" onClick={() => evaluate(old.options)}>
              重用参数
            </button>
          </div>
          <Table
            items={old.lines}
            columns={[
              '物料',
              '版本数量',
              '本次数量',
              '金额变化',
              '已下单',
              '净入库',
              '执行率',
            ]}
            render={(l) => {
              const v = plans.find(
                (p) => p.key === l.key && !p.problems.length,
              );
              const bought = c.data.orders.filter(
                  (t) =>
                    stockKey(t) === l.key &&
                    t.date >= old.day &&
                    t.date <= c.day &&
                    !['未审核', '已取消'].includes(t.status),
                ),
                qty = sum(bought, (t) => t.qty);
              return [
                l.item,
                l.qty,
                v?.qty,
                v && v.r.currency === l.currency
                  ? money(v.amount - l.qty * l.price) + ' ' + l.currency
                  : '—',
                qty,
                sum(bought, (t) => t.stocked - t.returned),
                l.qty ? ((qty / l.qty) * 100).toFixed(1) + '%' : '—',
              ];
            }}
          />
        </Card>
      )}
      {warehouse && <Slow c={c} plans={plans} />}
      {(
        [
          'stock',
          'usage',
          'demand',
          'orders',
          ...(warehouse
            ? (['transfer', 'substitutes', 'disposal'] as const)
            : (['quotes'] as const)),
        ] as const
      ).map((k) => (
        <DataPane c={c} key={k} topic={k} />
      ))}
    </>
  );
}
function PlanDetail({
  c,
  p,
  plans,
  simulation,
  exclude,
}: {
  c: Desk;
  p: Plan;
  plans: Plan[];
  simulation: boolean;
  exclude: string;
}) {
  const [vendor, select] = useState(''),
    [product, apply] = useState('');
  const road = transfers(plans, p, c.book),
    alternates = substitutes(plans, p, c.book, c.day, vendor, product);
  const test = p.backtest,
    r = p.r,
    ready = !p.problems.length && !!p.qty;
  return (
    <>
      <Card
        title={identity(p)}
        sub={
          '覆盖至 ' +
          p.end +
          ' · 最早常规到货 ' +
          p.earliest +
          ' · 明确需求 ' +
          p.explicit +
          ' · 计划日耗 ' +
          p.daily
        }
      >
        <Notice>{p.problems.join('、')}</Notice>
        <Metrics
          items={[
            [
              '7 / 30 / 90 天日均消耗',
              [p.period.avg7, p.period.avg30, p.period.avg90]
                .map((n) => n ?? '—')
                .join(' / '),
              '已剔除 ' + p.period.outliers + ' 个异常日',
            ],
            [
              '历史交期波动',
              p.stats.samples ? p.stats.sd + ' 天' : '无样本',
              '交期样本 ' + p.stats.samples,
            ],
            ['经济批量', p.economic || '—'],
            ['缺货天数', p.problems.length ? '待核' : p.below],
          ]}
        />
        {test && (
          <Notice tone="info">
            安全库存滚动回测 · {test.n} 个历史窗口，原策略缺货 {test.old}{' '}
            次，试算策略 {test.new} 次，平均安全库存占用变化 {test.capital}{' '}
            {r.currency}。每个窗口只使用起始日前耗用，交期按计划天数。
          </Notice>
        )}
        {!p.problems.length && (
          <Suspense fallback="生成逐日曲线…">
            <Chart p={p} />
          </Suspense>
        )}
        <details>
          <summary>逐日推演及受影响的需求单</summary>
          <Table
            items={p.needs}
            columns={['来源', '单号', '分录', '需求日', '数量', '优先级']}
            render={(v) => [v.kind, v.bill, v.line, v.due, v.qty, v.priority]}
          />
          <Table
            items={p.timeline}
            columns={['日期', '在途到货', '明确需求', '综合消耗', '预计结余']}
            render={(v) => [v.date, v.received, v.orders, v.need, v.left]}
          />
        </details>
      </Card>
      {ready && (
        <Card
          title="调拨、采购与替代"
          sub="调拨总额含运输和剩余采购，不含调出库存的历史成本。替代须技术和质量双确认，不自动更改需求。"
        >
          <div className="wo-row">
            <Field name="指定供应商" value={vendor} change={select} />
            <Field name="指定产品" value={product} change={apply} />
            <button
              className="wo-btn"
              disabled={simulation || c.demo}
              onClick={() =>
                c.handoff('restock', [planDraft(p, c.day)], r.item + ' 补货')
              }
            >
              转补货草稿
            </button>
          </div>
          <Table
            items={road}
            columns={[
              '调出仓',
              '可调数量',
              '到仓日',
              '采购余量',
              '调拨运费',
              '组合支出',
              '相比纯采购少支出',
              '操作',
            ]}
            render={(v) => [
              v.t.r.warehouse,
              v.qty,
              v.eta,
              v.remaining,
              v.cost,
              v.total,
              money(p.amount - v.total) + ' ' + r.currency,
              <button
                className="wo-btn sm"
                disabled={simulation || c.demo}
                onClick={() =>
                  c.handoff(
                    'transfer',
                    [
                      row({
                        org: r.org,
                        owner: r.owner,
                        material: r.item,
                        spec: r.spec,
                        unit: r.unit,
                        warehouse: v.road.from,
                        destination: r.warehouse,
                        qty: String(v.qty),
                        due: v.eta,
                        reason: '调拨优先 · 覆盖至 ' + p.end,
                      }),
                    ],
                    '调拨 ' + r.item,
                  )
                }
              >
                生成调拨复核稿
              </button>,
            ]}
          />
          <Table
            items={alternates}
            columns={[
              '替代编码',
              '审批依据',
              '比例',
              '可替代数量',
              '消耗替代件',
              '成本差额',
            ]}
            render={(v) => [
              v.t.r.item,
              v.v.ref,
              v.ratio,
              v.qty,
              v.consumed,
              v.saving,
            ]}
          />
        </Card>
      )}
      {ready && !simulation && (
        <Distribute c={c} source={planDraft(p, c.day)} exclude={exclude} />
      )}
    </>
  );
}
function Slow({ c, plans }: { c: Desk; plans: Plan[] }) {
  const [age, set] = useState(90);
  const slow = plans.filter(
    (p) => p.r.last && daysBetween(c.day, p.r.last) >= age && p.available > 0,
  );
  return (
    <Card
      title="呆滞与资金释放"
      sub="没有末次出库日期的记录不推测库龄。处理方式及实际结果在下方呆滞处理表登记。"
      action={
        <Field
          name="未出库天数"
          type="number"
          min={0}
          value={age}
          change={(v) => set(+v)}
        />
      }
    >
      <Table
        items={slow}
        columns={[
          '物料和仓库',
          '最后采购',
          '最后出库',
          '金额',
          '预计耗尽天数',
          '仍在采购',
          '可调往',
          '建议',
          '已释放',
        ]}
        render={(p) => {
          const lines = c.data.disposal.filter(
            (t) => stockKey(t) === p.key && t.currency === p.r.currency,
          );
          const dest = plans
            .filter(
              (v) =>
                v.qty > 0 && transfers(plans, v, c.book).some((a) => a.t === p),
            )
            .map((v) => v.r.warehouse);
          return [
            identity(p),
            p.r.bought,
            p.r.last,
            money(p.r.cost * p.available) + ' ' + p.r.currency,
            p.daily ? Math.ceil(p.available / p.daily) : '无日耗',
            sum(p.current, (t) => t.pending),
            dest.join('、'),
            p.current.length
              ? '核对未结采购，评估停采'
              : dest.length
                ? '跨仓消耗'
                : '核实替代、退供或折价',
            sum(lines, (t) => t.value),
          ];
        }}
      />
    </Card>
  );
}
