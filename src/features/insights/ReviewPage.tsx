import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, ListChecks, Play, Square } from 'lucide-react';
import { businessDay } from '@/lib/businessDate';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useOffice } from '../office/book';
import { Card, Notice, Page, Table } from '../office/Common';
import { ReadOnlyCard } from '../office/ReadOnlyCard';
import { useAction } from '../office/useAction';
import { saveSheets } from '../office/files';
import { insightId } from './registry';
import {
  demoReview,
  reviewOne,
  reviewOptions,
  reviewSheets,
  rules,
  type ReviewResult,
} from './review';

type Run = {
  time: string;
  limit: number;
  demo: boolean;
  results: ReviewResult[];
  target: number;
};
const ids = reviewOptions.map((o) => o.id);
const presets: { label: string; ids: string[] }[] = [
  { label: '全部', ids },
  {
    label: '采购与质量',
    ids: [
      'arrivals',
      'spend',
      'prices',
      'returns',
      'variance',
      'quality',
      'packages',
      'requests',
      'receipts',
    ],
  },
  { label: '库存与委外', ids: ['stock', 'expiry', 'subcontract', 'feeding'] },
  { label: '销售与收付', ids: ['sales', 'receivable', 'payable'] },
  { label: '原有综合看板', ids: ids.filter((id) => !insightId(id)) },
];

