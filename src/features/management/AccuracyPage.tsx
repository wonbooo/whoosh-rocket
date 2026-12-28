import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { move } from '../insights/dates';
import { Page, Card, Notice, Table, SearchBox } from '../office/Common';
import { useOffice, updateOffice, message } from '../office/book';
import { saveSheets, type Sheet } from '../office/files';
import { readBooks, type Grid } from '../office/readBooks';
import { businessSections, sceneById, scenarios } from '../scenarios/registry';
import { scenarioPath } from '../scenarios/sections';
import { createScenarioScan, type Run } from '../scenarios/run';
import { demoRun } from '../scenarios/demo';
import { checkRange } from '../scenarios/plan';
import { dated, scopeText, grainOf, labelOf } from '../scenarios/settings';
import { sources } from '../scenarios/sources';
import { notesFor, rangeText } from '../scenarios/output';
import type { Scenario } from '../scenarios/definition';
import {
  applicationGrid,
  ledgerColumns,
  inspect,
  compareLedger,
  stockId,
  suggestedMap,
  referenceTemplate,
  classifyError,
  diffSheets,
} from './accuracy';
import { auditStates, type AuditStamp } from './records';
import { readStandard, type ReportBinding } from './standardReport';
import { Metrics, Tabs, Upload, Field, Pick, CaseLink, FindBill } from './Kit';
import { useJob } from './useJob';

