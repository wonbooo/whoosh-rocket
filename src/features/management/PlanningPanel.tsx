import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { offerDraft, plannedRow } from '../procurement/sources';
import { draft } from '../procurement/model';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, Table, Notice } from '../office/Common';
import { useOffice } from '../office/book';
import { supplierScores } from '../office/supplierMetrics';
import { saveSheets } from '../office/files';
import type { Book } from '../operations/model';
import type { InventoryGroup } from '../operations/inventory';
import { Task } from '../operations/Shared';
import { move } from '../insights/dates';
import { fmt } from '../insights/lines';
import { readData } from '../insights/read';
import { summarizeVendors, vendorExample } from './vendors';
import {
  demandModes,
  forecast,
  forecastDefaults,
  forecastSheets,
  orderDemand,
  type Forecast,
  type Allocation,
} from './planning';
import { Field, Metrics, Pick } from './Kit';
import { useJob } from './useJob';

const show = (v?: number | null) => (v == null ? '—' : fmt(100 * v, 1) + '%');
const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
export default function Planning({
  data,
  g,
}: {
  data: Book;
  g: InventoryGroup;
}) {
  const navigate = useNavigate();
  const { day, source } = data,
    { r } = g;
  const [o, set] = useState<Forecast>(() => forecastDefaults(g)),
    job = useJob();
  const [scores, store] =
    useState<Awaited<ReturnType<typeof supplierScores>>>();
  const online =
    useKingdeeStore((s) => !!s.sessionId && String(s.orgId) === r.org) &&
    data.source === '金蝶';
  const [feedback, message] = useState('');
  const events = useOffice((s) => s.book.supplierEvents);
  const profiles = useMemo(
    () =>
      summarizeVendors(
        source === '示例'
          ? vendorExample(day).map((v) => ({
              ...v,
              item: r.item ?? '',
              unit: r.unit ?? '',
              spec: r.spec ?? '',
              currency: g.policy?.currency ?? 'CNY',
            }))
          : online
            ? (events ?? [])
            : [],
        day,
        scores?.byCode,
      ),
    [source, r, online, events, day, g.policy, scores],
  );
  const outcome = useMemo(() => {
    try {
      return { f: forecast(g, day, o, profiles) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [g, day, o, profiles]);
  const f = outcome.f;
  const edit = (patch: Partial<Forecast>) => set((v) => ({ ...v, ...patch }));
  const schedule = (index: number, patch: Partial<Allocation>) =>
    edit({
      demand: o.demand.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    });
  const number = (
    k: 'season' | 'holiday' | 'buffer' | 'budget' | 'quantity' | 'unitCost',
    label: string,
  ) => (
    <Field
      name={label}
      type="number"
      min={0}
      value={o[k] ?? ''}
      change={(v) =>
        edit({
          [k]:
            num(v) ??
            (['budget', 'quantity', 'unitCost'].includes(k) ? undefined : 0),
        })
      }
    />
  );
  const window = g.plan.period + o.holiday + o.buffer;
  const end =
    Number.isInteger(window) && window > 0 && window <= 730
      ? move(day, window)
      : '';
  const sales = () =>
    job.start('销售需求', async (signal, _, guard) => {
      const rows = await readData({ id: 'sales', scope: 'current' }, signal, {
        today: day,
        verifyEnd: true,
        range: { from: move(day, 1), to: end },
        lookup: { by: 'item', value: r.item!, exact: true },
      });
      const items = orderDemand(g, rows.rows, day);
      guard();
      message(
        '已读 ' +
          rows.rows.length +
          ' 行，组织、规格和单位相符 ' +
          items.length +
          ' 行。分配初始为零，请逐行核实。' +
          rows.notes.join('。'),
      );
      edit({ demand: [...o.demand.filter((s) => s.max == null), ...items] });
    });
  return (
    <Card
      title="需求、交期与预算试算"
      sub={
        '当前库存组 ' +
        [r.org, r.owner, r.warehouse, r.item, r.spec, r.unit]
          .filter(Boolean)
          .join(' / ') +
        ' · ' +
        source +
        ' · ' +
        day
      }
      action={
        <button
          className="wo-btn"
          disabled={!!job.busy || !f}
          onClick={() =>
            f &&
            job.run('导出', () =>
              saveSheets(
                '补货计划 · ' + source + ' · ' + day,
                forecastSheets(g, day, o, f, source),
              ),
            )
          }
        >
          导出计划与依据
        </button>
      }
    >
      <div className="wo-stack">
        <div className="mg-fields">
          {number('season', '季节系数 %')}
          {number('holiday', '假期顺延天数')}
          {number('buffer', '供应风险缓冲天数')}
          <Pick
            name="销售需求与历史消耗"
            items={demandModes}
            value={o.mode}
            change={(mode) => edit({ mode })}
          />
          <Field
            name="预算及报价币别"
            value={o.currency}
            change={(currency) =>
              edit({
                currency: currency.trim(),
                unitCost: undefined,
                budget: undefined,
              })
            }
          />
          {number('budget', '本组采购预算，选填')}
          {number('unitCost', '参考采购单价，选填')}
        </div>
        <p className="wo-sub">
          截至 {end || '日期待核'}
          ，逐日比较累计销售需求与季节调整后的累计消耗。仅在订单独立于历史消耗时选叠加。取覆盖期内的最大安全缺口，按起订量和包装倍数向上取整。参考单价初始采用库存单位成本，报价另列。
        </p>
        <details className="mg-fold">
          <summary>分配销售未交需求 · {o.demand.length} 行</summary>
          <div className="wo-stack">
            <div className="wo-row">
              <button
                className="wo-btn"
                disabled={!!job.busy}
                onClick={() =>
                  edit({
                    demand: [
                      ...o.demand,
                      { ref: '', due: move(day, 1), qty: 0 },
                    ],
                  })
                }
              >
                添加需求
              </button>
              {online && (
                <button
                  className="wo-btn"
                  disabled={
                    !!job.busy || !end || o.demand.some((v) => v.max != null)
                  }
                  onClick={sales}
                >
                  读取交期内的销售未交行
                </button>
              )}
              {source === '示例' && (
                <button
                  className="wo-btn"
                  disabled={o.demand.some((x) => x.ref === 'XS-演练 / 1')}
                  onClick={() =>
                    edit({
                      demand: [
                        ...o.demand,
                        {
                          ref: 'XS-演练 / 1',
                          due: move(day, 3),
                          qty: 140,
                          max: 180,
                        },
                      ],
                    })
                  }
                >
                  加入示例需求
                </button>
              )}
              {!!o.demand.length && (
                <button
                  className="wo-btn"
                  onClick={() => {
                    message('');
                    edit({ demand: [] });
                  }}
                >
                  清空本次分配
                </button>
              )}
            </div>
            <Notice tone="info">
              只填分配给本仓、本货主且未被库存预留覆盖的数量。未交量不会自动加入计算。跨仓、历史逾期需求及已分配数量需核实后手动录入。
            </Notice>
            <Notice tone="info">{feedback}</Notice>
            <Table
              items={o.demand}
              columns={['单号 / 行号', '交期', '未交量', '本组分配量', '操作']}
              render={(a, i) => [
                a.max == null ? (
                  <input
                    className="wo-field"
                    aria-label="需求编号"
                    value={a.ref}
                    onChange={(e) => schedule(i, { ref: e.target.value })}
                  />
                ) : (
                  a.ref
                ),
                a.max == null ? (
                  <input
                    type="date"
                    aria-label="需求交期"
                    className="wo-field"
                    value={a.due}
                    onChange={(e) => schedule(i, { due: e.target.value })}
                  />
                ) : (
                  a.due
                ),
                a.max,
                <input
                  type="number"
                  min={0}
                  max={a.max}
                  aria-label="本组分配数量"
                  className="wo-field"
                  value={a.qty}
                  onChange={(e) => schedule(i, { qty: +e.target.value })}
                />,
                <button
                  className="wo-btn sm"
                  onClick={() =>
                    edit({ demand: o.demand.filter((x) => x !== a) })
                  }
                >
                  移除
                </button>,
              ]}
            />
          </div>
        </details>
        <div className="mg-fields">
          {number('quantity', '人工调整量，空白用建议值')}
          <Field
            name="调整理由"
            value={o.reason}
            change={(reason) => edit({ reason })}
          />
        </div>
        <Notice>{outcome.error || job.error}</Notice>
        {f && (
          <>
            <Metrics
              items={[
                [
                  '全期建议量 · ' + r.unit,
                  fmt(f.suggested, 6),
                  '峰值安全缺口 ' + fmt(f.peak, 6),
                ],
                [
                  '复核量',
                  fmt(f.quantity, 6),
                  '未覆盖安全缺口 ' + fmt(f.left, 6),
                ],
                [
                  '首次缺货',
                  f.firstRisk || '期内无',
                  '为保安全量最晚下单日 ' + (f.lastOrder || '—'),
                ],
                ['预计到货', f.eta, '到货前缺货 ' + fmt(f.beforeArrival, 6)],
                [
                  '参考采购成本',
                  f.cost != null ? fmt(f.cost, 2) + ' ' + o.currency : '未计价',
                  f.excess == null
                    ? '未测算预算'
                    : f.excess
                      ? '超预算 ' + fmt(f.excess, 2)
                      : '参考价在预算内',
                ],
                [
                  '库存占用',
                  f.capital != null
                    ? fmt(f.capital, 2) + ' ' + g.policy?.currency
                    : '未计价',
                  '快照账面量 × 单位成本',
                ],
              ]}
            />
            {f.urgent > 0 && (
              <Notice>
                首次低于安全库存为 {f.firstGap}，到货前最高安全缺口{' '}
                {fmt(f.urgent, 6)} {r.unit}
                。全期建议须提前到货才有效，请先评估加急或调拨。仅覆盖正常到货日及以后建议{' '}
                {fmt(f.regular, 6)} {r.unit}，两种建议不可相加。
              </Notice>
            )}
            {(f.quantity < f.regular || !!f.excess) && (
              <Notice>
                复核量不足或超出参考预算，请核对资金与供应安排。系统不会自动削减订单量。
              </Notice>
            )}
            {source !== '示例' && (
              <div className="wo-row">
                <span className="wo-sub">
                  移交已核实方案，三种口径不可重复使用
                </span>
                {(['合并', '常规', '加急'] as const).map((mode) => (
                  <button
                    key={mode}
                    className="wo-btn sm"
                    disabled={
                      !!job.busy ||
                      !(mode === '合并'
                        ? f.quantity
                        : mode === '常规'
                          ? f.regular
                          : f.urgent)
                    }
                    onClick={() =>
                      job.run('移交', () => {
                        const r = plannedRow(data, g, o, f, mode);
                        navigate(
                          offerDraft(
                            draft(
                              'restock',
                              [r],
                              mode + '补货 · ' + r.material,
                            ),
                          ),
                        );
                      })
                    }
                  >
                    {mode}转草稿
                  </button>
                ))}
              </div>
            )}
            <div className="wo-row spread">
              <h3 className="text-sm font-semibold">可比报价与供应商表现</h3>
              <div className="wo-row">
                {online && (
                  <button
                    disabled={!!job.busy}
                    className="wo-btn sm"
                    onClick={() =>
                      job.start('供方评价', async (signal, _, guard) => {
                        const value = await supplierScores(signal);
                        guard();
                        store(value);
                      })
                    }
                  >
                    更新近六月评价
                  </button>
                )}
                <Link to="/work/vendors" className="wo-btn sm">
                  维护供应商资料
                </Link>
                <Task
                  data={data}
                  title={
                    '复核补货 · ' +
                    r.warehouse +
                    ' · ' +
                    r.item +
                    ' ' +
                    f.quantity +
                    ' ' +
                    r.unit +
                    (f.best ? ' · ' + f.best.v.name : '')
                  }
                  due={f.lastOrder && f.lastOrder > day ? f.lastOrder : day}
                />
              </div>
            </div>
            {scores?.notices.map((n) => (
              <Notice tone="info" key={n}>
                {n}
              </Notice>
            ))}
            <p className="wo-sub">
              按复核量匹配同规格、同单位、同币别的有效报价。优先比较资质有效、评价完整、按期交付至少
              80%、检验合格至少
              95%、可赶上缺货日且不超已填预算的供方，再按含运总价、评分和到货日排序。未读评价时准时率取档案承诺兑现率。
            </p>
            {scores?.notices.map((note) => (
              <Notice key={note} tone="info">
                {note}
              </Notice>
            ))}
            <Table
              items={f.candidates}
              columns={[
                '状态',
                '供应商',
                '含运总计',
                '到货日',
                '准时率',
                '合格率',
                '评分',
                '超预算',
                '说明',
              ]}
              empty={
                source === '工作簿'
                  ? '独立工作簿不关联登录账套的供应商。'
                  : '暂无符合订量及规格的有效报价。'
              }
              render={(c) => [
                c === f.best
                  ? '优先比较'
                  : !c.issues.length && c.confidence
                    ? '可比较'
                    : '待核',
                c.v.name,
                fmt(c.cost, 2) + ' ' + o.currency,
                c.arrives,
                show(c.onTime),
                show(c.quality),
                c.score == null ? '—' : fmt(c.score, 1),
                c.over,
                c.issues.join('、') || (!c.confidence ? '缺完整评价' : c.risk),
              ]}
            />
            <details className="mg-fold">
              <summary>
                逐日计划 · {f.timeline.length} 天 · 日均 {fmt(f.rate, 6)}{' '}
                {r.unit}
              </summary>
              <Table
                columns={[
                  '日期',
                  '在途到货',
                  '分配量',
                  '累计消耗预测',
                  '累计销售',
                  '累计需求',
                  '余量',
                  '安全缺口',
                  '含本次计划余量',
                  '未覆盖安全缺口',
                ]}
                items={f.timeline}
                render={(t) => [
                  t.date,
                  t.inbound,
                  t.order,
                  t.normal,
                  t.sold,
                  t.need,
                  t.remaining,
                  t.missing,
                  t.after,
                  t.uncovered,
                ]}
              />
            </details>
          </>
        )}
      </div>
    </Card>
  );
}
