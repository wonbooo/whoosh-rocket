import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { Card, Notice, Page, SearchBox, Table } from '../office/Common';
import { useOffice, updateOffice } from '../office/book';
import { supplierScores } from '../office/supplierMetrics';
import { readBooks } from '../office/readBooks';
import { saveSheets, type Sheet } from '../office/files';
import { fmt } from '../insights/lines';
import { actions, type VendorEvent } from './records';
import {
  vendorNotice,
  newVendorEvent,
  vendorExample,
  parseVendorFile,
  addEvents,
  vendorSheets,
  summarizeVendors,
  documents,
  priceChange,
  alternatives,
  type Profile,
} from './vendors';
import { Metrics, Tabs, Upload, Field, Pick, CaseLink } from './Kit';
import { useJob } from './useJob';
const tabs = ['供应商档案', '有效报价与替代', '记录台账'] as const;
const percent = (n: number | null | undefined) =>
  n == null ? '—' : fmt(n * 100, 1) + '%';
const hint = (v: VendorEvent) =>
  [
    v.document,
    v.item,
    v.qty ? v.qty + ' ' + v.unit : '',
    v.price ? v.price + ' ' + v.currency : '',
    v.details,
  ]
    .filter(Boolean)
    .join(' · ');
function Form({
  initial,
  close,
  save,
  day,
}: {
  initial: VendorEvent;
  close: () => void;
  save: (v: VendorEvent) => Promise<void>;
  day: string;
}) {
  const [v, set] = useState(initial),
    job = useJob();
  const input = (k: keyof VendorEvent, name: string, type = 'text') => (
    <Field
      name={name}
      value={String(v[k])}
      type={type}
      min={type === 'number' ? 0 : undefined}
      change={(x) => set({ ...v, [k]: type === 'number' ? Number(x) : x })}
    />
  );
  const quote = priceChange(v);
  const delivery = v.kind === '交付承诺' || v.kind === '到货记录';
  return (
    <Card
      title="登记供应商业务"
      sub="同一供应商每条记录使用不同编号，后续到货和复核填写原编号。准入结果留在工作台，不修改金蝶档案。"
      action={
        <button className="wo-btn sm" onClick={close}>
          取消
        </button>
      }
    >
      <form
        className="wo-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void job.run(
            '登记',
            async () => {
              if (v.date > day)
                throw new Error('业务登记日不能晚于今天，承诺日期请填在截止日');
              const next = {
                ...v,
                ref: v.ref.trim(),
                vendor: v.vendor.trim(),
                reference: v.reference.trim(),
                currency: v.currency.trim().toUpperCase(),
              };
              await save(next);
              close();
            },
            '已登记到当前工作台',
          );
        }}
      >
        <div className="mg-fields">
          <Pick
            name="业务类型"
            items={actions}
            value={v.kind}
            change={(kind) =>
              set(
                newVendorEvent(v.date, v.owner, {
                  vendor: v.vendor,
                  name: v.name,
                  kind,
                  demo: v.demo,
                }),
              )
            }
          />
          {input('vendor', '供应商编码')}
          {input('name', '供应商名称')}
          {input('date', '业务日期', 'date')}
          {input('ref', '本次记录编号')}
          {input('reference', '关联记录编号')}
          {input('owner', '经办人')}
          {v.kind === '资质更新' && (
            <Pick
              name="资料类别"
              items={['', ...documents]}
              value={v.document}
              change={(document) => set({ ...v, document })}
            />
          )}
          {input(
            'until',
            quote
              ? '有效截止日'
              : v.kind === '交付承诺'
                ? '承诺交付日'
                : '截止日（如有）',
            'date',
          )}
          {(quote ||
            delivery ||
            ['不合格', '退货', '补货'].includes(v.kind)) && (
            <>
              {input('item', '物料编码')}
              {input('spec', '规格')}
              {input('unit', '单位')}
              {input('qty', quote ? '起订量' : '数量', 'number')}
            </>
          )}
          {(quote || v.kind === '扣款' || v.kind === '索赔') && (
            <>
              {input('currency', '币别')}
              {input('price', quote ? '含税单价' : '本次总金额', 'number')}
            </>
          )}
          {quote && (
            <>
              {input('freight', '含税整单运费', 'number')}
              {input('lead', '交期天数', 'number')}
              {input('alternative', '可替代的原物料编码')}
            </>
          )}
        </div>
        <label className="wo-label">
          原因与处理依据
          <textarea
            className="wo-field"
            rows={2}
            maxLength={1000}
            value={v.details}
            onChange={(e) => set({ ...v, details: e.target.value })}
          />
        </label>
        <Notice>{job.error}</Notice>
        <div className="wo-row">
          <button className="wo-btn primary" disabled={!!job.busy}>
            保存记录
          </button>
        </div>
      </form>
    </Card>
  );
}
const statsHeaders = [
  '编码',
  '供应商',
  '准入',
  '本机资料项',
  '风险提示',
  '风险依据',
  '待跟进',
  '已到期承诺',
  '兑现率',
  '交付及时率',
  '检验合格率',
  '评价等级',
];
const summary = (p: Profile) => [
  p.code,
  p.name,
  p.approval,
  p.filled + ' / 4',
  p.risk,
  p.reasons.join('、'),
  p.actions.length,
  p.mature.length,
  percent(p.kept),
  percent(p.score?.timeliness),
  percent(p.score?.quality),
  p.score?.rating,
];
function Quotes({ profiles, day }: { profiles: Profile[]; day: string }) {
  const [first] = profiles.flatMap((p) => p.list).filter(priceChange);
  const [query, change] = useState({
    item: first?.item ?? '',
    spec: first?.spec ?? '',
    currency: first?.currency ?? 'CNY',
    unit: first?.unit ?? '',
    qty: Math.max(100, first?.qty ?? 1),
  });
  const [allow, include] = useState(false);
  const list = alternatives(
    profiles,
    query.item,
    query.spec,
    query.unit,
    query.currency,
    query.qty,
    day,
    allow,
  );
  return (
    <Card
      title="阶梯报价与替代供应商"
      sub="仅比较生效期内、币别和单位相同的报价。先选满足订量的最高一档，再用最新生效价。同档调价生效后，旧价不会因调价到期而恢复。同档同日价格、运费或交期不同需复核。准入通过、四项资料齐全有效且没有高关注风险的报价可列为候选。"
    >
      <div className="wo-stack">
        <div className="mg-fields">
          {(
            [
              ['item', '物料编码'],
              ['spec', '规格'],
              ['unit', '单位'],
              ['currency', '币别'],
              ['qty', '需求量'],
            ] as const
          ).map(([k, label]) => (
            <Field
              key={k}
              name={label}
              type={k === 'qty' ? 'number' : 'text'}
              value={query[k]}
              change={(v) =>
                change({ ...query, [k]: k === 'qty' ? Number(v) : v })
              }
            />
          ))}
        </div>
        <label className="wo-row text-sm">
          <input
            type="checkbox"
            checked={allow}
            onChange={(e) => include(e.target.checked)}
          />
          包含已登记可替代此物料的其他编码，技术适用性需另行确认
        </label>
        <Table
          columns={[
            '适用性',
            '供应商',
            '物料 / 规格',
            '起订量',
            '单价',
            '运费',
            '含运总计',
            '交期',
            '有效至',
            '供方风险',
          ]}
          items={list}
          render={({ p, v, eligible, cost, conflict }) => [
            conflict
              ? '同档冲突'
              : !eligible
                ? '待核'
                : v.item === query.item
                  ? '同品候选'
                  : '替代待确认',
            p.name,
            v.item + ' ' + v.spec,
            v.qty,
            v.price,
            v.freight,
            cost + ' ' + v.currency,
            v.lead ? v.lead + ' 天' : '未登记',
            v.until,
            p.risk,
          ]}
          empty="请核对物料、规格、单位、币别、需求数量及有效期。"
        />
      </div>
    </Card>
  );
}
export default function VendorsPage() {
  const day = useBusinessDay(),
    online = useKingdeeStore((s) => !!s.sessionId),
    actor = useKingdeeStore((s) => s.userName || s.username || '本机经办人');
  const events = useOffice((s) => s.book.supplierEvents);
  const [sample, demo] = useState<VendorEvent[]>(),
    [edit, draft] = useState<VendorEvent>(),
    [view, show] = useState<(typeof tabs)[number]>(tabs[0]),
    [term, search] = useState(''),
    [vendor, select] = useState('');
  const [month, choose] = useState(day.slice(0, 7)),
    [scores, set] = useState<Awaited<ReturnType<typeof supplierScores>>>();
  const job = useJob();
  const list = useMemo(() => sample ?? events ?? [], [sample, events]);
  const profiles = useMemo(
    () => summarizeVendors(list, day, sample ? undefined : scores?.byCode),
    [list, day, sample, scores],
  );
  const matches = (...s: string[]) =>
    s.join(' ').toLowerCase().includes(term.toLowerCase().trim());
  const visible = profiles.filter((p) =>
    matches(p.code, p.name, p.approval, p.risk),
  );
  const selected = visible.find((x) => x.code === vendor) ?? visible[0];
  function add(
    p?: Profile,
    kind: VendorEvent['kind'] = '准入申请',
    source?: VendorEvent,
  ) {
    const v = newVendorEvent(day, actor, {
      vendor: p?.code ?? '',
      name: p?.name ?? '',
      kind,
      demo: !!sample,
      reference: source?.ref ?? '',
      item: source?.item ?? '',
      spec: source?.spec ?? '',
      unit: source?.unit ?? '',
    });
    draft(v);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  async function save(entries: VendorEvent[]) {
    if (sample) demo(addEvents(sample, entries));
    else
      await updateOffice((d) => {
        d.supplierEvents = addEvents(d.supplierEvents ?? [], entries);
      });
    select(entries[0].vendor);
    search('');
  }
  const activity = (p: Profile, e: VendorEvent) => (
    <CaseLink
      origin={{
        type: '供方',
        key: e.id,
        title: p.name + ' · ' + e.kind + ' ' + e.ref,
        demo: !!sample,
        vendor: p.code,
        day: e.date,
        evidence: hint(e).slice(0, 960),
      }}
    />
  );
  const report = (): Sheet[] => [
    { name: '供方状况', rows: [statsHeaders, ...profiles.map(summary)] },
    {
      name: '承诺兑现',
      rows: [
        [
          '供应商',
          '记录',
          '承诺日',
          '物料',
          '单位',
          '承诺量',
          '按期到',
          '累计到',
          '剩余',
          '状态',
        ],
        ...profiles.flatMap((p) =>
          p.promises.map((t) => [
            p.name,
            t.r.ref,
            t.r.until,
            t.r.item,
            t.r.unit,
            t.r.qty,
            t.onTime,
            t.total,
            t.left,
            t.status,
          ]),
        ),
      ],
    },
    ...vendorSheets(list),
  ];
  return (
    <Page
      title="供应商全周期管理"
      sub="本机准入与履约台账，按供应商编码关联当前组织的月度评价。业务记录只追加，保留变更依据。"
      action={
        <div className="wo-row">
          <Link to="/work/quotes" className="wo-btn">
            询价比价
          </Link>
          <button className="wo-btn primary" onClick={() => add()}>
            登记业务
          </button>
        </div>
      }
    >
      <Card>
        <div className="wo-stack">
          <div className="wo-row">
            <button
              className="wo-btn"
              onClick={() => {
                draft(undefined);
                demo(sample ? undefined : vendorExample(day));
                select('');
                search('');
                show(tabs[0]);
                job.setError('');
              }}
            >
              <span data-help-screen={sample ? 'demo-vendor' : 'vendor'}>
                {sample ? '返回个人台账' : '查看虚构示例'}
              </span>
            </button>
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() =>
                job.run('下载', () =>
                  saveSheets('供应商全周期', vendorSheets([])),
                )
              }
            >
              空白模板
            </button>
            {!sample && (
              <Upload
                disabled={!!job.busy || !!edit}
                read={(f) =>
                  job.start(
                    '导入',
                    async (signal, _, guard) => {
                      const [g] = await readBooks([f], { signal });
                      guard();
                      const entries = parseVendorFile(g, day, actor);
                      if (entries.some((v) => v.date > day))
                        throw new Error('业务登记日不能晚于今天');
                      await save(entries);
                    },
                    '已将记录追加至本机台账',
                  )
                }
              />
            )}
            <button
              className="wo-btn"
              disabled={!!job.busy || !profiles.length}
              onClick={() =>
                job.run('导出', () =>
                  saveSheets(
                    '供应商台账' +
                      (sample ? ' · 虚构示例' : '') +
                      ' · ' +
                      month,
                    report(),
                  ),
                )
              }
            >
              导出全部记录
            </button>
          </div>
          {sample ? (
            <Notice tone="info">
              虚构演练 · 所有变更在返回个人台账或离开页面后清除。
            </Notice>
          ) : (
            <div className="wo-row">
              <Field
                name="评价月份"
                type="month"
                value={month}
                disabled={!!job.busy}
                change={(v) => {
                  choose(v);
                  set(undefined);
                }}
              />
              <button
                disabled={!online || !!job.busy || !month}
                className="wo-btn"
                onClick={() =>
                  job.start('评价', async (signal, _, guard) => {
                    const value = await supplierScores(signal, month);
                    guard();
                    set(value);
                  })
                }
              >
                {job.busy === '评价' ? '核算中…' : '读取金蝶评价'}
              </button>
              <Link to="/analysis/supplier" className="wo-btn sm">
                供应商评价
              </Link>
              <Link to="/work/business/partners" className="wo-btn sm">
                证照与合同
              </Link>
              <Link to="/work/reports" className="wo-btn sm">
                供应商月报
              </Link>
            </div>
          )}
          {!sample &&
            scores?.notices.map((n, i) => (
              <Notice key={i} tone="info">
                {n}
              </Notice>
            ))}
          <Notice>{job.error}</Notice>
        </div>
      </Card>
      {edit && (
        <Form
          key={edit.id}
          initial={edit}
          save={(v) => save([v])}
          close={() => draft(undefined)}
          day={day}
        />
      )}
      <Metrics
        items={[
          ['供应商', profiles.length],
          ['高关注', profiles.filter((v) => v.risk === '高关注').length],
          ['已过期资料', profiles.reduce((a, v) => a + v.expired, 0)],
          ['逾期未处理', profiles.reduce((a, v) => a + v.overdue.length, 0)],
        ]}
      />
      <div className="wo-row spread">
        <Tabs
          items={tabs}
          value={view}
          onChange={show}
          label="供应商管理视图"
        />
        {view !== tabs[1] && (
          <SearchBox
            value={term}
            onChange={search}
            placeholder="搜索编码、名称或风险"
          />
        )}
      </div>
      {view === tabs[0] && (
        <>
          <Card
            title="供方风险与履约"
            sub="暂停或驳回、资料过期、处置逾期、月评 C 或至少 3 次到期承诺且兑现率低于 80% 时列为高关注。资料清单为本机参考。"
          >
            <Table
              items={visible}
              columns={['查看', ...statsHeaders]}
              empty="先登记供应商业务、从询价比价归档报价，或读取月度评价。"
              render={(p) => [
                <button
                  className="wo-btn sm"
                  aria-pressed={selected === p}
                  onClick={() => select(p.code)}
                >
                  档案
                </button>,
                ...summary(p),
              ]}
            />
          </Card>
          {selected && (
            <Card
              title={selected.name + ' · ' + selected.code}
              sub={
                selected.reasons.join('，') ||
                '按到期日前已足量到货统计兑现率，今天及未来到期的承诺暂不计入。'
              }
              action={
                <button
                  className="wo-btn"
                  onClick={() => add(selected, '资质更新')}
                >
                  追加记录
                </button>
              }
            >
              <div className="wo-stack">
                <div className="mg-fields">
                  {selected.docs.map((d) => (
                    <div key={d.label} className="mg-panel">
                      {d.label}
                      <div className="wo-sub">
                        {d.status} {d.v?.until}
                      </div>
                    </div>
                  ))}
                </div>
                <h3 className="text-sm font-semibold">承诺与实际到货</h3>
                <Table
                  items={selected.promises}
                  columns={[
                    '记录',
                    '物料',
                    '承诺日',
                    '承诺量',
                    '按期到',
                    '累计到',
                    '尚欠',
                    '结果',
                    '操作',
                  ]}
                  render={(p) => [
                    p.r.ref,
                    p.r.item,
                    p.r.until,
                    p.r.qty + ' ' + p.r.unit,
                    p.onTime,
                    p.total,
                    p.left,
                    p.status,
                    <div className="wo-row">
                      <button
                        className="wo-btn sm"
                        onClick={() => add(selected, '到货记录', p.r)}
                      >
                        记录到货
                      </button>
                      {p.left > 0 && activity(selected, p.r)}
                    </div>,
                  ]}
                />
                <h3 className="text-sm font-semibold">待跟进处置</h3>
                <Table
                  items={selected.actions}
                  columns={[
                    '编号',
                    '类型',
                    '经办人',
                    '到期日',
                    '问题或金额',
                    '操作',
                  ]}
                  render={(v) => [
                    v.ref,
                    v.kind,
                    v.owner,
                    v.until,
                    hint(v),
                    <div className="wo-row">
                      <button
                        className="wo-btn sm"
                        onClick={() => add(selected, '改善复核', v)}
                      >
                        改善复核
                      </button>
                      <button
                        className="wo-btn sm"
                        disabled={!!job.busy}
                        onClick={() =>
                          job.run('联络单', () =>
                            saveSheets(
                              v.kind + '联络单' + (sample ? ' · 虚构示例' : ''),
                              vendorNotice(v),
                            ),
                          )
                        }
                      >
                        下载联络单
                      </button>
                      {activity(selected, v)}
                    </div>,
                  ]}
                />
              </div>
            </Card>
          )}
        </>
      )}
      {view === tabs[1] && <Quotes profiles={profiles} day={day} />}
      {view === tabs[2] && (
        <Card
          title="业务记录与价格变化"
          sub="按业务日期倒序，关联编号追溯分批到货与整改结果。"
        >
          <Table
            items={list.filter((v) =>
              matches(v.name, v.vendor, v.ref, v.kind, v.item, v.details),
            )}
            columns={[
              '日期',
              '类型',
              '编号',
              '供应商',
              '内容',
              '交期或有效期',
              '关联记录',
              '经办人',
            ]}
            render={(v) => [
              v.date,
              v.kind,
              v.ref,
              v.name,
              hint(v),
              v.until,
              v.reference,
              v.owner,
            ]}
          />
        </Card>
      )}
    </Page>
  );
}
