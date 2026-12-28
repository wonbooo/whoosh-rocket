import { useOffice } from '@/features/office/book';
import HomeWelcome from '@/features/guide/HomeWelcome';
import { useDiagnostics, localTime } from '@/store/useDiagnostics';
import { lazy, Suspense } from 'react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, FileText, Plus, Download, ArrowRight } from 'lucide-react';
import { orderLabels, type OrderKind } from '@/features/orders/types';
import { BatchList } from '@/features/orders/BatchList';
import { useBatches, needsReview } from '@/features/orders/batches';
import { useKingdeeStore } from '@/store/useKingdeeStore';

const SimpleHome = lazy(() => import('@/features/office/SimpleHome'));
const HomeSummary = lazy(() => import('@/features/office/HomeSummary'));
const kinds = [
  { kind: 'subcontract', icon: FileText, color: 'bg-teal-100 text-teal-800' },
  { kind: 'packaging', icon: Briefcase, color: 'bg-sky-100 text-sky-800' },
  { kind: 'aftersale', icon: Plus, color: 'bg-amber-100 text-amber-800' },
] as const;
export default function Home() {
  const navigate = useNavigate();
  const simple = useOffice((s) => s.book.simple);
  const sources = useDiagnostics((s) => s.sources);
  const { batches, ready, error } = useBatches();
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState<{ kind: OrderKind; template: boolean }>();
  async function open(kind: OrderKind, template = false) {
    if (!template) {
      navigate('/orders?kind=' + kind);
      return;
    }
    setRetry(undefined);
    setLoading(true);
    try {
      const { downloadOrderTemplate } =
        await import('@/features/orders/templates');
      await downloadOrderTemplate(kind);
    } catch {
      setRetry({ kind, template });
    } finally {
      setLoading(false);
    }
  }
  const todo = batches.filter(
    (b) => needsReview(b) || b.items.some((i) => i.status !== 'done'),
  );
  const pending = todo.reduce((sum, b) => sum + needsReview(b), 0);
  const failed = todo.reduce(
    (sum, b) => sum + b.items.filter((i) => i.status === 'failed').length,
    0,
  );
  if (simple)
    return (
      <Suspense fallback="加载工作台…">
        <SimpleHome pending={pending} />
      </Suspense>
    );
  return (
    <div
      data-help-screen="home"
      className="mx-auto max-w-6xl space-y-6 px-4 py-5 xl:p-8"
    >
      <div
        data-world-zone=""
        className="wo-home-heading flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <Link className="wo-scenelink" to="/work/appearance">
            外观与主题 <ArrowRight size={12} />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">采购工作台</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {!connected
              ? '可先离线预检 Excel。连接后核验资料、下单和查看本机批次。'
              : !ready
                ? '正在读取本机记录…'
                : error
                  ? '批次读取失败'
                  : todo.length
                    ? '有 ' +
                      todo.length +
                      ' 个批次需要跟进，' +
                      pending +
                      ' 组待核实，' +
                      failed +
                      ' 组明确失败。'
                    : '当前账套没有待处理的本机批次。'}
          </p>
        </div>
        {connected && (
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-[var(--metric)]"
            to="/batches"
          >
            全部批次 <ArrowRight size={16} />
          </Link>
        )}
      </div>
      <HomeWelcome />
      {error && <p role="alert">{error}</p>}
      <Suspense fallback={null}>
        <HomeSummary pending={pending} />
      </Suspense>
      {!!todo.length && (
        <section>
          <h2 className="mb-3 font-semibold">待处理</h2>
          <BatchList batches={todo.slice(0, 3)} />
        </section>
      )}
      <section data-guide="templates">
        <div className="wo-row spread mb-3">
          <h2 className="font-semibold">快速下单</h2>
          <Link className="wo-btn sm" to="/orders">
            更多场景与草稿 <ArrowRight size={14} />
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {kinds.map(({ kind, icon: Icon, color }) => {
            const { title, form } = orderLabels[kind];
            return (
              <article
                key={kind}
                className="buzz-glass rounded-xl border transition-colors hover:border-[var(--metric)]"
              >
                <button
                  disabled={loading}
                  className="block w-full space-y-3 p-4 text-left"
                  aria-label={title}
                  onClick={() => void open(kind)}
                >
                  <span className={'inline-flex rounded-lg p-2 ' + color}>
                    <Icon size={20} />
                  </span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-xs text-muted-foreground">
                    创建{form}
                    {batches[0]?.kind === kind ? ' · 最近使用' : ''}
                  </span>
                </button>
                <button
                  className="flex w-full items-center gap-1 border-t px-4 py-3 text-xs text-muted-foreground hover:text-foreground"
                  disabled={loading}
                  aria-label={'下载' + title + '模板'}
                  onClick={() => void open(kind, true)}
                >
                  <Download size={14} />
                  下载模板与示例
                </button>
              </article>
            );
          })}
        </div>
        {loading && (
          <p className="mt-2 text-sm" role="status">
            正在准备并保存模板…
          </p>
        )}
        {retry && (
          <p role="alert">
            加载失败，
            <button
              className="underline"
              onClick={() => void open(retry.kind, retry.template)}
            >
              重新加载
            </button>
          </p>
        )}
      </section>
      {connected && ready && !error && (
        <section>
          <h2 className="mb-3 font-semibold">最近批次</h2>
          <BatchList batches={batches.slice(0, 5)} />
        </section>
      )}
      <section className="rounded-xl border p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 className="font-semibold">数据来源</h2>
          <Link to="/diagnostics" className="underline">
            查看本机诊断
          </Link>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          仅显示本次连接的取数记录。
          {connected
            ? '进入供应商评价后按面板需要加载。'
            : '尚未连接，未发起查询。'}
        </p>
        <div className="mt-3 flex flex-wrap gap-4">
          {(['检验', '到货'] as const).map((name) => {
            const source = sources[name];
            return (
              <Link
                key={name}
                to={
                  '/analysis/supplier?source=' +
                  (name === '检验' ? 'inspect' : 'timeliness')
                }
                className="hover:underline"
              >
                {name} ·{' '}
                {source
                  ? (source.ok ? '已更新 ' : '查询失败 ') + localTime(source.at)
                  : '未加载'}
              </Link>
            );
          })}
          <Link to="/aftersale" className="hover:underline">
            售后 · 本机导入
          </Link>
        </div>
      </section>
    </div>
  );
}