async function remember(stamps: AuditStamp[]) {
  if (!useOffice.getState().ready || !stamps.length) return;
  await updateOffice((d) => {
    d.audits = [...stamps, ...(d.audits ?? [])].slice(0, 600);
  });
}
function exampleStandard(scene: Scenario, run: Run) {
  const grid = applicationGrid(scene, run);
  const col = ledgerColumns(scene);
  const at = col.findIndex((c) => c.numeric && !c.independent);
  grid.rows.pop();
  if (grid.rows.length) {
    if (at >= 0) grid.rows[0][at] = Number(grid.rows[0][at] || 0) + 2;
    grid.rows.push([...(grid.rows[1] ?? grid.rows[0])]);
  }
  return { ...grid, title: '虚构标准明细 · 含模拟差异', demo: true };
}
function standardForm(): ReportBinding {
  return {
    form: '',
    scheme: '',
    org: 'FOrgId',
    from: 'FStartDate',
    to: 'FEndDate',
    columns: {},
  };
}
function Standard({ scene, data }: { scene: Scenario; data: Run }) {
  const job = useJob();
  const saved = useOffice((s) =>
    s.book.standardReports?.find((r) => r.id === scene.id),
  );
  const [source, setSource] = useState<Grid>(),
    [mapping, map] = useState<Record<string, string>>({}),
    [tolerance, tol] = useState('0.005');
  const [binding, bind] = useState<ReportBinding>(saved ?? standardForm());
  const [result, setResult] = useState<ReturnType<typeof compareLedger>>(),
    [search, find] = useState('');
  const columns = useMemo(() => ledgerColumns(scene), [scene]);
  async function compare(
    grid: Grid,
    keys: Record<string, string>,
    guard: () => void,
  ) {
    guard();
    if (!tolerance.trim()) throw new Error('请填写金额容差');
    const value = compareLedger(scene, data, grid, keys, Number(tolerance));
    setResult(value);
    if (!data.demo) await remember([value.stamp]);
  }
  function receive(g: Grid) {
    setResult(undefined);
    setSource(g);
    const keys = suggestedMap(scene, g);
    map(keys);
    return keys;
  }
  const diff =
    result?.diff.filter((d) =>
      [d.bill, d.entry, d.issue, d.source, d.field]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];
  const meta = useMemo(() => inspect(scene, data), [scene, data]);
  const keys = [
    'form',
    'scheme',
    'org',
    ...(dated(scene) ? ['from', 'to'] : []),
  ] as const;
  return (
    <div className="wo-stack">
      <Metrics
        items={[
          [
            data.demo ? '虚构示例行数' : '应用明细',
            data.rows.length,
            meta.state,
          ],
          ['标准报表', source?.rows.length ?? '—', source?.title],
          ['完全匹配', result?.matches ?? '—', '按行检查选定字段'],
          [
            '差异项',
            result?.diff.length ?? '—',
            result?.stamp.state ?? '待比对',
          ],
        ]}
      />
      <Card
        title={'核对依据 · ' + scene.name}
        sub={
          data.org +
          ' · ' +
          rangeText(scene, data) +
          ' · ' +
          scopeText(scene) +
          ' · ' +
          grainOf(scene)
        }
      >
        <div className="wo-stack">
          <div className="wo-sub">
            {scene.metric.label} · {notesFor(scene)} {meta.note}
          </div>
          <div className="wo-row">
            {data.perSource.map((v) => (
              <span className="wo-badge" key={v.source}>
                {sources[v.source].label} · {v.count} 行
              </span>
            ))}
          </div>
          {scene.id === stockId && (
            <Notice tone="info">
              请对齐库存内码、组织、快照日、货主、批次、仓库、库存状态、基本单位。分别填写未包含在预留中的独立冻结、待检和其他限制量。核对结果仅作依据，不会放开补货限制。
            </Notice>
          )}
          <details className="mg-fold">
            <summary>查看来源字段与计算依据</summary>
            {scene.sources.map((id) => (
              <div key={id} className="mb-2">
                <strong>
                  {sources[id].label} · {sources[id].form}
                </strong>
                <p className="wo-sub">
                  {scene.columns
                    .filter((k) => sources[id].fields[k])
                    .map(
                      (k) =>
                        labelOf(scene, k) + ' ' + sources[id].fields[k].key,
                    )
                    .join('，')}
                </p>
              </div>
            ))}
            <Table
              items={data.rows.filter((r) => r.attention)}
              columns={['单号或编码', '分录', '状态', '差异或计算值', '处理']}
              render={(r) => [
                <FindBill example={data.demo} value={String(r.values.bill)} />,
                r.values.entry,
                r.values.status,
                r.values.calculated,
                <CaseLink
                  origin={{
                    type: '场景',
                    key: JSON.stringify([scene.id, r.source, r.key]),
                    title: scene.name + ' · ' + r.values.bill,
                    scene: scene.id,
                    org: data.org,
                    source: r.source,
                    day: String(r.values.date ?? ''),
                    bill: String(r.values.bill),
                    entry: String(r.values.entry ?? ''),
                    evidence: String(r.values.status),
                    demo: data.demo,
                  }}
                />,
              ]}
              empty="没有标为关注的行，仍需独立报表核对。"
            />
          </details>
          <div className="wo-row">
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() =>
                job.run('样式', () =>
                  saveSheets(
                    scene.name + ' · 标准报表格式',
                    referenceTemplate(scene),
                  ),
                )
              }
            >
              下载对照格式
            </button>
            <button
              className="wo-btn"
              disabled={!!job.busy}
              onClick={() =>
                job.run('明细', () => {
                  const g = applicationGrid(scene, data);
                  return saveSheets(
                    scene.name +
                      (data.demo ? '（虚构示例）' : '') +
                      ' · 应用明细',
                    [{ name: '应用明细', rows: [g.headers, ...g.rows] }],
                  );
                })
              }
            >
              导出应用明细
            </button>
            {data.demo ? (
              <button
                className="wo-btn primary"
                disabled={!!job.busy}
                onClick={() =>
                  job.start('模拟', (_, __, g) => {
                    const grid = exampleStandard(scene, data);
                    return compare(grid, receive(grid), g);
                  })
                }
              >
                模拟标准报表差异
              </button>
            ) : (
              <Upload
                text="导入金蝶标准明细"
                disabled={!!job.busy}
                read={(f) =>
                  job.start('导入', async (signal, _, guard) => {
                    const [g] = await readBooks([f], { signal });
                    guard();
                    receive(g);
                  })
                }
              />
            )}
          </div>
          {!data.demo && (
            <details className="mg-fold">
              <summary>直接查询金蝶标准报表 · 配置过滤方案及字段</summary>
              <div className="wo-stack">
                <p className="wo-sub">
                  请输入本账套已核实的报表编码、过滤方案和输出字段。组织过滤以当前组织内码传入，日期采用上方范围。仅适用于返回逐行明细和总行数的报表。其他报表请导入
                  Excel。
                </p>
                <fieldset className="mg-fields" disabled={!!job.busy}>
                  {keys.map((k, i) => (
                    <Field
                      key={k}
                      name={
                        [
                          '报表编码',
                          '方案内码（选填）',
                          '组织过滤字段',
                          '起始日期字段',
                          '结束日期字段',
                        ][i]
                      }
                      value={
                        binding[k as 'form' | 'org' | 'scheme' | 'from' | 'to']
                      }
                      change={(v) => bind({ ...binding, [k]: v.trim() })}
                    />
                  ))}
                  {columns.map((col) => (
                    <Field
                      key={col.key}
                      name={col.label + (col.independent ? '（选填）' : '')}
                      value={binding.columns[col.key] ?? ''}
                      hint="报表返回列标识"
                      change={(v) =>
                        bind({
                          ...binding,
                          columns: { ...binding.columns, [col.key]: v.trim() },
                        })
                      }
                    />
                  ))}
                </fieldset>
                <div className="wo-row">
                  <button
                    className="wo-btn"
                    disabled={!!job.busy}
                    onClick={() =>
                      job.run(
                        '保存映射',
                        () =>
                          updateOffice((d) => {
                            d.standardReports = [
                              { ...binding, id: scene.id },
                              ...(d.standardReports ?? []).filter(
                                (v) => v.id !== scene.id,
                              ),
                            ];
                          }),
                        '已保存当前账号的报表映射',
                      )
                    }
                  >
                    保存报表映射
                  </button>
                  <button
                    className="wo-btn primary"
                    disabled={!!job.busy}
                    onClick={() =>
                      job.start(
                        '读取标准报表',
                        async (signal, progress, guard) => {
                          setSource(undefined);
                          setResult(undefined);
                          const grid = await readStandard(
                            scene,
                            data,
                            binding,
                            signal,
                            progress,
                          );
                          guard();
                          await compare(grid, receive(grid), guard);
                        },
                      )
                    }
                  >
                    只读查询并对账
                  </button>
                  {job.progress && (
                    <button className="wo-btn" onClick={job.stop}>
                      {job.progress} · 停止
                    </button>
                  )}
                </div>
              </div>
            </details>
          )}
          {source && (
            <details className="mg-fold" open={!result || undefined}>
              <summary>核对列映射 · {source.title}</summary>
              <div className="mg-fields">
                {columns.map((c) => (
                  <Pick
                    key={c.key}
                    name={c.label + (c.independent ? '（选填）' : '')}
                    items={['', ...source.headers]}
                    value={mapping[c.key] ?? ''}
                    change={(v) => {
                      setResult(undefined);
                      map({ ...mapping, [c.key]: v });
                    }}
                  />
                ))}
              </div>
            </details>
          )}
          <div className="wo-row">
            <Field
              type="number"
              name="金额容差（数量按原精度）"
              value={tolerance}
              min={0}
              max={1}
              change={(v) => {
                tol(v);
                setResult(undefined);
              }}
              disabled={!!job.busy}
            />
            {source && (
              <button
                className="wo-btn primary"
                disabled={!!job.busy}
                onClick={() =>
                  job.start('对账', (_, __, guard) =>
                    compare(source, mapping, guard),
                  )
                }
              >
                比对全部明细
              </button>
            )}
          </div>
          <Notice>{job.error}</Notice>
        </div>
      </Card>
      {result && (
        <Card
          title={(data.demo ? '模拟 · ' : '') + result.stamp.state}
          sub={result.stamp.note}
          action={
            <button
              className="wo-btn"
              onClick={() =>
                job.run('导出', () =>
                  saveSheets(
                    scene.name +
                      (data.demo ? '（虚构示例）' : '') +
                      ' · 核对差异',
                    diffSheets(result),
                  ),
                )
              }
            >
              导出差异
            </button>
          }
        >
          {scene.id === stockId && (
            <p className="wo-sub">
              独立限制与标准结果相符 {result.stockConfirmed}{' '}
              行，未核全的行继续暂停决策。
            </p>
          )}
          <SearchBox
            value={search}
            onChange={find}
            placeholder="筛选差异、单号或字段"
          />
          <Table
            items={diff}
            columns={[
              '单号',
              '分录',
              '来源',
              '差异类型',
              '字段',
              '应用',
              '标准',
              '差额',
              '处理',
            ]}
            render={(d) => [
              <FindBill example={data.demo} value={d.bill} />,
              d.entry,
              d.source,
              d.issue,
              d.field,
              d.actual,
              d.expected,
              d.delta == null ? '—' : Number(d.delta.toFixed(8)),
              <CaseLink
                origin={{
                  type: '对账',
                  title: scene.name + ' · ' + d.issue,
                  key: JSON.stringify([
                    scene.id,
                    d.source,
                    d.org,
                    d.bill,
                    d.entry,
                    d.field,
                    d.issue,
                  ]),
                  bill: d.bill,
                  entry: d.entry,
                  org: d.org,
                  scene: scene.id,
                  evidence:
                    d.field + ' · 应用 ' + d.actual + ' / 标准 ' + d.expected,
                  demo: data.demo,
                }}
              />,
            ]}
            empty={
              result.complete
                ? '所选字段逐行相符，其他期间和未比字段仍需单独核对。'
                : '没有匹配的差异或可核对记录。'
            }
          />
        </Card>
      )}
    </div>
  );
}
const knownRows = (v: AuditStamp) =>
  !['读取失败', '字段待核', '权限受限', '模块不可用', '读取不完整'].includes(
    v.state,
  );
