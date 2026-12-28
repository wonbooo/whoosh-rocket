import { lazy, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CircleHelp,
  Check,
  CheckCircle2,
  ChevronLeft,
  FileDown,
  FilePlus2,
  FolderClock,
  Loader2,
  Save,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import { Card, Notice } from '../office/Common';
import { BatchDetails } from '../orders/BatchDetails';
import { menus, steps, useCenter, type Center, type Menu } from './useCenter';
import { getOffer, forgetOffer } from './sources';
import { scenarios } from './model';
import { loadWorkspace } from './workspace';
import Prepare from './Prepare';
import './center.css';
const Editor = lazy(() => import('./Editor'));
const Review = lazy(() => import('./Review'));
const Library = lazy(() => import('./Library'));
const Preferences = lazy(() => import('./Preferences'));
const Sharing = lazy(() => import('./Sharing'));
const Follow = lazy(() => import('./Follow'));
const Analytics = lazy(() => import('./Analytics'));
export default function OrderCenter() {
  const [params] = useSearchParams();
  const scope = useKingdeeStore(connectionKey);
  const tab = params.get('center') || 'prepare',
    offer = params.get('offer');
  return (
    <Scoped
      key={scope + '|' + tab + '|' + (offer || '')}
      start={Object.hasOwn(menus, tab) ? (tab as Menu) : 'prepare'}
      offer={offer}
    />
  );
}
function Scoped({ start, offer }: { start: Menu; offer: string | null }) {
  const welcome = useRef(getOffer(offer)).current;
  const c = useCenter(welcome, start, welcome?.rows.length ? 1 : 0);
  useEffect(() => {
    if (welcome) forgetOffer(offer);
  }, [welcome, offer]);
  const { job, w, workspace, history, d, step, tab, show, saveError, dirty } =
    c;
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ((anchor.current?.getBoundingClientRect().top ?? 1) < 0)
      anchor.current?.scrollIntoView({ block: 'start' });
  }, [step, tab]);
  const draftCount = w.drafts.filter((v) => !v.archived).length;
  const processing = job.busy === '创建';
  const err = workspace.error || job.error || saveError || history.error;
  return (
    <div
      className="wo-wrap oc"
      ref={anchor}
      data-help-screen={'order-' + (tab === 'prepare' ? step : tab)}
    >
      {c.ask.dialog}
      <header className="wo-row spread oc-head">
        <div className="wo-row">
          <span className="oc-emblem">
            <ShoppingCart size={21} />
          </span>
          <div>
            <h1 className="wo-title">下单中心</h1>
            <div className="wo-sub">
              {c.online
                ? [c.session.acctName, c.session.orgName || c.org, c.actor]
                    .filter(Boolean)
                    .join(' / ')
                : '本机离线空间 · 草稿保存在此设备，登录后按账号和组织隔离'}
            </div>
          </div>
        </div>
        <div className="wo-row">
          <button
            type="button"
            className="wo-btn sm"
            onClick={() => window.dispatchEvent(new Event('whoosh-guide-open'))}
          >
            <CircleHelp size={15} />
            教我这一步
          </button>
          {c.blocked && (
            <span className="oc-state">
              <ShieldCheck size={15} />
              金蝶只读
            </span>
          )}
          {tab === 'prepare' && (
            <>
              <span className="wo-sub oc-save" role="status">
                {saveError
                  ? '未保存'
                  : workspace.busy || dirty
                    ? '正在保存…'
                    : w.drafts.some((v) => v.draft.id === d.id)
                      ? '已保存到本机'
                      : '新草稿'}
              </span>
              <Link className="wo-btn" to="/work/supply">
                计划与履约
              </Link>
              <button
                className="wo-btn"
                disabled={!!job.busy || !workspace.ready}
                onClick={() =>
                  job.run('保存', () => c.save(d, true), '已保存草稿版本')
                }
              >
                <Save size={14} />
                保存版本
              </button>
            </>
          )}
          <button
            className="wo-btn primary"
            disabled={!!job.busy || !workspace.ready}
            onClick={() => c.fresh()}
          >
            <FilePlus2 size={15} />
            新建草稿
          </button>
        </div>
      </header>
      <nav className="oc-menu" aria-label="下单中心导航">
        {(Object.keys(menus) as Menu[]).map((k) => (
          <button
            key={k}
            disabled={!!job.busy}
            aria-pressed={tab === k}
            onClick={() => {
              job.setError('');
              show(k);
            }}
          >
            {menus[k]}
            {k === 'drafts' && draftCount > 0 && <small>{draftCount}</small>}
          </button>
        ))}
      </nav>
      {offer && !welcome && (
        <Notice tone="info">
          上次移交已结束。请在草稿箱查看已保存的明细。
        </Notice>
      )}
      {err && (
        <div className="oc-stop">
          <Notice>
            {err}{' '}
            {workspace.error && (
              <button
                className="wo-btn sm"
                onClick={() => job.run('重新读取', () => loadWorkspace(true))}
              >
                重新读取
              </button>
            )}{' '}
            {saveError && !workspace.error && (
              <button
                className="wo-btn sm"
                onClick={() => job.run('重试', () => c.save(d))}
              >
                重试保存
              </button>
            )}
          </Notice>
        </div>
      )}
      {job.busy && (
        <div className="wo-row oc-busy" role="status">
          <Loader2 size={15} className="animate-spin" />
          {job.progress || job.busy}…
          {job.progress && !processing && (
            <button className="wo-btn sm" onClick={job.stop}>
              取消
            </button>
          )}
        </div>
      )}
      {!workspace.ready ? (
        !workspace.error && <p className="wo-sub">读取本机记录…</p>
      ) : (
        <fieldset className="oc-body" disabled={!!job.busy}>
          {tab === 'prepare' ? (
            <Flow c={c} />
          ) : tab === 'settings' ? (
            <Preferences c={c} />
          ) : tab === 'review' ? (
            <Sharing c={c} />
          ) : tab === 'tracking' ? (
            <Follow c={c} />
          ) : tab === 'stats' ? (
            <Analytics c={c} />
          ) : (
            <Library c={c} />
          )}
        </fieldset>
      )}
    </div>
  );
}
function Flow({ c }: { c: Center }) {
  const { d, step, check, batch, batchId, history } = c;
  return (
    <>
      <nav aria-label="下单步骤" className="oc-steps">
        {steps.map((label, i) => (
          <button
            key={i}
            onClick={() => c.jumpTo(i)}
            disabled={i === 5 ? !batchId : !d.rows.length && i > 0}
            aria-current={step === i ? 'step' : undefined}
            className={i < step ? 'past' : ''}
          >
            <span>{i < step ? <Check size={14} /> : i + 1}</span>
            {label}
          </button>
        ))}
      </nav>
      {step > 0 && step < 5 && (
        <div className="wo-row spread oc-summary">
          <div className="wo-row">
            <strong>{scenarios[d.scenario][0]}</strong>
            <span className="wo-sub">
              {d.title} · {d.rows.length} 行 ·{' '}
              {c.calculating ? '后台计算中' : check.plan.length + ' 单'}
            </span>
            {!c.calculating && check.blocked.length > 0 && (
              <button className="oc-red" onClick={() => c.jumpTo(2)}>
                {check.blocked.length} 项阻止
              </button>
            )}
            {!c.calculating && check.confirm.length > 0 && (
              <button className="oc-orange" onClick={() => c.jumpTo(2)}>
                {check.confirm.length} 项待确认
              </button>
            )}
          </div>
          <div className="wo-row">
            <button className="wo-btn sm" onClick={() => c.jumpTo(step - 1)}>
              <ChevronLeft size={14} />
              上一步
            </button>
            <button
              className="wo-btn sm"
              disabled={c.calculating}
              onClick={c.output}
            >
              <FileDown size={14} />
              导出复核稿
            </button>
            {step < 4 && (
              <button
                className="wo-btn sm primary"
                onClick={() => c.jumpTo(step + 1)}
              >
                {steps[step + 1]}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      )}
      {step === 0 ? (
        <Prepare c={c} />
      ) : step === 1 ? (
        <Editor c={c} />
      ) : step < 5 ? (
        c.calculating ? (
          <Notice tone="info">
            正在后台核算本批明细、库存依据和预算，请等待最新结果。
          </Notice>
        ) : (
          <Review c={c} />
        )
      ) : (
        <Card
          title="批次回执"
          action={
            <div className="wo-row">
              <button className="wo-btn" onClick={() => c.show('tracking')}>
                <FolderClock size={14} />
                到货跟踪
              </button>
              <Link to="/batches" className="wo-btn">
                全部批次
              </Link>
            </div>
          }
        >
          {batch ? (
            <fieldset disabled={!!history.error}>
              <div className="wo-row mb-3">
                <CheckCircle2 size={15} />
                已登记本机批次，请按每组回执继续办理。
              </div>
              <BatchDetails batch={batch} />
            </fieldset>
          ) : (
            <p>正在读取已登记的批次…</p>
          )}
        </Card>
      )}
    </>
  );
}