export default function ReviewPage() {
  const [selected, setSelected] = useState(ids),
    [limit, setLimit] = useState(30),
    [batch, setBatch] = useState<Run>();
  const [focus, setFocus] = useState(''),
    [name, setName] = useState(''),
    [onlyIssues, filter] = useState(false);
  const evidence = useRef<HTMLDivElement>(null),
    summary = useRef<HTMLDivElement>(null);
  function showResult() {
    requestAnimationFrame(() =>
      summary.current?.scrollIntoView?.({ block: 'nearest' }),
    );
  }
  const ctl = useRef<AbortController | undefined>(undefined),
    { run, error, busy } = useAction();
  const online = useKingdeeStore((s) => !!s.orgId && !!s.sessionId),
    ready = useOffice((s) => s.ready);
  useEffect(() => () => ctl.current?.abort(), []);
  const results = batch?.results ?? [],
    list = results.filter((r) => !onlyIssues || r.state !== '已抽查');
  const inspect = list.find((r) => r.id === focus) ?? list[0],
    sub = insightId(inspect?.id ?? '');
  const count = (state: ReviewResult['state']) =>
    results.filter((r) => r.state === state).length;
  function demo() {
    const examples = ['packages', 'arrivals', 'stock', 'payable'] as const;
    setBatch({
      demo: true,
      time: new Date().toLocaleString(),
      target: examples.length,
      limit: 0,
      results: examples.map((id) => demoReview(id, businessDay())),
    });
    filter(false);
    setFocus('');
    showResult();
  }
  function start() {
    return run('抽查', async () => {
      const c = new AbortController();
      ctl.current = c;
      const task: Run = {
        time: new Date().toLocaleString(),
        limit,
        demo: false,
        target: selected.length,
        results: [],
      };
      setBatch(task);
      setFocus('');
      filter(false);
      try {
        for (const id of ids.filter((k) => selected.includes(k))) {
          if (c.signal.aborted) return;
          setName(reviewOptions.find((v) => v.id === id)!.name);
          const r = await reviewOne(id, limit, c.signal);
          if (c.signal.aborted) return;
          setBatch(
            (prev) => prev && { ...prev, results: [...prev.results, r] },
          );
        }
      } catch (e) {
        if (!c.signal.aborted) throw e;
      } finally {
        setName('');
        ctl.current = undefined;
        if (!c.signal.aborted) showResult();
      }
    });
  }
  return (
    <Page
      title="账套核对"
      sub="按登录组织抽查模板字段、重复分录和关键数量。结果只在当前页保留，抽查不能代表整本账套。"
      action={
        <div className="wo-row">
          <Link className="wo-btn" to="/work/scenes?tab=coverage">
            核对场景表单
          </Link>
          <Link className="wo-btn" to="/work/templates">
            打开模板中心
          </Link>
        </div>
      }
    >
      <ReadOnlyCard />
      <Card
        title="核对范围"
        sub="每个图表查询都有独立上限。同一条分录可能出现在不同模板。售后月表与下单批次属于本机记录，不访问金蝶。"
      >
        <fieldset className="wo-stack" disabled={!!busy}>
          <div className="wo-row">
            {presets.map((p) => (
              <button
                type="button"
                key={p.label}
                className="wo-btn sm"
                aria-pressed={
                  p.ids.length === selected.length &&
                  p.ids.every((id) => selected.includes(id))
                }
                onClick={() => setSelected(p.ids)}
              >
                {p.label}
              </button>
            ))}
            <button className="wo-btn sm" onClick={() => setSelected([])}>
              清空
            </button>
          </div>
          <div className="wo-check-options">
            {reviewOptions.map((o) => (
              <label key={o.id} title={o.source}>
                <input
                  type="checkbox"
                  checked={selected.includes(o.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, o.id]
                        : selected.filter((id) => id !== o.id),
                    )
                  }
                />
                {o.name}
              </label>
            ))}
          </div>
          <div className="wo-row">
            <select
              aria-label="每组抽查上限"
              className="wo-field"
              value={limit}
              onChange={(e) => setLimit(+e.target.value)}
            >
              {[10, 30, 50].map((n) => (
                <option key={n} value={n}>
                  每组最多 {n} 行
                </option>
              ))}
            </select>
            <button
              className="wo-btn primary"
              disabled={!online || !ready || !selected.length}
              onClick={start}
            >
              <Play size={14} />
              开始只读抽查 · {selected.length} 项
            </button>
            <button className="wo-btn" onClick={demo}>
              查看虚构示例
            </button>
          </div>
        </fieldset>
        {busy === '抽查' && (
          <div className="wo-row mt-3">
            <progress value={results.length} max={batch?.target ?? 1} />
            <span role="status">
              {results.length} / {batch?.target} · {name}
            </span>
            <button className="wo-btn" onClick={() => ctl.current?.abort()}>
              <Square size={13} />
              停止抽查
            </button>
          </div>
        )}
        <Notice>{error}</Notice>
      </Card>
      {batch && (
        <>
          {batch.demo && (
            <Notice tone="info">
              虚构演示 ·
              固定展示四个案例，包含包材差额和库存可用量差异。未查询账套。
            </Notice>
          )}
          {!busy && results.length < batch.target && (
            <Notice tone="info">
              抽查已停止，仅展示已完成的 {results.length} 项。
            </Notice>
          )}
          <div className="wo-kpis" ref={summary}>
            {(['已抽查', '待核对', '无样本', '未通过'] as const).map((s) => (
              <div className="wo-kpi" key={s}>
                <p className="wo-sub">{s}</p>
                <strong>{count(s)}</strong> 项
              </div>
            ))}
          </div>
          <Card
            title={'抽查结果 · ' + batch.time}
            action={
              <div className="wo-row">
                <label className="wo-btn sm">
                  <input
                    type="checkbox"
                    checked={onlyIssues}
                    onChange={(e) => filter(e.target.checked)}
                  />
                  只看待处理
                </label>
                <button
                  className="wo-btn"
                  disabled={!results.length || !!busy}
                  onClick={() =>
                    run('导出', () =>
                      saveSheets(
                        (batch.demo ? '虚构演示 · ' : '') + '账套核对摘要',
                        reviewSheets(
                          results,
                          batch.demo,
                          batch.time,
                          batch.limit,
                        ),
                      ),
                    )
                  }
                >
                  <FileSpreadsheet size={14} />
                  导出摘要
                </button>
              </div>
            }
          >
            <Table
              key={String(onlyIssues)}
              items={list}
              size={21}
              columns={['模板', '状态', '样本行', '待核对行', '操作']}
              render={(r) => [
                r.name,
                <strong>{r.state}</strong>,
                r.count,
                r.issues,
                <div className="wo-row">
                  <button
                    className="wo-btn sm"
                    aria-pressed={inspect?.id === r.id}
                    onClick={() => {
                      setFocus(r.id);
                      requestAnimationFrame(() => {
                        evidence.current?.focus({ preventScroll: true });
                        evidence.current?.scrollIntoView?.({
                          block: 'nearest',
                        });
                      });
                    }}
                  >
                    <ListChecks size={14} />
                    查看依据
                  </button>
                  {!batch.demo && insightId(r.id) && (
                    <Link className="wo-btn sm" to={'/work/insight/' + r.id}>
                      打开分析
                    </Link>
                  )}
                </div>,
              ]}
            />
            {inspect && (
              <div ref={evidence} tabIndex={-1} className="wo-hr wo-stack">
                <strong>
                  {inspect.name} · {inspect.source}
                </strong>
                <p className="wo-sub">
                  {(sub && rules[sub]) ||
                    '检查关键字段、分录和分组口径。无样本的查询需要另选业务范围复核。'}
                </p>
                {inspect.checks.map((item) => (
                  <Notice
                    key={item}
                    tone={inspect.state === '已抽查' ? 'ok' : 'info'}
                  >
                    {item}
                  </Notice>
                ))}
                {!!inspect.keys?.length && (
                  <details>
                    <summary className="cursor-pointer">
                      查看实际查询字段 · {inspect.keys.length} 个
                    </summary>
                    <div className="wo-check-options mt-2">
                      {inspect.keys.map((k) => (
                        <span key={k} className="wo-sub break-all">
                          {k}
                        </span>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
