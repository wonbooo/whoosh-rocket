import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useOffice, updateOffice } from '../office/book';
import { Card, Page, Table, Notice, SearchBox } from '../office/Common';
import { saveSheets } from '../office/files';
import { readBooks } from '../office/readBooks';
import { fmt } from '../insights/lines';
import {
  bases,
  spans,
  costPeriod,
  costExample,
  decompose,
  saveTarget,
  targetMatch,
  type CostSet,
  type Basis,
  type Bridge,
} from './cost';
import { costFile, costFromFile, loadCost, costResult } from './costSources';
import { alternatives, summarizeVendors } from './vendors';
import { Field, Pick, FindBill, CaseLink, Metrics, Upload } from './Kit';
import { useJob } from './useJob';

const money = (v?: number) => (v == null ? '—' : fmt(v, 2));
const pct = (v?: number) => (v == null ? '—' : fmt(v * 100, 1) + '%');
function Goal({
  set,
  bridge,
  basis,
  split,
}: {
  set: CostSet;
  bridge: Bridge;
  basis: Basis;
  split: boolean;
}) {
  const goals = useOffice((s) => s.book.goals);
  const id = {
    org: bridge.org,
    currency: bridge.currency,
    period: set.dates.period,
    basis: basis + (split ? ' · 同供应商' : ''),
  };
  const draft = set.source === '示例';
  const [sample, simulate] = useState<number | undefined>(1500);
  const target = draft ? sample : goals?.find((g) => targetMatch(g, id))?.goal;
  const [input, edit] = useState(String(target ?? ''));
  const job = useJob();
  async function save() {
    if (!input.trim()) throw new Error('请输入目标金额，删除目标请填 0');
    const t = { ...id, goal: Number(input) };
    if (draft) {
      simulate(saveTarget([], t)[0]?.goal);
      return;
    }
    await updateOffice((d) => {
      d.goals = saveTarget(d.goals ?? [], t);
    });
  }
  return (
    <div className="wo-stack">
      <div className="wo-row spread">
        <div className="wo-row">
          <Field
            type="number"
            min={0}
            name={id.period + ' 降本目标 · ' + id.currency}
            value={input}
            change={edit}
            hint="0 清除目标"
          />
          <button
            className="wo-btn"
            disabled={!!job.busy}
            onClick={() =>
              job.run('目标', save, draft ? '已调整演练目标' : '已更新本机目标')
            }
          >
            {draft ? '试设目标' : '保存目标'}
          </button>
        </div>
        <div className="wo-row">
          <div className="text-sm">
            {target
              ? '目标 ' +
                money(target) +
                ' · ' +
                (bridge.ready
                  ? '完成 ' +
                    pct(bridge.saving / target) +
                    ' · 还差 ' +
                    money(Math.max(0, target - bridge.saving))
                  : '待核，进度暂停')
              : '尚未设置目标'}
          </div>
          <button
            className="wo-btn"
            disabled={!!job.busy}
            onClick={() =>
              job.run('导出', () =>
                saveSheets(
                  '降本分析 · ' +
                    set.source +
                    ' · ' +
                    id.period +
                    ' · ' +
                    id.currency,
                  costResult(set, bridge, basis, split, target),
                ),
              )
            }
          >
            导出当前分析
          </button>
        </div>
      </div>
      <Notice>{job.error}</Notice>
    </div>
  );
}
function BridgeView({
  bridge: b,
  basis,
  set,
  split,
  day,
}: {
  bridge: Bridge;
  basis: Basis;
  set: CostSet;
  split: boolean;
  day: string;
}) {
  const [term, search] = useState(''),
    [row, select] = useState('');
  const entries = useOffice((s) => s.book.supplierEvents);
  const vendors = useMemo(
    () => (set.source === '金蝶' ? summarizeVendors(entries ?? [], day) : []),
    [entries, day, set.source],
  );
  const items = b.parts.filter((p) =>
    [
      p.r.item,
      p.r.itemName,
      p.r.spec,
      ...p.list.map((r) => r.vendor + ' ' + r.vendorName + ' ' + r.bill),
    ]
      .join(' ')
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const p = items.find((p) => p.r.id === row) ?? items[0];
  const offers = p
    ? alternatives(
        vendors,
        p.r.item!,
        p.r.spec ?? '',
        p.r.unit!,
        b.currency,
        p.now.qty,
        day,
        true,
      )
    : [];
  return (
    <>
      <Card
        title={set.dates.period + ' · 组织 ' + b.org + ' · ' + b.currency}
        sub={
          basis +
          ' · ' +
          (split ? '同品同供方' : '同品跨供方，单价包含供方结构变化') +
          ' · ' +
          (set.dates.full ? '完整日历期间' : '截至所选日期的进度')
        }
      >
        <div className="wo-stack">
          {b.missing && (
            <Notice tone="info">
              {b.missing}
              ，请核实日期、币别和来源覆盖。单期数据仅展示已核金额和单价，暂停增减、停购及目标进度计算。
            </Notice>
          )}
          {b.rejected.length > 0 && (
            <Notice>
              {b.rejected.length}{' '}
              行暂未计入。为避免低估成本，相同分组两期一并暂缓比较。请展开待核明细。
            </Notice>
          )}
          <Metrics
            items={[
              [
                '本期已核金额',
                b.parts.length && b.hasCurrent ? money(b.actual) : '—',
                '基期 ' + (b.parts.length && b.hasPrior ? money(b.old) : '—'),
              ],
              [
                '价格节省',
                b.comparable ? money(b.saving) : '无可比项',
                '降本率 ' + pct(b.ratio),
              ],
              [
                '数量影响',
                b.comparable ? money(b.volume) : '—',
                '可比组 ' + b.comparable,
              ],
              [
                '已核金额变化',
                b.parts.length && !b.missing ? money(b.change) : '—',
                b.missing ||
                  '新增 ' + money(b.added) + ' · 停购减少 ' + money(b.ceased),
              ],
            ]}
          />
          <Goal set={set} bridge={b} basis={basis} split={split} />
          <p className="wo-sub">
            价格节省 =（基期加权单价 − 本期加权单价）× 本期数量。金额变动 =
            数量影响 − 价格节省 + 新增 −
            停购减少。目标按期间、口径、组织、币别和分组分别记录，价格节省不代表实际付款减少。
          </p>
          {!!b.rejected.length && (
            <details className="mg-fold">
              <summary>待核明细 · {b.rejected.length} 行</summary>
              <Table
                items={b.rejected}
                columns={['单号', '分录', '物料', '数量', '含税金额', '原因']}
                render={({ v, problem }) => [
                  <FindBill value={v.bill} example={set.source !== '金蝶'} />,
                  v.entry,
                  v.item,
                  v.qty,
                  v.amount,
                  problem,
                ]}
              />
            </details>
          )}
        </div>
      </Card>
      <Card
        title="价格与数量变动"
        sub="价格影响为正表示采购变贵。不同规格、单位或币别分别计算。筛选只影响下方明细。"
        action={
          <SearchBox
            value={term}
            onChange={search}
            placeholder="物料、供应商、单号"
          />
        }
      >
        <Table
          items={items}
          columns={[
            '分析',
            '物料',
            '名称 / 规格',
            '单位',
            '供方',
            '状态',
            '基期量',
            '本期量',
            '基期单价',
            '本期单价',
            '价格影响',
            '数量影响',
            '新增停购',
            '变动',
            '合同超支 / 涉及行',
          ]}
          render={(v) => [
            <button
              className="wo-btn sm"
              aria-pressed={p === v}
              onClick={() => select(v.r.id)}
            >
              查看
            </button>,
            v.r.item,
            [v.r.itemName, v.r.spec].filter(Boolean).join(' / '),
            v.r.unit,
            split ? v.r.vendor : v.vendors + ' 家',
            v.status,
            b.hasPrior ? v.prior.qty : '—',
            b.hasCurrent ? v.now.qty : '—',
            fmt(v.prior.price, 6),
            fmt(v.now.price, 6),
            money(b.missing ? undefined : v.price),
            money(b.missing ? undefined : v.volume),
            money(b.missing ? undefined : v.mix),
            money(b.missing ? undefined : v.delta),
            v.contractCount
              ? money(v.contractImpact) + ' / ' + v.contractCount
              : '—',
          ]}
        />
      </Card>
      {p && (
        <Card
          title={p.r.item + ' · ' + (p.r.itemName ?? '') + ' · ' + p.r.unit}
          sub={
            '按采购单位核对，合同超支仅计有有效基准的本期分录。最低含税成交价 ' +
            fmt(p.best, 6)
          }
        >
          <div className="wo-stack">
            <Table
              items={p.list}
              columns={[
                '下单日',
                '采购单',
                '分录',
                '供应商',
                '数量',
                '含税单价',
                '合同价',
                '报价',
                '未税额',
                '税额',
                '含税额',
                '运费',
                '包装',
                '加工',
                '基准依据',
                '操作',
              ]}
              render={(v) => [
                v.date,
                <FindBill value={v.bill} example={set.source !== '金蝶'} />,
                v.entry,
                v.vendorName || v.vendor,
                v.qty,
                fmt(v.amount! / v.qty!, 6),
                v.contract,
                v.quote,
                v.netAmount,
                v.taxAmount,
                v.amount,
                v.freight,
                v.packaging,
                v.processing,
                v.basisNote,
                <CaseLink
                  label="复核成本"
                  origin={{
                    type: '对账',
                    title: '采购成本 · ' + v.item,
                    key: 'cost/' + v.org + '/' + v.fid + '/' + v.entry,
                    org: v.org,
                    vendor: v.vendor,
                    bill: v.bill,
                    entry: v.entry,
                    day: v.date,
                    evidence:
                      basis +
                      ' · ' +
                      v.qty +
                      v.unit! +
                      ' · 含税金额 ' +
                      v.amount +
                      ' ' +
                      v.currency,
                    demo: set.source === '示例',
                  }}
                />,
              ]}
            />
            {set.source === '金蝶' && !!p.now.qty && (
              <>
                <div className="wo-row">
                  <strong>以本期数量模拟当前供方报价</strong>
                  <Link className="wo-btn sm" to="/work/vendors">
                    供应商档案
                  </Link>
                </div>
                <p className="wo-sub">
                  仅比较当前仍有效的整批报价。参考差额采用原含税成交总额减一次含运报价，未计原订单额外运费和转换成本。替代物料需技术复核，不计入降本进度。
                </p>
                <Table
                  items={offers}
                  columns={[
                    '供应商',
                    '物料',
                    '有效至',
                    '含运报价',
                    '参考差额',
                    '适用性',
                  ]}
                  render={(o) => [
                    o.p.name,
                    o.v.item,
                    o.v.until,
                    money(o.cost),
                    money((p.now.gross ?? 0) * p.now.qty - o.cost),
                    o.conflict
                      ? '同档多价'
                      : !o.eligible
                        ? '资料待核'
                        : o.v.item === p.r.item
                          ? '同品候选'
                          : '替代待核',
                  ]}
                />
              </>
            )}
          </div>
        </Card>
      )}
    </>
  );
}
export default function CostPage() {
  const day = useBusinessDay(),
    online = useKingdeeStore((s) => !!s.sessionId);
  const [month, choose] = useState(day.slice(0, 7)),
    [span, setSpan] = useState<(typeof spans)[number]>(spans[0]),
    [basis, switchBasis] = useState<Basis>(bases[0]);
  const [set, put] = useState<CostSet>(),
    [id, select] = useState(''),
    [split, group] = useState(false);
  const result = useMemo(
    () => (set ? decompose(set, basis, split) : []),
    [set, basis, split],
  );
  const current = result.find((v) => v.id === id) ?? result[0];
  const job = useJob();
  const dates = () => costPeriod(day, month, span);
  const upload = (f: File, live?: CostSet) =>
    job.start('导入', async (signal, _, guard) => {
      const [sheet] = await readBooks([f], { signal });
      guard();
      put(costFromFile(sheet, dates(), live));
    });
  return (
    <Page
      title="采购成本与降本"
      sub="从有效采购订单出发，分析同规格、采购单位和原币的价格变化。到货成本包括另行分摊的运费、包装费和加工费。"
      action={
        <Link className="wo-btn" to="/work/deviations">
          采购价格偏离
        </Link>
      }
    >
      <Card>
        <div
          className="wo-stack"
          data-help-screen={set && current ? 'cost-ready' : 'cost-start'}
        >
          <div className="mg-fields">
            <Pick
              name="目标周期"
              value={span}
              items={spans}
              disabled={!!job.busy}
              change={(v) => {
                setSpan(v);
                put(undefined);
              }}
            />
            <Field
              name="所在月份"
              type="month"
              value={month}
              change={(v) => {
                choose(v);
                put(undefined);
              }}
              disabled={!!job.busy}
            />
            <Pick
              name="计算口径"
              value={basis}
              items={bases}
              change={switchBasis}
            />
            <label className="wo-row text-sm">
              <input
                type="checkbox"
                checked={split}
                onChange={(e) => group(e.target.checked)}
              />
              按供应商分别比较
            </label>
          </div>
          <div className="wo-row">
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() => job.run('示例', () => put(costExample(dates())))}
            >
              查看虚构示例
            </button>
            <button
              className="wo-btn primary"
              disabled={!online || !!job.busy}
              onClick={() =>
                job.start('读取', async (signal, progress, guard) => {
                  put(undefined);
                  const result = await loadCost(dates(), signal, progress);
                  guard();
                  put(result);
                })
              }
            >
              读取金蝶
            </button>
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() =>
                job.run('模板', () => saveSheets('成本明细', costFile()))
              }
            >
              空白模板
            </button>
            <Upload disabled={!!job.busy} read={(f) => upload(f)} />
            {set?.source === '金蝶' && (
              <>
                <button
                  className="wo-btn"
                  disabled={!!job.busy}
                  onClick={() =>
                    job.run('补录表', () =>
                      saveSheets('费用补录', costFile(set.lines)),
                    )
                  }
                >
                  下载费用补录表
                </button>
                <Upload
                  text="补齐金蝶费用"
                  read={(f) => upload(f, set)}
                  disabled={!!job.busy}
                />
              </>
            )}
            {job.progress && (
              <button className="wo-btn" onClick={job.stop}>
                {job.progress} · 停止
              </button>
            )}
          </div>
          <Notice>{job.error}</Notice>
          {set && (
            <>
              <div className="wo-sub">
                {set.source} · {set.dates.current.from} 至{' '}
                {set.dates.current.to}，对比 {set.dates.previous.from} 至{' '}
                {set.dates.previous.to} · {set.lines.length} 行
              </div>
              {set.notes.map((n, i) => (
                <Notice key={i} tone="info">
                  {n}
                </Notice>
              ))}
              <div className="wo-row">
                {result.map((v) => (
                  <button
                    key={v.id}
                    className="wo-btn"
                    aria-pressed={v === current}
                    onClick={() => select(v.id)}
                  >
                    {v.org + ' · ' + v.currency}
                  </button>
                ))}
                {!result.length && '窗口内没有有效的采购成交行'}
              </div>
            </>
          )}
        </div>
      </Card>
      {set && current && (
        <BridgeView
          key={[set.source, set.dates.period, current.id, basis, split].join(
            '/',
          )}
          bridge={current}
          set={set}
          basis={basis}
          split={split}
          day={day}
        />
      )}
    </Page>
  );
}
