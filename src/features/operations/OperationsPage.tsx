import { lazy, Suspense, useState, useRef, useEffect } from 'react';
import {
  ArrowDownToLine,
  CircleHelp,
  Database,
  FileUp,
  FlaskConical,
  Link2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { MAX_FILE_BYTES } from '@/lib/excelLimits';
import { Page, Card, Notice } from '../office/Common';
import { useOffice } from '../office/book';
import { useAction } from '../office/useAction';
import { saveSheets } from '../office/files';
import { useLookup } from '../office/useLookup';
import { type Operation, operations, family } from './catalog';
import { fields, type Book, selectedTables, primaryRow } from './model';
import { planDefaults } from './inventory';
import { tradeDefaults, type TradeOptions } from './trade';
import { demoBook } from './demo';
import { sourceSheets, parseBook } from './workbook';
import { liveBook, liveTables, supplement } from './live';
import { Extensions } from './Mapping';
import './operations.css';
const Inventory = lazy(() => import('./InventoryView'));
const Chain = lazy(() => import('./ChainView'));
const Trade = lazy(() => import('./TradeView'));
const Network = lazy(() => import('./NetworkView'));
const Warehouse = lazy(() => import('./WarehouseView'));

export default function OperationsPage({ op }: { op: Operation }) {
  const [title, sub] = operations[op],
    type = family(op),
    today = useBusinessDay(),
    tabs = selectedTables(op);
  const { query, change } = useLookup(),
    ready = useOffice((s) => s.ready),
    online = useKingdeeStore((s) => !!s.sessionId && !!s.orgId) && ready;
  const { run, busy, error, setError } = useAction();
  const [data, show] = useState<Book | undefined>(() =>
    query || online ? undefined : demoBook(op, today),
  );
  const [stockOptions, setStockOptions] = useState(planDefaults);
  const [loaded, setLoaded] = useState<TradeOptions>(tradeDefaults);
  const [period, setPeriod] = useState(String(tradeDefaults.period)),
    [previous, setPrevious] = useState(String(tradeDefaults.previous));
  const file = useRef<HTMLInputElement>(null),
    extra = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setError('');
    return () => request.current?.abort();
  }, [op, setError]);
  const familyViews = (Object.keys(operations) as Operation[]).filter(
    (id) => family(id) === type,
  );
  const current = data?.source === '金蝶';
  const visual = !!data && (op === 'warehouse' || op === 'network');
  const cancel = () => {
    request.current?.abort();
    setError('已取消本次读取。');
  };
  const start = () =>
    run('查询', async () => {
      const abort = new AbortController();
      request.current = abort;
      show(undefined);
      try {
        const options = {
          ...tradeDefaults,
          period: Number(period),
          previous: Number(previous),
        };
        const next = await liveBook(
          op,
          today,
          query,
          options,
          abort.signal,
          op === 'replenishment' || op === 'procurement',
        );
        if (!abort.signal.aborted) {
          setStockOptions(planDefaults);
          setLoaded(options);
          show(next);
        }
      } catch (e) {
        if (!abort.signal.aborted) throw e;
      } finally {
        request.current = null;
      }
    });
  const upload = (input: HTMLInputElement, merge = false) => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    void run('导入', async () => {
      if (!merge) show(undefined);
      if (f.size > MAX_FILE_BYTES || !f.size)
        throw new Error('请使用非空且不超过 16 MB 的工作簿');
      const imported = await parseBook(await f.arrayBuffer(), op, today, merge);
      if (merge && data) show(supplement(data, imported, op));
      else {
        setStockOptions(planDefaults);
        setLoaded(tradeDefaults);
        show(imported);
      }
    });
  };
  const template = (sample = false, merge = false) =>
    run('模板', async () => {
      const name =
        title + (sample ? ' · 虚构示例' : merge ? ' · 补充表' : ' · 空白模板');
      await saveSheets(
        name,
        sourceSheets(op, sample ? demoBook(op, today) : undefined, merge),
      );
    });
  return (
    <Page
      title={title}
      offlineHint={false}
      sub={visual ? undefined : sub}
      action={
        <div className="wo-row">
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() => template()}
          >
            <ArrowDownToLine size={15} />
            空白模板
          </button>
          <button
            className="wo-btn"
            disabled={!!busy}
            onClick={() => template(true)}
          >
            下载示例
          </button>
        </div>
      }
    >
      <Card className={visual ? 'op-source op-source-visual' : 'op-source'}>
        <form
          className="wo-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (online && !busy) void start();
          }}
        >
          {online && type === 'chain' && (
            <input
              className="wo-field"
              type="search"
              aria-label="完整采购订单号"
              maxLength={120}
              disabled={!!busy}
              placeholder="完整采购订单号"
              value={query}
              onChange={(e) => {
                change(e.target.value);
                if (current) show(undefined);
              }}
            />
          )}
          {online && type === 'trade' && (
            <>
              <label>
                本期{' '}
                <input
                  type="number"
                  className="wo-field"
                  min={1}
                  max={366}
                  required
                  value={period}
                  disabled={!!busy}
                  onChange={(e) => setPeriod(e.target.value)}
                />{' '}
                天
              </label>
              <label>
                历史{' '}
                <input
                  type="number"
                  className="wo-field"
                  min={1}
                  max={730}
                  required
                  value={previous}
                  disabled={!!busy}
                  onChange={(e) => setPrevious(e.target.value)}
                />{' '}
                天
              </label>
            </>
          )}
          {online ? (
            <button
              className="wo-btn primary"
              disabled={
                !online || !!busy || (type === 'chain' && !query.trim())
              }
              title={online ? '只读查询当前登录组织' : '请先连接金蝶并确认组织'}
            >
              <Database size={15} />
              {busy === '查询' ? '正在读取…' : '只读查询金蝶'}
            </button>
          ) : (
            <span className="wo-sub">离线 · 连接后可只读查询</span>
          )}
          {busy === '查询' && (
            <button type="button" className="wo-btn" onClick={cancel}>
              <X size={14} />
              取消
            </button>
          )}
          <button
            type="button"
            className="wo-btn"
            disabled={!!busy}
            onClick={() => file.current?.click()}
          >
            <FileUp size={15} />
            {busy === '导入' ? '校验中…' : '导入工作簿'}
          </button>
          <input
            aria-label="导入完整工作簿"
            type="file"
            accept=".xlsx,.xls"
            hidden
            ref={file}
            onChange={(e) => upload(e.target)}
          />
          <button
            type="button"
            className="wo-btn"
            disabled={!!busy}
            onClick={() => {
              setError('');
              setStockOptions(planDefaults);
              setLoaded(tradeDefaults);
              show(demoBook(op, today));
            }}
          >
            <FlaskConical size={15} />
            查看虚构示例
          </button>
          {current && !!liveTables(op).length && (
            <>
              <button
                type="button"
                className="wo-btn"
                disabled={!!busy}
                onClick={() => template(false, true)}
              >
                补充表模板
              </button>
              <button
                type="button"
                className="wo-btn"
                disabled={!!busy}
                onClick={() => extra.current?.click()}
              >
                <Link2 size={14} />
                补充当前结果
              </button>
              <input
                aria-label="导入补充工作簿"
                type="file"
                accept=".xlsx,.xls"
                hidden
                ref={extra}
                onChange={(e) => upload(e.target, true)}
              />
            </>
          )}
          {data && (
            <button
              type="button"
              className="wo-btn link"
              disabled={!!busy}
              onClick={() => {
                show(undefined);
                setError('');
              }}
            >
              <X size={14} />
              清空本页
            </button>
          )}
        </form>
        <Notice>{error}</Notice>
        {data && (
          <div className="op-source-info" data-guide="result">
            <strong>
              {data.source === '示例'
                ? '虚构示例 · 仅供演练'
                : data.source +
                  ' · ' +
                  (primaryRow(data, op)?.org ?? '当前组织')}
            </strong>
            {tabs.map((t) => (
              <span key={t} className={data.tables[t] ? '' : 'op-missing'}>
                {fields[t].title} {data.tables[t]?.length ?? '未接入'}
                {data.supplemental?.includes(t) ? ' · 补充' : ''}
              </span>
            ))}
          </div>
        )}
        {data && current && today !== data.day && (
          <Notice tone="info">
            已跨业务日，当前展示上次结果。请重新查询。
          </Notice>
        )}
        {data?.notes.length ? (
          <details open className="op-source-notes">
            <summary>查询提示 · {data.notes.length}</summary>
            {data.notes.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </details>
        ) : null}
        <div className="op-manual">
          {data && familyViews.length > 1 && (
            <div className="op-switch">
              <span>同批数据</span>
              {familyViews.map((view) =>
                view === op ? (
                  <b key={view}>{title}</b>
                ) : (
                  <Link key={view} to={'/work/' + view}>
                    {operations[view][0]}
                  </Link>
                ),
              )}
            </div>
          )}
          <details>
            <summary>
              <CircleHelp size={15} /> 数据要求
            </summary>
            <div className="op-guide">
              {tabs.map((t) => (
                <div key={t}>
                  <strong>{fields[t].title}</strong> {fields[t].note}
                </div>
              ))}
              <p>
                表头、编码和单位按模板填写。空表表示已核实无记录，缺表表示未提供。每个文件只含一个组织。同批切换仅使用已载入的表，缺表时请重新读取或补充。切换身份或离开本组页面会清空。导入和计算均不会回写金蝶。
              </p>
            </div>
          </details>
          {ready && <Extensions key={op} op={op} online={online} />}
        </div>
      </Card>
      {!data ? (
        <Card>
          <div className="wo-empty">
            {busy
              ? '正在准备数据…'
              : '选择数据来源开始核对。可先用虚构示例查看计算过程。'}
          </div>
        </Card>
      ) : !primaryRow(data, op) ? (
        <Notice tone="info">
          本次查询没有主表记录，请核对组织、权限和范围。
        </Notice>
      ) : (
        <Suspense fallback={<p className="wo-empty">正在准备工作区…</p>}>
          <div
            key={[
              op,
              data.source,
              data.time,
              loaded.period,
              loaded.previous,
            ].join('-')}
            className="op-content"
          >
            {op === 'warehouse' ? (
              <Warehouse data={data} options={stockOptions} />
            ) : op === 'network' ? (
              <Network data={data} options={loaded} />
            ) : op === 'procurement' ? (
              <Chain data={data} />
            ) : type === 'inventory' ? (
              <Inventory
                data={data}
                op={op}
                options={stockOptions}
                apply={setStockOptions}
              />
            ) : (
              <Trade op={op} data={data} options={loaded} apply={setLoaded} />
            )}
          </div>
        </Suspense>
      )}
    </Page>
  );
}