const modes = ['单项对账', '批量检查', '核对历史'] as const;
export default function AccuracyPage() {
  const [params] = useSearchParams(),
    day = useBusinessDay();
  const [mode, show] = useState<(typeof modes)[number]>('单项对账');
  const [id, pick] = useState(
      sceneById(params.get('scene'))?.id ?? 'biz-purchase-tax',
    ),
    [section, choose] = useState('buying');
  const [from, start] = useState(day.slice(0, 7) + '-01'),
    [to, end] = useState(day),
    [q, search] = useState('');
  const [status, chooseStatus] = useState<AuditStamp['state'] | ''>('');
  const [data, set] = useState<Run>(),
    [stamps, log] = useState<AuditStamp[]>([]),
    [demo, demos] = useState(false);
  const online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId);
  const history = useOffice((s) => s.book.audits);
  const scene = sceneById(id)!;
  const job = useJob();
  const items =
    mode === '单项对账'
      ? [scene]
      : scenarios.filter((s) => !section || s.section === section);
  const selected = mode === '核对历史' ? (history ?? []) : stamps;
  function reset() {
    chooseStatus('');
    log([]);
    set(undefined);
    job.setError('');
    search('');
  }
  async function scan(example: boolean) {
    reset();
    demos(example);
    await job.start('核对', async (signal, progress, guard) => {
      if (items.some(dated)) checkRange({ from, to });
      const list: AuditStamp[] = [];
      const read = example ? undefined : createScenarioScan(signal);
      try {
        for (const [index, s] of items.entries()) {
          guard();
          const notify = (v: string) =>
            progress(
              index + 1 + ' / ' + items.length + ' · ' + s.name + ' · ' + v,
            );
          const options = dated(s)
            ? { id: s.id, period: 'custom' as const, start: from, end: to }
            : { id: s.id };
          try {
            notify('核对来源');
            const r = read
              ? await read(options, notify)
              : demoRun(options, day);
            guard();
            if (mode === '单项对账') set(r);
            list.push(inspect(s, r));
          } catch (e) {
            guard();
            list.push({
              id: s.id,
              state: classifyError(e),
              at: new Date().toISOString(),
              window: dated(s) ? from + ' 至 ' + to : '当前快照',
              rows: 0,
              issues: 0,
              note: message(e).slice(0, 600),
            });
          }
          log([...list]);
          if (items.length > 1)
            await new Promise((resolve) =>
              setTimeout(resolve, example ? 4 : 120),
            );
        }
      } finally {
        if (!example && !signal.aborted) {
          guard();
          await remember(list);
        }
      }
    });
  }
  const latest = history?.find((item) => item.id === scene.id);
  const matched = selected.filter((a) =>
    (sceneById(a.id)?.name + ' ' + a.state + ' ' + a.note)
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const counts = new Map<AuditStamp['state'], number>();
  for (const s of matched) counts.set(s.state, (counts.get(s.state) ?? 0) + 1);
  const filtered = status ? matched.filter((a) => a.state === status) : matched;
  const report = (): Sheet[] => [
    {
      name: '核对记录',
      rows: [
        ['核对时间', '场景', '期间', '结果', '明细行', '关注或差异', '说明'],
        ...filtered.map((s) => [
          s.at,
          sceneById(s.id)?.name,
          s.window,
          s.state,
          knownRows(s) ? s.rows : null,
          knownRows(s) ? s.issues : null,
          s.note,
        ]),
      ],
    },
  ];
  return (
    <Page
      title="数据准确性核对"
      sub="按当前组织读取完整分页，逐行比对独立标准明细。读取完成与报表相符分别记录。"
      action={
        <Link className="wo-btn" to="/work/scenes?tab=coverage">
          表单与权限
        </Link>
      }
    >
      <fieldset disabled={!!job.busy}>
        <Tabs
          items={modes}
          label="核对模式"
          value={mode}
          onChange={(v) => {
            reset();
            show(v);
          }}
        />
      </fieldset>
      {mode !== '核对历史' && (
        <Card
          title={mode === '单项对账' ? '选择口径' : '按主题逐项检查'}
          sub={
            mode === '单项对账'
              ? latest
                ? '上次核对 ' +
                  new Date(latest.at).toLocaleString() +
                  ' · ' +
                  latest.state
                : '尚无当前场景的实际核对记录'
              : '逐项检查取数、主键、分页与业务规则。不会把未核对的场景列为通过。'
          }
        >
          <div className="wo-stack">
            <fieldset disabled={!!job.busy} className="wo-row">
              {mode === '单项对账' ? (
                <label className="wo-label">
                  业务场景
                  <select
                    className="wo-field"
                    value={id}
                    onChange={(e) => {
                      pick(e.target.value);
                      reset();
                    }}
                  >
                    {businessSections.map((s) => (
                      <optgroup key={s.id} label={s.title}>
                        {s.scenes.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="wo-label">
                  业务主题
                  <select
                    className="wo-field"
                    value={section}
                    onChange={(e) => {
                      choose(e.target.value);
                      reset();
                    }}
                  >
                    <option value="">全部 {scenarios.length} 个场景</option>
                    {businessSections.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title} · {x.scenes.length}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {items.some(dated) && (
                <>
                  <Field
                    name="开始日期"
                    type="date"
                    value={from}
                    change={(v) => {
                      start(v);
                      reset();
                    }}
                  />
                  <Field
                    name="结束日期"
                    type="date"
                    value={to}
                    change={(v) => {
                      end(v);
                      reset();
                    }}
                  />
                  <button
                    className="wo-btn sm"
                    onClick={() => {
                      const last = move(day.slice(0, 7) + '-01', -1);
                      start(last.slice(0, 7) + '-01');
                      end(last);
                      reset();
                    }}
                  >
                    上月
                  </button>
                </>
              )}
            </fieldset>
            <div className="wo-row">
              <button
                className="wo-btn primary"
                disabled={!online || !!job.busy}
                onClick={() => scan(false)}
              >
                只读核对 · {items.length} 项
              </button>
              <button
                className="wo-btn"
                disabled={!!job.busy}
                onClick={() => scan(true)}
              >
                查看虚构示例
              </button>
              {mode === '单项对账' && (
                <Link to={scenarioPath(scene)} className="wo-btn link">
                  查看场景
                </Link>
              )}
              {!!job.busy && (
                <button className="wo-btn" onClick={job.stop}>
                  停止核对
                </button>
              )}
              {job.progress && (
                <span role="status" className="wo-sub">
                  {job.progress}
                </span>
              )}
            </div>
            <Notice>{job.error}</Notice>
          </div>
        </Card>
      )}
      {data && mode === '单项对账' && <Standard scene={scene} data={data} />}
      {(mode !== '单项对账' || (!data && stamps.length > 0)) && (
        <Card
          title={
            (demo && mode !== '核对历史' ? '虚构示例 · ' : '') +
            (mode === '核对历史'
              ? '核对历史'
              : stamps.length + ' / ' + items.length + ' 项完成')
          }
          sub="历史仅保存当前账号的核对状态、时间和计数。标准明细及单据行不会保存。"
          action={
            <button
              className="wo-btn"
              disabled={!filtered.length || !!job.busy}
              onClick={() =>
                job.run('导出', () =>
                  saveSheets(
                    (demo && mode !== '核对历史' ? '虚构示例 · ' : '') +
                      '场景核对',
                    report(),
                  ),
                )
              }
            >
              导出核对清单
            </button>
          }
        >
          <div className="wo-row mb-3" role="group" aria-label="按核对状态筛选">
            <SearchBox
              value={q}
              onChange={(v) => {
                search(v);
                chooseStatus('');
              }}
              placeholder="查找场景、结果或原因"
            />
            {!!selected.length && (
              <>
                <button
                  className="wo-btn sm"
                  aria-pressed={!status}
                  onClick={() => chooseStatus('')}
                >
                  全部 · {matched.length}
                </button>
                {auditStates.map(
                  (k) =>
                    counts.has(k) && (
                      <button
                        key={k}
                        className="wo-btn sm"
                        aria-pressed={status === k}
                        onClick={() => chooseStatus(status === k ? '' : k)}
                      >
                        {k} · {counts.get(k)}
                      </button>
                    ),
                )}
                {(q || status) && (
                  <span className="wo-sub">
                    导出当前筛选的 {filtered.length} 项
                  </span>
                )}
              </>
            )}
          </div>
          <Table
            columns={[
              '场景',
              '期间',
              '核对状态',
              '操作',
              '行数',
              '关注项',
              '说明',
              '核对时间',
            ]}
            items={filtered}
            render={(a) => [
              sceneById(a.id)?.name,
              a.window,
              a.state,
              <button
                className="wo-btn sm"
                disabled={!!job.busy || !sceneById(a.id)}
                onClick={() => {
                  reset();
                  pick(a.id);
                  show('单项对账');
                  const d = a.window.split(' 至 ');
                  if (d.length === 2) {
                    start(d[0]);
                    end(d[1]);
                  }
                }}
              >
                单项核对
              </button>,
              knownRows(a) ? a.rows : '—',
              knownRows(a) ? a.issues : '—',
              a.note,
              new Date(a.at).toLocaleString(),
            ]}
          />
        </Card>
      )}
    </Page>
  );
}
