import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { Card, Table, Page, Notice, SearchBox } from '../office/Common';
import { updateOffice, useOffice } from '../office/book';
import { readBooks } from '../office/readBooks';
import { saveSheets, type Sheet } from '../office/files';
import { traceCatalog } from '../office/trace';
import { catalogOptions } from '../operations/live';
import { useJob } from './useJob';
import { CaseLink, FindBill, Metrics, Pick, Tabs, Field, Upload } from './Kit';
import {
  defaults,
  matchOrders,
  matchFile,
  supplementLines,
  matchTemplate,
  stages,
  parents,
  keyOf,
  issueKey,
  type Stage,
  type ProcSource,
  type Finding,
  type Matched,
} from './matching';
import {
  extensions,
  mapKey,
  extLabels,
  extFields,
  extRequired,
  validateBinding,
  queryMatching,
  exampleMatching,
} from './matchSources';

function Extension({ stage, parent }: { stage: Stage; parent: Stage }) {
  const k = mapKey(stage, parent);
  const stored = useOffice((s) => s.book.mapping[k]);
  const [fields, change] = useState<Record<string, string>>(stored ?? {});
  const [values, set] = useState<Map<string, string>>();
  const job = useJob();
  const current = useKingdeeStore((s) => !!s.sessionId);
  return (
    <div className="wo-stack">
      <div className="wo-row">
        <Field
          name="本账套表单标识"
          value={fields.form ?? ''}
          change={(form) => {
            set(undefined);
            change({ ...fields, form: form.trim() });
          }}
        />
        <button
          className="wo-btn"
          disabled={!!job.busy || !current || !fields.form}
          onClick={() =>
            job.start('字段', async (signal, _, guard) => {
              const v = catalogOptions(await traceCatalog(fields.form, signal));
              guard();
              set(v);
            })
          }
        >
          读取字段
        </button>
      </div>
      <div className="mg-fields">
        {extFields(stage).map((c) => (
          <label className="wo-label" key={c}>
            {extLabels[c]}
            {!extRequired(stage).includes(c) && '（选填）'}
            <input
              className="wo-field"
              list="match-options"
              maxLength={120}
              value={fields[c] ?? ''}
              onChange={(e) =>
                change({ ...fields, [c]: e.target.value.trim() })
              }
            />
          </label>
        ))}
      </div>
      <datalist id="match-options">
        {Array.from(values ?? [], ([code, label]) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </datalist>
      <div className="wo-row">
        <button
          className="wo-btn"
          disabled={!current || !!job.busy || !values}
          onClick={() =>
            job.run(
              '保存',
              async () => {
                validateBinding(stage, parent, fields, values);
                await updateOffice((d) => {
                  d.mapping[k] = fields;
                });
              },
              '已核对并保存映射，下次查询时生效',
            )
          }
        >
          核对并保存
        </button>
        {stored && (
          <button
            className="wo-btn"
            disabled={!!job.busy}
            onClick={() =>
              job.run(
                '停用',
                async () => {
                  await updateOffice((d) => {
                    delete d.mapping[k];
                  });
                  change({});
                  set(undefined);
                },
                '已停用此映射',
              )
            }
          >
            停用此映射
          </button>
        )}
      </div>
      <Notice>{job.error}</Notice>
    </div>
  );
}
function Links() {
  const [stage, pick] = useState<Stage>('采购发票'),
    [parent, choose] = useState<Stage>('采购入库');
  return (
    <details className="mg-fold">
      <summary>关联检验、发票、预付款与冲销表单</summary>
      <p className="wo-sub">
        采购申请、订单、收料、入库和退料沿用单据追踪。应付与付款沿用采购全链路的字段映射。这里选择能直接定位来源分录的业务表单，按组织与来源内码读取。审核与作废状态分别按
        C 和 A 判断有效。同一来源字段只应连接一种上游环节。
      </p>
      <div className="wo-row my-3">
        <Pick
          name="补充环节"
          items={extensions}
          value={stage}
          change={(v) => {
            pick(v);
            choose(parents[v][0]);
          }}
        />
        <Pick
          name="上游环节"
          items={parents[stage]}
          value={parent}
          change={choose}
        />
        <Link className="wo-btn sm" to="/work/procurement">
          应付与付款映射
        </Link>
      </div>
      <Extension key={stage + parent} stage={stage} parent={parent} />
    </details>
  );
}
const levels = ['差异与跟进', '订单分录', '来源明细'] as const;
const columns = [
  '订单号',
  '分录',
  '物料',
  '单位',
  '下单',
  '收料',
  '入库',
  '退料',
  '净入库',
  '净开票量',
  '币别',
  '正向开票',
  '应付发生',
  '付款发生',
  '净开票',
  '净应付',
  '净付款含冲抵',
  '未核实环节',
];
const orderCells = (v: Matched['orders'][number]) => [
  v.r.bill,
  v.r.entry,
  v.r.item,
  v.r.unit,
  v.r.qty,
  v.receipt,
  v.inbound,
  v.returned,
  v.received,
  v.invoiceQty,
  v.currency,
  v.issued,
  v.billed,
  v.paidOut,
  v.invoice,
  v.ap,
  v.paid,
  v.pending,
];
function matchOrigin(f: Finding, sample: boolean) {
  return {
    type: '采购勾稽' as const,
    key: issueKey(f),
    title: f.line.bill + ' · ' + f.issue,
    evidence: f.detail,
    bill: f.order?.bill ?? f.line.bill,
    entry: f.line.entry,
    vendor: f.line.vendor,
    org: f.line.org,
    demo: sample,
  };
}
function Results({ data, day }: { data: ProcSource; day: string }) {
  const [options, change] = useState(defaults),
    [tab, go] = useState<(typeof levels)[number]>(levels[0]);
  const [search, filter] = useState(''),
    [severity, choose] = useState('全部'),
    [detail, select] = useState(''),
    [extra, include] = useState<Stage[]>([]);
  const audit = useMemo(
    () => ({ ...data, covered: [...data.covered, ...extra] }),
    [data, extra],
  );
  const { orders, valid, findings, excluded, missing } = useMemo(
    () => matchOrders(audit, day, options),
    [audit, day, options],
  );
  const demo = data.source === '虚构示例';
  const current = orders.find((o) => keyOf(o.r) === detail);
  const match = (...values: unknown[]) =>
    values.join(' ').toLowerCase().includes(search.toLowerCase().trim());
  const reports = findings.filter(
    (f) =>
      (severity === '全部' || f.severity === severity) &&
      match(
        f.issue,
        f.order?.bill,
        f.line.bill,
        f.line.item,
        f.line.vendor,
        f.detail,
      ),
  );
  const job = useJob();
  const exportRows = (): Sheet[] => [
    {
      name: '核对依据',
      headerRow: null,
      rows: [
        ['来源', data.source],
        ['基准日', day],
        [
          '空白说明',
          '环节未核实、缺少必要的冲销来源或口径不一致，未计算对应净额。',
        ],
        ['已接入环节', data.covered.join('、')],
        ['手工确认空环节', extra.join('、')],
        ['未核实来源', missing.join('、')],
        ['金额容差', options.money],
        ['数量容差', options.quantity],
        ['未约交期跟进天数', options.grace],
        ['预付款提醒天数', options.advance],
        ['含检验核对', options.inspect],
        ...data.notes.map((n) => ['说明', n]),
      ],
    },
    {
      name: '全部差异',
      rows: [
        [
          '类别',
          '环节',
          '组织',
          '采购订单',
          '原始单据',
          '分录',
          '异常',
          '依据',
        ],
        ...findings.map((f) => [
          f.severity,
          f.line.stage,
          f.line.org,
          f.order?.bill,
          f.line.bill,
          f.line.entry,
          f.issue,
          f.detail,
        ]),
      ],
    },
    { name: '订单分录', rows: [columns, ...orders.map((o) => orderCells(o))] },
    ...matchTemplate(data.lines),
  ];
  return (
    <>
      <Card
        title={data.source + ' · 核对口径'}
        sub="数量按采购单位，金额按币别。红字、退货、退款及冲抵分别抵减。空白代表未核到，缺少红票、应付冲减、预付冲抵或退款来源时，只显示可核实的发生额，相应净额留空。"
      >
        <div className="wo-stack">
          <div className="mg-fields">
            {(
              [
                ['money', '金额容差', 100],
                ['quantity', '数量容差', 10],
                ['grace', '无交期时跟进天数', 3660],
                ['advance', '预付未冲提醒天数', 3660],
              ] as const
            ).map(([k, name, max]) => (
              <Field
                key={k}
                name={name}
                value={options[k]}
                type="number"
                min={0}
                max={max}
                change={(v) => {
                  if (
                    Number(v) >= 0 &&
                    Number(v) <= max &&
                    (max < 3660 || Number.isInteger(Number(v)))
                  )
                    change({ ...options, [k]: Number(v) });
                }}
              />
            ))}
          </div>
          <label className="wo-row text-sm">
            <input
              type="checkbox"
              checked={options.inspect}
              onChange={(e) =>
                change({ ...options, inspect: e.target.checked })
              }
            />
            核对检验数量与合格量
          </label>
          {!!missing.length && (
            <Notice tone="info">
              未核到的环节 · {missing.join('、')}。结论仅覆盖已接入环节。
            </Notice>
          )}
          {data.source === '工作簿' && (
            <details className="mg-fold">
              <summary>确认工作簿中已核实为零的环节</summary>
              <div className="wo-row">
                {stages
                  .filter((s) => !data.covered.includes(s))
                  .map((s) => (
                    <label key={s}>
                      <input
                        type="checkbox"
                        checked={extra.includes(s)}
                        onChange={(e) =>
                          include(
                            e.target.checked
                              ? [...extra, s]
                              : extra.filter((v) => v !== s),
                          )
                        }
                      />{' '}
                      {s}
                    </label>
                  ))}
              </div>
            </details>
          )}
          {data.notes.map((n, i) => (
            <p key={i} className="wo-sub">
              {n}
            </p>
          ))}
        </div>
      </Card>
      <Metrics
        items={[
          ['订单分录', orders.length, valid.length + ' 条有效来源'],
          [
            '差异',
            findings.filter((f) => f.severity === '差异').length,
            '按行及异常类型',
          ],
          ['需跟进', findings.filter((f) => f.severity === '跟进').length],
          [
            '待补资料',
            findings.filter((f) => f.severity === '待补资料').length,
            '排除或作废 ' + excluded + ' 行',
          ],
        ]}
      />
      <Card
        action={
          <button
            className="wo-btn"
            disabled={!!job.busy}
            onClick={() =>
              job.run('导出', () =>
                saveSheets('采购勾稽 · ' + data.source, exportRows()),
              )
            }
          >
            导出全部核对依据
          </button>
        }
        title="逐行查看"
      >
        <div className="wo-stack">
          <Tabs
            label="明细类型"
            value={tab}
            items={levels}
            onChange={(v) => {
              go(v);
              select('');
              filter('');
            }}
          />
          <div className="wo-row">
            <SearchBox
              value={search}
              onChange={filter}
              placeholder="查单号、供应商或物料"
            />
            {tab === levels[0] && (
              <Pick
                name="关注类型"
                items={['全部', '差异', '跟进', '待补资料']}
                value={severity}
                change={choose}
              />
            )}
            {current && (
              <button className="wo-btn" onClick={() => select('')}>
                清除订单筛选 · {current.r.bill} / {current.r.entry}
              </button>
            )}
          </div>
          {tab === levels[0] && (
            <Table
              items={reports}
              columns={[
                '级别',
                '环节',
                '采购订单',
                '原始单号',
                '分录',
                '异常',
                '依据',
                '处理',
              ]}
              render={(f) => [
                <span
                  className={f.severity === '差异' ? 'wo-warn' : 'wo-badge'}
                >
                  {f.severity}
                </span>,
                f.line.stage,
                f.order?.bill,
                <FindBill value={f.line.bill} example={demo} />,
                f.line.entry,
                f.issue,
                f.detail,
                <CaseLink origin={matchOrigin(f, demo)} />,
              ]}
              empty={
                missing.length
                  ? '已读范围内没有匹配项，仍有未核环节。'
                  : '当前筛选没有匹配的异常。'
              }
            />
          )}
          {tab === levels[1] && (
            <Table
              items={orders.filter((v) =>
                match(v.r.bill, v.r.item, v.r.vendor),
              )}
              columns={['追溯', ...columns]}
              render={(v) => [
                <button
                  className="wo-btn sm"
                  onClick={() => {
                    select(keyOf(v.r));
                    filter('');
                    go('来源明细');
                  }}
                >
                  关联 {v.linked.length} 行
                </button>,
                ...orderCells(v),
              ]}
            />
          )}
          {tab === levels[2] && (
            <Table
              items={(current?.linked ?? data.lines).filter((r) =>
                match(r.bill, r.item, r.vendor, r.stage, r.proof),
              )}
              columns={[
                '环节',
                '日期',
                '单据',
                '分录',
                '供应商',
                '物料',
                '数量',
                '单位',
                '含税额',
                '币别',
                '外部凭证',
                '来源环节',
                '来源内码',
                '来源分录',
                '状态',
              ]}
              render={(r) => [
                r.stage,
                r.date,
                <FindBill value={r.bill} example={demo} />,
                r.entry,
                r.vendor,
                r.item,
                r.qty,
                r.unit,
                r.amount,
                r.currency,
                r.proof,
                r.parent,
                r.parentFid,
                r.parentEntry,
                r.status,
              ]}
            />
          )}
          <Notice>{job.error}</Notice>
        </div>
      </Card>
    </>
  );
}
export default function MatchingPage() {
  const day = useBusinessDay(),
    job = useJob(),
    online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const state = useLocation().state,
    scope = useKingdeeStore(connectionKey);
  const [bills, enter] = useState<string>(
      state?.scope === scope && typeof state?.bill === 'string'
        ? state.bill
        : '',
    ),
    [data, set] = useState<ProcSource>();
  const [revision, advance] = useState(0);
  function upload(f: File, append = false) {
    return job.start('载入', async (signal, _, guard) => {
      const [g] = await readBooks([f], { signal });
      guard();
      const extra = matchFile(g);
      const next = append && data ? supplementLines(data, extra) : extra;
      advance((v) => v + 1);
      set(next);
    });
  }
  return (
    <Page
      title="采购全流程对账"
      sub="串联请购、订单、收料、检验、入库、发票、应付和付款，按来源分录核对退货及冲销。"
    >
      <Card
        title="选择核对来源"
        sub="可一次核对多张采购订单。需要覆盖未下单的请购或没有直接关联的单据时，请使用完整工作簿。"
      >
        <div
          className="wo-stack"
          data-help-screen={data ? 'matching-ready' : 'matching-start'}
        >
          <textarea
            className="wo-field w-full"
            rows={2}
            aria-label="采购订单号"
            value={bills}
            maxLength={3900}
            placeholder="完整采购订单号，多个用空格或换行分隔"
            onChange={(e) => {
              enter(e.target.value);
              set(undefined);
            }}
            disabled={!!job.busy}
          />
          <div className="wo-row">
            <button
              className="wo-btn primary"
              disabled={!!job.busy || !online || !bills.trim()}
              onClick={() =>
                job.start('核对', async (s, p, g) => {
                  set(undefined);
                  const d = await queryMatching(bills, day, s, p);
                  g();
                  set(d);
                })
              }
            >
              只读核对订单
            </button>
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() => {
                set(exampleMatching(day));
                job.setError('');
              }}
            >
              查看虚构示例
            </button>
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() =>
                job.run('模板', () =>
                  saveSheets('采购逐行勾稽', matchTemplate()),
                )
              }
            >
              空白模板
            </button>
            <Upload disabled={!!job.busy} read={(f) => upload(f)} />
            {data?.source.startsWith('金蝶') && (
              <Upload
                text="补充未接入环节"
                disabled={!!job.busy}
                read={(f) => upload(f, true)}
              />
            )}
            {job.progress && (
              <button className="wo-btn" onClick={job.stop}>
                {job.progress} · 停止
              </button>
            )}
          </div>
          <Notice>{job.error}</Notice>
          <Links />
        </div>
      </Card>
      {data && <Results data={data} key={data.source + revision} day={day} />}
    </Page>
  );
}
