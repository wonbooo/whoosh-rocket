import { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useLookup } from './useLookup';
import { useAction } from './useAction';
import { Card, Page, Notice, ExportView, Table } from './Common';
import { updateOffice, useOffice } from './book';
import {
  traceCatalog,
  traceKeys,
  traceStep,
  traceOrder,
  traceFields,
  flowNames,
  paths,
  searchKingdee,
  type Flow,
  type Trail,
} from './trace';
import { fmt, type Line } from '../insights/lines';
import { detailSheet } from '../insights/sheets';
import { useBusinessDay } from '@/lib/useBusinessDay';
const flows = Object.keys(flowNames) as Flow[];
function Mappings({ flow }: { flow: Flow }) {
  const [index, choose] = useState(0),
    step = paths[flow][index];
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-medium">
          追踪字段与账套适配
        </summary>
        <div className="wo-row my-3">
          {paths[flow].map((s, i) => (
            <button
              key={s.id}
              className="wo-btn"
              aria-pressed={i === index}
              onClick={() => choose(i)}
            >
              {s.name}
            </button>
          ))}
        </div>
        <FieldForm key={step.id} step={step} />
      </details>
    </Card>
  );
}
function FieldForm({ step }: { step: (typeof paths.purchase)[number] }) {
  const id = 'trace-' + step.id,
    stored = useOffice((s) => s.book.mapping[id]),
    { start } = useLookup();
  const [edit, set] = useState<Record<string, string>>(stored ?? {});
  const [fields, put] = useState<Awaited<ReturnType<typeof traceCatalog>>>([]);
  const { run, error, busy } = useAction();
  return (
    <div className="wo-stack">
      <p className="wo-sub">
        先核对金蝶表单标识与同一分录的字段。
        {step.parent
          ? '订单上的申请分录内码应指向申请单分录。'
          : '下游来源字段须直接保存订单分录内码，不能填单号。'}{' '}
        只读查询，修改后重新追踪生效。
      </p>
      <datalist id="trace-fields">
        {fields.map((f, i) => (
          <option key={i} value={f.key}>
            {f.name} / {f.entity}
          </option>
        ))}
      </datalist>
      <div className="wo-filter">
        {Object.entries({ form: step.form, ...step.fields } as Record<
          string,
          string
        >).map(([k, v]) => (
          <label key={k} className="wo-label">
            {k === 'form'
              ? '表单标识'
              : step.parent && k === 'source'
                ? '采购订单上的申请分录内码'
                : traceFields[k]}
            <input
              className="wo-field"
              list={
                k === 'form' || (step.parent && k === 'source')
                  ? undefined
                  : 'trace-fields'
              }
              placeholder={v}
              value={edit[k] ?? v}
              onChange={(e) => {
                set({ ...edit, [k]: e.target.value.trim() });
                if (k === 'form') put([]);
              }}
            />
          </label>
        ))}
      </div>
      <div className="wo-row">
        <button
          className="wo-btn"
          disabled={!!busy}
          onClick={() =>
            run('读取', async () =>
              put(await traceCatalog(edit.form || step.form, start())),
            )
          }
        >
          读取可选字段
        </button>
        <button
          className="wo-btn"
          onClick={() => {
            set({});
            put([]);
          }}
        >
          填入默认值
        </button>
        <button
          className="wo-btn primary"
          disabled={!!busy}
          onClick={() =>
            run(
              '保存',
              async () => {
                const s = traceStep(step, edit);
                traceKeys(s.fields.entry, ['1']);
                await updateOffice((d) => {
                  d.mapping[id] = edit;
                });
              },
              '映射已保存',
            )
          }
        >
          保存映射
        </button>
        {!!fields.length && (
          <span className="wo-sub">
            {fields.length} 个可选字段，点击输入框选择
          </span>
        )}
      </div>
      <Notice>{error}</Notice>
    </div>
  );
}
export default function TracePage({ id }: { id?: string }) {
  const [flow, pick] = useState(flows.find((f) => f === id) ?? 'purchase');
  const [trails, set] = useState<Trail[]>(),
    [entry, select] = useState('');
  const { query, change, start, link } = useLookup(),
    { busy, run, error } = useAction();
  const area = useRef<HTMLDivElement>(null),
    day = useBusinessDay();
  const current = (r: Line) =>
    !entry ||
    (r.stage === flowNames[flow]
      ? r.entry === entry
      : r.source?.split('、').includes(entry));
  const subjects = trails?.map((t) => ({ ...t, rows: t.rows.filter(current) }));
  return (
    <Page
      title="单据追踪"
      sub="按订单编号查询当前组织，严格使用原单分录内码。展示各环节记录及状态，不将已作废单计入履约。"
      action={
        <div className="wo-row">
          {flow === 'purchase' && (
            <Link className="wo-btn" to="/work/procurement" state={link(query)}>
              采购全链路
            </Link>
          )}
          <Link className="wo-btn" to="/work/find">
            查找单号
          </Link>
        </div>
      }
    >
      <Card>
        <form
          className="wo-filter"
          onSubmit={(e) => {
            e.preventDefault();
            void run('追踪', async () => {
              set(undefined);
              select('');
              set(await traceOrder(flow, query, start()));
            });
          }}
        >
          <label className="wo-label">
            订单类型
            <select
              className="wo-field"
              disabled={!!busy}
              value={flow}
              onChange={(e) => {
                pick(e.target.value as Flow);
                set(undefined);
              }}
            >
              {flows.map((f) => (
                <option key={f} value={f}>
                  {flowNames[f]}
                </option>
              ))}
            </select>
          </label>
          <label className="wo-label flex-1">
            完整订单号
            <input
              type="search"
              className="wo-field"
              placeholder="可先在金蝶检索查找"
              maxLength={120}
              disabled={!!busy}
              value={query}
              onChange={(e) => {
                change(e.target.value);
                set(undefined);
              }}
            />
          </label>
          <button disabled={!!busy || !query.trim()} className="wo-btn primary">
            {busy ? '查询中…' : '查询流转记录'}
          </button>
        </form>
        <Notice>{error}</Notice>
      </Card>
      {subjects && trails && (
        <>
          <div className="wo-row spread">
            <select
              aria-label="按分录查看"
              className="wo-field"
              value={entry}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">全部订单分录</option>
              {trails[0].rows.map((r) => (
                <option key={r.id} value={r.entry}>
                  {r.item} · 分录 {r.entry}
                </option>
              ))}
            </select>
            <ExportView
              title={'单据追踪-' + query + '-' + day}
              target={area}
              sheets={() => [
                {
                  name: '查询说明',
                  rows: [
                    ['环节', '表单', '行数', '说明'],
                    ...subjects.map((t) => [
                      t.stage,
                      t.form,
                      t.rows.length,
                      t.warning,
                    ]),
                  ],
                },
                ...subjects.map((t) => detailSheet('spend', t.rows, t.stage)),
              ]}
            />
          </div>
          <div ref={area} className="wo-stack">
            <div className="wo-grid">
              {subjects.map((t) => (
                <a key={t.stage} href={'#stage-' + t.stage} className="wo-card">
                  <h2>{t.stage}</h2>
                  <span className={t.warning ? 'wo-warn' : 'wo-sub'}>
                    {t.warning ? '待核对' : t.rows.length + ' 条分录'}
                  </span>
                </a>
              ))}
            </div>
            {subjects.map((t) => (
              <div key={t.stage} id={'stage-' + t.stage}>
                <Card title={t.stage} sub={t.form}>
                  <Notice tone="info">
                    {t.warning && '待核对 · ' + t.warning}
                  </Notice>
                  <Table
                    items={t.rows}
                    columns={[
                      '单号',
                      '日期',
                      '状态',
                      '物料',
                      '数量',
                      '单位',
                      '本单分录',
                      '关联订单分录',
                      '组织',
                    ]}
                    empty={
                      t.warning ? '当前环节查询不完整' : '未查到直接关联的分录'
                    }
                    render={(r) => [
                      r.bill,
                      r.date,
                      r.status,
                      <Link
                        to="/work/material"
                        className="underline"
                        state={link(r.item ?? '')}
                      >
                        {r.item}
                      </Link>,
                      fmt(r.qty),
                      r.unit,
                      r.entry,
                      r.source,
                      r.org,
                    ]}
                  />
                </Card>
              </div>
            ))}
          </div>
        </>
      )}
      <Mappings key={flow} flow={flow} />
    </Page>
  );
}
export function FindPage() {
  const { query, change, start, link } = useLookup(),
    { busy, error, run } = useAction();
  const names: Record<string, string> = {
    ...flowNames,
    material: '物料',
    supplier: '供应商',
  };
  const [types, set] = useState(Object.keys(names)),
    [result, put] = useState<Awaited<ReturnType<typeof searchKingdee>>>();
  return (
    <Page
      title="金蝶检索"
      sub="按单号、编码或名称检索当前组织。仅在点击查询时读取金蝶。"
    >
      <Card>
        <form
          className="wo-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run('查找', async () => {
              put(undefined);
              put(await searchKingdee(query, start(), types));
            });
          }}
        >
          <div className="wo-row">
            <input
              className="wo-field flex-1"
              value={query}
              maxLength={100}
              placeholder="输入编号或名称…"
              onChange={(e) => {
                change(e.target.value);
                put(undefined);
              }}
              disabled={!!busy}
            />
            <button
              className="wo-btn primary"
              disabled={!!busy || !types.length || !query.trim()}
            >
              {busy ? '正在查询…' : '查询金蝶'}
            </button>
          </div>
          <div className="wo-row" data-guide="find-scope">
            {Object.entries(names).map(([k, v]) => (
              <label className="wo-row" key={k}>
                <input
                  type="checkbox"
                  disabled={!!busy}
                  checked={types.includes(k)}
                  onChange={(e) => {
                    set(
                      e.target.checked
                        ? [...types, k]
                        : types.filter((t) => t !== k),
                    );
                    put(undefined);
                  }}
                />
                {v}
              </label>
            ))}
          </div>
        </form>
        <Notice>{error}</Notice>
      </Card>
      {result && (
        <Card title={'检索结果 · ' + result.hits.length}>
          <Notice tone="info">{result.warnings.join(' · ')}</Notice>
          <Table
            items={result.hits}
            columns={['类别', '编码 / 单号', '名称 / 日期', '操作']}
            render={(r) => [
              r.type,
              r.code,
              r.name,
              <Link className="wo-btn" to={r.url} state={link(r.code)}>
                {r.url.includes('trace') ? '追踪流转' : '打开画像'}
              </Link>,
            ]}
          />
        </Card>
      )}
    </Page>
  );
}
